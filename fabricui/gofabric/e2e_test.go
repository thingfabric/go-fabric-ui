// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/contract"
	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/attestation"
	"thingfabric.dev/go-fabric/controller/ble/bletest"
	"thingfabric.dev/go-fabric/controller/softwareupdate"
	"thingfabric.dev/go-fabric/controller/topology"
	"thingfabric.dev/go-fabric/device"
	"thingfabric.dev/go-fabric/fabrictest"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"

	"thingfabric.dev/go-fabric-ui/fabricui"
	"thingfabric.dev/go-fabric-ui/fabricui/gofabric"
)

// testPolicies name the Matter version of the devices the tests build.
var testPolicies = surface.Policies{Version: surface.Matter16}

// ctrlSite is a go-fabric controller (controller.New on a fabrictest site)
// behind the controller family's handlers, next to one device. Every
// HTTP call runs under Site.Run, which moves the site's fake clock while
// the controller waits on the network.
type ctrlSite struct {
	t      *testing.T
	site   *fabrictest.Site
	dev    *fabrictest.Device
	plug   *device.OnOffPlugInUnit
	ctrl   *controller.Controller
	srv    *httptest.Server
	src    fabricui.ControllerSource
	token  string
	events chan string
}

// ctrlSiteOptions vary a ctrlSite: the device's node configuration
// (fabrictest.Topology.Configure) and the controller's OTA provider
// (fabrictest.ControllerOptions.OTA), which gives it an update manager.
type ctrlSiteOptions struct {
	configure func(*node.Config)
	// surface are the policies the plug is composed under: the node's,
	// when configure sets them (device.Options.Surface); testPolicies
	// without a version.
	surface surface.Policies
	ota     *controller.OTAConfig
	// ble builds the device with a BLE radio (fabrictest.Topology.BLE) and
	// Wi-Fi commissioning (node.Network.WiFi.Driver) and gives the source a central
	// on it (bletest.NewCentral over Device.BLE) and a stored Wi-Fi
	// credential "lab"; log receives the adapter's lines.
	ble bool
	log *bytes.Buffer
	// unsetPolicy leaves the Pair template's attestation policy unset.
	unsetPolicy bool
	// metrics receives the controller's counters (controller.Config.Metrics).
	metrics contract.Metrics
	// pair edits the source's Pair template last.
	pair func(*controller.PairOptions)
	// onboarding keeps the paired devices' codes
	// (controller.Config.KeepOnboardingCodes), serves the onboarding
	// inventory (ControllerOptions.OnboardingCodes) and runs the handler
	// in host mode, whose admin check admits every request with the
	// request header (contract 0.13.0: token mode serves no code).
	onboarding bool
	// done is the handler's Options.Done.
	done <-chan struct{}
	// wrap replaces the source the handler serves.
	wrap func(fabricui.ControllerSource) fabricui.ControllerSource
	// more are endpoints the device bridges beside the plug.
	more []node.Endpoint
}

func newCtrlSite(t *testing.T) *ctrlSite {
	t.Helper()
	return newCtrlSiteWith(t, ctrlSiteOptions{})
}

// imagesOf is the store of the controller's OTA configuration, which
// the source lists (ControllerOptions.Images, contract 0.19.0); nil
// without one.
func imagesOf(ota *controller.OTAConfig) *softwareupdate.Images {
	if ota == nil {
		return nil
	}
	return ota.Images
}

// testApplier is the device's OTA applier, which go-fabric v0.36.0
// requires of every node.OTAConfig (node.ErrOTAApplierRequired): it
// declines consent and applies nothing, as the module's own applier did
// before it was removed. The tests reach the provider's queue, consent
// and check, never an applied image.
type testApplier struct{}

func (testApplier) RequestUserConsent(context.Context, uint32, string) (bool, error) {
	return false, nil
}

func (testApplier) ApplyUpdate(context.Context, uint32, string) error { return nil }

func newCtrlSiteWith(t *testing.T, o ctrlSiteOptions) *ctrlSite {
	t.Helper()
	if o.surface.Version == "" {
		o.surface = testPolicies
	}
	site := fabrictest.NewSite(t, fabrictest.Options{})
	plug, err := device.NewOnOffPlugInUnit(t.Context(), device.Options{StableKey: device.StringKey("plug:1"), Name: "Plug", Surface: o.surface})
	if err != nil {
		t.Fatal(err)
	}
	configure := o.configure
	if o.ble {
		configure = func(cfg *node.Config) {
			if o.configure != nil {
				o.configure(cfg)
			}
			cfg.Network.WiFi = &node.WiFi{Driver: wifiDriver{}}
		}
	}
	dev := site.AddDevice(fabrictest.Topology{Bridged: append([]node.Endpoint{plug}, o.more...), Configure: configure, BLE: o.ble})
	hooks := gofabric.NewHooks()
	cfg := site.ControllerConfig(fabrictest.ControllerOptions{Label: "e2e", OTA: o.ota})
	cfg.Metrics = o.metrics
	cfg.KeepOnboardingCodes = o.onboarding
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	var ctrl *controller.Controller
	if err := site.Run(ctx, func(ctx context.Context) (err error) {
		ctrl, err = controller.New(ctx, cfg)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	// The network graph is the host's service, built after controller.New
	// (it observes the controller's registry itself) and closed first.
	svc := topology.New(ctrl, topology.Config{Clock: cfg.Clock})
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		svc.Close()
		hooks.Close() // before the controller goes: no timer outlives it
		_ = site.Run(ctx, ctrl.Close)
	})
	creds := fabricui.NewMemoryCredentials(gofabric.ThreadDatasetName)
	// The site's device carries the module's test attestation.
	pair := controller.PairOptions{OnAttestationFailure: attestation.Policy{On: attestation.Accept}}
	if o.unsetPolicy {
		pair = controller.PairOptions{}
	}
	var logger *slog.Logger
	if o.log != nil {
		logger = slog.New(slog.NewTextHandler(o.log, nil))
	}
	if o.ble {
		pair.BLE = bletest.NewCentral(dev.BLE())
		if err := creds.SetWiFi(context.Background(), "lab", "lab", "secret12"); err != nil {
			t.Fatal(err)
		}
	}
	if o.pair != nil {
		o.pair(&pair)
	}
	src := gofabric.ControllerOf(ctrl, gofabric.ControllerOptions{
		Hooks:           hooks,
		Topology:        svc,
		Credentials:     creds,
		Pair:            pair,
		Logger:          logger,
		OnboardingCodes: o.onboarding,
		Images:          imagesOf(o.ota),
	})
	s := &ctrlSite{t: t, site: site, dev: dev, plug: plug, ctrl: ctrl, src: src, events: make(chan string, 256)}
	// The node family beside the controller family: the device's node
	// is the node the controller commissions.
	opts := fabricui.Options{Controller: src, Node: dev.Node(), Done: o.done}
	if o.wrap != nil {
		opts.Controller = o.wrap(src)
	}
	if o.onboarding {
		opts.Admin = func(*http.Request) bool { return true }
	}
	s.srv = httptest.NewServer(fabricui.Handler(opts))
	t.Cleanup(s.srv.Close)
	src.Observe(func(_ context.Context, e fabricui.ControllerEvent) {
		select {
		case s.events <- e.Type:
		default:
		}
	})
	var st struct {
		Enabled   bool   `json:"enabled"`
		Label     string `json:"label"`
		CSRFToken string `json:"csrf_token"`
		Admin     bool   `json:"admin"`
	}
	// The token comes with every status; the fabric's members only with
	// the token (contract 0.10.0).
	s.json(http.MethodGet, "/controller/status", "", http.StatusOK, &st)
	s.token = st.CSRFToken
	s.json(http.MethodGet, "/controller/status", "", http.StatusOK, &st)
	if !st.Enabled || st.Label != "e2e" || (st.CSRFToken == "") != o.onboarding || st.Admin != o.onboarding {
		t.Fatalf("status %+v", st)
	}
	return s
}

// call sends one request under Site.Run.
func (s *ctrlSite) call(method, path, body string) (status int, out []byte) {
	s.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	err := s.site.Run(ctx, func(ctx context.Context) error {
		var rd io.Reader
		if body != "" {
			rd = strings.NewReader(body)
		}
		req, err := http.NewRequestWithContext(ctx, method, s.srv.URL+fabricui.DefaultPrefix+path, rd)
		if err != nil {
			return err
		}
		req.Header.Set(fabricui.TokenHeader, s.token)
		req.Header.Set(fabricui.RequestHeader, "1")
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := s.srv.Client().Do(req)
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		status = resp.StatusCode
		out, err = io.ReadAll(resp.Body)
		return err
	})
	if err != nil {
		s.t.Fatalf("%s %s: %v", method, path, err)
	}
	return status, out
}

// json sends one request, checks the status and decodes the answer into v.
func (s *ctrlSite) json(method, path, body string, want int, v any) {
	s.t.Helper()
	status, out := s.call(method, path, body)
	if status != want {
		s.t.Fatalf("%s %s: %d, want %d: %s", method, path, status, want, out)
	}
	if v != nil {
		if err := json.Unmarshal(out, v); err != nil {
			s.t.Fatalf("%s %s: %v: %s", method, path, err, out)
		}
	}
}

// waitEvent waits for an event of the type from the source.
func (s *ctrlSite) waitEvent(typ string) {
	s.t.Helper()
	deadline := time.After(10 * time.Second)
	for {
		select {
		case got := <-s.events:
			if got == typ {
				return
			}
		case <-deadline:
			s.t.Fatalf("no %s event", typ)
		}
	}
}

type nodeDetail struct {
	Node struct {
		NodeIDHex  string `json:"node_id_hex"`
		Connection string `json:"connection"`
		VendorID   int    `json:"vendor_id"`
	} `json:"node"`
	Record struct {
		FabricIndex int      `json:"fabric_index"`
		Addresses   []string `json:"addresses"`
	} `json:"record"`
	Endpoints []struct {
		Endpoint  int   `json:"endpoint"`
		Reachable *bool `json:"reachable"`
		Clusters  []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"clusters"`
	} `json:"endpoints"`
}

// Two label writes in a row end at the second: the background push never sets
// an older label again.
func TestEndToEnd_FabricLabelLastWriteWins(t *testing.T) {
	s := newCtrlSite(t)
	for i := range 100 {
		a, b := fmt.Sprintf("a%d", i), fmt.Sprintf("b%d", i)
		if err := s.src.SetFabricLabel(t.Context(), a); err != nil {
			t.Fatal(err)
		}
		if err := s.src.SetFabricLabel(t.Context(), b); err != nil {
			t.Fatal(err)
		}
		// Once the worker is idle the last round has pushed b; a push of a
		// that was still under way may set a for a moment before that,
		// which is why the test waits for the worker, not for a time.
		gofabric.WaitLabelPush(s.src)
		if got := s.src.Fabric().Label; got != b {
			t.Fatalf("round %d: label %q, want %q", i, got, b)
		}
	}
}

// TestEndToEnd_Controller: the controller family on a real go-fabric
// controller — commission a fabrictest device by its manual code, list
// and read the node, open and close a window, write and read back the
// ACL, read an attribute, list the node's fabrics, decommission.
func TestEndToEnd_Controller(t *testing.T) {
	s := newCtrlSite(t)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}

	var added nodeDetail
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, &added)
	id := added.Node.NodeIDHex
	if len(id) != 16 || added.Record.FabricIndex == 0 {
		t.Fatalf("commissioned %+v", added)
	}
	s.waitEvent(fabricui.EventNodeAdded)

	// The network graph: the controller and the node, joined by a session.
	type edge struct {
		Source string `json:"source"`
		Target string `json:"target"`
		Kind   string `json:"kind"`
	}
	var graph struct {
		Family string `json:"family"`
		Nodes  []struct {
			ID   string `json:"id"`
			Kind string `json:"kind"`
		} `json:"nodes"`
		Edges []edge `json:"edges"`
	}
	s.json(http.MethodGet, "/controller/topology", "", http.StatusOK, &graph)
	peer := "peer:" + id
	if graph.Family != "controller" || len(graph.Nodes) != 2 || graph.Nodes[0].ID != "node" ||
		graph.Nodes[1].ID != peer || graph.Nodes[1].Kind != "peer" ||
		!slices.Contains(graph.Edges, edge{Source: "node", Target: peer, Kind: "session"}) {
		t.Fatalf("graph %+v", graph)
	}

	// The diagnostics (contract 0.9.0): the node is a registered peer with
	// a CASE session over UDP the trace recorded (its connection state is
	// whatever the subscription reached by now).
	var diagnostics struct {
		Sessions []struct {
			SessionID     int    `json:"session_id"`
			PeerNodeIDHex string `json:"peer_node_id_hex"`
			Transport     string `json:"transport"`
			CreatedAt     string `json:"created_at"`
		} `json:"sessions"`
		Peers []struct {
			NodeIDHex  string `json:"node_id_hex"`
			Registered bool   `json:"registered"`
			State      string `json:"state"`
			SessionIDs []int  `json:"session_ids"`
		} `json:"peers"`
	}
	s.json(http.MethodGet, "/controller/diagnostics", "", http.StatusOK, &diagnostics)
	if len(diagnostics.Peers) != 1 || diagnostics.Peers[0].NodeIDHex != id || !diagnostics.Peers[0].Registered ||
		diagnostics.Peers[0].State == "" || len(diagnostics.Peers[0].SessionIDs) == 0 {
		t.Fatalf("diagnostics peers %+v", diagnostics.Peers)
	}
	if len(diagnostics.Sessions) == 0 || diagnostics.Sessions[0].PeerNodeIDHex != id ||
		diagnostics.Sessions[0].Transport != "udp" || diagnostics.Sessions[0].CreatedAt == "" {
		t.Fatalf("diagnostics sessions %+v", diagnostics.Sessions)
	}
	var trace struct {
		Events []struct {
			Kind   string            `json:"kind"`
			Detail map[string]string `json:"detail"`
		} `json:"events"`
	}
	s.json(http.MethodGet, "/controller/events", "", http.StatusOK, &trace)
	if !slices.ContainsFunc(trace.Events, func(e struct {
		Kind   string            `json:"kind"`
		Detail map[string]string `json:"detail"`
	},
	) bool {
		return e.Kind == "session" && e.Detail["node_id"] == id
	}) {
		t.Fatalf("trace %+v", trace.Events)
	}
	// The port's trace is newest first, as go-fabric's ring returns it:
	// the pairing's start, the first entry recorded, is the last one (the
	// site's clock stands still, so the order is the only witness).
	evs := s.src.DiagnosticEvents()
	if len(evs) < 2 || evs[len(evs)-1].Kind != "pairing" || !strings.Contains(evs[len(evs)-1].Message, "started") {
		t.Fatalf("trace not newest first: %+v", evs)
	}
	for i := 1; i < len(evs); i++ {
		if evs[i-1].At.Before(evs[i].At) {
			t.Fatalf("trace entry %d (%s) is older than entry %d (%s)", i-1, evs[i-1].At, i, evs[i].At)
		}
	}
	var findings struct {
		Findings []struct {
			Code string `json:"code"`
		} `json:"findings"`
	}
	s.json(http.MethodGet, "/controller/mdns", "", http.StatusOK, &findings)
	if findings.Findings == nil {
		t.Fatal("mdns: findings absent")
	}
	var status struct {
		Capabilities struct {
			Diagnostics bool `json:"diagnostics"`
		} `json:"capabilities"`
	}
	s.json(http.MethodGet, "/controller/status", "", http.StatusOK, &status)
	if !status.Capabilities.Diagnostics {
		t.Fatal("status: capabilities.diagnostics false")
	}

	var list struct {
		Nodes []struct {
			NodeIDHex string `json:"node_id_hex"`
		} `json:"nodes"`
	}
	s.json(http.MethodGet, "/controller/nodes", "", http.StatusOK, &list)
	if len(list.Nodes) != 1 || list.Nodes[0].NodeIDHex != id {
		t.Fatalf("nodes %+v", list)
	}

	var detail nodeDetail
	s.json(http.MethodGet, "/controller/nodes/"+id, "", http.StatusOK, &detail)
	onOff := -1
	for _, ep := range detail.Endpoints {
		for _, c := range ep.Clusters {
			if c.ID == 0x0006 && c.Name == "OnOff" {
				onOff = ep.Endpoint
			}
		}
	}
	if len(detail.Endpoints) < 2 || onOff < 1 {
		t.Fatalf("detail endpoints %+v", detail.Endpoints)
	}
	for _, ep := range detail.Endpoints {
		if ep.Endpoint == onOff && (ep.Reachable == nil || !*ep.Reachable) {
			t.Fatalf("the bridged plug's endpoint is not reachable: %s", mustJSON(t, ep))
		}
	}

	// The ping: every address of the record probed on its own over the
	// held session (client.Node.PingAddress) answers with its round trip.
	var ping struct {
		Method     string   `json:"method"`
		PerAddress bool     `json:"per_address"`
		Reachable  bool     `json:"reachable"`
		RttMs      *float64 `json:"rtt_ms"`
		Addresses  []struct {
			IP        string   `json:"ip"`
			Reachable bool     `json:"reachable"`
			RttMs     *float64 `json:"rtt_ms"`
			Error     string   `json:"error"`
		} `json:"addresses"`
	}
	s.json(http.MethodPost, "/controller/nodes/"+id+"/ping", "", http.StatusOK, &ping)
	if ping.Method != "matter-read" || !ping.PerAddress || !ping.Reachable || ping.RttMs == nil || len(ping.Addresses) == 0 {
		t.Fatalf("ping %+v", ping)
	}
	for _, a := range ping.Addresses {
		if !a.Reachable || a.RttMs == nil || a.Error != "" {
			t.Fatalf("ping address %+v", a)
		}
	}

	// The window for another administrator: codes and the passcode.
	var w struct {
		ManualCode     string `json:"manual_code"`
		QRCode         string `json:"qr_code"`
		Passcode       int    `json:"passcode"`
		TimeoutSeconds int    `json:"timeout_seconds"`
	}
	s.json(http.MethodPost, "/controller/nodes/"+id+"/window", `{"timeout_seconds":300}`, http.StatusOK, &w)
	if w.ManualCode == "" || !strings.HasPrefix(w.QRCode, "MT:") || w.Passcode == 0 || w.TimeoutSeconds != 300 {
		t.Fatalf("window %+v", w)
	}
	s.json(http.MethodPost, "/controller/nodes/"+id+"/window/close", "", http.StatusNoContent, nil)

	// The ACL: ours, then ours and an operator on the plug's OnOff.
	type acl struct {
		Entries []struct {
			Privilege   string   `json:"privilege"`
			AuthMode    string   `json:"auth_mode"`
			SubjectsHex []string `json:"subjects_hex"`
			Targets     []struct {
				ClusterHex *string `json:"cluster_hex"`
				Endpoint   *int    `json:"endpoint"`
			} `json:"targets"`
			FabricIndex int `json:"fabric_index"`
		} `json:"entries"`
	}
	var before acl
	s.json(http.MethodGet, "/controller/nodes/"+id+"/acl", "", http.StatusOK, &before)
	if len(before.Entries) != 1 || before.Entries[0].Privilege != "administer" || before.Entries[0].AuthMode != "case" {
		t.Fatalf("acl before %+v", before)
	}
	own := before.Entries[0].SubjectsHex
	body := fmt.Sprintf(`{"entries":[{"privilege":"administer","auth_mode":"case","subjects_hex":%s,"targets":[]},`+
		`{"privilege":"operate","auth_mode":"case","subjects_hex":["0000000000000099"],"targets":[{"cluster_hex":"0x0006","endpoint":%d}]}]}`,
		mustJSON(t, own), onOff)
	var wr struct {
		Status int `json:"status"`
	}
	s.json(http.MethodPut, "/controller/nodes/"+id+"/acl", body, http.StatusOK, &wr)
	if wr.Status != 0 {
		t.Fatalf("acl write status %#x", wr.Status)
	}
	var after acl
	s.json(http.MethodGet, "/controller/nodes/"+id+"/acl", "", http.StatusOK, &after)
	if len(after.Entries) != 2 || after.Entries[1].Privilege != "operate" || !slices.Equal(after.Entries[1].SubjectsHex, []string{"0000000000000099"}) ||
		len(after.Entries[1].Targets) != 1 || *after.Entries[1].Targets[0].ClusterHex != "0x0006" || *after.Entries[1].Targets[0].Endpoint != onOff ||
		after.Entries[1].FabricIndex != before.Entries[0].FabricIndex {
		t.Fatalf("acl after %s", mustJSON(t, after))
	}

	// A targeted read: the plug's OnOff, and a path the node lacks.
	var read struct {
		Values []struct {
			Endpoint int             `json:"endpoint"`
			Value    json.RawMessage `json:"value"`
			Status   *int            `json:"status"`
		} `json:"values"`
	}
	s.json(http.MethodPost, "/controller/nodes/"+id+"/attributes",
		fmt.Sprintf(`{"paths":[{"endpoint":%d,"cluster_hex":"0x0006","attribute_hex":"0x0000"},{"endpoint":%d,"cluster_hex":"0x0006","attribute_hex":"0x7777"}]}`, onOff, onOff),
		http.StatusOK, &read)
	if len(read.Values) != 2 || string(read.Values[0].Value) != "false" || read.Values[1].Status == nil {
		t.Fatalf("read %s", mustJSON(t, read))
	}

	// The inventory from the controller's image (no interaction): the
	// plug's endpoint with its DeviceTypeList, Reachable, no TagList, its
	// clusters without values; OnOff with its value, feature and commands.
	var epd struct {
		Reachable   bool `json:"reachable"`
		DeviceTypes []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"device_types"`
		Tags []struct {
			Namespace int    `json:"namespace"`
			Tag       int    `json:"tag"`
			Label     string `json:"label"`
			MfgCode   *int   `json:"mfg_code"`
		} `json:"tags"`
		Clusters []struct {
			ID         int `json:"id"`
			Attributes []struct {
				Value json.RawMessage `json:"value"`
			} `json:"attributes"`
		} `json:"clusters"`
		Conformance *struct {
			Status string `json:"status"`
		} `json:"conformance"`
	}
	s.json(http.MethodGet, fmt.Sprintf("/controller/nodes/%s/endpoints/%d", id, onOff), "", http.StatusOK, &epd)
	types := map[int]string{}
	for _, dt := range epd.DeviceTypes {
		types[dt.ID] = dt.Name
	}
	if !epd.Reachable || types[0x010A] != "OnOffPlugInUnit" || types[0x0013] != "BridgedNode" || epd.Tags == nil || len(epd.Tags) != 0 ||
		epd.Conformance == nil || epd.Conformance.Status != "clean" || len(epd.Clusters) == 0 {
		t.Fatalf("endpoint detail %s", mustJSON(t, epd))
	}
	for _, c := range epd.Clusters {
		for _, a := range c.Attributes {
			if a.Value != nil {
				t.Fatalf("the endpoint detail carries a value: %s", mustJSON(t, c))
			}
		}
	}
	type element struct {
		ID   int    `json:"id"`
		Name string `json:"name"`
	}
	var cd struct {
		Name          string `json:"name"`
		FeatureMapHex string `json:"feature_map_hex"`
		Features      []struct {
			Code  string `json:"code"`
			Title string `json:"title"`
			Bit   int    `json:"bit"`
		} `json:"features"`
		DataVersion *int64 `json:"data_version"`
		Attributes  []struct {
			ID    int             `json:"id"`
			Name  string          `json:"name"`
			Value json.RawMessage `json:"value"`
		} `json:"attributes"`
		Accepted []element `json:"accepted"`
	}
	s.json(http.MethodGet, fmt.Sprintf("/controller/nodes/%s/endpoints/%d/clusters/0x0006", id, onOff), "", http.StatusOK, &cd)
	var onOffValue string
	for _, a := range cd.Attributes {
		if a.ID == 0 && a.Name == "OnOff" {
			onOffValue = string(a.Value)
		}
	}
	if cd.Name != "OnOff" || cd.FeatureMapHex != "0x00000001" || len(cd.Features) != 1 || cd.Features[0].Code != "LT" ||
		cd.Features[0].Title != "Lighting" || cd.Features[0].Bit != 0 || cd.DataVersion == nil || onOffValue != "false" ||
		!slices.Contains(cd.Accepted, element{ID: 2, Name: "Toggle"}) {
		t.Fatalf("cluster detail %s", mustJSON(t, cd))
	}
	if st, out := s.call(http.MethodGet, fmt.Sprintf("/controller/nodes/%s/endpoints/%d/clusters/0x0300", id, onOff), ""); st != http.StatusNotFound {
		t.Fatalf("an absent cluster answers %d %s", st, out)
	}
	if st, out := s.call(http.MethodGet, "/controller/nodes/"+id+"/endpoints/99", ""); st != http.StatusNotFound {
		t.Fatalf("an absent endpoint answers %d %s", st, out)
	}

	// An invoke the plug answers, then the read shows it.
	s.json(http.MethodPost, "/controller/nodes/"+id+"/commands", fmt.Sprintf(`{"endpoint":%d,"cluster_hex":"0x0006","command_hex":"0x01"}`, onOff), http.StatusOK, &wr)
	if wr.Status != 0 {
		t.Fatalf("On status %#x", wr.Status)
	}

	var fabrics struct {
		Fabrics []struct {
			Own   bool   `json:"own"`
			Label string `json:"label"`
		} `json:"fabrics"`
	}
	s.json(http.MethodGet, "/controller/nodes/"+id+"/fabrics", "", http.StatusOK, &fabrics)
	if len(fabrics.Fabrics) != 1 || !fabrics.Fabrics[0].Own {
		t.Fatalf("fabrics %+v", fabrics)
	}
	if st, out := s.call(http.MethodGet, "/controller/nodes/"+id+"/icd", ""); st != http.StatusOK || !bytes.Contains(out, []byte(`"supported":false`)) {
		t.Fatalf("icd %d %s", st, out)
	}

	s.json(http.MethodDelete, "/controller/nodes/"+id, "", http.StatusNoContent, nil)
	s.waitEvent(fabricui.EventNodeRemoved)
	s.json(http.MethodGet, "/controller/nodes", "", http.StatusOK, &list)
	if len(list.Nodes) != 0 {
		t.Fatalf("nodes after decommission %+v", list)
	}
	if st, _ := s.call(http.MethodGet, "/controller/nodes/"+id, ""); st != http.StatusNotFound {
		t.Fatalf("decommissioned node answers %d", st)
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// eventRecord is one EventRecord of an event route.
type eventRecord struct {
	Number   int             `json:"number"`
	Priority string          `json:"priority"`
	Endpoint int             `json:"endpoint"`
	Cluster  string          `json:"cluster_hex"`
	Event    string          `json:"event_hex"`
	Name     string          `json:"name"`
	EpochMS  *int64          `json:"epoch_ms"`
	Data     json.RawMessage `json:"data"`
}

// events reads an event route.
func (s *ctrlSite) eventList(path string) []eventRecord {
	s.t.Helper()
	var l struct {
		Events []eventRecord `json:"events"`
	}
	s.json(http.MethodGet, path, "", http.StatusOK, &l)
	return l.Events
}

// find is the first event of cluster and event, nil without one.
func find(evs []eventRecord, cluster, event string) *eventRecord {
	for i := range evs {
		if evs[i].Cluster == cluster && evs[i].Event == event {
			return &evs[i]
		}
	}
	return nil
}

// endpointDetail is the part of an EndpointDetail the test reads.
type endpointDetail struct {
	Name        string `json:"name"`
	NodeLabel   string `json:"node_label"`
	UniqueID    string `json:"unique_id"`
	Parent      *int   `json:"parent_endpoint_id"`
	Parts       []int  `json:"parts"`
	Scope       string `json:"scope"`
	DeviceTypes []struct {
		ID       int    `json:"id"`
		Name     string `json:"name"`
		Revision int    `json:"revision"`
	} `json:"device_types"`
	Clusters []struct {
		ID         int    `json:"id"`
		Name       string `json:"name"`
		Revision   int    `json:"revision"`
		FeatureMap string `json:"feature_map_hex"`
		Features   []struct {
			Code string `json:"code"`
		} `json:"features"`
		DataVersion *int64 `json:"data_version"`
		Attributes  []struct {
			ID    int             `json:"id"`
			Name  string          `json:"name"`
			Value json.RawMessage `json:"value"`
		} `json:"attributes"`
		Accepted []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"accepted"`
	} `json:"clusters"`
	Decisions []struct {
		Endpoint string `json:"endpoint"`
	} `json:"decisions"`
}

// value is the JSON value of attribute attr of cluster in d; "" without one.
func (d *endpointDetail) value(cluster, attr int) string {
	for i := range d.Clusters {
		c := &d.Clusters[i]
		if c.ID != cluster {
			continue
		}
		for _, a := range c.Attributes {
			if a.ID == attr {
				return string(a.Value)
			}
		}
	}
	return ""
}

// TestEndToEnd_DetailsAndEvents: the node family's endpoint detail and
// event log and the controller family's event history, on the real
// adapters of a fabrictest pair — the root, the Aggregator and the plug
// with OnOff's value; an On the controller invokes reaches the node's
// attribute_changed and the plug's detail; the root's StartUp reaches the
// controller's history with the newly-commissioned read, and the plug's
// ReachableChanged with the default subscription.
func TestEndToEnd_DetailsAndEvents(t *testing.T) {
	s := newCtrlSite(t)
	changes := make(chan fabricui.AttributeChangedEvent, 64)
	defer s.dev.Node().Observe(fabricui.NodeObservers(func(_ context.Context, e fabricui.Event) {
		if c, ok := e.Data.(fabricui.AttributeChangedEvent); ok {
			select {
			case changes <- c:
			default:
			}
		}
	}, false))()
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	var added nodeDetail
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, &added)
	id := added.Node.NodeIDHex
	plugEP, ok := s.plug.EndpointNumber()
	if !ok {
		t.Fatal("the plug has no endpoint")
	}
	agg := s.dev.Node().Topology().Aggregator

	// The root and the Aggregator answer, each with its direct children.
	var root, aggr, plug endpointDetail
	s.json(http.MethodGet, "/node/endpoints/0", "", http.StatusOK, &root)
	if len(root.DeviceTypes) == 0 || root.DeviceTypes[0].Name != "RootNode" || root.DeviceTypes[0].Revision == 0 ||
		!slices.Equal(root.Parts, []int{int(agg)}) || root.Parent != nil || len(root.Decisions) == 0 || root.value(0x0028, 0x0003) == "" {
		t.Fatalf("root %s", mustJSON(t, root))
	}
	s.json(http.MethodGet, fmt.Sprintf("/node/endpoints/%d", agg), "", http.StatusOK, &aggr)
	if aggr.Name != "Aggregator" || !slices.Equal(aggr.Parts, []int{int(plugEP)}) || aggr.Parent != nil {
		t.Fatalf("aggregator %s", mustJSON(t, aggr))
	}
	// The plug: its device types, OnOff's value, feature and commands by
	// name, its parent, scope and decisions.
	s.json(http.MethodGet, fmt.Sprintf("/node/endpoints/%d", plugEP), "", http.StatusOK, &plug)
	if plug.Name != "Plug" || plug.Parent == nil || *plug.Parent != int(agg) || plug.Scope == "" || len(plug.Decisions) == 0 ||
		plug.value(0x0006, 0x0000) != "false" {
		t.Fatalf("plug %s", mustJSON(t, plug))
	}
	for i := range plug.Clusters {
		c := &plug.Clusters[i]
		if c.ID != 0x0006 {
			continue
		}
		if c.Name != "OnOff" || c.Revision == 0 || c.FeatureMap != "0x00000001" || len(c.Features) != 1 || c.Features[0].Code != "LT" ||
			c.DataVersion == nil || c.Attributes[0].Name != "OnOff" || !slices.ContainsFunc(c.Accepted, func(a struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		},
		) bool {
			return a.ID == 2 && a.Name == "Toggle"
		}) {
			t.Fatalf("plug OnOff %s", mustJSON(t, c))
		}
	}
	if st, out := s.call(http.MethodGet, "/node/endpoints/99", ""); st != http.StatusNotFound {
		t.Fatalf("an endpoint the node does not serve: %d %s", st, out)
	}
	// The endpoint list names the root and the Aggregator from the same
	// tree (Node.Endpoints), with the detail's parts.
	var list struct {
		Structural []struct {
			Endpoint int    `json:"endpoint_id"`
			Parent   *int   `json:"parent_endpoint_id"`
			Name     string `json:"name"`
			Parts    []int  `json:"parts"`
		} `json:"structural"`
	}
	s.json(http.MethodGet, "/node/endpoints", "", http.StatusOK, &list)
	if st := list.Structural; len(st) != 2 || st[0].Endpoint != 0 || st[0].Parent != nil || !slices.Equal(st[0].Parts, root.Parts) ||
		st[1].Endpoint != int(agg) || st[1].Parent != nil || st[1].Name != aggr.Name || !slices.Equal(st[1].Parts, aggr.Parts) {
		t.Fatalf("structural endpoints %s", mustJSON(t, list))
	}

	// The controller's On reaches the node: attribute_changed names
	// OnOff's attribute 0, the detail reads true.
	var wr struct {
		Status int `json:"status"`
	}
	s.json(http.MethodPost, "/controller/nodes/"+id+"/commands", fmt.Sprintf(`{"endpoint":%d,"cluster_hex":"0x0006","command_hex":"0x01"}`, plugEP), http.StatusOK, &wr)
	deadline := time.After(10 * time.Second)
	for seen := false; !seen; {
		select {
		case c := <-changes:
			seen = c.Endpoint == plugEP && c.ClusterHex == "0x0006" && slices.Contains(c.Attributes, "0x0000")
		case <-deadline:
			t.Fatal("no attribute_changed for the plug's OnOff")
		}
	}
	s.json(http.MethodGet, fmt.Sprintf("/node/endpoints/%d", plugEP), "", http.StatusOK, &plug)
	if plug.value(0x0006, 0x0000) != "true" {
		t.Fatalf("plug after On %s", mustJSON(t, plug))
	}

	// The root's StartUp: in the node's log and, read when the controller
	// commissioned the node, in the controller's history.
	startUp := find(s.eventList("/node/endpoints/0/events"), "0x0028", "0x0000")
	if startUp == nil || startUp.Name != "StartUp" || startUp.Priority != "critical" || startUp.EpochMS == nil ||
		!strings.Contains(string(startUp.Data), `"softwareVersion"`) {
		t.Fatalf("node StartUp %+v", startUp)
	}
	history := s.eventList("/controller/nodes/" + id + "/events")
	got := find(history, "0x0028", "0x0000")
	if got == nil || got.Number != startUp.Number || got.Name != "StartUp" || string(got.Data) != string(startUp.Data) {
		t.Fatalf("controller StartUp %+v, node's %+v", got, startUp)
	}
	last := history[len(history)-1].Number
	if newer := s.eventList(fmt.Sprintf("/controller/nodes/%s/events?since=%d", id, last+1)); len(newer) != 0 {
		t.Fatalf("events after the last %+v", newer)
	}

	// The plug's ReachableChanged reaches the controller through the
	// default subscription.
	s.json(http.MethodPost, "/controller/nodes/"+id+"/auto-subscribe", `{"enabled":true}`, http.StatusNoContent, nil)
	s.plug.SetReachable(context.Background(), false)
	reach := find(s.eventList(fmt.Sprintf("/node/endpoints/%d/events", plugEP)), "0x0039", "0x0003")
	if reach == nil || reach.Name != "ReachableChanged" || string(reach.Data) != `{"reachableNewValue":false}` {
		t.Fatalf("node ReachableChanged %+v", reach)
	}
	// The route reads the controller's memory, no interaction: it is
	// called while Eventually moves the site's clock to the report.
	got = nil
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := s.site.Eventually(ctx, "the plug's ReachableChanged in the controller's history", func() bool {
		got = find(s.rawEvents(fmt.Sprintf("/controller/nodes/%s/events?since=%d", id, last+1)), "0x0039", "0x0003")
		return got != nil
	}); err != nil {
		t.Fatal(err)
	}
	if got.Endpoint != int(plugEP) || got.Number != reach.Number || string(got.Data) != string(reach.Data) {
		t.Fatalf("controller ReachableChanged %+v, node's %+v", got, reach)
	}
}

// rawEvents reads an event route outside Site.Run; nil on any failure.
func (s *ctrlSite) rawEvents(path string) []eventRecord {
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, s.srv.URL+fabricui.DefaultPrefix+path, http.NoBody)
	if err != nil {
		return nil
	}
	req.Header.Set(fabricui.TokenHeader, s.token)
	resp, err := s.srv.Client().Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	var l struct {
		Events []eventRecord `json:"events"`
	}
	if resp.StatusCode != http.StatusOK || json.NewDecoder(resp.Body).Decode(&l) != nil {
		return nil
	}
	return l.Events
}

// commissioningIDMember is the id every commissioning_progress carries.
var commissioningIDMember = regexp.MustCompile(`,"commissioning_id":"[^"]*"`)

// termsRow is the register row of GeneralCommissioning's TC feature, the
// extension a node serves its terms behind (go-fabric node/config.go:
// 402-411 at v0.18.0, cluster/core/ahead.go:47 at v0.18.0).
const termsRow = "BD-chip-GeneralCommissioning-TermsAndConditions"

// termsPolicies serve the terms row; requireTerms makes the device
// require terms version 1, bit 1, under them.
var termsPolicies = surface.Policies{Version: testPolicies.Version, Extensions: surface.NewExtensions(termsRow)}

func requireTerms(cfg *node.Config) {
	cfg.Commissioning.TermsAndConditions = &node.TermsAndConditions{Version: 1, Acknowledgements: 1}
	cfg.Surface = termsPolicies
}

// controllerStream reads the controller stream's data lines of one event
// type until the test ends.
func (s *ctrlSite) controllerStream(typ string) <-chan string {
	s.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	s.t.Cleanup(cancel)
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, s.srv.URL+fabricui.DefaultPrefix+"/controller/stream", http.NoBody)
	req.Header.Set(fabricui.TokenHeader, s.token)
	resp, err := s.srv.Client().Do(req) //nolint:bodyclose // closed by the reader
	if err != nil {
		s.t.Fatal(err)
	}
	out := make(chan string, 256)
	connected := make(chan struct{})
	go func() {
		defer resp.Body.Close()
		sc := bufio.NewScanner(resp.Body)
		event := ""
		for sc.Scan() {
			line := sc.Text()
			if line == ": connected" {
				close(connected)
			}
			if e, ok := strings.CutPrefix(line, "event: "); ok {
				event = e
			}
			if d, ok := strings.CutPrefix(line, "data: "); ok && event == typ {
				select {
				case out <- d:
				default:
				}
			}
		}
	}()
	<-connected
	return out
}

// A device that requires Terms and Conditions refuses a commissioning
// without the acknowledgement early, after the information step and
// before ArmFailSafe (go-fabric commissioner.TermsRequiredError,
// controller/commissioner/errors.go:158-176 at v0.19.1) — 409
// terms_required with the device's version and a null deadline, and a
// commissioning_progress failed with the code — and the same device is
// commissioned by a second request with terms_and_conditions, which the
// flow's step 8.3 sends; the steps reach the controller stream as
// commissioning_progress (contract 0.8.0, issue #55).
func TestEndToEnd_TermsAndConditions(t *testing.T) {
	s := newCtrlSiteWith(t, ctrlSiteOptions{configure: requireTerms, surface: termsPolicies})
	progress := s.controllerStream(fabricui.EventCommissioningProgress)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	status, out := s.call(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual))
	var refused struct {
		Code             string  `json:"code"`
		Version          *int    `json:"version"`
		Acknowledgements *int    `json:"acknowledgements"`
		Deadline         *uint32 `json:"deadline"`
	}
	if err := json.Unmarshal(out, &refused); err != nil || status != http.StatusConflict || refused.Code != "terms_required" ||
		refused.Version == nil || *refused.Version != 1 || refused.Acknowledgements != nil || refused.Deadline != nil ||
		!strings.Contains(string(out), `"deadline":null`) {
		t.Fatalf("without terms: %d %s", status, out)
	}
	failed := time.After(10 * time.Second)
	for seen := false; !seen; {
		select {
		case d := <-progress:
			seen = strings.Contains(d, `"phase":"failed"`) && strings.Contains(d, `"detail":"terms_required"`)
		case <-failed:
			t.Fatal("no commissioning_progress failed with terms_required")
		}
	}

	var added nodeDetail
	s.json(http.MethodPost, "/controller/commission",
		fmt.Sprintf(`{"code":%q,"terms_and_conditions":{"version":1,"acknowledgements":1}}`, sp.Manual), http.StatusOK, &added)
	want := map[string]bool{
		`"name":"Discovery","phase":"succeeded"`:                                        false,
		`"name":"PASE","phase":"succeeded"`:                                             false,
		`"name":"GeneralCommissioning.ConfigureTCAcknowledgements","phase":"succeeded"`: false,
		`"name":"Subscribe","phase":"succeeded"`:                                        false,
	}
	deadline := time.After(10 * time.Second)
	for missing := len(want); missing > 0; {
		select {
		case d := <-progress:
			for k, seen := range want {
				if !seen && strings.Contains(d, k) {
					if !strings.HasPrefix(d, `{"phase":"started","step":`) {
						t.Fatalf("a step's event %s", d)
					}
					want[k] = true
					missing--
				}
			}
		case <-deadline:
			t.Fatalf("steps not seen: %v", want)
		}
	}
}

// With an update manager (controller.Config.OTA) the source observes it:
// a check reaches the controller stream as update with the kind
// check_finished (softwareupdate.Manager.Observe), and the handler
// publishes no update of its own.
func TestEndToEnd_UpdateEventsFromTheManager(t *testing.T) {
	s := newCtrlSiteWith(t, ctrlSiteOptions{ota: &controller.OTAConfig{}})
	if s.ctrl.SoftwareUpdates() == nil {
		t.Fatal("the controller has no update manager")
	}
	updates := s.controllerStream(fabricui.EventUpdate)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, nil)
	s.json(http.MethodPost, "/controller/updates/check", "", http.StatusOK, nil)
	deadline := time.After(10 * time.Second)
	var got []string
	for {
		select {
		case d := <-updates:
			got = append(got, d)
			if strings.Contains(d, `"update_kind":"check_finished"`) {
				for _, e := range got {
					if !strings.Contains(e, `"update_kind":`) {
						t.Fatalf("an update event without a kind: %v", got)
					}
				}
				return
			}
		case <-deadline:
			t.Fatalf("no check_finished; update events %v", got)
		}
	}
}

// A consent whose vendor or product differs from the node's is the request's
// error (400 bad_request), not the node's: go-fabric's
// softwareupdate.ErrMismatch is decided before any node is asked.
func TestEndToEnd_ConsentMismatchIsABadRequest(t *testing.T) {
	dir := t.TempDir()
	s := newCtrlSiteWith(t, ctrlSiteOptions{
		ota: &controller.OTAConfig{},
		// The device's OTA requestor makes it a node the manager updates.
		configure: func(cfg *node.Config) { cfg.OTA = &node.OTAConfig{Dir: dir, Applier: testApplier{}} },
	})
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, nil)
	s.waitEvent(fabricui.EventSubscription)
	nodes := s.src.Nodes()
	if len(nodes) != 1 {
		t.Fatalf("%d nodes", len(nodes))
	}
	b := nodes[0].Basic()
	body := func(product uint16) string {
		return fmt.Sprintf(`{"node_id_hex":"%016X","vendor_id":%d,"product_id":%d,"target_software_version":2}`, nodes[0].ID(), b.VendorID, product)
	}
	if status, out := s.call(http.MethodPost, "/controller/updates/consent", body(b.ProductID+1)); status != http.StatusBadRequest {
		t.Fatalf("mismatch: %d %s", status, out)
	}
	if status, out := s.call(http.MethodPost, "/controller/updates/consent", body(b.ProductID)); status != http.StatusNoContent {
		t.Fatalf("match: %d %s", status, out)
	}
}

// wifiDriver is the device's Wi-Fi interface for a BLE commissioning: every
// scan finds the network asked for, every connect succeeds
// (contract.WiFiDriver, contract/wifi.go:17-25 at v0.18.0; the pattern of
// go-fabric's controller/ble_test.go:24-38 at v0.18.0).
type wifiDriver struct{}

func (wifiDriver) ScanNetworks(_ context.Context, ssid []byte) (status uint8, debugText string, results []contract.WiFiScanResult) {
	return 0, "", []contract.WiFiScanResult{{SSID: bytes.Clone(ssid), BSSID: make([]byte, 6), Channel: 6}}
}

func (wifiDriver) ConnectNetwork(context.Context, []byte, []byte) (status uint8, debugText string, errorValue int32) {
	return 0, "", 0
}

// commissionEvents commissions with body and collects the
// commissioning_progress data lines until succeeded.
func (s *ctrlSite) commissionEvents(body string) []string {
	s.t.Helper()
	progress := s.controllerStream(fabricui.EventCommissioningProgress)
	s.json(http.MethodPost, "/controller/commission", body, http.StatusOK, nil)
	var got []string
	deadline := time.After(10 * time.Second)
	for {
		select {
		case d := <-progress:
			// The commissioning's id is drawn per request; the decisions
			// are compared without it.
			got = append(got, commissioningIDMember.ReplaceAllString(d, ""))
			if !strings.Contains(d, `"step":`) && strings.Contains(d, `"phase":"succeeded"`) {
				return got
			}
		case <-deadline:
			s.t.Fatalf("no succeeded after %v", got)
		}
	}
}

// The BLE decision over a real central (issue #49): a source whose template
// carries an in-memory central on the site's Wi-Fi device. With wifi_id named
// the stream says ble used and go-fabric's search over it starts
// (Discovery.BLE 2.1, controller/pair_race.go:25-26, :243 at v0.18.0); without
// an id the stream says no_network, the log has fabricui.pair.ble_skipped
// reason=no_network, no BLE search starts, and the device is commissioned over
// DNS-SD on the site's network.
func TestEndToEnd_BLEDecision(t *testing.T) {
	t.Run("named", func(t *testing.T) {
		var log bytes.Buffer
		s := newCtrlSiteWith(t, ctrlSiteOptions{ble: true, log: &log})
		sp, err := s.dev.Node().SetupPayload()
		if err != nil {
			t.Fatal(err)
		}
		got := s.commissionEvents(fmt.Sprintf(`{"code":%q,"wifi_id":"lab"}`, sp.Manual))
		if len(got) < 2 || got[1] != `{"phase":"started","ble":{"used":true},"seq":2,"cancellable":true}` {
			t.Fatalf("the decision %v", got)
		}
		if !slices.ContainsFunc(got, func(d string) bool { return strings.Contains(d, `"name":"Discovery.BLE","phase":"started"`) }) {
			t.Fatalf("no BLE search: %v", got)
		}
		if strings.Contains(log.String(), "fabricui.pair.ble_skipped") {
			t.Fatalf("a used central logged a skip: %s", log.String())
		}
	})
	t.Run("no network", func(t *testing.T) {
		var log bytes.Buffer
		s := newCtrlSiteWith(t, ctrlSiteOptions{ble: true, log: &log})
		sp, err := s.dev.Node().SetupPayload()
		if err != nil {
			t.Fatal(err)
		}
		got := s.commissionEvents(fmt.Sprintf(`{"code":%q}`, sp.Manual))
		if len(got) < 2 || got[1] != `{"phase":"started","ble":{"used":false,"reason":"no_network"},"seq":2,"cancellable":true}` {
			t.Fatalf("the decision %v", got)
		}
		if slices.ContainsFunc(got, func(d string) bool { return strings.Contains(d, `"name":"Discovery.BLE"`) }) {
			t.Fatalf("a BLE search without a network: %v", got)
		}
		if !strings.Contains(log.String(), "msg=fabricui.pair.ble_skipped reason=no_network") {
			t.Fatalf("no skip line: %s", log.String())
		}
		if strings.Contains(log.String(), sp.Manual) {
			t.Fatal("the code reached the log")
		}
	})
}

// A list write is REPLACE-ALL and one append per element (go-fabric
// client/interaction/write.go:259-275 at v0.22.2, one status per path). An
// element the node refuses — the root's UserLabel holds at most 255 labels —
// is the write's answer, not the REPLACE-ALL's success.
func TestEndToEnd_ChunkedListWriteAnswersTheRefusedElement(t *testing.T) {
	s := newCtrlSite(t)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	var added nodeDetail
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, &added)
	labels := make([]string, 0, 256)
	for i := range 256 {
		labels = append(labels, fmt.Sprintf(`{"label":"l%d","value":"v"}`, i))
	}
	body := `{"endpoint":0,"cluster_hex":"0x0041","attribute_hex":"0x0000","value":[` + strings.Join(labels, ",") + `]}`
	var wr struct {
		Status int `json:"status"`
	}
	s.json(http.MethodPut, "/controller/nodes/"+added.Node.NodeIDHex+"/attributes", body, http.StatusOK, &wr)
	if wr.Status == 0 {
		t.Fatal("a list write whose last element the node refused answered success")
	}
}

// The request's context ends after the commissioner finished, while the
// registry starts the node (step Subscribe 21.1): go-fabric's Pair returns the
// commissioned node with the error, and the node stays on the fabric. The
// adapter answers the node, not a failure.
func TestPair_ACommissioningThatHappenedIsNoFailure(t *testing.T) {
	s := newCtrlSite(t)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	var n fabricui.ControllerNode
	var perr error
	_ = s.site.Run(ctx, func(ctx context.Context) error {
		ctx, abort := context.WithCancel(ctx)
		defer abort()
		n, perr = s.src.Pair(ctx, sp.Manual, fabricui.PairOptions{Progress: func(_ context.Context, st fabricui.PairingStep) {
			if st.Number == 21 && st.Sub == 1 && st.Phase == "started" {
				abort() // the request ends here
			}
		}})
		return nil
	})
	if len(s.src.Nodes()) != 1 {
		t.Fatalf("the source lists %d nodes, want the commissioned one", len(s.src.Nodes()))
	}
	if perr != nil || n == nil {
		t.Fatalf("Pair answered %v for a commissioning that happened", perr)
	}
}

// A discovered device commissioned with the template's attestation policy
// unset is refused when its attestation fails, as the facade's Pair refuses
// it; with the policy set to accept it is commissioned. Either way the
// commissioning goes through go-fabric's pairing pipeline
// (Controller.Pair with controller.Discovered, go-fabric-ui#81): its start and outcome are in
// the diagnostic trace, and the refusal is one pair.failures.
func TestEndToEnd_CommissionDiscoveredRejectsFailedAttestationByDefault(t *testing.T) {
	for name, unset := range map[string]bool{"unset": true, "accept": false} {
		t.Run(name, func(t *testing.T) {
			metrics := &countingMetrics{}
			s := newCtrlSiteWith(t, ctrlSiteOptions{unsetPolicy: unset, metrics: metrics})
			sp, err := s.dev.Node().SetupPayload()
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
			defer cancel()
			var commissionErr error
			if err := s.site.Run(ctx, func(ctx context.Context) error {
				found, err := s.src.Discover(ctx, fabricui.DiscoverFilter{}, 5*time.Second)
				if err != nil {
					return err
				}
				if len(found) == 0 {
					return errors.New("no device discovered")
				}
				_, commissionErr = s.src.CommissionDiscovered(ctx, found[0], sp.Passcode, fabricui.PairOptions{})
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			committed := len(s.ctrl.Registry().Commissioned())
			trace := map[string]bool{}
			for _, e := range s.src.DiagnosticEvents() {
				if e.Kind == "pairing" {
					trace[e.Severity+" "+e.Message] = true
				}
			}
			if !trace["info Pairing started."] {
				t.Errorf("the pairing's start is not in the trace: %v", trace)
			}
			failures := metrics.counter(contract.MetricPairFailures)
			if unset {
				if !errors.Is(commissionErr, fabricui.ErrNodeFailed) || !strings.Contains(commissionErr.Error(), "attestation") || committed != 0 {
					t.Fatalf("error %v, %d commissioned; want the attestation refused and none", commissionErr, committed)
				}
				if failures != 1 {
					t.Errorf("pair.failures %d, want 1", failures)
				}
				if !slices.ContainsFunc(slices.Collect(maps.Keys(trace)), func(k string) bool { return strings.HasPrefix(k, "error Pairing failed") }) {
					t.Errorf("the failed pairing is not in the trace: %v", trace)
				}
				return
			}
			if commissionErr != nil || committed != 1 {
				t.Fatalf("error %v, %d commissioned", commissionErr, committed)
			}
			if failures != 0 {
				t.Errorf("pair.failures %d, want 0", failures)
			}
			if !slices.ContainsFunc(slices.Collect(maps.Keys(trace)), func(k string) bool { return strings.HasSuffix(k, " was paired.") }) {
				t.Errorf("the paired node is not in the trace: %v", trace)
			}
		})
	}
}

// countingMetrics counts the controller's counters.
type countingMetrics struct {
	mu       sync.Mutex
	counters map[string]int64
}

func (m *countingMetrics) Counter(_ context.Context, name string, delta int64, _ ...slog.Attr) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.counters == nil {
		m.counters = map[string]int64{}
	}
	m.counters[name] += delta
}

func (*countingMetrics) Gauge(context.Context, string, int64, ...slog.Attr) {}

func (m *countingMetrics) counter(name string) int64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.counters[name]
}

// A device already commissioned that is commissioned again through its
// discovered entry: go-fabric finds the existing node and refuses it
// (ErrAlreadyCommissioned) with the node beside the error. Nothing was
// commissioned by this call, so it is no success.
func TestCommissionDiscovered_ACommissionedNodeAgainIsNoSuccess(t *testing.T) {
	s := newCtrlSite(t)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	var err2 error
	var found []fabricui.Discovered
	if err := s.site.Run(ctx, func(ctx context.Context) error {
		var err error
		if found, err = s.src.Discover(ctx, fabricui.DiscoverFilter{}, 5*time.Second); err != nil {
			return err
		}
		if len(found) == 0 {
			return errors.New("no device discovered")
		}
		if _, err = s.src.CommissionDiscovered(ctx, found[0], sp.Passcode, fabricui.PairOptions{}); err != nil {
			return err
		}
		_, err2 = s.src.CommissionDiscovered(ctx, found[0], sp.Passcode, fabricui.PairOptions{})
		return nil
	}); err != nil {
		t.Fatalf("first commissioning: %v", err)
	}
	if err2 == nil {
		t.Fatal("a second commissioning of a node already commissioned answered success")
	}
}

// A closed controller is the host's state, not the request's fault: the
// commissioning answers 500 and the stream's progress fails with the plain
// "failed", not invalid_argument (go-fabric's controller.ErrClosed for a
// closed controller since v0.38.0).
func TestEndToEnd_ClosedControllerCommissionIs500(t *testing.T) {
	s := newCtrlSite(t)
	progress := s.controllerStream(fabricui.EventCommissioningProgress)
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := s.site.Run(ctx, s.ctrl.Close); err != nil {
		t.Fatal(err)
	}
	if status, out := s.call(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual)); status != http.StatusInternalServerError {
		t.Fatalf("closed controller: %d %s", status, out)
	}
	failed := time.After(10 * time.Second)
	for {
		select {
		case d := <-progress:
			if strings.Contains(d, `"phase":"failed"`) {
				if !strings.Contains(d, `"detail":"failed"`) {
					t.Fatalf("progress %s", d)
				}
				return
			}
		case <-failed:
			t.Fatal("no commissioning_progress failed")
		}
	}
}

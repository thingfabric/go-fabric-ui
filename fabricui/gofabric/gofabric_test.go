// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/client/discovery"
	"thingfabric.dev/go-fabric/cluster/spec/accesscontrol"
	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/controller/commissioner"
	"thingfabric.dev/go-fabric/controller/softwareupdate"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diag"
	"thingfabric.dev/go-fabric/diagreport"
	"thingfabric.dev/go-fabric/fabrictest"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// A dataset's network name comes from go-fabric's decoder; one that does
// not decode, or names no network, is an invalid credential.
func TestThreadDatasetName(t *testing.T) {
	// Network Name TLV (3) "Mesh", PAN ID TLV (1) 0x1234.
	ds, _ := hex.DecodeString("03044d657368" + "01021234")
	if name, err := ThreadDatasetName(ds); err != nil || name != "Mesh" {
		t.Fatalf("name %q, %v", name, err)
	}
	for _, bad := range []string{"0304", "01021234"} {
		b, _ := hex.DecodeString(bad)
		if _, err := ThreadDatasetName(b); !errors.Is(err, fabricui.ErrInvalidCredential) {
			t.Fatalf("%s: %v", bad, err)
		}
	}
	store := fabricui.NewMemoryCredentials(ThreadDatasetName)
	if _, err := store.SetThread(t.Context(), "t", []byte{0x03}); !errors.Is(err, fabricui.ErrInvalidCredential) {
		t.Fatalf("store accepted a broken dataset: %v", err)
	}
}

// Unbound hooks drop their events.
func TestHooks_UnboundResolveNoNode(t *testing.T) {
	h := NewHooks()
	h.updated(t.Context(), "n1")
	h.added(t.Context(), "n1")
	if _, ok := h.nodeID("n1"); ok {
		t.Fatal("an unbound hook resolved a node")
	}
}

func TestConnectionOf(t *testing.T) {
	for s, want := range map[client.ConnectionState]fabricui.ConnectionState{
		client.Connected:                 fabricui.ConnectionConnected,
		client.Disconnected:              fabricui.ConnectionDisconnected,
		client.Reconnecting:              fabricui.ConnectionReconnecting,
		client.WaitingForDeviceDiscovery: fabricui.ConnectionWaitingForDiscovery,
	} {
		if got := connectionOf(s); got != want {
			t.Errorf("%v: %s", s, got)
		}
	}
}

// The ACL list carries our fabric's index in every entry and null for an
// absent member, the wildcard; the routes' ids are the definition's.
func TestACLList(t *testing.T) {
	ep := datatype.EndpointNumber(1)
	list := aclList([]fabricui.ACLEntry{
		{Privilege: 5, AuthMode: 2, Subjects: []uint64{0x1B669}},
		{Privilege: 3, AuthMode: 2, Targets: []fabricui.ACLTarget{{Endpoint: &ep}}},
	}, 3)
	if len(list) != 2 || list[0].FabricIndex != 3 || list[0].Targets.Null != true || list[0].Subjects.Value[0] != 0x1B669 {
		t.Fatalf("entry 0 %+v", list[0])
	}
	if list[1].Subjects.Null != true || list[1].Targets.Value[0].Endpoint.Value != 1 || !list[1].Targets.Value[0].Cluster.Null {
		t.Fatalf("entry 1 %+v", list[1])
	}
	if accesscontrol.ClusterID != 0x001F || accesscontrol.AttrAcl != 0 {
		t.Fatal("AccessControl ids moved")
	}
}

// The discovered-device cache holds the last discovery's answers alone, and
// only while they are fresh: an older entry is found again instead.
func TestDiscoveredCache_LastAnswersWhileFresh(t *testing.T) {
	now := time.Date(2026, 11, 18, 12, 0, 0, 0, time.UTC)
	s := &source{now: func() time.Time { return now }}
	s.remember([]client.Device{{InstanceID: "a"}, {InstanceID: "b"}})
	s.remember([]client.Device{{InstanceID: "c"}})
	if _, ok := s.cached("a"); ok {
		t.Fatal("an earlier discovery's answer is still cached")
	}
	if d, ok := s.cached("c"); !ok || d.InstanceID != "c" {
		t.Fatalf("the last answer: %+v, %v", d, ok)
	}
	if len(s.discovered) != 1 {
		t.Fatalf("%d cached devices, want 1", len(s.discovered))
	}
	now = now.Add(discoveredMaxAge + time.Second)
	if _, ok := s.cached("c"); ok {
		t.Fatal("a stale answer is used")
	}
	s.forget("c")
	if len(s.discovered) != 0 {
		t.Fatal("forget left the device")
	}
}

func TestIdentifierOf(t *testing.T) {
	for _, f := range []fabricui.DiscoverFilter{
		{Kind: "any"},
		{Kind: "long_discriminator", Value: 3840},
		{Kind: "short_discriminator", Value: 15},
		{Kind: "vendor", Value: 0xFFF1},
		{Kind: "device_type", Value: 0x10A},
	} {
		if _, err := identifierOf(f); err != nil {
			t.Errorf("%+v: %v", f, err)
		}
	}
	for _, f := range []fabricui.DiscoverFilter{
		{Kind: "long_discriminator", Value: 0x1000},
		{Kind: "short_discriminator", Value: 16},
		{Kind: "vendor", Value: 0x10000},
		{Kind: "colour"},
	} {
		if _, err := identifierOf(f); !errors.Is(err, fabricui.ErrInvalidArgument) {
			t.Errorf("%+v: %v", f, err)
		}
	}
}

// termsOf is the request's acknowledgement, else the template's; the
// host's Edit is not involved (it runs after, in go-fabric's Pair).
func TestTermsOf(t *testing.T) {
	tmpl := &commissioner.TermsAndConditionsAcknowledgement{Version: 9, Acknowledgements: 9}
	got := termsOf(&fabricui.TermsAcknowledgement{Version: 1, Acknowledgements: 3}, tmpl)
	if got == nil || *got != (commissioner.TermsAndConditionsAcknowledgement{Version: 1, Acknowledgements: 3}) {
		t.Fatalf("request's terms: %+v", got)
	}
	if termsOf(nil, tmpl) != tmpl {
		t.Fatal("without the request's terms the template's are not kept")
	}
	if termsOf(nil, nil) != nil {
		t.Fatal("no terms anywhere is an acknowledgement")
	}
}

// commissionError makes go-fabric's *commissioner.TermsRequiredError, also
// wrapped, the port's *ErrTermsRequired with its version and deadline.
func TestCommissionErrorTermsRequired(t *testing.T) {
	deadline := uint32(852076800)
	err := commissionError(fmt.Errorf("pair: %w", &commissioner.TermsRequiredError{Version: 2, Deadline: &deadline}))
	var tr *fabricui.ErrTermsRequired
	if !errors.As(err, &tr) || tr.Version != 2 || tr.Deadline == nil || *tr.Deadline != deadline {
		t.Fatalf("%v", err)
	}
	if errors.Is(err, fabricui.ErrNodeFailed) {
		t.Fatal("a terms requirement is a node failure")
	}
}

// controller.ErrConfiguration is the host's state — a closed controller, the
// host's Pair template — so commissionError gives it no port kind: neither the
// request's 400 nor the node's 502, but 500 with the cause in the log. A
// pairing code's own fault stays 400.
func TestCommissionError_ConfigurationIsTheHosts(t *testing.T) {
	cfg := commissionError(fmt.Errorf("pair: %w", controller.ErrConfiguration))
	if !errors.Is(cfg, controller.ErrConfiguration) || errors.Is(cfg, fabricui.ErrInvalidArgument) || errors.Is(cfg, fabricui.ErrNodeFailed) {
		t.Fatalf("configuration: %v", cfg)
	}
	if code := commissionError(fmt.Errorf("parse: %w", controller.ErrPairingCode)); !errors.Is(code, fabricui.ErrInvalidArgument) {
		t.Fatalf("pairing code: %v", code)
	}
}

// A failed commissioning's report id survives the mapping to the port's
// kind, so the problem names it (contract 0.24.0): the kind stays
// testable with errors.Is, the id with diagreport.ReportID.
func TestCommissionError_KeepsTheReportID(t *testing.T) {
	for _, cause := range []error{controller.ErrNoDevice, controller.ErrPairingCode, controller.ErrConfiguration} {
		err := commissionError(fmt.Errorf("pair: %w", &diagreport.Error{ReportID: "00000000000000a7", Err: cause}))
		if id, ok := diagreport.ReportID(err); !ok || id != "00000000000000a7" {
			t.Errorf("%v: report id %q %v", cause, id, ok)
		}
	}
	if err := commissionError(fmt.Errorf("pair: %w", &diagreport.Error{ReportID: "a8", Err: controller.ErrNoDevice})); !errors.Is(err, fabricui.ErrNoDevice) {
		t.Errorf("kind lost: %v", err)
	}
	if _, ok := diagreport.ReportID(commissionError(controller.ErrNoDevice)); ok {
		t.Error("a report id without a report")
	}
}

// A closed controller answers every commissioning path with go-fabric's
// ErrClosed (v0.38.0; ErrConfiguration before), which reaches the handler
// without a port kind: the code path, the discovered path with a cached device
// and its re-discovery branch.
func TestSource_ClosedControllerIsNoRequestFault(t *testing.T) {
	site := fabrictest.NewSite(t, fabrictest.Options{})
	cfg := site.ControllerConfig(fabrictest.ControllerOptions{Label: "closed"})
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	var ctrl *controller.Controller
	if err := site.Run(ctx, func(ctx context.Context) (err error) {
		ctrl, err = controller.New(ctx, cfg)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if err := site.Run(ctx, ctrl.Close); err != nil {
		t.Fatal(err)
	}
	s := ControllerOf(ctrl, ControllerOptions{}).(*source)
	defer s.Close()
	s.remember([]client.Device{{InstanceID: "CACHED", Addresses: []discovery.Address{{IP: netip.MustParseAddr("::1"), Port: 5540}}}})
	for _, c := range []struct {
		name string
		run  func() error
	}{
		{"code", func() error { _, err := s.Pair(ctx, "34970112332", fabricui.PairOptions{}); return err }},
		{"cached device", func() error {
			_, err := s.CommissionDiscovered(ctx, fabricui.Discovered{InstanceName: "CACHED"}, 20202021, fabricui.PairOptions{})
			return err
		}},
		{"re-discovery", func() error {
			_, err := s.CommissionDiscovered(ctx, fabricui.Discovered{InstanceName: "GONE", LongDiscriminator: 3840, HasLongDiscriminator: true}, 20202021, fabricui.PairOptions{})
			return err
		}},
	} {
		err := c.run()
		if !errors.Is(err, controller.ErrClosed) || errors.Is(err, fabricui.ErrInvalidArgument) || errors.Is(err, fabricui.ErrNodeFailed) {
			t.Errorf("%s: %v", c.name, err)
		}
	}
}

// bleFor, every row of its table, and the precedence when several reasons hold
// — network_only before code_without_ble before no_network. Built from
// PairingCode values (bit 1 of a QR code's discovery capabilities is BLE,
// client/discovery/session.go:73-76 at v0.18.0), no parsing.
func TestBLEFor(t *testing.T) {
	manual := controller.PairingCode{Manual: true}
	qrBLE := controller.PairingCode{Capabilities: 2}
	qrIP := controller.PairingCode{Capabilities: 4}
	used := fabricui.BLEDecision{Used: true}
	skip := func(r fabricui.BLESkipReason) fabricui.BLEDecision { return fabricui.BLEDecision{Reason: r} }
	for _, c := range []struct {
		name                 string
		central              bool
		pc                   controller.PairingCode
		networkOnly, network bool
		want                 fabricui.BLEDecision
	}{
		{"no central, manual, network", false, manual, false, true, skip(fabricui.BLESkipNoCentral)},
		{"no central, network only", false, qrBLE, true, false, skip(fabricui.BLESkipNoCentral)},
		{"network only, manual", true, manual, true, true, skip(fabricui.BLESkipNetworkOnly)},
		{"network only over a QR without BLE", true, qrIP, true, true, skip(fabricui.BLESkipNetworkOnly)},
		{"QR without BLE", true, qrIP, false, true, skip(fabricui.BLESkipCode)},
		{"QR without BLE and no network", true, qrIP, false, false, skip(fabricui.BLESkipCode)},
		{"manual, no network", true, manual, false, false, skip(fabricui.BLESkipNoNetwork)},
		{"QR with BLE, no network", true, qrBLE, false, false, skip(fabricui.BLESkipNoNetwork)},
		{"manual, network", true, manual, false, true, used},
		{"QR with BLE, network", true, qrBLE, false, true, used},
	} {
		if got := bleFor(c.central, c.pc, c.networkOnly, c.network); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
}

// progressFor reports each step to the template's hook, then to the
// port's in the port's shape, the phase by name.
func TestProgressFor(t *testing.T) {
	var host []controller.PairingStep
	var port []fabricui.PairingStep
	fn := progressFor(func(_ context.Context, s controller.PairingStep) { host = append(host, s) }, func(_ context.Context, s fabricui.PairingStep) { port = append(port, s) })
	fn(t.Context(), controller.PairingStep{Number: 2, Sub: 2, Name: commissioner.StepPASE, Phase: commissioner.StepStarted})
	fn(t.Context(), controller.PairingStep{Number: 2, Sub: 2, Name: commissioner.StepPASE, Phase: commissioner.StepFailed, Err: errors.New("refused")})
	fn(t.Context(), controller.PairingStep{Number: 8, Sub: 3, Name: "GeneralCommissioning.ConfigureTCAcknowledgements", Phase: commissioner.StepSkipped})
	want := []fabricui.PairingStep{
		{Number: 2, Sub: 2, Name: "PASE", Phase: "started"},
		{Number: 2, Sub: 2, Name: "PASE", Phase: "failed"},
		{Number: 8, Sub: 3, Name: "GeneralCommissioning.ConfigureTCAcknowledgements", Phase: "skipped"},
	}
	if len(host) != 3 || !slices.Equal(port, want) {
		t.Fatalf("host %d, port %+v", len(host), port)
	}
	if progressFor(nil, nil) != nil {
		t.Fatal("no hook is a hook")
	}
}

// A manager's event is an update event with its kind, node, target
// version — none for a check of every node — and error text.
func TestUpdateEvent(t *testing.T) {
	peer := client.PeerAddress{NodeID: 0x11}
	target := softwareupdate.Target{VendorID: 0xFFF1, ProductID: 0x8001, TargetSoftwareVersion: 2}
	for _, c := range []struct {
		in   softwareupdate.UpdateEvent
		kind string
		ver  uint32
		err  string
	}{
		{softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateAvailable, Peer: peer, Target: target}, "available", 2, ""},
		{softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateCheckFinished, Err: errors.New("ledger down")}, "check_finished", 0, "ledger down"},
		{softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateFailed, Peer: peer, Target: target, Err: softwareupdate.ErrUpdateCancelled}, "failed", 2, softwareupdate.ErrUpdateCancelled.Error()},
		{softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateTransferStarted, Peer: peer, Target: target}, "transfer_started", 2, ""},
		// go-fabric v0.37.0 (contract 0.21.0): the withdrawn update's version.
		{softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateWithdrawn, Peer: peer, Target: target}, "withdrawn", 2, ""},
	} {
		got := updateEvent(&c.in)
		var ver uint32
		if got.UpdateVersion != nil {
			ver = *got.UpdateVersion
		}
		if got.Type != fabricui.EventUpdate || got.Node != c.in.Peer.NodeID || got.UpdateKind != c.kind || ver != c.ver || got.UpdateErr != c.err {
			t.Errorf("%v: %+v", c.in.Kind, got)
		}
		if !streamedUpdateKind(c.in.Kind) {
			t.Errorf("%v is not streamed", c.in.Kind)
		}
	}
	// Every kind the contract names is streamed (status since 0.31.0), and no
	// other.
	spec, err := os.ReadFile("../../contract/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	_, after, _ := strings.Cut(string(spec), "\n        update_kind:")
	_, after, _ = strings.Cut(after, "enum: [")
	enum, _, _ := strings.Cut(after, "]")
	kinds := strings.Split(enum, ", ")
	if !slices.Contains(kinds, "check_finished") {
		t.Fatalf("update_kind's enum reads %q", enum)
	}
	for k := softwareupdate.UpdateAvailable; k.String() != "unknown"; k++ {
		if named := slices.Contains(kinds, k.String()); named != streamedUpdateKind(k) {
			t.Errorf("%v: streamed %t, in the contract %t", k, streamedUpdateKind(k), named)
		}
	}
	if !updateEvent(&softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateFailed, Err: softwareupdate.ErrUpdateCancelled}).UpdateCancelled ||
		updateEvent(&softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateFailed, Err: softwareupdate.ErrNotApplied}).UpdateCancelled {
		t.Error("a withdrawn update and a failed one are not told apart")
	}
	// transfer_progress (contract 0.20.0) carries the bytes so far and
	// the length, nil while unknown; the other kinds carry neither.
	length := uint64(1024)
	got := updateEvent(&softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateTransferProgress, Peer: peer, Target: target, Transferred: 256, Length: &length})
	if !streamedUpdateKind(softwareupdate.UpdateTransferProgress) || got.UpdateKind != "transfer_progress" ||
		got.UpdateTransferred == nil || *got.UpdateTransferred != 256 || got.UpdateLength == nil || *got.UpdateLength != 1024 {
		t.Errorf("transfer_progress: %+v", got)
	}
	got = updateEvent(&softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateTransferProgress, Peer: peer, Target: target})
	if got.UpdateTransferred == nil || *got.UpdateTransferred != 0 || got.UpdateLength != nil {
		t.Errorf("transfer_progress without a length: %+v", got)
	}
	if got := updateEvent(&softwareupdate.UpdateEvent{Kind: softwareupdate.UpdateApplying, Peer: peer, Target: target}); got.UpdateTransferred != nil || got.UpdateLength != nil {
		t.Errorf("applying carries bytes: %+v", got)
	}
}

// diagnosticsOf maps go-fabric's snapshot one to one; a peer's state is
// client.ConnectionState's String in the contract's names, "" for one
// without a registered node or a name go-fabric adds later.
func TestDiagnosticsOf(t *testing.T) {
	for in, want := range map[string]fabricui.ConnectionState{
		"Connected": fabricui.ConnectionConnected, "Disconnected": fabricui.ConnectionDisconnected,
		"Reconnecting": fabricui.ConnectionReconnecting, "WaitingForDeviceDiscovery": fabricui.ConnectionWaitingForDiscovery,
		"": "", "Later": "",
	} {
		if got := peerStateOf(in); got != want {
			t.Errorf("peerStateOf(%q) = %q, want %q", in, got, want)
		}
	}
	at := time.Date(2026, 11, 10, 9, 0, 0, 0, time.UTC)
	got := diagnosticsOf(diag.SessionDiagnostics{
		AsOf:     at,
		Sessions: []diag.SessionInfo{{ID: 7, FabricIndex: 1, PeerNodeID: 0x11, CreatedAt: at, Resumed: true, Transport: "tcp", PeerLost: true}},
		Peers: []diag.PeerInfo{{
			FabricIndex: 1, NodeID: 0x11, Registered: true, State: "Reconnecting", TimeOffline: time.Minute,
			OperationalHost: "h.local", TCPUnsupported: true, DiscoveredNames: []string{"A-B"}, NextExpectedCheckIn: at, SessionIDs: []datatype.SessionID{7},
		}},
	})
	s, p := got.Sessions[0], got.Peers[0]
	if !got.AsOf.Equal(at) || s.ID != 7 || !s.Resumed || s.Transport != "tcp" || !s.PeerLost || !s.CreatedAt.Equal(at) ||
		p.State != fabricui.ConnectionReconnecting || p.TimeOffline != time.Minute || p.OperationalHost != "h.local" ||
		!p.TCPUnsupported || p.DiscoveredNames[0] != "A-B" || !p.NextExpectedCheckIn.Equal(at) || p.SessionIDs[0] != 7 {
		t.Fatalf("diagnosticsOf = %+v", got)
	}
	ev := diagnosticEventOf(&controller.DiagnosticEvent{At: at, Kind: "icd", Severity: "warning", Message: "m", Detail: map[string]string{"k": "v"}})
	if ev.Kind != "icd" || ev.Severity != "warning" || ev.Detail["k"] != "v" || !ev.At.Equal(at) {
		t.Fatalf("diagnosticEventOf = %+v", ev)
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// The controller's report fixtures, each against a fresh in-memory
// controller (contract 0.24.0): its start's report, a report it does not
// keep, an on-demand reachability report of the sleeping sensor, a kind it
// does not cut, and an update it holds no record of.
func TestReportFixtures_Controller(t *testing.T) {
	for _, name := range []string{
		"controller-diagnostic-report.200",
		"controller-diagnostic-report.404",
		"controller-diagnose.200",
		"controller-diagnose.400",
		"controller-diagnose.404",
	} {
		t.Run(name, func(t *testing.T) {
			_, mux, _ := controllerHandler(t, nil)
			runFixture(t, mux, name)
		})
	}
}

// A commissioning whose search found no device leaves a pairing report:
// the problem names it as report_id (controller-commission.404), the list
// holds it beside the start's, and its public variant reads back.
func TestReportFixtures_ControllerAfterFailedPairing(t *testing.T) {
	_, mux, _ := controllerHandler(t, nil)
	runFixture(t, mux, "controller-commission.404")
	runFixture(t, mux, "controller-diagnostic-reports.200")
	runFixture(t, mux, "controller-diagnostic-report.200-pairing")
	// The sensor's reachability report lists under its node only.
	if rec := do(t, mux, http.MethodPost, "/controller/diagnostic-reports", `{"kind":"reachability","node_id_hex":"12"}`); rec.Code != http.StatusOK {
		t.Fatalf("diagnose: %d %s", rec.Code, rec.Body)
	}
	runFixture(t, mux, "controller-diagnostic-reports.200-node")
}

// A source without reports answers 501 on the three routes, and its
// status says so.
func TestReportFixtures_ControllerWithoutReports(t *testing.T) {
	m := NewMemoryController()
	m.NoDiagnosticReports = true
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: m})
	runFixture(t, mux, "controller-diagnostic-reports.501")
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, "/controller/diagnostic-reports/0000000000000001", ""},
		{http.MethodPost, "/controller/diagnostic-reports", `{"kind":"startup"}`},
	} {
		if rec := do(t, mux, c.method, c.path, c.body); rec.Code != http.StatusNotImplemented {
			t.Errorf("%s %s: %d, want 501", c.method, c.path, rec.Code)
		}
	}
	var st struct {
		Capabilities struct {
			DiagnosticReports *bool `json:"diagnostic_reports"`
		} `json:"capabilities"`
	}
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/controller/status", "").Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st.Capabilities.DiagnosticReports == nil || *st.Capabilities.DiagnosticReports {
		t.Fatalf("capabilities.diagnostic_reports %v, want false", st.Capabilities.DiagnosticReports)
	}
}

// deviceReport is an in-memory report of the device side.
func deviceReport(n int, kind diagreport.Kind) *diagreport.Report {
	r := memoryReport(n, kind, diagreport.OutcomeFailed)
	r.Role = diagreport.RoleDevice
	return r
}

// reportNode is the fake node with a reachability report of fabric 1 (its
// controller went silent) and a command report of endpoint 3 (the host
// refused), and a cut that answers a new reachability report.
func reportNode() *fakeNode {
	n := sampleNode()
	n.diag = NewMemoryReports()
	reach := deviceReport(0xa1, diagreport.KindReachability)
	reach.Reachability = &diagreport.Reachability{Trigger: diagreport.TriggerOffline, FabricIndex: 1, NodeID: "000000000000ABCD", FabricPresent: true}
	reach.Diagnosis = diagreport.Describe(diagreport.CodeControllerSilent)
	reach.Diagnosis.Evidence = []string{"The fabric's last subscription ended 12 min ago; no Sigma1 followed."}
	reach.Fabrics = []diagreport.Fabric{{Index: 1, FabricID: "0000000000000001", AdminVendorID: 0x1349, Ecosystem: "Apple Home"}}
	n.diag.Keep(reach)
	cmd := deviceReport(0xa2, diagreport.KindCommand)
	cmd.Command = &diagreport.CommandRecord{Trigger: diagreport.TriggerHostFailure, Endpoint: 3}
	cmd.Diagnosis = diagreport.Describe(diagreport.CodeHostRefused)
	n.diag.Keep(cmd)
	n.cut = func(_ context.Context, req DiagnoseRequest) (*diagreport.Report, error) {
		r := deviceReport(0xa3, diagreport.KindReachability)
		r.Outcome = diagreport.OutcomeSucceeded
		r.Reachability = &diagreport.Reachability{Trigger: diagreport.TriggerOnDemand, FabricIndex: uint8(req.FabricIndex), Reachable: true, FabricPresent: true}
		n.diag.Keep(r)
		return r, nil
	}
	return n
}

// The node family's report fixtures (contract 0.24.0).
func TestReportFixtures_Node(t *testing.T) {
	for _, name := range []string{
		"node-diagnostic-reports.200",
		"node-diagnostic-report.200",
		"node-diagnostic-report.404",
		"node-diagnose.200",
		"node-diagnose.400",
	} {
		t.Run(name, func(t *testing.T) {
			_, mux := newTestHandler(t, testOptions{node: reportNode()})
			runFixture(t, mux, name)
		})
	}
	t.Run("node-diagnose.501", func(t *testing.T) {
		n := reportNode()
		n.cut = nil
		_, mux := newTestHandler(t, testOptions{node: n})
		runFixture(t, mux, "node-diagnose.501")
	})
}

// A report reads as Markdown and JSON, full and public, each an
// attachment named by kind, id and variant; public hides what full shows.
func TestReport_VariantsAndFormats(t *testing.T) {
	_, mux, _ := controllerHandler(t, nil)
	do(t, mux, http.MethodPost, "/controller/commission", `{"code":"12345678901"}`)
	const path = "/controller/diagnostic-reports/0000000000000002"
	for _, c := range []struct {
		query, ctype, file string
		hostname           bool
	}{
		{"", "application/json; charset=utf-8", "go-fabric-pairing-0000000000000002-public.json", false},
		{"?variant=full", "application/json; charset=utf-8", "go-fabric-pairing-0000000000000002-full.json", true},
		{"?format=markdown", "text/markdown; charset=utf-8", "go-fabric-pairing-0000000000000002-public.md", false},
		{"?format=markdown&variant=full", "text/markdown; charset=utf-8", "go-fabric-pairing-0000000000000002-full.md", false},
	} {
		rec := do(t, mux, http.MethodGet, path+c.query, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", c.query, rec.Code, rec.Body)
		}
		if got := rec.Header().Get("Content-Type"); got != c.ctype {
			t.Errorf("%s: Content-Type %q", c.query, got)
		}
		if got := rec.Header().Get("Content-Disposition"); got != `attachment; filename="`+c.file+`"` {
			t.Errorf("%s: Content-Disposition %q", c.query, got)
		}
		body := rec.Body.String()
		if strings.Contains(c.query, "markdown") {
			// The issue text names the schema and the code (concept v14 §I.7).
			for _, want := range []string{diagreport.SchemaID, "`device-not-found`"} {
				if !strings.Contains(body, want) {
					t.Errorf("%s: markdown lacks %q", c.query, want)
				}
			}
			continue
		}
		if got := strings.Contains(body, `"fabric-ui"`); got != c.hostname {
			t.Errorf("%s: host name in the report %v, want %v", c.query, got, c.hostname)
		}
		if got := strings.Contains(body, `"salt"`); got != c.hostname {
			t.Errorf("%s: salt in the report %v, want %v", c.query, got, c.hostname)
		}
	}
	for _, q := range []string{"?variant=secret", "?format=pdf"} {
		if rec := do(t, mux, http.MethodGet, path+q, ""); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", q, rec.Code)
		}
	}
}

// The failed commissioning_progress carries the report's id beside its
// kind (contract 0.24.0).
func TestCommission_FailedProgressCarriesTheReport(t *testing.T) {
	h, mux, _ := controllerHandler(t, nil)
	var got []controllerEventData
	unsub := h.subscribeController(func(ev Event) {
		if d, ok := ev.Data.(controllerEventData); ok && ev.Type == EventCommissioningProgress {
			got = append(got, d)
		}
	})
	defer unsub()
	if rec := do(t, mux, http.MethodPost, "/controller/commission", `{"code":"12345678901"}`); rec.Code != http.StatusNotFound {
		t.Fatalf("commission: %d", rec.Code)
	}
	last := got[len(got)-1]
	if last.Phase == nil || *last.Phase != "failed" || last.ReportID == nil || *last.ReportID != "0000000000000002" {
		t.Fatalf("last progress %+v", last)
	}
}

// Every kept report reaches both streams as diagnostic_report, with its
// head and its peer.
func TestStream_DiagnosticReport(t *testing.T) {
	h, mux, _ := controllerHandler(t, nil)
	var got []Event
	unsub := h.subscribeController(func(ev Event) {
		if ev.Type == EventDiagnosticReport {
			got = append(got, ev)
		}
	})
	if rec := do(t, mux, http.MethodPost, "/controller/diagnostic-reports", `{"kind":"reachability","node_id_hex":"12"}`); rec.Code != http.StatusOK {
		t.Fatalf("diagnose: %d", rec.Code)
	}
	unsub()
	if len(got) != 1 {
		t.Fatalf("controller events %d, want 1", len(got))
	}
	s := got[0].Data.(api.DiagnosticReportSummary)
	if s.Kind != "reachability" || s.NodeIDHex == nil || *s.NodeIDHex != "0000000000000012" || s.Code == nil || *s.Code != "icd-asleep" {
		t.Fatalf("summary %+v", s)
	}

	n := reportNode()
	hn, muxn := newTestHandler(t, testOptions{node: n})
	rec := record(hn)
	if r := do(t, muxn, http.MethodPost, "/node/diagnostic-reports", `{"kind":"reachability","fabric_index":1}`); r.Code != http.StatusOK {
		t.Fatalf("node diagnose: %d %s", r.Code, r.Body)
	}
	if !slices.Contains(rec.types(), EventDiagnosticReport) {
		t.Fatalf("node stream %v lacks diagnostic_report", rec.types())
	}
}

// The node family's list narrows by kind, fabric and endpoint, and refuses
// a malformed filter.
func TestNodeReports_Filters(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{node: reportNode()})
	ids := func(query string) []string {
		t.Helper()
		var l struct {
			Reports []struct {
				ID string `json:"id"`
			} `json:"reports"`
		}
		rec := do(t, mux, http.MethodGet, "/node/diagnostic-reports"+query, "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", query, rec.Code, rec.Body)
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &l); err != nil {
			t.Fatal(err)
		}
		out := make([]string, 0, len(l.Reports))
		for _, r := range l.Reports {
			out = append(out, r.ID)
		}
		return out
	}
	for q, want := range map[string][]string{
		"":                                  {"00000000000000a2", "00000000000000a1"},
		"?kind=command":                     {"00000000000000a2"},
		"?kind=camera":                      {},
		"?fabric_index=1":                   {"00000000000000a1"},
		"?endpoint=3":                       {"00000000000000a2"},
		"?endpoint=4":                       {},
		"?kind=reachability&fabric_index=1": {"00000000000000a1"},
	} {
		if got := ids(q); !slices.Equal(got, want) {
			t.Errorf("%q: %v, want %v", q, got, want)
		}
	}
	for _, q := range []string{"?kind=Pairing", "?fabric_index=0", "?fabric_index=x", "?endpoint=65535"} {
		if rec := do(t, mux, http.MethodGet, "/node/diagnostic-reports"+q, ""); rec.Code != http.StatusBadRequest {
			t.Errorf("%q: %d, want 400", q, rec.Code)
		}
	}
}

// diagnoseOf takes what each kind needs and refuses the rest.
func TestDiagnoseOf(t *testing.T) {
	ep := 3
	fi := 2
	id := "1A"
	since := time.Date(2026, 12, 15, 10, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		name string
		body string
		node bool
		ok   bool
	}{
		{"node reachability", `{"kind":"reachability","fabric_index":2}`, true, true},
		{"node reachability without fabric", `{"kind":"reachability"}`, true, false},
		{"node command", `{"kind":"command","endpoint":3,"since":"2026-12-15T10:00:00Z"}`, true, true},
		{"node command without endpoint", `{"kind":"command"}`, true, false},
		{"node own update", `{"kind":"update"}`, true, true},
		{"node requestor update", `{"kind":"update","node_id_hex":"1A","fabric_index":2}`, true, true},
		{"node requestor without fabric", `{"kind":"update","node_id_hex":"1A"}`, true, false},
		{"node composition with endpoint", `{"kind":"composition","endpoint":3}`, true, false},
		{"node startup", `{"kind":"startup"}`, true, true},
		{"node unknown", `{"kind":"camera"}`, true, false},
		{"controller reachability", `{"kind":"reachability","node_id_hex":"1A"}`, false, true},
		{"controller reachability without node", `{"kind":"reachability"}`, false, false},
		{"controller update with fabric", `{"kind":"update","node_id_hex":"1A","fabric_index":2}`, false, false},
		{"controller startup", `{"kind":"startup"}`, false, true},
		{"controller startup with node", `{"kind":"startup","node_id_hex":"1A"}`, false, false},
		{"controller composition", `{"kind":"composition"}`, false, false},
		{"controller bad node", `{"kind":"update","node_id_hex":"XYZ"}`, false, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			var b api.DiagnoseRequest
			if err := json.Unmarshal([]byte(c.body), &b); err != nil {
				t.Fatal(err)
			}
			req, err := diagnoseOf(&b, c.node)
			if (err == nil) != c.ok {
				t.Fatalf("err %v, want ok %v", err, c.ok)
			}
			if err != nil || !c.ok {
				return
			}
			if b.Endpoint != nil && (req.Endpoint == nil || int(*req.Endpoint) != ep) {
				t.Errorf("endpoint %v", req.Endpoint)
			}
			if b.FabricIndex != nil && int(req.FabricIndex) != fi {
				t.Errorf("fabric %d", req.FabricIndex)
			}
			if b.NodeIDHex != nil && *b.NodeIDHex == id && req.Node != 0x1A {
				t.Errorf("node %d", req.Node)
			}
			if b.Since != nil && !req.Since.Equal(since) {
				t.Errorf("since %v", req.Since)
			}
		})
	}
}

// The node's diagnose maps the facade's refusals: no recorder 501, a
// fabric it does not hold 404, an endpoint it does not serve 404.
func TestNodeDiagnose_Refusals(t *testing.T) {
	for _, c := range []struct {
		err  error
		want int
	}{
		{diagreport.ErrNoRecorder, http.StatusNotImplemented},
		{diagreport.ErrNoRecord, http.StatusNotFound},
		{ErrNoRecord, http.StatusNotFound},
		{ErrEndpointNotFound, http.StatusNotFound},
		{errors.New("boom"), http.StatusInternalServerError},
	} {
		n := reportNode()
		n.cut = func(context.Context, DiagnoseRequest) (*diagreport.Report, error) { return nil, c.err }
		_, mux := newTestHandler(t, testOptions{node: n})
		if rec := do(t, mux, http.MethodPost, "/node/diagnostic-reports", `{"kind":"composition"}`); rec.Code != c.want {
			t.Errorf("%v: %d, want %d", c.err, rec.Code, c.want)
		}
	}
	// The request reaches the cut as the body named it.
	n := reportNode()
	_, mux := newTestHandler(t, testOptions{node: n})
	do(t, mux, http.MethodPost, "/node/diagnostic-reports", `{"kind":"command","endpoint":3,"since":"2026-12-15T10:00:00Z"}`)
	if len(n.cuts) != 1 || n.cuts[0].Kind != DiagnoseCommand || n.cuts[0].Endpoint == nil || *n.cuts[0].Endpoint != 3 {
		t.Fatalf("cuts %+v", n.cuts)
	}
}

// A report's peer comes from its body: the controller's peer node, never
// the device side's own id; an OTA record's requestor; a command's
// endpoint; a public variant's hashed id is none.
func TestPeerOf(t *testing.T) {
	ctl := &diagreport.Report{Role: diagreport.RoleController, Reachability: &diagreport.Reachability{Trigger: "offline", FabricIndex: 1, NodeID: "0000000000000012"}}
	if p := peerOf(ctl); p.node != 0x12 || p.fabric != 1 || p.trigger != "offline" {
		t.Errorf("controller reachability %+v", p)
	}
	dev := &diagreport.Report{Role: diagreport.RoleDevice, Reachability: &diagreport.Reachability{FabricIndex: 2, NodeID: "0000000000000012"}}
	if p := peerOf(dev); p.node != 0 || p.fabric != 2 {
		t.Errorf("device reachability %+v", p)
	}
	ota := &diagreport.Report{OTA: &diagreport.OTARecord{Trigger: "update-ended", Peer: "00000000000000AB", FabricIndex: 3}}
	if p := peerOf(ota); p.node != 0xAB || p.fabric != 3 {
		t.Errorf("ota %+v", p)
	}
	cmd := &diagreport.Report{Command: &diagreport.CommandRecord{Endpoint: 7}}
	if p := peerOf(cmd); p.endpoint == nil || *p.endpoint != datatype.EndpointNumber(7) {
		t.Errorf("command %+v", p)
	}
	if got := hexNode("node-3d6ebf20"); got != 0 {
		t.Errorf("a hash read as node %d", got)
	}
}

// Both statuses carry the host's issue URL (contract 0.24.0).
func TestStatus_IssueURL(t *testing.T) {
	const url = "https://example.org/issues/new?title={title}&body={body}"
	_, mux := newTestHandler(t, testOptions{issueURL: url, controller: NewMemoryController()})
	for _, path := range []string{"/node/status", "/controller/status"} {
		var st struct {
			IssueURL string `json:"issue_url"`
		}
		if err := json.Unmarshal(do(t, mux, http.MethodGet, path, "").Body.Bytes(), &st); err != nil {
			t.Fatal(err)
		}
		if st.IssueURL != url {
			t.Errorf("%s: issue_url %q", path, st.IssueURL)
		}
	}
}

// A pending node serves no report and cuts none.
func TestPendingNode_Reports(t *testing.T) {
	var p pendingNode
	if p.DiagnosticReports("") != nil {
		t.Error("reports while pending")
	}
	if _, ok := p.DiagnosticReport("x"); ok {
		t.Error("a report while pending")
	}
	p.OnDiagnosticReport(nil)()
	ctx := context.Background()
	for _, f := range []func() error{
		func() error { _, err := p.DiagnoseReachability(ctx, 1); return err },
		func() error { _, err := p.DiagnoseComposition(ctx); return err },
		func() error { _, err := p.DiagnoseCommand(ctx, 1, time.Time{}); return err },
		func() error { _, err := p.DiagnoseUpdate(ctx, node.OTAPeer{}); return err },
		func() error { _, err := p.DiagnoseOwnUpdate(ctx); return err },
		func() error { _, err := p.DiagnoseStartup(ctx); return err },
	} {
		if err := f(); !errors.Is(err, ErrNodePending) {
			t.Errorf("err %v, want ErrNodePending", err)
		}
	}
}

// The memory keeper holds 20 reports per kind, the oldest dropped first,
// and another kind's reports stay.
func TestMemoryReports_BoundedPerKind(t *testing.T) {
	m := NewMemoryReports()
	m.Keep(memoryReport(1, diagreport.KindStartup, diagreport.OutcomeSucceeded))
	for i := 2; i <= 26; i++ {
		m.Keep(memoryReport(i, diagreport.KindPairing, diagreport.OutcomeFailed))
	}
	if got := len(m.DiagnosticReports(diagreport.KindPairing)); got != memoryReportsPerKind {
		t.Fatalf("pairing reports %d, want %d", got, memoryReportsPerKind)
	}
	if _, ok := m.DiagnosticReport(fmt.Sprintf("%016x", 6)); ok {
		t.Error("the oldest pairing report stayed")
	}
	if _, ok := m.DiagnosticReport(fmt.Sprintf("%016x", 7)); !ok {
		t.Error("the 20th newest pairing report went")
	}
	if got := len(m.DiagnosticReports(diagreport.KindStartup)); got != 1 {
		t.Errorf("startup reports %d, want 1", got)
	}
}

// A diagnosis that reaches a node the host made pending answers 503
// node_pending, as every node route does.
func TestNodeDiagnose_PendingNode(t *testing.T) {
	n := reportNode()
	n.cut = func(context.Context, DiagnoseRequest) (*diagreport.Report, error) { return nil, ErrNodePending }
	_, mux := newTestHandler(t, testOptions{node: n})
	rec := do(t, mux, http.MethodPost, "/node/diagnostic-reports", `{"kind":"startup"}`)
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"node_pending"`) {
		t.Fatalf("%d %s, want 503 node_pending", rec.Code, rec.Body)
	}
}

// valueKeeper is a keeper that is not a pointer: its peers are read for
// every listing, never cached, and nothing panics.
type valueKeeper struct{ m *MemoryReports }

func (v valueKeeper) DiagnosticReports(k diagreport.Kind) []diagreport.Summary {
	return v.m.DiagnosticReports(k)
}

func (v valueKeeper) DiagnosticReport(id string) (*diagreport.Report, bool) {
	return v.m.DiagnosticReport(id)
}

func (v valueKeeper) OnDiagnosticReport(fn func(diagreport.Summary)) func() {
	return v.m.OnDiagnosticReport(fn)
}

func TestPeerKey_PointerIdentityOnly(t *testing.T) {
	m := NewMemoryReports()
	r := memoryReport(1, diagreport.KindCommand, diagreport.OutcomeFailed)
	r.Command = &diagreport.CommandRecord{Endpoint: 4}
	m.Keep(r)
	if _, ok := peerKeyOf(valueKeeper{m}, &diagreport.Summary{ID: r.ID}); ok {
		t.Error("a value keeper was cached")
	}
	if _, ok := peerKeyOf(m, &diagreport.Summary{ID: r.ID}); !ok {
		t.Error("a pointer keeper was not cached")
	}
	l := DiagnosticReportsOf(valueKeeper{m}, nil).Reports("")
	if len(l) != 1 || l[0].Endpoint == nil || *l[0].Endpoint != 4 {
		t.Fatalf("summaries %+v", l)
	}
}

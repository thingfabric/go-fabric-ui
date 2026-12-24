// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"

	"thingfabric.dev/go-fabric/diagreport"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// hostKindSource is a host's report source: inner's reports, and the
// host's kinds it declares, whose cuts it records and answers itself.
type hostKindSource struct {
	DiagnosticReportSource
	kinds []string
	mu    *sync.Mutex
	got   *[]DiagnoseRequest
}

func newHostKindSource(inner DiagnosticReportSource, kinds ...string) hostKindSource {
	return hostKindSource{DiagnosticReportSource: inner, kinds: kinds, mu: new(sync.Mutex), got: new([]DiagnoseRequest)}
}

func (s hostKindSource) DiagnoseKinds() []string { return s.kinds }

func (s hostKindSource) Diagnose(ctx context.Context, req DiagnoseRequest) (ReportDocument, error) {
	if !slices.Contains(s.kinds, req.Kind) {
		return s.DiagnosticReportSource.Diagnose(ctx, req)
	}
	s.mu.Lock()
	*s.got = append(*s.got, req)
	s.mu.Unlock()
	return ReportDocumentOf(memoryReport(0xb1, diagreport.Kind(req.Kind), diagreport.OutcomeSucceeded)), nil
}

func (s hostKindSource) cuts() []DiagnoseRequest {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(*s.got)
}

// The declared kinds are cleaned: not a report kind, one of go-fabric's
// and a repeat are dropped; a source without the port declares none.
func TestHostDiagnoseKinds(t *testing.T) {
	src := newHostKindSource(DiagnosticReportsOf(NewMemoryReports(), nil), "server", "Server", "startup", "ota", "", "host-check", "server", strings.Repeat("a", 33))
	if got := hostDiagnoseKinds(src); !slices.Equal(got, []string{"server", "host-check"}) {
		t.Fatalf("kinds %v", got)
	}
	if got := hostDiagnoseKinds(DiagnosticReportsOf(NewMemoryReports(), nil)); got != nil {
		t.Fatalf("a source without HostDiagnoser declares %v", got)
	}
}

// A declared host kind passes either family with its members
// range-checked; the controller's refusal of the node family's members
// stands, an undeclared kind is refused as before, and go-fabric's kinds
// keep their rules.
func TestDiagnoseOf_HostKinds(t *testing.T) {
	host := []string{"server"}
	for _, c := range []struct {
		name string
		body string
		node bool
		ok   bool
	}{
		{"node server", `{"kind":"server"}`, true, true},
		{"node server with fabric", `{"kind":"server","fabric_index":2}`, true, true},
		{"node server bad fabric", `{"kind":"server","fabric_index":255}`, true, false},
		{"node undeclared", `{"kind":"host-check"}`, true, false},
		{"node reachability still needs fabric", `{"kind":"reachability"}`, true, false},
		{"controller server", `{"kind":"server"}`, false, true},
		{"controller server with node", `{"kind":"server","node_id_hex":"1A"}`, false, true},
		{"controller server with fabric", `{"kind":"server","fabric_index":2}`, false, false},
		{"controller undeclared", `{"kind":"host-check"}`, false, false},
		{"controller composition still refused", `{"kind":"composition"}`, false, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			var b api.DiagnoseRequest
			if err := json.Unmarshal([]byte(c.body), &b); err != nil {
				t.Fatal(err)
			}
			req, err := diagnoseOf(&b, c.node, host)
			if (err == nil) != c.ok {
				t.Fatalf("err %v, want ok %v", err, c.ok)
			}
			if err == nil && req.Kind != b.Kind {
				t.Fatalf("kind %q", req.Kind)
			}
		})
	}
}

// The node routes list the declared kinds, pass a POST of one to the
// host's source with its members, refuse an undeclared one before the
// source sees it, and cut go-fabric's kinds through the node as before.
func TestNodeRoutes_HostKinds(t *testing.T) {
	n := reportNode()
	src := newHostKindSource(n.reports(), "server")
	_, mux := newTestHandler(t, testOptions{node: n, nodeReports: src})
	runFixture(t, mux, "node-diagnostic-reports.200-host-kinds")

	rec := do(t, mux, http.MethodPost, "/node/diagnostic-reports", `{"kind":"server","fabric_index":1}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("server: %d %s", rec.Code, rec.Body)
	}
	if got := src.cuts(); len(got) != 1 || got[0].Kind != "server" || got[0].FabricIndex != 1 {
		t.Fatalf("the source got %+v", got)
	}
	rec = do(t, mux, http.MethodPost, "/node/diagnostic-reports", `{"kind":"host-check"}`)
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), `\"host-check\" is not reachability, composition, command, update or startup`) {
		t.Fatalf("undeclared: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, mux, http.MethodPost, "/node/diagnostic-reports", `{"kind":"reachability","fabric_index":1}`); rec.Code != http.StatusOK {
		t.Fatalf("reachability: %d %s", rec.Code, rec.Body)
	}
	if len(src.cuts()) != 1 {
		t.Fatalf("go-fabric's kind reached the host's cut: %+v", src.cuts())
	}

	// Without the host's source the node's pages neither list nor cut it.
	_, plain := newTestHandler(t, testOptions{node: reportNode()})
	if rec := do(t, plain, http.MethodPost, "/node/diagnostic-reports", `{"kind":"server"}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("server without a host source: %d %s", rec.Code, rec.Body)
	}
	if strings.Contains(do(t, plain, http.MethodGet, "/node/diagnostic-reports", "").Body.String(), "diagnose_kinds") {
		t.Fatal("a node without a host source lists diagnose_kinds")
	}
}

// hostController is a controller whose report source is a host's.
type hostController struct {
	*MemoryController
	rs DiagnosticReportSource
}

func (c hostController) DiagnosticReports() DiagnosticReportSource { return c.rs }

// The controller routes apply the same rule to ControllerSource's
// source: listed, passed with node_id_hex (a node it has commissioned),
// the node family's members refused, an undeclared kind refused.
func TestControllerRoutes_HostKinds(t *testing.T) {
	m := NewMemoryController()
	src := newHostKindSource(m.DiagnosticReports(), "server")
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: hostController{m, src}})

	var l api.DiagnosticReportList
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/controller/diagnostic-reports", "").Body.Bytes(), &l); err != nil {
		t.Fatal(err)
	}
	if l.DiagnoseKinds == nil || !slices.Equal(*l.DiagnoseKinds, []string{"server"}) {
		t.Fatalf("diagnose_kinds %v", l.DiagnoseKinds)
	}
	for _, c := range []struct {
		body string
		want int
	}{
		{`{"kind":"server"}`, http.StatusOK},
		{`{"kind":"server","node_id_hex":"12"}`, http.StatusOK},
		{`{"kind":"server","node_id_hex":"FFFF"}`, http.StatusNotFound},
		{`{"kind":"server","fabric_index":1}`, http.StatusBadRequest},
		{`{"kind":"host-check"}`, http.StatusBadRequest},
		{`{"kind":"startup"}`, http.StatusOK},
	} {
		if rec := do(t, mux, http.MethodPost, "/controller/diagnostic-reports", c.body); rec.Code != c.want {
			t.Errorf("%s: %d, want %d; %s", c.body, rec.Code, c.want, rec.Body)
		}
	}
	got := src.cuts()
	if len(got) != 2 || got[0].Node != 0 || got[1].Node != 0x12 {
		t.Fatalf("the source got %+v", got)
	}
}

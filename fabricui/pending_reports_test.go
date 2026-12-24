// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"thingfabric.dev/go-fabric/diagreport"
)

// pendingStartReport is the report of a failed start a host keeps while
// its node is pending (issue 139): the port was taken.
const pendingStartReport = "00000000000000c1"

// failedStart is pendingStartReport: a device's start that failed on a
// port in use.
func failedStart() *diagreport.Report {
	r := memoryReport(0xc1, diagreport.KindStartup, diagreport.OutcomeFailed)
	r.Role = diagreport.RoleDevice
	r.Startup = &diagreport.Startup{Trigger: diagreport.TriggerStart}
	r.Diagnosis = diagreport.Describe(diagreport.CodePortInUse)
	return r
}

// pendingSource is a host's report source over a pending switch: the
// failed start kept in memory, the switch's own cuts (which refuse while
// pending) and the host's kind host-check.
func pendingSource(sw *NodeSwitch) (*MemoryReports, hostKindSource) {
	mem := NewMemoryReports()
	mem.Keep(context.Background(), failedStart())
	return mem, newHostKindSource(DiagnosticReportsOf(mem, nodeDiagnose(sw)), "host-check")
}

// pendingReportsHandler is a host-mode handler whose default node and
// node "second" are pending switches, with the host's report sources
// when withSource holds.
func pendingReportsHandler(t *testing.T, withSource bool) (*handler, *http.ServeMux, *MemoryReports) {
	t.Helper()
	sw := NewPendingNodeSwitch(NodePending{Reason: "The node failed to start.", Since: pendingSinceTest, ReportID: pendingStartReport})
	second := NewPendingNodeSwitch(NodePending{Reason: "Second failed to start.", Since: pendingSinceTest})
	opts := Options{
		AllowedHosts: []string{"example.com"}, Node: sw,
		Nodes: []NodeEntry{{Key: "second", Source: second}},
		Admin: func(*http.Request) bool { return true },
	}
	var mem *MemoryReports
	if withSource {
		var src hostKindSource
		mem, src = pendingSource(sw)
		opts.NodeReports = src
		_, opts.Nodes[0].Reports = pendingSource(second)
	}
	h, err := newHandler(opts)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	h.register(mux)
	return h, mux, mem
}

// A pending node with a host report source serves it on the three report
// routes — the list, the report in both variants and formats, a cut of
// the host's own kind — on the default node and on a NodeEntry; a cut of
// go-fabric's kinds reaches the pending switch and answers 503
// node_pending; the status names the report that explains the state.
func TestPendingReports_HostSource(t *testing.T) {
	_, mux, _ := pendingReportsHandler(t, true)
	runFixture(t, mux, "node-diagnostic-reports.200-pending")
	for _, base := range []string{"/node", "/nodes/default", "/nodes/second"} {
		var l struct {
			Reports []struct{ ID, Kind, Code string } `json:"reports"`
		}
		rec := do(t, mux, http.MethodGet, base+"/diagnostic-reports", "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s list: %d %s", base, rec.Code, rec.Body)
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &l); err != nil {
			t.Fatal(err)
		}
		if len(l.Reports) != 1 || l.Reports[0].ID != pendingStartReport || l.Reports[0].Code != "port-in-use" {
			t.Fatalf("%s list %+v", base, l.Reports)
		}
		for _, q := range []string{"?variant=full", "?variant=public", "?variant=public&format=markdown"} {
			if rec := do(t, mux, http.MethodGet, base+"/diagnostic-reports/"+pendingStartReport+q, ""); rec.Code != http.StatusOK {
				t.Errorf("%s report%s: %d %s", base, q, rec.Code, rec.Body)
			}
		}
		if rec := do(t, mux, http.MethodPost, base+"/diagnostic-reports", `{"kind":"host-check"}`); rec.Code != http.StatusOK {
			t.Errorf("%s host-check: %d %s", base, rec.Code, rec.Body)
		}
		rec = do(t, mux, http.MethodPost, base+"/diagnostic-reports", `{"kind":"startup"}`)
		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("%s startup: %d %s, want 503", base, rec.Code, rec.Body)
		}
		if p := problemOf(t, rec); p.Code != codeNodePending {
			t.Errorf("%s startup: %+v, want node_pending", base, p)
		}
	}
	var st struct {
		State         string `json:"state"`
		PendingReport string `json:"pending_report"`
	}
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/node/status", "").Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st.State != "pending" || st.PendingReport != pendingStartReport {
		t.Fatalf("status %+v", st)
	}
	// The NodeEntry's switch names no report.
	if b := do(t, mux, http.MethodGet, "/nodes/second/status", "").Body.String(); strings.Contains(b, "pending_report") {
		t.Fatalf("second's status names a report: %s", b)
	}
}

// Without a host report source a pending node answers the three report
// routes 503 node_pending with its reason, as before (the negative
// control of TestPendingReports_HostSource).
func TestPendingReports_WithoutSource(t *testing.T) {
	_, mux, _ := pendingReportsHandler(t, false)
	for _, c := range []struct{ base, reason string }{
		{"/node", "The node failed to start."},
		{"/nodes/second", "Second failed to start."},
	} {
		for _, rt := range []struct{ method, path, body string }{
			{http.MethodGet, "/diagnostic-reports", ""},
			{http.MethodGet, "/diagnostic-reports/" + pendingStartReport, ""},
			{http.MethodPost, "/diagnostic-reports", `{"kind":"startup"}`},
		} {
			rec := do(t, mux, rt.method, c.base+rt.path, rt.body)
			if rec.Code != http.StatusServiceUnavailable {
				t.Errorf("%s %s%s: %d %s, want 503", rt.method, c.base, rt.path, rec.Code, rec.Body)
				continue
			}
			if p := problemOf(t, rec); p.Code != codeNodePending || p.Detail != c.reason {
				t.Errorf("%s %s%s: %+v", rt.method, c.base, rt.path, p)
			}
		}
	}
}

// A NodePending.ReportID that is no report id is not named.
func TestPendingReports_MalformedReportIDIsNotNamed(t *testing.T) {
	_, mux := pendingHandler(t, NewPendingNodeSwitch(NodePending{Reason: "x", ReportID: "../etc"}), nil)
	if b := do(t, mux, http.MethodGet, "/node/status", "").Body.String(); strings.Contains(b, "pending_report") {
		t.Fatalf("status names a malformed report id: %s", b)
	}
}

// The node stream carries diagnostic_report from the host's source while
// the node is pending.
func TestPendingReports_Stream(t *testing.T) {
	h, _, mem := pendingReportsHandler(t, true)
	rec := record(h)
	r := failedStart()
	r.ID = "00000000000000c2"
	mem.Keep(t.Context(), r)
	if !slices.Contains(rec.types(), EventDiagnosticReport) {
		t.Fatalf("pending node's stream %v lacks diagnostic_report", rec.types())
	}
}

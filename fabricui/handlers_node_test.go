// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Ported from openccu-loom internal/north/rest/handlers/matter_test.go,
// matter_exposures_test.go and matter_maintenance_test.go at b40b289a:
// the fabric, status, revoke and maintenance cases, renamed onto the node
// routes. Each test names the loom test it ports.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"
)

// Ports TestMatterStatus_NilReader_Returns200_Disabled.
func TestStatus_NoNode_Returns200Disabled(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true, admin: func(*http.Request) bool { return true }})
	runFixture(t, mux, "node-status.200-disabled")
}

// Ports TestMatterStatus_WithReader_Returns200_WithSnapshot.
func TestStatus_WithNode_Returns200WithSnapshot(t *testing.T) {
	n := sampleNode()
	n.open, n.duration = true, 300
	_, mux := newTestHandler(t, testOptions{
		node: n, exposure: newMemoryProvider(), admin: func(*http.Request) bool { return true },
		warnings: sampleWarnings, counters: sampleCounters,
	})
	runFixture(t, mux, "node-status.200")
}

// sampleWarnings are the host findings of the node-status.200 fixture:
// one with the time the host first saw it, one without.
func sampleWarnings(context.Context) []Warning {
	return []Warning{
		{Code: "label_unresolved", Message: `The label "Basement" names no item.`, Since: testNow.Add(-time.Hour)},
		{Code: "rule_unused", Message: "The rule for remotes matches no item."},
	}
}

// sampleCounters are the host counters of the node-status.200 fixture.
func sampleCounters(context.Context) []Counter {
	return []Counter{{Code: "discards", Value: 3, Message: "Commands answered with success that acted on nothing."}}
}

// The counters are omitted without the hook, an empty list when the host
// reports none, reported by a host without a node and on a registry
// node's status too (contract 0.8.0).
func TestStatus_Counters(t *testing.T) {
	get := func(o testOptions, path string) map[string]json.RawMessage {
		t.Helper()
		o.admin = func(*http.Request) bool { return true }
		_, mux := newTestHandler(t, o)
		rec := do(t, mux, http.MethodGet, path, "")
		var m map[string]json.RawMessage
		if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
			t.Fatal(err)
		}
		return m
	}
	if c, ok := get(testOptions{}, "/node/status")["counters"]; ok {
		t.Fatalf("counters without the hook: %s, want absent", c)
	}
	if c := string(get(testOptions{counters: func(context.Context) []Counter { return nil }}, "/node/status")["counters"]); c != "[]" {
		t.Fatalf("counters of an empty hook: %q, want []", c)
	}
	var cs []Counter
	if err := json.Unmarshal(get(testOptions{noNode: true, counters: sampleCounters}, "/node/status")["counters"], &cs); err != nil ||
		len(cs) != 1 || cs[0] != (Counter{Code: "discards", Value: 3, Message: "Commands answered with success that acted on nothing."}) {
		t.Fatalf("counters without a node: %v %v", cs, err)
	}
	cs = nil
	if err := json.Unmarshal(get(testOptions{second: sampleNode(), counters: sampleCounters}, "/nodes/second/status")["counters"], &cs); err != nil || len(cs) != 1 {
		t.Fatalf("counters of a second node: %v %v", cs, err)
	}
}

// The warnings are omitted without the hook, an empty list when the hook
// finds nothing, and reported by a host without a node too.
func TestStatus_Warnings(t *testing.T) {
	get := func(o testOptions) map[string]json.RawMessage {
		t.Helper()
		o.admin = func(*http.Request) bool { return true }
		_, mux := newTestHandler(t, o)
		rec := do(t, mux, http.MethodGet, "/node/status", "")
		var m map[string]json.RawMessage
		if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
			t.Fatal(err)
		}
		return m
	}
	if w, ok := get(testOptions{})["warnings"]; ok {
		t.Fatalf("warnings without the hook: %s, want absent", w)
	}
	if w := string(get(testOptions{warnings: func(context.Context) []Warning { return nil }})["warnings"]); w != "[]" {
		t.Fatalf("warnings of an empty hook: %q, want []", w)
	}
	var ws []Warning
	if err := json.Unmarshal(get(testOptions{noNode: true, warnings: sampleWarnings})["warnings"], &ws); err != nil || len(ws) != 2 {
		t.Fatalf("warnings without a node: %v %v, want the two findings", ws, err)
	}
}

// A node composed under policies that name the version alone reports the pin's level, origin
// "pin", and its profiles and extensions as empty lists, not null; the
// warning count reads the Warn verdict alone — a Keep or a Refuse with a
// warning reason does not count, a Warn of any policy does.
func TestStatus_SurfaceOfTheZeroPolicies(t *testing.T) {
	n := sampleNode()
	n.rep = surface.Policies{Version: surface.Matter16}.Report()
	n.rep.Decisions = []surface.Decision{
		{Policy: "profile:alexa", Verdict: surface.Keep},
		{Policy: "profile:alexa", Verdict: surface.Keep, Reason: surface.Reason{Code: surface.ReasonProfileWarn, Detail: "warning (Reported) profile alexa: kept"}},
		{Policy: "profile:alexa", Verdict: surface.Refuse, Reason: surface.Reason{Code: surface.ReasonProfileWarn, Detail: "warning (Reported) refused"}},
		{Policy: "custom", Verdict: surface.Warn, Reason: surface.Reason{Code: surface.ReasonCustom, Detail: "flagged"}},
	}
	_, mux := newTestHandler(t, testOptions{node: n, admin: func(*http.Request) bool { return true }})
	rec := do(t, mux, http.MethodGet, "/node/status", "")
	var m struct {
		Surface map[string]json.RawMessage `json:"surface"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"level": `"` + string(n.rep.Level) + `"`, "level_origin": `{"kind":"pin"}`,
		"profiles": "[]", "extensions": "[]", "assembled": "false",
		"withheld_count": "0", "warning_count": "1", "changed_count": "0",
	}
	if len(m.Surface) != len(want) {
		t.Fatalf("surface %v, want the keys of %v", m.Surface, want)
	}
	for k, v := range want {
		if got := string(m.Surface[k]); got != v {
			t.Errorf("surface.%s = %s, want %s", k, got, v)
		}
	}
}

func TestStatus_TokenModeIssuesTheToken(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	rec := do(t, mux, http.MethodGet, "/node/status", "")
	var s statusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &s); err != nil {
		t.Fatal(err)
	}
	if s.CSRFToken != testToken {
		t.Fatalf("csrf_token %q, want the handler's token", s.CSRFToken)
	}
	if s.Healthy == nil || !*s.Healthy {
		t.Fatalf("healthy = %v, want true from the probe", s.Healthy)
	}
}

// Ports TestMatterExposeUpdate_AttributesTheAuthenticatedSubject: the host's
// admin check decides, and then no token is issued.
func TestStatus_HostModeIssuesNoToken(t *testing.T) {
	h, err := newHandler(Options{Admin: func(*http.Request) bool { return true }})
	if err != nil {
		t.Fatal(err)
	}
	if h.token != "" {
		t.Fatalf("token %q issued although the host decides admin rights", h.token)
	}
	h2, err := newHandler(Options{})
	if err != nil {
		t.Fatal(err)
	}
	h3, err := newHandler(Options{})
	if err != nil {
		t.Fatal(err)
	}
	if len(h2.token) != 32 || h2.token == h3.token {
		t.Fatalf("token mode tokens %q, %q: want 32 random hex digits per handler", h2.token, h3.token)
	}
}

// Ports TestMatterFabrics_NilStore_Returns503.
func TestFabrics_NoNode_Returns503(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true})
	runFixture(t, mux, "node-fabrics.503")
}

// Ports TestMatterFabrics_StoreError_Returns500: the cause stays in the log.
func TestFabrics_StoreError_Returns500(t *testing.T) {
	n := sampleNode()
	n.fabricsErr = errors.New("sqlite: /var/lib/node.db: locked")
	var log bytes.Buffer
	_, mux := newTestHandler(t, testOptions{node: n, log: &log})
	rec := do(t, mux, http.MethodGet, "/node/fabrics", "")
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
	if p := problemOf(t, rec); p.Detail != "" || strings.Contains(rec.Body.String(), "/var/lib") {
		t.Fatalf("problem leaks the cause: %s", rec.Body)
	}
	if !strings.Contains(log.String(), "/var/lib/node.db") {
		t.Fatalf("the cause is not in the log: %s", log.String())
	}
}

// Ports TestMatterFabrics_EmptyList_Returns200: an empty list, not null.
func TestFabrics_EmptyList_Returns200(t *testing.T) {
	n := sampleNode()
	n.fabricList = nil
	_, mux := newTestHandler(t, testOptions{node: n})
	rec := do(t, mux, http.MethodGet, "/node/fabrics", "")
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != `{"fabrics":[]}` {
		t.Fatalf("got %d %s, want 200 {\"fabrics\":[]}", rec.Code, rec.Body)
	}
}

// Ports TestMatterFabrics_SingleRecord_Returns200: every field, the vendor
// name from eligibility.VendorName, the keys as hex.
func TestFabrics_SingleRecord_Returns200(t *testing.T) {
	n := sampleNode()
	n.fabricList = n.fabricList[:1]
	_, mux := newTestHandler(t, testOptions{node: n})
	var got fabricList
	rec := do(t, mux, http.MethodGet, "/node/fabrics", "")
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Fabrics) != 1 {
		t.Fatalf("fabrics %d, want 1", len(got.Fabrics))
	}
	f := got.Fabrics[0]
	if f.FabricIndex != 1 || f.VendorID != 0x1349 || f.VendorName == "" || f.Label != "Home" ||
		f.CompressedID != "9c71d38fbe48f2e5" || f.RootPublicKey != "04aabb" {
		t.Fatalf("fabric %+v", f)
	}
}

// Ports TestMatterFabrics_MultipleRecords_Returns200.
func TestFabrics_MultipleRecords_Returns200(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	runFixture(t, mux, "node-fabrics.200")
}

// Ports TestMatterFabrics_LargeIDsSurviveAsHexOnTheWire: a node id above
// 2^53 is exact in its hex twin.
func TestFabrics_LargeIDsSurviveAsHexOnTheWire(t *testing.T) {
	n := sampleNode()
	n.fabricList = []node.FabricInfo{{FabricIndex: 1, FabricID: 0xFFFFFFFFFFFFFFFE, NodeID: 0xB2C3D4E5F6071829}}
	_, mux := newTestHandler(t, testOptions{node: n})
	rec := do(t, mux, http.MethodGet, "/node/fabrics", "")
	body := rec.Body.String()
	if !strings.Contains(body, `"node_id_hex":"B2C3D4E5F6071829"`) || !strings.Contains(body, `"fabric_id_hex":"FFFFFFFFFFFFFFFE"`) {
		t.Fatalf("hex ids missing or inexact: %s", body)
	}
}

// Ports TestMatterFabricRevoke_NilRevoker_Returns503.
func TestRemoveFabric_NoNode_Returns503(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true})
	if rec := do(t, mux, http.MethodDelete, "/node/fabrics/1", ""); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status %d, want 503", rec.Code)
	}
}

// Ports TestMatterFabricRevoke_NonNumericID_Returns400.
func TestRemoveFabric_NonNumericIndex_Returns400(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	for _, idx := range []string{"abc", "-1", "256", "255"} {
		if rec := do(t, mux, http.MethodDelete, "/node/fabrics/"+idx, ""); rec.Code != http.StatusBadRequest {
			t.Fatalf("index %s: status %d, want 400", idx, rec.Code)
		}
	}
}

// Ports TestMatterFabricRevoke_ZeroID_Returns400.
func TestRemoveFabric_ZeroIndex_Returns400(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	runFixture(t, mux, "node-fabric-remove.400")
}

// Ports TestMatterFabricRevoke_ValidID_Returns204: the fabric goes through
// the facade and fabric_removed is published.
func TestRemoveFabric_ValidIndex_Returns204(t *testing.T) {
	n := sampleNode()
	h, mux := newTestHandler(t, testOptions{node: n})
	rec := record(h)
	runFixture(t, mux, "node-fabric-remove.204")
	if !slices.Equal(n.removed, []datatype.FabricIndex{2}) {
		t.Fatalf("removed %v, want [2]", n.removed)
	}
	if !slices.Equal(rec.types(), []string{EventFabricRemoved}) {
		t.Fatalf("events %v, want fabric_removed", rec.types())
	}
}

// Ports TestMatterFabricRevoke_RevokerError_Returns500.
func TestRemoveFabric_Error_Returns500(t *testing.T) {
	n := sampleNode()
	n.removeErr = errors.New("boom")
	_, mux := newTestHandler(t, testOptions{node: n})
	if rec := do(t, mux, http.MethodDelete, "/node/fabrics/1", ""); rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
}

// Ports TestForceSyncReassemblesTheTopology.
func TestReassemble_RebuildsTheEndpoints(t *testing.T) {
	calls := 0
	h, mux := newTestHandler(t, testOptions{reassemble: func(context.Context) error { calls++; return nil }})
	rec := record(h)
	runFixture(t, mux, "node-maintenance-reassemble.204")
	if calls != 1 {
		t.Fatalf("reassemble ran %d times, want 1", calls)
	}
	if !slices.Equal(rec.types(), []string{EventEndpointsChanged}) {
		t.Fatalf("events %v, want endpoints_changed", rec.types())
	}
}

// Ports TestForceSyncReportsAFailedReassembly.
func TestReassemble_Failure_Returns500(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{reassemble: func(context.Context) error { return errors.New("assembler: bad spec") }})
	rec := do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "")
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
	if p := problemOf(t, rec); p.Code != codeInternal {
		t.Fatalf("code %q", p.Code)
	}
}

// Ports TestFactoryResetRefusesWithoutTheWrittenConfirmation: a generic
// "yes" and an empty body remove nothing.
func TestFactoryReset_RefusesWithoutTheWrittenConfirmation(t *testing.T) {
	n := sampleNode()
	_, mux := newTestHandler(t, testOptions{node: n})
	runFixture(t, mux, "node-maintenance-factory-reset.400")
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty body: status %d, want 400", rec.Code)
	}
	if len(n.removed) != 0 {
		t.Fatalf("removed %v without confirmation", n.removed)
	}
}

// Ports TestFactoryResetRemovesEveryFabricWhenConfirmed.
func TestFactoryReset_RemovesEveryFabricWhenConfirmed(t *testing.T) {
	n := sampleNode()
	h, mux := newTestHandler(t, testOptions{node: n})
	rec := record(h)
	runFixture(t, mux, "node-maintenance-factory-reset.204")
	if !slices.Equal(n.removed, []datatype.FabricIndex{1, 2}) {
		t.Fatalf("removed %v, want [1 2]", n.removed)
	}
	if !slices.Equal(rec.types(), []string{EventFabricRemoved, EventFabricRemoved}) {
		t.Fatalf("events %v", rec.types())
	}
}

// Ports TestMaintenanceActionsNeedAnEnabledBridge.
func TestMaintenance_NeedsItsDependencies(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true})
	runFixture(t, mux, "node-maintenance-reassemble.503")
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", `{"confirm":"remove-all-fabrics"}`); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("factory reset without a node: status %d, want 503", rec.Code)
	}
}

// Ports TestFactoryResetAuditsThePartOfTheResetThatLanded: the partial
// reset is reported with the count, and logged.
func TestFactoryReset_ReportsAPartialReset(t *testing.T) {
	n := sampleNode()
	n.removeFailAt = 2
	var log bytes.Buffer
	_, mux := newTestHandler(t, testOptions{node: n, log: &log})
	rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", `{"confirm":"remove-all-fabrics"}`)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
	if p := problemOf(t, rec); p.Title != "Factory reset incomplete: removed 1 of 2 fabrics" {
		t.Fatalf("title %q", p.Title)
	}
	if !strings.Contains(log.String(), "fabricui.factory_reset.partial") {
		t.Fatalf("the partial reset is not logged: %s", log.String())
	}
}

// A fabric its controller removed between the reset's list and its turn is
// gone already, which is what the reset wants: the reset goes on to the later
// fabrics and succeeds, as go-fabric's own FactoryReset passes over
// node.ErrFabricNotFound.
func TestFactoryReset_PassesOverAFabricGoneMeanwhile(t *testing.T) {
	n := sampleNode()
	n.removeGone = 1
	var log bytes.Buffer
	_, mux := newTestHandler(t, testOptions{node: n, log: &log})
	rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", `{"confirm":"remove-all-fabrics"}`)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("status %d %s, want 204", rec.Code, rec.Body)
	}
	if !slices.Equal(n.removed, []datatype.FabricIndex{2}) {
		t.Fatalf("removed %v, want the later fabric 2", n.removed)
	}
	if strings.Contains(log.String(), "factory_reset.partial") {
		t.Fatalf("logged as partial: %s", log.String())
	}
}

const resetBody = `{"confirm":"remove-all-fabrics"}`

// The reset ends every window whose code is not the node's own configured one,
// before the first fabric goes, so the node opens its own when the last one
// is gone. The node's own window stays as it is.
func TestFactoryReset_ClosesAWindowThatIsNotTheNodesOwn(t *testing.T) {
	for _, kind := range []node.WindowKind{node.WindowEnhanced, node.WindowAdministratorBasic, node.WindowBasic} {
		n := sampleNode()
		n.open, n.duration, n.kind, n.reopens = true, 600, kind, true
		n.afterRemove = func() {
			if w := n.window(); w.Open && w.Kind == kind {
				t.Errorf("%v: still open while the fabrics go", kind)
			}
		}
		_, mux := newTestHandler(t, testOptions{node: n})
		if rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", resetBody); rec.Code != http.StatusNoContent {
			t.Fatalf("%v: %d %s", kind, rec.Code, rec.Body)
		}
		if w := n.window(); n.closed != 1 || !w.Open || w.Kind != node.WindowOwn {
			t.Errorf("%v: closed %d times, then open %v kind %v; want the node's own window", kind, n.closed, w.Open, w.Kind)
		}
	}
	n := sampleNode()
	n.open, n.duration = true, 600
	_, mux := newTestHandler(t, testOptions{node: n})
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", resetBody); rec.Code != http.StatusNoContent || n.closed != 0 {
		t.Errorf("the node's own window: %d, closed %d times", rec.Code, n.closed)
	}
}

// A window that does not close is a reset that did not happen: 500, and no
// fabric is removed.
func TestFactoryReset_FailsWhenTheWindowStays(t *testing.T) {
	n := sampleNode()
	n.open, n.duration, n.kind = true, 600, node.WindowEnhanced
	n.closeErr = errors.New("no")
	_, mux := newTestHandler(t, testOptions{node: n})
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", resetBody); rec.Code != http.StatusInternalServerError || len(n.removed) != 0 {
		t.Fatalf("%d, removed %v", rec.Code, n.removed)
	}
}

// A fabric that joins while the reset runs is removed too; a node that gains
// one in every round answers 500, never 204 with a fabric left.
func TestFactoryReset_LooksAgain(t *testing.T) {
	n := sampleNode()
	once := false
	n.afterRemove = func() {
		if !once {
			once = true
			n.mu.Lock()
			n.fabricList = append(n.fabricList, node.FabricInfo{FabricIndex: 7})
			n.open, n.duration, n.kind = true, 600, node.WindowEnhanced
			n.mu.Unlock()
		}
	}
	_, mux := newTestHandler(t, testOptions{node: n})
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", resetBody); rec.Code != http.StatusNoContent {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if !slices.Equal(n.removed, []datatype.FabricIndex{1, 2, 7}) || n.window().Open {
		t.Fatalf("removed %v, window open %v", n.removed, n.window().Open)
	}

	n = sampleNode()
	next := datatype.FabricIndex(10)
	n.afterRemove = func() {
		n.mu.Lock()
		n.fabricList = append(n.fabricList, node.FabricInfo{FabricIndex: next})
		next++
		n.mu.Unlock()
	}
	_, mux = newTestHandler(t, testOptions{node: n})
	rec := do(t, mux, http.MethodPost, "/node/maintenance/factory-reset", resetBody)
	if rec.Code != http.StatusInternalServerError || !strings.HasPrefix(problemOf(t, rec).Title, "Factory reset incomplete") {
		t.Fatalf("a node that keeps gaining fabrics: %d %s", rec.Code, rec.Body)
	}
}

// The status names a refused attestation chain and the boot reason
// (go-fabric Node.AttestationError, Node.BootReason), and reports erase
// when the host wires one (contract 0.7.0).
func TestStatus_AttestationBootReasonAndErase(t *testing.T) {
	n := sampleNode()
	n.attestationErr = errors.New("node: attestation files: open /data/dac.pem: no such file or directory")
	n.boot = 5
	_, mux := newTestHandler(t, testOptions{
		node: n, admin: func(*http.Request) bool { return true },
		erase: func(context.Context) error { return nil },
	})
	runFixture(t, mux, "node-status.200-attestation")
	// Without admin rights the field is the fixed sentence, not the loader's
	// text.
	_, mux = newTestHandler(t, testOptions{node: n, admin: func(*http.Request) bool { return false }})
	var st statusResponse
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/node/status", "").Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st.AttestationError != attestationErrorNonAdmin {
		t.Errorf("attestation_error without admin rights: %q", st.AttestationError)
	}
	// Without a node there is neither a boot reason nor an attestation.
	_, mux = newTestHandler(t, testOptions{noNode: true, erase: func(context.Context) error { return nil }})
	var m map[string]json.RawMessage
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/node/status", "").Body.Bytes(), &m); err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"boot_reason", "attestation_error"} {
		if _, ok := m[k]; ok {
			t.Errorf("%s without a node: %s", k, m[k])
		}
	}
}

// POST /node/maintenance/erase runs the host's Erase on the written
// confirmation alone; 501 without one, 503 without a node, 500 on its
// error (contract 0.7.0).
func TestErase(t *testing.T) {
	var erased int
	var log bytes.Buffer
	erase := func(context.Context) error { erased++; return nil }
	_, mux := newTestHandler(t, testOptions{erase: erase, log: &log})
	runFixture(t, mux, "node-maintenance-erase.400")
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/erase", ""); rec.Code != http.StatusBadRequest {
		t.Fatalf("empty body: status %d, want 400", rec.Code)
	}
	if erased != 0 {
		t.Fatalf("erased %d times without confirmation", erased)
	}
	runFixture(t, mux, "node-maintenance-erase.204")
	if erased != 1 || !strings.Contains(log.String(), "fabricui.erase.done") {
		t.Fatalf("erased %d times, log %s", erased, log.String())
	}

	_, mux = newTestHandler(t, testOptions{})
	runFixture(t, mux, "node-maintenance-erase.501")
	_, mux = newTestHandler(t, testOptions{noNode: true, erase: erase})
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/erase", `{"confirm":"erase-node"}`); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("without a node: status %d, want 503", rec.Code)
	}
	_, mux = newTestHandler(t, testOptions{erase: func(context.Context) error { return errors.New("store: busy") }})
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/erase", `{"confirm":"erase-node"}`); rec.Code != http.StatusInternalServerError {
		t.Fatalf("a failed erase: status %d, want 500", rec.Code)
	}
	runFixture(t, mux, "nodes-maintenance-erase.404")
}

// A node of Options.Nodes and of the registry erases with its entry's
// Erase; the default node with Options.Erase, which wins over its entry's.
func TestErase_PerNode(t *testing.T) {
	var got []string
	eraser := func(key string) func(context.Context) error {
		return func(context.Context) error { got = append(got, key); return nil }
	}
	first, second := sampleNode(), secondNode()
	h, err := newHandler(Options{AllowedHosts: []string{"example.com"}, Nodes: []NodeEntry{
		{Key: "first", Source: portSource{fakeNode: first}, Erase: eraser("first")},
		{Key: "second", Source: portSource{fakeNode: second}, Erase: eraser("second")},
		{Key: "third", Source: portSource{fakeNode: sampleNode()}},
	}, Admin: func(*http.Request) bool { return true }})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	h.register(mux)
	for _, p := range []string{"/node", "/nodes/second", "/nodes/third"} {
		do(t, mux, http.MethodPost, p+"/maintenance/erase", `{"confirm":"erase-node"}`)
	}
	if !slices.Equal(got, []string{"first", "second"}) {
		t.Fatalf("erased %v, want the default and the second node", got)
	}
	status := func(p string) statusResponse {
		var s statusResponse
		if err := json.Unmarshal(do(t, mux, http.MethodGet, p+"/status", "").Body.Bytes(), &s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	if !status("/nodes/second").Erase || status("/nodes/third").Erase {
		t.Fatal("Status.erase does not follow the entry's Erase")
	}

	got = nil
	_, mux, reg := registryHandler(t, 0)
	reg.mu.Lock()
	reg.nodes[0].Erase = eraser(reg.nodes[0].Key)
	key := reg.nodes[0].Key
	reg.mu.Unlock()
	if rec := do(t, mux, http.MethodPost, "/nodes/"+key+"/maintenance/erase", `{"confirm":"erase-node"}`); rec.Code != http.StatusNoContent {
		t.Fatalf("registry node: %d %s", rec.Code, rec.Body)
	}
	if !slices.Equal(got, []string{key}) {
		t.Fatalf("erased %v, want the registry node %s", got, key)
	}
}

// A client that leaves mid-reset does not cut the reset short: every fabric is
// still removed.
func TestFactoryReset_OutlivesTheRequest(t *testing.T) {
	n := sampleNode()
	n.fabricList = []node.FabricInfo{{FabricIndex: 1}, {FabricIndex: 2}, {FabricIndex: 3}}
	_, mux := newTestHandler(t, testOptions{node: n})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	n.afterRemove = cancel
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, DefaultPrefix+"/node/maintenance/factory-reset",
		strings.NewReader(`{"confirm":"`+factoryResetConfirmation+`"}`))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	if !slices.Equal(n.removed, []datatype.FabricIndex{1, 2, 3}) {
		t.Fatalf("removed %v, want every fabric", n.removed)
	}
}

// A fabric read that fails is logged, not swallowed; the status leaves
// fabric_count out and the compatibility report is 500 (contract 0.10.0).
func TestFailedFabricReadIsLogged(t *testing.T) {
	for path, want := range map[string]int{"/node/status": http.StatusOK, "/node/compatibility": http.StatusInternalServerError} {
		n := sampleNode()
		n.fabricsErr = errors.New("store: closed")
		var log bytes.Buffer
		_, mux := newTestHandler(t, testOptions{node: n, log: &log})
		rec := do(t, mux, http.MethodGet, path, "")
		if rec.Code != want || strings.Contains(rec.Body.String(), "fabric_count") {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body)
		}
		if !strings.Contains(log.String(), "store: closed") {
			t.Fatalf("%s: the failed fabric read is not logged:\n%s", path, log.String())
		}
	}
}

// leaving serves a request whose client leaves once started is closed —
// a closed tab, a proxy's timeout — and returns when the handler is done.
func leaving(t *testing.T, mux http.Handler, method, path, body string, started <-chan struct{}) *httptest.ResponseRecorder {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req := httptest.NewRequestWithContext(ctx, method, DefaultPrefix+path, strings.NewReader(body))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		mux.ServeHTTP(rec, req)
	}()
	<-started
	cancel()
	<-done
	return rec
}

// The erase runs detached from its request, as the factory reset does: a
// client that leaves does not stop the host's erase half-way. A failed erase
// is logged at error, not as an abandoned request.
func TestErase_OutlivesTheRequest(t *testing.T) {
	started := make(chan struct{})
	var got error
	erase := func(ctx context.Context) error {
		close(started)
		select {
		case <-ctx.Done():
			got = ctx.Err()
			return got
		case <-time.After(200 * time.Millisecond):
			return fmt.Errorf("erase: store: %w", context.Canceled) // the host's own failure
		}
	}
	var log bytes.Buffer
	_, mux := newTestHandler(t, testOptions{erase: erase, log: &log})
	leaving(t, mux, http.MethodPost, "/node/maintenance/erase", `{"confirm":"erase-node"}`, started)
	if got != nil {
		t.Fatalf("the erase's context ended with the request: %v", got)
	}
	if !strings.Contains(log.String(), "level=ERROR") {
		t.Fatalf("the failed erase is not logged at error:\n%s", log.String())
	}
}

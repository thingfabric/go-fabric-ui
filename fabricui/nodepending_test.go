// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/node"
)

// pendingSinceTest is the since of the pending fixtures.
var pendingSinceTest = time.Date(2026, 12, 12, 8, 0, 0, 0, time.UTC)

// pendingHandler is a host-mode handler whose default node is sw, beside
// reg when it is not nil (a pending default node is a Node: contract
// 0.23.0).
func pendingHandler(t *testing.T, sw *NodeSwitch, reg NodeRegistry) (*handler, *http.ServeMux) {
	t.Helper()
	h, err := newHandler(Options{
		AllowedHosts: []string{"example.com"}, Node: sw, Registry: reg,
		Admin: func(*http.Request) bool { return true },
	})
	if err != nil {
		t.Fatal(err)
	}
	h.uiVersion = "" // as newTestHandler
	mux := http.NewServeMux()
	h.register(mux)
	return h, mux
}

// A pending default node serves its status — enabled, state pending, the
// host's reason and since, nothing of a node — and answers a node route
// 503 node_pending with the reason.
func TestNodePending_StatusAndRouteFixtures(t *testing.T) {
	sw := NewPendingNodeSwitch(NodePending{Reason: "Waiting for the first device list.", Since: pendingSinceTest})
	_, mux := pendingHandler(t, sw, nil)
	runFixture(t, mux, "node-status.200-pending")
	runFixture(t, mux, "node-fabrics.503-pending")
}

// Every node route that reads the node answers 503 node_pending while the
// switch is pending, with the host's reason as the detail, and the
// default detail when the host names none; under /nodes/{node} as well.
func TestNodePending_EveryNodeRouteAnswersNodePending(t *testing.T) {
	routes := []struct{ method, path, body string }{
		{http.MethodGet, "/fabrics", ""},
		{http.MethodDelete, "/fabrics/1", ""},
		{http.MethodGet, "/pairing", ""},
		{http.MethodPost, "/pairing/window", `{"duration_seconds":300}`},
		{http.MethodPost, "/pairing/window/close", ""},
		{http.MethodGet, "/endpoints", ""},
		{http.MethodGet, "/endpoints/1", ""},
		{http.MethodGet, "/endpoints/1/events", ""},
		{http.MethodGet, "/surface", ""},
		{http.MethodGet, "/sessions", ""},
		{http.MethodGet, "/topology", ""},
		{http.MethodGet, "/mdns", ""},
		{http.MethodPost, "/mdns/reannounce", ""},
		{http.MethodGet, "/compatibility", ""},
		{http.MethodGet, "/events", ""},
		{http.MethodPost, "/maintenance/factory-reset", `{"confirm":"remove-all-fabrics"}`},
	}
	for _, reason := range []string{"Waiting for the first device list.", ""} {
		_, mux := pendingHandler(t, NewPendingNodeSwitch(NodePending{Reason: reason}), nil)
		want := reason
		if want == "" {
			want = nodePendingDetail
		}
		for _, base := range []string{"/node", "/nodes/default"} {
			for _, rt := range routes {
				rec := do(t, mux, rt.method, base+rt.path, rt.body)
				if rec.Code != http.StatusServiceUnavailable {
					t.Errorf("%s %s%s: %d %s, want 503", rt.method, base, rt.path, rec.Code, rec.Body)
					continue
				}
				if p := problemOf(t, rec); p.Code != codeNodePending || p.Detail != want {
					t.Errorf("%s %s%s: %s %q, want node_pending %q", rt.method, base, rt.path, p.Code, p.Detail, want)
				}
			}
		}
	}
}

// liveSource is a running NodeSource of these tests: a listening node
// without fabrics, the zero value everywhere else.
type liveSource struct{ pendingNode }

func (liveSource) LocalAddr() string                                      { return "[::]:5540" }
func (liveSource) FabricInfos(context.Context) ([]node.FabricInfo, error) { return nil, nil }

// pendingFabrics is a running NodeSource whose fabric read reaches a
// switch that went pending meanwhile.
type pendingFabrics struct{ liveSource }

func (pendingFabrics) FabricInfos(context.Context) ([]node.FabricInfo, error) {
	return nil, ErrNodePending
}

// One switch moves under a built handler: pending, running after Set,
// pending again with a new reason (an erase until the new node started),
// and the status and the routes follow it per request.
func TestNodePending_SwitchMovesUnderTheHandler(t *testing.T) {
	sw := NewPendingNodeSwitch(NodePending{Reason: "first", Since: pendingSinceTest})
	_, mux := pendingHandler(t, sw, nil)
	if st, r, since := statusState(t, mux, "/node/status"); st != "pending" || r != "first" || since != "2026-12-12T08:00:00Z" {
		t.Fatalf("pending: %s %q %s", st, r, since)
	}
	sw.Set(liveSource{})
	if st, r, since := statusState(t, mux, "/node/status"); st != "running" || r != "" || since != "" {
		t.Fatalf("after Set: %s %q %s", st, r, since)
	}
	if rec := do(t, mux, http.MethodGet, "/node/fabrics", ""); rec.Code != http.StatusOK {
		t.Fatalf("fabrics after Set: %d %s", rec.Code, rec.Body)
	}
	sw.SetPending(NodePending{Reason: "erased", Since: pendingSinceTest.Add(time.Hour)})
	if st, r, since := statusState(t, mux, "/node/status"); st != "pending" || r != "erased" || since != "2026-12-12T09:00:00Z" {
		t.Fatalf("pending again: %s %q %s", st, r, since)
	}
	if p := problemOf(t, do(t, mux, http.MethodGet, "/node/fabrics", "")); p.Code != codeNodePending || p.Detail != "erased" {
		t.Fatalf("fabrics pending again: %+v", p)
	}
}

// A call that reached the switch after it went pending answers as the
// route does once it is pending: 503 node_pending, not 500.
func TestNodePending_ErrNodePendingIsNodePending(t *testing.T) {
	_, mux := pendingHandler(t, NewNodeSwitch(pendingFabrics{}), nil)
	rec := do(t, mux, http.MethodGet, "/node/fabrics", "")
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("%d %s, want 503", rec.Code, rec.Body)
	}
	if p := problemOf(t, rec); p.Code != codeNodePending || p.Detail != nodePendingDetail {
		t.Fatalf("%+v", p)
	}
}

// A registry entry lists a pending switch as its Source: GET /nodes says
// pending with the reason, beside a pending default node and a running
// registry node, and the entry keeps its handler when the switch starts.
func TestNodePending_RegistryEntry(t *testing.T) {
	reg := newMemoryRegistry(0)
	if _, err := reg.Create(context.Background(), NodeSpec{Label: "Kitchen"}); err != nil {
		t.Fatal(err)
	}
	waiting := NewPendingNodeSwitch(NodePending{Reason: "Waiting for its first device list.", Since: pendingSinceTest})
	reg.nodes = append(reg.nodes, NodeEntry{Key: "waiting", Label: "Waiting bridge", Kind: "bridge", Source: waiting})
	h, mux := pendingHandler(t, NewPendingNodeSwitch(NodePending{Reason: "Waiting for the first device list.", Since: pendingSinceTest}), reg)
	runFixture(t, mux, "nodes.200-pending")
	if p := problemOf(t, do(t, mux, http.MethodGet, "/nodes/waiting/fabrics", "")); p.Code != codeNodePending || p.Detail != "Waiting for its first device list." {
		t.Fatalf("registry node's route: %+v", p)
	}
	before, ok := h.nodeHandler("waiting")
	if !ok {
		t.Fatal("no handler for the registry node")
	}
	waiting.Set(liveSource{})
	after, _ := h.nodeHandler("waiting")
	if after != before {
		t.Fatal("the registry node got a new handler when its switch started")
	}
	if st, _, _ := statusState(t, mux, "/nodes/waiting/status"); st != "running" {
		t.Fatalf("registry node after Set: %s", st)
	}
}

// statusState reads the state, reason and since of GET path.
func statusState(t *testing.T, mux http.Handler, path string) (state, reason, since string) {
	t.Helper()
	rec := do(t, mux, http.MethodGet, path, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s: %d %s", path, rec.Code, rec.Body)
	}
	var st struct {
		State  string `json:"state"`
		Reason string `json:"pending_reason"`
		Since  string `json:"pending_since"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	return st.State, st.Reason, st.Since
}

// Without admin rights a pending node's status and its entry in GET /nodes
// say pending and since when, never the host's reason nor the report that
// explains it: the reason is a start's error in most hosts, and names files
// and addresses.
func TestNodePending_TheReasonIsForAdmins(t *testing.T) {
	const reason = "open /srv/bridge/key.pem: permission denied"
	_, mux := pendingHandler(t, NewPendingNodeSwitch(NodePending{Reason: reason, Since: pendingSinceTest, ReportID: pendingStartReport}), nil)
	for _, path := range []string{"/node/status", "/nodes/default/status", "/nodes"} {
		body := reqWith(t, mux, http.MethodGet, DefaultPrefix+path, "", nil).Body.String()
		if strings.Contains(body, "pending_reason") || strings.Contains(body, reason) || strings.Contains(body, pendingStartReport) {
			t.Errorf("GET %s without admin rights gives the reason or the report: %s", path, body)
		}
		if !strings.Contains(body, `"state":"pending"`) || !strings.Contains(body, `"pending_since":"2026-12-12T08:00:00Z"`) {
			t.Errorf("GET %s without admin rights: %s, want pending and since", path, body)
		}
		if body := do(t, mux, http.MethodGet, path, "").Body.String(); !strings.Contains(body, reason) {
			t.Errorf("GET %s as an admin lacks the reason: %s", path, body)
		}
	}
}

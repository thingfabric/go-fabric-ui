// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"thingfabric.dev/go-fabric/datatype"
)

// sleeper is the in-memory controller's node that sleeps between check-ins.
const sleeper = "/controller/nodes/0000000000000012"

// A node that is awake is decommissioned without a word on waiting.
func TestControllerFixtures_Decommission(t *testing.T) {
	_, mux, _ := controllerHandler(t, nil)
	if rec := do(t, mux, http.MethodPost, sleeper+"/icd/unregister", `{"force":true}`); rec.Code != http.StatusOK {
		t.Fatalf("forgetting the registration waited for the node: %d %s", rec.Code, rec.Body)
	}
	runFixture(t, mux, "controller-node-decommission.204")
}

// sleepySource is a controller whose nodes sleep on and take nothing.
type sleepySource struct {
	*MemoryController
	t *testing.T
}

func (s sleepySource) Node(id datatype.NodeID) (ControllerNode, bool) {
	n, ok := s.MemoryController.Node(id)
	return sleepyNode{n, s.t}, ok
}

func (s sleepySource) Decommission(context.Context, datatype.NodeID) error {
	s.t.Error("Decommission reached a sleeping node")
	return nil
}

type sleepyNode struct {
	ControllerNode
	t *testing.T
}

func (n sleepyNode) AwaitAwake(ctx context.Context, wait time.Duration) error {
	select {
	case <-time.After(wait):
		next, _ := n.Asleep()
		return &NodeAsleepError{Node: n.ID(), NextCheckIn: next}
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (n sleepyNode) Read(context.Context, []AttributePath, bool) ([]AttributeValue, error) {
	n.t.Error("Read reached a sleeping node")
	return nil, nil
}

func (n sleepyNode) Write(context.Context, AttributePath, any, WriteOptions) (WriteStatus, error) {
	n.t.Error("Write reached a sleeping node")
	return WriteStatus{}, nil
}

func (n sleepyNode) Invoke(context.Context, CommandPath, json.RawMessage, time.Duration) (InvokeResult, error) {
	n.t.Error("Invoke reached a sleeping node")
	return InvokeResult{}, nil
}

func (n sleepyNode) OpenCommissioningWindow(context.Context, time.Duration) (WindowInfo, error) {
	n.t.Error("OpenCommissioningWindow reached a sleeping node")
	return WindowInfo{}, nil
}

func (n sleepyNode) RevokeCommissioningWindow(context.Context) error {
	n.t.Error("RevokeCommissioningWindow reached a sleeping node")
	return nil
}

func (n sleepyNode) Interview(context.Context) error {
	n.t.Error("Interview reached a sleeping node")
	return nil
}

func (n sleepyNode) UnregisterICD(context.Context, bool) error {
	n.t.Error("UnregisterICD reached a sleeping node")
	return nil
}

// Every request the node must be awake for says that it sleeps: one that
// changes it at once, a read after a while. Nothing of it reaches the node.
func TestSleeping_RoutesAnswerNodeAsleep(t *testing.T) {
	for _, c := range []struct {
		method, path, body string
		read               bool
	}{
		{method: http.MethodDelete},
		{method: http.MethodPost, path: "/interview"},
		{method: http.MethodPost, path: "/window", body: `{}`},
		{method: http.MethodPost, path: "/window/close"},
		{method: http.MethodPost, path: "/attributes", body: `{"paths":[{"endpoint":0,"cluster_hex":"28","attribute_hex":"5"}]}`, read: true},
		{method: http.MethodPut, path: "/attributes", body: `{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":"Hall"}`},
		{method: http.MethodPost, path: "/commands", body: `{"endpoint":0,"cluster_hex":"3","command_hex":"0"}`},
		{method: http.MethodGet, path: "/acl", read: true},
		{method: http.MethodPut, path: "/acl", body: `{"entries":[{"privilege":"administer","auth_mode":"case","subjects_hex":["000000000001B669"],"targets":[]}]}`},
		{method: http.MethodPut, path: "/bindings", body: `{"endpoint":1,"bindings":[]}`},
		{method: http.MethodGet, path: "/fabrics", read: true},
		{method: http.MethodDelete, path: "/fabrics/2"},
		{method: http.MethodPost, path: "/icd/unregister", body: `{}`},
	} {
		t.Run(c.method+" "+c.path, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				_, mux := newTestHandler(t, testOptions{noNode: true, controller: sleepySource{NewMemoryController(), t}})
				start := time.Now()
				rec := do(t, mux, c.method, sleeper+c.path, c.body)
				if rec.Code != http.StatusBadGateway || problemOf(t, rec).Code != codeNodeAsleep || !strings.Contains(rec.Body.String(), `"node_id_hex":"0000000000000012","next_check_in":`) {
					t.Fatalf("%d %s, want 502 node_asleep with the node and its check-in", rec.Code, rec.Body)
				}
				want := time.Duration(0)
				if c.read {
					want = readWake
				}
				if got := time.Since(start); got != want {
					t.Errorf("answered after %v, want %v", got, want)
				}
			})
		})
	}
}

// wait_seconds is the request's own wait, which the client's leaving and the
// server's stop end; what was asked is not sent then.
func TestSleeping_WaitOnRequest(t *testing.T) {
	const command = `{"endpoint":0,"cluster_hex":"3","command_hex":"0","wait_seconds":%d}`
	synctest.Test(t, func(t *testing.T) {
		done := make(chan struct{})
		h, mux := newTestHandler(t, testOptions{noNode: true, controller: sleepySource{NewMemoryController(), t}})
		h.hostDone = done
		for _, bad := range []int{-1, 901} {
			if rec := do(t, mux, http.MethodPost, sleeper+"/commands", fmt.Sprintf(command, bad)); rec.Code != http.StatusBadRequest {
				t.Errorf("wait_seconds %d: %d, want 400", bad, rec.Code)
			}
		}
		if rec := do(t, mux, http.MethodGet, sleeper+"/acl?wait_seconds=901", ""); rec.Code != http.StatusBadRequest {
			t.Errorf("wait_seconds 901 of a read: %d, want 400", rec.Code)
		}
		start := time.Now()
		if rec := do(t, mux, http.MethodPost, sleeper+"/commands", fmt.Sprintf(command, 90)); rec.Code != http.StatusBadGateway || time.Since(start) != 90*time.Second {
			t.Errorf("%d after %v, want 502 after 90 s", rec.Code, time.Since(start))
		}
		start = time.Now()
		time.AfterFunc(time.Minute, func() { close(done) })
		rec := do(t, mux, http.MethodPost, sleeper+"/commands", fmt.Sprintf(command, 900))
		if rec.Code != http.StatusBadGateway || problemOf(t, rec).Code != codeNodeAsleep || time.Since(start) != time.Minute {
			t.Errorf("%d %s after %v, want node_asleep at the stop", rec.Code, rec.Body, time.Since(start))
		}
	})
}

// A node that sleeps is told from one that is gone: in the list, in a ping,
// which it does not answer, and in the graph.
func TestSleeping_IsNoFailure(t *testing.T) {
	m := NewMemoryController()
	m.Topology = &NetworkTopology{Nodes: []NetworkNode{{ID: "peer:12", Kind: "peer", State: "idle", NodeID: 0x12, Asleep: true}, {ID: "peer:11", Kind: "peer", State: "unreachable", NodeID: 0x11}}}
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: m})
	type entry struct {
		ID     string `json:"node_id_hex"`
		Asleep bool   `json:"asleep"`
	}
	for _, path := range []string{"/controller/nodes", "/controller/topology"} {
		var list struct {
			Nodes []entry `json:"nodes"`
		}
		rec := do(t, mux, http.MethodGet, path, "")
		if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil || len(list.Nodes) < 2 {
			t.Fatalf("%s: %v %s", path, err, rec.Body)
		}
		for _, n := range list.Nodes {
			if n.Asleep != (n.ID == "0000000000000012") {
				t.Errorf("%s: node %s: asleep %t", path, n.ID, n.Asleep)
			}
		}
	}
	for node, want := range map[string]bool{sleeper: true, "/controller/nodes/0000000000000011": false} {
		var e entry
		rec := do(t, mux, http.MethodPost, node+"/ping", "")
		if err := json.Unmarshal(rec.Body.Bytes(), &e); err != nil || rec.Code != http.StatusOK || e.Asleep != want {
			t.Errorf("ping of %s: %d %s, want asleep %t", node, rec.Code, rec.Body, want)
		}
	}
}

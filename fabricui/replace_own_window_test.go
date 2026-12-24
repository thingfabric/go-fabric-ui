// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/node"
)

// Options.ReplaceOwnWindow (issue 99): POST /node/pairing/window replaces
// the node's own window, unless it is the one the handler opened and it
// still runs, and never an administrator's; a refused request leaves the
// window as it was.

// bootNode is a node with its own window open, as an uncommissioned
// go-fabric node has from Start.
func bootNode() *fakeNode {
	n := sampleNode()
	n.open, n.duration = true, 900
	return n
}

// openReq sends POST /node/pairing/window with body and the headers in hdr
// on top of the admin token; a header with an empty value is removed.
func openReq(t *testing.T, mux http.Handler, body string, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var rd io.Reader = strings.NewReader(body)
	req := httptest.NewRequestWithContext(context.Background(), http.MethodPost, DefaultPrefix+"/node/pairing/window", rd)
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set(RequestHeader, "1")
	req.Header.Set("Content-Type", "application/json")
	for k, v := range hdr {
		if v == "" {
			req.Header.Del(k)
			continue
		}
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestReplaceOwnWindow_RefusedRequestLeavesTheWindow(t *testing.T) {
	cases := map[string]struct {
		body   string
		hdr    map[string]string
		empty  bool
		status int
	}{
		"origin null":         {`{"duration_seconds":300}`, map[string]string{"Origin": "null"}, false, http.StatusForbidden},
		"origin foreign":      {`{"duration_seconds":300}`, map[string]string{"Origin": "https://evil.example"}, false, http.StatusForbidden},
		"no admin token":      {`{"duration_seconds":300}`, map[string]string{TokenHeader: ""}, false, http.StatusForbidden},
		"broken body":         {`{`, nil, false, http.StatusBadRequest},
		"duration too short":  {`{"duration_seconds":1}`, nil, false, http.StatusBadRequest},
		"empty topology, 503": {`{"duration_seconds":300}`, nil, true, http.StatusServiceUnavailable},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			n := bootNode()
			if c.empty {
				n.topo = node.BridgeTopology{Aggregator: 1}
			}
			_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
			before := n.window()
			if rec := openReq(t, mux, c.body, c.hdr); rec.Code != c.status {
				t.Fatalf("status %d, want %d; body %s", rec.Code, c.status, rec.Body)
			}
			after := n.window()
			if !after.Open || after.Generation != before.Generation || !after.OpenedAt.Equal(before.OpenedAt) ||
				!after.Deadline.Equal(before.Deadline) || n.closed != 0 || len(n.basic) != 0 {
				t.Fatalf("the refused request touched the window: before %+v, after %+v, closed %d, opened %d",
					before, after, n.closed, len(n.basic))
			}
		})
	}
}

func TestReplaceOwnWindow_ReplacesTheBootWindow(t *testing.T) {
	n := bootNode()
	h, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	events := record(h)
	before := n.window()
	rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d; body %s", rec.Code, rec.Body)
	}
	if !strings.Contains(rec.Body.String(), `"duration_seconds":300`) {
		t.Fatalf("body %s", rec.Body)
	}
	after := n.window()
	if after.Kind != node.WindowBasic || after.Generation == before.Generation || len(n.basic) != 1 {
		t.Fatalf("window %+v, basic opens %d", after, len(n.basic))
	}
	// Replaced in place: no close, one window_opened.
	if n.closed != 0 {
		t.Fatalf("the replacement closed the window first (%d closes)", n.closed)
	}
	if got := events.types(); !slices.Equal(got, []string{EventWindowOpened}) {
		t.Fatalf("events %v, want [%s]", got, EventWindowOpened)
	}
}

func TestReplaceOwnWindow_ConfiguredRestartsTheOwnWindow(t *testing.T) {
	n := bootNode()
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true, configured: true})
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusOK {
		t.Fatalf("status %d; body %s", rec.Code, rec.Body)
	}
	if !slices.Equal(n.own, []time.Duration{300 * time.Second}) {
		t.Fatalf("own opens %v", n.own)
	}
}

func TestReplaceOwnWindow_HandlersRunningWindowIs409(t *testing.T) {
	n := bootNode()
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusOK {
		t.Fatalf("first: status %d", rec.Code)
	}
	mine := n.window()
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusConflict {
		t.Fatalf("second: status %d, want 409", rec.Code)
	}
	if got := n.window(); got.Generation != mine.Generation || len(n.basic) != 1 {
		t.Fatalf("the 409 touched the window: %+v, basic opens %d", got, len(n.basic))
	}
}

func TestReplaceOwnWindow_HandlersEndedWindowIsReplaced(t *testing.T) {
	n := bootNode()
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`)
	n.mu.Lock()
	n.expired = true // past its deadline, not closed by the node yet
	n.mu.Unlock()
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", rec.Code, rec.Body)
	}
	if len(n.basic) != 2 {
		t.Fatalf("basic opens %d, want 2", len(n.basic))
	}
}

// go-fabric reopens the node's own window when a fresh window closes on a
// node without a fabric: that window is not the handler's.
func TestReplaceOwnWindow_GoFabricsReopenIsReplaced(t *testing.T) {
	n := bootNode()
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`)
	// The node's reopen, as node.reopenIfDecommissioned does.
	_ = n.openOwnWindow(context.Background(), 0)
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", rec.Code, rec.Body)
	}
}

func TestReplaceOwnWindow_AdministratorWindowIs409(t *testing.T) {
	n := sampleNode()
	n.open, n.duration, n.kind = true, 600, node.WindowEnhanced
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusConflict {
		t.Fatalf("status %d, want 409", rec.Code)
	}
	if len(n.basic) != 0 || n.closed != 0 {
		t.Fatalf("the administrator's window was touched: basic %d, closed %d", len(n.basic), n.closed)
	}
}

func TestReplaceOwnWindow_UnsetKeeps409(t *testing.T) {
	n := bootNode()
	_, mux := newTestHandler(t, testOptions{node: n})
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusConflict {
		t.Fatalf("status %d, want 409", rec.Code)
	}
	if len(n.basic) != 0 {
		t.Fatal("a window was opened over the boot window")
	}
}

// Two valid requests over the boot window: the first replaces it, the
// second finds the handler's window running.
func TestReplaceOwnWindow_ConcurrentOpensReplaceOnce(t *testing.T) {
	n := bootNode()
	entered, release := make(chan struct{}), make(chan struct{})
	var once sync.Once
	n.beforeBasic = func() {
		first := false
		once.Do(func() { first = true })
		if first {
			close(entered)
			<-release
		}
	}
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	codes := make(chan int, 2)
	open := func() { codes <- do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`).Code }
	go open()
	<-entered
	go open()
	time.Sleep(50 * time.Millisecond) // the second waits on openMu
	close(release)
	got := []int{<-codes, <-codes}
	slices.Sort(got)
	if want := []int{http.StatusOK, http.StatusConflict}; !slices.Equal(got, want) {
		t.Fatalf("two concurrent opens answered %v, want %v", got, want)
	}
	if len(n.basic) != 1 {
		t.Fatalf("the node opened %d windows, want 1", len(n.basic))
	}
}

func TestReplaceOwnWindow_PerNodeRoute(t *testing.T) {
	second := secondNode()
	second.open, second.duration = true, 900
	_, mux := newTestHandler(t, testOptions{second: second, replaceOwn: true})
	if rec := do(t, mux, http.MethodPost, "/nodes/second/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", rec.Code, rec.Body)
	}
	if len(second.basic) != 1 {
		t.Fatalf("the second node opened %d windows", len(second.basic))
	}
}

// A node swapped in through NodeSwitch counts its generations from the
// start again: its boot window may carry the generation of the window the
// handler opened on the old node, but not its OpenedAt.
func TestReplaceOwnWindow_SwappedNodesBootWindowIsReplaced(t *testing.T) {
	n := bootNode()
	_, mux := newTestHandler(t, testOptions{node: n, replaceOwn: true})
	do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`)
	mine := n.window()
	// The new node's boot window: the same generation, another instant.
	n.mu.Lock()
	n.opens, n.openedAt = int(mine.Generation)-1, testNow.Add(time.Hour)
	n.kind, n.disc, n.duration = node.WindowOwn, fakeDiscriminator, 900
	n.mu.Unlock()
	if got := n.window(); got.Generation != mine.Generation || got.OpenedAt.Equal(mine.OpenedAt) {
		t.Fatalf("set-up: %+v vs %+v", got, mine)
	}
	if rec := do(t, mux, http.MethodPost, "/node/pairing/window", `{"duration_seconds":300}`); rec.Code != http.StatusOK {
		t.Fatalf("status %d, want 200; body %s", rec.Code, rec.Body)
	}
}

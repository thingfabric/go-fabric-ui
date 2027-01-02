// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// countingProvider counts its lists; each takes a second when slow.
type countingProvider struct {
	*memoryProvider
	lists atomic.Int32
	slow  time.Duration
}

func (p *countingProvider) List(ctx context.Context) ([]Item, error) {
	p.lists.Add(1)
	select {
	case <-time.After(p.slow):
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	return p.memoryProvider.List(ctx)
}

// enabledCountOf is the status's enabled_count for a request without admin
// rights.
func enabledCountOf(t *testing.T, mux http.Handler) *int {
	t.Helper()
	var st struct {
		EnabledCount *int `json:"enabled_count"`
	}
	rec := reqWith(t, mux, http.MethodGet, DefaultPrefix+"/node/status", "", nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil {
		t.Error(err)
	}
	return st.EnabledCount
}

// However many read the status, the provider lists its items once at a time
// and at most once a second; an apply counts at once.
func TestStatus_EnabledCountSharesTheList(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &countingProvider{memoryProvider: newMemoryProvider(), slow: enabledCountWait / 2}
		_, mux := newTestHandler(t, testOptions{node: sampleNode(), exposure: p})
		var wg sync.WaitGroup
		for range 20 {
			wg.Go(func() {
				if n := enabledCountOf(t, mux); n == nil || *n != 1 {
					t.Errorf("enabled_count %v, want 1", n)
				}
			})
		}
		wg.Wait()
		if n := p.lists.Load(); n != 1 {
			t.Fatalf("20 requests at once listed %d times, want 1", n)
		}
		enabledCountOf(t, mux)
		if n := p.lists.Load(); n != 1 {
			t.Fatalf("a request right after listed again (%d)", n)
		}
		if rec := do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`); rec.Code != http.StatusOK {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
		if n := enabledCountOf(t, mux); n == nil || *n != 2 || p.lists.Load() != 2 {
			t.Fatalf("after the apply: enabled_count %v, %d lists", n, p.lists.Load())
		}
		time.Sleep(enabledCountAge)
		enabledCountOf(t, mux)
		if n := p.lists.Load(); n != 3 {
			t.Fatalf("a request after %v: %d lists, want 3", enabledCountAge, n)
		}
	})
}

// The request that lists does so for the others too: its client leaving does
// not fail their count, and one that waits leaves when its own client does.
func TestStatus_EnabledCountOutlivesTheFirstClient(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &countingProvider{memoryProvider: newMemoryProvider(), slow: enabledCountWait / 2}
		h, _ := newTestHandler(t, testOptions{node: sampleNode(), exposure: p})
		first, leave := context.WithCancel(t.Context())
		go func() { _, _ = h.enabledCount(first) }()
		synctest.Wait()
		leave()
		gone, cancel := context.WithCancel(t.Context())
		cancel()
		if _, err := h.enabledCount(gone); !errors.Is(err, context.Canceled) {
			t.Errorf("a waiting request whose client left: %v", err)
		}
		if n, err := h.enabledCount(t.Context()); err != nil || n != 1 || p.lists.Load() != 1 {
			t.Errorf("the other request: %d, %v after %d lists", n, err, p.lists.Load())
		}
	})
}

// A list that hangs takes the count from the status, not the status from the
// page; its count serves the next one once it is there.
func TestStatus_DoesNotWaitForAHungList(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := &countingProvider{memoryProvider: newMemoryProvider(), slow: detachedTimeout / 2}
		_, mux := newTestHandler(t, testOptions{node: sampleNode(), exposure: p})
		at := time.Now()
		if n := enabledCountOf(t, mux); n != nil || time.Since(at) != enabledCountWait {
			t.Errorf("enabled_count %v after %v, want none after %v", n, time.Since(at), enabledCountWait)
		}
		time.Sleep(detachedTimeout/2 - enabledCountWait)
		if n := enabledCountOf(t, mux); n == nil || *n != 1 || p.lists.Load() != 1 {
			t.Errorf("once the list returned: %v after %d lists", n, p.lists.Load())
		}
	})
}

// The status asks whether the node advertises; it does not run the diagnosis
// of the mDNS page, which resolves addresses.
func TestStatus_RunsNoMDNSDiagnosis(t *testing.T) {
	n := sampleNode()
	_, mux := newTestHandler(t, testOptions{node: n})
	do(t, mux, http.MethodGet, "/node/status", "")
	if c := n.mdnsReads.Load(); c != 0 {
		t.Fatalf("the status ran the mDNS diagnosis %d times", c)
	}
}

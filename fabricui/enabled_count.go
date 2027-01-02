// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"log/slog"
	"runtime/debug"
	"sync"
	"time"
)

// enabledCountAge is how long the status serves one count of the enabled
// items, this module's judgement: shorter than anyone reads the page twice,
// long enough that the provider lists at most once a second.
const enabledCountAge = time.Second

// enabledCountWait is how long a status waits for the count: a list that
// hangs takes the count from the status, not the status from the page.
const enabledCountWait = time.Second

// enabledCount is the status's count of the enabled items. The route is open
// and a provider's List may walk the host's whole inventory, so the requests
// share one list: those that come while it runs wait for it, those within
// enabledCountAge after it take its count. drop makes the next request list
// again.
type enabledCount struct {
	mu sync.Mutex
	// last is the running or the latest list; nil before the first and
	// after a drop.
	last *countRead
}

// countRead is one list: n and err are set, and ended is the time, once done
// is closed.
type countRead struct {
	done  chan struct{}
	ended time.Time
	n     int
	err   error
}

// errCountFailed is the count of a list that did not return.
var errCountFailed = errors.New("the provider's list did not return")

// enabledCount is the count for a status, by the list that runs or ran a
// moment ago, or by one this request starts. The list ends neither with the
// request nor with enabledCountWait, so the next status finds its count. A
// failure is shared as a count is.
func (h *handler) enabledCount(ctx context.Context) (int, error) {
	c := &h.enabled
	c.mu.Lock()
	r := c.last
	if r != nil {
		select {
		case <-r.done:
			if time.Since(r.ended) >= enabledCountAge {
				r = nil
			}
		default:
		}
	}
	if r == nil {
		w, err := h.begin(ctx, detachedTimeout, stopUndo)
		if err != nil {
			c.mu.Unlock()
			return 0, err
		}
		r = &countRead{done: make(chan struct{}), err: errCountFailed}
		c.last = r
		go h.countEnabled(w, r)
	}
	c.mu.Unlock()
	late := time.NewTimer(enabledCountWait)
	defer late.Stop()
	select {
	case <-r.done:
		return r.n, r.err
	case <-late.C:
		return 0, errCountFailed
	case <-ctx.Done():
		return 0, ctx.Err()
	}
}

// countEnabled lists the items for r.
func (h *handler) countEnabled(w *work, r *countRead) {
	defer func() {
		if p := recover(); p != nil {
			h.log.ErrorContext(w.ctx, "fabricui.exposure.list_panicked", slog.Any("panic", p), slog.String("stack", string(debug.Stack())))
		}
		w.end()
		r.ended = time.Now()
		close(r.done)
	}()
	items, err := h.exposure.List(w.ctx)
	n := 0
	for i := range items {
		if items[i].Enabled {
			n++
		}
	}
	r.n, r.err = n, err
}

// drop forgets the count: the selection changed.
func (c *enabledCount) drop() {
	c.mu.Lock()
	c.last = nil
	c.mu.Unlock()
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"sync"
	"time"
)

// enabledCountAge is how long the status serves one count of the enabled
// items, this module's judgement: shorter than anyone reads the page twice,
// long enough that the provider lists at most once a second.
const enabledCountAge = time.Second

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

// get is the count, listed on p by this request when no shared one serves.
// That list does not end with the request, for others wait for it; a waiting
// request ends with its own context. A failure is shared as a count is.
func (c *enabledCount) get(ctx context.Context, p ExposureProvider) (int, error) {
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
	if r != nil {
		c.mu.Unlock()
		select {
		case <-r.done:
			return r.n, r.err
		case <-ctx.Done():
			return 0, ctx.Err()
		}
	}
	r = &countRead{done: make(chan struct{}), err: errCountFailed}
	c.last = r
	c.mu.Unlock()

	// Deferred, so a list that panics leaves nobody waiting.
	defer func() {
		r.ended = time.Now()
		close(r.done)
	}()
	run, cancel := detached(ctx)
	defer cancel()
	items, err := p.List(run)
	n := 0
	for i := range items {
		if items[i].Enabled {
			n++
		}
	}
	r.n, r.err = n, err
	return n, err
}

// drop forgets the count: the selection changed.
func (c *enabledCount) drop() {
	c.mu.Lock()
	c.last = nil
	c.mu.Unlock()
}

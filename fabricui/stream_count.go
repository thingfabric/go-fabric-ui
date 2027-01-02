// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"slices"
	"sync"
	"time"
)

// streamCount is the open streams and their bound. Requests without admin
// rights hold at most half of it, so an administrator's streams still open
// beside any number of them.
type streamCount struct {
	max int

	mu sync.Mutex
	// open is in the order the streams opened.
	open []*streamPlace
}

// streamPlace is one open stream's.
type streamPlace struct {
	admin bool
	since time.Time
	// taken is closed when a newer stream took the place.
	taken chan struct{}
}

// settledStream is the age from which a stream gives its place to a new one
// at the limit. Nothing tells the stream of a browser that vanished without a
// word from one on a quiet node: the kernel takes the heartbeats of both. The
// page of a living one connects again.
const settledStream = 2 * time.Minute

// share is the places requests without admin rights may hold: half, and at
// least one, since a single place cannot be shared.
func (c *streamCount) share() int { return max(c.max/2, 1) }

// acquire takes a place for one stream: a free one, else that of the oldest
// stream with the same rights once it is settled; nil without one.
func (c *streamCount) acquire(admin bool) *streamPlace {
	c.mu.Lock()
	defer c.mu.Unlock()
	readers := 0
	for _, p := range c.open {
		if !p.admin {
			readers++
		}
	}
	if len(c.open) >= c.max || (!admin && readers >= c.share()) {
		oldest := slices.IndexFunc(c.open, func(p *streamPlace) bool { return p.admin == admin })
		if oldest < 0 || time.Since(c.open[oldest].since) < settledStream {
			return nil
		}
		close(c.open[oldest].taken)
		c.open = slices.Delete(c.open, oldest, oldest+1)
	}
	p := &streamPlace{admin: admin, since: time.Now(), taken: make(chan struct{})}
	c.open = append(c.open, p)
	return p
}

// release gives p back, unless a newer stream has it.
func (c *streamCount) release(p *streamPlace) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if i := slices.Index(c.open, p); i >= 0 {
		c.open = slices.Delete(c.open, i, i+1)
	}
}

// count is how many streams hold a place.
func (c *streamCount) count() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.open)
}

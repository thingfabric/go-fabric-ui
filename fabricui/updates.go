// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// updateLog is what the update events of this process said of each node
// beyond the source's queue: since when its update is queued, and its last
// failure.
type updateLog struct {
	// now is the clock; nil is the system's.
	now func() time.Time

	mu     sync.Mutex
	queued map[datatype.NodeID]queuedUpdate
	failed map[datatype.NodeID]failedUpdate
}

type queuedUpdate struct {
	version uint32
	at      time.Time
}

type failedUpdate struct {
	version *uint32
	at      time.Time
	err     string
}

// note is the source's observer.
func (l *updateLog) note(_ context.Context, e ControllerEvent) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now
	if l.now != nil {
		now = l.now
	}
	switch {
	case e.Type == EventNodeRemoved:
		delete(l.queued, e.Node)
		delete(l.failed, e.Node)
	case e.Type != EventUpdate:
	case e.UpdateKind == "queued":
		delete(l.failed, e.Node)
		if e.UpdateVersion != nil {
			if l.queued == nil {
				l.queued = map[datatype.NodeID]queuedUpdate{}
			}
			l.queued[e.Node] = queuedUpdate{*e.UpdateVersion, now()}
		}
	case e.UpdateKind == "done":
		delete(l.queued, e.Node)
		delete(l.failed, e.Node)
	case e.UpdateKind == "failed" && e.UpdateCancelled:
		delete(l.queued, e.Node)
	case e.UpdateKind == "failed":
		if l.failed == nil {
			l.failed = map[datatype.NodeID]failedUpdate{}
		}
		l.failed[e.Node] = failedUpdate{e.UpdateVersion, now(), e.UpdateErr}
	}
}

// asked is called before the user asks for the node's update again; consented
// then drops the failure there was before.
func (l *updateLog) asked(id datatype.NodeID) (consented func()) {
	l.mu.Lock()
	defer l.mu.Unlock()
	before := l.failed[id]
	return func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		if l.failed[id] == before {
			delete(l.failed, id)
		}
	}
}

// queuedAt is since when the node's update to version is queued; the zero
// time when this process did not see it enter the queue.
func (l *updateLog) queuedAt(id datatype.NodeID, version uint32) time.Time {
	l.mu.Lock()
	defer l.mu.Unlock()
	if q := l.queued[id]; q.version == version {
		return q.at
	}
	return time.Time{}
}

// failures are the last failure of each node, by node.
func (l *updateLog) failures() *[]api.UpdateFailure {
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.failed) == 0 {
		return nil
	}
	out := make([]api.UpdateFailure, 0, len(l.failed))
	for _, id := range slices.SortedFunc(maps.Keys(l.failed), cmp.Compare) {
		f := l.failed[id]
		e := api.UpdateFailure{NodeIDHex: hex64(id), FailedAt: f.at.UTC(), Error: f.err}
		if f.version != nil {
			e.TargetSoftwareVersion = ptr(int64(*f.version))
		}
		out = append(out, e)
	}
	return &out
}

// maxUpdateCheck bounds one check of every node, its downloads included
// (contract 0.31.0).
const maxUpdateCheck = 15 * time.Minute

// errCheckCut is a check that its bound ended, whatever the source made of it.
var errCheckCut = &apiProblem{http.StatusInternalServerError, codeInternal, "Took too long", "the update check was ended after 15 minutes and says nothing of the updates there are; check again"}

// updateChecks runs one check at a time, apart from the requests that asked
// for it: in a store without a ledger, a check cut short can count as one that
// found nothing and withdraw the updates known (go-fabric
// controller/softwareupdate/images.go:835-839, :1046-1049,
// controller/internal/updates/manager_check.go:401-408 at v0.52.0).
type updateChecks struct {
	mu      sync.Mutex
	running *updateCheck
}

type updateCheck struct {
	// done is closed once found and err are set.
	done  chan struct{}
	found []AvailableUpdate
	err   error
}

// join waits for the running check, one of its own when none runs, as long as
// ctx lasts.
func (c *updateChecks) join(ctx context.Context, h *handler, check func(context.Context) ([]AvailableUpdate, error)) ([]AvailableUpdate, error) {
	r, err := c.start(ctx, h, check)
	if err != nil {
		return nil, err
	}
	select {
	case <-r.done:
		return r.found, r.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (c *updateChecks) start(ctx context.Context, h *handler, check func(context.Context) ([]AvailableUpdate, error)) (*updateCheck, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.running != nil {
		return c.running, nil
	}
	w, err := h.begin(ctx, maxUpdateCheck, stopUndo)
	if err != nil {
		return nil, err
	}
	r := &updateCheck{done: make(chan struct{})}
	c.running = r
	go func() {
		defer func() {
			if p := recover(); p != nil {
				// No request stands behind this goroutine, whose server would
				// recover it; run has logged it.
				r.err = fmt.Errorf("panic: %v", p)
			}
			w.end()
			c.mu.Lock()
			c.running = nil
			c.mu.Unlock()
			close(r.done)
		}()
		r.found, r.err = settle(w, func(ctx context.Context) ([]AvailableUpdate, error) {
			found, err := check(ctx)
			switch {
			case ctx.Err() == nil:
				return found, err
			case isStopping(ctx):
				return nil, errUnfinished
			}
			return nil, errCheckCut
		})
	}()
	return r, nil
}

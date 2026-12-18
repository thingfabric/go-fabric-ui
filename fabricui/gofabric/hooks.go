// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package gofabric

import (
	"context"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// updateDelay coalesces a node's reports into one node_updated: a
// subscribed node reports every change, and a page reloads the node on
// each event.
const updateDelay = 500 * time.Millisecond

// Hooks turn the controller's node events into the controller stream's
// events: node_added on Commissioned, node_removed once per node on
// decommission, leave or forget, connection, subscription, and
// node_updated for a structure change, a report or an event the node
// delivered (coalesced; the event is in client.Node.EventHistory when its
// observer runs). [ControllerOf] registers them on the controller's
// registry (client.Registry's OnNode… registrations, go-fabric v0.36.0),
// beside any observer of the host's own; the host builds them, passes
// them to [ControllerOf], and calls [Hooks.Close] before it closes the
// controller (Close closes the bound source too, [Source.Close]). A
// registration sees the events from the moment it is made: events before
// ControllerOf, after Close, or while the controller has no registry are
// dropped. It is safe for concurrent use.
type Hooks struct {
	mu     sync.Mutex
	src    *source
	closed bool
	// stops end the registrations on the controller's registry; Close
	// calls them.
	stops []func()
	// ids are the node ids by local id, kept so a Decommissioned or
	// Deleted event, which runs once the peer address is gone, still names
	// its node; the entry goes with that event.
	ids map[string]datatype.NodeID
	// gone marks a local id whose node_removed was emitted: a decommission
	// and a peer's leave run Decommissioned and then Deleted, and an event
	// between them can learn the id again, so the second emits nothing
	// (UR-P4-adpt-201). Commissioned clears it, for a node that receives
	// the local id later.
	gone map[string]bool
	// pending are the coalescing timers of node_updated, by local id. A
	// timer's function emits only while it is still the one in pending.
	pending map[string]*time.Timer
	// running counts the timers scheduled whose function has not ended:
	// one is added per timer, done when its function returns or when Stop
	// keeps it from running. Close waits for it.
	running sync.WaitGroup
	// delay is updateDelay; a test shortens it.
	delay time.Duration
	// fired, when set, runs in a node_updated callback that is still
	// current, before it emits; a test holds the callback there.
	fired func()
}

// NewHooks returns hooks bound to no controller yet.
func NewHooks() *Hooks {
	return &Hooks{ids: map[string]datatype.NodeID{}, gone: map[string]bool{}, pending: map[string]*time.Timer{}, delay: updateDelay}
}

// bind sets the source the hooks publish to; from then on hooks fire
// into it. The node ids of the commissioned nodes are learnt at once.
func (h *Hooks) bind(s *source) {
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		s.Close()
		return
	}
	h.src = s
	h.mu.Unlock()
	reg := s.ctrl.Registry()
	if reg == nil {
		return
	}
	stops := h.observe(reg)
	for _, n := range reg.Commissioned() {
		h.nodeID(n.ID())
	}
	h.mu.Lock()
	if h.closed {
		// Closed meanwhile: Close found no registrations to end.
		h.mu.Unlock()
		for _, stop := range stops {
			stop()
		}
		return
	}
	h.stops = stops
	h.mu.Unlock()
}

// observe registers the hooks on every node of reg and returns the
// registrations' stops.
func (h *Hooks) observe(reg *client.Registry) []func() {
	updated := func(ctx context.Context, n *client.Node) { h.updated(ctx, n.ID()) }
	return []func(){
		reg.OnNodeEndpointInstalled(func(ctx context.Context, n *client.Node, _ *client.Endpoint) { updated(ctx, n) }),
		reg.OnNodeClusterInstalled(func(ctx context.Context, n *client.Node, _ *client.Endpoint, _ *client.Cluster) { updated(ctx, n) }),
		reg.OnNodeClusterReplaced(func(ctx context.Context, n *client.Node, _ *client.Endpoint, _ *client.Cluster) { updated(ctx, n) }),
		reg.OnNodeClusterDeleted(func(ctx context.Context, n *client.Node, _ *client.Endpoint, _ *client.Cluster) { updated(ctx, n) }),
		reg.OnNodeChanged(updated),
		reg.OnNodeSeeded(updated),
		reg.OnNodeConfigurationVersionChanged(func(ctx context.Context, n *client.Node, _ *client.Endpoint) { updated(ctx, n) }),
		reg.OnNodeEvent(func(ctx context.Context, n *client.Node, _ client.RecordedEvent) { updated(ctx, n) }),
		reg.OnNodeConnectionStateChanged(func(ctx context.Context, n *client.Node, s client.ConnectionState) {
			h.emit(ctx, n.ID(), fabricui.ControllerEvent{Type: fabricui.EventConnection, Connection: connectionOf(s)})
		}),
		reg.OnNodeSubscriptionStatusChanged(func(ctx context.Context, n *client.Node, active bool) {
			h.emit(ctx, n.ID(), fabricui.ControllerEvent{Type: fabricui.EventSubscription, Active: active})
		}),
		reg.OnNodeCommissioned(func(ctx context.Context, n *client.Node) { h.added(ctx, n.ID()) }),
		reg.OnNodeDecommissioned(func(ctx context.Context, n *client.Node) { h.removed(ctx, n.ID()) }),
		// Forget, Erase and a failed commissioning run Deleted only
		// (UR-P4-adpt-201).
		reg.OnNodeDeleted(func(ctx context.Context, n *client.Node) { h.removed(ctx, n.ID()) }),
	}
}

// Close stops the pending node_updated timers and waits for one already
// running, closes the bound source ([Source.Close]: its subscriptions
// and its label push) and drops every event from now on. The host calls
// it before closing the controller; it is idempotent.
func (h *Hooks) Close() {
	h.mu.Lock()
	src, stops := h.src, h.stops
	h.closed = true
	h.src, h.stops = nil, nil
	for local := range h.pending {
		h.stop(local)
	}
	h.mu.Unlock()
	// Outside mu: a stop may wait for an observer that takes it.
	for _, stop := range stops {
		stop()
	}
	h.running.Wait()
	if src != nil {
		src.Close()
	}
}

// stop stops the node's pending node_updated timer; the caller holds mu.
func (h *Hooks) stop(local string) {
	t := h.pending[local]
	if t == nil {
		return
	}
	delete(h.pending, local)
	if t.Stop() {
		h.running.Done()
	}
}

// removed emits node_removed, once per node, and forgets the node: its
// id and its pending node_updated, which would otherwise follow the
// removal.
func (h *Hooks) removed(ctx context.Context, local string) {
	h.mu.Lock()
	first := !h.gone[local]
	h.gone[local] = true
	h.mu.Unlock()
	if first {
		h.emit(ctx, local, fabricui.ControllerEvent{Type: fabricui.EventNodeRemoved})
	}
	h.mu.Lock()
	delete(h.ids, local)
	h.stop(local)
	h.mu.Unlock()
}

// added emits node_added for a node the registry commissioned, which
// may hold the local id of a node removed before.
func (h *Hooks) added(ctx context.Context, local string) {
	h.mu.Lock()
	delete(h.gone, local)
	h.mu.Unlock()
	h.emit(ctx, local, fabricui.ControllerEvent{Type: fabricui.EventNodeAdded})
}

// source is the bound source, nil while unbound or closed.
func (h *Hooks) source() *source {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil
	}
	return h.src
}

// nodeID resolves a local id to the node id, remembering it; false while
// unbound, closed, without a registry, or before the node is
// commissioned and known. A node that failed to load answers its stored
// address since go-fabric v0.24.0 but is not commissioned
// (client.Node.IsCommissioned, controller/client/record.go:714-754 at
// v0.24.1), so it resolves to no id here, as the routes list none for it
// (UR-P4-adpt-405); an id remembered before stays.
func (h *Hooks) nodeID(local string) (datatype.NodeID, bool) {
	s := h.source()
	if s == nil {
		return 0, false
	}
	h.mu.Lock()
	id, known := h.ids[local]
	h.mu.Unlock()
	reg := s.ctrl.Registry()
	if reg == nil {
		return 0, false
	}
	if n := reg.Get(local); n != nil && n.IsCommissioned() {
		if addr, ok := n.PeerAddress(); ok {
			h.mu.Lock()
			h.ids[local] = addr.NodeID
			h.mu.Unlock()
			return addr.NodeID, true
		}
	}
	return id, known
}

func (h *Hooks) emit(ctx context.Context, local string, e fabricui.ControllerEvent) {
	id, ok := h.nodeID(local)
	if !ok {
		return
	}
	s := h.source()
	if s == nil {
		return
	}
	e.Node = id
	s.publish(ctx, e)
}

// updated schedules one node_updated for the node. The event is
// published under the values of the change that armed the timer, without
// its cancellation (go-fabric's rule for a timer's observer, issue 811);
// a change coalesced into a pending timer adds none.
func (h *Hooks) updated(ctx context.Context, local string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed || h.src == nil || h.pending[local] != nil {
		return
	}
	armed := context.WithoutCancel(ctx)
	var t *time.Timer
	h.running.Add(1)
	t = time.AfterFunc(h.delay, func() {
		defer h.running.Done()
		h.mu.Lock()
		current := h.pending[local] == t
		if current {
			delete(h.pending, local)
		}
		h.mu.Unlock()
		// A timer Close stopped too late, or one replaced, emits nothing.
		if current {
			if h.fired != nil {
				h.fired()
			}
			h.emit(armed, local, fabricui.ControllerEvent{Type: fabricui.EventNodeUpdated})
		}
	})
	h.pending[local] = t
}

func connectionOf(s client.ConnectionState) fabricui.ConnectionState {
	switch s {
	case client.Connected:
		return fabricui.ConnectionConnected
	case client.Reconnecting:
		return fabricui.ConnectionReconnecting
	case client.WaitingForDeviceDiscovery:
		return fabricui.ConnectionWaitingForDiscovery
	case client.Disconnected:
	}
	return fabricui.ConnectionDisconnected
}

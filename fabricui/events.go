// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/eligibility"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// Event types the stream carries.
const (
	EventFabricAdded   = "fabric_added"
	EventFabricRemoved = "fabric_removed"
	// EventFabricUpdated carries a [FabricEvent] as fabric_added does:
	// go-fabric's node.Observers.OnFabricUpdated, an UpdateNOC,
	// UpdateFabricLabel or SetVIDVerificationStatement (contract 0.7.0).
	EventFabricUpdated = "fabric_updated"
	// EventCommissioningComplete carries a [FabricEvent] with the fabric
	// index alone: node.Observers.OnCommissioningComplete, a successful
	// CommissioningComplete (contract 0.7.0).
	EventCommissioningComplete = "commissioning_complete"
	// EventClusterEvent carries an event record in the shape of GET
	// /node/endpoints/{ep}/events: node.Observers.OnEvent, every event a
	// cluster server emitted and the event log recorded (contract 0.7.0).
	EventClusterEvent     = "cluster_event"
	EventWindowOpened     = "window_opened"
	EventWindowClosed     = "window_closed"
	EventEndpointsChanged = "endpoints_changed"
	EventExposureChanged  = "exposure_changed"
	EventSurfaceChanged   = "surface_changed"
	// EventSessionOpened, EventSessionClosed and EventSubscriptionsChanged
	// carry a [SessionEvent]: go-fabric's node.Observers OnSessionOpened
	// (CASE sessions only), OnSessionClosed and OnSubscriptionsChanged.
	EventSessionOpened        = "session_opened"
	EventSessionClosed        = "session_closed"
	EventSubscriptionsChanged = "subscriptions_changed"
	// EventAttributeChanged carries an [AttributeChangedEvent]: go-fabric's
	// node.Observers.OnAttributeChanged, ids only.
	EventAttributeChanged = "attribute_changed"
	// EventHealthSample carries a [HealthSampleEvent]: go-fabric's
	// Node.OnHealthSample (contract 0.5.0).
	EventHealthSample = "health_sample"
	// EventDiagnosticEvent carries a [TraceEvent]: go-fabric's
	// Node.OnDiagnosticEvent, one entry of the trace GET /node/events
	// serves (contract 0.5.0).
	EventDiagnosticEvent = "diagnostic_event"
	// EventDiagnosticReport is every diagnostic report the node or the
	// controller keeps from now on (contract 0.24.0): its head, as the
	// report list carries it.
	EventDiagnosticReport = "diagnostic_report"
	// EventStreamCheck asks one stream's client whether it still answers
	// (contract 0.31.0, [StreamCheckEvent]). It is the stream's own, never
	// the hub's: every kind of stream carries it at [Options].MaxStreams.
	EventStreamCheck = "stream_check"
)

// StreamCheckEvent is the payload of stream_check. Its client answers once
// with the same document at POST /stream/alive.
type StreamCheckEvent struct {
	ID string `json:"id"`
}

// nodeStreamEvents is every event type of the node stream and whether a
// request without admin rights receives it (contract x-non-admin-events,
// TestNodeStreamAllowListMatchesTheContract). A type absent here, a
// host's from Options.Events included, reaches admin requests only.
var nodeStreamEvents = map[string]bool{
	EventNodesChanged:          true,
	EventWindowOpened:          true,
	EventWindowClosed:          true,
	EventStreamCheck:           true,
	EventFabricAdded:           false,
	EventFabricRemoved:         false,
	EventFabricUpdated:         false,
	EventCommissioningComplete: false,
	EventSessionOpened:         false,
	EventSessionClosed:         false,
	EventSubscriptionsChanged:  false,
	EventClusterEvent:          false,
	EventAttributeChanged:      false,
	EventSurfaceChanged:        false,
	EventEndpointsChanged:      false,
	EventHealthSample:          false,
	EventDiagnosticEvent:       false,
	EventDiagnosticReport:      false,
	EventExposureChanged:       false,
}

// Event is one server-sent event: its type and a JSON-encodable payload.
// A payload never carries a passcode.
type Event struct {
	Type string
	Data any
}

// FabricEvent is the payload of fabric_added and fabric_removed.
type FabricEvent struct {
	FabricIndex datatype.FabricIndex `json:"fabric_index"`
	VendorID    datatype.VendorID    `json:"vendor_id,omitempty"`
	VendorName  string               `json:"vendor_name,omitempty"`
	Label       string               `json:"label,omitempty"`
}

// WindowEvent is the payload of window_opened and window_closed.
type WindowEvent struct {
	Discriminator   uint16 `json:"discriminator,omitempty"`
	DurationSeconds uint16 `json:"duration_seconds,omitempty"`
}

// ExposureEvent is the payload of exposure_changed: the keys of the items
// that changed; empty when the host does not say which.
type ExposureEvent struct {
	Keys []string `json:"keys"`
}

// SurfaceChangedEvent is the payload of surface_changed: the key of the
// endpoint an assembly changed the served surface of, as the node's
// Observers.OnSurfaceChanged reports it (one endpoint per event) — the key
// of its surface.Report.Changed entry, "" for the root endpoint.
type SurfaceChangedEvent struct {
	Endpoints []string `json:"endpoints"`
}

// AttributeChangedEvent is the payload of attribute_changed: the
// attributes of one cluster of one endpoint that changed, as the node's
// Observers.OnAttributeChanged reports them (go-fabric node/observers.go
// at 894adbcd) — their ids in hex, ascending, never their values: a page
// refetches what it shows.
type AttributeChangedEvent struct {
	Endpoint   datatype.EndpointNumber `json:"endpoint"`
	ClusterHex string                  `json:"cluster_hex"`
	Attributes []string                `json:"attributes"`
}

// HealthSampleEvent is the payload of health_sample: one verdict of the
// node's health probe (go-fabric node.HealthSample: Healthy, Note) and when
// the handler received it, on the node's clock — the sample carries no time
// of its own.
type HealthSampleEvent struct {
	Healthy   bool   `json:"healthy"`
	Note      string `json:"note"`
	SampledAt string `json:"sampled_at"`
}

// TraceEvent is one entry of the node's diagnostic trace: an element of GET
// /node/events and the payload of diagnostic_event (loom matter.go:558-565 at
// b40b289a).
type TraceEvent struct {
	At       string            `json:"at"`
	Kind     string            `json:"kind"`
	Severity string            `json:"severity"`
	Message  string            `json:"message"`
	Detail   map[string]string `json:"detail,omitempty"`
}

// traceEventOf is the wire shape of one trace entry.
func traceEventOf(e *node.DiagnosticEvent) TraceEvent {
	return TraceEvent{
		At:       e.At.UTC().Format(time.RFC3339),
		Kind:     string(e.Kind),
		Severity: string(e.Severity),
		Message:  e.Message,
		Detail:   e.Detail,
	}
}

// healthSampleEvent is health_sample's payload for a verdict received at.
func healthSampleEvent(s node.HealthSample, at time.Time) HealthSampleEvent {
	return HealthSampleEvent{Healthy: s.Healthy, Note: s.Note, SampledAt: at.UTC().Format(time.RFC3339)}
}

// ObserveNode registers push for every transition of n the node stream
// carries — [NodeObservers] through n.Observe, and the health probe's
// verdicts and the diagnostic trace's entries (health_sample,
// diagnostic_event) through n.OnHealthSample and n.OnDiagnosticEvent,
// which node.Observers does not hold — and returns the function that
// unregisters all three. push receives the context go-fabric handed the
// callback the event came from (go-fabric v0.44.0, issue 811), so the
// host's values and a tracer's span reach the host's own work. A host
// carrying the family's events over a channel of its own calls it once:
//
//	unobserve := fabricui.ObserveNode(n, push)
func ObserveNode(n NodeSource, push func(ctx context.Context, e Event)) (unsubscribe func()) {
	p := nodeAdapter{n: n}
	return observeNode(p, p.reports(), push)
}

// observeNode is ObserveNode on the handler's port, with rs the node's
// report source as its routes serve it.
func observeNode(p nodePort, rs DiagnosticReportSource, push func(context.Context, Event)) (unsubscribe func()) {
	unsubs := []func(){
		p.observe(nodeObservers(push, p.window())),
		p.onHealthSample(func(ctx context.Context, s node.HealthSample) {
			push(ctx, Event{Type: EventHealthSample, Data: healthSampleEvent(s, p.now())})
		}),
		p.onDiagnosticEvent(func(ctx context.Context, e node.DiagnosticEvent) {
			push(ctx, Event{Type: EventDiagnosticEvent, Data: traceEventOf(&e)})
		}),
	}
	if rs != nil {
		unsubs = append(unsubs, rs.OnReport(func(ctx context.Context, s ReportSummary) {
			push(ctx, Event{Type: EventDiagnosticReport, Data: reportSummaryOf(&s)})
		}))
	}
	return func() {
		for _, u := range unsubs {
			u()
		}
	}
}

// SessionEvent is the payload of session_opened, session_closed and
// subscriptions_changed: the session as GET /node/sessions lists it, with
// its subscription count after the change.
type SessionEvent struct {
	SessionID        datatype.SessionID   `json:"session_id"`
	FabricIndex      datatype.FabricIndex `json:"fabric_index"`
	PeerNodeID       datatype.NodeID      `json:"peer_node_id"`
	PeerNodeIDHex    string               `json:"peer_node_id_hex"`
	LocalNodeID      datatype.NodeID      `json:"local_node_id"`
	LocalNodeIDHex   string               `json:"local_node_id_hex"`
	IsPASE           bool                 `json:"is_pase"`
	Subscriptions    int                  `json:"subscriptions"`
	LastActivity     string               `json:"last_activity"`
	LastPeerActivity string               `json:"last_peer_activity"`
	IdleSeconds      int64                `json:"idle_seconds"`
	PeerIdleSeconds  int64                `json:"peer_idle_seconds"`
}

// EventSource is where the stream reads events from beside the handler's
// own: Subscribe registers fn for every event from now on and returns the
// unsubscribe function. fn receives the context the event was published
// under and must not block.
type EventSource interface {
	Subscribe(fn func(ctx context.Context, e Event)) (unsubscribe func())
}

// Events is an in-process [EventSource]. A host publishes its own changes
// (an exposure change it made outside the page, a reassembly) with
// [Events.Publish]; the node's transitions reach the stream through
// Node.Observe and need no wiring. It is safe for concurrent use.
type Events struct {
	mu   sync.Mutex
	next uint64
	subs map[uint64]func(context.Context, Event)
}

// NewEvents returns an empty event source.
func NewEvents() *Events { return &Events{subs: map[uint64]func(context.Context, Event){}} }

// Subscribe implements [EventSource].
func (e *Events) Subscribe(fn func(ctx context.Context, e Event)) (unsubscribe func()) {
	e.mu.Lock()
	id := e.next
	e.next++
	e.subs[id] = fn
	e.mu.Unlock()
	return func() {
		e.mu.Lock()
		delete(e.subs, id)
		e.mu.Unlock()
	}
}

// Publish hands ev and ctx to every subscriber, on the caller's
// goroutine. ctx is the host's context of the change (go-fabric's rule
// for host callbacks, issue 811): a subscriber's follow-on work runs
// under its values.
func (e *Events) Publish(ctx context.Context, ev Event) {
	e.mu.Lock()
	fns := make([]func(context.Context, Event), 0, len(e.subs))
	for _, fn := range e.subs {
		fns = append(fns, fn)
	}
	e.mu.Unlock()
	for _, fn := range fns {
		fn(ctx, ev)
	}
}

// NodeObservers turns the node's fabric, window, surface and session
// transitions, its attribute changes and its cluster events into the node page
// family's events for push: fabric_added, fabric_removed, fabric_updated,
// commissioning_complete, window_opened, window_closed, surface_changed,
// session_opened, session_closed, subscriptions_changed, attribute_changed and
// cluster_event, with the payloads the stream carries. go-fabric reports CASE
// sessions only (node/observers.go OnSessionOpened), so a commissioning's PASE
// session raises none of the three. open is the window state the subscriber
// last saw, so a repeated snapshot of the same window (an administrator's
// AdminFabricIndex cleared) is not a transition; an open window replaced by
// another without closing — another kind or another OpenedAt — is
// window_opened again. A window already open when NodeObservers is called is
// known by open alone: its first open snapshot is taken as that window. A
// commissioning is fabric_added, then commissioning_complete: fabric_added is
// the AddNOC that installs the fabric, commissioning_complete the
// CommissioningComplete that ends the commissioning (go-fabric
// node/observers.go:63-71 at v0.18.0). cluster_event runs on the emitter's
// goroutine, after the node's event log recorded the event (go-fabric
// node/observers.go:167-171, :350-351 at v0.30.0); push must not block. A
// surface change is surface_changed, whichever assembly made it — a route's
// reassembly or one the host runs on its own (go-fabric
// node/observers.go:99-118 at v0.30.0).
//
// The handler registers it with node.Observe for each open stream, and the
// transitions reach those streams alone, never [Events]. A host that
// carries the node page family's events over a channel of its own (a
// WebSocket hub, an audit log) registers it the same way — or, for the
// health samples and the trace entries too, with [ObserveNode]. push
// receives the context go-fabric handed the observer:
//
//	unobserve := n.Observe(fabricui.NodeObservers(push, n.Window().Open))
//
// Publishing the transitions into the [Events] the handler reads instead
// would hand every stream each one twice.
func NodeObservers(push func(ctx context.Context, e Event), open bool) node.Observers {
	return nodeObservers(push, node.WindowSnapshot{Open: open})
}

// windowID is what tells one open window from another: who opened it with
// which credentials, when, and its generation (go-fabric v0.32.0, which
// tells apart two windows opened at one clock instant). A zero OpenedAt
// and Generation on an open window is a window known by its open state
// alone (NodeObservers).
type windowID struct {
	kind       node.WindowKind
	openedAt   time.Time
	generation uint64
}

// nodeObservers is NodeObservers from the window the subscriber last saw;
// the handler's streams pass the node's snapshot (observeNode), so a
// replacement of the window open at the subscription is seen too.
func nodeObservers(push func(context.Context, Event), last node.WindowSnapshot) node.Observers {
	var mu sync.Mutex
	open := last.Open
	id := windowID{last.Kind, last.OpenedAt, last.Generation}
	return node.Observers{
		OnFabricAdded: func(ctx context.Context, f node.FabricInfo) {
			push(ctx, Event{Type: EventFabricAdded, Data: fabricEvent(f)})
		},
		OnFabricRemoved: func(ctx context.Context, f node.FabricInfo) {
			push(ctx, Event{Type: EventFabricRemoved, Data: FabricEvent{FabricIndex: f.FabricIndex}})
		},
		OnFabricUpdated: func(ctx context.Context, f node.FabricInfo) {
			push(ctx, Event{Type: EventFabricUpdated, Data: fabricEvent(f)})
		},
		OnCommissioningComplete: func(ctx context.Context, fabricIndex datatype.FabricIndex) {
			push(ctx, Event{Type: EventCommissioningComplete, Data: FabricEvent{FabricIndex: fabricIndex}})
		},
		OnEvent: func(ctx context.Context, e node.Event) {
			push(ctx, Event{Type: EventClusterEvent, Data: clusterEventOf(&e)})
		},
		OnWindowTransition: func(ctx context.Context, w node.WindowSnapshot) {
			mu.Lock()
			next := windowID{w.Kind, w.OpenedAt, w.Generation}
			changed := open != w.Open
			if !changed && w.Open && (!id.openedAt.IsZero() || id.generation != 0) && next != id {
				changed = true // replaced without closing
			}
			open, id = w.Open, next
			mu.Unlock()
			switch {
			case !changed:
			case w.Open:
				push(ctx, Event{Type: EventWindowOpened, Data: windowEvent(w)})
			default:
				push(ctx, Event{Type: EventWindowClosed, Data: WindowEvent{}})
			}
		},
		OnSurfaceChanged: func(ctx context.Context, c surface.SurfaceChange) {
			push(ctx, Event{Type: EventSurfaceChanged, Data: surfaceChangedEvent(c)})
		},
		OnSessionOpened: func(ctx context.Context, s node.SessionInfo) {
			push(ctx, Event{Type: EventSessionOpened, Data: SessionEvent(sessionOf(&s))})
		},
		OnSessionClosed: func(ctx context.Context, s node.SessionInfo) {
			push(ctx, Event{Type: EventSessionClosed, Data: SessionEvent(sessionOf(&s))})
		},
		OnSubscriptionsChanged: func(ctx context.Context, s node.SessionInfo) {
			push(ctx, Event{Type: EventSubscriptionsChanged, Data: SessionEvent(sessionOf(&s))})
		},
		OnAttributeChanged: func(ctx context.Context, c node.AttributeChange) {
			push(ctx, Event{Type: EventAttributeChanged, Data: attributeChangedEvent(c)})
		},
	}
}

// clusterEventOf is cluster_event's payload: the event as GET
// /node/endpoints/{ep}/events lists it (eventRecordOf, the contract's
// EventRecord).
func clusterEventOf(e *node.Event) api.EventRecord {
	return eventRecords([]EventRecord{eventRecordOf(e)}).Events[0]
}

// attributeChangedEvent is attribute_changed's payload for one change.
func attributeChangedEvent(c node.AttributeChange) AttributeChangedEvent {
	ids := make([]string, 0, len(c.Change.Attributes))
	for _, a := range c.Change.Attributes {
		ids = append(ids, hexID(a))
	}
	return AttributeChangedEvent{Endpoint: c.Endpoint, ClusterHex: hexID(c.Cluster), Attributes: ids}
}

// surfaceChangedEvent is surface_changed's payload for one change.
func surfaceChangedEvent(c surface.SurfaceChange) SurfaceChangedEvent {
	return SurfaceChangedEvent{Endpoints: []string{c.Endpoint}}
}

// windowEvent is window_opened's payload for an open window.
func windowEvent(w node.WindowSnapshot) WindowEvent {
	return WindowEvent{Discriminator: w.Discriminator, DurationSeconds: durationSeconds(w.Timeout)}
}

func fabricEvent(f node.FabricInfo) FabricEvent {
	return FabricEvent{
		FabricIndex: f.FabricIndex,
		VendorID:    f.VendorID,
		VendorName:  eligibility.VendorName(f.VendorID),
		Label:       f.Label,
	}
}

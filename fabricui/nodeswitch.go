// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"thingfabric.dev/go-fabric/clock"
	gendiagdef "thingfabric.dev/go-fabric/cluster/spec/generaldiagnostics"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"
)

// NodeSwitch is a NodeSource whose target the host swaps: the pages keep
// one source while the host erases its node and brings a new one
// (Options.Erase, NodeEntry.Erase), and while the host has no node yet.
//
// A switch is running or pending. Running, every method delegates to the
// current target; Set replaces it atomically, after the new node started.
// Set is called with a live node only — a host whose node does not come
// back keeps the old target in place, or makes the switch pending, and the
// pages read what a stopped node answers: its last health verdict
// (go-fabric node/health.go:74-84 at v0.18.0) and the erased store's
// errors (node/node.go:1119-1121 at v0.18.0; node/factory_reset.go:66-67 at
// v0.18.0 closes it); what the host says about the failure is the host's.
//
// Pending (NewPendingNodeSwitch, SetPending), the switch has no target:
// the host's node is not started yet, for the reason it names. Every
// method that returns an error returns [ErrNodePending], every other one
// the zero value (no health verdict, no address, an empty topology, a
// closed window), and Observe and the On* subscriptions return an
// unsubscribe that does nothing. The handlers answer the node's routes
// with 503 node_pending and the reason, and its status says pending, with
// the reason and the time (contract 0.23.0). A running switch may go back
// to pending and a pending one may take a new reason: a host that erases
// its node makes it pending until the new node started, then Sets it, so
// one value serves pending, running, erase and pending again.
//
// Every transition — Set, SetPending — ends every node stream (GET
// /node/stream and its per-node form) a handler serves while the switch
// is its Options.Node or a NodeEntry.Source: a stream's observers were
// registered on the node it was opened on (ObserveNode), so the
// page's stream subscription reconnects, its new stream observes the new
// target, and the page reads the node again on that reconnection — which
// is how an open page leaves pending without a reload. The node stream is
// served while pending (no node events reach it) for exactly that end.
// The page's erase flow polls the status, which reads through the switch,
// until the node answers. As a registry node's NodeEntry.Source the same
// *NodeSwitch is the same value across every transition, so the node
// keeps its handler (managedHandler); listing a new *node.Node as
// Source instead gets a fresh handler and is the contract's other path.
//
// A NodeSource that gains a method fails this package's build until
// NodeSwitch delegates it too, so a host that follows its node writes no
// forwarder of its own. It is safe for concurrent use.
type NodeSwitch struct {
	// cur points at the switch's state: a target, or nil and the pending
	// reason. A pointer to an immutable struct, not an atomic.Value: a
	// Store of another concrete target type than the first would panic
	// there, and a host may swap a *node.Node for a wrapper or a double.
	cur atomic.Pointer[switchState]
	// mu orders the transitions against swapped: swap is closed by the
	// transition that replaces the state a stream observes, and replaced
	// by a new one.
	mu   sync.Mutex
	swap chan struct{}
}

// switchState is one state of a NodeSwitch, never changed after it is
// stored.
type switchState struct {
	// target is the node calls reach; nil while pending.
	target  NodeSource
	pending NodePending
}

// NodePending is why a [NodeSwitch] has no node yet and since when, both
// the host's: the status page shows the reason as the host wrote it, in
// the host's language, and the time.
type NodePending struct {
	// Reason is what the node waits for ("waiting for the first device
	// list"); empty says nothing, and the page names the state alone. It
	// goes to requests with admin rights only, as ReportID does; the others
	// learn the state and Since.
	Reason string
	// Since is when the node became pending, as the host counts it; a
	// zero Since is the time of the call that set it.
	Since time.Time
	// ReportID names the diagnostic report that explains why the node is
	// pending (a failed start's, say), one the host's report source
	// ([Options].NodeReports, [NodeEntry].Reports) serves; the status
	// names it as pending_report and the status page links to it. Empty,
	// or not a report id (^[A-Za-z0-9_-]{1,64}$), names none.
	ReportID string
}

// ErrNodePending is what a pending [NodeSwitch]'s methods return in place
// of an error from a node.
var ErrNodePending = errors.New("fabricui: node pending")

var _ NodeSource = (*NodeSwitch)(nil)

// NewNodeSwitch returns a running switch over initial. It panics on nil:
// a switch without a node is a pending one (NewPendingNodeSwitch), which
// names why.
func NewNodeSwitch(initial NodeSource) *NodeSwitch {
	if initial == nil {
		panic("fabricui: NewNodeSwitch: nil source")
	}
	s := &NodeSwitch{swap: make(chan struct{})}
	s.cur.Store(&switchState{target: initial})
	return s
}

// NewPendingNodeSwitch returns a pending switch: the host has no started
// node yet, for p's reason. Set makes it running.
func NewPendingNodeSwitch(p NodePending) *NodeSwitch {
	s := &NodeSwitch{swap: make(chan struct{})}
	s.cur.Store(pendingState(p))
	return s
}

// pendingState is the state of a switch pending for p.
func pendingState(p NodePending) *switchState {
	if p.Since.IsZero() {
		p.Since = time.Now()
	}
	return &switchState{pending: p}
}

// Set makes n the target of every later call, running; a call already
// running finishes on the old target. It panics on nil: a switch without
// a node is pending, which SetPending sets with its reason.
func (s *NodeSwitch) Set(n NodeSource) {
	if n == nil {
		panic("fabricui: NodeSwitch.Set: nil source")
	}
	s.transition(&switchState{target: n})
}

// SetPending makes the switch pending for p: from running (the host
// stopped or erased its node and has no new one yet) or from pending (a
// new reason, or a new time). A call already running finishes on the old
// target.
func (s *NodeSwitch) SetPending(p NodePending) { s.transition(pendingState(p)) }

// transition stores st and ends the streams that observe the old state.
func (s *NodeSwitch) transition(st *switchState) {
	s.mu.Lock()
	s.cur.Store(st)
	old := s.swap
	s.swap = make(chan struct{})
	s.mu.Unlock()
	close(old)
}

// Pending reports whether the switch is pending, and why.
func (s *NodeSwitch) Pending() (NodePending, bool) {
	st := s.cur.Load()
	return st.pending, st.target == nil
}

// swapped is closed by the next transition. A stream reads it before it
// registers its observers on the switch: a transition in between closes
// the channel it holds, so the stream ends instead of staying on the old
// state.
func (s *NodeSwitch) swapped() <-chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.swap
}

// Current is the target calls reach now; nil while the switch is pending.
func (s *NodeSwitch) Current() NodeSource { return s.cur.Load().target }

// src is the target calls reach now, or pendingNode while pending.
func (s *NodeSwitch) src() NodeSource {
	if t := s.cur.Load().target; t != nil {
		return t
	}
	return pendingNode{}
}

// The NodeSource methods follow, in the interface's order (options.go),
// each on the current target, or on pendingNode while pending.

// Health implements [NodeSource] on the current target.
func (s *NodeSwitch) Health() (node.HealthSample, bool) { return s.src().Health() }

// LocalAddr implements [NodeSource] on the current target.
func (s *NodeSwitch) LocalAddr() string { return s.src().LocalAddr() }

// FabricInfos implements [NodeSource] on the current target.
func (s *NodeSwitch) FabricInfos(ctx context.Context) ([]node.FabricInfo, error) {
	return s.src().FabricInfos(ctx)
}

// RemoveFabric implements [NodeSource] on the current target.
func (s *NodeSwitch) RemoveFabric(ctx context.Context, fabricIndex datatype.FabricIndex) error {
	return s.src().RemoveFabric(ctx, fabricIndex)
}

// OpenOwnWindow implements [NodeSource] on the current target.
func (s *NodeSwitch) OpenOwnWindow(ctx context.Context, timeout time.Duration) error {
	return s.src().OpenOwnWindow(ctx, timeout)
}

// CloseWindow implements [NodeSource] on the current target.
func (s *NodeSwitch) CloseWindow(ctx context.Context) error { return s.src().CloseWindow(ctx) }

// Window implements [NodeSource] on the current target.
func (s *NodeSwitch) Window() node.WindowSnapshot { return s.src().Window() }

// OpenBasicWindow implements [NodeSource] on the current target.
func (s *NodeSwitch) OpenBasicWindow(ctx context.Context, creds node.WindowCredentials) error {
	return s.src().OpenBasicWindow(ctx, creds)
}

// SetupPayload implements [NodeSource] on the current target.
func (s *NodeSwitch) SetupPayload() (node.SetupPayload, error) { return s.src().SetupPayload() }

// PairingCodesFor implements [NodeSource] on the current target.
func (s *NodeSwitch) PairingCodesFor(creds node.WindowCredentials) (qr, manual string, err error) {
	return s.src().PairingCodesFor(creds)
}

// Topology implements [NodeSource] on the current target.
func (s *NodeSwitch) Topology() node.BridgeTopology { return s.src().Topology() }

// SessionDiagnostics implements [NodeSource] on the current target.
func (s *NodeSwitch) SessionDiagnostics() node.SessionDiagnostics {
	return s.src().SessionDiagnostics()
}

// Clock implements [NodeSource] on the current target.
func (s *NodeSwitch) Clock() clock.Clock { return s.src().Clock() }

// Observe implements [NodeSource] on the current target.
func (s *NodeSwitch) Observe(o node.Observers) (unsubscribe func()) { return s.src().Observe(o) }

// MDNSEnabled implements [NodeSource] on the current target.
func (s *NodeSwitch) MDNSEnabled() bool { return s.src().MDNSEnabled() }

// MDNSServices implements [NodeSource] on the current target.
func (s *NodeSwitch) MDNSServices() []node.MDNSService { return s.src().MDNSServices() }

// DiagnoseMDNS implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseMDNS() []node.MDNSFinding { return s.src().DiagnoseMDNS() }

// DiagnosticEvents implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnosticEvents() []node.DiagnosticEvent { return s.src().DiagnosticEvents() }

// Surface implements [NodeSource] on the current target.
func (s *NodeSwitch) Surface() surface.Report { return s.src().Surface() }

// ReadCluster implements [NodeSource] on the current target.
func (s *NodeSwitch) ReadCluster(ctx context.Context, endpoint datatype.EndpointNumber, cluster datatype.ClusterID) ([]node.AttributeValue, error) {
	return s.src().ReadCluster(ctx, endpoint, cluster)
}

// ReadAttribute implements [NodeSource] on the current target.
func (s *NodeSwitch) ReadAttribute(ctx context.Context, endpoint datatype.EndpointNumber, cluster datatype.ClusterID, attribute datatype.AttributeID) (node.AttributeValue, error) {
	return s.src().ReadAttribute(ctx, endpoint, cluster, attribute)
}

// Events implements [NodeSource] on the current target.
func (s *NodeSwitch) Events(q node.EventQuery) []node.Event { return s.src().Events(q) }

// Endpoints implements [NodeSource] on the current target.
func (s *NodeSwitch) Endpoints() []node.EndpointInfo { return s.src().Endpoints() }

// OnHealthSample implements [NodeSource] on the current target.
func (s *NodeSwitch) OnHealthSample(fn func(ctx context.Context, s node.HealthSample)) (unsubscribe func()) {
	return s.src().OnHealthSample(fn)
}

// OnDiagnosticEvent implements [NodeSource] on the current target.
func (s *NodeSwitch) OnDiagnosticEvent(fn func(ctx context.Context, e node.DiagnosticEvent)) (unsubscribe func()) {
	return s.src().OnDiagnosticEvent(fn)
}

// AttestationError implements [NodeSource] on the current target.
func (s *NodeSwitch) AttestationError() error { return s.src().AttestationError() }

// BootReason implements [NodeSource] on the current target.
func (s *NodeSwitch) BootReason() gendiagdef.BootReasonEnum { return s.src().BootReason() }

// SessionParameters implements [NodeSource] on the current target.
func (s *NodeSwitch) SessionParameters() node.SessionParameters {
	return s.src().SessionParameters()
}

// TriggerReannounce implements [NodeSource] on the current target.
func (s *NodeSwitch) TriggerReannounce(ctx context.Context) { s.src().TriggerReannounce(ctx) }

// DiagnosticReports implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnosticReports(kind node.DiagnosticReportKind) []node.DiagnosticReportSummary {
	return s.src().DiagnosticReports(kind)
}

// DiagnosticReport implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnosticReport(id string) (*node.DiagnosticReport, bool) {
	return s.src().DiagnosticReport(id)
}

// OnDiagnosticReport implements [NodeSource] on the current target.
func (s *NodeSwitch) OnDiagnosticReport(fn func(ctx context.Context, r node.DiagnosticReportSummary)) (unsubscribe func()) {
	return s.src().OnDiagnosticReport(fn)
}

// DiagnoseReachability implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseReachability(ctx context.Context, fabricIndex datatype.FabricIndex) (*node.DiagnosticReport, error) {
	return s.src().DiagnoseReachability(ctx, fabricIndex)
}

// DiagnoseComposition implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseComposition(ctx context.Context) (*node.DiagnosticReport, error) {
	return s.src().DiagnoseComposition(ctx)
}

// DiagnoseCommand implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseCommand(ctx context.Context, ep datatype.EndpointNumber, since time.Time) (*node.DiagnosticReport, error) {
	return s.src().DiagnoseCommand(ctx, ep, since)
}

// DiagnoseUpdate implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseUpdate(ctx context.Context, peer node.OTAPeer) (*node.DiagnosticReport, error) {
	return s.src().DiagnoseUpdate(ctx, peer)
}

// DiagnoseOwnUpdate implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseOwnUpdate(ctx context.Context) (*node.DiagnosticReport, error) {
	return s.src().DiagnoseOwnUpdate(ctx)
}

// DiagnoseStartup implements [NodeSource] on the current target.
func (s *NodeSwitch) DiagnoseStartup(ctx context.Context) (*node.DiagnosticReport, error) {
	return s.src().DiagnoseStartup(ctx)
}

// pendingNode is what a pending NodeSwitch's calls reach: ErrNodePending
// for every method with an error, the zero value for every other one, and
// subscriptions that observe nothing.
type pendingNode struct{}

var _ NodeSource = pendingNode{}

func (pendingNode) Health() (node.HealthSample, bool) { return node.HealthSample{}, false }
func (pendingNode) LocalAddr() string                 { return "" }
func (pendingNode) FabricInfos(context.Context) ([]node.FabricInfo, error) {
	return nil, ErrNodePending
}

func (pendingNode) RemoveFabric(context.Context, datatype.FabricIndex) error {
	return ErrNodePending
}
func (pendingNode) OpenOwnWindow(context.Context, time.Duration) error { return ErrNodePending }
func (pendingNode) CloseWindow(context.Context) error                  { return ErrNodePending }
func (pendingNode) Window() node.WindowSnapshot                        { return node.WindowSnapshot{} }

func (pendingNode) OpenBasicWindow(context.Context, node.WindowCredentials) error {
	return ErrNodePending
}

func (pendingNode) SetupPayload() (node.SetupPayload, error) {
	return node.SetupPayload{}, ErrNodePending
}

func (pendingNode) PairingCodesFor(node.WindowCredentials) (qr, manual string, err error) {
	return "", "", ErrNodePending
}
func (pendingNode) Topology() node.BridgeTopology               { return node.BridgeTopology{} }
func (pendingNode) SessionDiagnostics() node.SessionDiagnostics { return node.SessionDiagnostics{} }
func (pendingNode) Clock() clock.Clock                          { return clock.System{} }
func (pendingNode) Observe(node.Observers) (unsubscribe func()) { return func() {} }
func (pendingNode) MDNSEnabled() bool                           { return false }
func (pendingNode) MDNSServices() []node.MDNSService            { return nil }
func (pendingNode) DiagnoseMDNS() []node.MDNSFinding            { return nil }
func (pendingNode) DiagnosticEvents() []node.DiagnosticEvent    { return nil }
func (pendingNode) Surface() surface.Report                     { return surface.Report{} }
func (pendingNode) ReadCluster(context.Context, datatype.EndpointNumber, datatype.ClusterID) ([]node.AttributeValue, error) {
	return nil, ErrNodePending
}

func (pendingNode) ReadAttribute(context.Context, datatype.EndpointNumber, datatype.ClusterID, datatype.AttributeID) (node.AttributeValue, error) {
	return node.AttributeValue{}, ErrNodePending
}
func (pendingNode) Events(node.EventQuery) []node.Event { return nil }
func (pendingNode) Endpoints() []node.EndpointInfo      { return nil }
func (pendingNode) OnHealthSample(func(context.Context, node.HealthSample)) (unsubscribe func()) {
	return func() {}
}

func (pendingNode) OnDiagnosticEvent(func(context.Context, node.DiagnosticEvent)) (unsubscribe func()) {
	return func() {}
}
func (pendingNode) AttestationError() error                   { return nil }
func (pendingNode) BootReason() gendiagdef.BootReasonEnum     { return 0 }
func (pendingNode) SessionParameters() node.SessionParameters { return node.SessionParameters{} }
func (pendingNode) TriggerReannounce(context.Context)         {}
func (pendingNode) DiagnosticReports(node.DiagnosticReportKind) []node.DiagnosticReportSummary {
	return nil
}
func (pendingNode) DiagnosticReport(string) (*node.DiagnosticReport, bool) { return nil, false }
func (pendingNode) OnDiagnosticReport(func(context.Context, node.DiagnosticReportSummary)) (unsubscribe func()) {
	return func() {}
}

func (pendingNode) DiagnoseReachability(context.Context, datatype.FabricIndex) (*node.DiagnosticReport, error) {
	return nil, ErrNodePending
}

func (pendingNode) DiagnoseComposition(context.Context) (*node.DiagnosticReport, error) {
	return nil, ErrNodePending
}

func (pendingNode) DiagnoseCommand(context.Context, datatype.EndpointNumber, time.Time) (*node.DiagnosticReport, error) {
	return nil, ErrNodePending
}

func (pendingNode) DiagnoseUpdate(context.Context, node.OTAPeer) (*node.DiagnosticReport, error) {
	return nil, ErrNodePending
}

func (pendingNode) DiagnoseOwnUpdate(context.Context) (*node.DiagnosticReport, error) {
	return nil, ErrNodePending
}

func (pendingNode) DiagnoseStartup(context.Context) (*node.DiagnosticReport, error) {
	return nil, ErrNodePending
}

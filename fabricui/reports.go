// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package fabricui

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strconv"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
)

// ReportVariant is a rendering of a diagnostic report (go-fabric
// diagreport.Variant): [ReportFull] as recorded — no secret, every
// identifier — or [ReportPublic], every identifier replaced, fit for a
// public issue.
type ReportVariant string

// The variants.
const (
	ReportFull   ReportVariant = "full"
	ReportPublic ReportVariant = "public"
)

// ReportSummary is the head of a kept diagnostic report, as the report
// routes list it (contract 0.24.0, DiagnosticReportSummary): go-fabric's
// diagreport.Summary with what the report says of its peer.
type ReportSummary struct {
	// ID identifies the report; Kind is the operation it records
	// (pairing, reachability, composition, command, ota, camera,
	// startup; a later go-fabric may add one), Role the side it was
	// recorded on (controller or device).
	ID, Kind, Role string
	Start, End     time.Time
	// Outcome is succeeded, failed or cancelled.
	Outcome string
	// Code, Responsibility and Summary are the diagnosis: its stable
	// code, who acts first, and the module's English sentence; empty
	// when nothing needs explaining.
	Code, Responsibility, Summary string
	// Trigger is why the report was cut (on-demand, offline, start, …);
	// empty for a kind without one.
	Trigger string
	// VendorID and ProductID are the device's, nil when the report names
	// none.
	VendorID, ProductID *uint16
	// Node is the peer's operational node id: on the controller the
	// commissioned node a reachability, update or camera report is about,
	// on a node the requestor of its own OTA provider; 0 for none.
	Node datatype.NodeID
	// FabricIndex is the fabric the report concerns; 0 for none.
	FabricIndex datatype.FabricIndex
	// Endpoint is a command report's endpoint; nil for another kind.
	Endpoint *datatype.EndpointNumber
}

// ReportDocument is one kept diagnostic report: its head and its two
// renderings in go-fabric's own formats — the JSON of schema
// go-fabric.diagreport/v1 and the Markdown issue text. [ReportDocumentOf]
// is the one over a go-fabric report.
type ReportDocument interface {
	Summary() ReportSummary
	JSON(v ReportVariant) ([]byte, error)
	Markdown(v ReportVariant) string
}

// DiagnoseRequest is an on-demand diagnosis (POST
// …/diagnostic-reports, contract 0.24.0).
type DiagnoseRequest struct {
	// Kind is the report to cut: reachability, composition, command,
	// update or startup. Which kinds a source cuts is its role's: the
	// controller cuts reachability and update of a commissioned node and
	// startup; a node every one.
	Kind string
	// Node is the commissioned node on the controller (reachability,
	// update); on a node, with FabricIndex, the requestor of the node's
	// own OTA provider (update) — 0 asks for the node's own update.
	Node datatype.NodeID
	// FabricIndex is the fabric of a node's reachability report, and of
	// the requestor of an update report.
	FabricIndex datatype.FabricIndex
	// Endpoint is a node's command report's endpoint; nil for another
	// kind.
	Endpoint *datatype.EndpointNumber
	// Since bounds a command report: zero is the whole record.
	Since time.Time
}

// The on-demand kinds of [DiagnoseRequest].Kind.
const (
	DiagnoseReachability = "reachability"
	DiagnoseComposition  = "composition"
	DiagnoseCommand      = "command"
	DiagnoseUpdate       = "update"
	DiagnoseStartup      = "startup"
)

// DiagnosticReportSource is the diagnostic reports of one node or of the
// controller (contract 0.24.0): the reports go-fabric keeps, a report by
// id, the on-demand diagnoses and a callback for every new report. The
// node family reads it from [NodeSource]; the controller family from
// [ControllerSource].DiagnosticReports. [DiagnosticReportsOf] is the one
// over go-fabric's keeper.
type DiagnosticReportSource interface {
	// Reports lists the kept reports' heads, newest first; kind "" is
	// every kind.
	Reports(kind string) []ReportSummary
	// Report is the kept report id; false for an id not kept.
	Report(id string) (ReportDocument, bool)
	// Diagnose cuts a report now, keeps it and returns it. Refusals:
	// [ErrInvalidArgument] for a kind the source does not cut or a
	// request that misses what its kind needs (400), [ErrNodeNotFound]
	// and [ErrEndpointNotFound] (404), [ErrNoRecord] when nothing was
	// recorded to cut a report from (404), [ErrNotImplemented] when the
	// role keeps no recorder for the kind (501); any other error answers
	// 500.
	Diagnose(ctx context.Context, req DiagnoseRequest) (ReportDocument, error)
	// OnReport registers fn for every report kept from now on and
	// returns the function that unregisters it. fn runs on the
	// recorder's goroutine and must not block.
	OnReport(fn func(ReportSummary)) (unsubscribe func())
}

// ErrNoRecord is a diagnosis with nothing recorded to cut a report from
// (go-fabric diagreport.ErrNoRecord, or a fabric the node neither holds
// nor recorded): 404 not_found.
var ErrNoRecord = errors.New("fabricui: nothing recorded")

// DiagnosticReportKeeper is go-fabric's report keeper as both roles
// expose it: *node.Node and *controller.Controller have these methods
// (go-fabric node/diagreport.go and controller/diagreport_keep.go,
// v0.40.0).
type DiagnosticReportKeeper interface {
	DiagnosticReports(kind diagreport.Kind) []diagreport.Summary
	DiagnosticReport(id string) (*diagreport.Report, bool)
	OnDiagnosticReport(fn func(diagreport.Summary)) (unsubscribe func())
}

// DiagnosticReportsOf is the [DiagnosticReportSource] over k, with
// diagnose cutting the on-demand reports (nil cuts none: every request
// answers [ErrNotImplemented]). go-fabric's diagreport.ErrNoRecorder
// from diagnose answers [ErrNotImplemented], diagreport.ErrNoRecord
// [ErrNoRecord]; diagnose maps the role's other refusals itself.
func DiagnosticReportsOf(k DiagnosticReportKeeper, diagnose func(context.Context, DiagnoseRequest) (*diagreport.Report, error)) DiagnosticReportSource {
	return keeperReports{k: k, diagnose: diagnose}
}

// ReportDocumentOf is r as a [ReportDocument]: its renderings are
// go-fabric's (diagreport.Report.JSON and Markdown).
func ReportDocumentOf(r *diagreport.Report) ReportDocument { return reportDoc{r: r} }

type keeperReports struct {
	k        DiagnosticReportKeeper
	diagnose func(context.Context, DiagnoseRequest) (*diagreport.Report, error)
}

func (s keeperReports) Reports(kind string) []ReportSummary {
	heads := s.k.DiagnosticReports(diagreport.Kind(kind))
	out := make([]ReportSummary, 0, len(heads))
	for i := range heads {
		out = append(out, s.summary(&heads[i]))
	}
	return out
}

// summary is h with the peer its report names, read once per report
// (peers).
func (s keeperReports) summary(h *diagreport.Summary) ReportSummary {
	out := summaryOfHead(h)
	key, cacheable := peerKeyOf(s.k, h)
	p, ok := reportPeer{}, false
	if cacheable {
		p, ok = peers.get(key)
	}
	if !ok {
		if r, found := s.k.DiagnosticReport(h.ID); found {
			p = peerOf(r)
			if cacheable {
				peers.put(key, p)
			}
		}
	}
	p.apply(&out)
	return out
}

func (s keeperReports) Report(id string) (ReportDocument, bool) {
	r, ok := s.k.DiagnosticReport(id)
	if !ok {
		return nil, false
	}
	return reportDoc{r: r}, true
}

func (s keeperReports) Diagnose(ctx context.Context, req DiagnoseRequest) (ReportDocument, error) {
	if s.diagnose == nil {
		return nil, ErrNotImplemented
	}
	r, err := s.diagnose(ctx, req)
	switch {
	case errors.Is(err, diagreport.ErrNoRecorder):
		return nil, fmt.Errorf("%w: %w", ErrNotImplemented, err)
	case errors.Is(err, diagreport.ErrNoRecord):
		return nil, fmt.Errorf("%w: %w", ErrNoRecord, err)
	case err != nil:
		return nil, err
	case r == nil:
		return nil, ErrNoRecord
	}
	return reportDoc{r: r}, nil
}

func (s keeperReports) OnReport(fn func(ReportSummary)) (unsubscribe func()) {
	if fn == nil {
		return func() {}
	}
	u := s.k.OnDiagnosticReport(func(h diagreport.Summary) { fn(s.summary(&h)) })
	if u == nil {
		return func() {}
	}
	return u
}

// reportDoc is a go-fabric report as a [ReportDocument].
type reportDoc struct{ r *diagreport.Report }

func (d reportDoc) Summary() ReportSummary {
	h := d.r.Summary()
	out := summaryOfHead(&h)
	peerOf(d.r).apply(&out)
	return out
}

func (d reportDoc) JSON(v ReportVariant) ([]byte, error) { return d.r.JSON(diagreport.Variant(v)) }

func (d reportDoc) Markdown(v ReportVariant) string { return d.r.Markdown(diagreport.Variant(v)) }

// summaryOfHead is go-fabric's head without the peer.
func summaryOfHead(h *diagreport.Summary) ReportSummary {
	return ReportSummary{
		ID: h.ID, Kind: string(h.Kind), Role: string(h.Role), Start: h.Start, End: h.End,
		Outcome: string(h.Outcome), Code: string(h.Code), Responsibility: string(h.Responsibility),
		Summary: h.Summary, VendorID: h.VendorID, ProductID: h.ProductID,
	}
}

// reportPeer is what a report says of its peer, beside the head
// go-fabric's Summary carries.
type reportPeer struct {
	trigger  string
	node     datatype.NodeID
	fabric   datatype.FabricIndex
	endpoint *datatype.EndpointNumber
}

func (p reportPeer) apply(s *ReportSummary) {
	s.Trigger, s.Node, s.FabricIndex, s.Endpoint = p.trigger, p.node, p.fabric, p.endpoint
}

// peerOf reads the peer from r's body: the reachability's node id on the
// controller (on a node the id is the node's own, so it is not the
// peer), the OTA record's peer and fabric, the camera's node, the command
// record's endpoint, and every body's trigger.
func peerOf(r *diagreport.Report) reportPeer {
	var p reportPeer
	switch {
	case r.Reachability != nil:
		p.trigger, p.fabric = r.Reachability.Trigger, datatype.FabricIndex(r.Reachability.FabricIndex)
		if r.Role == diagreport.RoleController {
			p.node = hexNode(r.Reachability.NodeID)
		}
	case r.OTA != nil:
		p.trigger, p.fabric, p.node = r.OTA.Trigger, datatype.FabricIndex(r.OTA.FabricIndex), hexNode(r.OTA.Peer)
	case r.Camera != nil:
		p.trigger, p.node = r.Camera.Trigger, hexNode(r.Camera.Node)
	case r.Command != nil:
		ep := datatype.EndpointNumber(r.Command.Endpoint)
		p.trigger, p.endpoint = r.Command.Trigger, &ep
	case r.Composition != nil:
		p.trigger = r.Composition.Trigger
	case r.Startup != nil:
		p.trigger = r.Startup.Trigger
	}
	return p
}

// hexNode is a report's 16-hex-digit node id; 0 for none or for a hash
// (the public variant's).
func hexNode(s string) datatype.NodeID {
	if s == "" || len(s) > 16 {
		return 0
	}
	v, err := strconv.ParseUint(s, 16, 64)
	if err != nil {
		return 0
	}
	return datatype.NodeID(v)
}

// TODO(wave G, decision G-6): go-fabric adds the peer and the trigger to
// diagreport.Summary in its own pull request; once fabricui moves to it,
// summary reads them from the head and peerOf, peerKey and peers go.

// peerKey names a report within its keeper: a kept report does not
// change, but two keepers may hold the same id (a host's deterministic
// ids, a test's), so the keeper's identity is part of the key.
type peerKey struct {
	keeper uintptr
	id     string
	start  int64
}

// peerKeyOf is h's key in peers. The keeper is named by its pointer
// only — *node.Node, *controller.Controller, *MemoryReports —, which
// cannot panic as a map key; a keeper that is not a pointer is not
// cached, and its peers are read for every listing.
func peerKeyOf(k DiagnosticReportKeeper, h *diagreport.Summary) (peerKey, bool) {
	v := reflect.ValueOf(k)
	if v.Kind() != reflect.Pointer || v.IsNil() {
		return peerKey{}, false
	}
	return peerKey{keeper: v.Pointer(), id: h.ID, start: h.Start.UnixNano()}, true
}

// peerCache keeps the peer of each report listed, by keeper and id. It
// is bounded: past maxPeers entries it starts again.
type peerCache struct {
	mu sync.Mutex
	m  map[peerKey]reportPeer
}

const maxPeers = 1024

var peers = &peerCache{m: map[peerKey]reportPeer{}}

func (c *peerCache) get(id peerKey) (reportPeer, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	p, ok := c.m[id]
	return p, ok
}

func (c *peerCache) put(id peerKey, p reportPeer) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.m) >= maxPeers {
		clear(c.m)
	}
	c.m[id] = p
}

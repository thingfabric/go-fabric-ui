// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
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
	// startup; a node every one. A source that implements
	// [HostDiagnoser] also gets the host's own kinds it declares
	// (contract 0.25.0), with the members the request carries checked
	// only for their range: which of them the host's kind takes is the
	// source's to refuse with [ErrInvalidArgument].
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
	// recorder's goroutine, under the context the recorder handed its
	// callback (go-fabric's OnDiagnosticReport, issue 811), and must not
	// block.
	OnReport(fn func(ctx context.Context, s ReportSummary)) (unsubscribe func())
}

// HostDiagnoser is the optional port of a [DiagnosticReportSource] that
// cuts kinds of its host's own on demand (contract 0.25.0): a host that
// wraps [NodeReports] or the controller's source to add a report kind of
// its own (go-fabric-server's "server", say) declares here which of its
// kinds its Diagnose cuts. The handler asserts it on the source it
// serves — [Options].NodeReports, [NodeEntry].Reports,
// [ControllerSource].DiagnosticReports — lists the kinds in the report
// list's diagnose_kinds, where the pages' run-diagnosis selector offers
// them, and passes a POST of one to Diagnose instead of refusing it. A
// kind the source does not declare stays refused with 400 before
// Diagnose is called.
type HostDiagnoser interface {
	// DiagnoseKinds is the host's kinds Diagnose cuts on demand, in the
	// order the pages offer them. The handler drops a kind that is not a
	// report kind (^[a-z][a-z0-9-]{0,31}$), one of go-fabric's own
	// (pairing, reachability, composition, command, update, ota, camera,
	// startup, whose rules stay the family's) and a repeat. It is read on
	// every request and must not block.
	DiagnoseKinds() []string
}

// goFabricKinds are go-fabric's report kinds (diagreport.Kind) and its
// on-demand diagnoses' names: a host cannot declare one of them.
var goFabricKinds = []string{
	"pairing", DiagnoseReachability, DiagnoseComposition, DiagnoseCommand,
	DiagnoseUpdate, "ota", "camera", DiagnoseStartup,
}

// hostDiagnoseKinds is the host's kinds src declares, cleaned as
// [HostDiagnoser] says; nil when src declares none.
func hostDiagnoseKinds(src DiagnosticReportSource) []string {
	hd, ok := src.(HostDiagnoser)
	if !ok {
		return nil
	}
	var out []string
	for _, k := range hd.DiagnoseKinds() {
		if reportKindPattern.MatchString(k) && !slices.Contains(goFabricKinds, k) && !slices.Contains(out, k) {
			out = append(out, k)
		}
	}
	return out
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
	OnDiagnosticReport(fn func(ctx context.Context, s diagreport.Summary)) (unsubscribe func())
}

// DiagnosticReportsOf is the [DiagnosticReportSource] over k, with
// diagnose cutting the on-demand reports (nil cuts none: every request
// answers [ErrNotImplemented]). go-fabric's diagreport.ErrNoRecorder
// from diagnose answers [ErrNotImplemented], diagreport.ErrNoRecord
// [ErrNoRecord]; diagnose maps the role's other refusals itself.
func DiagnosticReportsOf(k DiagnosticReportKeeper, diagnose func(context.Context, DiagnoseRequest) (*diagreport.Report, error)) DiagnosticReportSource {
	return keeperReports{k: k, diagnose: diagnose}
}

// NodeReports is n's [DiagnosticReportSource], the one the node routes
// serve: n's kept reports, and the on-demand cuts of reachability,
// composition, command, update and startup through n's Diagnose methods,
// with n's refusals mapped onto [ErrInvalidArgument], [ErrNoRecord],
// [ErrEndpointNotFound] and [ErrNotImplemented]. A host that offers the
// reports on another surface (an assistant's tools, say) reads them
// through it, so both surfaces answer the same kinds with the same
// refusals (issue 132).
func NodeReports(n NodeSource) DiagnosticReportSource {
	return DiagnosticReportsOf(n, nodeDiagnose(n))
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

// summary is h in the port's terms.
func (s keeperReports) summary(h *diagreport.Summary) ReportSummary {
	return reportSummaryFrom(h)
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

func (s keeperReports) OnReport(fn func(context.Context, ReportSummary)) (unsubscribe func()) {
	if fn == nil {
		return func() {}
	}
	u := s.k.OnDiagnosticReport(func(ctx context.Context, h diagreport.Summary) { fn(ctx, s.summary(&h)) })
	if u == nil {
		return func() {}
	}
	return u
}

// reportDoc is a go-fabric report as a [ReportDocument].
type reportDoc struct{ r *diagreport.Report }

func (d reportDoc) Summary() ReportSummary {
	h := d.r.Summary()
	return reportSummaryFrom(&h)
}

func (d reportDoc) JSON(v ReportVariant) ([]byte, error) { return d.r.JSON(diagreport.Variant(v)) }

func (d reportDoc) Markdown(v ReportVariant) string { return d.r.Markdown(diagreport.Variant(v)) }

// reportSummaryFrom is go-fabric's head in the port's terms, with what the
// report is about from its Subject and Trigger (go-fabric diagreport
// Summary.Subject, Summary.Trigger). A device-side reachability report's
// node id is the node's own, not a peer, so it names none.
func reportSummaryFrom(h *diagreport.Summary) ReportSummary {
	out := ReportSummary{
		ID: h.ID, Kind: string(h.Kind), Role: string(h.Role), Start: h.Start, End: h.End,
		Outcome: string(h.Outcome), Code: string(h.Code), Responsibility: string(h.Responsibility),
		Summary: h.Summary, VendorID: h.VendorID, ProductID: h.ProductID, Trigger: h.Trigger,
	}
	if sub := h.Subject; sub != nil {
		out.FabricIndex = datatype.FabricIndex(sub.FabricIndex)
		if h.Kind != diagreport.KindReachability || h.Role == diagreport.RoleController {
			out.Node = hexNode(sub.NodeID)
		}
		if sub.Endpoint != nil {
			ep := datatype.EndpointNumber(*sub.Endpoint)
			out.Endpoint = &ep
		}
	}
	return out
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

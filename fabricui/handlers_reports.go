// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// The diagnostic report routes of both families (contract 0.24.0): the
// list of the kept reports, one report in go-fabric's JSON or Markdown in
// the full or the public variant, and the on-demand diagnoses. The node
// family's are hand-written below; the controller's bodies follow the
// generated interface. Both serve the same shapes from a
// [DiagnosticReportSource].

// reportKindPattern is the contract's ReportKind.
var reportKindPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{0,31}$`)

// reportIDPattern is the contract's ReportID.
var reportIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// reportSummaryOf is s on the wire.
func reportSummaryOf(s *ReportSummary) api.DiagnosticReportSummary {
	out := api.DiagnosticReportSummary{
		ID: s.ID, Kind: s.Kind, Role: s.Role, Start: s.Start.UTC(), End: s.End.UTC(), Outcome: s.Outcome,
		Code: optString(s.Code), Responsibility: optString(s.Responsibility), Summary: optString(s.Summary),
		Trigger: optString(s.Trigger), VendorID: optUint(s.VendorID), ProductID: optUint(s.ProductID),
	}
	if s.Node != 0 {
		out.NodeIDHex = ptr(hex64(s.Node))
	}
	if s.FabricIndex != 0 {
		out.FabricIndex = ptr(int(s.FabricIndex))
	}
	if s.Endpoint != nil {
		out.Endpoint = ptr(int(*s.Endpoint))
	}
	return out
}

// reportFilter selects the reports a list route serves.
type reportFilter struct {
	kind     string
	node     datatype.NodeID
	fabric   datatype.FabricIndex
	endpoint *datatype.EndpointNumber
}

func (f reportFilter) keep(s *ReportSummary) bool {
	switch {
	case f.node != 0 && s.Node != f.node:
		return false
	case f.fabric != 0 && s.FabricIndex != f.fabric:
		return false
	case f.endpoint != nil && (s.Endpoint == nil || *s.Endpoint != *f.endpoint):
		return false
	}
	return true
}

// reportList is the kept reports f selects, newest first, on the wire.
func reportList(src DiagnosticReportSource, f reportFilter) api.DiagnosticReportList {
	all := src.Reports(f.kind)
	out := api.DiagnosticReportList{Reports: make([]api.DiagnosticReportSummary, 0, len(all))}
	if kinds := hostDiagnoseKinds(src); len(kinds) > 0 {
		out.DiagnoseKinds = &kinds
	}
	for i := range all {
		if f.keep(&all[i]) {
			out.Reports = append(out.Reports, reportSummaryOf(&all[i]))
		}
	}
	return out
}

// reportRendering is a report as a route answers it: the bytes, their
// type and the attachment's name.
type reportRendering struct {
	body        []byte
	contentType string
	disposition string
}

// renderReport is doc in variant and format ("json" or "markdown"; empty
// is json, an empty variant public).
func renderReport(doc ReportDocument, variant, format string) (reportRendering, error) {
	v := ReportPublic
	switch variant {
	case "", string(ReportPublic):
	case string(ReportFull):
		v = ReportFull
	default:
		return reportRendering{}, badRequest("variant: %q is not public or full", variant)
	}
	s := doc.Summary()
	name := "go-fabric-" + fileSafe(s.Kind) + "-" + fileSafe(s.ID) + "-" + string(v)
	switch format {
	case "", "json":
		b, err := doc.JSON(v)
		if err != nil {
			return reportRendering{}, fmt.Errorf("render the report: %w", err)
		}
		return reportRendering{body: b, contentType: "application/json; charset=utf-8", disposition: attachment(name + ".json")}, nil
	case "markdown":
		return reportRendering{body: []byte(doc.Markdown(v)), contentType: "text/markdown; charset=utf-8", disposition: attachment(name + ".md")}, nil
	}
	return reportRendering{}, badRequest("format: %q is not json or markdown", format)
}

// fileSafe keeps the characters a file name may carry unquoted.
func fileSafe(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_':
			return r
		}
		return '_'
	}, s)
}

func attachment(name string) string { return `attachment; filename="` + name + `"` }

func (rr reportRendering) write(w http.ResponseWriter) error {
	w.Header().Set("Content-Type", rr.contentType)
	if rr.disposition != "" {
		w.Header().Set("Content-Disposition", rr.disposition)
	}
	w.Header().Set("Content-Length", strconv.Itoa(len(rr.body)))
	w.WriteHeader(http.StatusOK)
	_, err := w.Write(rr.body)
	return err
}

// VisitGetControllerDiagnosticReportResponse and
// VisitDiagnoseControllerResponse write the report as go-fabric rendered
// it: the generated responses would decode and encode it again.
func (rr reportRendering) VisitGetControllerDiagnosticReportResponse(w http.ResponseWriter) error {
	return rr.write(w)
}

func (rr reportRendering) VisitDiagnoseControllerResponse(w http.ResponseWriter) error {
	return rr.write(w)
}

// diagnosedReport is the full JSON of a report a diagnosis cut, without
// an attachment header: the page shows it.
func diagnosedReport(doc ReportDocument) (reportRendering, error) {
	b, err := doc.JSON(ReportFull)
	if err != nil {
		return reportRendering{}, fmt.Errorf("render the report: %w", err)
	}
	return reportRendering{body: b, contentType: "application/json; charset=utf-8"}, nil
}

// reportProblem is a report source's refusal as the problem the report
// routes declare; any other error is returned as it is (500).
func reportProblem(err error) error {
	switch {
	case errors.Is(err, ErrInvalidArgument):
		return &apiProblem{http.StatusBadRequest, codeBadRequest, "Invalid request", err.Error()}
	case errors.Is(err, ErrNoRecord):
		return &apiProblem{http.StatusNotFound, codeNotFound, "Nothing recorded", err.Error()}
	case errors.Is(err, ErrNodeNotFound):
		return &apiProblem{http.StatusNotFound, codeNotFound, "No such node", err.Error()}
	case errors.Is(err, ErrEndpointNotFound):
		return &apiProblem{http.StatusNotFound, codeNotFound, "No such endpoint", err.Error()}
	case errors.Is(err, ErrNotImplemented):
		return &apiProblem{http.StatusNotImplemented, codeNotImplemented, "Not implemented", err.Error()}
	}
	return err
}

// noReport is the 404 of a report id the source does not keep.
func noReport(id string) error {
	return &apiProblem{http.StatusNotFound, codeNotFound, "No such report", "no kept report has the id " + id}
}

// diagnoseOf is the request b of a family: node true for the node
// family, which takes fabric_index, endpoint and since; the controller
// takes node_id_hex alone. hostKinds are the kinds the family's source
// declares ([HostDiagnoser], contract 0.25.0): one of them passes with
// its members range-checked, the family's own refusals of a member
// standing (the controller takes no fabric_index, endpoint or since);
// which members the host's kind takes is the source's to check.
func diagnoseOf(b *api.DiagnoseRequest, nodeFamily bool, hostKinds []string) (DiagnoseRequest, error) {
	req := DiagnoseRequest{Kind: b.Kind}
	if b.NodeIDHex != nil {
		id, err := parseNodeID("node_id_hex", *b.NodeIDHex)
		if err != nil {
			return req, err
		}
		req.Node = id
	}
	if b.FabricIndex != nil {
		if *b.FabricIndex < 1 || *b.FabricIndex > 254 {
			return req, badRequest("fabric_index: %d is not 1 to 254", *b.FabricIndex)
		}
		req.FabricIndex = datatype.FabricIndex(*b.FabricIndex) //nolint:gosec // range-checked above
	}
	if b.Endpoint != nil {
		ep, err := reportEndpointOf(*b.Endpoint)
		if err != nil {
			return req, err
		}
		req.Endpoint = &ep
	}
	if b.Since != nil {
		req.Since = *b.Since
	}
	if !nodeFamily {
		if b.FabricIndex != nil || b.Endpoint != nil || b.Since != nil {
			return req, badRequest("fabric_index, endpoint and since are the node family's; the controller takes node_id_hex")
		}
		if slices.Contains(hostKinds, req.Kind) {
			return req, nil
		}
		switch req.Kind {
		case DiagnoseReachability, DiagnoseUpdate:
			if b.NodeIDHex == nil {
				return req, badRequest("%s needs node_id_hex", req.Kind)
			}
		case DiagnoseStartup:
			if b.NodeIDHex != nil {
				return req, badRequest("startup takes no node_id_hex")
			}
		default:
			return req, badRequest("kind: the controller does not cut %q on demand", req.Kind)
		}
		return req, nil
	}
	if slices.Contains(hostKinds, req.Kind) {
		return req, nil
	}
	allowed := map[string]string{
		DiagnoseReachability: "fabric_index",
		DiagnoseComposition:  "",
		DiagnoseCommand:      "endpoint since",
		DiagnoseUpdate:       "node_id_hex fabric_index",
		DiagnoseStartup:      "",
	}
	takes, ok := allowed[req.Kind]
	if !ok {
		return req, badRequest("kind: %q is not reachability, composition, command, update or startup", req.Kind)
	}
	for name, set := range map[string]bool{
		"fabric_index": b.FabricIndex != nil, "endpoint": b.Endpoint != nil,
		"since": b.Since != nil, "node_id_hex": b.NodeIDHex != nil,
	} {
		if set && !strings.Contains(takes, name) {
			return req, badRequest("%s takes no %s", req.Kind, name)
		}
	}
	switch {
	case req.Kind == DiagnoseReachability && b.FabricIndex == nil:
		return req, badRequest("reachability needs fabric_index")
	case req.Kind == DiagnoseCommand && b.Endpoint == nil:
		return req, badRequest("command needs endpoint")
	case req.Kind == DiagnoseUpdate && (b.NodeIDHex == nil) != (b.FabricIndex == nil):
		return req, badRequest("update names a requestor with node_id_hex and fabric_index together, or neither for the node's own update")
	}
	return req, nil
}

// nodeDiagnose cuts the node's on-demand reports through its facade.
func nodeDiagnose(n NodeSource) func(context.Context, DiagnoseRequest) (*diagreport.Report, error) {
	return func(ctx context.Context, req DiagnoseRequest) (*diagreport.Report, error) {
		var r *diagreport.Report
		var err error
		switch req.Kind {
		case DiagnoseReachability:
			r, err = n.DiagnoseReachability(ctx, req.FabricIndex)
		case DiagnoseComposition:
			r, err = n.DiagnoseComposition(ctx)
		case DiagnoseCommand:
			if req.Endpoint == nil {
				return nil, fmt.Errorf("%w: command needs an endpoint", ErrInvalidArgument)
			}
			r, err = n.DiagnoseCommand(ctx, *req.Endpoint, req.Since)
		case DiagnoseUpdate:
			if req.Node != 0 {
				r, err = n.DiagnoseUpdate(ctx, node.OTAPeer{FabricIndex: req.FabricIndex, NodeID: req.Node})
			} else {
				r, err = n.DiagnoseOwnUpdate(ctx)
			}
		case DiagnoseStartup:
			r, err = n.DiagnoseStartup(ctx)
		default:
			return nil, fmt.Errorf("%w: the node does not cut %q on demand", ErrInvalidArgument, req.Kind)
		}
		switch {
		case errors.Is(err, node.ErrFabricNotFound):
			// A fabric neither in the table nor in the record.
			return nil, fmt.Errorf("%w: %w", ErrNoRecord, err)
		case errors.Is(err, node.ErrUnknownEndpoint):
			return nil, fmt.Errorf("%w: %w", ErrEndpointNotFound, err)
		}
		return r, err
	}
}

// --- the node family --------------------------------------------------

// nodeReportError answers a report route's error: its problem, or 500.
func (h *handler) nodeReportError(w http.ResponseWriter, r *http.Request, err error) {
	err = reportProblem(err)
	if p, ok := errors.AsType[*apiProblem](err); ok {
		writeProblem(w, r, p.status, p.code, p.title, p.detail)
		return
	}
	h.serverError(w, r, "Diagnostic report failed", err)
}

// diagnosticReports serves GET /node/diagnostic-reports.
func (h *handler) diagnosticReports(w http.ResponseWriter, r *http.Request) {
	src, ok := h.nodeReportsServe(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	f := reportFilter{kind: q.Get("kind")}
	if f.kind != "" && !reportKindPattern.MatchString(f.kind) {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request parameter", "kind: not a report kind")
		return
	}
	if v := q.Get("fabric_index"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 254 {
			writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request parameter", "fabric_index: not 1 to 254")
			return
		}
		f.fabric = datatype.FabricIndex(n) //nolint:gosec // range-checked above
	}
	if v := q.Get("endpoint"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request parameter", "endpoint: not a number")
			return
		}
		ep, err := reportEndpointOf(n)
		if err != nil {
			h.nodeReportError(w, r, err)
			return
		}
		f.endpoint = &ep
	}
	writeJSON(w, reportList(src, f))
}

// diagnosticReport serves GET /node/diagnostic-reports/{report}.
func (h *handler) diagnosticReport(w http.ResponseWriter, r *http.Request) {
	src, ok := h.nodeReportsServe(w, r)
	if !ok {
		return
	}
	id := r.PathValue("report")
	if !reportIDPattern.MatchString(id) {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request parameter", "report: not a report id")
		return
	}
	doc, ok := src.Report(id)
	if !ok {
		h.nodeReportError(w, r, noReport(id))
		return
	}
	q := r.URL.Query()
	rr, err := renderReport(doc, q.Get("variant"), q.Get("format"))
	if err != nil {
		h.nodeReportError(w, r, err)
		return
	}
	_ = rr.write(w)
}

// diagnose serves POST /node/diagnostic-reports.
func (h *handler) diagnose(w http.ResponseWriter, r *http.Request) {
	src, ok := h.nodeReportsServe(w, r)
	if !ok {
		return
	}
	var body api.DiagnoseRequest
	if err := decodeJSON(w, r, &body); err != nil {
		badBody(w, r, err)
		return
	}
	req, err := diagnoseOf(&body, true, hostDiagnoseKinds(src))
	if err != nil {
		h.nodeReportError(w, r, err)
		return
	}
	doc, err := src.Diagnose(r.Context(), req)
	if err != nil {
		h.nodeReportError(w, r, err)
		return
	}
	rr, err := diagnosedReport(doc)
	if err != nil {
		h.nodeReportError(w, r, err)
		return
	}
	_ = rr.write(w)
}

// --- the controller family ---------------------------------------------

// reports is the controller's report source; 501 without one.
func (s *controllerServer) reports() (DiagnosticReportSource, error) {
	if rs := s.src.DiagnosticReports(); rs != nil {
		return rs, nil
	}
	return nil, &apiProblem{http.StatusNotImplemented, codeNotImplemented, "Not implemented", "the host's controller keeps no diagnostic reports"}
}

func (s *controllerServer) ListControllerDiagnosticReports(_ context.Context, req api.ListControllerDiagnosticReportsRequestObject) (api.ListControllerDiagnosticReportsResponseObject, error) {
	rs, err := s.reports()
	if err != nil {
		return nil, err
	}
	var f reportFilter
	if req.Params.Kind != nil {
		f.kind = *req.Params.Kind
		if f.kind != "" && !reportKindPattern.MatchString(f.kind) {
			return nil, badRequest("kind: not a report kind")
		}
	}
	if req.Params.Node != nil {
		id, err := parseNodeID("node", *req.Params.Node)
		if err != nil {
			return nil, err
		}
		f.node = id
	}
	return api.ListControllerDiagnosticReports200JSONResponse(reportList(rs, f)), nil
}

func (s *controllerServer) GetControllerDiagnosticReport(_ context.Context, req api.GetControllerDiagnosticReportRequestObject) (api.GetControllerDiagnosticReportResponseObject, error) {
	rs, err := s.reports()
	if err != nil {
		return nil, err
	}
	if !reportIDPattern.MatchString(req.Report) {
		return nil, badRequest("report: not a report id")
	}
	doc, ok := rs.Report(req.Report)
	if !ok {
		return nil, noReport(req.Report)
	}
	var variant, format string
	if req.Params.Variant != nil {
		variant = string(*req.Params.Variant)
	}
	if req.Params.Format != nil {
		format = string(*req.Params.Format)
	}
	return renderReport(doc, variant, format)
}

func (s *controllerServer) DiagnoseController(ctx context.Context, req api.DiagnoseControllerRequestObject) (api.DiagnoseControllerResponseObject, error) {
	rs, err := s.reports()
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, badRequest("the body {kind} is required")
	}
	dr, err := diagnoseOf(req.Body, false, hostDiagnoseKinds(rs))
	if err != nil {
		return nil, err
	}
	if dr.Node != 0 {
		if _, ok := s.src.Node(dr.Node); !ok {
			return nil, &apiProblem{http.StatusNotFound, codeNotFound, "No such node", "the controller has not commissioned node " + hex64(dr.Node)}
		}
	}
	doc, err := rs.Diagnose(ctx, dr)
	if err != nil {
		return nil, reportProblem(err)
	}
	return diagnosedReport(doc)
}

// reportIDOf is the id of the diagnostic report err carries: go-fabric's
// *diagreport.Error, which a source passes through its own wrapping.
func reportIDOf(err error) (string, bool) { return diagreport.ReportID(err) }

// reportEndpointOf is a report's endpoint: 0 to 65534, the contract's
// EndpointNumber (65535 is no endpoint).
func reportEndpointOf(v int) (datatype.EndpointNumber, error) {
	if v < 0 || v >= endpointWildcard {
		return 0, badRequest("endpoint: %d is not an endpoint number", v)
	}
	return datatype.EndpointNumber(v), nil
}

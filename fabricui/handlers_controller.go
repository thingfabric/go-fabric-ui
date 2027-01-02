// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matter.js, Copyright 2022-2026 Matter.js Authors, Apache-2.0. Portions derived from matterjs-server, Copyright 2025-2026 Open Home Foundation, Apache-2.0.

package fabricui

import (
	"bytes"
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"math"
	"net/http"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"thingfabric.dev/go-fabric/contract"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/eligibility"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// The cluster, attribute and command ids the typed controller routes
// address: AccessControl ACL (0x001F/0x0000), Binding (0x001E/0x0000),
// OperationalCredentials Fabrics (0x003E/0x0001), CurrentFabricIndex
// (0x003E/0x0005) and RemoveFabric (0x003E/0x0A) — the Matter 1.6.1 ids
// of go-fabric's generated cluster/spec packages, which this package does
// not import (internal/arch); the end-to-end test reads and writes them on
// a go-fabric device.
const (
	clusterAccessControl          datatype.ClusterID   = 0x001F
	attributeACL                  datatype.AttributeID = 0x0000
	clusterBinding                datatype.ClusterID   = 0x001E
	attributeBinding              datatype.AttributeID = 0x0000
	clusterOperationalCredentials datatype.ClusterID   = 0x003E
	attributeFabrics              datatype.AttributeID = 0x0001
	attributeCurrentFabricIndex   datatype.AttributeID = 0x0005
	commandRemoveFabric           datatype.CommandID   = 0x000A
)

// maxLongDiscriminator is the largest 12-bit long discriminator.
const maxLongDiscriminator = 0x0FFF

// maxReadPaths bounds a targeted read.
const maxReadPaths = 32

// controllerAdmin holds the controller routes the contract marks
// x-admin, by method and path relative to the prefix
// (TestControllerAdminMatchesTheContract holds it against
// contract/openapi.yaml).
var controllerAdmin = map[string]bool{
	"GET /controller/diagnostic-reports":                               true,
	"POST /controller/diagnostic-reports":                              true,
	"GET /controller/diagnostic-reports/{report}":                      true,
	"DELETE /controller/nodes/{id}":                                    true,
	"POST /controller/nodes/{id}/interview":                            true,
	"POST /controller/nodes/{id}/forget":                               true,
	"POST /controller/nodes/{id}/keep":                                 true,
	"POST /controller/nodes/{id}/enable":                               true,
	"POST /controller/nodes/{id}/disable":                              true,
	"POST /controller/nodes/{id}/auto-subscribe":                       true,
	"POST /controller/nodes/{id}/window":                               true,
	"POST /controller/nodes/{id}/window/close":                         true,
	"PUT /controller/nodes/{id}/attributes":                            true,
	"POST /controller/nodes/{id}/commands":                             true,
	"PUT /controller/nodes/{id}/acl":                                   true,
	"PUT /controller/nodes/{id}/bindings":                              true,
	"POST /controller/nodes/{id}/icd/register":                         true,
	"POST /controller/nodes/{id}/icd/unregister":                       true,
	"DELETE /controller/nodes/{id}/fabrics/{index}":                    true,
	"POST /controller/commission":                                      true,
	"GET /controller/commission/operations":                            true,
	"GET /controller/commission/operations/{operation}":                true,
	"DELETE /controller/commission/operations/{operation}":             true,
	"GET /controller/wake/operations":                                  true,
	"GET /controller/wake/operations/{operation}":                      true,
	"DELETE /controller/wake/operations/{operation}":                   true,
	"GET /controller/links/operations":                                 true,
	"POST /controller/updates/consent/withdraw":                        true,
	"GET /controller/discovery":                                        true,
	"PUT /controller/credentials":                                      true,
	"DELETE /controller/credentials":                                   true,
	"PUT /controller/fabric/label":                                     true,
	"POST /controller/nodes/{id}/ping":                                 true,
	"POST /controller/updates/consent":                                 true,
	"POST /controller/updates/check":                                   true,
	"GET /controller/updates/images":                                   true,
	"GET /controller/nodes":                                            true,
	"GET /controller/nodes/{id}":                                       true,
	"GET /controller/nodes/{id}/endpoints/{ep}":                        true,
	"GET /controller/nodes/{id}/endpoints/{ep}/clusters/{cluster_hex}": true,
	"GET /controller/nodes/{id}/events":                                true,
	"POST /controller/nodes/{id}/attributes":                           true,
	"GET /controller/nodes/{id}/acl":                                   true,
	"GET /controller/nodes/{id}/bindings":                              true,
	"GET /controller/nodes/{id}/icd":                                   true,
	"GET /controller/nodes/{id}/fabrics":                               true,
	"GET /controller/credentials":                                      true,
	"GET /controller/updates":                                          true,
	"GET /controller/topology":                                         true,
	"GET /controller/diagnostics":                                      true,
	"GET /controller/mdns":                                             true,
	"GET /controller/events":                                           true,
	"GET /controller/stream":                                           true,
	"GET /controller/inventory":                                        true,
	"PUT /controller/nodes/{id}/onboarding-code":                       true,
	"DELETE /controller/nodes/{id}/onboarding-code":                    true,
	"GET /controller/links":                                            true,
	"POST /controller/links":                                           true,
	"GET /controller/links/endpoints":                                  true,
	"POST /controller/links/plan":                                      true,
	"POST /controller/links/remove":                                    true,
	"DELETE /controller/links/operations/{operation}":                  true,
	"GET /controller/links/operations/{operation}":                     true,
	"POST /controller/links/check":                                     true,
	"GET /controller/model/clusters/{cluster_hex}":                     true,
}

// controllerBodies are the request bodies of the controller routes by
// method and path, as the generated decoder reads them
// (TestControllerBodiesMatchTheContract).
var controllerBodies = map[string]any{
	"POST /controller/commission":                api.CommissionNodeJSONRequestBody{},
	"PUT /controller/credentials":                api.SetCredentialJSONRequestBody{},
	"PUT /controller/fabric/label":               api.SetFabricLabelJSONRequestBody{},
	"PUT /controller/nodes/{id}/acl":             api.SetNodeACLJSONRequestBody{},
	"POST /controller/nodes/{id}/attributes":     api.ReadNodeAttributesJSONRequestBody{},
	"PUT /controller/nodes/{id}/attributes":      api.WriteNodeAttributeJSONRequestBody{},
	"POST /controller/nodes/{id}/auto-subscribe": api.SetNodeAutoSubscribeJSONRequestBody{},
	"PUT /controller/nodes/{id}/bindings":        api.SetNodeBindingsJSONRequestBody{},
	"POST /controller/nodes/{id}/commands":       api.InvokeNodeCommandJSONRequestBody{},
	"POST /controller/nodes/{id}/icd/register":   api.RegisterNodeIcdJSONRequestBody{},
	"POST /controller/nodes/{id}/icd/unregister": api.UnregisterNodeIcdJSONRequestBody{},
	"POST /controller/nodes/{id}/window":         api.OpenNodeWindowJSONRequestBody{},
	"POST /controller/updates/consent":           api.ConsentUpdateJSONRequestBody{},
	"POST /controller/updates/consent/withdraw":  api.WithdrawUpdateConsentJSONRequestBody{},
	"POST /controller/nodes/{id}/forget":         api.ForgetNodeJSONRequestBody{},
	"PUT /controller/nodes/{id}/onboarding-code": api.SetNodeOnboardingCodeJSONRequestBody{},
	"POST /controller/diagnostic-reports":        api.DiagnoseControllerJSONRequestBody{},
	"POST /controller/links":                     api.CreateLinksJSONRequestBody{},
	"POST /controller/links/plan":                api.PlanLinksJSONRequestBody{},
	"POST /controller/links/remove":              api.RemoveLinksJSONRequestBody{},
	"POST /controller/links/check":               api.CheckLinksJSONRequestBody{},
}

// controllerServer implements the generated strict server interface: the
// handler bodies of the controller family, each a call of the port and a
// mapping of its answer. Router, path and query binding, body decoding
// and the response types are generated from the contract
// (internal/api, make generate).
type controllerServer struct {
	h   *handler
	src ControllerSource
}

var _ api.StrictServerInterface = (*controllerServer)(nil)

// controllerRoutes is the controller family under the prefix: the
// generated routes on a mux of their own behind the admin gate, and a 404
// problem for any other /controller path.
func (h *handler) controllerRoutes() http.Handler {
	srv := &controllerServer{h: h, src: h.ctrl}
	strict := api.NewStrictHandlerWithOptions(srv, []api.StrictMiddlewareFunc{streamHeadOnly}, api.StrictHTTPServerOptions{
		RequestErrorHandlerFunc:  func(w http.ResponseWriter, r *http.Request, err error) { badBody(w, r, err) },
		ResponseErrorHandlerFunc: h.controllerError,
	})
	sub := http.NewServeMux()
	api.HandlerWithOptions(strict, api.StdHTTPServerOptions{
		BaseURL:    h.prefix,
		BaseRouter: sub,
		ErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
			writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request parameter", err.Error())
		},
	})
	catchAll := h.prefix + "/controller/"
	sub.HandleFunc(catchAll, func(w http.ResponseWriter, r *http.Request) {
		noRoute(w, r, sub, catchAll)
	})
	return h.controllerGate(sub)
}

// controllerGate refuses an admin route the request may not use before
// anything is bound or decoded, and bounds the body.
func (h *handler) controllerGate(sub *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, pattern := sub.Handler(r)
		method, path, _ := strings.Cut(pattern, " ")
		route := method + " " + strings.TrimPrefix(path, h.prefix)
		if controllerAdmin[route] && !h.admitAdmin(w, r, "this route needs admin rights") {
			return
		}
		if !jsonBody(w, r) {
			return
		}
		if body, ok := controllerBodies[route]; ok {
			// The generated decoder admits unknown and differently cased
			// members; the body is checked strictly first and handed on.
			data, err := readBody(w, r)
			if err == nil && len(bytes.TrimSpace(data)) > 0 {
				// An empty body is the generated decoder's to judge: an
				// optional body may be absent.
				err = decodeStrict(data, reflect.New(reflect.TypeOf(body)).Interface())
			}
			if err != nil {
				badBody(w, r, err)
				return
			}
			r.Body = io.NopCloser(bytes.NewReader(data))
		} else if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
		}
		ctx := context.WithValue(r.Context(), requestAdminKey{}, h.requestAdmin(r))
		r = r.WithContext(context.WithValue(ctx, requestLineKey{}, requestLine{r.Method, r.URL.Path}))
		sub.ServeHTTP(w, r)
	})
}

// apiProblem is a problem a handler body returns as its error.
type apiProblem struct {
	status      int
	code, title string
	detail      string
}

func (p *apiProblem) Error() string { return p.title + ": " + p.detail }

func badRequest(format string, args ...any) error {
	return &apiProblem{http.StatusBadRequest, codeBadRequest, "Invalid request", fmt.Sprintf(format, args...)}
}

func serviceUnready(title, detail string) error {
	return &apiProblem{http.StatusServiceUnavailable, codeServiceUnready, title, detail}
}

// controllerError writes the problem of a handler body's error: its own
// problem, a port error by its kind, 500 for anything else (logged, no
// detail). ErrNotImplemented and ErrNotRead are among the rest: the operations
// that declare 501 or 503 for them turn them into their problem themselves
// (notImplemented, notRead), so another route answers no status its operation
// does not declare.
func (h *handler) controllerError(w http.ResponseWriter, r *http.Request, err error) {
	if _, ok := errors.AsType[*loggedError](err); ok {
		h = &handler{log: slog.New(slog.DiscardHandler)}
	}
	if id, ok := reportIDOf(err); ok {
		// A failed operation that left a diagnostic report names it in
		// its problem, whichever the problem is (contract 0.24.0).
		r = r.WithContext(context.WithValue(r.Context(), reportIDKey{}, id))
	}
	if p, ok := errors.AsType[*apiProblem](err); ok {
		writeProblem(w, r, p.status, p.code, p.title, p.detail)
		return
	}
	if p, ok := errors.AsType[*mismatchProblem](err); ok {
		writeOnboardingMismatch(w, r, p.m)
		return
	}
	if p, ok := errors.AsType[*linkProblem](err); ok {
		h.writeLinkProblem(w, r, p)
		return
	}
	var (
		terms *ErrTermsRequired
		busy  *wakeNodeBusy
	)
	switch {
	case errors.As(err, &terms):
		writeTermsRequired(w, r, terms)
	case errors.Is(err, ErrNodeNotFound):
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such node", err.Error())
	case errors.Is(err, ErrEndpointNotFound):
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such endpoint", err.Error())
	case errors.Is(err, ErrClusterNotFound):
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such cluster", err.Error())
	case errors.Is(err, ErrNoDevice):
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No device answered", err.Error())
	case errors.Is(err, ErrUnknownCredential):
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such credential", err.Error())
	case errors.Is(err, ErrInvalidArgument), errors.Is(err, ErrInvalidCredential):
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request", err.Error())
	case errors.Is(err, ErrICDMultiAdmin):
		// Before ErrConflict, which it wraps.
		writeProblem(w, r, http.StatusConflict, codeICDMultiAdmin, "Other administrators may not support LIT", err.Error())
	case errors.Is(err, ErrConflict):
		writeProblem(w, r, http.StatusConflict, codeConflict, "Refused by the node", err.Error())
	case errors.As(err, &busy):
		writeWakeNodeBusy(w, r, busy)
	case errors.Is(err, ErrNodeAsleep):
		// Before ErrNodeFailed, which it wraps.
		writeNodeAsleep(w, r, err)
	case errors.Is(err, ErrNodeFailed), errors.Is(err, context.DeadlineExceeded):
		h.log.WarnContext(r.Context(), "fabricui.controller.node_failed", slog.String("path", r.URL.Path), slog.String("error", err.Error()))
		writeProblem(w, r, http.StatusBadGateway, codeNodeError, "The node failed", err.Error())
	default:
		h.serverError(w, r, "Controller failed", err)
	}
}

// notImplemented is ErrNotImplemented as the 501 problem, for the
// operations that declare it (getControllerTopology and the three
// diagnostics reads); any other error is returned as it is.
func notImplemented(err error) error {
	if errors.Is(err, ErrNotImplemented) {
		return &apiProblem{http.StatusNotImplemented, codeNotImplemented, "Not implemented", "the host's controller does not serve this route yet"}
	}
	return err
}

// notRead is ErrNotRead as the 503 problem, for getNodeCluster, the one
// node operation that declares it; any other error is returned as it is.
func notRead(err error) error {
	if errors.Is(err, ErrNotRead) {
		return &apiProblem{http.StatusServiceUnavailable, codeServiceUnready, "Not read yet", err.Error()}
	}
	return err
}

// --- identifiers ---

// hexID is a cluster, attribute, command or device type id as the
// contract carries it.
func hexID[T ~uint32](v T) string { return fmt.Sprintf("0x%04X", v) }

func parseHex(s string, bits int) (uint64, error) {
	t := strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(s), "0x"), "0X")
	if t == "" || len(t) > bits/4 {
		return 0, fmt.Errorf("%q is not a %d-bit hex id", s, bits)
	}
	v, err := strconv.ParseUint(t, 16, bits)
	if err != nil {
		return 0, fmt.Errorf("%q is not a %d-bit hex id", s, bits)
	}
	return v, nil
}

// parseHex32 is a cluster, attribute, command or device type id in hex,
// as the type T the caller names.
func parseHex32[T ~uint32](field, s string) (T, error) {
	v, err := parseHex(s, 32)
	if err != nil {
		return 0, badRequest("%s: %v", field, err)
	}
	return T(v), nil //nolint:gosec // parsed with bitSize 32
}

// parseHex64 is a 64-bit id in hex: a node id, or an ACL subject, which is
// no Matter identifier type.
func parseHex64(field, s string) (uint64, error) {
	v, err := parseHex(s, 64)
	if err != nil {
		return 0, badRequest("%s: %v", field, err)
	}
	return v, nil
}

func parseNodeID(field, s string) (datatype.NodeID, error) {
	v, err := parseHex64(field, s)
	return datatype.NodeID(v), err
}

func endpointOf(field string, v int) (datatype.EndpointNumber, error) {
	if v < 0 || v > 0xFFFF || (field == "ep" && v == endpointWildcard) {
		return 0, badRequest("%s: %d is not an endpoint number", field, v)
	}
	return datatype.EndpointNumber(v), nil
}

// timedOf is a request's timed_ms.
func timedOf(ms *int) (time.Duration, error) {
	if ms == nil {
		return 0, nil
	}
	if *ms < 0 || *ms > 0xFFFF {
		return 0, badRequest("timed_ms: %d is not 0 to 65535", *ms)
	}
	return time.Duration(*ms) * time.Millisecond, nil
}

func (s *controllerServer) node(id string) (ControllerNode, error) {
	nid, err := parseNodeID("id", id)
	if err != nil {
		return nil, err
	}
	n, ok := s.src.Node(nid)
	if !ok {
		return nil, fmt.Errorf("%w: %s", ErrNodeNotFound, hex64(nid))
	}
	return n, nil
}

func ptr[T any](v T) *T { return &v }

// optString is s, nil when empty.
func optString(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func optTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	t = t.UTC()
	return &t
}

func optUint[T ~uint8 | ~uint16 | ~uint32](v *T) *int {
	if v == nil {
		return nil
	}
	return ptr(int(*v))
}

func nonZero[T ~uint8 | ~uint16 | ~uint32](v T) *int {
	if v == 0 {
		return nil
	}
	return ptr(int(v))
}

// optUint64 and nonZero64 are optUint and nonZero for a contract field
// of format int64 (0.11.0): a uint32 does not fit int on arm/386.
func optUint64[T ~uint32](v *T) *int64 {
	if v == nil {
		return nil
	}
	return ptr(int64(*v))
}

func nonZero64[T ~uint32](v T) *int64 {
	if v == 0 {
		return nil
	}
	return ptr(int64(v))
}

// --- status, nodes ---

func (s *controllerServer) GetControllerStatus(ctx context.Context, _ api.GetControllerStatusRequestObject) (api.GetControllerStatusResponseObject, error) {
	admin := requestAdminOf(ctx)
	caps := api.ControllerCapabilities{
		Ota:             s.src.SoftwareUpdates() != nil,
		Credentials:     s.src.Credentials() != nil,
		Ble:             s.src.Capabilities().BLE,
		Diagnostics:     s.diagnosticsServed(),
		OnboardingCodes: s.onboardingServed(),
		UpdateImages:    s.updateImages() != nil,
		// diagnostic_reports (0.24.0).
		DiagnosticReports: ptr(s.src.DiagnosticReports() != nil),
		Links:             ptr(s.src.Links() != nil),
		// A commissioning is an operation of its own (0.31.0).
		CommissionOperations: ptr(true),
		UpdateWithdrawal:     optTrue(s.src.SoftwareUpdates() != nil),
		// forgetNode takes confirm (0.31.0).
		LocalRemoval:   ptr(true),
		WakeOperations: ptr(true),
	}
	if !admin {
		// Without admin rights the identity members are empty or 0.
		st := api.GetControllerStatus200JSONResponse{Enabled: true, Capabilities: caps}
		st.IssueURL, st.UIVersion = optString(s.h.issueURL), optString(s.h.uiVersion)
		s.statusAuth(&st, admin)
		return st, nil
	}
	f := s.src.Fabric()
	st := api.GetControllerStatus200JSONResponse{
		Enabled:               true,
		FabricIDHex:           hex64(f.FabricID),
		CompressedFabricIDHex: hex64(f.CompressedFabricID),
		FabricIndex:           int(f.FabricIndex),
		NodeIDHex:             hex64(f.NodeID),
		VendorID:              int(f.VendorID),
		VendorName:            eligibility.VendorName(f.VendorID),
		Label:                 f.Label,
		NodeCount:             len(s.src.Nodes()),
		Capabilities:          caps,
	}
	st.IssueURL, st.UIVersion = optString(s.h.issueURL), optString(s.h.uiVersion)
	s.statusAuth(&st, admin)
	return st, nil
}

// statusAuth sets the status's csrf_token (token mode), or admin (host
// mode, and with Options.AdminSecret, which also sets admin_secret).
func (s *controllerServer) statusAuth(st *api.GetControllerStatus200JSONResponse, admin bool) {
	token, a, secret := s.h.statusAuth(admin)
	if token != "" {
		st.CsrfToken = ptr(token)
	}
	st.Admin = a
	if secret {
		st.AdminSecret = ptr(true)
	}
}

// requestAdminKey carries the request's admin test into a strict handler
// body (controllerGate).
type requestAdminKey struct{}

// requestAdminOf is the admin test controllerGate stored in ctx.
func requestAdminOf(ctx context.Context) bool {
	v, _ := ctx.Value(requestAdminKey{}).(bool)
	return v
}

// requestLineKey carries the request's method and path into a strict handler
// body, for the log line of what ends apart from it (controllerGate).
type requestLineKey struct{}

type requestLine struct{ method, path string }

// requestLineOf is the request line controllerGate stored in ctx.
func requestLineOf(ctx context.Context) requestLine {
	l, _ := ctx.Value(requestLineKey{}).(requestLine)
	return l
}

func (s *controllerServer) ListControllerNodes(context.Context, api.ListControllerNodesRequestObject) (api.ListControllerNodesResponseObject, error) {
	out := api.ListControllerNodes200JSONResponse{Nodes: []api.ControllerNodeSummary{}}
	// has_onboarding_code (0.13.0): existence only, from the inventory,
	// and only while it is served.
	var codes map[datatype.NodeID]bool
	if s.onboardingServed() {
		codes = map[datatype.NodeID]bool{}
		inv := s.src.OnboardingInventory()
		for i := range inv {
			codes[inv[i].NodeID] = inv[i].HasCode
		}
	}
	for _, n := range s.src.Nodes() {
		eps := n.Endpoints()
		sum := nodeSummary(n, eps)
		sum.BridgedDevices = bridgedDevices(eps)
		if codes != nil {
			sum.HasOnboardingCode = ptr(codes[n.ID()])
		}
		out.Nodes = append(out.Nodes, sum)
	}
	return out, nil
}

func nodeSummary(n ControllerNode, eps []NodeEndpoint) api.ControllerNodeSummary {
	b, rec := n.Basic(), n.Record()
	_, icd := n.ICD()
	var auto *bool
	if a, ok := n.(autoSubscriber); ok {
		auto = ptr(a.AutoSubscribe())
	}
	next, asleep := n.Asleep()
	return api.ControllerNodeSummary{
		AutoSubscribe:      auto,
		Asleep:             optTrue(asleep),
		NextCheckIn:        optTime(next),
		NodeIDHex:          hex64(n.ID()),
		VendorID:           nonZero(b.VendorID),
		VendorName:         optString(b.VendorName),
		ProductID:          nonZero(b.ProductID),
		ProductName:        optString(b.ProductName),
		NodeLabel:          optString(b.NodeLabel),
		Connection:         api.ConnectionState(n.ConnectionState()),
		SubscriptionActive: n.SubscriptionActive(),
		Disabled:           n.Disabled(),
		Icd:                icd,
		Addresses:          nonNil(rec.Addresses),
		CommissionedAt:     optTime(rec.CommissionedAt),
		SoftwareVersion:    optString(b.SoftwareVersion),
		SerialNumber:       optString(b.SerialNumber),

		DecommissionUnfinished: optTrue(n.DecommissionUnfinished()),
		LinkSource:             linkSourceOf(eps),
	}
}

// optTrue is a flag the contract leaves out when it is false.
func optTrue(b bool) *bool {
	if !b {
		return nil
	}
	return &b
}

// bridgedDevices is the node list's bridged_devices (0.22.0): the
// endpoints that serve BridgedDeviceBasicInformation — Reachable is
// mandatory there — in endpoint order; nil when none does.
func bridgedDevices(eps []NodeEndpoint) *[]api.BridgedDeviceSummary {
	var out []api.BridgedDeviceSummary
	for i := range eps {
		b := eps[i].Bridged
		if eps[i].Reachable == nil && b == (BridgedIdentity{}) {
			continue
		}
		out = append(out, api.BridgedDeviceSummary{Endpoint: int(eps[i].Number), SerialNumber: optString(b.SerialNumber), NodeLabel: optString(b.NodeLabel)})
	}
	if out == nil {
		return nil
	}
	slices.SortFunc(out, func(a, b api.BridgedDeviceSummary) int { return a.Endpoint - b.Endpoint })
	return &out
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

func nodeDetail(n ControllerNode) api.ControllerNodeDetail {
	rec, p, b, eps := n.Record(), n.Properties(), n.Basic(), n.Endpoints()
	d := api.ControllerNodeDetail{
		Node: nodeSummary(n, eps),
		Record: api.NodeRecord{
			FabricIndex:         int(rec.FabricIndex),
			FabricIndexOnPeer:   nonZero(rec.FabricIndexOnPeer),
			Addresses:           nonNil(rec.Addresses),
			Hostname:            optString(rec.Hostname),
			OperationalHost:     optString(rec.OperationalHost),
			DiscoveredAt:        optTime(rec.DiscoveredAt),
			CommissionedAt:      optTime(rec.CommissionedAt),
			Discriminator:       optUint(rec.Discriminator),
			AnnouncedVendorID:   optUint(rec.VendorID),
			AnnouncedProductID:  optUint(rec.ProductID),
			AnnouncedDeviceType: optUint64(rec.DeviceType),
			DeviceName:          optString(rec.DeviceName),
		},
		Properties: api.NodeProperties{
			SupportsThread:          p.SupportsThread,
			SupportsWifi:            p.SupportsWiFi,
			SupportsEthernet:        p.SupportsEthernet,
			MainsPowered:            p.MainsPowered,
			BatteryPowered:          p.BatteryPowered,
			IntermittentlyConnected: p.IntermittentlyConnected,
			SpecificationVersion:    nonZero64(p.SpecificationVersion),
			SerialNumber:            optString(b.SerialNumber),
			SoftwareVersion:         optString(b.SoftwareVersion),
			DeviceTypes:             []int64{},
		},
		Endpoints: []api.NodeEndpoint{},
	}
	if p.LongIdleTimeOperating {
		d.Properties.LongIdleTimeOperating = ptr(true)
	}
	if p.ThreadSleepyEndDevice {
		d.Properties.ThreadSleepyEndDevice = ptr(true)
	}
	if p.IdleModeDuration > 0 {
		d.Properties.IdleModeDurationSeconds = ptr(int(p.IdleModeDuration / time.Second))
	}
	for _, t := range p.DeviceTypes {
		d.Properties.DeviceTypes = append(d.Properties.DeviceTypes, int64(t))
	}
	for i := range eps {
		ep := &eps[i]
		e := api.NodeEndpoint{
			Endpoint: int(ep.Number), Name: optString(ep.Name), Reachable: ep.Reachable, DeviceTypes: nodeDeviceTypes(ep), Clusters: nodeClusters(ep),
			SerialNumber: optString(ep.Bridged.SerialNumber), NodeLabel: optString(ep.Bridged.NodeLabel),
			ProductName: optString(ep.Bridged.ProductName), UniqueID: optString(ep.Bridged.UniqueID),
		}
		if ep.Parent != nil {
			e.Parent = ptr(int(*ep.Parent))
		}
		if ep.ClientClusters != nil {
			e.ClientClusters = ptr(clientClusters(ep))
		}
		d.Endpoints = append(d.Endpoints, e)
	}
	return d
}

func nodeDeviceTypes(ep *NodeEndpoint) []api.NodeDeviceType {
	out := make([]api.NodeDeviceType, 0, len(ep.DeviceTypes))
	for _, dt := range ep.DeviceTypes {
		out = append(out, api.NodeDeviceType{ID: int64(dt.ID), IDHex: hexID(dt.ID), Name: dt.Name, Revision: nonZero(dt.Revision)})
	}
	return out
}

func nodeClusters(ep *NodeEndpoint) []api.NodeCluster {
	out := make([]api.NodeCluster, 0, len(ep.Clusters))
	for _, c := range ep.Clusters {
		out = append(out, api.NodeCluster{ID: int64(c.ID), IDHex: hexID(c.ID), Name: c.Name, Revision: int(c.Revision), Features: nonNil(c.Features)})
	}
	return out
}

func clientClusters(ep *NodeEndpoint) []api.ClientCluster {
	out := make([]api.ClientCluster, 0, len(ep.ClientClusters))
	for _, c := range ep.ClientClusters {
		out = append(out, api.ClientCluster{ID: int64(c.ID), IDHex: hexID(c.ID), Name: c.Name, Propose: c.Propose})
	}
	return out
}

func (s *controllerServer) GetControllerNode(_ context.Context, req api.GetControllerNodeRequestObject) (api.GetControllerNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	return api.GetControllerNode200JSONResponse(nodeDetail(n)), nil
}

// endpointDetail is the contract's EndpointDetail of the port's.
func endpointDetail(d EndpointDetail) api.EndpointDetail {
	out := api.EndpointDetail{
		EndpointID: int(d.Number), Name: d.Name, Reachable: d.Reachable,
		SerialNumber: optString(d.Bridged.SerialNumber), NodeLabel: optString(d.Bridged.NodeLabel),
		ProductName: optString(d.Bridged.ProductName), UniqueID: optString(d.Bridged.UniqueID),
		DeviceTypes: []api.EndpointDeviceType{}, Tags: []api.SemanticTag{}, Labels: []api.EndpointLabel{},
		Parts: []int{}, Clusters: []api.ClusterDetail{},
	}
	if d.Parent != nil {
		out.ParentEndpointID = ptr(int(*d.Parent))
	}
	for _, dt := range d.DeviceTypes {
		out.DeviceTypes = append(out.DeviceTypes, api.EndpointDeviceType{ID: int64(dt.ID), IDHex: hexID(dt.ID), Name: optString(dt.Name), Revision: int(dt.Revision)})
	}
	for _, t := range d.Tags {
		out.Tags = append(out.Tags, api.SemanticTag{Namespace: int(t.Namespace), Tag: int(t.Tag), MfgCode: optUint(t.MfgCode), Label: optString(t.Label)})
	}
	for _, l := range d.Labels {
		out.Labels = append(out.Labels, api.EndpointLabel{Label: l.Label, Value: l.Value, User: l.User})
	}
	for _, p := range d.Parts {
		out.Parts = append(out.Parts, int(p))
	}
	for i := range d.Clusters {
		out.Clusters = append(out.Clusters, clusterDetail(d.Clusters[i]))
	}
	if c := d.Conformance; c != nil {
		v := api.ConformanceVerdict{Status: api.ConformanceVerdictStatus(c.Status), Violations: []api.ConformanceViolation{}, Unjudged: elements(c.Unjudged)}
		for _, x := range c.Violations {
			v.Violations = append(v.Violations, api.ConformanceViolation{
				DeviceType: x.DeviceType, DeviceTypeID: nonZero64(x.DeviceTypeID), Requirement: x.Requirement, Kind: x.Kind, Detail: x.Detail,
			})
		}
		out.Conformance = &v
	}
	return out
}

// clusterDetail is the contract's ClusterDetail of the port's.
func clusterDetail(c ClusterDetail) api.ClusterDetail {
	out := api.ClusterDetail{
		ID: int64(c.ID), IDHex: hexID(c.ID), Name: optString(c.Name), Revision: int(c.Revision),
		FeatureMapHex: fmt.Sprintf("0x%08X", c.FeatureMap), Features: []api.ClusterFeature{},
		Attributes: []api.ClusterAttribute{}, Accepted: elements(c.Accepted), Generated: elements(c.Generated), Events: elements(c.Events),
	}
	if c.DataVersion != nil {
		out.DataVersion = ptr(int64(*c.DataVersion))
	}
	for _, f := range c.Features {
		out.Features = append(out.Features, api.ClusterFeature{Code: f.Code, Title: optString(f.Title), Bit: int(f.Bit)})
	}
	for _, a := range c.Attributes {
		e := api.ClusterAttribute{ID: int64(a.ID), IDHex: hexID(a.ID), Name: optString(a.Name), Status: nonZero(a.Status)}
		if a.Value != nil {
			e.Value = ptr(a.Value)
		}
		if a.Secret {
			e.Secret = ptr(true)
		}
		out.Attributes = append(out.Attributes, e)
	}
	return out
}

func elements(in []ClusterElement) []api.ClusterElement {
	out := make([]api.ClusterElement, 0, len(in))
	for _, e := range in {
		out = append(out, api.ClusterElement{ID: int64(e.ID), IDHex: hexID(e.ID), Name: optString(e.Name)})
	}
	return out
}

// GetNodeEndpoint serves one endpoint of the controller's image: a read-only
// inventory, no interaction.
func (s *controllerServer) GetNodeEndpoint(_ context.Context, req api.GetNodeEndpointRequestObject) (api.GetNodeEndpointResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	ep, err := endpointOf("ep", req.Ep)
	if err != nil {
		return nil, err
	}
	d, err := n.EndpointDetail(ep)
	if err != nil {
		return nil, declared(err, kinds400, kinds404)
	}
	return api.GetNodeEndpoint200JSONResponse(endpointDetail(d)), nil
}

// GetNodeCluster serves one cluster of the controller's image with the
// values it holds, no interaction.
func (s *controllerServer) GetNodeCluster(_ context.Context, req api.GetNodeClusterRequestObject) (api.GetNodeClusterResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	ep, err := endpointOf("ep", req.Ep)
	if err != nil {
		return nil, err
	}
	cluster, err := parseHex32[datatype.ClusterID]("cluster_hex", req.ClusterHex)
	if err != nil {
		return nil, err
	}
	d, err := n.ClusterDetail(ep, cluster)
	if err != nil {
		return nil, declared(notRead(err), kinds400, kinds404)
	}
	return api.GetNodeCluster200JSONResponse(clusterDetail(d)), nil
}

// ListNodeEvents serves the node's event history in the controller
// (client.Node.EventHistory, go-fabric controller/client/event_history.go:100-115
// at 894adbcd): no interaction with the node.
func (s *controllerServer) ListNodeEvents(_ context.Context, req api.ListNodeEventsRequestObject) (api.ListNodeEventsResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	since, limit, err := eventWindow(req.Params.Since, req.Params.Limit)
	if err == nil {
		since, err = eventSince(since, req.Params.SinceStr)
	}
	if err != nil {
		return nil, err
	}
	return api.ListNodeEvents200JSONResponse(eventRecords(n.Events(since, limit))), nil
}

func (s *controllerServer) DecommissionNode(ctx context.Context, req api.DecommissionNodeRequestObject) (api.DecommissionNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	// A client that leaves between the node's RemoveFabric and its deletion
	// would leave a record of a node that is no longer on the fabric.
	if err := whenAwakeErr(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeDecommission}, func(ctx context.Context) error {
		return finishErr(ctx, s.h, func(ctx context.Context) error {
			s.endWaits(n.ID()) // another request's; this one is held, if it waited
			return s.src.Decommission(ctx, n.ID())
		})
	}); err != nil {
		return nil, err
	}
	return api.DecommissionNode204Response{}, nil
}

// forgetConfirmation is the word that drops a node the device of which is not
// told: it names the action, as factoryResetConfirmation does.
const forgetConfirmation = "forget-without-device"

func (s *controllerServer) ForgetNode(ctx context.Context, req api.ForgetNodeRequestObject) (api.ForgetNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	var o ForgetOptions
	if req.Body != nil && req.Body.Confirm != nil {
		if *req.Body.Confirm != forgetConfirmation {
			return nil, badRequest("confirm: not %s", forgetConfirmation)
		}
		o.WithoutDevice = true
	}
	if err := finishErr(ctx, s.h, func(ctx context.Context) error {
		if o.WithoutDevice || n.DecommissionUnfinished() { // else the source refuses
			s.endWaits(n.ID())
		}
		return s.src.Forget(ctx, n.ID(), o)
	}); err != nil {
		return nil, declared(err, kinds400, kinds404, kinds409)
	}
	return api.ForgetNode204Response{}, nil
}

func (s *controllerServer) KeepNode(ctx context.Context, req api.KeepNodeRequestObject) (api.KeepNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := finishErr(ctx, s.h, n.KeepCommissioned); err != nil {
		return nil, declared(err, kinds400, kinds404, kinds409)
	}
	return api.KeepNode204Response{}, nil
}

// PingNode serves POST /controller/nodes/{id}/ping: the port's outcome,
// per address where the port measured each (go-fabric's
// client.Node.PingAddress), else one read as go-fabric-server's ping_node
// answers it (controllerapi/cmd_node.go:167-204 at v0.3.2).
func (s *controllerServer) PingNode(ctx context.Context, req api.PingNodeRequestObject) (api.PingNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	res, err := n.Ping(ctx)
	if err != nil {
		// 409 and 502 declared since contract 0.16.0.
		return nil, declared(err, kinds400, kinds404, kinds409, kinds502)
	}
	out := pingResult(&res)
	_, asleep := n.Asleep()
	out.Asleep = optTrue(asleep)
	return api.PingNode200JSONResponse(out), nil
}

// pingResult is the contract's PingResult of the port's.
func pingResult(r *PingResult) api.PingResult {
	out := api.PingResult{
		Method: api.PingResultMethodMatterRead, PerAddress: r.PerAddress, Reachable: r.Reachable,
		Error: optString(r.Error), Addresses: make([]api.PingAddress, 0, len(r.Addresses)),
	}
	if r.Reachable {
		out.RttMs = ptr(rttMS(r.RTT))
	}
	for _, a := range r.Addresses {
		pa := api.PingAddress{IP: a.Address, Reachable: a.Reachable, Error: optString(a.Error)}
		if a.Reachable {
			pa.RttMs = ptr(rttMS(a.RTT))
		}
		out.Addresses = append(out.Addresses, pa)
	}
	return out
}

// rttMS is d in milliseconds, to the microsecond.
func rttMS(d time.Duration) float32 { return float32(d.Microseconds()) / 1000 }

func (s *controllerServer) InterviewNode(ctx context.Context, req api.InterviewNodeRequestObject) (api.InterviewNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := whenAwakeErr(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeInterview}, n.Interview); err != nil {
		return nil, err
	}
	return api.InterviewNode204Response{}, nil
}

func (s *controllerServer) EnableNode(ctx context.Context, req api.EnableNodeRequestObject) (api.EnableNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := n.Enable(ctx); err != nil {
		return nil, err
	}
	return api.EnableNode204Response{}, nil
}

func (s *controllerServer) DisableNode(ctx context.Context, req api.DisableNodeRequestObject) (api.DisableNodeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := n.Disable(ctx); err != nil {
		return nil, err
	}
	return api.DisableNode204Response{}, nil
}

func (s *controllerServer) SetNodeAutoSubscribe(ctx context.Context, req api.SetNodeAutoSubscribeRequestObject) (api.SetNodeAutoSubscribeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, badRequest("the body {enabled} is required")
	}
	if err := n.SetAutoSubscribe(ctx, req.Body.Enabled); err != nil {
		return nil, err
	}
	return api.SetNodeAutoSubscribe204Response{}, nil
}

// --- window ---

func (s *controllerServer) OpenNodeWindow(ctx context.Context, req api.OpenNodeWindowRequestObject) (api.OpenNodeWindowResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	var timeout time.Duration
	if req.Body != nil && req.Body.TimeoutSeconds != nil {
		t := *req.Body.TimeoutSeconds
		if t < 0 || t > 0xFFFF {
			return nil, badRequest("timeout_seconds: %d is not 0 to 65535", t)
		}
		timeout = time.Duration(t) * time.Second
	}
	w, err := whenAwake(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeWindowOpen}, func(ctx context.Context) (WindowInfo, error) {
		return n.OpenCommissioningWindow(ctx, timeout)
	})
	if err != nil {
		return nil, err
	}
	// The answer carries the passcode; it is not logged.
	return api.OpenNodeWindow200JSONResponse{
		ManualCode: w.ManualCode, QrCode: w.QRCode, Passcode: int(w.Passcode),
		Discriminator: int(w.Discriminator), VendorID: int(w.VendorID), ProductID: int(w.ProductID),
		TimeoutSeconds: int(w.Timeout / time.Second),
	}, nil
}

func (s *controllerServer) CloseNodeWindow(ctx context.Context, req api.CloseNodeWindowRequestObject) (api.CloseNodeWindowResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := whenAwakeErr(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeWindowClose}, n.RevokeCommissioningWindow); err != nil {
		return nil, err
	}
	return api.CloseNodeWindow204Response{}, nil
}

// --- attributes, commands ---

func attributePathOf(field string, endpoint int, cluster, attribute string) (AttributePath, error) {
	ep, err := endpointOf(field+".endpoint", endpoint)
	if err != nil {
		return AttributePath{}, err
	}
	c, err := parseHex32[datatype.ClusterID](field+".cluster_hex", cluster)
	if err != nil {
		return AttributePath{}, err
	}
	a, err := parseHex32[datatype.AttributeID](field+".attribute_hex", attribute)
	if err != nil {
		return AttributePath{}, err
	}
	return AttributePath{Endpoint: ep, Cluster: c, Attribute: a}, nil
}

func (s *controllerServer) ReadNodeAttributes(ctx context.Context, req api.ReadNodeAttributesRequestObject) (api.ReadNodeAttributesResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if req.Body == nil || len(req.Body.Paths) == 0 {
		return nil, badRequest("paths: at least one path is required")
	}
	if len(req.Body.Paths) > maxReadPaths {
		return nil, badRequest("paths: %d paths, at most %d", len(req.Body.Paths), maxReadPaths)
	}
	paths := make([]AttributePath, 0, len(req.Body.Paths))
	for i, p := range req.Body.Paths {
		ap, err := attributePathOf(fmt.Sprintf("paths[%d]", i), p.Endpoint, p.ClusterHex, p.AttributeHex)
		if err != nil {
			return nil, err
		}
		paths = append(paths, ap)
	}
	if err := s.awake(ctx, n, readWake); err != nil {
		return nil, err
	}
	filtered := req.Body.FabricFiltered == nil || *req.Body.FabricFiltered
	values, err := n.Read(ctx, paths, filtered)
	if err != nil {
		return nil, err
	}
	out := api.ReadNodeAttributes200JSONResponse{Values: []api.AttributeValue{}}
	for _, v := range values {
		e := api.AttributeValue{Endpoint: int(v.Path.Endpoint), ClusterHex: hexID(v.Path.Cluster), AttributeHex: hexID(v.Path.Attribute)}
		if v.Status != 0 {
			e.Status = ptr(int(v.Status))
		} else {
			e.Value, e.DataVersion = ptr(v.Value), versionOut(v.DataVersion)
		}
		out.Values = append(out.Values, e)
	}
	return out, nil
}

func writeResult(st WriteStatus) api.WriteResult {
	r := api.WriteResult{Status: int(st.Status)}
	if st.ClusterStatus != nil {
		r.ClusterStatus = ptr(int(*st.ClusterStatus))
	}
	return r
}

func (s *controllerServer) WriteNodeAttribute(ctx context.Context, req api.WriteNodeAttributeRequestObject) (api.WriteNodeAttributeResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	b := req.Body
	if b == nil || len(b.Value) == 0 {
		return nil, badRequest("value is required")
	}
	path, err := attributePathOf("path", b.Endpoint, b.ClusterHex, b.AttributeHex)
	if err != nil {
		return nil, err
	}
	timed, err := timedOf(b.TimedMs)
	if err != nil {
		return nil, err
	}
	version, err := dataVersionOf(b.DataVersion)
	if err != nil {
		return nil, err
	}
	subj := wakeSubject{kind: wakeWrite, endpoint: &path.Endpoint, cluster: ptr(hexID(path.Cluster)), member: ptr(hexID(path.Attribute))}
	st, err := whenAwake(ctx, s, n, req.Params.WakeOperationParameter, subj, func(ctx context.Context) (WriteStatus, error) {
		return writeAt(ctx, n, path, b.Value, WriteOptions{Timed: timed, DataVersion: version})
	})
	if err != nil {
		return nil, err
	}
	return api.WriteNodeAttribute200JSONResponse(writeResult(st)), nil
}

func (s *controllerServer) InvokeNodeCommand(ctx context.Context, req api.InvokeNodeCommandRequestObject) (api.InvokeNodeCommandResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	b := req.Body
	if b == nil {
		return nil, badRequest("the body {endpoint, cluster_hex, command_hex} is required")
	}
	ep, err := endpointOf("endpoint", b.Endpoint)
	if err != nil {
		return nil, err
	}
	c, err := parseHex32[datatype.ClusterID]("cluster_hex", b.ClusterHex)
	if err != nil {
		return nil, err
	}
	cmd, err := parseHex32[datatype.CommandID]("command_hex", b.CommandHex)
	if err != nil {
		return nil, err
	}
	timed, err := timedOf(b.TimedMs)
	if err != nil {
		return nil, err
	}
	var payload json.RawMessage
	if b.Payload != nil {
		payload = *b.Payload
	}
	subj := wakeSubject{kind: wakeInvoke, endpoint: &ep, cluster: ptr(hexID(c)), member: ptr(hexID(cmd))}
	res, err := whenAwake(ctx, s, n, req.Params.WakeOperationParameter, subj, func(ctx context.Context) (InvokeResult, error) {
		return n.Invoke(ctx, CommandPath{Endpoint: ep, Cluster: c, Command: cmd}, payload, timed)
	})
	if err != nil {
		return nil, err
	}
	out := api.InvokeNodeCommand200JSONResponse{Status: int(res.Status)}
	if res.ClusterStatus != nil {
		out.ClusterStatus = ptr(int(*res.ClusterStatus))
	}
	if res.HasResponse {
		out.ResponseCommandHex = ptr(hexID(res.Command))
		if len(res.Response) > 0 {
			out.Response = ptr(res.Response)
		}
	}
	return out, nil
}

// readOne reads one attribute and answers its JSON; a status the node answers
// for it is a node error, and so is null: every attribute read through it
// (ACL, Fabrics, CurrentFabricIndex) is non-nullable, and json.Unmarshal of
// null leaves the zero value without an error — no ACL, no fabric, fabric
// index 0.
func readOne(ctx context.Context, n ControllerNode, path AttributePath, filtered bool) (AttributeValue, error) {
	values, err := n.Read(ctx, []AttributePath{path}, filtered)
	if err != nil {
		return AttributeValue{}, err
	}
	for _, v := range values {
		if v.Path != path {
			continue
		}
		if v.Status != 0 {
			return AttributeValue{}, fmt.Errorf("%w: status %#x for %s/%s/%s", ErrNodeFailed, v.Status, strconv.Itoa(int(path.Endpoint)), hexID(path.Cluster), hexID(path.Attribute))
		}
		if isNull(v.Value) {
			return AttributeValue{}, fmt.Errorf("%w: null for the non-nullable %s/%s/%s", ErrNodeFailed, strconv.Itoa(int(path.Endpoint)), hexID(path.Cluster), hexID(path.Attribute))
		}
		return v, nil
	}
	return AttributeValue{}, fmt.Errorf("%w: no value for %s/%s/%s", ErrNodeFailed, strconv.Itoa(int(path.Endpoint)), hexID(path.Cluster), hexID(path.Attribute))
}

// isNull reports whether raw is absent or JSON null.
func isNull(raw json.RawMessage) bool {
	t := bytes.TrimSpace(raw)
	return len(t) == 0 || bytes.Equal(t, []byte("null"))
}

// versionOut is a cluster's data version on the wire; nil stays absent.
func versionOut(v *datatype.DataVersion) *int64 {
	if v == nil {
		return nil
	}
	return ptr(int64(*v))
}

// dataVersionOf is a request's data_version.
func dataVersionOf(v *int64) (*datatype.DataVersion, error) {
	if v == nil {
		return nil, nil //nolint:nilnil // absent
	}
	if *v < 0 || *v > math.MaxUint32 {
		return nil, badRequest("data_version: %d is outside 0..%d", *v, uint32(math.MaxUint32))
	}
	return ptr(datatype.DataVersion(*v)), nil
}

// writeAt writes a value, with opts.DataVersion only while the cluster still
// has it. A version that moved on is ErrConflict rather than a status in the
// answer: the node did not judge the value, someone else changed the cluster
// since the caller read it.
func writeAt(ctx context.Context, n ControllerNode, path AttributePath, value any, opts WriteOptions) (WriteStatus, error) {
	st, err := n.Write(ctx, path, value, opts)
	if err == nil && opts.DataVersion != nil && st.Status == uint8(contract.StatusDataVersionMismatch) {
		return st, fmt.Errorf("%w: the cluster changed since data_version %d; read it again", ErrConflict, *opts.DataVersion)
	}
	return st, err
}

// --- ACL ---

var (
	privilegeNames = map[datatype.Privilege]api.ACLEntryPrivilege{
		datatype.PrivilegeView: api.ACLEntryPrivilegeView, datatype.PrivilegeProxyView: api.ACLEntryPrivilegeProxyView,
		datatype.PrivilegeOperate: api.ACLEntryPrivilegeOperate, datatype.PrivilegeManage: api.ACLEntryPrivilegeManage,
		datatype.PrivilegeAdminister: api.ACLEntryPrivilegeAdminister,
	}
	authModeNames = map[datatype.AuthMode]api.ACLEntryAuthMode{
		datatype.AuthModePASE: api.ACLEntryAuthModePase, datatype.AuthModeCASE: api.ACLEntryAuthModeCase,
		datatype.AuthModeGroup: api.ACLEntryAuthModeGroup,
	}
)

func keyOf[K, V comparable](m map[K]V, v V) (K, bool) {
	for k, x := range m {
		if x == v {
			return k, true
		}
	}
	var zero K
	return zero, false
}

// aclJSON is an AccessControlEntryStruct as the read renders it, by field
// name.
type aclJSON struct {
	Privilege datatype.Privilege `json:"privilege"`
	AuthMode  datatype.AuthMode  `json:"authMode"`
	Subjects  []uint64           `json:"subjects"`
	Targets   []struct {
		Cluster    *datatype.ClusterID      `json:"cluster"`
		Endpoint   *datatype.EndpointNumber `json:"endpoint"`
		DeviceType *datatype.DeviceTypeID   `json:"deviceType"`
	} `json:"targets"`
	FabricIndex datatype.FabricIndex `json:"fabricIndex"`
}

func (s *controllerServer) GetNodeACL(ctx context.Context, req api.GetNodeACLRequestObject) (api.GetNodeACLResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := s.awake(ctx, n, readWake); err != nil {
		return nil, err
	}
	acl, err := readOne(ctx, n, AttributePath{Endpoint: 0, Cluster: clusterAccessControl, Attribute: attributeACL}, true)
	if err != nil {
		return nil, err
	}
	var entries []aclJSON
	if err := json.Unmarshal(acl.Value, &entries); err != nil {
		return nil, fmt.Errorf("%w: the ACL does not read as a list of entries: %w", ErrNodeFailed, err)
	}
	out := api.GetNodeACL200JSONResponse{Entries: []api.ACLEntry{}, DataVersion: versionOut(acl.DataVersion)}
	for i, e := range entries {
		priv, ok := privilegeNames[e.Privilege]
		if !ok {
			return nil, fmt.Errorf("%w: ACL entry %d: privilege %d is outside the contract's enum", ErrNodeFailed, i, e.Privilege)
		}
		mode, ok := authModeNames[e.AuthMode]
		if !ok {
			return nil, fmt.Errorf("%w: ACL entry %d: auth mode %d is outside the contract's enum", ErrNodeFailed, i, e.AuthMode)
		}
		a := api.ACLEntry{
			Privilege: priv, AuthMode: mode,
			SubjectsHex: []string{}, Targets: []api.ACLTarget{}, FabricIndex: nonZero(e.FabricIndex),
		}
		for _, sub := range e.Subjects {
			a.SubjectsHex = append(a.SubjectsHex, hex64(sub))
		}
		for _, t := range e.Targets {
			var at api.ACLTarget
			if t.Cluster != nil {
				at.ClusterHex = ptr(hexID(*t.Cluster))
			}
			if t.Endpoint != nil {
				at.Endpoint = ptr(int(*t.Endpoint))
			}
			if t.DeviceType != nil {
				at.DeviceTypeHex = ptr(hexID(*t.DeviceType))
			}
			a.Targets = append(a.Targets, at)
		}
		out.Entries = append(out.Entries, a)
	}
	return out, nil
}

// SetNodeACL writes our fabric's entries in one write of the ACL. A CASE
// subject naming the node itself is left out, since a node needs no entry for
// its own access, and an entry left without subjects is dropped. A Group
// entry's subject is a group id and a PASE entry's a passcode id: neither
// names a node, so both are kept. matterjs-server
// (packages/ws-controller/src/controller/ControllerCommandHandler.ts:3109-3122
// at 8ceddf9a) and go-fabric-server's set_acl_entry leave the node's id out of
// the entries of every auth mode.
func (s *controllerServer) SetNodeACL(ctx context.Context, req api.SetNodeACLRequestObject) (api.SetNodeACLResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, badRequest("the body {entries} is required")
	}
	entries := make([]ACLEntry, 0, len(req.Body.Entries))
	for i, e := range req.Body.Entries {
		priv, ok := keyOf(privilegeNames, api.ACLEntryPrivilege(e.Privilege))
		if !ok {
			return nil, badRequest("entries[%d].privilege: %q is unknown", i, e.Privilege)
		}
		mode, ok := keyOf(authModeNames, api.ACLEntryAuthMode(e.AuthMode))
		if !ok {
			return nil, badRequest("entries[%d].auth_mode: %q is unknown", i, e.AuthMode)
		}
		entry := ACLEntry{Privilege: priv, AuthMode: mode}
		for j, sh := range e.SubjectsHex {
			sub, err := parseHex64(fmt.Sprintf("entries[%d].subjects_hex[%d]", i, j), sh)
			if err != nil {
				return nil, err
			}
			if mode != datatype.AuthModeCASE || sub != uint64(n.ID()) {
				entry.Subjects = append(entry.Subjects, sub)
			}
		}
		if len(e.SubjectsHex) > 0 && len(entry.Subjects) == 0 {
			continue
		}
		for j, t := range e.Targets {
			var at ACLTarget
			if t.ClusterHex != nil {
				c, err := parseHex32[datatype.ClusterID](fmt.Sprintf("entries[%d].targets[%d].cluster_hex", i, j), *t.ClusterHex)
				if err != nil {
					return nil, err
				}
				at.Cluster = &c
			}
			if t.Endpoint != nil {
				ep, err := endpointOf(fmt.Sprintf("entries[%d].targets[%d].endpoint", i, j), *t.Endpoint)
				if err != nil {
					return nil, err
				}
				at.Endpoint = &ep
			}
			if t.DeviceTypeHex != nil {
				d, err := parseHex32[datatype.DeviceTypeID](fmt.Sprintf("entries[%d].targets[%d].device_type_hex", i, j), *t.DeviceTypeHex)
				if err != nil {
					return nil, err
				}
				at.DeviceType = &d
			}
			entry.Targets = append(entry.Targets, at)
		}
		entries = append(entries, entry)
	}
	version, err := dataVersionOf(req.Body.DataVersion)
	if err != nil {
		return nil, err
	}
	st, err := whenAwake(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeACL}, func(ctx context.Context) (WriteStatus, error) {
		return writeAt(ctx, n, AttributePath{Endpoint: 0, Cluster: clusterAccessControl, Attribute: attributeACL}, entries, WriteOptions{DataVersion: version})
	})
	if err != nil {
		return nil, err
	}
	return api.SetNodeACL200JSONResponse(writeResult(st)), nil
}

// --- bindings ---

// bindingJSON is a Binding TargetStruct as the read renders it.
type bindingJSON struct {
	Node        *datatype.NodeID         `json:"node"`
	Group       *datatype.GroupID        `json:"group"`
	Endpoint    *datatype.EndpointNumber `json:"endpoint"`
	Cluster     *datatype.ClusterID      `json:"cluster"`
	FabricIndex datatype.FabricIndex     `json:"fabricIndex"`
}

func (s *controllerServer) GetNodeBindings(ctx context.Context, req api.GetNodeBindingsRequestObject) (api.GetNodeBindingsResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	var paths []AttributePath
	eps := n.Endpoints()
	for i := range eps {
		ep := &eps[i]
		for _, c := range ep.Clusters {
			if c.ID == clusterBinding {
				paths = append(paths, AttributePath{Endpoint: ep.Number, Cluster: clusterBinding, Attribute: attributeBinding})
			}
		}
	}
	out := api.GetNodeBindings200JSONResponse{Endpoints: []api.EndpointBindings{}}
	if len(paths) == 0 {
		return out, nil
	}
	if err := s.awake(ctx, n, readWake); err != nil {
		return nil, err
	}
	// The read is chunked at maxReadPaths, as a targeted read is bounded.
	var values []AttributeValue
	for chunk := range slices.Chunk(paths, maxReadPaths) {
		vs, err := n.Read(ctx, chunk, true)
		if err != nil {
			return nil, err
		}
		values = append(values, vs...)
	}
	for _, v := range values {
		if v.Status != 0 {
			// The answer holds every Binding endpoint: one the node refuses
			// carries its status and no bindings (0.10.0).
			out.Endpoints = append(out.Endpoints, api.EndpointBindings{Endpoint: int(v.Path.Endpoint), Bindings: []api.BindingTarget{}, Status: ptr(int(v.Status))})
			continue
		}
		if isNull(v.Value) {
			return nil, fmt.Errorf("%w: endpoint %d's bindings read as null", ErrNodeFailed, v.Path.Endpoint)
		}
		var targets []bindingJSON
		if err := json.Unmarshal(v.Value, &targets); err != nil {
			return nil, fmt.Errorf("%w: endpoint %d's bindings do not read as a list: %w", ErrNodeFailed, v.Path.Endpoint, err)
		}
		eb := api.EndpointBindings{Endpoint: int(v.Path.Endpoint), Bindings: []api.BindingTarget{}, DataVersion: versionOut(v.DataVersion)}
		for _, t := range targets {
			var b api.BindingTarget
			if t.Node != nil {
				b.NodeIDHex = ptr(hex64(*t.Node))
			}
			b.Group = optUint(t.Group)
			b.Endpoint = optUint(t.Endpoint)
			if t.Cluster != nil {
				b.ClusterHex = ptr(hexID(*t.Cluster))
			}
			b.FabricIndex = nonZero(t.FabricIndex)
			eb.Bindings = append(eb.Bindings, b)
		}
		out.Endpoints = append(out.Endpoints, eb)
	}
	return out, nil
}

func (s *controllerServer) SetNodeBindings(ctx context.Context, req api.SetNodeBindingsRequestObject) (api.SetNodeBindingsResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if req.Body == nil {
		return nil, badRequest("the body {endpoint, bindings} is required")
	}
	ep, err := endpointOf("endpoint", req.Body.Endpoint)
	if err != nil {
		return nil, err
	}
	targets := make([]BindingTarget, 0, len(req.Body.Bindings))
	for i, b := range req.Body.Bindings {
		var t BindingTarget
		if b.NodeIDHex != nil {
			id, err := parseNodeID(fmt.Sprintf("bindings[%d].node_id_hex", i), *b.NodeIDHex)
			if err != nil {
				return nil, err
			}
			t.Node = &id
		}
		if b.Group != nil {
			if *b.Group < 1 || *b.Group > 0xFFFF {
				return nil, badRequest("bindings[%d].group: %d is not a group id", i, *b.Group)
			}
			g := datatype.GroupID(*b.Group)
			t.Group = &g
		}
		if b.Endpoint != nil {
			e, err := endpointOf(fmt.Sprintf("bindings[%d].endpoint", i), *b.Endpoint)
			if err != nil {
				return nil, err
			}
			t.Endpoint = &e
		}
		if b.ClusterHex != nil {
			c, err := parseHex32[datatype.ClusterID](fmt.Sprintf("bindings[%d].cluster_hex", i), *b.ClusterHex)
			if err != nil {
				return nil, err
			}
			t.Cluster = &c
		}
		switch {
		case t.Group != nil && (t.Node != nil || t.Endpoint != nil):
			return nil, badRequest("bindings[%d]: a group target names no node and no endpoint", i)
		case t.Group == nil && (t.Node == nil || t.Endpoint == nil):
			return nil, badRequest("bindings[%d]: a unicast target names node_id_hex and endpoint", i)
		}
		targets = append(targets, t)
	}
	version, err := dataVersionOf(req.Body.DataVersion)
	if err != nil {
		return nil, err
	}
	st, err := whenAwake(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeBindings, endpoint: &ep}, func(ctx context.Context) (WriteStatus, error) {
		return writeAt(ctx, n, AttributePath{Endpoint: ep, Cluster: clusterBinding, Attribute: attributeBinding}, targets, WriteOptions{DataVersion: version})
	})
	if err != nil {
		return nil, err
	}
	return api.SetNodeBindings200JSONResponse(writeResult(st)), nil
}

// --- ICD ---

func icdState(n ControllerNode) api.IcdState {
	st, ok := n.ICD()
	if !ok {
		return api.IcdState{}
	}
	out := api.IcdState{
		Supported: true, LitSupported: st.LITSupported, Registered: st.Registered,
		Awake: ptr(st.Awake), Available: ptr(st.Available),
		NextCheckIn: optTime(st.NextCheckIn), LastCheckIn: optTime(st.LastCheckIn),
	}
	switch st.OperatingMode {
	case "sit":
		out.OperatingMode = ptr(api.IcdStateOperatingModeSit)
	case "lit":
		out.OperatingMode = ptr(api.IcdStateOperatingModeLit)
	}
	return out
}

func (s *controllerServer) GetNodeIcd(_ context.Context, req api.GetNodeIcdRequestObject) (api.GetNodeIcdResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	return api.GetNodeIcd200JSONResponse(icdState(n)), nil
}

func (s *controllerServer) RegisterNodeIcd(ctx context.Context, req api.RegisterNodeIcdRequestObject) (api.RegisterNodeIcdResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if _, ok := n.ICD(); !ok {
		return nil, badRequest("the node has no ICD Management")
	}
	multi := req.Body != nil && req.Body.AllowMultiAdmin != nil && *req.Body.AllowMultiAdmin
	if err := n.RegisterICD(ctx, multi); err != nil {
		return nil, err
	}
	return api.RegisterNodeIcd200JSONResponse(icdState(n)), nil
}

func (s *controllerServer) UnregisterNodeIcd(ctx context.Context, req api.UnregisterNodeIcdRequestObject) (api.UnregisterNodeIcdResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if _, ok := n.ICD(); !ok {
		return nil, badRequest("the node has no ICD Management")
	}
	force := req.Body != nil && req.Body.Force != nil && *req.Body.Force
	if force && req.Params.WakeOperationParameter != nil {
		return nil, badRequest("wake_operation: force does not reach the node, so there is nothing to wait for")
	}
	unregister := func(ctx context.Context) error { return n.UnregisterICD(ctx, force) }
	if force {
		// Forgetting the registration here does not reach the node, so there
		// is nothing to wait for, and nothing to wait with for another request.
		s.endWaits(n.ID())
		err = unregister(ctx)
	} else {
		err = whenAwakeErr(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeICDUnregister}, unregister)
	}
	if err != nil {
		return nil, err
	}
	return api.UnregisterNodeIcd200JSONResponse(icdState(n)), nil
}

// --- fabrics on the node ---

// fabricJSON is a FabricDescriptorStruct as the read renders it.
type fabricJSON struct {
	VendorID    datatype.VendorID    `json:"vendorId"`
	FabricID    datatype.FabricID    `json:"fabricId"`
	NodeID      datatype.NodeID      `json:"nodeId"`
	Label       string               `json:"label"`
	FabricIndex datatype.FabricIndex `json:"fabricIndex"`
}

func (s *controllerServer) ownIndex(ctx context.Context, n ControllerNode) (datatype.FabricIndex, error) {
	v, err := readOne(ctx, n, AttributePath{Endpoint: 0, Cluster: clusterOperationalCredentials, Attribute: attributeCurrentFabricIndex}, true)
	if err != nil {
		return 0, err
	}
	var idx datatype.FabricIndex
	if err := json.Unmarshal(v.Value, &idx); err != nil {
		return 0, fmt.Errorf("%w: CurrentFabricIndex: %w", ErrNodeFailed, err)
	}
	if idx == 0 {
		// 0 is no fabric index: the own-fabric guard would never match.
		return 0, fmt.Errorf("%w: CurrentFabricIndex is 0 on a commissioned node", ErrNodeFailed)
	}
	return idx, nil
}

func (s *controllerServer) ListNodeFabrics(ctx context.Context, req api.ListNodeFabricsRequestObject) (api.ListNodeFabricsResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if err := s.awake(ctx, n, readWake); err != nil {
		return nil, err
	}
	v, err := readOne(ctx, n, AttributePath{Endpoint: 0, Cluster: clusterOperationalCredentials, Attribute: attributeFabrics}, false)
	if err != nil {
		return nil, err
	}
	own, err := s.ownIndex(ctx, n)
	if err != nil {
		return nil, err
	}
	var fabrics []fabricJSON
	if err := json.Unmarshal(v.Value, &fabrics); err != nil {
		return nil, fmt.Errorf("%w: the fabrics do not read as a list: %w", ErrNodeFailed, err)
	}
	out := api.ListNodeFabrics200JSONResponse{Fabrics: []api.NodeFabric{}}
	for _, f := range fabrics {
		out.Fabrics = append(out.Fabrics, api.NodeFabric{
			FabricIndex: int(f.FabricIndex), FabricIDHex: hex64(f.FabricID), NodeIDHex: hex64(f.NodeID),
			VendorID: int(f.VendorID), VendorName: eligibility.VendorName(f.VendorID), Label: f.Label,
			Own: f.FabricIndex == own,
		})
	}
	return out, nil
}

func (s *controllerServer) RemoveNodeFabric(ctx context.Context, req api.RemoveNodeFabricRequestObject) (api.RemoveNodeFabricResponseObject, error) {
	n, err := s.node(req.ID)
	if err != nil {
		return nil, err
	}
	if req.Index < 1 || req.Index > 254 {
		return nil, badRequest("index: %d is not a fabric index (1 to 254)", req.Index)
	}
	if err := whenAwakeErr(ctx, s, n, req.Params.WakeOperationParameter, wakeSubject{kind: wakeFabricRemove}, func(ctx context.Context) error {
		return s.removeFabric(ctx, n, req.Index)
	}); err != nil {
		return nil, err
	}
	return api.RemoveNodeFabric204Response{}, nil
}

// removeFabric removes another controller's fabric from the node.
func (s *controllerServer) removeFabric(ctx context.Context, n ControllerNode, index int) error {
	own, err := s.ownIndex(ctx, n)
	if err != nil {
		return err
	}
	if index == int(own) {
		return badRequest("fabric %d is this controller's; decommission the node instead", index)
	}
	payload := json.RawMessage(`{"fabricIndex":` + strconv.Itoa(index) + `}`)
	res, err := n.Invoke(ctx, CommandPath{Endpoint: 0, Cluster: clusterOperationalCredentials, Command: commandRemoveFabric}, payload, 0)
	if err != nil {
		return err
	}
	var noc struct {
		StatusCode uint8 `json:"statusCode"`
	}
	if res.Status != 0 {
		return fmt.Errorf("%w: RemoveFabric answered status %#x", ErrNodeFailed, res.Status)
	}
	if res.HasResponse {
		// A NOCResponse the adapter could not decode (Response nil) has no
		// status to judge: no success.
		if err := json.Unmarshal(res.Response, &noc); err != nil {
			return fmt.Errorf("%w: RemoveFabric answered a NOCResponse that does not decode", ErrNodeFailed)
		}
		switch noc.StatusCode {
		case 0:
		case nocInvalidFabricIndex:
			// The node holds no such fabric: 404 (contract 0.11.0).
			return &apiProblem{http.StatusNotFound, codeNotFound, "No such fabric", fmt.Sprintf("the node has no fabric %d", index)}
		default:
			return fmt.Errorf("%w: RemoveFabric answered NOCResponse status %d", ErrNodeFailed, noc.StatusCode)
		}
	}
	return nil
}

// nocInvalidFabricIndex is the NOCResponse status InvalidFabricIndex
// (NodeOperationalCertStatusEnum, value 11).
const nocInvalidFabricIndex = 11

// --- commissioning, discovery ---

// defaultCommissionTimeout bounds a commissioning without timeout_seconds:
// a discovered device's whole commissioning (contract 0.11.0), a code's
// commissioning after the search for the device (0.12.0).
const defaultCommissionTimeout = 600 * time.Second

func pairOptionsOf(b *api.CommissionRequest) PairOptions {
	var o PairOptions
	if b.WifiID != nil {
		o.WiFiID = *b.WifiID
	}
	if b.ThreadID != nil {
		o.ThreadID = *b.ThreadID
	}
	o.NetworkOnly = b.NetworkOnly != nil && *b.NetworkOnly
	if tc := b.TermsAndConditions; tc != nil {
		o.TermsAndConditions = &TermsAcknowledgement{Version: uint16(tc.Version), Acknowledgements: uint16(tc.Acknowledgements)} //nolint:gosec // checked by CommissionNode
	}
	return o
}

// CommissionNode commissions from a code, or a discovered device and its
// passcode, and reports the commissioning on the stream. Neither the code
// nor the passcode reaches a log line or an event.
func (s *controllerServer) CommissionNode(ctx context.Context, req api.CommissionNodeRequestObject) (api.CommissionNodeResponseObject, error) {
	b := req.Body
	if b == nil {
		return nil, badRequest("the body {code} or {discovered, passcode} is required")
	}
	hasCode := b.Code != nil && strings.TrimSpace(*b.Code) != ""
	switch {
	case hasCode && b.Discovered != nil:
		return nil, badRequest("code and discovered name two devices; send one")
	case !hasCode && b.Discovered == nil:
		return nil, badRequest("code or discovered is required")
	case b.Discovered != nil && b.Passcode == nil:
		return nil, badRequest("discovered needs passcode")
	case b.Passcode != nil && (*b.Passcode < 1 || *b.Passcode > 99999998):
		return nil, badRequest("passcode: not 1 to 99999998")
	case b.Passcode != nil && slices.Contains(invalidPasscodes, *b.Passcode):
		return nil, badRequest("passcode: %d is not a valid setup passcode", *b.Passcode)
	case b.CommissioningID != nil && !commissioningIDPattern.MatchString(*b.CommissioningID):
		return nil, badRequest("commissioning_id: not 1 to 64 of A-Z, a-z, 0-9, _ and -")
	case b.TermsAndConditions != nil && (b.TermsAndConditions.Version < 0 || b.TermsAndConditions.Version > 0xFFFF ||
		b.TermsAndConditions.Acknowledgements < 0 || b.TermsAndConditions.Acknowledgements > 0xFFFF):
		return nil, badRequest("terms_and_conditions: version and acknowledgements are 0 to 65535")
	case b.Discovered != nil && b.Discovered.LongDiscriminator != nil &&
		(*b.Discovered.LongDiscriminator < 0 || *b.Discovered.LongDiscriminator > maxLongDiscriminator):
		return nil, badRequest("discovered.long_discriminator: %d is not 0 to %d", *b.Discovered.LongDiscriminator, maxLongDiscriminator)
	}
	if t := b.TimeoutSeconds; t != nil && (*t < 1 || *t > 600) {
		return nil, badRequest("timeout_seconds: %d is not 1 to 600", *t)
	}
	code := ""
	if hasCode {
		code = strings.TrimSpace(*b.Code)
	}
	n, err := s.commissionNode(ctx, b, code)
	if err != nil {
		return nil, err
	}
	return api.CommissionNode200JSONResponse(nodeDetail(n)), nil
}

// progressDetail is a failed commissioning's kind for the stream — the
// kind only, so no error text that might echo a code travels in an event.
func progressDetail(err error) string {
	if p, ok := errors.AsType[*commissioningProblem](err); ok {
		return p.word
	}
	var terms *ErrTermsRequired
	switch {
	case errors.As(err, &terms):
		return codeTermsRequired
	case errors.Is(err, ErrInvalidArgument):
		return "invalid_argument"
	case errors.Is(err, ErrNoDevice):
		return "no_device"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, ErrNodeFailed):
		return "node_failed"
	default:
		return "failed"
	}
}

func (s *controllerServer) DiscoverDevices(ctx context.Context, req api.DiscoverDevicesRequestObject) (api.DiscoverDevicesResponseObject, error) {
	f := DiscoverFilter{Kind: "any"}
	if req.Params.Filter != nil {
		f.Kind = string(*req.Params.Filter)
		if !req.Params.Filter.Valid() {
			return nil, badRequest("filter: %q is unknown", f.Kind)
		}
	}
	if f.Kind != "any" {
		if req.Params.Value == nil || *req.Params.Value < 0 || *req.Params.Value > 0xFFFFFFFF {
			return nil, badRequest("value: filter %s needs a value", f.Kind)
		}
		f.Value = uint32(*req.Params.Value)
	}
	timeout := 3 * time.Second
	if req.Params.Timeout != nil {
		if *req.Params.Timeout < 1 || *req.Params.Timeout > 60 {
			return nil, badRequest("timeout: %d is not 1 to 60", *req.Params.Timeout)
		}
		timeout = time.Duration(*req.Params.Timeout) * time.Second
	}
	found, err := s.src.Discover(ctx, f, timeout)
	if err != nil {
		return nil, declared(err, kinds400, kinds502)
	}
	out := api.DiscoverDevices200JSONResponse{Devices: []api.Discovered{}}
	for _, d := range found {
		e := api.Discovered{
			InstanceName: d.InstanceName, Hostname: optString(d.Hostname), Addresses: nonNil(d.Addresses),
			LongDiscriminator: int(d.LongDiscriminator), CommissioningMode: int(d.CommissioningMode),
			VendorID: nonZero(d.VendorID), ProductID: nonZero(d.ProductID), DeviceType: nonZero64(d.DeviceType),
			DeviceName: optString(d.DeviceName), PairingHint: nonZero64(d.PairingHint),
			PairingInstruction: optString(d.PairingInstruction), Port: nonZero(d.Port),
		}
		if d.VendorID != 0 {
			e.VendorName = optString(eligibility.VendorName(d.VendorID))
		}
		out.Devices = append(out.Devices, e)
	}
	return out, nil
}

// --- credentials ---

func (s *controllerServer) credentials() (CredentialStore, error) {
	c := s.src.Credentials()
	if c == nil {
		return nil, serviceUnready("No credential store", "the host stores no Wi-Fi or Thread credentials")
	}
	return c, nil
}

func (s *controllerServer) ListCredentials(ctx context.Context, _ api.ListCredentialsRequestObject) (api.ListCredentialsResponseObject, error) {
	c, err := s.credentials()
	if err != nil {
		return nil, err
	}
	list, err := c.List(ctx)
	if err != nil {
		return nil, declared(err)
	}
	out := api.ListCredentials200JSONResponse{Credentials: []api.Credential{}}
	for _, e := range list {
		c := api.Credential{Kind: api.CredentialKind(e.Kind), ID: e.ID, Name: e.Name}
		if e.Default {
			c.Default = ptr(true)
		}
		c.Dataset = datasetIdentity(e.Dataset)
		out.Credentials = append(out.Credentials, c)
	}
	return out, nil
}

// invalidTimestamp is the 64-bit value of an active timestamp that is none:
// every bit set.
const invalidTimestamp = math.MaxUint64

// datasetIdentity is the contract's identity of a Thread dataset; of a damaged
// one nothing but that it is damaged, whatever the store filled.
func datasetIdentity(d *ThreadDatasetIdentity) *api.ThreadDatasetIdentity {
	switch {
	case d == nil:
		return nil
	case d.Damaged:
		return &api.ThreadDatasetIdentity{Damaged: ptr(true)}
	}
	out := api.ThreadDatasetIdentity{Channel: optUint(d.Channel), ExtPanID: optString(strings.ToUpper(d.ExtPANID))}
	if d.PANID != nil {
		out.PanID = ptr(fmt.Sprintf("%04X", *d.PANID))
	}
	if ts := d.ActiveTimestamp; ts != nil && *ts != invalidTimestamp {
		out.ActiveTimestamp = ptr(strconv.FormatUint(*ts, 10))
		out.ActiveTimestampSeconds = ptr(int64(*ts >> 16)) //nolint:gosec // 48 bits
	}
	return &out
}

// SetCredential stores a credential; the passphrase and the dataset are
// not logged and never read back.
func (s *controllerServer) SetCredential(ctx context.Context, req api.SetCredentialRequestObject) (api.SetCredentialResponseObject, error) {
	c, err := s.credentials()
	if err != nil {
		return nil, err
	}
	b := req.Body
	if b == nil {
		return nil, badRequest("the body {kind, id, …} is required")
	}
	if b.ID == "" || utf8.RuneCountInString(b.ID) > 64 {
		return nil, badRequest("id: 1 to 64 characters")
	}
	switch b.Kind {
	case api.CredentialRequestKindWifi:
		if b.Ssid == nil || *b.Ssid == "" {
			return nil, badRequest("ssid is required for a Wi-Fi credential")
		}
		pass := ""
		if b.Passphrase != nil {
			pass = *b.Passphrase
		}
		err = finishErr(ctx, s.h, func(ctx context.Context) error { return c.SetWiFi(ctx, b.ID, *b.Ssid, pass) })
	case api.CredentialRequestKindThread:
		if b.DatasetHex == nil || *b.DatasetHex == "" {
			return nil, badRequest("dataset_hex is required for a Thread dataset")
		}
		ds, herr := hex.DecodeString(*b.DatasetHex)
		if herr != nil {
			return nil, badRequest("dataset_hex is not hex")
		}
		warning, serr := finish(ctx, s.h, func(ctx context.Context) (string, error) { return c.SetThread(ctx, b.ID, ds) })
		if serr != nil {
			return nil, declared(serr, kinds400)
		}
		return api.SetCredential200JSONResponse{Warning: optString(warning)}, nil
	default:
		return nil, badRequest("kind: %q is not wifi or thread", b.Kind)
	}
	if err != nil {
		return nil, declared(err, kinds400)
	}
	return api.SetCredential204Response{}, nil
}

func (s *controllerServer) RemoveCredential(ctx context.Context, req api.RemoveCredentialRequestObject) (api.RemoveCredentialResponseObject, error) {
	c, err := s.credentials()
	if err != nil {
		return nil, err
	}
	if !req.Params.Kind.Valid() {
		return nil, badRequest("kind: %q is not wifi or thread", req.Params.Kind)
	}
	if err := finishErr(ctx, s.h, func(ctx context.Context) error {
		return c.Remove(ctx, CredentialKind(req.Params.Kind), req.Params.ID)
	}); err != nil {
		return nil, declared(err, kinds400, kinds404)
	}
	return api.RemoveCredential204Response{}, nil
}

// --- fabric label ---

// maxFabricLabel is the longest fabric label in bytes of UTF-8, the bound of
// go-fabric's commissioner.MaxLabelLength and of matter.js (Fabric.setLabel,
// packages/protocol/src/fabric/Fabric.ts:193-198 at effbe215).
const maxFabricLabel = 32

func (s *controllerServer) SetFabricLabel(ctx context.Context, req api.SetFabricLabelRequestObject) (api.SetFabricLabelResponseObject, error) {
	if req.Body == nil {
		return nil, badRequest("the body {label} is required")
	}
	if len(req.Body.Label) > maxFabricLabel {
		// Bytes, not characters (contract 0.10.0).
		return nil, badRequest("label: longer than %d bytes", maxFabricLabel)
	}
	if err := finishErr(ctx, s.h, func(ctx context.Context) error { return s.src.SetFabricLabel(ctx, req.Body.Label) }); err != nil {
		if errors.Is(err, ErrConflict) {
			// The host refuses the change, not a node (contract 0.15.0).
			return nil, &apiProblem{http.StatusConflict, codeConflict, "Refused by the host", err.Error()}
		}
		return nil, declared(err, kinds400)
	}
	return api.SetFabricLabel204Response{}, nil
}

// --- updates ---

func (s *controllerServer) ListUpdates(context.Context, api.ListUpdatesRequestObject) (api.ListUpdatesResponseObject, error) {
	u := s.src.SoftwareUpdates()
	out := api.ListUpdates200JSONResponse{Available: u != nil, Queue: []api.PendingUpdate{}, AvailableUpdates: []api.FoundUpdate{}}
	if u == nil {
		return out, nil
	}
	// The updates the controller found and keeps (contract 0.21.0), by
	// node, then version, so the answer does not depend on the source's
	// order.
	found := u.Available()
	slices.SortFunc(found, func(a, b FoundUpdate) int {
		if c := cmp.Compare(a.NodeID, b.NodeID); c != 0 {
			return c
		}
		return cmp.Compare(a.SoftwareVersion, b.SoftwareVersion)
	})
	for _, f := range found {
		out.AvailableUpdates = append(out.AvailableUpdates, api.FoundUpdate{
			NodeIDHex: hex64(f.NodeID), VendorID: int(f.VendorID), ProductID: int(f.ProductID),
			SoftwareVersion: int64(f.SoftwareVersion), SoftwareVersionString: f.SoftwareVersionString,
			NodeSoftwareVersion: int64(f.NodeSoftwareVersion), CheckedAt: f.CheckedAt.UTC(),
			CheckFailedAt: optTime(f.CheckFailedAt), CheckError: optString(f.CheckError),
		})
	}
	for _, p := range u.Queue() {
		e := api.PendingUpdate{
			NodeIDHex: hex64(p.NodeID), VendorID: int(p.VendorID), ProductID: int(p.ProductID),
			TargetSoftwareVersion: int64(p.TargetSoftwareVersion), Status: api.PendingUpdateStatus(p.Status),
			ProgressStatus: optString(p.ProgressStatus), ProgressAt: optTime(p.ProgressAt),
			QueuedAt: optTime(s.h.updateLog.queuedAt(p.NodeID, p.TargetSoftwareVersion)),
		}
		if p.Transferred != nil {
			e.Transferred = ptr(int64(*p.Transferred)) //nolint:gosec // a transfer's byte count
		}
		if p.Length != nil {
			e.Length = ptr(int64(*p.Length)) //nolint:gosec // an image's byte count
		}
		out.Queue = append(out.Queue, e)
	}
	out.Failures = s.h.updateLog.failures()
	return out, nil
}

func (s *controllerServer) updates() (SoftwareUpdateSource, error) {
	u := s.src.SoftwareUpdates()
	if u == nil {
		return nil, serviceUnready("No OTA provider", "the controller runs no OTA provider")
	}
	return u, nil
}

func (s *controllerServer) ConsentUpdate(ctx context.Context, req api.ConsentUpdateRequestObject) (api.ConsentUpdateResponseObject, error) {
	u, err := s.updates()
	if err != nil {
		return nil, err
	}
	b := req.Body
	if b == nil {
		return nil, badRequest("the body is required")
	}
	id, err := parseNodeID("node_id_hex", b.NodeIDHex)
	if err != nil {
		return nil, err
	}
	if b.VendorID < 0 || b.VendorID > 0xFFFF || b.ProductID < 0 || b.ProductID > 0xFFFF || b.TargetSoftwareVersion < 0 || b.TargetSoftwareVersion > 0xFFFFFFFF {
		return nil, badRequest("vendor_id, product_id or target_software_version out of range")
	}
	if _, ok := s.src.Node(id); !ok {
		return nil, fmt.Errorf("%w: %s", ErrNodeNotFound, hex64(id))
	}
	// A failure the source tells meanwhile is this consent's.
	asked := s.h.updateLog.asked(id)
	// The update event is the source's (ControllerEvent.UpdateKind).
	if err := finishErr(ctx, s.h, func(ctx context.Context) error {
		return u.Consent(ctx, id, datatype.VendorID(b.VendorID), uint16(b.ProductID), uint32(b.TargetSoftwareVersion)) //nolint:gosec // bounded above
	}); err != nil {
		return nil, declared(err, kinds400, kinds404)
	}
	asked()
	return api.ConsentUpdate204Response{}, nil
}

func (s *controllerServer) WithdrawUpdateConsent(ctx context.Context, req api.WithdrawUpdateConsentRequestObject) (api.WithdrawUpdateConsentResponseObject, error) {
	u, err := s.updates()
	if err != nil {
		return nil, err
	}
	b := req.Body
	if b == nil {
		return nil, badRequest("the body is required")
	}
	id, err := parseNodeID("node_id_hex", b.NodeIDHex)
	if err != nil {
		return nil, err
	}
	if b.TargetSoftwareVersion < 1 || b.TargetSoftwareVersion > 0xFFFFFFFF {
		return nil, badRequest("target_software_version: %d is not a software version", b.TargetSoftwareVersion)
	}
	if _, ok := s.src.Node(id); !ok {
		return nil, fmt.Errorf("%w: %s", ErrNodeNotFound, hex64(id))
	}
	if err := finishErr(ctx, s.h, func(ctx context.Context) error {
		return u.Withdraw(ctx, id, uint32(b.TargetSoftwareVersion)) //nolint:gosec // bounded above
	}); err != nil {
		return nil, declared(err, kinds404)
	}
	return api.WithdrawUpdateConsent204Response{}, nil
}

func (s *controllerServer) CheckUpdates(ctx context.Context, _ api.CheckUpdatesRequestObject) (api.CheckUpdatesResponseObject, error) {
	u, err := s.updates()
	if err != nil {
		return nil, err
	}
	list, err := s.h.updateChecks.join(ctx, s.h, u.Check)
	if _, ok := errors.AsType[*apiProblem](err); ok || (err != nil && ctx.Err() != nil) {
		return nil, err
	}
	failures, partial := errors.AsType[UpdateCheckFailures](err)
	if err != nil && !partial {
		// A check that failed as a whole is the controller's failure
		// (500): no node's, since a node's is listed in errors.
		return nil, fmt.Errorf("update check: %v", err) //nolint:errorlint // no port kind: 500, never a node's 502
	}
	out := api.CheckUpdates200JSONResponse{Updates: []api.AvailableUpdate{}}
	// A node whose check failed does not fail the others' (contract 0.11.0):
	// its error is listed beside the updates.
	if len(failures) > 0 {
		errs := make([]api.UpdateCheckError, 0, len(failures))
		for _, f := range failures {
			errs = append(errs, api.UpdateCheckError{NodeIDHex: hex64(f.NodeID), Error: f.Err.Error()})
		}
		out.Errors = &errs
	}
	for _, a := range list {
		out.Updates = append(out.Updates, api.AvailableUpdate{
			NodeIDHex: hex64(a.NodeID), VendorID: int(a.VendorID), ProductID: int(a.ProductID),
			SoftwareVersion: int64(a.SoftwareVersion), SoftwareVersionString: a.SoftwareVersionString,
		})
	}
	// The update event is the source's (ControllerEvent.UpdateKind).
	return out, nil
}

// updateImages is the source's image list when it serves one
// (capabilities.update_images, contract 0.19.0): the capability, an OTA
// provider, and the provider implements UpdateImageSource. Nil otherwise.
func (s *controllerServer) updateImages() UpdateImageSource {
	if !s.src.Capabilities().UpdateImages {
		return nil
	}
	u := s.src.SoftwareUpdates()
	if u == nil {
		return nil
	}
	is, _ := u.(UpdateImageSource)
	return is
}

// ListUpdateImages serves GET /controller/updates/images: the OTA
// provider's stored images by vendor, product, then version descending; a
// source that serves none answers 501 without being called.
func (s *controllerServer) ListUpdateImages(ctx context.Context, _ api.ListUpdateImagesRequestObject) (api.ListUpdateImagesResponseObject, error) {
	is := s.updateImages()
	if is == nil {
		return nil, notImplemented(ErrNotImplemented)
	}
	list, err := is.Images(ctx)
	if err != nil {
		// No port kind: 500 with the cause in the log.
		return nil, fmt.Errorf("update images: %v", err) //nolint:errorlint // no port kind: 500
	}
	list = slices.Clone(list)
	slices.SortStableFunc(list, func(a, b StoredImage) int {
		return cmp.Or(cmp.Compare(a.VendorID, b.VendorID), cmp.Compare(a.ProductID, b.ProductID), cmp.Compare(b.SoftwareVersion, a.SoftwareVersion))
	})
	out := api.ListUpdateImages200JSONResponse{Images: make([]api.StoredImage, 0, len(list))}
	for _, im := range list {
		e := api.StoredImage{
			Filename: im.Filename, VendorID: int(im.VendorID), ProductID: int(im.ProductID),
			SoftwareVersion: int64(im.SoftwareVersion), SoftwareVersionString: im.SoftwareVersionString,
			Mode: api.StoredImageMode(im.Mode), Size: im.Size, SpecificationVersion: nonZero64(im.SpecificationVersion),
		}
		if im.MinApplicable != nil {
			e.MinApplicable = ptr(int64(*im.MinApplicable))
		}
		if im.MaxApplicable != nil {
			e.MaxApplicable = ptr(int64(*im.MaxApplicable))
		}
		out.Images = append(out.Images, e)
	}
	return out, nil
}

// --- stream ---

// GetControllerTopology serves GET /controller/topology: the port's
// network graph as the contract's TopologyGraph; a source without one
// answers ErrNotImplemented, 501.
func (s *controllerServer) GetControllerTopology(ctx context.Context, req api.GetControllerTopologyRequestObject) (api.GetControllerTopologyResponseObject, error) {
	refresh := req.Params.Refresh != nil && *req.Params.Refresh
	topo, err := s.src.NetworkTopology(ctx, refresh)
	if err != nil {
		return nil, declared(notImplemented(err), kinds400, kinds502)
	}
	return api.GetControllerTopology200JSONResponse(networkGraph(topo)), nil
}

// networkGraph is a port topology as the contract carries it: the node
// id as 16-digit hex, an unset strength, LQI or RSSI absent. Kinds,
// states and strengths pass verbatim; the source keeps to the enums.
func networkGraph(topo NetworkTopology) api.TopologyGraph {
	g := api.TopologyGraph{
		AsOf:   topo.CollectedAt.UTC(),
		Family: api.TopologyGraphFamilyController,
		Nodes:  make([]api.TopologyNode, 0, len(topo.Nodes)),
		Edges:  make([]api.TopologyEdge, 0, len(topo.Connections)),
	}
	for i := range topo.Nodes {
		n := &topo.Nodes[i]
		out := api.TopologyNode{
			ID: n.ID, Kind: api.TopologyNodeKind(n.Kind), Label: n.Label, State: api.TopologyNodeState(n.State),
			Role: optString(n.Role), Ssid: optString(n.SSID), Bssid: optString(n.BSSID),
			Details: make([]api.TopologyDetail, 0, len(n.Details)),
		}
		if n.NodeID != 0 {
			out.NodeIDHex = ptr(hex64(n.NodeID))
			out.Asleep = optTrue(n.Asleep)
			out.Ref = &api.TopologyRef{Page: "controller_node", ID: hex64(n.NodeID)}
		}
		if n.RLOC16 != nil {
			out.Rloc16 = ptr(int(*n.RLOC16))
		}
		for _, d := range n.Details {
			out.Details = append(out.Details, api.TopologyDetail{Key: d.Key, Value: d.Value})
		}
		g.Nodes = append(g.Nodes, out)
	}
	for _, c := range topo.Connections {
		e := api.TopologyEdge{Source: c.Source, Target: c.Target, Kind: api.TopologyEdgeKind(c.Kind), Label: optString(c.Label)}
		if c.Strength != "" {
			e.Strength = ptr(api.TopologyEdgeStrength(c.Strength))
		}
		if c.LQI != nil {
			e.Lqi = ptr(int(*c.LQI))
		}
		if c.RSSI != nil {
			e.Rssi = ptr(int(*c.RSSI))
		}
		g.Edges = append(g.Edges, e)
	}
	return g
}

// controllerStream is the stream's response: the strict server hands it
// the writer, and it serves server-sent events until the request ends.
type controllerStream struct {
	h   *handler
	ctx context.Context
}

func (c controllerStream) VisitControllerStreamResponse(w http.ResponseWriter) error {
	c.h.serveSSE(c.ctx, w, true, nil, c.h.subscribeController)
	return nil
}

// streamHeadOnly answers a HEAD on the controller stream with the stream's
// headers only, as streamHead does for the node and log streams.
func streamHeadOnly(f api.StrictHandlerFunc, operationID string) api.StrictHandlerFunc {
	if operationID != "ControllerStream" {
		return f
	}
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, req any) (any, error) {
		if r.Method != http.MethodGet {
			return controllerStreamHead{}, nil
		}
		return f(ctx, w, r, req)
	}
}

// controllerStreamHead is the controller stream's answer to a HEAD.
type controllerStreamHead struct{}

func (controllerStreamHead) VisitControllerStreamResponse(w http.ResponseWriter) error {
	writeStreamHeaders(w)
	return nil
}

func (s *controllerServer) ControllerStream(ctx context.Context, _ api.ControllerStreamRequestObject) (api.ControllerStreamResponseObject, error) {
	return controllerStream{h: s.h, ctx: ctx}, nil
}

// subscribeController registers fn for the controller's events and the
// handler's own (commissioning progress) and returns the function
// that unregisters both.
func (h *handler) subscribeController(fn func(context.Context, Event)) (unsubscribe func()) {
	unsubs := []func(){h.ctrlHub.Subscribe(fn)}
	if h.ctrl != nil {
		unsubs = append(unsubs, h.ctrl.Observe(func(ctx context.Context, e ControllerEvent) { fn(ctx, controllerEvent(e)) }))
		if h.ctrl.Capabilities().Diagnostics {
			if u := h.ctrl.OnDiagnosticEvent(func(ctx context.Context, e DiagnosticEvent) { fn(ctx, controllerTraceEvent(e)) }); u != nil {
				unsubs = append(unsubs, u)
			}
		}
		if rs := h.ctrl.DiagnosticReports(); rs != nil {
			if u := rs.OnReport(func(ctx context.Context, s ReportSummary) {
				fn(ctx, Event{Type: EventDiagnosticReport, Data: reportSummaryOf(&s)})
			}); u != nil {
				unsubs = append(unsubs, u)
			}
		}
	}
	return func() {
		for _, u := range unsubs {
			u()
		}
	}
}

// controllerEventData is the payload of every controller stream event,
// the contract's ControllerEvent (hand-written as the node family's event
// payloads are: the stream's schema is text, so the generator does not
// reach it).
type controllerEventData struct {
	NodeIDHex  *string              `json:"node_id_hex,omitempty"`
	Connection *api.ConnectionState `json:"connection,omitempty"`
	Active     *bool                `json:"active,omitempty"`
	Phase      *string              `json:"phase,omitempty"`
	Detail     *string              `json:"detail,omitempty"`
	// Step, UpdateKind, UpdateVersion and UpdateError are contract 0.7.0's.
	Step          *pairingStep `json:"step,omitempty"`
	UpdateKind    *string      `json:"update_kind,omitempty"`
	UpdateVersion *uint32      `json:"update_version,omitempty"`
	UpdateError   *string      `json:"update_error,omitempty"`
	// UpdateTransferred and UpdateLength are contract 0.20.0's, on
	// transfer_progress.
	UpdateTransferred *uint64 `json:"update_transferred,omitempty"`
	UpdateLength      *uint64 `json:"update_length,omitempty"`
	// BLE is contract 0.7.1's.
	BLE *bleDecision `json:"ble,omitempty"`
	// CommissioningID is contract 0.10.0's, on every commissioning_progress.
	CommissioningID *string `json:"commissioning_id,omitempty"`
	// ReportID is contract 0.24.0's, on a failed commissioning_progress.
	ReportID *string `json:"report_id,omitempty"`
	// Seq and Cancellable are contract 0.31.0's, on every
	// commissioning_progress and wake_progress; Warnings on a succeeded
	// commissioning.
	Seq         *int     `json:"seq,omitempty"`
	Cancellable *bool    `json:"cancellable,omitempty"`
	Warnings    []string `json:"warnings,omitempty"`
	// WakeOperation, Kind and Sent are contract 0.31.0's, on every
	// wake_progress; LeftSeconds on the first.
	WakeOperation *string   `json:"wake_operation,omitempty"`
	Kind          *wakeKind `json:"kind,omitempty"`
	Sent          *bool     `json:"sent,omitempty"`
	LeftSeconds   *int      `json:"left_seconds,omitempty"`
}

// invalidPasscodes are the setup passcodes a device may not use (Matter Core
// 5.1.7.1), but for the two the range of the request leaves out (0 and
// 99999999): 11111111 … 88888888, 12345678 and 87654321; the page refuses the
// same list.
var invalidPasscodes = []int{11111111, 22222222, 33333333, 44444444, 55555555, 66666666, 77777777, 88888888, 12345678, 87654321}

// commissioningIDPattern is the contract's CommissionRequest.commissioning_id.
var commissioningIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// newCommissioningID draws a commissioning's id when the request names
// none.
func newCommissioningID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// autoSubscriber is a ControllerNode that reports its auto-subscribe
// setting (contract 0.10.0, ControllerNodeSummary.auto_subscribe); a
// node without it leaves the field out.
type autoSubscriber interface{ AutoSubscribe() bool }

// bleDecision is the contract's BLEDecision.
type bleDecision struct {
	Used   bool   `json:"used"`
	Reason string `json:"reason,omitempty"`
}

// pairingStep is the contract's PairingStep.
type pairingStep struct {
	Number uint8  `json:"number"`
	Sub    uint8  `json:"sub"`
	Name   string `json:"name"`
	Phase  string `json:"phase"`
}

func pairingStepOf(s PairingStep) *pairingStep {
	return &pairingStep{Number: s.Number, Sub: s.Sub, Name: s.Name, Phase: s.Phase}
}

// controllerEvent is a port event as the stream carries it.
func controllerEvent(e ControllerEvent) Event {
	d := controllerEventData{}
	if e.Node != 0 {
		d.NodeIDHex = ptr(hex64(e.Node))
	}
	switch e.Type {
	case EventConnection:
		d.Connection = ptr(api.ConnectionState(e.Connection))
	case EventSubscription:
		d.Active = ptr(e.Active)
	case EventCommissioningProgress:
		if e.Phase != "" {
			d.Phase = ptr(e.Phase)
		}
		d.Detail = optString(e.Detail)
		if e.Step != nil {
			d.Step = pairingStepOf(*e.Step)
		}
	case EventUpdate:
		d.UpdateKind = optString(e.UpdateKind)
		d.UpdateVersion = e.UpdateVersion
		d.UpdateError = optString(e.UpdateErr)
		d.UpdateTransferred = e.UpdateTransferred
		d.UpdateLength = e.UpdateLength
	}
	return Event{Type: e.Type, Data: d}
}

// --- diagnostics (contract 0.9.0) ---

// GetControllerDiagnostics serves GET /controller/diagnostics: the port's
// snapshot of the controller's sessions and peers; a source that serves
// none answers ErrNotImplemented, 501.
func (s *controllerServer) GetControllerDiagnostics(context.Context, api.GetControllerDiagnosticsRequestObject) (api.GetControllerDiagnosticsResponseObject, error) {
	if !s.diagnosticsServed() {
		return nil, notImplemented(ErrNotImplemented)
	}
	// A source that claims the capability and answers nothing is 501 too.
	d, ok := s.src.Diagnostics()
	if !ok {
		return nil, notImplemented(ErrNotImplemented)
	}
	out := api.GetControllerDiagnostics200JSONResponse{
		AsOf: wireTime(d.AsOf),
		Occupancy: api.Occupancy{
			Live: d.Occupancy.Live, Reserved: d.Occupancy.Reserved, Capacity: d.Occupancy.Capacity, Free: d.Occupancy.Free,
		},
		Sessions: make([]api.Session, 0, len(d.Sessions)),
		Peers:    make([]api.ControllerPeer, 0, len(d.Peers)),
	}
	for i := range d.Sessions {
		out.Sessions = append(out.Sessions, controllerSessionOf(&d.Sessions[i]))
	}
	for i := range d.Peers {
		out.Peers = append(out.Peers, controllerPeerOf(&d.Peers[i]))
	}
	return out, nil
}

// wireTime is a time as the diagnostic routes carry it: UTC, to the
// second, as the node family's sessions and trace carry theirs.
func wireTime(t time.Time) time.Time { return t.UTC().Truncate(time.Second) }

// optWireTime is a wireTime the contract omits when it is zero.
func optWireTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return ptr(wireTime(t))
}

// controllerSessionOf is one of the controller's sessions as the contract's
// Session: the node's fields, plus created_at, resumed, transport and
// peer_lost.
func controllerSessionOf(c *ControllerSession) api.Session {
	out := api.Session{
		SessionID:        int(c.ID),
		FabricIndex:      int(c.FabricIndex),
		PeerNodeID:       uint64(c.PeerNodeID),
		PeerNodeIDHex:    hex64(c.PeerNodeID),
		LocalNodeID:      uint64(c.LocalNodeID),
		LocalNodeIDHex:   hex64(c.LocalNodeID),
		IsPase:           c.PASE,
		Subscriptions:    c.Subscriptions,
		LastActivity:     wireTime(c.LastActivity),
		LastPeerActivity: wireTime(c.LastPeerActivity),
		IdleSeconds:      int(c.Idle.Seconds()),
		PeerIdleSeconds:  int(c.PeerIdle.Seconds()),
		CreatedAt:        optWireTime(c.CreatedAt),
		Resumed:          ptr(c.Resumed),
		PeerLost:         ptr(c.PeerLost),
	}
	if c.Transport != "" {
		out.Transport = ptr(api.SessionTransport(c.Transport))
	}
	return out
}

// controllerPeerOf is one peer as the contract's ControllerPeer.
func controllerPeerOf(p *ControllerPeer) api.ControllerPeer {
	out := api.ControllerPeer{
		NodeIDHex:           hex64(p.NodeID),
		FabricIndex:         int(p.FabricIndex),
		Registered:          p.Registered,
		LoadError:           optString(p.LoadError),
		TimeOfflineMs:       p.TimeOffline.Milliseconds(),
		OperationalAddress:  optString(p.OperationalAddress),
		OperationalHost:     optString(p.OperationalHost),
		TCPUnsupported:      p.TCPUnsupported,
		Reachable:           p.Reachable,
		DiscoveredNames:     slices.Clone(p.DiscoveredNames),
		LastCheckInAt:       optWireTime(p.LastCheckInAt),
		NextExpectedCheckIn: optWireTime(p.NextExpectedCheckIn),
		SubscriptionActive:  p.SubscriptionActive,
		SessionIds:          make([]int, 0, len(p.SessionIDs)),
	}
	if out.DiscoveredNames == nil {
		out.DiscoveredNames = []string{}
	}
	if p.State != "" {
		out.State = ptr(api.ConnectionState(p.State))
	}
	for _, id := range p.SessionIDs {
		out.SessionIds = append(out.SessionIds, int(id))
	}
	return out
}

// GetControllerMdns serves GET /controller/mdns: the port's findings in
// its order (errors first); 501 when the source serves no diagnostics.
func (s *controllerServer) GetControllerMdns(context.Context, api.GetControllerMdnsRequestObject) (api.GetControllerMdnsResponseObject, error) {
	if !s.diagnosticsServed() {
		return nil, notImplemented(ErrNotImplemented)
	}
	findings := s.src.DiagnoseMDNS()
	out := api.GetControllerMdns200JSONResponse{Findings: make([]api.MdnsFinding, 0, len(findings))}
	for _, f := range findings {
		out.Findings = append(out.Findings, api.MdnsFinding{
			Severity: api.MdnsFindingSeverity(f.Severity), Code: f.Code, Message: f.Message, Service: optString(f.Service),
		})
	}
	return out, nil
}

// ListControllerDiagnosticEvents serves GET /controller/events: the
// port's trace in the port's order, newest first, as GET /node/events;
// 501 when the source serves no diagnostics.
func (s *controllerServer) ListControllerDiagnosticEvents(context.Context, api.ListControllerDiagnosticEventsRequestObject) (api.ListControllerDiagnosticEventsResponseObject, error) {
	if !s.diagnosticsServed() {
		return nil, notImplemented(ErrNotImplemented)
	}
	events := s.src.DiagnosticEvents()
	out := api.ListControllerDiagnosticEvents200JSONResponse{Events: make([]api.DiagnosticEvent, 0, len(events))}
	for i := range events {
		e := &events[i]
		ev := api.DiagnosticEvent{
			At: wireTime(e.At), Kind: api.DiagnosticEventKind(e.Kind),
			Severity: api.DiagnosticEventSeverity(e.Severity), Message: e.Message,
		}
		if len(e.Detail) > 0 {
			ev.Detail = ptr(maps.Clone(e.Detail))
		}
		out.Events = append(out.Events, ev)
	}
	return out, nil
}

// controllerTraceEvent is one entry of the controller's trace as the
// stream's controller_diagnostic_event carries it: the node's
// diagnostic_event shape.
func controllerTraceEvent(e DiagnosticEvent) Event {
	return Event{Type: EventControllerDiagnosticEvent, Data: TraceEvent{
		At: e.At.UTC().Format(time.RFC3339), Kind: e.Kind, Severity: e.Severity, Message: e.Message, Detail: e.Detail,
	}}
}

// diagnosticsServed is capabilities.diagnostics: the source's own
// statement, which costs no snapshot (GET /controller/status is polled).
func (s *controllerServer) diagnosticsServed() bool {
	return s.src.Capabilities().Diagnostics
}

// --- onboarding inventory (contract 0.13.0) ---

// maxOnboardingCode is OnboardingCodeRequest.code's maxLength.
const maxOnboardingCode = 512

// onboardingServed is capabilities.onboarding_codes: the source's statement,
// and a real admin gate — a host that decides admin rights or the host's admin
// secret (issue 102). Token mode with a drawn token never serves a passcode:
// its token is handed to whoever reaches GET /controller/status.
func (s *controllerServer) onboardingServed() bool {
	return s.h.gated() && s.src.Capabilities().OnboardingCodes
}

// onboardingNotServed is the three routes' 501.
func onboardingNotServed() error {
	return &apiProblem{http.StatusNotImplemented, codeNotImplemented, "Not implemented", "the host does not serve the onboarding inventory"}
}

// mismatchProblem carries an onboarding mismatch to controllerError,
// which writes it with its members.
type mismatchProblem struct{ m *OnboardingMismatch }

func (p *mismatchProblem) Error() string { return p.m.Error() }

// opaqueError hides an error's kind from controllerError, which then answers
// 500 and logs its text: the onboarding routes map their errors themselves,
// closed, so a source's ErrNodeFailed or a DELETE's ErrConflict answers no
// status the operation does not declare.
type opaqueError struct{ err error }

func (e opaqueError) Error() string { return e.err.Error() }

// The port's kinds by the status controllerError answers them with.
// ErrICDMultiAdmin wraps ErrConflict, so kinds409 holds it.
var (
	kinds400 = []error{ErrInvalidArgument, ErrInvalidCredential}
	kinds404 = []error{ErrNodeNotFound, ErrEndpointNotFound, ErrClusterNotFound, ErrNoDevice, ErrUnknownCredential}
	kinds409 = []error{ErrConflict}
	kinds502 = []error{ErrNodeFailed, context.DeadlineExceeded}
)

// declared closes a source's error to the statuses its operation declares (as
// 501 and 503 are answered only where declared): a problem the handler built
// and an error of one of kinds go to controllerError as they are; any other
// kind is opaqueError, 500 with the cause in the log. A cancellation stays
// itself, so a client that left is logged as abandoned, not as a failure
// (serverError).
func declared(err error, kinds ...[]error) error {
	if _, ok := errors.AsType[*apiProblem](err); ok || errors.Is(err, context.Canceled) {
		return err
	}
	for _, group := range kinds {
		for _, k := range group {
			if errors.Is(err, k) {
				return err
			}
		}
	}
	return opaqueError{err}
}

// onboardingError maps a source's error on the onboarding routes:
// ErrNodeNotFound 404, *OnboardingInvalid 400, *OnboardingMismatch 409,
// ErrConflict 409 where conflict is declared, ErrNotImplemented 501,
// everything else 500. A refusal's text is never logged; nor does any
// carry the code (the source's contract).
func onboardingError(err error, id datatype.NodeID, conflict bool) error {
	if inv, ok := errors.AsType[*OnboardingInvalid](err); ok {
		return &apiProblem{http.StatusBadRequest, codeOnboardingInvalid, "Not an onboarding code", inv.Reason}
	}
	if mm, ok := errors.AsType[*OnboardingMismatch](err); ok {
		switch mm.Field {
		case OnboardingFieldVendor, OnboardingFieldProduct, OnboardingFieldDiscriminator:
			return &mismatchProblem{m: mm}
		}
		// A field the contract does not name is a source's error.
		return opaqueError{err}
	}
	switch {
	case errors.Is(err, ErrNodeNotFound):
		return &apiProblem{http.StatusNotFound, codeNotFound, "No such node", ErrNodeNotFound.Error() + ": " + hex64(id)}
	case conflict && errors.Is(err, ErrConflict):
		return &apiProblem{http.StatusConflict, codeConflict, "Refused by the node", "the node is no longer commissioned"}
	case errors.Is(err, ErrNotImplemented):
		return onboardingNotServed()
	}
	return opaqueError{err}
}

// onboardingEntryOf is the contract's entry. It is the one place outside
// the adapter that reveals a code: where the response is filled.
func onboardingEntryOf(e *OnboardingEntry) api.OnboardingInventoryEntry {
	out := api.OnboardingInventoryEntry{
		NodeIDHex:    hex64(e.NodeID),
		NodeLabel:    optString(e.Label),
		VendorID:     nonZero(e.VendorID),
		VendorName:   optString(e.VendorName),
		ProductID:    nonZero(e.ProductID),
		ProductName:  optString(e.ProductName),
		SerialNumber: optString(e.SerialNumber),
		HasCode:      e.HasCode,

		DecommissionUnfinished: optTrue(e.DecommissionUnfinished),
	}
	if !e.HasCode {
		return out
	}
	out.QrCode = optString(e.QRCode.Reveal())
	out.ManualCode = optString(e.ManualCode.Reveal())
	if e.Source != "" {
		out.Source = ptr(api.OnboardingSource(e.Source))
	}
	out.Checks = &api.OnboardingChecks{Vendor: e.Checks.Vendor, Product: e.Checks.Product, Discriminator: e.Checks.Discriminator}
	out.StoredAt = optWireTime(e.StoredAt)
	return out
}

// GetOnboardingInventory serves GET /controller/inventory: every
// commissioned node with its kept code. The answer carries secrets; it is
// admin, and no-store as every answer of the API (apiHeaders).
func (s *controllerServer) GetOnboardingInventory(context.Context, api.GetOnboardingInventoryRequestObject) (api.GetOnboardingInventoryResponseObject, error) {
	if !s.onboardingServed() {
		return nil, onboardingNotServed()
	}
	inv := s.src.OnboardingInventory()
	out := api.GetOnboardingInventory200JSONResponse{Entries: make([]api.OnboardingInventoryEntry, 0, len(inv))}
	for i := range inv {
		out.Entries = append(out.Entries, onboardingEntryOf(&inv[i]))
	}
	return out, nil
}

// SetNodeOnboardingCode serves PUT /controller/nodes/{id}/onboarding-code:
// the code attached to the node, the node's entry back.
func (s *controllerServer) SetNodeOnboardingCode(ctx context.Context, req api.SetNodeOnboardingCodeRequestObject) (api.SetNodeOnboardingCodeResponseObject, error) {
	if !s.onboardingServed() {
		return nil, onboardingNotServed()
	}
	id, err := parseNodeID("id", req.ID)
	if err != nil {
		return nil, err
	}
	if req.Body == nil || strings.TrimSpace(req.Body.Code) == "" {
		return nil, badRequest("code: empty")
	}
	// The contract's maxLength; the generated server does not check it. The
	// detail names the rule, never the text.
	if utf8.RuneCountInString(req.Body.Code) > maxOnboardingCode {
		return nil, badRequest("code: longer than %d characters", maxOnboardingCode)
	}
	e, err := s.src.SetOnboardingCode(ctx, id, req.Body.Code)
	if err != nil {
		return nil, onboardingError(err, id, true)
	}
	return api.SetNodeOnboardingCode200JSONResponse(onboardingEntryOf(&e)), nil
}

// ClearNodeOnboardingCode serves DELETE
// /controller/nodes/{id}/onboarding-code; 204 also when the node had no
// code.
func (s *controllerServer) ClearNodeOnboardingCode(ctx context.Context, req api.ClearNodeOnboardingCodeRequestObject) (api.ClearNodeOnboardingCodeResponseObject, error) {
	if !s.onboardingServed() {
		return nil, onboardingNotServed()
	}
	id, err := parseNodeID("id", req.ID)
	if err != nil {
		return nil, err
	}
	if err := s.src.ClearOnboardingCode(ctx, id); err != nil {
		return nil, onboardingError(err, id, false)
	}
	return api.ClearNodeOnboardingCode204Response{}, nil
}

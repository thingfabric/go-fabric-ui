// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
)

// The problem codes of the contract (docs/contract.md, "Problems").
const (
	codeBadRequest     = "bad_request"
	codeForbidden      = "forbidden"
	codeConflict       = "conflict"
	codeNotFound       = "not_found"
	codeServiceUnready = "service_unready"
	codeInternal       = "internal"
	codeTooLarge       = "payload_too_large"
	codeNodeError      = "node_error"
	codeNotImplemented = "not_implemented"
	codeTermsRequired  = "terms_required"
	// codeICDMultiAdmin is 409 on the ICD registration (contract 0.12.0).
	codeICDMultiAdmin = "icd_multi_admin"
	// codeMethodNotAllowed is 405 (contract 0.10.0, MethodNotAllowed).
	codeMethodNotAllowed = "method_not_allowed"
	// codeTooManyStreams is 503 at Options.MaxStreams (contract 0.10.0).
	codeTooManyStreams = "too_many_streams"
	// codeHostNotAllowed is 403 for a Host the handler does not serve
	// (contract 0.10.0).
	codeHostNotAllowed = "host_not_allowed"
	// codeOriginNotAllowed is 403 for an Origin an admin route does not
	// admit, codeUnsupportedMediaType 415 for a body that is not JSON
	// (contract 0.10.0).
	codeOriginNotAllowed     = "origin_not_allowed"
	codeUnsupportedMediaType = "unsupported_media_type"
	// codeOnboardingInvalid is 400 and codeOnboardingMismatch 409 on
	// PUT /controller/nodes/{id}/onboarding-code (contract 0.13.0).
	codeOnboardingInvalid  = "onboarding_code_invalid"
	codeOnboardingMismatch = "onboarding_code_mismatch"
	// codeTooManyAttempts is 429 to a source that sent too many wrong
	// admin secrets (contract 0.18.0, TooManyAttempts).
	codeTooManyAttempts = "too_many_attempts"
	// codeNodePending is 503 on a node route while the node is a pending
	// NodeSwitch, the host's reason as the detail (contract 0.23.0).
	codeNodePending = "node_pending"
	// The refusals and failures of the link routes (contract 0.28.0).
	codeLinkPlanChanged   = "link_plan_changed"
	codeLinkACLFull       = "link_acl_full"
	codeLinkLimitsUnknown = "link_limits_unknown"
	codeLinkNotBindable   = "link_not_bindable"
	codeLinkNotRead       = "link_not_read"
	codeLinkGrantNeeded   = "link_grant_needed"
	codeLinkBindingFull   = "link_binding_full"
	codeLinkCancelled     = "link_cancelled"
	codeLinkNodeAsleep    = "link_node_asleep"
	codeLinkFailed        = "link_failed"
	codeLinkTooMany       = "link_too_many_operations"
	// The refusals and failures of a commissioning (contract 0.31.0).
	codeCommissioningUnconfirmed = "commissioning_unconfirmed"
	codeCommissioningCancelled   = "commissioning_cancelled"
	codeCommissioningTooMany     = "commissioning_too_many_operations"
	codeAlreadyCommissioned      = "already_commissioned"
	codeAlreadyOnFabric          = "already_on_fabric"
	// codeNodeAsleep is 502 for a node that sleeps (contract 0.31.0).
	codeNodeAsleep     = "node_asleep"
	codeWakeCancelled  = "wake_cancelled"
	codeWakeUnattended = "wake_unattended"
	codeWakeNodeGone   = "wake_node_gone"
	codeWakeNodeBusy   = "wake_node_busy"
	codeWakeTooMany    = "wake_too_many_operations"
)

// problemTypeBase is the base of every problem's type URI (contract
// 0.14.0; the anchor names are docs/contract.md's): the contract
// page's anchor for the code.
const problemTypeBase = "https://thingfabric.dev/go-fabric-ui/problems#problem-"

// maxBodyBytes bounds a request body; a selection of a few thousand items
// fits well inside it.
const maxBodyBytes = 1 << 20

// problem is an RFC 9457 problem+json body. Mirrors loom's
// internal/north/rest/problem/problem.go:78-89 (Details) at
// b40b289a, without its host-specific members.
type problem struct {
	Type     string `json:"type"`
	Title    string `json:"title"`
	Status   int    `json:"status"`
	Detail   string `json:"detail,omitempty"`
	Instance string `json:"instance,omitempty"`
	Code     string `json:"code"`
	// ReportID is the diagnostic report a failed operation left (contract
	// 0.24.0): controllerError puts it on the request's context.
	ReportID string `json:"report_id,omitempty"`
}

// reportIDKey carries the id of the diagnostic report an error names
// from controllerError to newProblem.
type reportIDKey struct{}

// writeProblem writes a problem with the code, title and detail; the
// instance is the request path. Mirrors loom problem.go:91-118 at b40b289a
// (Write, New).
func writeProblem(w http.ResponseWriter, r *http.Request, status int, code, title, detail string) {
	writeProblemBody(w, status, code, newProblem(r, status, code, title, detail))
}

// newProblem is the problem writeProblem writes, for a problem with
// extension members to embed.
func newProblem(r *http.Request, status int, code, title, detail string) problem {
	p := problem{
		Type:   problemTypeBase + code,
		Title:  title,
		Status: status,
		Detail: detail,
		Code:   code,
	}
	if r != nil {
		p.Instance = r.URL.Path
		p.ReportID, _ = r.Context().Value(reportIDKey{}).(string)
	}
	return p
}

// writeProblemBody writes body, a problem or one embedding it, with the
// code's header.
func writeProblemBody(w http.ResponseWriter, status int, code string, body any) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.Header().Set("X-Problem-Code", code)
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// termsProblem is terms_required (contract 0.8.0): the problem and the
// device's requirement as its extension members. acknowledgements is
// always null — no device attribute names the bits a version requires —
// and deadline is null when the device's TCUpdateDeadline is.
type termsProblem struct {
	problem
	Version          uint16  `json:"version"`
	Acknowledgements *uint16 `json:"acknowledgements"`
	Deadline         *uint32 `json:"deadline"`
}

// writeTermsRequired answers 409 terms_required with the requirement.
func writeTermsRequired(w http.ResponseWriter, r *http.Request, e *ErrTermsRequired) {
	p := termsProblem{
		problem:  newProblem(r, http.StatusConflict, codeTermsRequired, "Terms and conditions required", e.Error()),
		Version:  e.Version,
		Deadline: e.Deadline,
	}
	writeProblemBody(w, http.StatusConflict, codeTermsRequired, p)
}

// mismatchBody is onboarding_code_mismatch (contract 0.13.0): the problem
// and the differing field with both values as its extension members.
// None of them is a secret.
type mismatchBody struct {
	problem
	Field     string `json:"field"`
	CodeValue uint16 `json:"code_value"`
	NodeValue uint16 `json:"node_value"`
}

// writeOnboardingMismatch answers 409 onboarding_code_mismatch; its detail
// is the handler's own sentence from the three members, not the source's
// error text.
func writeOnboardingMismatch(w http.ResponseWriter, r *http.Request, m *OnboardingMismatch) {
	p := mismatchBody{
		problem:   newProblem(r, http.StatusConflict, codeOnboardingMismatch, "The code names another device", m.Sentence()),
		Field:     m.Field,
		CodeValue: m.Code,
		NodeValue: m.Node,
	}
	writeProblemBody(w, http.StatusConflict, codeOnboardingMismatch, p)
}

// detachedError is serverError for work that ran apart from its request
// ([finish]): it failed on its own, whether or not the client is still there,
// so it is logged at error, never as an abandoned request.
func (h *handler) detachedError(w http.ResponseWriter, r *http.Request, title string, err error) {
	if h.knownError(w, r, err) {
		return
	}
	h.log.ErrorContext(r.Context(), title, slog.String("error", err.Error()),
		slog.String("method", r.Method), slog.String("path", r.URL.Path))
	writeProblem(w, r, http.StatusInternalServerError, codeInternal, title, "")
}

// knownError answers what is no failure, and reports whether err was that: a
// call that reached a NodeSwitch the host made pending after the route's
// nodeServes answers 503 node_pending, as the route does once the switch is
// pending; the handler's own problem — the stop's 503 of [handler.begin] and
// [run] — answers itself.
func (h *handler) knownError(w http.ResponseWriter, r *http.Request, err error) bool {
	if errors.Is(err, ErrNodePending) {
		p, _ := pendingOf(h.node)
		writeNodePending(w, r, p)
		return true
	}
	if p, ok := errors.AsType[*apiProblem](err); ok {
		writeProblem(w, r, p.status, p.code, p.title, p.detail)
		return true
	}
	return false
}

// serverError logs err and answers 500 internal with an empty detail: an
// error's text can carry store paths or socket detail, which is for the
// operator's log, not for a caller. Mirrors loom
// internal/north/rest/handlers/write.go:59-81 at b40b289a (writeServerError).
func (h *handler) serverError(w http.ResponseWriter, r *http.Request, title string, err error) {
	if h.knownError(w, r, err) {
		return
	}
	if errors.Is(err, context.Canceled) && r.Context().Err() != nil {
		// The client left before the answer: nothing failed on our side, and
		// nobody reads the 500.
		h.log.DebugContext(r.Context(), "fabricui.request.abandoned", slog.String("error", err.Error()),
			slog.String("method", r.Method), slog.String("path", r.URL.Path))
		writeProblem(w, r, http.StatusInternalServerError, codeInternal, title, "")
		return
	}
	h.log.ErrorContext(r.Context(), title, slog.String("error", err.Error()),
		slog.String("method", r.Method), slog.String("path", r.URL.Path))
	writeProblem(w, r, http.StatusInternalServerError, codeInternal, title, "")
}

// unready answers 503 service_unready for a dependency the host did not
// wire.
func unready(w http.ResponseWriter, r *http.Request, title, detail string) {
	writeProblem(w, r, http.StatusServiceUnavailable, codeServiceUnready, title, detail)
}

// writeJSON answers 200 with v as the JSON body. Mirrors loom
// write.go:96-100 at b40b289a.
func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(v)
}

// decodeJSON reads the body into v strictly (decodeStrict), refusing a
// body over maxBodyBytes. Mirrors loom write.go:109-114 at b40b289a
// (DecodeJSON).
func decodeJSON(w http.ResponseWriter, r *http.Request, v any) error {
	data, err := readBody(w, r)
	if err != nil {
		return err
	}
	return decodeStrict(data, v)
}

// badBody answers a body decodeJSON refused: 413 for one too large, 400
// otherwise. Mirrors loom write.go:44-49 at b40b289a (DecodeJSONStatus).
func badBody(w http.ResponseWriter, r *http.Request, err error) {
	if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
		writeProblem(w, r, http.StatusRequestEntityTooLarge, codeTooLarge, "Request body too large", err.Error())
		return
	}
	writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid request body", err.Error())
}

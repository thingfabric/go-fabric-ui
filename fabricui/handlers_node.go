// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/eligibility"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// statusResponse is the body of GET /node/status. Mirrors loom's
// MatterStatusResponse (internal/north/rest/handlers/matter_exposures.go:
// 350-360 at b40b289a) plus the health probe's verdict, whether the
// selection page is served and the token of token mode.
type statusResponse struct {
	Enabled bool `json:"enabled"`
	// State is the node's state (0.23.0): disabled without a node,
	// pending while it is a pending NodeSwitch, running otherwise.
	State runState `json:"state"`
	// PendingReason and PendingSince are the pending NodeSwitch's reason
	// and since (0.23.0); absent unless pending, the reason also when the
	// host names none and, as PendingReport, without admin rights (0.30.0).
	PendingReason string `json:"pending_reason,omitempty"`
	PendingSince  string `json:"pending_since,omitempty"`
	// PendingReport is the report that explains why the node is pending
	// (0.26.0, NodePending.ReportID); absent unless pending and the host
	// names a report id.
	PendingReport string `json:"pending_report,omitempty"`
	Listening     bool   `json:"listening"`
	ListenAddr    string `json:"listen_addr,omitempty"`
	Healthy       *bool  `json:"healthy,omitempty"`
	HealthNote    string `json:"health_note,omitempty"`
	EndpointCount int    `json:"endpoint_count"`
	// FabricCount is absent when the fabric read failed (0.10.0).
	FabricCount    *int   `json:"fabric_count,omitempty"`
	EnabledCount   *int   `json:"enabled_count,omitempty"`
	Advertising    bool   `json:"advertising"`
	WindowOpen     bool   `json:"commissioning_window_open"`
	WindowDuration uint16 `json:"commissioning_window_duration_seconds,omitempty"`
	// WindowKind is which window is open (node.WindowKind: none, own,
	// basic, enhanced, administrator_basic, other for a kind the contract
	// does not name); absent without a node.
	WindowKind string `json:"window_kind,omitempty"`
	// WindowDeadline is when the open window's timer closes it, on the
	// node's clock (node.Window); absent while none is open.
	WindowDeadline string `json:"window_deadline,omitempty"`
	// WindowRemaining is the seconds until the open window's timer
	// closes it (0.10.0); absent while none is open.
	WindowRemaining *int `json:"window_remaining_seconds,omitempty"`
	Exposure        bool `json:"exposure"`
	// ExposureReason is why the host serves no selection
	// (Options.ExposureReason); absent with a selection.
	ExposureReason string `json:"exposure_reason,omitempty"`
	// CSRFToken is the token of token mode; absent in host mode and with
	// Options.AdminSecret, whose secret no answer carries.
	CSRFToken string `json:"csrf_token,omitempty"`
	// Admin is whether the host's admin check admits this request (host
	// mode, 0.6.0), or whether it carries Options.AdminSecret (0.18.0);
	// absent in token mode, where csrf_token says it.
	Admin *bool `json:"admin,omitempty"`
	// AdminSecret is true when the handler checks the host's
	// Options.AdminSecret (0.18.0): the page asks for it; absent otherwise.
	AdminSecret bool `json:"admin_secret,omitempty"`
	// NodeRegistry is whether the host keeps a node registry
	// (Options.Registry, 0.6.0): the page offers to create a node. Absent
	// without one.
	NodeRegistry bool `json:"node_registry,omitempty"`
	// IssueURL is Options.IssueURL (0.24.0); absent without one.
	IssueURL string `json:"issue_url,omitempty"`
	// UIVersion is this module's version (0.31.0), for a page that was loaded
	// before the host's update.
	UIVersion string `json:"ui_version,omitempty"`
	// Config is the node's configuration, read-only (0.6.0); absent when
	// the host supplies none. Never the passcode.
	Config *nodeConfig `json:"config,omitempty"`
	// AttestationError is why the node's attestation files did not load
	// (Node.AttestationError, 0.7.0); absent when they did, or without a
	// node.
	AttestationError string `json:"attestation_error,omitempty"`
	// BootReason is the GeneralDiagnostics BootReason the node was built
	// with (Node.BootReason, 0.7.0); absent without a node.
	BootReason *uint8 `json:"boot_reason,omitempty"`
	// Erase is whether the host wires an erase of the node (Options.Erase,
	// NodeEntry.Erase, 0.7.0); absent without one.
	Erase bool `json:"erase,omitempty"`
	// Warnings is nil, and omitted, without Options.Warnings; with the
	// hook it is a list, empty when the host finds nothing.
	Warnings []Warning `json:"warnings,omitzero"`
	// Counters is nil, and omitted, without Options.Counters; with the
	// hook it is a list, empty when the host reports none (0.8.0).
	Counters []Counter `json:"counters,omitzero"`
	// HostSecrets is nil, and omitted, without Options.HostSecrets, in
	// token mode and for a request without admin rights; for an admin it is a list, empty
	// when the host has none to show (0.17.0, issue 100).
	HostSecrets []HostSecret `json:"host_secrets,omitzero"`
	// ReassembleFailed: a stored selection is not in effect, for the rebuild
	// after it failed (0.31.0); false, and omitted, for a request without admin
	// rights.
	ReassembleFailed bool `json:"reassemble_failed,omitempty"`
	// Surface summarises the policies the node's served surface is
	// composed under (Node.Surface); absent without a node.
	Surface *surfaceSummary `json:"surface,omitempty"`
}

// nodeConfig is Status.config (contract 0.6.0): a [NodeConfigView] on
// the wire.
type nodeConfig struct {
	Source        string            `json:"source"`
	SourceNote    string            `json:"source_note,omitempty"`
	Label         string            `json:"label,omitempty"`
	Listen        string            `json:"listen"`
	Discriminator uint16            `json:"discriminator"`
	VendorID      datatype.VendorID `json:"vendor_id"`
	VendorName    string            `json:"vendor_name,omitempty"`
	ProductID     uint16            `json:"product_id"`
	ProductName   string            `json:"product_name,omitempty"`
	Store         string            `json:"store,omitempty"`
}

// surfaceSummary is the head of the node's surface.Report and the counts
// a reader needs to know whether to look further. Profiles and Extensions
// are lists, empty rather than null.
type surfaceSummary struct {
	Level         string             `json:"level"`
	LevelOrigin   surfaceLevelOrigin `json:"level_origin"`
	Profiles      []string           `json:"profiles"`
	Extensions    []string           `json:"extensions"`
	Assembled     bool               `json:"assembled"`
	WithheldCount int                `json:"withheld_count"`
	WarningCount  int                `json:"warning_count"`
	ChangedCount  int                `json:"changed_count"`
}

// surfaceLevelOrigin is a surface.LevelOrigin in the form the surface
// report's JSON gives it (go-fabric surface/profile.go wireLevelOrigin):
// {"kind", "profiles"}, the profiles left out unless the kind is
// "profile", so the status and GET /node/surface carry one shape.
type surfaceLevelOrigin struct {
	Kind     surface.LevelOriginKind `json:"kind"`
	Profiles []string                `json:"profiles,omitempty"`
}

// summariseSurface reads the summary from a report. A profile warning is
// a Warn decision: a controller profile's policy keeps an element a warn
// rule matches — or a remove rule below Reproduced — with surface.Warn
// (go-fabric surface/profile.go:259-273 at v0.18.0, profilePolicy.Judge), and
// the verdict, not the reason's text, is what a reader counts
// (surface/policy.go:25-30 at v0.18.0).
func summariseSurface(r *surface.Report) *surfaceSummary {
	out := &surfaceSummary{
		Level:         string(r.Level),
		LevelOrigin:   surfaceLevelOrigin{Kind: r.LevelOrigin.Kind, Profiles: r.LevelOrigin.Profiles},
		Profiles:      append([]string{}, r.Profiles...),
		Extensions:    append([]string{}, r.Extensions...),
		Assembled:     r.Assembled,
		WithheldCount: len(r.Withheld),
		ChangedCount:  len(r.Changed),
	}
	for i := range r.Decisions {
		if r.Decisions[i].Verdict == surface.Warn {
			out.WarningCount++
		}
	}
	return out
}

// attestationErrorNonAdmin is attestation_error for a request without admin
// rights.
const attestationErrorNonAdmin = "The node's attestation files did not load."

// status serves GET /node/status. A host without a node is answered with
// 200 and enabled false, not 503: the status is what tells a page the
// family is off (loom matter_exposures.go:363-372 at b40b289a).
func (h *handler) status(w http.ResponseWriter, r *http.Request) {
	res := statusResponse{Exposure: h.exposure != nil, NodeRegistry: h.registry != nil, Erase: h.eraseFn() != nil, IssueURL: h.issueURL, UIVersion: h.uiVersion}
	admin := h.requestAdmin(r)
	res.CSRFToken, res.Admin, res.AdminSecret = h.statusAuth(admin)
	if c := h.config.Load(); c != nil {
		res.Config = &nodeConfig{
			Source: c.Source, SourceNote: c.SourceNote, Label: c.Label, Listen: c.Listen,
			Discriminator: c.Discriminator, VendorID: c.VendorID, VendorName: c.VendorName,
			ProductID: c.ProductID, ProductName: c.ProductName,
		}
		if admin {
			res.Config.Store = c.Store
		}
	}
	if h.exposure == nil {
		res.ExposureReason = h.exposureReason
	}
	res.ReassembleFailed = admin && h.reassembleFailed.Load()
	if h.warnings != nil {
		// The host's findings are about its configuration, not the node,
		// so a host without a node reports them too.
		res.Warnings = h.warnings(r.Context())
		if res.Warnings == nil {
			res.Warnings = []Warning{}
		}
		res.Warnings = slices.Clone(res.Warnings)
		for i := range res.Warnings {
			if w := &res.Warnings[i]; !w.Since.IsZero() {
				w.Since = byTheClock(w.Since)
			}
		}
		if !admin {
			// Without admin rights the codes only.
			reduced := make([]Warning, len(res.Warnings))
			for i, w := range res.Warnings {
				reduced[i] = Warning{Code: w.Code}
			}
			res.Warnings = reduced
		}
	}
	if h.counters != nil {
		// The host's counters, like its findings, are the host's: a host
		// without a node reports them too.
		res.Counters = h.counters(r.Context())
		if res.Counters == nil {
			res.Counters = []Counter{}
		}
	}
	if h.hostSecrets != nil && h.gated() && admin {
		// The host's secrets, like its counters, are the host's: a host
		// without a node reports them too. Only an admin's request in host
		// mode or with the host's admin secret asks the hook at all (issues
		// 100, 102): in token mode with a drawn token this route hands the
		// token to every reader (csrf_token), so it is no gate for a
		// long-lived secret — the onboarding codes' rule (onboardingServed,
		// contract 0.13.0).
		res.HostSecrets = h.hostSecrets(r.Context())
		if res.HostSecrets == nil {
			res.HostSecrets = []HostSecret{}
		}
	}
	var pending NodePending
	res.State, pending = runStateOf(h.node)
	if h.node == nil {
		writeJSON(w, res)
		return
	}
	res.Enabled = true
	if res.State == runStatePending {
		// A pending node has nothing to read; the page shows the reason
		// and reads again when the node starts (NodeSwitch).
		res.PendingSince = pendingSince(pending)
		if admin {
			// The host's text is a start's error in most hosts and names files
			// and addresses; the report routes are an administrator's as well.
			res.PendingReason = pending.Reason
			if reportIDPattern.MatchString(pending.ReportID) {
				res.PendingReport = pending.ReportID
			}
		}
		writeJSON(w, res)
		return
	}
	if err := h.node.attestationError(); err != nil {
		// The loader's text names files: an administrator's only.
		res.AttestationError = attestationErrorNonAdmin
		if admin {
			res.AttestationError = err.Error()
		}
	}
	boot := uint8(h.node.bootReason())
	res.BootReason = &boot
	res.ListenAddr = h.node.localAddr()
	res.Listening = res.ListenAddr != ""
	if healthy, note, ok := h.node.health(); ok {
		res.Healthy = &healthy
		res.HealthNote = note
	}
	res.EndpointCount = len(h.node.topology().Devices)
	rep := h.node.surface()
	res.Surface = summariseSurface(&rep)
	res.Advertising = h.node.advertising()
	win := h.node.window()
	res.WindowOpen = win.Open
	res.WindowKind = windowKind(win.Kind)
	if win.Open {
		res.WindowDuration = durationSeconds(win.Timeout)
		if !win.Deadline.IsZero() {
			res.WindowDeadline = win.Deadline.UTC().Format(time.RFC3339)
		}
	}
	res.WindowRemaining = remainingSeconds(win, h.node.now())
	fabrics, err := h.node.fabrics(r.Context())
	if err == nil {
		res.FabricCount = ptr(len(fabrics))
	}
	// fabric_count is then absent; the log says why, once per failure, not per
	// request: the route is open.
	h.logFabricsState(r.Context(), err)
	if h.exposure != nil {
		if n, err := h.enabledCount(r.Context()); err == nil {
			res.EnabledCount = &n
		}
	}
	writeJSON(w, res)
}

// runState is Status.state and NodeSummary.state (contract 0.23.0).
type runState string

const (
	runStateDisabled runState = "disabled"
	runStatePending  runState = "pending"
	runStateRunning  runState = "running"
)

// runStateOf is the state of a node served on p — disabled without one,
// pending while p is a pending NodeSwitch, running otherwise — and the
// pending reason and since, read once, so one answer never mixes two
// states of a switch that moves meanwhile.
func runStateOf(p nodePort) (runState, NodePending) {
	if p == nil {
		return runStateDisabled, NodePending{}
	}
	if pending, ok := pendingOf(p); ok {
		return runStatePending, pending
	}
	return runStateRunning, NodePending{}
}

// pendingSince is p.Since on the wire, RFC 3339 in UTC.
func pendingSince(p NodePending) string { return byTheClock(p.Since).UTC().Format(time.RFC3339) }

// byTheClock is t by the system's clock as it is set now: a host that starts
// before its clock was set took t by the wrong one. A time without a monotonic
// reading stays as it is, and so does one the clock still agrees with, so that
// two answers name the same instant.
func byTheClock(t time.Time) time.Time {
	now := time.Now()
	by := now.Add(-now.Sub(t)).Round(0)
	if by.Sub(t.Round(0)).Abs() < time.Second {
		return t
	}
	return by
}

// remainingSeconds is the whole seconds from now until win's timer closes
// it, rounded up, at least 0; nil while no window is open or without a
// deadline.
func remainingSeconds(win node.WindowSnapshot, now time.Time) *int {
	if !win.Open || win.Deadline.IsZero() {
		return nil
	}
	d := win.Deadline.Sub(now)
	if d <= 0 {
		return ptr(0)
	}
	return ptr(int((d + time.Second - 1) / time.Second))
}

// fabricResponse is one entry of GET /node/fabrics. Mirrors loom's
// MatterFabricResponse (internal/north/rest/handlers/matter.go:234-256 at
// b40b289a): a JSON number carries 53 bits, so the 64-bit ids travel exactly
// as 16-digit uppercase hex, and the numeric fields are informational only.
type fabricResponse struct {
	FabricIndex   datatype.FabricIndex `json:"fabric_index"`
	FabricID      datatype.FabricID    `json:"fabric_id"`
	FabricIDHex   string               `json:"fabric_id_hex"`
	NodeID        datatype.NodeID      `json:"node_id"`
	NodeIDHex     string               `json:"node_id_hex"`
	VendorID      datatype.VendorID    `json:"vendor_id"`
	VendorName    string               `json:"vendor_name"`
	Label         string               `json:"label,omitempty"`
	CompressedID  string               `json:"compressed_id"`
	RootPublicKey string               `json:"root_public_key"`
}

type fabricList struct {
	Fabrics []fabricResponse `json:"fabrics"`
}

// fabrics serves GET /node/fabrics. Mirrors loom matter.go:266-296 at b40b289a
// (MatterFabrics) on node.FabricInfos.
func (h *handler) fabrics(w http.ResponseWriter, r *http.Request) {
	if !h.nodeServes(w, r) {
		return
	}
	infos, err := h.node.fabrics(r.Context())
	if err != nil {
		h.serverError(w, r, "Failed to list fabrics", err)
		return
	}
	out := make([]fabricResponse, 0, len(infos))
	for _, f := range infos {
		out = append(out, fabricResponse{
			FabricIndex:   f.FabricIndex,
			FabricID:      f.FabricID,
			FabricIDHex:   hex64(f.FabricID),
			NodeID:        f.NodeID,
			NodeIDHex:     hex64(f.NodeID),
			VendorID:      f.VendorID,
			VendorName:    eligibility.VendorName(f.VendorID),
			Label:         f.Label,
			CompressedID:  hex.EncodeToString(f.CompressedFabricID[:]),
			RootPublicKey: hex.EncodeToString(f.RootPublicKey),
		})
	}
	writeJSON(w, fabricList{Fabrics: out})
}

// removeFabric serves DELETE /node/fabrics/{index}: node.RemoveFabric is
// the RemoveFabric command's own path (the fabric's rows, sessions,
// subscriptions and records go). Mirrors loom matter_exposures.go:383-410 at
// b40b289a (MatterFabricRevoke).
func (h *handler) removeFabric(w http.ResponseWriter, r *http.Request) {
	if !h.nodeServes(w, r) {
		return
	}
	v, err := strconv.ParseUint(r.PathValue("index"), 10, 8)
	idx := datatype.FabricIndex(v)
	if err != nil || idx == 0 || idx == 255 {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Invalid fabric index", "fabric_index must be 1..254")
		return
	}
	infos, err := h.node.fabrics(r.Context())
	if err != nil {
		h.serverError(w, r, "Failed to list fabrics", err)
		return
	}
	if !slices.ContainsFunc(infos, func(f node.FabricInfo) bool { return f.FabricIndex == idx }) {
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such fabric", fmt.Sprintf("the node has no fabric %d", idx))
		return
	}
	if err := finishErr(r.Context(), h, func(ctx context.Context) error { return h.node.removeFabric(ctx, idx) }); err != nil {
		if errors.Is(err, node.ErrFabricNotFound) {
			// Removed meanwhile, by another admin or the controller itself.
			writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such fabric", fmt.Sprintf("the node has no fabric %d", idx))
			return
		}
		h.detachedError(w, r, "Failed to remove fabric", err)
		return
	}
	// fabric_removed reaches the stream through the node's observer.
	h.log.InfoContext(r.Context(), "fabricui.fabric.removed", slog.Int("fabric_index", int(idx)))
	w.WriteHeader(http.StatusNoContent)
}

// maintenanceReassemble serves POST /node/maintenance/reassemble: it
// rebuilds the endpoints from the host's current selection without
// touching a pairing. Mirrors loom matter_maintenance.go:27-48 at b40b289a
// (MatterForceSync).
func (h *handler) maintenanceReassemble(w http.ResponseWriter, r *http.Request) {
	reassemble := h.reassembleFn()
	if reassemble == nil {
		unready(w, r, "Reassembly not available", "the host wires no Options.Reassemble")
		return
	}
	if _, err := alone(r.Context(), h, func(ctx context.Context) (struct{}, error) { return struct{}{}, reassemble(ctx) }); err != nil {
		// A silent success would tell the operator the list is correct
		// now, which is the one thing they came to check.
		h.detachedError(w, r, "Failed to reassemble the endpoints", err)
		return
	}
	h.reassembleFailed.Store(false)
	h.publish(context.WithoutCancel(r.Context()), Event{Type: EventEndpointsChanged, Data: struct{}{}})
	w.WriteHeader(http.StatusNoContent)
}

// factoryResetConfirmation is the word the body has to carry. It names the
// action rather than agreeing with it, so a client replaying a generic
// {"confirm":"yes"} cannot unpair a house (loom matter_maintenance.go:54-57
// at b40b289a).
const factoryResetConfirmation = "remove-all-fabrics"

// factoryResetRequest and eraseRequest are the bodies that confirm the two.
type (
	factoryResetRequest struct {
		Confirm string `json:"confirm"`
	}
	eraseRequest struct {
		Confirm string `json:"confirm"`
	}
)

// resetRounds is how often the reset lists the fabrics and removes what it
// finds, this module's judgement: one round is the whole work, a second takes
// a fabric whose commissioning ended meanwhile, and a node that still gains
// one in the third is not reset.
const resetRounds = 3

// factoryReset serves POST /node/maintenance/factory-reset: every fabric
// is removed and each controller has to commission the node again, on the
// node's own code (removeEveryFabric). The written confirmation is part of
// the contract. go-fabric's Node.FactoryReset is not the call here: it stops
// the node and erases its store, which is the erase route (eraseNode); this
// one leaves the node running. Mirrors loom
// matter_maintenance.go:67-116 at b40b289a (MatterFactoryReset).
func (h *handler) factoryReset(w http.ResponseWriter, r *http.Request) {
	if !h.nodeServes(w, r) {
		return
	}
	var body factoryResetRequest
	if err := decodeJSON(w, r, &body); err != nil {
		badBody(w, r, err)
		return
	}
	if body.Confirm != factoryResetConfirmation {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Factory reset not confirmed",
			`send {"confirm":"`+factoryResetConfirmation+`"} — this removes every fabric `+
				`and each paired controller has to commission the node again`)
		return
	}
	// Once started, the reset runs to its end: a client that leaves mid-loop
	// would leave the node paired to some controllers.
	type reset struct {
		removed []datatype.FabricIndex
		of      int
	}
	res, err := finish(r.Context(), h, func(ctx context.Context) (reset, error) {
		removed, of, err := h.removeEveryFabric(ctx)
		return reset{removed, of}, err
	})
	removed, of := res.removed, res.of
	if err != nil {
		// Reported rather than skipped: a partial reset leaves the
		// node paired to a controller the operator believes removed.
		h.log.WarnContext(r.Context(), "fabricui.factory_reset.partial",
			slog.Int("removed", len(removed)), slog.Int("of", of), slog.Any("fabric_indexes", removed))
		h.detachedError(w, r, fmt.Sprintf("Factory reset incomplete: removed %d of %d fabrics", len(removed), of), err)
		return
	}
	h.log.InfoContext(r.Context(), "fabricui.factory_reset.done", slog.Int("removed", len(removed)))
	w.WriteHeader(http.StatusNoContent)
}

// removeEveryFabric removes the node's fabrics until it lists none, at most
// resetRounds times, and reports those removed and how many there were.
//
// Each round starts by closing an open window unless it is the node's own: an
// administrator's window, or one on fresh credentials, outlives the fabrics
// (go-fabric's RemoveFabric leaves it open), and whoever holds its code could
// pair the reset node. Closed before the fabrics go, it also leaves room for
// the node's own window, which the node opens with its last fabric gone. What
// a close does not end is a commissioning already past its passcode
// ([node.Node.CloseWindow]); the next round's list takes the fabric it added.
func (h *handler) removeEveryFabric(ctx context.Context) (removed []datatype.FabricIndex, of int, err error) {
	for round := 0; ; round++ {
		if win := h.node.window(); win.Open && win.Kind != node.WindowOwn {
			if err := h.node.closeWindow(ctx); err != nil {
				return removed, of, fmt.Errorf("close the commissioning window: %w", err)
			}
		}
		infos, err := h.node.fabrics(ctx)
		if err != nil {
			return removed, of, fmt.Errorf("list the fabrics: %w", err)
		}
		of = len(removed) + len(infos)
		if len(infos) == 0 {
			return removed, of, nil
		}
		if round == resetRounds {
			return removed, of, fmt.Errorf("the node gained a fabric in each of %d rounds", resetRounds)
		}
		for _, f := range infos {
			// go-fabric's RemoveFabric takes a fabric out whether or not ctx has
			// ended (node/node.go:2219-2221 at v0.52.0).
			if err := ctx.Err(); err != nil {
				return removed, of, err
			}
			err := h.node.removeFabric(ctx, f.FabricIndex)
			if errors.Is(err, node.ErrFabricNotFound) {
				// Removed meanwhile by its controller: gone, as the reset wants;
				// go-fabric's own FactoryReset passes over it too
				// (node/factory_reset.go:79 at v0.51.0).
				continue
			}
			if err != nil {
				return removed, of, fmt.Errorf("remove fabric %d: %w", f.FabricIndex, err)
			}
			removed = append(removed, f.FabricIndex)
		}
	}
}

// eraseConfirmation is the word the body of POST /node/maintenance/erase
// has to carry: it names the action, as factoryResetConfirmation does.
const eraseConfirmation = "erase-node"

// eraseNode serves POST /node/maintenance/erase (contract 0.7.0): the
// host's erase — go-fabric's Node.FactoryReset, which removes every
// fabric, stops the node and erases its store and endpoint records
// (node/factory_reset.go:20-45 at v0.18.0), and the host's way back to a
// node. 501 when the host wires none: the capability is the host's, as
// GET /controller/topology answers 501 without a graph.
func (h *handler) eraseNode(w http.ResponseWriter, r *http.Request) {
	if !h.nodeServes(w, r) {
		return
	}
	erase := h.eraseFn()
	if erase == nil {
		writeProblem(w, r, http.StatusNotImplemented, codeNotImplemented, "Erase not available", "the host wires no Erase")
		return
	}
	var body eraseRequest
	if err := decodeJSON(w, r, &body); err != nil {
		badBody(w, r, err)
		return
	}
	if body.Confirm != eraseConfirmation {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, "Erase not confirmed",
			`send {"confirm":"`+eraseConfirmation+`"} — this erases the node's fabrics, store and endpoint records `+
				`and ends the node; every paired controller has to commission it again`)
		return
	}
	// As the factory reset: a client that leaves does not stop the host's erase
	// half-way.
	if err := finishErr(r.Context(), h, erase); err != nil {
		h.detachedError(w, r, "Failed to erase the node", err)
		return
	}
	h.log.InfoContext(r.Context(), "fabricui.erase.done")
	w.WriteHeader(http.StatusNoContent)
}

// hex64 is a 64-bit id as the 16-digit uppercase hex controllers and
// chip-tool print.
func hex64[T ~uint64](v T) string { return fmt.Sprintf("%016X", v) }

// eventWindow is the since and limit of an event route (contract
// EventSince, EventLimit): since absent is 0, limit absent is
// defaultEventLimit and at most maxEventLimit.
const (
	defaultEventLimit = 100
	maxEventLimit     = 1000
)

func eventWindow(sinceQ, limitQ *int) (since datatype.EventNumber, limit int, err error) {
	if sinceQ != nil {
		if *sinceQ < 0 {
			return 0, 0, badRequest("since: %d is not an event number", *sinceQ)
		}
		since = datatype.EventNumber(*sinceQ)
	}
	limit = defaultEventLimit
	if limitQ != nil {
		if *limitQ < 1 || *limitQ > maxEventLimit {
			return 0, 0, badRequest("limit: %d is not within 1..%d", *limitQ, maxEventLimit)
		}
		limit = *limitQ
	}
	return since, limit, nil
}

// eventRecords is the contract's EventRecordList of the port's records.
func eventRecords(in []EventRecord) api.EventRecordList {
	out := api.EventRecordList{Events: make([]api.EventRecord, 0, len(in))}
	for i := range in {
		e := &in[i]
		r := api.EventRecord{
			Number: int64(e.Number), NumberStr: ptr(strconv.FormatUint(uint64(e.Number), 10)), Priority: api.EventRecordPriority(e.Priority), Endpoint: int(e.Endpoint), //nolint:gosec // an event number fits int64
			ClusterHex: hexID(e.Cluster), EventHex: hexID(e.Event), Name: optString(e.Name),
		}
		if e.EpochMS != nil {
			r.EpochMs = ptr(*e.EpochMS)
		}
		if e.Data != nil {
			r.Data = ptr(e.Data)
		}
		out.Events = append(out.Events, r)
	}
	return out
}

// queryInt is an optional integer query parameter; nil when absent.
func queryInt(r *http.Request, name string) (*int, error) {
	s := r.URL.Query().Get(name)
	if s == "" {
		return nil, nil //nolint:nilnil // absent is no value and no error
	}
	v, err := strconv.Atoi(s)
	if err != nil {
		return nil, badRequest("%s: %q is not an integer", name, s)
	}
	return &v, nil
}

// pathEndpoint is the {ep} path value as an endpoint number.
func pathEndpoint(r *http.Request) (datatype.EndpointNumber, error) {
	v, err := strconv.ParseUint(r.PathValue("ep"), 10, 16)
	if err != nil || v == endpointWildcard {
		return 0, badRequest("ep: %q is not an endpoint number (0 to 65534)", r.PathValue("ep"))
	}
	return datatype.EndpointNumber(v), nil
}

// writeAPIError answers a node route's error: an apiProblem as it says,
// ErrEndpointNotFound 404, node.ErrNotStarted 503, anything else 500.
func (h *handler) writeAPIError(w http.ResponseWriter, r *http.Request, title string, err error) {
	var p *apiProblem
	switch {
	case errors.As(err, &p):
		writeProblem(w, r, p.status, p.code, p.title, p.detail)
	case errors.Is(err, ErrEndpointNotFound):
		writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such endpoint", err.Error())
	case errors.Is(err, node.ErrNotStarted):
		unready(w, r, "Node not started", err.Error())
	default:
		h.serverError(w, r, title, err)
	}
}

// nodeEndpoint serves GET /node/endpoints/{ep}: one endpoint the node
// serves with its values (readEndpointDetail) and the surface report's
// decisions on it — the root's under the key "", the Aggregator's under
// node.AggregatorSurfaceKey, a bridged endpoint's under its stable key
// (go-fabric node/surface.go:33-36 at 894adbcd).
func (h *handler) nodeEndpoint(w http.ResponseWriter, r *http.Request) {
	if !h.nodeServes(w, r) {
		return
	}
	ep, err := pathEndpoint(r)
	if err != nil {
		h.writeAPIError(w, r, "", err)
		return
	}
	d, err := h.node.endpointDetail(r.Context(), ep)
	if err != nil {
		h.writeAPIError(w, r, "Failed to read the endpoint", err)
		return
	}
	out := endpointDetail(d)
	out.Scope = optString(d.Scope)
	decisions, err := h.decisionsOf(surfaceKeyOf(h.node.topology(), ep))
	if err != nil {
		h.serverError(w, r, "Failed to encode the surface report", err)
		return
	}
	out.Decisions = &decisions
	writeJSON(w, out)
}

// surfaceKeyOf is the key endpoint ep has in the node's surface report;
// ok false for an endpoint the report keys by no name of the topology.
func surfaceKeyOf(topo node.BridgeTopology, ep datatype.EndpointNumber) (key string, ok bool) {
	switch ep {
	case 0:
		return "", true
	case topo.Aggregator:
		return node.AggregatorSurfaceKey, true
	}
	if dev := findDevice(topo, ep); dev != nil && dev.Key != nil {
		return dev.Key.String(), true
	}
	return "", false
}

// decisionsOf are the surface report's decisions on the endpoint keyed
// key, in the report's encoding (surface.Report.MarshalJSON); none when ok
// is false.
func (h *handler) decisionsOf(key string, ok bool) ([]api.SurfaceDecision, error) {
	out := []api.SurfaceDecision{}
	if !ok {
		return out, nil
	}
	b, err := json.Marshal(h.node.surface())
	if err != nil {
		return nil, err
	}
	var rep struct {
		Decisions []api.SurfaceDecision `json:"decisions"`
	}
	if err := json.Unmarshal(b, &rep); err != nil {
		return nil, err
	}
	for i := range rep.Decisions {
		if rep.Decisions[i].Endpoint == key {
			out = append(out, rep.Decisions[i])
		}
	}
	return out, nil
}

// nodeEndpointEvents serves GET /node/endpoints/{ep}/events: the node's
// event log filtered to the endpoint (Node.Events, go-fabric
// node/served.go:159-184 at 894adbcd), oldest first.
func (h *handler) nodeEndpointEvents(w http.ResponseWriter, r *http.Request) {
	if !h.nodeServes(w, r) {
		return
	}
	ep, err := pathEndpoint(r)
	if err != nil {
		h.writeAPIError(w, r, "", err)
		return
	}
	since, err := queryInt(r, "since")
	if err != nil {
		h.writeAPIError(w, r, "", err)
		return
	}
	limit, err := queryInt(r, "limit")
	if err != nil {
		h.writeAPIError(w, r, "", err)
		return
	}
	s, l, err := eventWindow(since, limit)
	if err == nil {
		s, err = eventSince(s, queryString(r, "since_str"))
	}
	if err != nil {
		h.writeAPIError(w, r, "", err)
		return
	}
	writeJSON(w, eventRecords(h.node.eventLog(node.EventQuery{Endpoint: &ep, MinNumber: s, Limit: l})))
}

// endpointWildcard is the endpoint number go-fabric's event log reads as any
// endpoint (im/eventlog.go:443 at v0.22.2); the contract's EndpointNumber ends
// below it (0.10.0).
const endpointWildcard = 0xFFFF

// queryString is an optional query parameter; nil when absent.
func queryString(r *http.Request, name string) *string {
	q := r.URL.Query()
	if !q.Has(name) {
		return nil
	}
	v := q.Get(name)
	return &v
}

// eventSince is since, or since_str when present (contract 0.10.0,
// EventSinceStr): the event number in decimal, exact beyond 2^53.
func eventSince(since datatype.EventNumber, sinceStr *string) (datatype.EventNumber, error) {
	if sinceStr == nil {
		return since, nil
	}
	s := *sinceStr
	if s == "" || len(s) > 20 || (len(s) > 1 && s[0] == '0') {
		return 0, badRequest("since_str: %q is not an event number", s)
	}
	v, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		return 0, badRequest("since_str: %q is not an event number", s)
	}
	return datatype.EventNumber(v), nil
}

// logFabricsState logs the status's fabric read when its outcome changes:
// a failure, a failure with another text, its end. ctx is the request's:
// an abandoned request leaves the state alone.
func (h *handler) logFabricsState(ctx context.Context, err error) {
	if ctx.Err() != nil && (errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)) {
		// The request was abandoned, not the node's read failed: no state, no
		// line, as serverError's abandoned rule.
		return
	}
	text := ""
	if err != nil {
		text = err.Error()
	}
	h.logMu.Lock()
	last := h.fabricsErr
	h.fabricsErr = text
	h.logMu.Unlock()
	switch {
	case text == last:
	case text != "":
		h.log.WarnContext(ctx, "fabricui.status.fabrics_failed", slog.String("error", text))
	default:
		h.log.InfoContext(ctx, "fabricui.status.fabrics_recovered")
	}
}

// windowKind is the contract's name of go-fabric's window kind: its
// "administrator-basic" (v0.23.0) as administrator_basic (0.11.0), a kind the
// contract does not name — one a later go-fabric adds, which its String gives
// as "WindowKind(n)" — as other (0.12.0).
func windowKind(k node.WindowKind) string {
	switch k {
	case node.WindowNone, node.WindowOwn, node.WindowBasic, node.WindowEnhanced, node.WindowAdministratorBasic:
		return strings.ReplaceAll(k.String(), "-", "_")
	default:
		return "other"
	}
}

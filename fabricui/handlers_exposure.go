// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"
)

// verdictResponse is an item's eligibility on the wire: the state token of
// contract.EligibilityState.String and the device type's name.
type verdictResponse struct {
	State          string                `json:"state"`
	DeviceType     datatype.DeviceTypeID `json:"device_type"`
	DeviceTypeName string                `json:"device_type_name"`
	Clusters       []datatype.ClusterID  `json:"clusters"`
	Reason         string                `json:"reason"`
}

// itemResponse is one item of GET /node/exposure and of a preview.
type itemResponse struct {
	Key    string            `json:"key"`
	Name   string            `json:"name"`
	Group  string            `json:"group"`
	Fields map[string]string `json:"fields"`
	// Lists travels only when the provider fills it, so a host on Fields
	// alone answers byte for byte as before.
	Lists   map[string][]string `json:"lists,omitempty"`
	Verdict verdictResponse     `json:"verdict"`
	Enabled bool                `json:"enabled"`
	Source  string              `json:"source"`
}

type itemList struct {
	Items []itemResponse `json:"items"`
	// Conditional says that Update.seen is compared (0.31.0).
	Conditional bool `json:"conditional"`
}

// selectionChanged is 409 conflict with the present state of the outdated
// entries (0.31.0).
type selectionChanged struct {
	problem
	Items []itemResponse `json:"items"`
}

// selectionFailed is 500 with what stands all the same (0.31.0).
type selectionFailed struct {
	problem
	Applied     int   `json:"applied"`
	Reassembled *bool `json:"reassembled,omitempty"`
}

// updateList is the body of PUT /node/exposure and POST
// /node/exposure/preview.
type updateList struct {
	Items []Update `json:"items"`
}

// listsOf copies an item's lists for the response: a nil list answers
// [] rather than null, so every entry the page reads is an array.
func listsOf(in map[string][]string) map[string][]string {
	if len(in) == 0 {
		return nil
	}
	out := make(map[string][]string, len(in))
	for k, v := range in {
		out[k] = append([]string{}, v...)
	}
	return out
}

func itemsOf(version *schema.VersionProfile, items []Item) []itemResponse {
	out := make([]itemResponse, 0, len(items))
	for i := range items {
		it := &items[i]
		fields := it.Fields
		if fields == nil {
			fields = map[string]string{}
		}
		clusters := append([]datatype.ClusterID{}, it.Verdict.Clusters...)
		out = append(out, itemResponse{
			Key: it.Key, Name: it.Name, Group: it.Group, Fields: fields, Lists: listsOf(it.Lists),
			Verdict: verdictResponse{
				State:          it.Verdict.State.String(),
				DeviceType:     it.Verdict.DeviceType,
				DeviceTypeName: deviceTypeName(version, it.Verdict.DeviceType),
				Clusters:       clusters,
				Reason:         it.Verdict.Reason,
			},
			Enabled: it.Enabled,
			Source:  it.Source,
		})
	}
	return out
}

// nodeVersion is the version the items' device types are named in: the node's,
// for a host without one as for a node that states none (nodeVersion).
func (h *handler) nodeVersion() *schema.VersionProfile {
	if h.node == nil {
		return schema.VersionProfileNearest(0)
	}
	return h.node.version()
}

func exposureUnready(w http.ResponseWriter, r *http.Request) {
	unready(w, r, "Selection not available", "the host serves no selection (Options.Exposure is nil)")
}

// exposureSchema serves GET /node/exposure/schema.
func (h *handler) exposureSchema(w http.ResponseWriter, r *http.Request) {
	if h.exposure == nil {
		exposureUnready(w, r)
		return
	}
	s, err := h.exposure.Schema(r.Context())
	if err != nil {
		h.serverError(w, r, "Failed to read the selection schema", err)
		return
	}
	if s.Columns == nil {
		s.Columns = []Column{}
	}
	if s.Filters == nil {
		s.Filters = []Filter{}
	}
	for i := range s.Filters {
		if s.Filters[i].Options == nil {
			s.Filters[i].Options = []FilterOption{}
		}
	}
	writeJSON(w, s)
}

// exposureList serves GET /node/exposure. Mirrors loom
// internal/north/rest/handlers/matter_exposures.go:86-150 at b40b289a
// (MatterExposable) with the host's merge of candidates and stored rows
// behind the provider.
func (h *handler) exposureList(w http.ResponseWriter, r *http.Request) {
	if h.exposure == nil {
		exposureUnready(w, r)
		return
	}
	items, err := h.exposure.List(r.Context())
	if err != nil {
		h.serverError(w, r, "Failed to list the selection", err)
		return
	}
	writeJSON(w, itemList{Items: itemsOf(h.nodeVersion(), items), Conditional: true})
}

// readUpdates decodes and checks an update list; false when it answered.
func (h *handler) readUpdates(w http.ResponseWriter, r *http.Request) ([]Update, bool) {
	var body updateList
	if err := decodeJSON(w, r, &body); err != nil {
		badBody(w, r, err)
		return nil, false
	}
	for i := range body.Items {
		if body.Items[i].Key == "" {
			writeProblem(w, r, http.StatusBadRequest, codeBadRequest, fmt.Sprintf("Invalid item %d", i), "key is required")
			return nil, false
		}
	}
	return body.Items, true
}

// providerError answers a provider's refusal: 400 for an unknown key or a
// malformed update, 500 (logged) otherwise.
func (h *handler) providerError(w http.ResponseWriter, r *http.Request, title string, err error) {
	if errors.Is(err, ErrUnknownItem) || errors.Is(err, ErrInvalidUpdate) {
		writeProblem(w, r, http.StatusBadRequest, codeBadRequest, title, err.Error())
		return
	}
	if changed, ok := errors.AsType[*ItemsChangedError](err); ok {
		h.selectionChanged(w, r, title, changed)
		return
	}
	h.serverError(w, r, title, err)
}

// selectionChanged answers an outdated batch with its entries as they are.
func (h *handler) selectionChanged(w http.ResponseWriter, r *http.Request, title string, changed *ItemsChangedError) {
	items, err := h.exposure.List(r.Context())
	if err != nil {
		h.serverError(w, r, title, err)
		return
	}
	items = slices.DeleteFunc(slices.Clone(items), func(it Item) bool { return !slices.Contains(changed.Keys, it.Key) })
	writeProblemBody(w, http.StatusConflict, codeConflict, selectionChanged{
		problem: newProblem(r, http.StatusConflict, codeConflict, "The selection changed meanwhile", "nothing was written; items has the present state of the entries that changed"),
		Items:   itemsOf(h.nodeVersion(), items),
	})
}

// exposurePreview serves POST /node/exposure/preview (admin): the verdicts
// the items would carry after the updates, before anything is written.
func (h *handler) exposurePreview(w http.ResponseWriter, r *http.Request) {
	if h.exposure == nil {
		exposureUnready(w, r)
		return
	}
	updates, ok := h.readUpdates(w, r)
	if !ok {
		return
	}
	if len(updates) == 0 {
		writeJSON(w, itemList{Items: []itemResponse{}, Conditional: true})
		return
	}
	err := h.compareSeen(r.Context(), updates)
	var items []Item
	if err == nil {
		items, err = h.exposure.Preview(r.Context(), updates)
	}
	if err != nil {
		h.providerError(w, r, "Failed to preview the selection", err)
		return
	}
	writeJSON(w, itemList{Items: itemsOf(h.nodeVersion(), items), Conditional: true})
}

// compareSeen is an [ItemsChangedError] naming the updates whose item is no
// longer what the page showed.
func (h *handler) compareSeen(ctx context.Context, updates []Update) error {
	if !slices.ContainsFunc(updates, func(u Update) bool { return u.Seen != nil }) {
		return nil
	}
	items, err := h.exposure.List(ctx)
	if err != nil {
		return fmt.Errorf("list the items: %w", err)
	}
	stored := make(map[string]*Item, len(items))
	for i := range items {
		stored[items[i].Key] = &items[i]
	}
	var keys []string
	for i := range updates {
		// A key the host does not list is the provider's to refuse.
		if it := stored[updates[i].Key]; it != nil && updates[i].outdated(it) {
			keys = append(keys, it.Key)
		}
	}
	if keys != nil {
		return &ItemsChangedError{Keys: keys}
	}
	return nil
}

// appliedResponse is the answer of PUT /node/exposure.
type appliedResponse struct {
	Applied int `json:"applied"`
	// Reassembled is false when the rebuild failed: the selection is stored
	// and not in effect (0.10.0); absent without a rebuild.
	Reassembled *bool `json:"reassembled,omitempty"`
}

// exposureApply serves PUT /node/exposure (admin): the host applies the
// updates, the node's endpoints are reassembled so the change takes effect
// before the response, and exposure_changed names the keys. Mirrors loom
// matter_exposures.go:253-311 at b40b289a (MatterExposeBulk): an empty batch
// is 204, a failed reassembly is logged, and the change stays.
func (h *handler) exposureApply(w http.ResponseWriter, r *http.Request) {
	if h.exposure == nil {
		exposureUnready(w, r)
		return
	}
	updates, ok := h.readUpdates(w, r)
	if !ok {
		return
	}
	if len(updates) == 0 {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	// The batch is written to its end, whether or not the client stays: a
	// provider that is not atomic would stop in the middle of it.
	out, err := alone(r.Context(), h, func(ctx context.Context) (appliedResponse, error) {
		if err := h.compareSeen(ctx, updates); err != nil {
			return appliedResponse{}, err
		}
		applied, err := h.exposure.Apply(ctx, updates)
		out := appliedResponse{Applied: applied}
		if err != nil && applied > 0 {
			h.log.WarnContext(ctx, "fabricui.exposure.partial", slog.Int("applied", applied), slog.Int("of", len(updates)))
		}
		if err == nil || applied > 0 {
			// What was stored in part takes effect as a whole batch does; else an
			// item taken out of the selection would stay served until the next
			// rebuild, with a list that says it is off.
			out.Reassembled = h.selectionStored(ctx, updates)
		}
		return out, err
	})
	const title = "Failed to apply the selection"
	switch {
	case err == nil:
	case out.Applied > 0:
		h.log.ErrorContext(r.Context(), title, slog.String("error", err.Error()))
		writeProblemBody(w, http.StatusInternalServerError, codeInternal, selectionFailed{
			problem: newProblem(r, http.StatusInternalServerError, codeInternal, title, ""), Applied: out.Applied, Reassembled: out.Reassembled,
		})
		return
	default:
		h.providerError(w, r, title, err)
		return
	}
	h.log.InfoContext(r.Context(), "fabricui.exposure.applied", slog.Int("applied", out.Applied))
	writeJSON(w, out)
}

// selectionTurn is how long a change waits for the one before it.
const selectionTurn = 30 * time.Second

// errSelectionBusy is 503 for a change that could not begin.
var errSelectionBusy = serviceUnready("The selection is busy", "another change of the selection or a rebuild still runs; nothing was written. Try again in a minute; if it stays so, restart the program that serves this page")

// alone is [finish] for work on the node's selection and endpoints: one at a
// time, so that an update is compared with what the one before it stored, and
// no rebuild runs into another. Its time begins when its turn has come.
func alone[T any](ctx context.Context, h *handler, do func(context.Context) (T, error)) (T, error) {
	var none T
	w, err := h.begin(ctx, 0, stopFinish)
	if err != nil {
		return none, err
	}
	defer w.end()
	return settle(w, func(ctx context.Context) (T, error) {
		turn := time.NewTimer(selectionTurn)
		defer turn.Stop()
		stopped := stopping("nothing was written: the server is stopping")
		select {
		case h.selecting <- struct{}{}:
		case <-h.hostDone:
			return none, stopped
		case <-turn.C:
			return none, errSelectionBusy
		}
		defer func() { <-h.selecting }()
		select {
		case <-h.hostDone:
			return none, stopped
		default:
		}
		w.limit(detachedTimeout, errWorkBound)
		return do(ctx)
	})
}

// selectionStored announces the stored updates and rebuilds the endpoints,
// so the change is in effect; it reports whether the rebuild succeeded, nil
// without one.
func (h *handler) selectionStored(ctx context.Context, updates []Update) (reassembled *bool) {
	h.enabled.drop()
	keys := make([]string, 0, len(updates))
	for i := range updates {
		keys = append(keys, updates[i].Key)
	}
	h.publish(ctx, Event{Type: EventExposureChanged, Data: ExposureEvent{Keys: keys}})
	reassemble := h.reassembleFn()
	if reassemble == nil {
		return nil
	}
	if err := h.rebuild(ctx, reassemble); err != nil {
		h.log.WarnContext(ctx, "fabricui.exposure.reassemble_failed", slog.String("error", err.Error()))
		return ptr(false)
	}
	return ptr(true)
}

// rebuild runs reassemble and says what came of it, on the status and the
// stream. It runs in its turn ([alone]), so the status is the last one's.
func (h *handler) rebuild(ctx context.Context, reassemble func(context.Context) error) error {
	err := reassemble(ctx)
	h.reassembleFailed.Store(err != nil)
	if err == nil {
		h.publish(ctx, Event{Type: EventEndpointsChanged, Data: struct{}{}})
	}
	return err
}

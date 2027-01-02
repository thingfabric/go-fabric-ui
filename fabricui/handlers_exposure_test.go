// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Ported from openccu-loom internal/north/rest/handlers/matter_exposures_test.go
// at b40b289a: the exposable, expose-update and bulk cases, on the
// provider-driven /node/exposure routes. The host-specific cases (the
// five-part key, the kinds, the parameter labeller, the sort order) are
// the provider's now and port to what the handler still decides.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// Ports TestMatterExposable_NilProvider_Returns503.
func TestExposureSchema_NoProvider_Returns503(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	runFixture(t, mux, "node-exposure-schema.503")
}

// Ports TestMatterExposable_NilStore_Returns503.
func TestExposureList_NoProvider_Returns503(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	if rec := do(t, mux, http.MethodGet, "/node/exposure", ""); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("status %d, want 503", rec.Code)
	}
}

func TestExposureSchema_Returns200(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	runFixture(t, mux, "node-exposure-schema.200")
}

// Ports TestMatterCandidateProviderFunc_Nil: a provider's nil lists travel
// as empty lists.
func TestExposureSchema_FillsEmptyLists(t *testing.T) {
	p := newMemoryProvider()
	p.schema = Schema{Filters: []Filter{{Field: "x", Label: "X"}}}
	_, mux := newTestHandler(t, testOptions{exposure: p})
	body := strings.TrimSpace(do(t, mux, http.MethodGet, "/node/exposure/schema", "").Body.String())
	if body != `{"columns":[],"groups":false,"filters":[{"field":"x","label":"X","options":[]}]}` {
		t.Fatalf("schema %s", body)
	}
}

// Multi travels only when set: a v0.1.0 schema answers byte for byte as
// before, and a list-valued column or filter says so.
func TestExposureSchema_MultiIsOptional(t *testing.T) {
	p := newMemoryProvider()
	p.schema = Schema{
		Columns: []Column{{Key: "room", Label: "Room"}, {Key: "labels", Label: "Labels", Filter: true, Multi: true}},
		Filters: []Filter{{Field: "labels", Label: "Labels", Multi: true, Options: []FilterOption{{Value: "a", Label: "A"}}}},
	}
	_, mux := newTestHandler(t, testOptions{exposure: p})
	body := strings.TrimSpace(do(t, mux, http.MethodGet, "/node/exposure/schema", "").Body.String())
	want := `{"columns":[{"key":"room","label":"Room","filter":false},{"key":"labels","label":"Labels","filter":true,"multi":true}],` +
		`"groups":false,"filters":[{"field":"labels","label":"Labels","options":[{"value":"a","label":"A"}],"multi":true}]}`
	if body != want {
		t.Fatalf("schema %s\nwant   %s", body, want)
	}
}

// Ports TestMatterExposable_HappyPath_Returns200_MergesData.
func TestExposureList_Returns200(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	runFixture(t, mux, "node-exposure.200")
}

// Ports TestMatterCandidateProviderFunc_NonNil: an item without fields or
// clusters still carries the objects the page reads.
func TestExposureList_EmptyFieldsAreObjects(t *testing.T) {
	p := newMemoryProvider()
	p.items = []Item{{Key: "k"}}
	_, mux := newTestHandler(t, testOptions{exposure: p})
	body := do(t, mux, http.MethodGet, "/node/exposure", "").Body.String()
	if !strings.Contains(body, `"fields":{}`) || !strings.Contains(body, `"clusters":[]`) || !strings.Contains(body, `"state":"unmappable"`) {
		t.Fatalf("item %s", body)
	}
}

// Ports TestMatterExposable_SortOrder: the order is the provider's.
func TestExposureList_KeepsTheProviderOrder(t *testing.T) {
	p := newMemoryProvider()
	slices.Reverse(p.items)
	_, mux := newTestHandler(t, testOptions{exposure: p})
	var got itemList
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/node/exposure", "").Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	keys := make([]string, 0, len(got.Items))
	for _, it := range got.Items {
		keys = append(keys, it.Key)
	}
	if !slices.Equal(keys, []string{"remote-3", "sensor-2", "lamp-1"}) {
		t.Fatalf("order %v", keys)
	}
}

// Ports TestMatterExposable_ParameterLabel_TitleCasedWhenLabelerIsNil: the
// verdict's device type is named by go-fabric, not by the page.
func TestExposureList_VerdictCarriesTheDeviceTypeName(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	var got itemList
	if err := json.Unmarshal(do(t, mux, http.MethodGet, "/node/exposure", "").Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Items[0].Verdict.DeviceTypeName == "" || got.Items[0].Verdict.DeviceTypeName == "0x0100" {
		t.Fatalf("device type name %q", got.Items[0].Verdict.DeviceTypeName)
	}
	if got.Items[2].Verdict.DeviceTypeName != "" {
		t.Fatalf("an unmappable item names device type %q", got.Items[2].Verdict.DeviceTypeName)
	}
}

// Ports TestMatterExposable_StoreListError_Returns500.
func TestExposureList_ProviderError_Returns500(t *testing.T) {
	p := newMemoryProvider()
	p.listErr = errors.New("db gone")
	_, mux := newTestHandler(t, testOptions{exposure: p})
	if rec := do(t, mux, http.MethodGet, "/node/exposure", ""); rec.Code != http.StatusInternalServerError {
		t.Fatalf("status %d, want 500", rec.Code)
	}
}

// Ports TestMatterExposeUpdate_NilStore_Returns503 and
// TestMatterExposeBulk_NilStore_Returns503.
func TestExposureWrites_NoProvider_Return503(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{})
	for _, route := range [][2]string{{http.MethodPut, "/node/exposure"}, {http.MethodPost, "/node/exposure/preview"}} {
		if rec := do(t, mux, route[0], route[1], `{"items":[],"conditional":true}`); rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("%s %s: status %d, want 503", route[0], route[1], rec.Code)
		}
	}
}

// Ports TestMatterExposeUpdate_BadBody_Returns400.
func TestExposureApply_BadBody_Returns400(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	for _, body := range []string{`{`, `{"items":{}}`, `{"items":[],"extra":1}`} {
		if rec := do(t, mux, http.MethodPut, "/node/exposure", body); rec.Code != http.StatusBadRequest {
			t.Fatalf("body %s: status %d, want 400", body, rec.Code)
		}
	}
}

// Ports TestMatterExposeUpdate_InvalidKey_Returns400.
func TestExposureApply_EmptyKey_Returns400(t *testing.T) {
	p := newMemoryProvider()
	_, mux := newTestHandler(t, testOptions{exposure: p})
	runFixture(t, mux, "node-exposure-apply.400")
	if len(p.applied) != 0 {
		t.Fatal("the provider was asked to apply an invalid batch")
	}
}

// Ports TestMatterExposeBulk_BadItemKey_Returns400: the provider's unknown
// key is the caller's error.
func TestExposureApply_UnknownKey_Returns400(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	rec := do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"nope","enabled":true}]}`)
	if rec.Code != http.StatusBadRequest || !strings.Contains(problemOf(t, rec).Detail, "unknown item") {
		t.Fatalf("got %d %s", rec.Code, rec.Body)
	}
}

// Ports TestMatterExposeBulk_EmptyItems_Returns204.
func TestExposureApply_EmptyBatch_Returns204(t *testing.T) {
	p := newMemoryProvider()
	_, mux := newTestHandler(t, testOptions{exposure: p})
	runFixture(t, mux, "node-exposure-apply.204")
	if len(p.applied) != 0 {
		t.Fatal("an empty batch reached the provider")
	}
}

// Ports TestMatterExposeBulk_HappyPath_Returns200_AppliedCount.
func TestExposureApply_Returns200WithTheAppliedCount(t *testing.T) {
	p := newMemoryProvider()
	_, mux := newTestHandler(t, testOptions{exposure: p})
	runFixture(t, mux, "node-exposure-apply.200")
	items, _ := p.List(context.Background())
	if !items[0].Enabled || items[1].Enabled || items[1].Name != "Hall sensor" {
		t.Fatalf("items after apply %+v", items)
	}
}

// Ports TestMatterExposeUpdate_HappyPath_Returns204_PublishesEvent and
// TestMatterExposeBulk_PublishesOneFramePerAffectedRow: one
// exposure_changed naming every key, then endpoints_changed after the
// reassembly.
func TestExposureApply_PublishesExposureChangedWithEveryKey(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider(), reassemble: func(context.Context) error { return nil }})
	rec := record(h)
	do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true},{"key":"sensor-2","enabled":false}]}`)
	if !slices.Equal(rec.types(), []string{EventExposureChanged, EventEndpointsChanged}) {
		t.Fatalf("events %v", rec.types())
	}
	if ev, ok := rec.events[0].Data.(ExposureEvent); !ok || !slices.Equal(ev.Keys, []string{"lamp-1", "sensor-2"}) {
		t.Fatalf("payload %+v", rec.events[0].Data)
	}
}

// Ports TestRecordMatterAudit_NonNilRecorder: the change takes effect before
// the response — the endpoints are reassembled synchronously.
func TestExposureApply_Reassembles(t *testing.T) {
	calls := 0
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider(), reassemble: func(context.Context) error { calls++; return nil }})
	do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`)
	if calls != 1 {
		t.Fatalf("reassembled %d times, want 1", calls)
	}
}

// Ports TestMatterExposeBulk_StoreError_Returns500: a failed reassembly is
// logged, and the change stays.
func TestExposureApply_ReassembleFailureKeepsTheChange(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider(), reassemble: func(context.Context) error { return errors.New("assembler") }})
	rec := record(h)
	r := do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`)
	if r.Code != http.StatusOK || !strings.Contains(r.Body.String(), `"reassembled":false`) {
		t.Fatalf("status %d %s, want reassembled false", r.Code, r.Body)
	}
	if !slices.Equal(rec.types(), []string{EventExposureChanged}) {
		t.Fatalf("events %v, want exposure_changed only", rec.types())
	}
}

// Ports TestMatterExposeUpdate_StoreError_Returns500.
func TestExposureApply_ProviderError_Returns500(t *testing.T) {
	p := newMemoryProvider()
	p.applyErr = errors.New("disk full")
	_, mux := newTestHandler(t, testOptions{exposure: p})
	rec := do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`)
	if rec.Code != http.StatusInternalServerError || strings.Contains(rec.Body.String(), "disk full") {
		t.Fatalf("got %d %s", rec.Code, rec.Body)
	}
}

func TestExposureApply_IsAdminOnly(t *testing.T) {
	p := newMemoryProvider()
	_, mux := newTestHandler(t, testOptions{exposure: p})
	runFixture(t, mux, "node-exposure-apply.403")
	if len(p.applied) != 0 {
		t.Fatal("a refused request reached the provider")
	}
}

// Ports TestValidateExposureKey_AllKnownKinds: the preview shows the
// verdicts after the change.
func TestExposurePreview_Returns200(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	runFixture(t, mux, "node-exposure-preview.200")
}

// Ports TestValidateExposureKey_UnknownKind.
func TestExposurePreview_UnknownKey_Returns400(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	runFixture(t, mux, "node-exposure-preview.400")
}

// Ports TestValidateExposureKey_EmptyFields: an unmappable item cannot be
// enabled, and the preview says so as 400.
func TestExposurePreview_InvalidUpdate_Returns400(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	rec := do(t, mux, http.MethodPost, "/node/exposure/preview", `{"items":[{"key":"remote-3","enabled":true}]}`)
	if rec.Code != http.StatusBadRequest || !strings.Contains(problemOf(t, rec).Detail, "cannot be exposed") {
		t.Fatalf("got %d %s", rec.Code, rec.Body)
	}
}

func TestExposurePreview_ChangesNothing(t *testing.T) {
	p := newMemoryProvider()
	h, mux := newTestHandler(t, testOptions{exposure: p, reassemble: func(context.Context) error { t.Fatal("a preview reassembled"); return nil }})
	rec := record(h)
	do(t, mux, http.MethodPost, "/node/exposure/preview", `{"items":[{"key":"lamp-1","enabled":true,"name":"Pantry"}]}`)
	items, _ := p.List(context.Background())
	if items[0].Enabled || items[0].Name != "Kitchen lamp" || len(rec.types()) != 0 {
		t.Fatalf("a preview changed state: %+v, events %v", items[0], rec.types())
	}
	if body := do(t, mux, http.MethodPost, "/node/exposure/preview", `{"items":[]}`).Body.String(); strings.TrimSpace(body) != `{"items":[],"conditional":true}` {
		t.Fatalf("empty preview %s", body)
	}
}

// A list value with a comma (issue #10) travels as one entry of lists, beside
// the display string in fields.
func TestExposureList_ListsCarryAValueWithACommaAsOneEntry(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider()})
	body := do(t, mux, http.MethodGet, "/node/exposure", "").Body.String()
	if !strings.Contains(body, `"lists":{"labels":["Evening","Living, dining"]}`) {
		t.Fatalf("lists %s", body)
	}
}

// A host on Fields alone answers as before: no lists key at all; a nil
// list answers [].
func TestExposureList_ListsAreOptional(t *testing.T) {
	p := newMemoryProvider()
	p.items = []Item{
		{Key: "a", Fields: map[string]string{"labels": "x, y"}},
		{Key: "b", Lists: map[string][]string{"labels": nil}},
	}
	_, mux := newTestHandler(t, testOptions{exposure: p})
	var got itemList
	resp := do(t, mux, http.MethodGet, "/node/exposure", "")
	if err := json.Unmarshal(resp.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Items[0].Lists != nil || strings.Count(resp.Body.String(), `"lists"`) != 1 {
		t.Fatalf("a Fields-only item carries lists: %s", resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), `"lists":{"labels":[]}`) {
		t.Fatalf("a nil list is not []: %s", resp.Body.String())
	}
}

// ListValues: Lists wins when the key is present there (an empty list
// included), the comma split of Fields is the deprecated fallback.
func TestItemListValues(t *testing.T) {
	cases := []struct {
		name string
		it   Item
		want []string
	}{
		{"lists", Item{Lists: map[string][]string{"l": {"Living, dining", "", "Evening"}}}, []string{"Living, dining", "Evening"}},
		{"lists win", Item{Fields: map[string]string{"l": "a, b"}, Lists: map[string][]string{"l": {"Living, dining"}}}, []string{"Living, dining"}},
		{"empty list wins", Item{Fields: map[string]string{"l": "a, b"}, Lists: map[string][]string{"l": {}}}, []string{}},
		{"fallback split", Item{Fields: map[string]string{"l": " Kitchen, Evening ,, "}}, []string{"Kitchen", "Evening"}},
		{"other key falls back", Item{Fields: map[string]string{"l": "a"}, Lists: map[string][]string{"m": {"b"}}}, []string{"a"}},
		{"nothing", Item{}, []string{}},
	}
	for _, c := range cases {
		if got := c.it.ListValues("l"); !slices.Equal(got, c.want) || got == nil {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

// The memory provider's filter options for the labels column: the comma
// value is one option, the Fields-only item still splits.
func TestMemoryProvider_LabelOptions(t *testing.T) {
	p := newMemoryProvider()
	seen := map[string]bool{}
	for i := range p.items {
		for _, v := range p.items[i].ListValues("labels") {
			seen[v] = true
		}
	}
	got := slices.Sorted(maps.Keys(seen))
	if want := []string{"Ceiling", "Evening", "Living, dining"}; !slices.Equal(got, want) {
		t.Fatalf("options %q, want %q", got, want)
	}
}

// The change is persisted before the reassembly, so a client that leaves does
// not cancel the reassembly.
func TestExposureApply_ReassembleOutlivesTheRequest(t *testing.T) {
	var ctxErr error
	ran := false
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider(), reassemble: func(ctx context.Context) error {
		ran, ctxErr = true, ctx.Err()
		return ctxErr
	}})
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	req := httptest.NewRequestWithContext(ctx, http.MethodPut, DefaultPrefix+"/node/exposure",
		strings.NewReader(`{"items":[{"key":"lamp-1","enabled":true}]}`))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	if !ran || ctxErr != nil {
		t.Fatalf("reassemble ran %v with context error %v, want a live context", ran, ctxErr)
	}
}

// partialProvider writes one update and fails on the next, as a provider that
// is not atomic may.
type partialProvider struct{ *memoryProvider }

func (p partialProvider) Apply(ctx context.Context, updates []Update) (int, error) {
	n, err := p.memoryProvider.Apply(ctx, updates[:1])
	if err != nil {
		return n, err
	}
	return n, errors.New("store: locked")
}

// What a provider stored before it failed takes effect like a whole batch:
// the endpoints are rebuilt and the change is announced, and the answer still
// is the failure.
func TestExposureApply_APartialBatchTakesEffect(t *testing.T) {
	const body = `{"items":[{"key":"lamp-1","enabled":true},{"key":"sensor-2","enabled":false}]}`
	rebuilt := 0
	h, mux := newTestHandler(t, testOptions{
		exposure:   partialProvider{newMemoryProvider()},
		reassemble: func(context.Context) error { rebuilt++; return nil },
	})
	rec := record(h)
	if r := do(t, mux, http.MethodPut, "/node/exposure", body); r.Code != http.StatusInternalServerError {
		t.Fatalf("%d %s, want 500", r.Code, r.Body)
	}
	if rebuilt != 1 || !slices.Equal(rec.types(), []string{EventExposureChanged, EventEndpointsChanged}) {
		t.Fatalf("rebuilt %d times, events %v", rebuilt, rec.types())
	}
	// A batch of which nothing was stored changes nothing.
	p := newMemoryProvider()
	p.applyErr = errors.New("store: locked")
	h, mux = newTestHandler(t, testOptions{exposure: p, reassemble: func(context.Context) error { rebuilt++; return nil }})
	rec = record(h)
	if r := do(t, mux, http.MethodPut, "/node/exposure", body); r.Code != http.StatusInternalServerError || rebuilt != 1 || len(rec.types()) != 0 {
		t.Fatalf("nothing stored: %d, rebuilt %d times, events %v", r.Code, rebuilt, rec.types())
	}
}

// ctxProvider reports the context Apply ran on.
type ctxProvider struct {
	*memoryProvider
	err *error
}

func (p ctxProvider) Apply(ctx context.Context, updates []Update) (int, error) {
	*p.err = ctx.Err()
	return p.memoryProvider.Apply(ctx, updates)
}

// A client that leaves does not cut the write of its batch short.
func TestExposureApply_OutlivesTheRequest(t *testing.T) {
	ctxErr := errors.New("Apply did not run")
	_, mux := newTestHandler(t, testOptions{exposure: ctxProvider{newMemoryProvider(), &ctxErr}})
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	req := httptest.NewRequestWithContext(ctx, http.MethodPut, DefaultPrefix+"/node/exposure",
		strings.NewReader(`{"items":[{"key":"lamp-1","enabled":true}]}`))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	if ctxErr != nil {
		t.Fatalf("Apply ran on a context that says %v", ctxErr)
	}
}

// A change on top of a state the page did not show is refused with what
// stands; what the user did not touch of it is no conflict, nor is a save
// repeated after its answer was lost.
func TestExposureApply_ComparesWhatThePageSaw(t *testing.T) {
	const seen = `"seen":{"enabled":true,"name":"Hall sensor"}`
	for _, c := range []struct {
		name, meanwhile, update string
		code                    int
	}{
		{"turned off meanwhile, renamed here", `"enabled":false`, `"enabled":true,"name":"Hall",` + seen, http.StatusConflict},
		{"renamed meanwhile, renamed here", `"enabled":true,"name":"Corridor"`, `"enabled":true,"name":"Hall",` + seen, http.StatusConflict},
		{"renamed meanwhile, turned off here", `"enabled":true,"name":"Corridor"`, `"enabled":false,` + seen, http.StatusOK},
		{"turned off by both", `"enabled":false`, `"enabled":false,` + seen, http.StatusOK},
		{"the save once more", `"enabled":false,"name":"Hall"`, `"enabled":false,"name":"Hall",` + seen, http.StatusOK},
		{"a page that sends no seen", `"enabled":false`, `"enabled":true,"name":"Hall"`, http.StatusOK},
	} {
		p := newMemoryProvider()
		_, mux := newTestHandler(t, testOptions{exposure: p})
		put := func(u string) *httptest.ResponseRecorder {
			return do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"sensor-2",`+u+`}]}`)
		}
		if rec := put(c.meanwhile); rec.Code != http.StatusOK {
			t.Fatal(rec.Body)
		}
		before := len(p.applied)
		pre := do(t, mux, http.MethodPost, "/node/exposure/preview", `{"items":[{"key":"sensor-2",`+c.update+`}]}`)
		rec := put(c.update)
		if rec.Code != c.code || pre.Code != c.code || (len(p.applied) > before) != (c.code == http.StatusOK) {
			t.Errorf("%s: %d, preview %d, want %d: %s", c.name, rec.Code, pre.Code, c.code, rec.Body)
		}
	}
	p := newMemoryProvider()
	_, mux := newTestHandler(t, testOptions{exposure: p})
	do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"sensor-2","enabled":false}]}`)
	runFixture(t, mux, "exposure-apply.409")
}

// changedProvider compares under its own lock.
type changedProvider struct{ *memoryProvider }

func (changedProvider) Apply(context.Context, []Update) (int, error) {
	return 0, &ItemsChangedError{Keys: []string{"lamp-1"}}
}

func TestExposureApply_TheProviderMayCompareToo(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{exposure: changedProvider{newMemoryProvider()}})
	rec := do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"items":[{"key":"lamp-1"`) {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
}

// Two saves that saw the same state: the second is compared with what the
// first stored, and their rebuilds do not run into each other.
func TestExposureApply_OneAtATime(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		running, most := 0, 0
		_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider(), reassemble: func(context.Context) error {
			running++
			most = max(most, running)
			time.Sleep(time.Second)
			running--
			return nil
		}})
		codes := make(chan int, 3)
		for _, name := range []string{"Hall", "Corridor"} {
			go func() {
				codes <- do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"sensor-2","enabled":true,"name":"`+name+`","seen":{"enabled":true,"name":"Hall sensor"}}]}`).Code
			}()
		}
		if got := []int{<-codes, <-codes}; got[0]+got[1] != http.StatusOK+http.StatusConflict {
			t.Errorf("answers %v, want one 200 and one 409", got)
		}
		go func() { codes <- do(t, mux, http.MethodPost, "/node/maintenance/reassemble", "").Code }()
		do(t, mux, http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`)
		<-codes
		if most != 1 {
			t.Errorf("%d rebuilds at once", most)
		}
	})
}

// A batch stored in part says how much of it, and whether that is in effect;
// the status says so until a rebuild succeeds, to an administrator.
func TestExposureApply_SaysWhatIsNotInEffect(t *testing.T) {
	rebuild := errors.New("disk full")
	_, mux := newTestHandler(t, testOptions{exposure: partialProvider{newMemoryProvider()}, reassemble: func(context.Context) error { return rebuild }})
	runFixture(t, mux, "exposure-apply.500-partial")
	failed := func() bool {
		return strings.Contains(do(t, mux, http.MethodGet, "/node/status", "").Body.String(), `"reassemble_failed":true`)
	}
	if !failed() {
		t.Error("the status does not say that the stored selection is not in effect")
	}
	if strings.Contains(reqWith(t, mux, http.MethodGet, DefaultPrefix+"/node/status", "", nil).Body.String(), "reassemble_failed") {
		t.Error("the status says it without admin rights")
	}
	rebuild = nil
	if rec := do(t, mux, http.MethodPost, "/node/maintenance/reassemble", ""); rec.Code != http.StatusNoContent || failed() {
		t.Errorf("after a rebuild: %d, still said %v", rec.Code, failed())
	}
}

// The status follows the last rebuild, the maintenance one too, in the order
// they ran.
func TestStatus_FollowsTheLastRebuild(t *testing.T) {
	var rebuild error
	_, mux := newTestHandler(t, testOptions{exposure: newMemoryProvider(), reassemble: func(context.Context) error { return rebuild }})
	for _, c := range []struct {
		method, path, body string
		err                error
	}{
		{http.MethodPut, "/node/exposure", `{"items":[{"key":"lamp-1","enabled":true}]}`, nil},
		{http.MethodPost, "/node/maintenance/reassemble", "", errors.New("disk full")},
		{http.MethodPost, "/node/maintenance/reassemble", "", nil},
	} {
		rebuild = c.err
		rec := do(t, mux, c.method, c.path, c.body)
		if got := strings.Contains(do(t, mux, http.MethodGet, "/node/status", "").Body.String(), `"reassemble_failed":true`); got != (c.err != nil) {
			t.Errorf("%s, rebuild error %v, answered %d: the status says failed %t", c.path, c.err, rec.Code, got)
		}
	}
}

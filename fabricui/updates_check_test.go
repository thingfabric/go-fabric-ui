// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// checkWith is the memory controller's update source with Check
// answering found and err.
type checkWith struct {
	*memoryUpdates
	found []AvailableUpdate
	err   error
}

func (c checkWith) Check(context.Context) ([]AvailableUpdate, error) { return c.found, c.err }

type checkController struct {
	*MemoryController
	found []AvailableUpdate
	err   error
}

func (c checkController) SoftwareUpdates() SoftwareUpdateSource {
	return checkWith{c.updates, c.found, c.err}
}

// A node whose update check failed does not fail the others': the updates
// found are answered 200 with the failed node in errors (contract 0.11.0).
func TestCheckUpdates_APartialFailureListsTheNode(t *testing.T) {
	ctrl := checkController{
		MemoryController: NewMemoryController(),
		found:            []AvailableUpdate{{NodeID: 0x11, VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 3_000_000_000, SoftwareVersionString: "3.0"}},
		err:              UpdateCheckFailures{{NodeID: 0x12, Err: errors.New("image download failed")}},
	}
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: ctrl})
	rec := do(t, mux, http.MethodPost, "/controller/updates/check", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("partial check: %d %s", rec.Code, rec.Body)
	}
	var got api.AvailableUpdateList
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Updates) != 1 || got.Updates[0].NodeIDHex != "0000000000000011" || got.Updates[0].SoftwareVersion != 3_000_000_000 {
		t.Errorf("updates: %+v", got.Updates)
	}
	if got.Errors == nil || len(*got.Errors) != 1 || (*got.Errors)[0].NodeIDHex != "0000000000000012" || (*got.Errors)[0].Error != "image download failed" {
		t.Errorf("errors: %+v", got.Errors)
	}
}

// Without a failure the answer has no errors member.
func TestCheckUpdates_NoFailureNoErrors(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: NewMemoryController()})
	rec := do(t, mux, http.MethodPost, "/controller/updates/check", "")
	var got map[string]json.RawMessage
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if _, ok := got["errors"]; ok {
		t.Errorf("errors present: %s", rec.Body)
	}
}

// A check that fails as a whole is 500, a declared status, also when the
// source names a node's failure (the status guard holds the rest).
func TestCheckUpdates_AWholeFailureIs500(t *testing.T) {
	ctrl := checkController{MemoryController: NewMemoryController(), err: fmt.Errorf("%w: ledger", ErrNodeFailed)}
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: ctrl})
	if rec := do(t, mux, http.MethodPost, "/controller/updates/check", ""); rec.Code != http.StatusInternalServerError {
		t.Errorf("whole failure: %d %s", rec.Code, rec.Body)
	}
}

// GET /controller/updates carries the updates the controller keeps from
// its checks (contract 0.21.0): by node whatever the source's order, with
// the version the node ran, when it was found, and the later failed check
// of its product only where there is one.
func TestListUpdates_AvailableUpdates(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: NewMemoryController()})
	rec := do(t, mux, http.MethodGet, "/controller/updates", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var got api.UpdateQueue
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.AvailableUpdates) != 2 {
		t.Fatalf("available_updates: %+v", got.AvailableUpdates)
	}
	light, sensor := got.AvailableUpdates[0], got.AvailableUpdates[1]
	if light.NodeIDHex != "0000000000000011" || light.SoftwareVersion != 2 || light.SoftwareVersionString != "1.1.0" ||
		light.NodeSoftwareVersion != 1 || !light.CheckedAt.Equal(memoryTime) || light.CheckFailedAt != nil || light.CheckError != nil {
		t.Errorf("light: %+v", light)
	}
	if sensor.NodeIDHex != "0000000000000012" || sensor.SoftwareVersion != 5 || sensor.CheckFailedAt == nil || !sensor.CheckFailedAt.Equal(memoryTime) ||
		sensor.CheckError == nil || *sensor.CheckError != "the ledger did not answer" {
		t.Errorf("sensor: %+v", sensor)
	}
}

// slowCheck is an update source whose check takes a minute unless its context
// ends before.
type slowCheck struct {
	*MemoryController
	calls, cut *atomic.Int32
}

func (c slowCheck) SoftwareUpdates() SoftwareUpdateSource {
	return slowUpdates{c.updates, c}
}

type slowUpdates struct {
	*memoryUpdates
	c slowCheck
}

func (u slowUpdates) Check(ctx context.Context) ([]AvailableUpdate, error) {
	u.c.calls.Add(1)
	select {
	case <-time.After(time.Minute):
		return []AvailableUpdate{{NodeID: 0x11, SoftwareVersion: 2}}, nil
	case <-ctx.Done():
		u.c.cut.Add(1)
		return nil, ctx.Err()
	}
}

// A check runs to its end whoever leaves, one at a time: a second request
// answers with the running one's outcome.
func TestCheckUpdates_RunsOnceAndToItsEnd(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := slowCheck{NewMemoryController(), new(atomic.Int32), new(atomic.Int32)}
		done := make(chan struct{})
		h, mux := newTestHandler(t, testOptions{noNode: true, controller: c})
		h.hostDone = done
		gone, leave := context.WithCancel(t.Context())
		go func() {
			req := httptest.NewRequestWithContext(gone, http.MethodPost, DefaultPrefix+"/controller/updates/check", http.NoBody)
			req.Header.Set(TokenHeader, testToken)
			mux.ServeHTTP(httptest.NewRecorder(), req)
		}()
		time.Sleep(time.Second)
		leave()
		time.Sleep(time.Second)
		rec := do(t, mux, http.MethodPost, "/controller/updates/check", "")
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"software_version":2`) {
			t.Errorf("the joined check: %d %s", rec.Code, rec.Body)
		}
		if c.calls.Load() != 1 || c.cut.Load() != 0 {
			t.Errorf("%d checks, %d cut short, want 1 and none", c.calls.Load(), c.cut.Load())
		}
		time.AfterFunc(time.Second, func() { close(done) })
		if rec := do(t, mux, http.MethodPost, "/controller/updates/check", ""); rec.Code != http.StatusServiceUnavailable || c.cut.Load() != 1 {
			t.Errorf("the check the stop cut short: %d %s", rec.Code, rec.Body)
		}
	})
}

// The queue says since when this process holds an update and how the last one
// failed, until the node is asked again, succeeds or goes.
func TestUpdates_QueuedAtAndFailures(t *testing.T) {
	_, mux, m := controllerHandler(t, nil)
	list := func() (queuedAt *time.Time, failures []api.UpdateFailure) {
		t.Helper()
		var q api.UpdateQueue
		if err := json.Unmarshal(do(t, mux, http.MethodGet, "/controller/updates", "").Body.Bytes(), &q); err != nil || len(q.Queue) != 1 {
			t.Fatalf("queue %+v (%v)", q, err)
		}
		if q.Failures != nil {
			failures = *q.Failures
		}
		return q.Queue[0].QueuedAt, failures
	}
	v := uint32(2)
	tell := func(kind string, set func(*ControllerEvent)) {
		e := ControllerEvent{Type: EventUpdate, Node: 0x11, UpdateKind: kind, UpdateVersion: &v}
		if set != nil {
			set(&e)
		}
		m.publish(t.Context(), e)
	}
	if at, f := list(); at != nil || f != nil {
		t.Fatalf("before any event: %v %v", at, f)
	}
	tell("queued", nil)
	if at, _ := list(); at == nil || time.Since(*at) > time.Minute {
		t.Errorf("queued_at %v", at)
	}
	failed := func() {
		tell("failed", func(e *ControllerEvent) { e.UpdateErr = "not applied" })
	}
	const consent = `{"node_id_hex":"11","vendor_id":65521,"product_id":32769,"target_software_version":2}`
	for what, again := range map[string]func(){
		"queued again": func() { tell("queued", nil) },
		"done":         func() { tell("done", nil) },
		"node removed": func() { m.publish(t.Context(), ControllerEvent{Type: EventNodeRemoved, Node: 0x11}) },
		"consent":      func() { do(t, mux, http.MethodPost, "/controller/updates/consent", consent) },
	} {
		failed()
		if _, f := list(); len(f) != 1 || f[0].NodeIDHex != hex64(datatype.NodeID(0x11)) || f[0].Error != "not applied" || *f[0].TargetSoftwareVersion != 2 {
			t.Errorf("failures %+v", f)
		}
		again()
		if _, f := list(); f != nil {
			t.Errorf("%s: the failure stays: %+v", what, f)
		}
	}
	tell("failed", func(e *ControllerEvent) { e.UpdateErr, e.UpdateCancelled = "cancelled", true })
	if _, f := list(); f != nil {
		t.Errorf("a withdrawn update is listed as failed: %+v", f)
	}
}

// Only a version is withdrawn, and only of a node there is.
func TestWithdrawUpdateConsent(t *testing.T) {
	_, mux, _ := controllerHandler(t, nil)
	const path = "/controller/updates/consent/withdraw"
	for body, want := range map[string]int{
		`{"node_id_hex":"11","target_software_version":0}`:                http.StatusBadRequest,
		`{"node_id_hex":"11","target_software_version":4294967296}`:       http.StatusBadRequest,
		`{"node_id_hex":"99","target_software_version":2}`:                http.StatusNotFound,
		`{"node_id_hex":"11","target_software_version":2,"all":true}`:     http.StatusBadRequest,
		`{"node_id_hex":"11","target_software_version":2}`:                http.StatusNoContent,
		`{"node_id_hex":"0000000000000011","target_software_version":77}`: http.StatusNoContent,
	} {
		if rec := do(t, mux, http.MethodPost, path, body); rec.Code != want {
			t.Errorf("%s: %d %s, want %d", body, rec.Code, rec.Body, want)
		}
	}
	if body := do(t, mux, http.MethodGet, "/controller/updates", "").Body.String(); !strings.Contains(body, `"queue":[]`) {
		t.Errorf("the withdrawn update is still queued: %s", body)
	}
}

// cutController is an update source whose check finds nothing once its context
// has ended, or hears no context at all, and whose updates fail at once.
type cutController struct {
	*MemoryController
	deaf bool
}

func (c cutController) SoftwareUpdates() SoftwareUpdateSource { return cutUpdates{c.updates, c} }

type cutUpdates struct {
	*memoryUpdates
	c cutController
}

func (u cutUpdates) Check(ctx context.Context) ([]AvailableUpdate, error) {
	if u.c.deaf {
		time.Sleep(time.Hour)
	}
	<-ctx.Done()
	return nil, nil
}

func (u cutUpdates) Consent(ctx context.Context, node datatype.NodeID, _ datatype.VendorID, _ uint16, v uint32) error {
	u.c.publish(ctx, ControllerEvent{Type: EventUpdate, Node: node, UpdateKind: "failed", UpdateVersion: &v, UpdateErr: "no space"})
	return nil
}

// A check that was cut short is no answer, whatever the source made of it.
func TestCheckUpdates_CutShortIsNoAnswer(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for _, deaf := range []bool{false, true} {
			_, mux := newTestHandler(t, testOptions{noNode: true, controller: cutController{NewMemoryController(), deaf}})
			start, after := time.Now(), maxUpdateCheck
			if deaf {
				after += stopGrace
			}
			if rec := do(t, mux, http.MethodPost, "/controller/updates/check", ""); rec.Code != http.StatusInternalServerError || time.Since(start) != after {
				t.Errorf("deaf %t, at the bound: %d %s after %v", deaf, rec.Code, rec.Body, time.Since(start))
			}
			h, mux := newTestHandler(t, testOptions{noNode: true, controller: cutController{NewMemoryController(), deaf}})
			done := make(chan struct{})
			h.hostDone = done
			time.AfterFunc(time.Second, func() { close(done) })
			if rec := do(t, mux, http.MethodPost, "/controller/updates/check", ""); rec.Code != http.StatusServiceUnavailable {
				t.Errorf("deaf %t, at the stop: %d %s", deaf, rec.Code, rec.Body)
			}
		}
		time.Sleep(2 * time.Hour)
	})
}

// An update that fails before its consent's route returned stays told.
func TestUpdates_AFailureWithinTheConsent(t *testing.T) {
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: cutController{NewMemoryController(), false}})
	do(t, mux, http.MethodPost, "/controller/updates/consent", `{"node_id_hex":"11","vendor_id":65521,"product_id":32769,"target_software_version":2}`)
	if body := do(t, mux, http.MethodGet, "/controller/updates", "").Body.String(); !strings.Contains(body, "no space") {
		t.Errorf("the failure is gone: %s", body)
	}
}

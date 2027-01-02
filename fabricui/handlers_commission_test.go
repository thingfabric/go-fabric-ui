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
	"reflect"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// pairSource pairs as pair says, in place of the in-memory device's way.
type pairSource struct {
	*MemoryController
	pair func(ctx context.Context, o PairOptions) error
}

func (s *pairSource) Pair(ctx context.Context, code string, o PairOptions) (ControllerNode, error) {
	if err := s.pair(ctx, o); err != nil {
		return nil, err
	}
	o.Progress, o.Transport, o.Committed = nil, nil, nil
	return s.MemoryController.Pair(ctx, code, o)
}

// untilEnded waits for the context, as go-fabric's Pair does before
// CommissioningComplete.
func untilEnded(ctx context.Context, _ PairOptions) error {
	<-ctx.Done()
	return ctx.Err()
}

func commissionRequest(ctx context.Context, id string) *http.Request {
	req := httptest.NewRequestWithContext(ctx, http.MethodPost, DefaultPrefix+"/controller/commission", strings.NewReader(`{"code":"34970112332","commissioning_id":"`+id+`"}`))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set("Content-Type", "application/json")
	return req
}

// commissionAsync sends a commissioning; the channel has its answer.
func commissionAsync(ctx context.Context, mux http.Handler, id string) chan *httptest.ResponseRecorder {
	answer := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, commissionRequest(ctx, id))
		answer <- rec
	}()
	return answer
}

// commissioningAt is where the commissioning stands.
func commissioningAt(t *testing.T, mux http.Handler, id string) commissioningOperation {
	t.Helper()
	rec := do(t, mux, http.MethodGet, "/controller/commission/operations/"+id, "")
	var op commissioningOperation
	if err := json.Unmarshal(rec.Body.Bytes(), &op); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("%s: %d %s", id, rec.Code, rec.Body)
	}
	return op
}

// progressOn is the commissioning_progress events of a recorder.
func progressOn(rec *recorder) []controllerEventData {
	rec.mu.Lock()
	defer rec.mu.Unlock()
	var out []controllerEventData
	for _, e := range rec.events {
		if d, ok := e.Data.(controllerEventData); ok && e.Type == EventCommissioningProgress {
			out = append(out, d)
		}
	}
	return out
}

// A browser that leaves does not end the commissioning, and who asks for it
// afterwards learns how it ended.
func TestCommission_OutlivesItsRequest(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		src := &pairSource{MemoryController: NewMemoryController(), pair: func(ctx context.Context, o PairOptions) error {
			o.Progress(ctx, PairingStep{Number: 2, Sub: 2, Name: "PASE", Phase: "started"})
			o.Progress(ctx, PairingStep{Number: 2, Sub: 2, Name: "PASE", Phase: "succeeded"})
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-release:
				return nil
			}
		}}
		h, mux := newTestHandler(t, testOptions{controller: src})
		events := &recorder{}
		defer h.subscribeController(events.add)()
		ctx, leave := context.WithCancel(t.Context())
		answer := commissionAsync(ctx, mux, "run-00000001")
		synctest.Wait()
		leave()
		synctest.Wait()
		if op := commissioningAt(t, mux, "run-00000001"); op.Phase != "started" || !op.Cancellable || len(op.Steps) != 1 || op.Steps[0].Phase != "succeeded" {
			t.Fatalf("after the browser left: %+v", op)
		}
		if rec := <-commissionAsync(t.Context(), mux, "run-00000001"); rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeConflict {
			t.Errorf("the same id again: %d %s", rec.Code, rec.Body)
		}
		close(release)
		<-answer
		op := commissioningAt(t, mux, "run-00000001")
		if op.Phase != "succeeded" || op.NodeIDHex == nil || op.EndedAt == nil || op.Cancellable {
			t.Errorf("the end: %+v", op)
		}
		got := progressOn(events)
		if len(got) != op.Seq {
			t.Errorf("%d events, seq %d", len(got), op.Seq)
		}
		for i, d := range got {
			if d.Seq == nil || *d.Seq != i+1 || *d.CommissioningID != "run-00000001" {
				t.Errorf("event %d: %s", i, wireOf(d))
			}
		}
	})
}

// A cancel ends a commissioning until the device is asked to join for good;
// from there neither a cancel nor the host's stop does.
func TestCommission_Cancel(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := &pairSource{MemoryController: NewMemoryController(), pair: untilEnded}
		h, mux := newTestHandler(t, testOptions{controller: src})
		events := &recorder{}
		defer h.subscribeController(events.add)()
		answer := commissionAsync(t.Context(), mux, "run-00000001")
		synctest.Wait()
		runFixture(t, mux, "controller-commission-cancel.204")
		rec := <-answer
		if rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeCommissioningCancelled {
			t.Errorf("cancelled: %d %s", rec.Code, rec.Body)
		}
		if got := progressOn(events); *got[len(got)-1].Detail != "cancelled" {
			t.Errorf("the last event %s", wireOf(got[len(got)-1]))
		}
		runFixture(t, mux, "controller-commission-cancel.404")

		src.pair = func(ctx context.Context, o PairOptions) error {
			o.Committed(ctx)
			time.Sleep(time.Minute)
			return ctx.Err()
		}
		h, mux = newTestHandler(t, testOptions{controller: src})
		answer = commissionAsync(t.Context(), mux, "run-00000001")
		synctest.Wait()
		runFixture(t, mux, "controller-commission-cancel.409")
		if rec := <-answer; rec.Code != http.StatusOK {
			t.Errorf("past the point: %d %s", rec.Code, rec.Body)
		}
		_ = h
	})
}

// The host's stop ends a commissioning that can be cancelled at once, and none
// begins after it. One past that point has the grace for the device's answer;
// without it nothing is claimed about the device.
func TestCommission_ServerStops(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		for name, c := range map[string]struct {
			pair func(context.Context, PairOptions) error
			code int
			took time.Duration
		}{
			"before": {untilEnded, http.StatusServiceUnavailable, 0},
			"answered in time": {func(ctx context.Context, o PairOptions) error {
				o.Committed(ctx)
				time.Sleep(stopGrace / 2)
				return ctx.Err()
			}, http.StatusOK, stopGrace / 2},
			"not answered": {func(ctx context.Context, o PairOptions) error {
				o.Committed(ctx)
				time.Sleep(time.Minute)
				return ErrCommissioningUnconfirmed
			}, http.StatusServiceUnavailable, stopGrace},
		} {
			h, mux := newTestHandler(t, testOptions{controller: &pairSource{MemoryController: NewMemoryController(), pair: c.pair}})
			done := make(chan struct{})
			h.hostDone = done
			answer := commissionAsync(t.Context(), mux, "run-00000001")
			synctest.Wait()
			at := time.Now()
			close(done)
			rec := <-answer
			if rec.Code != c.code || time.Since(at) != c.took {
				t.Errorf("%s: %d after %v, want %d after %v: %s", name, rec.Code, time.Since(at), c.code, c.took, rec.Body)
			}
			if c.code == http.StatusServiceUnavailable && !strings.Contains(problemOf(t, rec).Detail, "node list") {
				t.Errorf("%s: %s", name, rec.Body)
			}
			if rec := <-commissionAsync(t.Context(), mux, "run-00000002"); rec.Code != http.StatusServiceUnavailable {
				t.Errorf("%s: one after the stop: %d", name, rec.Code)
			}
			time.Sleep(time.Hour)
		}
	})
}

// A commissioning that outlasts its bounds is ended. The search for a code's
// device has the bound the source names; a source that names none searches
// within the commissioning's.
func TestCommission_Bound(t *testing.T) {
	for _, search := range []time.Duration{0, 3 * time.Minute, 20 * time.Minute} {
		synctest.Test(t, func(t *testing.T) {
			src := &pairSource{MemoryController: NewMemoryController(), pair: func(ctx context.Context, o PairOptions) error {
				if search > 0 {
					o.Search(ctx, search)
				}
				return untilEnded(ctx, o)
			}}
			_, mux := newTestHandler(t, testOptions{controller: src})
			at := time.Now()
			rec := <-commissionAsync(t.Context(), mux, "run-00000001")
			if want := search + defaultCommissionTimeout + commissionGrace; rec.Code != http.StatusBadGateway || time.Since(at) != want {
				t.Errorf("search %v: %d after %v, want 502 after %v: %s", search, rec.Code, time.Since(at), want, rec.Body)
			}
		})
	}
}

// A source that panics leaves no commissioning that counts as running.
func TestCommission_PanicEnds(t *testing.T) {
	h, mux := newTestHandler(t, testOptions{controller: &pairSource{MemoryController: NewMemoryController(), pair: func(context.Context, PairOptions) error { panic("source") }}})
	func() {
		defer func() { _ = recover() }()
		mux.ServeHTTP(httptest.NewRecorder(), commissionRequest(t.Context(), "run-00000001"))
	}()
	if op := commissioningAt(t, mux, "run-00000001"); op.Phase != "failed" || op.EndedAt == nil {
		t.Errorf("%+v", op)
	}
	_ = h
}

// At most maxCommissionings run at once.
func TestCommission_TooMany(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, stop := context.WithCancel(t.Context())
		src := &pairSource{MemoryController: NewMemoryController(), pair: func(context.Context, PairOptions) error { <-ctx.Done(); return ErrNoDevice }}
		_, mux := newTestHandler(t, testOptions{controller: src})
		for i := range maxCommissionings {
			commissionAsync(t.Context(), mux, fmt.Sprintf("run-%d", i))
		}
		synctest.Wait()
		if rec := <-commissionAsync(t.Context(), mux, "one-more"); rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeCommissioningTooMany {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
		stop()
	})
}

// Each way a commissioning can end that a repetition does not mend has its own
// code, its own word on the stream, and its problem in the record.
func TestCommission_Outcomes(t *testing.T) {
	for _, c := range []struct {
		err          error
		status       int
		code, detail string
	}{
		{ErrCommissioningUnconfirmed, http.StatusBadGateway, codeCommissioningUnconfirmed, "unconfirmed"},
		{ErrAlreadyCommissioned, http.StatusConflict, codeAlreadyCommissioned, "already_commissioned"},
		{ErrAlreadyOnFabric, http.StatusConflict, codeAlreadyOnFabric, "already_on_fabric"},
		{ErrConflict, http.StatusConflict, codeConflict, "conflict"},
		{ErrNodeFailed, http.StatusBadGateway, codeNodeError, "node_failed"},
		{context.DeadlineExceeded, http.StatusBadGateway, codeNodeError, "timeout"},
		{&ErrTermsRequired{Version: 3}, http.StatusConflict, codeTermsRequired, "terms_required"},
		{errors.New("store"), http.StatusInternalServerError, codeInternal, "failed"},
	} {
		src := &pairSource{MemoryController: NewMemoryController(), pair: func(context.Context, PairOptions) error { return fmt.Errorf("pair: %w", c.err) }}
		h, mux := newTestHandler(t, testOptions{controller: src})
		events := &recorder{}
		unsubscribe := h.subscribeController(events.add)
		rec := <-commissionAsync(t.Context(), mux, "run-00000001")
		unsubscribe()
		if rec.Code != c.status || problemOf(t, rec).Code != c.code {
			t.Errorf("%v: %d %s", c.err, rec.Code, rec.Body)
		}
		if got := progressOn(events); *got[len(got)-1].Detail != c.detail {
			t.Errorf("%v: %s, want %s", c.err, wireOf(got[len(got)-1]), c.detail)
		}
		// The record keeps what the problem is, not the source's text.
		var want, got map[string]any
		if err := errors.Join(json.Unmarshal(rec.Body.Bytes(), &want), json.Unmarshal(commissioningAt(t, mux, "run-00000001").Problem, &got)); err != nil {
			t.Fatal(err)
		}
		delete(want, "detail")
		delete(want, "instance")
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%v: recorded %v, answered %v", c.err, got, want)
		}
	}
}

func TestCommissionFixtures(t *testing.T) {
	fail := func(err error) http.Handler {
		_, mux := newTestHandler(t, testOptions{controller: &pairSource{MemoryController: NewMemoryController(), pair: func(context.Context, PairOptions) error { return err }}})
		return mux
	}
	runFixture(t, fail(ErrAlreadyCommissioned), "controller-commission.409-already")
	runFixture(t, fail(ErrCommissioningUnconfirmed), "controller-commission.502-unconfirmed")

	// One ended with a warning, one that failed, one that runs.
	synctest.Test(t, func(t *testing.T) {
		src := &pairSource{MemoryController: NewMemoryController()}
		h, mux := newTestHandler(t, testOptions{controller: src})
		at := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
		h.commissionings.now = func() time.Time { at = at.Add(time.Second); return at }
		step := func(ctx context.Context, o PairOptions, name string, number, sub uint8) {
			o.Progress(ctx, PairingStep{Number: number, Sub: sub, Name: name, Phase: "started"})
			o.Progress(ctx, PairingStep{Number: number, Sub: sub, Name: name, Phase: "succeeded"})
		}
		src.pair = func(ctx context.Context, o PairOptions) error {
			o.Transport(ctx, BLEDecision{Reason: BLESkipNoCentral})
			step(ctx, o, "Discovery", 2, 1)
			step(ctx, o, "PASE", 2, 2)
			o.Committed(ctx)
			step(ctx, o, "GeneralCommissioning.Complete", 20, 1)
			o.Warning(ctx, PairNotSaved)
			return nil
		}
		<-commissionAsync(t.Context(), mux, "run-00000002")
		src.pair = func(context.Context, PairOptions) error { return &ErrTermsRequired{Version: 3} }
		<-commissionAsync(t.Context(), mux, "run-00000003")
		src.pair = untilEnded
		ctx := t.Context()
		answer := commissionAsync(ctx, mux, "run-00000004")
		synctest.Wait()
		runFixture(t, mux, "controller-commission-operation.200")
		runFixture(t, mux, "controller-commission-operations.200")
		_ = do(t, mux, http.MethodDelete, "/controller/commission/operations/run-00000004", "")
		<-answer
	})
}

// A device that may have joined is that, also when a cancellation or the bound
// ended the commissioning's context meanwhile.
func TestCommission_UnconfirmedBeforeItsCause(t *testing.T) {
	for _, cancelled := range []bool{true, false} {
		synctest.Test(t, func(t *testing.T) {
			src := &pairSource{MemoryController: NewMemoryController(), pair: func(ctx context.Context, o PairOptions) error {
				if cancelled {
					<-ctx.Done()
				}
				o.Committed(ctx)
				<-ctx.Done()
				return fmt.Errorf("%w: %w", ErrCommissioningUnconfirmed, ctx.Err())
			}}
			_, mux := newTestHandler(t, testOptions{controller: src})
			answer := commissionAsync(t.Context(), mux, "run-00000001")
			synctest.Wait()
			if cancelled {
				do(t, mux, http.MethodDelete, "/controller/commission/operations/run-00000001", "")
			}
			if rec := <-answer; problemOf(t, rec).Code != codeCommissioningUnconfirmed {
				t.Errorf("cancelled %t: %d %s", cancelled, rec.Code, rec.Body)
			}
		})
	}
}

// A device that holds the fabric may be a working node of the list: nobody is
// told to reset it before looking there.
func TestCommission_AlreadyOnFabricMayBeListed(t *testing.T) {
	src := &pairSource{MemoryController: NewMemoryController(), pair: func(context.Context, PairOptions) error { return ErrAlreadyOnFabric }}
	_, mux := newTestHandler(t, testOptions{controller: src})
	const want = "the device holds this controller's fabric already. It may be a node of the list; only when it is not, it needs a factory reset"
	if p := problemOf(t, <-commissionAsync(t.Context(), mux, "run-00000001")); p.Detail != want {
		t.Errorf("detail %q", p.Detail)
	}
}

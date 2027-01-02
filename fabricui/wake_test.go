// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
)

// wakeSource is a controller whose nodes sleep until wake, every id a node. It
// counts what reaches them.
type wakeSource struct {
	*MemoryController

	mu    sync.Mutex
	awake chan struct{}
	// deaf has a wait hear neither its context nor its time.
	deaf bool
	// gap runs when a wait has heard the node and not returned yet.
	gap func()
	// send is what a node does with a request; nil is the in-memory node's.
	send func(ctx context.Context) error
	sent atomic.Int32
}

func newWakeSource() *wakeSource {
	return &wakeSource{MemoryController: NewMemoryController(), awake: make(chan struct{})}
}

func (s *wakeSource) woken() chan struct{} {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.awake
}

// wake has the nodes report awake, sleep begins their sleep again.
func (s *wakeSource) wake() { close(s.woken()) }

func (s *wakeSource) sleep() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.awake = make(chan struct{})
}

func (s *wakeSource) Node(id datatype.NodeID) (ControllerNode, bool) {
	n, ok := s.MemoryController.Node(0x12)
	return wakeNode{n, s, id}, ok
}

func (s *wakeSource) Decommission(ctx context.Context, id datatype.NodeID) error {
	if err := s.reached(ctx); err != nil {
		return err
	}
	return s.MemoryController.Decommission(ctx, id)
}

// reached counts a request that reached a node.
func (s *wakeSource) reached(ctx context.Context) error {
	s.sent.Add(1)
	if s.send != nil {
		return s.send(ctx)
	}
	return nil
}

type wakeNode struct {
	ControllerNode
	src *wakeSource
	id  datatype.NodeID
}

func (n wakeNode) ID() datatype.NodeID { return n.id }

func (n wakeNode) AwaitAwake(ctx context.Context, wait time.Duration) error {
	next, _ := n.Asleep()
	asleep := &NodeAsleepError{Node: n.id, NextCheckIn: next}
	awake := n.src.woken()
	select {
	case <-awake:
		return nil
	default:
		if wait == 0 {
			return asleep
		}
	}
	if n.src.deaf {
		<-awake
		return nil
	}
	select {
	case <-awake:
		if n.src.gap != nil {
			n.src.gap()
		}
		return nil
	case <-time.After(wait):
		return asleep
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (n wakeNode) Write(ctx context.Context, p AttributePath, v any, o WriteOptions) (WriteStatus, error) {
	if err := n.src.reached(ctx); err != nil {
		return WriteStatus{}, err
	}
	return n.ControllerNode.Write(ctx, p, v, o)
}

func (n wakeNode) Invoke(ctx context.Context, p CommandPath, v json.RawMessage, timed time.Duration) (InvokeResult, error) {
	if err := n.src.reached(ctx); err != nil {
		return InvokeResult{}, err
	}
	return n.ControllerNode.Invoke(ctx, p, v, timed)
}

func (n wakeNode) OpenCommissioningWindow(ctx context.Context, d time.Duration) (WindowInfo, error) {
	if err := n.src.reached(ctx); err != nil {
		return WindowInfo{}, err
	}
	return n.ControllerNode.OpenCommissioningWindow(ctx, d)
}

func (n wakeNode) RevokeCommissioningWindow(ctx context.Context) error {
	if err := n.src.reached(ctx); err != nil {
		return err
	}
	return n.ControllerNode.RevokeCommissioningWindow(ctx)
}

func (n wakeNode) Interview(ctx context.Context) error {
	if err := n.src.reached(ctx); err != nil {
		return err
	}
	return n.ControllerNode.Interview(ctx)
}

func (n wakeNode) UnregisterICD(ctx context.Context, force bool) error {
	if err := n.src.reached(ctx); err != nil {
		return err
	}
	return n.ControllerNode.UnregisterICD(ctx, force)
}

const (
	wakeCommand = `{"endpoint":0,"cluster_hex":"3","command_hex":"0","payload":{"identifyTime":5}}`
	wakeRoute   = "/controller/wake/operations/"
)

// waiting sends a request that waits under id; the channel has its answer.
func waiting(ctx context.Context, mux http.Handler, method, path, body, id string) chan *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(ctx, method, DefaultPrefix+path+"?wake_operation="+id, strings.NewReader(body))
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set(RequestHeader, "1")
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	answer := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		answer <- rec
	}()
	return answer
}

func waitingCommand(t *testing.T, mux http.Handler, id string) chan *httptest.ResponseRecorder {
	t.Helper()
	return waiting(t.Context(), mux, http.MethodPost, sleeper+"/commands", wakeCommand, id)
}

func wakeAt(t *testing.T, mux http.Handler, id string) wakeOperation {
	t.Helper()
	rec := do(t, mux, http.MethodGet, wakeRoute+id, "")
	var op wakeOperation
	if err := json.Unmarshal(rec.Body.Bytes(), &op); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("%s: %d %s", id, rec.Code, rec.Body)
	}
	return op
}

func cancelWake(t *testing.T, mux http.Handler, id string) int {
	t.Helper()
	return do(t, mux, http.MethodDelete, wakeRoute+id, "").Code
}

// wakeEvents records every wake_progress of h.
func wakeEvents(t *testing.T, h *handler) *recorder {
	t.Helper()
	r := &recorder{}
	t.Cleanup(h.ctrlHub.Subscribe(func(ctx context.Context, ev Event) {
		if ev.Type == EventWakeProgress {
			r.add(ctx, ev)
		}
	}))
	return r
}

// A request that waits is sent once the node wakes, each of the ten, and its
// operation says what it is for and how it ended.
func TestWake_EveryRequestWaits(t *testing.T) {
	for _, c := range []struct {
		method, path, body, want string
		status                   int
	}{
		{http.MethodPost, "/commands", wakeCommand, `"kind":"invoke","node_id_hex":"0000000000000012","endpoint":0,"cluster_hex":"0x0003","member_hex":"0x0000"`, 200},
		{http.MethodPut, "/attributes", `{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":"Hall"}`, `"kind":"write","node_id_hex":"0000000000000012","endpoint":0,"cluster_hex":"0x0028","member_hex":"0x0005"`, 200},
		{http.MethodPut, "/acl", `{"entries":[{"privilege":"administer","auth_mode":"case","subjects_hex":["000000000001B669"],"targets":[]}]}`, `"kind":"acl","node_id_hex":"0000000000000012","started_at"`, 200},
		{http.MethodPut, "/bindings", `{"endpoint":1,"bindings":[]}`, `"kind":"bindings","node_id_hex":"0000000000000012","endpoint":1,"started_at"`, 200},
		{http.MethodDelete, "", "", `"kind":"decommission","node_id_hex":"0000000000000012","started_at"`, 204},
		{http.MethodPost, "/interview", "", `"kind":"interview"`, 204},
		{http.MethodPost, "/window", `{}`, `"kind":"window_open"`, 200},
		{http.MethodPost, "/window/close", "", `"kind":"window_close"`, 204},
		{http.MethodDelete, "/fabrics/2", "", `"kind":"fabric_remove"`, 204},
		{http.MethodPost, "/icd/unregister", `{}`, `"kind":"icd_unregister"`, 200},
	} {
		t.Run(c.method+" "+c.path, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				src := newWakeSource()
				_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
				answer := waiting(t.Context(), mux, c.method, sleeper+c.path, c.body, "op-00001")
				time.Sleep(10 * time.Minute)
				rec := do(t, mux, http.MethodGet, wakeRoute+"op-00001", "")
				if !strings.Contains(rec.Body.String(), c.want) || !strings.Contains(rec.Body.String(), `"left_seconds":300,"phase":"started","cancellable":true,"sent":false}`) {
					t.Errorf("while it waits: %d %s, want %s", rec.Code, rec.Body, c.want)
				}
				if n := src.sent.Load(); n != 0 {
					t.Errorf("%d requests reached the sleeping node", n)
				}
				src.wake()
				got := <-answer
				if n := src.sent.Load(); got.Code != c.status || n != 1 {
					t.Errorf("answered %d %s, %d sent", got.Code, got.Body, n)
				}
				if op := wakeAt(t, mux, "op-00001"); op.Phase != "succeeded" || !op.Sent || op.Cancellable || op.Status != c.status || op.LeftSeconds != nil || op.EndedAt == nil {
					t.Errorf("ended: %+v", op)
				}
			})
		})
	}
}

// A cancel before the node wakes: nothing is sent when it does, whether or not
// the client that asked closed its connection; the same answer again, also
// after the end.
func TestWake_CancelWhileAsleep(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		answer := waitingCommand(t, mux, "op-00001")
		time.Sleep(time.Minute)
		for range 2 {
			if code := cancelWake(t, mux, "op-00001"); code != http.StatusNoContent {
				t.Fatalf("cancel: %d", code)
			}
		}
		if rec := <-answer; rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeWakeCancelled {
			t.Errorf("the request: %d %s", rec.Code, rec.Body)
		}
		src.wake()
		time.Sleep(time.Hour / 6)
		if code := cancelWake(t, mux, "op-00001"); code != http.StatusNoContent {
			t.Errorf("cancel after the end: %d", code)
		}
		if op := wakeAt(t, mux, "op-00001"); op.Phase != "failed" || op.Sent || op.Status != http.StatusConflict || !bytes.Contains(op.Problem, []byte(codeWakeCancelled)) {
			t.Errorf("ended: %+v", op)
		}
		if n := src.sent.Load(); n != 0 {
			t.Errorf("%d sent after the cancel", n)
		}
		time.Sleep(6 * time.Minute)
		if code := cancelWake(t, mux, "op-00001"); code != http.StatusNotFound {
			t.Errorf("cancel of one not known any more: %d", code)
		}
	})
}

// The cancel and the node's wake cross: in the gap between the wait's end and
// the send nothing is sent, once it is sent the cancel says so.
func TestWake_CancelCrossesTheWake(t *testing.T) {
	for _, c := range []struct {
		name, method, path, body string
	}{
		{"command", http.MethodPost, "/commands", wakeCommand},
		{"decommission", http.MethodDelete, "", ""},
	} {
		for _, sent := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s sent %t", c.name, sent), func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					src := newWakeSource()
					_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
					code := 0
					crossing := func() { code = cancelWake(t, mux, "op-00001") }
					if sent {
						src.send = func(ctx context.Context) error { crossing(); return ctx.Err() }
					} else {
						src.gap = crossing
					}
					answer := waiting(t.Context(), mux, c.method, sleeper+c.path, c.body, "op-00001")
					synctest.Wait()
					src.wake()
					rec := <-answer
					want, n := http.StatusNoContent, int32(0)
					if sent {
						want, n = http.StatusConflict, 1
					}
					if code != want || src.sent.Load() != n || (rec.Code < 300) != sent {
						t.Errorf("cancel %d, %d sent, answered %d %s", code, src.sent.Load(), rec.Code, rec.Body)
					}
					if again := cancelWake(t, mux, "op-00001"); again != want {
						t.Errorf("cancel again: %d, want %d", again, want)
					}
					if _, there := src.MemoryController.Node(0x12); c.path == "" && there == sent {
						t.Errorf("the node is listed: %t", there)
					}
				})
			})
		}
	}
}

// However cancel and wake race: 204 and nothing reached the node, or 409 and
// it did.
func TestWake_CancelRacesTheWake(t *testing.T) {
	src := newWakeSource()
	h, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
	cancelled := 0
	for round := range 1000 {
		id := fmt.Sprintf("op-%05d", round)
		src.sleep()
		src.sent.Store(0)
		started := make(chan struct{})
		unsubscribe := h.ctrlHub.Subscribe(func(_ context.Context, ev Event) {
			if d, ok := ev.Data.(controllerEventData); ok && ev.Type == EventWakeProgress && *d.Seq == 1 {
				close(started)
			}
		})
		answer := waitingCommand(t, mux, id)
		select {
		case <-started:
		case rec := <-answer:
			t.Fatalf("round %d: answered %d %s without a wait", round, rec.Code, rec.Body)
		}
		unsubscribe()
		start, code := make(chan struct{}), make(chan int, 1)
		acts := []func(){
			func() {
				if round%2 == 0 {
					wakeAt(t, mux, id) // the time the cancel takes to its decision
				}
				src.wake()
			},
			func() { code <- cancelWake(t, mux, id) },
		}
		var both sync.WaitGroup
		for _, act := range acts {
			both.Go(func() { <-start; act() })
		}
		close(start)
		both.Wait()
		rec, got, n := <-answer, <-code, src.sent.Load()
		switch {
		case got == http.StatusNoContent && n == 0 && rec.Code == http.StatusConflict:
			cancelled++
		case got == http.StatusConflict && n == 1 && rec.Code == http.StatusOK:
		default:
			t.Fatalf("round %d: cancel %d, %d sent, answered %d %s", round, got, n, rec.Code, rec.Body)
		}
		if op := wakeAt(t, mux, id); op.Sent != (n == 1) {
			t.Fatalf("round %d: sent %t, %d reached the node", round, op.Sent, n)
		}
	}
	if cancelled == 0 || cancelled == 1000 {
		t.Errorf("the cancel was first in %d of 1000 rounds: they did not race", cancelled)
	}
}

// The client goes while its request waits: it is sent all the same, but for an
// open window, the codes of which would reach nobody.
func TestWake_TheClientGoes(t *testing.T) {
	for _, c := range []struct {
		path, body, phase string
		sent              int32
	}{
		{"/commands", wakeCommand, "succeeded", 1},
		{"/window", `{}`, "failed", 0},
	} {
		t.Run(c.path, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				src := newWakeSource()
				h, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
				events := wakeEvents(t, h)
				ctx, leave := context.WithCancel(t.Context())
				answer := waiting(ctx, mux, http.MethodPost, sleeper+c.path, c.body, "op-00001")
				time.Sleep(time.Minute)
				leave()
				time.Sleep(time.Minute)
				if op := wakeAt(t, mux, "op-00001"); op.Phase != "started" || !op.Cancellable {
					t.Errorf("after the client went: %+v", op)
				}
				src.wake()
				<-answer
				if op := wakeAt(t, mux, "op-00001"); op.Phase != c.phase || op.Sent != (c.sent == 1) || src.sent.Load() != c.sent {
					t.Errorf("ended %+v, %d sent, want %s and %d", op, src.sent.Load(), c.phase, c.sent)
				}
				last := events.last(t)
				if detail := last.Detail; (c.sent == 0) != (detail != nil && *detail == "unattended") {
					t.Errorf("the last event: %+v", last)
				}
			})
		})
	}
}

// A wait ends after fifteen minutes, and nothing is sent when the node wakes
// then.
func TestWake_Expires(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		start := time.Now()
		rec := <-waitingCommand(t, mux, "op-00001")
		if rec.Code != http.StatusBadGateway || problemOf(t, rec).Code != codeNodeAsleep || time.Since(start) != 15*time.Minute {
			t.Errorf("%d %s after %v, want node_asleep after 15 minutes", rec.Code, rec.Body, time.Since(start))
		}
		src.wake()
		time.Sleep(time.Minute)
		op := wakeAt(t, mux, "op-00001")
		if op.Phase != "failed" || op.Sent || src.sent.Load() != 0 || op.Status != http.StatusBadGateway ||
			!regexp.MustCompile(`"code":"node_asleep".*"node_id_hex":"0000000000000012","next_check_in":`).Match(op.Problem) {
			t.Errorf("ended %+v (%s), %d sent", op, op.Problem, src.sent.Load())
		}
	})
}

// A source that hears neither the end of the context nor that of its time: the
// request is answered, and the node that wakes later gets nothing.
func TestWake_ASourceThatDoesNotReturn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		src.deaf = true
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		rec := <-waitingCommand(t, mux, "op-00001")
		if rec.Code != http.StatusInternalServerError {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
		src.wake()
		synctest.Wait()
		if op := wakeAt(t, mux, "op-00001"); op.Sent || op.Phase != "failed" || src.sent.Load() != 0 {
			t.Errorf("ended %+v, %d sent", op, src.sent.Load())
		}
	})
}

// One request waits for a node at a time, sixteen in all, and an id is used
// once.
func TestWake_Bounds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		refused := func(node int, id, code string) string {
			t.Helper()
			rec := <-waiting(t.Context(), mux, http.MethodPost, fmt.Sprintf("/controller/nodes/%016X/commands", node), wakeCommand, id)
			if rec.Code != http.StatusConflict || problemOf(t, rec).Code != code {
				t.Errorf("node %#x, %s: %d %s, want %s", node, id, rec.Code, rec.Body, code)
			}
			return rec.Body.String()
		}
		answers := make([]chan *httptest.ResponseRecorder, 0, 16)
		for i := range 16 {
			answers = append(answers, waiting(t.Context(), mux, http.MethodPost, fmt.Sprintf("/controller/nodes/%016X/commands", 0x100+i), wakeCommand, fmt.Sprintf("op-%05d", i)))
		}
		synctest.Wait()
		if body := refused(0x103, "op-one-more", codeWakeNodeBusy); !strings.Contains(body, `"wake_operation":"op-00003"`) {
			t.Errorf("the one that waits is not named: %s", body)
		}
		refused(0x200, "op-one-more", codeWakeTooMany)
		refused(0x200, "op-00003", codeConflict)
		if rec := do(t, mux, http.MethodPost, sleeper+"/commands", wakeCommand); problemOf(t, rec).Code != codeNodeAsleep {
			t.Errorf("a request that does not wait: %d %s", rec.Code, rec.Body)
		}
		if rec := <-waiting(t.Context(), mux, http.MethodPost, sleeper+"/commands", wakeCommand, "no%20id"); rec.Code != http.StatusBadRequest {
			t.Errorf("not an id: %d", rec.Code)
		}
		src.wake()
		for _, a := range answers {
			<-a
		}
		if n := src.sent.Load(); n != 16 {
			t.Errorf("%d sent, want 16", n)
		}
		if rec := <-waiting(t.Context(), mux, http.MethodPost, "/controller/nodes/0000000000000103/commands", wakeCommand, "op-after"); rec.Code != http.StatusOK {
			t.Errorf("after the end: %d %s", rec.Code, rec.Body)
		}
	})
}

// The server's stop ends a wait at once, and lets end what was sent.
func TestWake_TheServerStops(t *testing.T) {
	for _, sent := range []bool{false, true} {
		t.Run(fmt.Sprintf("sent %t", sent), func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				src := newWakeSource()
				src.send = func(ctx context.Context) error {
					select {
					case <-time.After(3 * time.Second):
						return nil
					case <-ctx.Done():
						return ctx.Err()
					}
				}
				h, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
				done := make(chan struct{})
				h.hostDone = done
				answer := waitingCommand(t, mux, "op-00001")
				synctest.Wait()
				status, took, n := http.StatusServiceUnavailable, time.Duration(0), int32(0)
				if sent {
					src.wake()
					synctest.Wait()
					status, took, n = http.StatusOK, 3*time.Second, 1
				}
				start := time.Now()
				close(done)
				rec := <-answer
				if rec.Code != status || time.Since(start) != took {
					t.Errorf("%d %s after %v, want %d after %v", rec.Code, rec.Body, time.Since(start), status, took)
				}
				if !sent {
					src.wake()
				}
				time.Sleep(time.Minute)
				if op := wakeAt(t, mux, "op-00001"); op.Sent != sent || src.sent.Load() != n || op.Status != status {
					t.Errorf("ended %+v, %d sent", op, src.sent.Load())
				}
			})
		})
	}
}

// The reason of a failure is in the log as it is for a request that does not
// wait, once, with the ids that lead from the operation to the line: also when
// the client has left, and when the stop answered it before the end.
func TestWake_AFailureIsLogged(t *testing.T) {
	const report = "0123456789abcdef"
	broken := &diagreport.Error{ReportID: report, Err: errors.New("the store is broken")}
	for _, c := range []struct {
		name         string
		fails        error
		leaves, late bool
		status       int
	}{
		{"500", broken, false, false, http.StatusInternalServerError},
		{"502", &diagreport.Error{ReportID: report, Err: fmt.Errorf("%w: the store is broken", ErrNodeFailed)}, false, false, http.StatusBadGateway},
		{"the client has left", broken, true, false, http.StatusInternalServerError},
		{"after the stop's answer", broken, false, true, http.StatusInternalServerError},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				src := newWakeSource()
				src.send = func(context.Context) error {
					if c.late {
						time.Sleep(time.Minute)
					}
					return c.fails
				}
				var log bytes.Buffer
				h, mux := newTestHandler(t, testOptions{noNode: true, controller: src, log: &log})
				done := make(chan struct{})
				h.hostDone = done
				ctx, leave := context.WithCancel(t.Context())
				defer leave()
				answer := waiting(ctx, mux, http.MethodPost, sleeper+"/commands", wakeCommand, "op-00001")
				synctest.Wait()
				if c.leaves {
					leave()
				}
				src.wake()
				synctest.Wait()
				if c.late {
					close(done)
				}
				<-answer
				time.Sleep(2 * time.Minute)
				synctest.Wait()
				op := wakeAt(t, mux, "op-00001")
				if op.Status != c.status || !bytes.Contains(op.Problem, []byte(`"report_id":"`+report+`"`)) || bytes.Contains(op.Problem, []byte("broken")) {
					t.Errorf("the operation: %d %s", op.Status, op.Problem)
				}
				var lines []string
				for line := range strings.Lines(log.String()) {
					if strings.Contains(line, "the store is broken") {
						lines = append(lines, line)
					}
				}
				if len(lines) != 1 {
					t.Fatalf("%d lines have the reason, want 1: %s", len(lines), log.String())
				}
				for _, want := range []string{"wake_operation=op-00001", "report_id=" + report, "path=" + DefaultPrefix + sleeper + "/commands"} {
					if !strings.Contains(lines[0], want) {
						t.Errorf("no %s in %s", want, lines[0])
					}
				}
			})
		})
	}
}

// What a request carries and what the node answers go to the one that asked,
// and to no operation, event or log line; what the node says when it fails is
// in the log only.
func TestWake_KeepsNoPayload(t *testing.T) {
	const marker = "marker-5150"
	for _, c := range []struct {
		name, method, path, body string
		fails                    error
	}{
		{"a command", http.MethodPost, "/commands", `{"endpoint":0,"cluster_hex":"3","command_hex":"0","payload":{"identifyTime":5,"x":"` + marker + `"}}`, nil},
		{"a value", http.MethodPut, "/attributes", `{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":"` + marker + `"}`, nil},
		{"a node's error", http.MethodPost, "/commands", wakeCommand, fmt.Errorf("%w: %s", ErrNodeFailed, marker)},
		{"another error", http.MethodPost, "/commands", wakeCommand, fmt.Errorf("%s", marker)},
		{"a value refused", http.MethodPost, "/commands", wakeCommand, fmt.Errorf("%w: %s", ErrInvalidArgument, marker)},
		{"a window", http.MethodPost, "/window", `{}`, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				src := newWakeSource()
				src.send = func(context.Context) error { return c.fails }
				var log bytes.Buffer
				h, mux := newTestHandler(t, testOptions{noNode: true, controller: src, log: &log})
				events := wakeEvents(t, h)
				answer := waiting(t.Context(), mux, c.method, sleeper+c.path, c.body, "op-00001")
				synctest.Wait()
				public := make([]string, 0, 7)
				public = append(public, do(t, mux, http.MethodGet, wakeRoute+"op-00001", "").Body.String())
				src.wake()
				rec := <-answer
				synctest.Wait()
				public = append(public, do(t, mux, http.MethodGet, wakeRoute+"op-00001", "").Body.String(), do(t, mux, http.MethodGet, strings.TrimSuffix(wakeRoute, "/"), "").Body.String())
				if c.fails == nil || errors.Is(c.fails, ErrInvalidArgument) {
					public = append(public, log.String())
				}
				for _, d := range events.wakes() {
					b, err := json.Marshal(d)
					if err != nil {
						t.Fatal(err)
					}
					public = append(public, string(b))
				}
				if n := len(events.wakes()); n != 3 {
					t.Fatalf("%d events, want 3", n)
				}
				secrets := []string{marker}
				if c.path == "/window" {
					var w struct {
						Manual string `json:"manual_code"`
						QR     string `json:"qr_code"`
					}
					if err := json.Unmarshal(rec.Body.Bytes(), &w); err != nil || w.Manual == "" || w.QR == "" {
						t.Fatalf("no codes: %v %s", err, rec.Body)
					}
					secrets = append(secrets, w.Manual, w.QR)
				}
				for _, doc := range public {
					for _, s := range secrets {
						if strings.Contains(doc, s) {
							t.Errorf("%q is in %s", s, doc)
						}
					}
				}
				if !strings.Contains(log.String(), "op-00001") {
					t.Errorf("no log line names the operation: %s", log.String())
				}
			})
		})
	}
}

func (r *recorder) wakes() []controllerEventData {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]controllerEventData, 0, len(r.events))
	for _, e := range r.events {
		if d, ok := e.Data.(controllerEventData); ok {
			out = append(out, d)
		}
	}
	return out
}

func (r *recorder) last(t *testing.T) controllerEventData {
	t.Helper()
	all := r.wakes()
	if len(all) == 0 {
		t.Fatal("no event")
	}
	return all[len(all)-1]
}

// The events number the operation: its start, the send, which one that ends
// before has not, and the end with a word for why.
func TestWake_Events(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		h, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		events := wakeEvents(t, h)
		answer := waitingCommand(t, mux, "op-00001")
		synctest.Wait()
		cancelWake(t, mux, "op-00001")
		<-answer
		answer = waitingCommand(t, mux, "op-00002")
		synctest.Wait()
		src.wake()
		<-answer
		src.send = func(context.Context) error { return ErrNodeFailed }
		<-waitingCommand(t, mux, "op-00003")
		got := make([]string, 0, 8)
		for _, d := range events.wakes() {
			b, err := json.Marshal(d)
			if err != nil {
				t.Fatal(err)
			}
			got = append(got, string(b))
		}
		const node = `{"node_id_hex":"0000000000000012",`
		rest := func(seq int, cancellable bool, id string, sent bool) string {
			return fmt.Sprintf(`"seq":%d,"cancellable":%t,"wake_operation":%q,"kind":"invoke","sent":%t`, seq, cancellable, id, sent)
		}
		want := []string{
			node + `"phase":"started",` + rest(1, true, "op-00001", false) + `,"left_seconds":900}`,
			node + `"phase":"failed","detail":"cancelled",` + rest(2, false, "op-00001", false) + `}`,
			node + `"phase":"started",` + rest(1, true, "op-00002", false) + `,"left_seconds":900}`,
			node + `"phase":"started",` + rest(2, false, "op-00002", true) + `}`,
			node + `"phase":"succeeded",` + rest(3, false, "op-00002", true) + `}`,
			node + `"phase":"started",` + rest(1, true, "op-00003", false) + `,"left_seconds":900}`,
			node + `"phase":"started",` + rest(2, false, "op-00003", true) + `}`,
			node + `"phase":"failed","detail":"node_failed",` + rest(3, false, "op-00003", true) + `}`,
		}
		if !slices.Equal(got, want) {
			t.Errorf("events\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
		}
	})
}

// Once it is sent a request has the time it has without the wait: one that the
// node answers late is not cut short, one that it never answers ends.
func TestWake_TheTimeAfterTheSend(t *testing.T) {
	for _, c := range []struct {
		path, body  string
		works, ends time.Duration
	}{
		{"/interview", "", 3 * time.Minute, 5 * time.Minute},
		{"/commands", wakeCommand, time.Minute, 2 * time.Minute},
	} {
		for _, id := range []string{"", "?wake_operation=op-00001"} {
			t.Run(c.path+id, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					src := newWakeSource()
					src.wake()
					takes := c.works
					src.send = func(ctx context.Context) error {
						select {
						case <-time.After(takes):
							return nil
						case <-ctx.Done():
							return ctx.Err()
						}
					}
					_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
					if rec := do(t, mux, http.MethodPost, sleeper+c.path+id, c.body); rec.Code >= 300 {
						t.Errorf("after %v: %d %s", c.works, rec.Code, rec.Body)
					}
					if id == "" {
						return // without the wait the client's leaving ends it
					}
					takes = time.Hour
					start := time.Now()
					rec := do(t, mux, http.MethodPost, sleeper+c.path+"?wake_operation=op-00002", c.body)
					if rec.Code != http.StatusBadGateway || time.Since(start) != c.ends {
						t.Errorf("one never answered: %d %s after %v, want 502 after %v", rec.Code, rec.Body, time.Since(start), c.ends)
					}
				})
			})
		}
	}
}

// A node that falls asleep again once its request was sent may have got it: the
// answer does not say that nothing was sent.
func TestWake_ADozeAfterTheSend(t *testing.T) {
	src := newWakeSource()
	src.wake()
	src.send = func(context.Context) error { return &NodeAsleepError{Node: 0x12} }
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
	for _, id := range []string{"", "?wake_operation=op-00001"} {
		rec := do(t, mux, http.MethodPost, sleeper+"/commands"+id, wakeCommand)
		if p := problemOf(t, rec); p.Code != codeNodeAsleep || strings.Contains(p.Detail, "nothing was sent") {
			t.Errorf("%q: %d %s", id, rec.Code, rec.Body)
		}
	}
	if op := wakeAt(t, mux, "op-00001"); !op.Sent || !bytes.Contains(op.Problem, []byte(codeNodeAsleep)) {
		t.Errorf("ended %+v", op)
	}
}

// Dropping the registration here does not wait, so an operation for it is
// refused and not left unknown.
func TestWake_ForceIsNoOperation(t *testing.T) {
	src := newWakeSource()
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
	rec := do(t, mux, http.MethodPost, sleeper+"/icd/unregister?wake_operation=op-00001", `{"force":true}`)
	if rec.Code != http.StatusBadRequest || src.sent.Load() != 0 {
		t.Errorf("%d %s, %d done", rec.Code, rec.Body, src.sent.Load())
	}
}

// A source that panics, and a request that could never be sent, leave no
// operation that runs for ever.
func TestWake_LeavesNoneRunning(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		src.send = func(context.Context) error { panic("broken") }
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		src.wake()
		func() {
			defer func() { _ = recover() }()
			req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, DefaultPrefix+sleeper+"/commands?wake_operation=op-00001", strings.NewReader(wakeCommand))
			req.Header.Set(TokenHeader, testToken)
			req.Header.Set("Content-Type", "application/json")
			serve(mux, req)
		}()
		if op := wakeAt(t, mux, "op-00001"); op.Phase != "failed" || !op.Sent {
			t.Errorf("after the panic: %+v", op)
		}
		src.sleep()
		start := time.Now()
		rec := <-waiting(t.Context(), mux, http.MethodPut, sleeper+"/bindings", `{"endpoint":1,"bindings":[],"data_version":-1}`, "op-00002")
		if rec.Code != http.StatusBadRequest || time.Since(start) != 0 {
			t.Errorf("a data_version out of range: %d %s after %v", rec.Code, rec.Body, time.Since(start))
		}
	})
}

// What waits, what was sent and what was not, as the operations tell it; and
// the three answers of a cancel.
func TestWakeFixtures(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		h, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		at := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
		h.wakes.now = func() time.Time { return at }
		src.wake()
		<-waitingCommand(t, mux, "op-sent")
		runFixture(t, mux, "controller-wake-cancel.409")
		src.sleep()
		at = at.Add(time.Minute)
		<-waitingCommand(t, mux, "op-expired")
		at = at.Add(time.Minute)
		window := waiting(t.Context(), mux, http.MethodPost, sleeper+"/window", `{}`, "op-waiting")
		synctest.Wait()
		at = at.Add(30 * time.Second)
		runFixture(t, mux, "controller-wake-operation.200")
		runFixture(t, mux, "controller-wake-operations.200")
		runFixture(t, mux, "controller-node.409-wake-busy")
		runFixture(t, mux, "controller-wake-cancel.204")
		<-window
		runFixture(t, mux, "controller-wake-cancel.404")
		// The fixtures' own requests end while they wait.
		h.ctrlHub.Subscribe(func(_ context.Context, ev Event) {
			d, ok := ev.Data.(controllerEventData)
			if !ok || ev.Type != EventWakeProgress || *d.Seq != 1 {
				return
			}
			switch *d.WakeOperation {
			case "op-cancelled":
				go cancelWake(t, mux, "op-cancelled")
			case "op-gone":
				go func() { _ = h.wakes.stop("op-gone", errWakeNodeGone) }()
			}
		})
		runFixture(t, mux, "controller-node.409-wake-cancelled")
		runFixture(t, mux, "controller-node.409-wake-node-gone")
		ctx, leave := context.WithCancel(t.Context())
		window = waiting(ctx, mux, http.MethodPost, sleeper+"/window", `{}`, "op-unattended")
		synctest.Wait()
		leave()
		src.wake()
		<-window
		runFixture(t, mux, "controller-wake-operation.200-unattended")
	})
}

// Only the link operations take a time to wait.
func TestContract_WaitSecondsIsTheLinks(t *testing.T) {
	b, err := os.ReadFile("../contract/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var in []string
	block := ""
	for line := range strings.Lines(string(b)) {
		if m := regexp.MustCompile(`^(?: {2}| {4})(\S+):`).FindStringSubmatch(line); m != nil {
			block = m[1]
		}
		if regexp.MustCompile(`^\s+(?:- )?(?:wait_seconds:|name: wait_seconds|\{ name: wait_seconds)`).MatchString(line) {
			in = append(in, block)
		}
	}
	if want := []string{"LinkRequest", "LinkRemovalRequest"}; !slices.Equal(in, want) {
		t.Errorf("wait_seconds is in %q, want %q", in, want)
	}
}

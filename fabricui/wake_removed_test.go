// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"thingfabric.dev/go-fabric/datatype"
)

// endingSource has every wait for a node end once the node is forgotten or its
// registration dropped, as go-fabric's does.
type endingSource struct{ *wakeSource }

func (s endingSource) Node(id datatype.NodeID) (ControllerNode, bool) {
	n, ok := s.wakeSource.Node(id)
	return endingNode{n, s}, ok
}

func (s endingSource) Forget(ctx context.Context, id datatype.NodeID, o ForgetOptions) error {
	err := s.wakeSource.Forget(ctx, id, o)
	s.wake()
	return err
}

type endingNode struct {
	ControllerNode
	src endingSource
}

func (n endingNode) UnregisterICD(ctx context.Context, force bool) error {
	err := n.ControllerNode.(wakeNode).ControllerNode.UnregisterICD(ctx, force) // not counted as sent
	n.src.wake()
	return err
}

// A node that is removed here, or the registration of which is dropped, has not
// woken: what waits for it ends at once and is not sent, whether or not the
// source ends the wait.
func TestWake_TheNodeGoes(t *testing.T) {
	for _, c := range []struct{ name, path, body string }{
		{"forgotten", "/forget", `{"confirm":"forget-without-device"}`},
		{"registration dropped", "/icd/unregister", `{"force":true}`},
	} {
		for _, ends := range []bool{true, false} {
			name := c.name + ", the source waits on"
			if ends {
				name = c.name + ", the source ends the wait"
			}
			t.Run(name, func(t *testing.T) {
				synctest.Test(t, func(t *testing.T) {
					src := newWakeSource()
					var ctrl ControllerSource = src
					want := int32(0)
					if ends {
						ctrl = endingSource{src}
					} else if c.path == "/icd/unregister" {
						want = 1 // the unregistration itself, which wakeSource counts
					}
					_, mux := newTestHandler(t, testOptions{noNode: true, controller: ctrl})
					answer := waitingCommand(t, mux, "op-00001")
					synctest.Wait()
					start := time.Now()
					if rec := do(t, mux, http.MethodPost, sleeper+c.path, c.body); rec.Code >= 300 {
						t.Fatalf("%s: %d %s", c.path, rec.Code, rec.Body)
					}
					rec := <-answer
					if rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeWakeNodeGone || time.Since(start) != 0 {
						t.Errorf("the request: %d %s after %v, want wake_node_gone at once", rec.Code, rec.Body, time.Since(start))
					}
					if op := wakeAt(t, mux, "op-00001"); op.Phase != "failed" || op.Sent || src.sent.Load() != want {
						t.Errorf("ended %+v, %d sent, want %d", op, src.sent.Load(), want)
					}
					if code := cancelWake(t, mux, "op-00001"); code != http.StatusNoContent {
						t.Errorf("cancel after the end: %d", code)
					}
				})
			})
		}
	}
}

type failingForget struct{ *wakeSource }

func (failingForget) Forget(context.Context, datatype.NodeID, ForgetOptions) error {
	return errors.Join(ErrConflict, errors.New("an operation is under way"))
}

// The wait ends before the removal, so a removal that fails has ended it too:
// what is said of it may not claim that the node was removed.
func TestWake_TheRemovalFails(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: failingForget{src}})
		answer := waitingCommand(t, mux, "op-00001")
		synctest.Wait()
		if rec := do(t, mux, http.MethodPost, sleeper+"/forget", `{"confirm":"forget-without-device"}`); rec.Code != http.StatusConflict {
			t.Fatalf("forget: %d %s", rec.Code, rec.Body)
		}
		rec := <-answer
		if p := problemOf(t, rec); p.Code != codeWakeNodeGone || p.Detail == "" || strings.Contains(p.Detail, "was removed") || src.sent.Load() != 0 {
			t.Errorf("the request: %d %s, %d sent", rec.Code, rec.Body, src.sent.Load())
		}
		if rec := do(t, mux, http.MethodGet, sleeper, ""); rec.Code != http.StatusOK {
			t.Errorf("the node: %d %s", rec.Code, rec.Body)
		}
	})
}

// What was sent already is left to end, and a removal that is refused ends no
// wait.
func TestWake_TheNodeGoesAfterTheSend(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		release := make(chan struct{})
		src.send = func(ctx context.Context) error {
			select {
			case <-release:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		other := waiting(t.Context(), mux, http.MethodPost, "/controller/nodes/0000000000000100/commands", wakeCommand, "op-other")
		answer := waitingCommand(t, mux, "op-00001")
		synctest.Wait()
		if rec := do(t, mux, http.MethodPost, sleeper+"/forget", ""); rec.Code != http.StatusConflict {
			t.Fatalf("a removal without the confirmation: %d %s", rec.Code, rec.Body)
		}
		if op := wakeAt(t, mux, "op-00001"); op.Phase != "started" || !op.Cancellable {
			t.Errorf("after the refusal: %+v", op)
		}
		woken := src.woken()
		src.sleep()
		close(woken) // both are sent
		synctest.Wait()
		if rec := do(t, mux, http.MethodPost, sleeper+"/forget", `{"confirm":"forget-without-device"}`); rec.Code >= 300 {
			t.Fatalf("forget: %d %s", rec.Code, rec.Body)
		}
		close(release)
		for _, a := range []chan *httptest.ResponseRecorder{answer, other} {
			if rec := <-a; rec.Code != http.StatusOK {
				t.Errorf("one that was sent: %d %s", rec.Code, rec.Body)
			}
		}
	})
}

// A removal of one node leaves what waits for another.
func TestWake_AnotherNodeGoes(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := newWakeSource()
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
		answer := waiting(t.Context(), mux, http.MethodPost, "/controller/nodes/0000000000000100/commands", wakeCommand, "op-other")
		synctest.Wait()
		if rec := do(t, mux, http.MethodPost, sleeper+"/forget", `{"confirm":"forget-without-device"}`); rec.Code >= 300 {
			t.Fatalf("forget: %d %s", rec.Code, rec.Body)
		}
		synctest.Wait()
		if op := wakeAt(t, mux, "op-other"); op.Phase != "started" {
			t.Errorf("the other node's: %+v", op)
		}
		cancelWake(t, mux, "op-other")
		<-answer
	})
}

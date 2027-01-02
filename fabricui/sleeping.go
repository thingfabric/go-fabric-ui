// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

const (
	// readWake is how long a read waits for a sleeping node.
	readWake = 15 * time.Second
	// wakeWait is how long a request that is an operation waits for one.
	wakeWait = 900 * time.Second
	// wakesRunning is how many of those run at once.
	wakesRunning = 16
)

var (
	errWakesFull = &apiProblem{http.StatusConflict, codeWakeTooMany, "Too many requests wait", fmt.Sprintf("%d requests wait for devices already; wait until one has ended, or cancel one", wakesRunning)}
	errWakeSent  = &apiProblem{http.StatusConflict, codeConflict, "Too late to cancel", "the request was sent already; its operation tells how it ended"}
)

// errWakeCancelled is the cause of a wait that cancelWakeOperation ended, and
// its request's answer.
var errWakeCancelled = &apiProblem{http.StatusConflict, codeWakeCancelled, "Cancelled", "the request was cancelled while it waited for the device; nothing was sent"}

// wakeKind is what a request that waits does (the contract's
// WakeOperation.kind).
type wakeKind string

const (
	wakeInvoke        wakeKind = "invoke"
	wakeWrite         wakeKind = "write"
	wakeACL           wakeKind = "acl"
	wakeBindings      wakeKind = "bindings"
	wakeDecommission  wakeKind = "decommission"
	wakeInterview     wakeKind = "interview"
	wakeWindowOpen    wakeKind = "window_open"
	wakeWindowClose   wakeKind = "window_close"
	wakeFabricRemove  wakeKind = "fabric_remove"
	wakeICDUnregister wakeKind = "icd_unregister"
)

// wakeSubject names a request by its target: never a value it carries.
type wakeSubject struct {
	kind            wakeKind
	node            datatype.NodeID
	endpoint        *datatype.EndpointNumber
	cluster, member *string
}

// wakeState is what a request that waits keeps. Every administrator can read
// it, so it has nothing of what the request carries or its answer says.
type wakeState struct {
	wakeSubject
	id    string
	until time.Time
	sent  bool
	phase string
	// status, imStatus, clusterStatus and problem are of the end.
	status                  int
	imStatus, clusterStatus *int
	problem                 json.RawMessage
}

// wakeOperation is the contract's WakeOperation. The generated type's Problem
// writes terms_required's members into every problem.
type wakeOperation struct {
	WakeOperation string          `json:"wake_operation"`
	Seq           int             `json:"seq"`
	Kind          wakeKind        `json:"kind"`
	NodeIDHex     string          `json:"node_id_hex"`
	Endpoint      *int            `json:"endpoint,omitempty"`
	ClusterHex    *string         `json:"cluster_hex,omitempty"`
	MemberHex     *string         `json:"member_hex,omitempty"`
	StartedAt     time.Time       `json:"started_at"`
	LeftSeconds   *int            `json:"left_seconds,omitempty"`
	EndedAt       *time.Time      `json:"ended_at,omitempty"`
	Phase         string          `json:"phase"`
	Cancellable   bool            `json:"cancellable"`
	Sent          bool            `json:"sent"`
	Status        int             `json:"status,omitempty"`
	IMStatus      *int            `json:"im_status,omitempty"`
	ClusterStatus *int            `json:"cluster_status,omitempty"`
	Problem       json.RawMessage `json:"problem,omitempty"`
}

func wakeOperationOf(op *operation[wakeState], now time.Time) wakeOperation {
	st := &op.state
	out := wakeOperation{
		WakeOperation: op.id, Seq: op.seq, Kind: st.kind, NodeIDHex: hex64(st.node), ClusterHex: st.cluster, MemberHex: st.member,
		StartedAt: op.started.UTC(), EndedAt: optTime(op.ended), Phase: st.phase, Cancellable: !op.held, Sent: st.sent,
		Status: st.status, IMStatus: st.imStatus, ClusterStatus: st.clusterStatus, Problem: st.problem,
	}
	if st.endpoint != nil {
		out.Endpoint = ptr(int(*st.endpoint))
	}
	if !op.held {
		out.LeftSeconds = ptr(st.left(now))
	}
	return out
}

// left is the whole seconds until the wait gives up.
func (s *wakeState) left(now time.Time) int { return max(int(s.until.Sub(now)/time.Second), 0) }

func (o wakeOperation) VisitGetWakeOperationResponse(w http.ResponseWriter) error {
	writeJSON(w, o)
	return nil
}

// wakeOperationList is the contract's WakeOperationList.
type wakeOperationList struct {
	Operations []wakeOperation `json:"operations"`
}

func (l wakeOperationList) VisitListWakeOperationsResponse(w http.ResponseWriter) error {
	writeJSON(w, l)
	return nil
}

func (s *controllerServer) ListWakeOperations(context.Context, api.ListWakeOperationsRequestObject) (api.ListWakeOperationsResponseObject, error) {
	out := wakeOperationList{Operations: []wakeOperation{}}
	s.h.wakes.each(func(op *operation[wakeState], now time.Time) {
		out.Operations = append(out.Operations, wakeOperationOf(op, now))
	})
	return out, nil
}

var errWakeUnknown = &apiProblem{http.StatusNotFound, codeNotFound, "No such operation", "no request with the id waits, and none is known to have ended; whether it was sent is not known here"}

func (s *controllerServer) GetWakeOperation(_ context.Context, r api.GetWakeOperationRequestObject) (api.GetWakeOperationResponseObject, error) {
	if !commissioningIDPattern.MatchString(r.Operation) {
		return nil, badRequest("operation: not 1 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	var out wakeOperation
	if !s.h.wakes.get(r.Operation, func(op *operation[wakeState], now time.Time) { out = wakeOperationOf(op, now) }) {
		return nil, errWakeUnknown
	}
	return out, nil
}

// CancelWakeOperation decides: 204 says that nothing was sent and nothing will
// be, 409 that it was. An ended operation answers by its end, so the question
// can be repeated.
func (s *controllerServer) CancelWakeOperation(_ context.Context, r api.CancelWakeOperationRequestObject) (api.CancelWakeOperationResponseObject, error) {
	if !commissioningIDPattern.MatchString(r.Operation) {
		return nil, badRequest("operation: not 1 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	err := s.h.wakes.stop(r.Operation, errWakeCancelled)
	if errors.Is(err, errOperationUnknown) {
		sent := false
		if !s.h.wakes.get(r.Operation, func(op *operation[wakeState], _ time.Time) { sent = op.state.sent }) {
			return nil, errWakeUnknown
		}
		err = nil
		if sent {
			err = errOperationHeld
		}
	}
	if err != nil {
		return nil, errWakeSent
	}
	return api.CancelWakeOperation204Response{}, nil
}

// awake returns once n can hear a request, for at most wait: nothing for one
// that changes the node, since a command such as unlock must not run long
// after the click. Nothing was sent when it fails. The server's stop ends the
// wait as its end does.
func (s *controllerServer) awake(ctx context.Context, n ControllerNode, wait time.Duration) error {
	waiting, release := s.h.untilDone(ctx)
	defer release()
	err := n.AwaitAwake(waiting, wait)
	if err != nil && isStopping(waiting) {
		next, _ := n.Asleep()
		return &NodeAsleepError{Node: n.ID(), NextCheckIn: next}
	}
	return err
}

// asleepBody is node_asleep: the problem and the node with its next check-in.
type asleepBody struct {
	problem
	NodeIDHex   string     `json:"node_id_hex,omitempty"`
	NextCheckIn *time.Time `json:"next_check_in,omitempty"`
}

func writeNodeAsleep(w http.ResponseWriter, r *http.Request, err error) {
	p := asleepBody{problem: newProblem(r, http.StatusBadGateway, codeNodeAsleep, "The device is asleep", "the device did not wake in time; nothing was sent")}
	if e, ok := errors.AsType[*NodeAsleepError](err); ok {
		p.NodeIDHex, p.NextCheckIn = hex64(e.Node), optTime(e.NextCheckIn)
	}
	writeProblemBody(w, http.StatusBadGateway, codeNodeAsleep, p)
}

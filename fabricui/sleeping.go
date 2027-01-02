// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// EventWakeProgress is the start of a request that waits for a sleeping node,
// the moment it is sent and its end, on the controller's stream (contract
// 0.31.0).
const EventWakeProgress = "wake_progress"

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
	errWakeSent  = &apiProblem{http.StatusConflict, codeConflict, "Too late to cancel", "the request may have been sent already; its operation tells how it ends"}
)

// errWakeCancelled is the cause of a wait that cancelWakeOperation ended, and
// its request's answer.
var errWakeCancelled = &apiProblem{http.StatusConflict, codeWakeCancelled, "Cancelled", "the request was cancelled while it waited for the device; nothing was sent"}

// errWakeUnattended is the end of a window_open whose client left.
var errWakeUnattended = &apiProblem{http.StatusConflict, codeWakeUnattended, "Nobody was left to take the codes", "the client that asked for the window had left when the device woke; nothing was sent"}

// errWakeNodeGone is the end of a wait for a node that is no longer one to wait
// for.
var errWakeNodeGone = &apiProblem{http.StatusConflict, codeWakeNodeGone, "The device is no longer waited for", "the node was being removed, or its registration for check-ins ended, while the request waited; nothing was sent"}

// errWakeStopped is the end of a wait at the server's stop.
var errWakeStopped = stopping("nothing was sent: the server is stopping")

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

// answers is the status of k's answer when it succeeds.
func (k wakeKind) answers() int {
	switch k {
	case wakeDecommission, wakeInterview, wakeWindowClose, wakeFabricRemove:
		return http.StatusNoContent
	default:
		return http.StatusOK
	}
}

// bound is the time the device has to answer once it is asked: as long as the
// pages wait for a request of the kind that did not wait for it.
func (k wakeKind) bound() time.Duration {
	if k == wakeInterview {
		return 5 * time.Minute // it reads the whole node
	}
	return detachedTimeout
}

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

// wakeNodeBusy refuses a request for a node that another one waits for.
type wakeNodeBusy struct{ operation string }

func (e *wakeNodeBusy) Error() string {
	return "fabricui: operation " + e.operation + " waits for the node already"
}

// wakeClash lets one request wait for a node: several would reach it together,
// in no order, when it wakes.
func wakeClash(running *operation[wakeState], next wakeState) error {
	if running.state.node == next.node {
		return &wakeNodeBusy{running.id}
	}
	return nil
}

func writeWakeNodeBusy(w http.ResponseWriter, r *http.Request, e *wakeNodeBusy) {
	writeProblemBody(w, http.StatusConflict, codeWakeNodeBusy, struct {
		problem
		WakeOperation string `json:"wake_operation"`
	}{newProblem(r, http.StatusConflict, codeWakeNodeBusy, "A request waits for the device", "another request waits for the device to wake; wait until it has ended, or cancel it"), e.operation})
}

// endWaits ends what waits for the node, unsent. It is called before the source
// ends what the wait rests on, the node or its registration for check-ins: a
// source may end the wait then as if the node had woken.
func (s *controllerServer) endWaits(node datatype.NodeID) {
	s.h.wakes.stopWhere(func(st wakeState) bool { return st.node == node }, errWakeNodeGone)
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
		err = &NodeAsleepError{Node: n.ID(), NextCheckIn: next}
	}
	return awaited(err)
}

// awaited is AwaitAwake's error for the request that waited.
func awaited(err error) error {
	switch {
	case errors.Is(err, ErrNodeNotAwaited):
		return errWakeNodeGone
	case errors.Is(err, ErrNodeAsleep):
		return &unsentError{err}
	default:
		return err
	}
}

// unsentError is the [NodeAsleepError] of a wait, before anything was sent. The
// same error of the request itself does not tell that.
type unsentError struct{ error }

func (e *unsentError) Unwrap() error { return e.error }

// whenAwake is send, a request that changes n, once n can hear it. Without an
// id it is refused at once while n sleeps, and send runs in ctx. With one it is
// an operation that outlives its request and waits wakeWait for n.
//
// Its wait has a context of its own, and send never runs in it: cancel, the
// server's stop and the wait's end cannot reach what was sent, and hold keeps
// what they ended from being sent.
func whenAwake[T any](ctx context.Context, s *controllerServer, n ControllerNode, id *string, subj wakeSubject, send func(context.Context) (T, error)) (T, error) { //nolint:contextcheck // the operation outlives the request by design
	var none T
	if id == nil {
		if err := s.awake(ctx, n, 0); err != nil {
			return none, err
		}
		return send(ctx)
	}
	if !commissioningIDPattern.MatchString(*id) {
		return none, badRequest("wake_operation: not 1 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	subj.node = n.ID()
	w, err := s.h.begin(ctx, 0, stopFinish)
	if err != nil {
		return none, err
	}
	defer w.end()
	waiting, endWait := context.WithCancelCause(w.ctx)
	defer endWait(nil)
	wakes := &s.h.wakes
	if err := wakes.begin(*id, endWait, wakeState{wakeSubject: subj, until: wakes.clock().Add(wakeWait)}); err != nil {
		return none, err
	}
	// A source that waits on when the request is answered sends nothing later.
	defer func() { _ = wakes.stop(*id, errWorkBound) }()
	w.limit(wakeWait+detachedTimeout, errWorkBound)
	go func() {
		select {
		case <-s.h.hostDone:
			_ = wakes.stop(*id, errServerStopping) // one that is held ends by the work's rule
		case <-waiting.Done():
		}
	}()
	o := &wakeRun{h: s.h, id: *id, subj: subj}
	return run(w, func(workCtx context.Context) (T, error) {
		o.started(workCtx)
		ended := false
		defer func() {
			if !ended {
				o.ended(workCtx, nil, errors.New("the source panicked"))
			}
		}()
		res, err := none, o.wait(ctx, waiting, n)
		if err == nil {
			w.limit(subj.kind.bound(), errWorkBound)
			res, err = send(workCtx)
			err = sentError(workCtx, err)
		}
		ended = true
		o.ended(workCtx, res, err)
		if err != nil {
			err = &loggedError{err}
		}
		return res, err
	})
}

// whenAwakeErr is whenAwake for a request without an answer of its own.
func whenAwakeErr(ctx context.Context, s *controllerServer, n ControllerNode, id *string, subj wakeSubject, send func(context.Context) error) error {
	_, err := whenAwake(ctx, s, n, id, subj, func(ctx context.Context) (struct{}, error) { return struct{}{}, send(ctx) })
	return err
}

// wakeRun is a request that waits, for its events and its record.
type wakeRun struct {
	h    *handler
	id   string
	subj wakeSubject
}

// event is the operation's event for op, which the caller has locked.
func (o *wakeRun) event(op *operation[wakeState]) controllerEventData {
	return controllerEventData{
		NodeIDHex: ptr(hex64(o.subj.node)), Phase: ptr(op.state.phase), Seq: ptr(op.seq), Cancellable: ptr(!op.held),
		WakeOperation: &o.id, Kind: &o.subj.kind, Sent: ptr(op.state.sent),
	}
}

// tell logs the event and sends it to the stream.
func (o *wakeRun) tell(ctx context.Context, d controllerEventData) {
	attrs := []any{slog.String("wake_operation", o.id), slog.String("kind", string(o.subj.kind)), slog.String("node", *d.NodeIDHex), slog.String("phase", *d.Phase), slog.Bool("sent", *d.Sent)}
	if d.Detail != nil {
		attrs = append(attrs, slog.String("detail", *d.Detail))
	}
	o.h.log.InfoContext(ctx, "fabricui.controller.wake_operation", attrs...)
	o.h.ctrlHub.Publish(context.WithoutCancel(ctx), Event{Type: EventWakeProgress, Data: d})
}

func (o *wakeRun) started(ctx context.Context) {
	var d controllerEventData
	o.h.wakes.record(o.id, false, func(op *operation[wakeState]) {
		op.state.phase = "started"
		d = o.event(op)
		d.LeftSeconds = ptr(op.state.left(o.h.wakes.clock()))
	})
	o.tell(ctx, d)
}

// wait returns nil when the request is to be sent, and only then: the node is
// awake, whoever would get a window's codes is there, and nothing ended the
// wait. asker is the request's context.
//
// What this handler does to the node stops the wait under hold's lock
// (endWaits). What is done to it elsewhere is the source's to notice: between
// its last look and hold, a node that goes is missed.
func (o *wakeRun) wait(asker, waiting context.Context, n ControllerNode) error {
	err := n.AwaitAwake(waiting, wakeWait)
	if err != nil && waiting.Err() == nil {
		return awaited(err)
	}
	if err == nil {
		if o.subj.kind == wakeWindowOpen && asker.Err() != nil {
			return errWakeUnattended
		}
		var d controllerEventData
		if o.h.wakes.hold(o.id, func(op *operation[wakeState]) { op.state.sent = true; d = o.event(op) }) {
			o.tell(waiting, d)
			return nil
		}
	}
	switch cause := context.Cause(waiting); {
	case errors.Is(cause, errServerStopping):
		return errWakeStopped
	case errors.Is(cause, errWorkBound):
		next, _ := n.Asleep()
		return awaited(&NodeAsleepError{Node: n.ID(), NextCheckIn: next})
	default:
		return cause
	}
}

// sentError is a sent request's error: what the stop or the bound cut short as
// that.
func sentError(ctx context.Context, err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, context.Canceled) && isStopping(ctx):
		return errUnfinished
	case errors.Is(err, context.Canceled) && errors.Is(context.Cause(ctx), errWorkBound):
		return context.DeadlineExceeded
	default:
		return err
	}
}

// ended records how the request ended: res its answer, err its failure, logged
// as the route logs one that does not wait.
func (o *wakeRun) ended(ctx context.Context, res any, err error) {
	var (
		doc    json.RawMessage
		detail *string
		status = o.subj.kind.answers()
		phase  = "succeeded"
	)
	if err != nil {
		phase, detail = "failed", ptr(wakeDetail(err))
		log := o.h.log.With(slog.String("wake_operation", o.id))
		if report, ok := reportIDOf(err); ok {
			log = log.With(slog.String("report_id", report))
		}
		asked := requestLineOf(ctx)
		status, doc = wakeProblem(problemDocument(ctx, log, asked.method, asked.path, err))
	}
	var d controllerEventData
	if !o.h.wakes.record(o.id, true, func(op *operation[wakeState]) {
		st := &op.state
		st.phase, st.status, st.problem = phase, status, doc
		switch r := res.(type) {
		case InvokeResult:
			st.judged(err, r.Status, r.ClusterStatus)
		case WriteStatus:
			st.judged(err, r.Status, r.ClusterStatus)
		}
		d = o.event(op)
		d.Detail = detail
	}) {
		return
	}
	o.tell(ctx, d)
}

// asleepBody is node_asleep: the problem and the node with its next check-in.
type asleepBody struct {
	problem
	NodeIDHex   string     `json:"node_id_hex,omitempty"`
	NextCheckIn *time.Time `json:"next_check_in,omitempty"`
}

func writeNodeAsleep(w http.ResponseWriter, r *http.Request, err error) {
	detail := "the device fell asleep again before it had answered; whether the request reached it is not known"
	if _, ok := errors.AsType[*unsentError](err); ok {
		detail = "the device did not wake in time; nothing was sent"
	}
	p := asleepBody{problem: newProblem(r, http.StatusBadGateway, codeNodeAsleep, "The device is asleep", detail)}
	if e, ok := errors.AsType[*NodeAsleepError](err); ok {
		p.NodeIDHex, p.NextCheckIn = hex64(e.Node), optTime(e.NextCheckIn)
	}
	writeProblemBody(w, http.StatusBadGateway, codeNodeAsleep, p)
}

// judged keeps what the node answered for the request.
func (s *wakeState) judged(err error, status uint8, clusterStatus *uint8) {
	if err != nil {
		return
	}
	s.imStatus = ptr(int(status))
	if clusterStatus != nil {
		s.clusterStatus = ptr(int(*clusterStatus))
	}
}

// wakeDetail is a failed request's word for the stream.
func wakeDetail(err error) string {
	switch {
	case errors.Is(err, errWakeCancelled):
		return "cancelled"
	case errors.Is(err, errWakeUnattended):
		return "unattended"
	case errors.Is(err, errWakeNodeGone):
		return "node_gone"
	case errors.Is(err, errWakeStopped), errors.Is(err, errUnfinished):
		return "stopping"
	case errors.Is(err, ErrNodeAsleep):
		return "asleep"
	case errors.Is(err, ErrConflict):
		return "conflict"
	default:
		return progressDetail(err)
	}
}

// wakeProblem is what an operation keeps of a problem document: no detail,
// which may repeat what the node sent or the request carried.
func wakeProblem(doc json.RawMessage) (status int, kept json.RawMessage) {
	var p struct {
		Type        string     `json:"type"`
		Code        string     `json:"code"`
		Title       string     `json:"title"`
		Status      int        `json:"status"`
		ReportID    string     `json:"report_id,omitempty"`
		NodeIDHex   string     `json:"node_id_hex,omitempty"`
		NextCheckIn *time.Time `json:"next_check_in,omitempty"`
	}
	if json.Unmarshal(doc, &p) != nil {
		return http.StatusInternalServerError, nil // problemDocument built none
	}
	kept, _ = json.Marshal(p) //nolint:errchkjson // strings, a number and a time
	return p.Status, kept
}

// loggedError is the failure of an operation that logged it at its end; its
// request, which may be gone by then, does not log it again.
type loggedError struct{ error }

func (e *loggedError) Unwrap() error { return e.error }

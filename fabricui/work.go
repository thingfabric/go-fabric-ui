// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"runtime/debug"
	"slices"
	"sync"
	"time"
)

// detachedTimeout bounds a write that outlives its request.
const detachedTimeout = 2 * time.Minute

// stopGrace is what running work has once the host stops (Options.Done): to
// take back what it wrote, or to come to its end. Its request then answers
// whether it is through or not, so a server's shutdown of five seconds waits
// for it. A handler's own is its grace.
const stopGrace = 4 * time.Second

// stopRule is what the host's stop does to running work.
type stopRule int

const (
	// stopUndo cancels at once: what the work wrote can be taken back, and it
	// has stopGrace for that.
	stopUndo stopRule = iota
	// stopFinish leaves the work alone for stopGrace and cancels it then: what
	// it writes is promised to its end.
	stopFinish
)

var (
	// errServerStopping is the cause of a context the host's stop ended.
	errServerStopping = errors.New("fabricui: the server is stopping")
	// errWorkBound is the cause of a context that ended for taking too long.
	errWorkBound = errors.New("fabricui: the work took too long")
)

// stopping is the 503 of work that the host's stop ends or keeps from
// starting.
func stopping(detail string) error { return serviceUnready("The server is stopping", detail) }

// errUnfinished is run's answer for work that did not end in time: what it
// did is not known here.
var errUnfinished = stopping("the work did not end before the server stopped; read again what stands")

// errOverdue is run's answer for work that hears no context and did not return
// after its bound.
var errOverdue = &apiProblem{http.StatusInternalServerError, codeInternal, "Took too long", "the work did not end in the time it has and may still run; read again what stands. If it does not end, restart the program that serves this page"}

func isStopping(ctx context.Context) bool { return errors.Is(context.Cause(ctx), errServerStopping) }

// work is something a request started that runs apart from it: a client that
// leaves does not end it, the host's stop does, by its rule.
type work struct {
	h      *handler
	ctx    context.Context
	cancel context.CancelCauseFunc
	free   context.CancelFunc
	// expired is closed once the work's time is over; run then waits overrun
	// for it to return.
	expired chan struct{}
	overrun time.Duration

	mu    sync.Mutex
	rule  stopRule
	bound *time.Timer
}

// begin is work in ctx without the request's cancellation, its values kept,
// ended after bound; 0 sets none. The caller ends it with end. After the
// host's stop none begins: 503.
func (h *handler) begin(ctx context.Context, bound time.Duration, rule stopRule) (*work, error) {
	select {
	case <-h.hostDone:
		return nil, stopping("nothing was started: the server is stopping")
	default:
	}
	w := &work{h: h, rule: rule, free: func() {}, expired: make(chan struct{}), overrun: h.grace}
	ctx = context.WithoutCancel(ctx)
	if bound > 0 {
		ctx, w.free = context.WithTimeout(ctx, bound)
		w.bound = time.AfterFunc(bound, w.expire)
	}
	w.ctx, w.cancel = context.WithCancelCause(ctx)
	go w.watch()
	return w, nil
}

// watch ends the work's context when the host stops.
func (w *work) watch() {
	select {
	case <-w.ctx.Done():
		return
	case <-w.h.hostDone:
	}
	w.mu.Lock()
	rule := w.rule
	w.mu.Unlock()
	if rule == stopFinish {
		grace := time.NewTimer(w.h.grace)
		defer grace.Stop()
		select {
		case <-w.ctx.Done():
			return
		case <-grace.C:
		}
	}
	w.cancel(errServerStopping)
}

func (w *work) setRule(r stopRule) {
	w.mu.Lock()
	w.rule = r
	w.mu.Unlock()
}

// limit ends the work's context with cause after d from now, in place of an
// earlier limit.
func (w *work) limit(d time.Duration, cause error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.bound != nil {
		w.bound.Stop()
	}
	w.bound = time.AfterFunc(d, func() {
		w.cancel(cause)
		w.expire()
	})
}

func (w *work) expire() {
	w.mu.Lock()
	defer w.mu.Unlock()
	select {
	case <-w.expired:
	default:
		close(w.expired)
	}
}

// untilDone is ctx, cancelled with errServerStopping when the host stops, for a
// call that ends with its request; release ends the watch for it.
func (h *handler) untilDone(ctx context.Context) (_ context.Context, release func()) {
	ctx, cancel := context.WithCancelCause(ctx)
	go func() {
		select {
		case <-h.hostDone:
			cancel(errServerStopping)
		case <-ctx.Done():
		}
	}()
	return ctx, func() { cancel(nil) }
}

// end frees what the work holds.
func (w *work) end() {
	w.cancel(nil)
	w.free()
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.bound != nil {
		w.bound.Stop()
	}
}

// run is do's answer, waited for no longer than stopGrace once the host
// stops, then errUnfinished, and no longer than the work's overrun once its
// time is over, then errOverdue: do goes on by itself until it returns or the
// host closes what serves it. A panic of do is the caller's.
func run[T any](w *work, do func(context.Context) (T, error)) (T, error) {
	type answer struct {
		res      T
		err      error
		panicked any
	}
	answers := make(chan answer, 1)
	go func() {
		var a answer
		defer func() {
			if a.panicked = recover(); a.panicked != nil {
				// The caller's stack does not name the place.
				w.h.log.ErrorContext(w.ctx, "fabricui.work.panicked", slog.Any("panic", a.panicked), slog.String("stack", string(debug.Stack())))
			}
			answers <- a
		}()
		a.res, a.err = do(w.ctx)
	}()
	ended := func(a answer) (T, error) {
		if a.panicked != nil {
			panic(a.panicked) // the server's own recovery answers it
		}
		return a.res, a.err
	}
	var (
		late       <-chan time.Time
		unfinished error
		reason     string
	)
	stop, expired := w.h.hostDone, w.expired
	for {
		select {
		case a := <-answers:
			return ended(a)
		case <-stop:
			stop, expired = nil, nil
			late, unfinished, reason = time.After(w.h.grace), errUnfinished, "the server stopped before the work had ended"
		case <-expired:
			expired = nil
			late, unfinished, reason = time.After(w.overrun), errOverdue, "the work did not end in its time"
		case <-late:
			w.h.log.WarnContext(w.ctx, "fabricui.work.unfinished", slog.String("reason", reason))
			var none T
			return none, unfinished
		}
	}
}

// finish runs a write to its end, whether or not its request's client stays:
// detachedTimeout at most, and stopGrace once the host stops. What the stop
// cut short answers 503.
func finish[T any](ctx context.Context, h *handler, do func(context.Context) (T, error)) (T, error) {
	var none T
	w, err := h.begin(ctx, detachedTimeout, stopFinish)
	if err != nil {
		return none, err
	}
	defer w.end()
	return settle(w, do)
}

// settle is run, a cancellation by the host's stop answered 503.
func settle[T any](w *work, do func(context.Context) (T, error)) (T, error) {
	res, err := run(w, do)
	if err != nil && isStopping(w.ctx) && errors.Is(err, context.Canceled) {
		return res, errUnfinished
	}
	return res, err
}

// finishErr is finish for a write without an answer of its own.
func finishErr(ctx context.Context, h *handler, do func(context.Context) error) error {
	_, err := finish(ctx, h, func(ctx context.Context) (struct{}, error) { return struct{}{}, do(ctx) })
	return err
}

// turnWait is how long work waits for the one before it.
const turnWait = 30 * time.Second

// inTurn is [finish] for work of which one at a time runs: who sends into turn
// has it. The work's time begins when its turn has come; busy is the answer
// when it does not come.
func inTurn[T any](ctx context.Context, h *handler, turn chan struct{}, busy error, do func(context.Context) (T, error)) (T, error) {
	var none T
	w, err := h.begin(ctx, 0, stopFinish)
	if err != nil {
		return none, err
	}
	defer w.end()
	return settle(w, func(ctx context.Context) (T, error) {
		wait := time.NewTimer(turnWait)
		defer wait.Stop()
		stopped := stopping("nothing was written: the server is stopping")
		select {
		case turn <- struct{}{}:
		case <-h.hostDone:
			return none, stopped
		case <-wait.C:
			return none, busy
		}
		defer func() { <-turn }()
		select {
		case <-h.hostDone:
			return none, stopped
		default:
		}
		w.limit(detachedTimeout, errWorkBound)
		return do(ctx)
	})
}

// turns are turns by key. It holds those that are used.
type turns struct {
	mu sync.Mutex
	by map[string]*keyedTurn
}

type keyedTurn struct {
	turn  chan struct{}
	users int
}

// of is key's turn; leave ends its use.
func (t *turns) of(key string) (turn chan struct{}, leave func()) {
	t.mu.Lock()
	defer t.mu.Unlock()
	k := t.by[key]
	if k == nil {
		k = &keyedTurn{turn: make(chan struct{}, 1)}
		if t.by == nil {
			t.by = map[string]*keyedTurn{}
		}
		t.by[key] = k
	}
	k.users++
	return k.turn, func() {
		t.mu.Lock()
		defer t.mu.Unlock()
		k.users--
		if k.users == 0 {
			delete(t.by, key)
		}
	}
}

// The bounds of every [operations]: how many that ended are kept, and for how
// long.
const (
	keptEnds    = 32
	keptEndsFor = 15 * time.Minute
)

var (
	errOperationTaken   = &apiProblem{http.StatusConflict, codeConflict, "The operation is known already", "an operation with the id runs or ran a short while ago"}
	errOperationUnknown = &apiProblem{http.StatusNotFound, codeNotFound, "No such operation", "no operation with the id runs"}
	errOperationHeld    = &apiProblem{http.StatusConflict, codeConflict, "Too late to cancel", "the operation is past the point where it can be cancelled; it ends by itself"}
)

// operations is work with an id: what runs and what ended last, for a client
// that lost the answer or missed events. It is this process's. P is what an
// operation of the kind keeps beside its times.
type operations[P any] struct {
	// limit is how many run at once; full refuses one more.
	limit int
	full  error
	// clash refuses one that cannot run beside a running one; nil is none.
	clash func(running *operation[P], next P) error
	// now is the clock; nil is the system's.
	now func() time.Time

	mu sync.Mutex
	by map[string]*operation[P]
}

type operation[P any] struct {
	id string
	// cancel ends the running work; held refuses that.
	cancel context.CancelCauseFunc
	held   bool
	// stopped says that stop ended it, so hold refuses.
	stopped bool
	// seq numbers the operation's events.
	seq     int
	started time.Time
	// ended is zero while it runs.
	ended time.Time
	state P
}

// stop ends the running operation with cause; the caller holds the lock and has
// seen that it is not held.
func (op *operation[P]) stop(cause error) {
	op.stopped = true
	op.cancel(cause)
}

func (o *operations[P]) clock() time.Time {
	if o.now != nil {
		return o.now()
	}
	return time.Now()
}

// forget drops the ends that are too old or too many; the caller holds mu.
func (o *operations[P]) forget() {
	var ends []*operation[P]
	for id, op := range o.by {
		switch {
		case op.ended.IsZero():
		case o.clock().Sub(op.ended) >= keptEndsFor:
			delete(o.by, id)
		default:
			ends = append(ends, op)
		}
	}
	slices.SortFunc(ends, func(a, b *operation[P]) int { return a.ended.Compare(b.ended) })
	for len(ends) > keptEnds {
		delete(o.by, ends[0].id)
		ends = ends[1:]
	}
}

// begin adds an operation: refused while its id is known, so that a repeated
// request does not run twice, beside one it clashes with, and while too many
// run.
func (o *operations[P]) begin(id string, cancel context.CancelCauseFunc, state P) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.forget()
	if _, taken := o.by[id]; taken {
		return errOperationTaken
	}
	running := 0
	for _, op := range o.by {
		if !op.ended.IsZero() {
			continue
		}
		running++
		if o.clash == nil {
			continue
		}
		if err := o.clash(op, state); err != nil {
			return err
		}
	}
	if running >= o.limit {
		return o.full
	}
	if o.by == nil {
		o.by = map[string]*operation[P]{}
	}
	o.by[id] = &operation[P]{id: id, cancel: cancel, started: o.clock(), state: state}
	return nil
}

// record is the operation's next event: it raises seq and has fn change the
// operation and make the event, under the lock. end marks the last one. False
// for one that is not known or ended.
func (o *operations[P]) record(id string, end bool, fn func(*operation[P])) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	op := o.by[id]
	if op == nil || !op.ended.IsZero() {
		return false
	}
	op.seq++
	if end {
		op.ended, op.cancel, op.held = o.clock(), nil, true
	}
	fn(op)
	return true
}

// hold is the operation's point of no return: from now on stop refuses. False
// when stop came first or the operation ended. The two exclude each other, so
// what stop ended was never held. It is the operation's next event as record
// is.
func (o *operations[P]) hold(id string, fn func(*operation[P])) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	op := o.by[id]
	if op == nil || op.stopped || !op.ended.IsZero() {
		return false
	}
	op.seq++
	op.held = true
	fn(op)
	return true
}

// get hands fn the operation under the lock; false for one that is not known.
func (o *operations[P]) get(id string, fn func(op *operation[P], now time.Time)) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.forget()
	op, ok := o.by[id]
	if !ok || op.seq == 0 {
		return false
	}
	fn(op, o.clock())
	return true
}

// each hands fn every operation under the lock: those that run, then those
// that ended, the newest first.
func (o *operations[P]) each(fn func(op *operation[P], now time.Time)) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.forget()
	all := make([]*operation[P], 0, len(o.by))
	for _, op := range o.by {
		if op.seq > 0 {
			all = append(all, op)
		}
	}
	slices.SortFunc(all, func(a, b *operation[P]) int {
		switch {
		case a.ended.IsZero() != b.ended.IsZero():
			if a.ended.IsZero() {
				return -1
			}
			return 1
		case a.ended.IsZero():
			return b.started.Compare(a.started)
		default:
			return b.ended.Compare(a.ended)
		}
	})
	for _, op := range all {
		fn(op, o.clock())
	}
}

// stop tells a running operation to end with cause: refused when none with
// the id runs, and while the operation is held.
func (o *operations[P]) stop(id string, cause error) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	op, ok := o.by[id]
	switch {
	case !ok || !op.ended.IsZero():
		return errOperationUnknown
	case op.held:
		return errOperationHeld
	}
	op.stop(cause)
	return nil
}

// stopWhere stops every running operation that match says yes to. One that is
// held is left to end.
func (o *operations[P]) stopWhere(match func(P) bool, cause error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	for _, op := range o.by {
		if op.ended.IsZero() && !op.held && match(op.state) {
			op.stop(cause)
		}
	}
}

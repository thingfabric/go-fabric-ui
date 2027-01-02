// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

const (
	// maxCommissionings is how many run at once.
	maxCommissionings = 4
	// commissionGrace is what a commissioning has beyond its own bounds: what
	// follows CommissioningComplete hears none of them.
	commissionGrace = 2 * time.Minute
)

var errCommissioningsFull = &apiProblem{http.StatusConflict, codeCommissioningTooMany, "Too many commissionings", fmt.Sprintf("%d commissionings run already; wait until one has ended", maxCommissionings)}

// errCommissioningCancelled is the cause of a context that
// cancelCommissioningOperation ended.
var errCommissioningCancelled = errors.New("fabricui: the commissioning was cancelled")

// commissioning is what a commissioning keeps: never the code, a passcode or a
// credential.
type commissioning struct {
	phase    string
	steps    []pairingStep
	ble      *bleDecision
	node     *string
	warnings []string
	// problem is keptProblem of the document the request answered.
	problem json.RawMessage
}

// commissioningOperation is the contract's CommissioningOperation. The
// generated type's Problem writes terms_required's members into every problem.
type commissioningOperation struct {
	CommissioningID string          `json:"commissioning_id"`
	Seq             int             `json:"seq"`
	StartedAt       time.Time       `json:"started_at"`
	EndedAt         *time.Time      `json:"ended_at,omitempty"`
	Phase           string          `json:"phase"`
	Cancellable     bool            `json:"cancellable"`
	Steps           []pairingStep   `json:"steps"`
	BLE             *bleDecision    `json:"ble,omitempty"`
	NodeIDHex       *string         `json:"node_id_hex,omitempty"`
	Warnings        []string        `json:"warnings,omitempty"`
	Problem         json.RawMessage `json:"problem,omitempty"`
}

func commissioningOf(op *operation[commissioning], _ time.Time) commissioningOperation {
	return commissioningOperation{
		CommissioningID: op.id, Seq: op.seq, StartedAt: op.started.UTC(), EndedAt: optTime(op.ended),
		Phase: op.state.phase, Cancellable: !op.held, Steps: append([]pairingStep{}, op.state.steps...), BLE: op.state.ble,
		NodeIDHex: op.state.node, Warnings: op.state.warnings, Problem: op.state.problem,
	}
}

func (o commissioningOperation) VisitGetCommissioningOperationResponse(w http.ResponseWriter) error {
	writeJSON(w, o)
	return nil
}

// commissioningOperationList is the contract's CommissioningOperationList.
type commissioningOperationList struct {
	Operations []commissioningOperation `json:"operations"`
}

func (l commissioningOperationList) VisitListCommissioningOperationsResponse(w http.ResponseWriter) error {
	writeJSON(w, l)
	return nil
}

func (s *controllerServer) ListCommissioningOperations(context.Context, api.ListCommissioningOperationsRequestObject) (api.ListCommissioningOperationsResponseObject, error) {
	out := commissioningOperationList{Operations: []commissioningOperation{}}
	s.h.commissionings.each(func(op *operation[commissioning], now time.Time) {
		out.Operations = append(out.Operations, commissioningOf(op, now))
	})
	return out, nil
}

func (s *controllerServer) GetCommissioningOperation(_ context.Context, r api.GetCommissioningOperationRequestObject) (api.GetCommissioningOperationResponseObject, error) {
	if !commissioningIDPattern.MatchString(r.Operation) {
		return nil, badRequest("operation: not 1 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	var out commissioningOperation
	if !s.h.commissionings.get(r.Operation, func(op *operation[commissioning], now time.Time) { out = commissioningOf(op, now) }) {
		return nil, &apiProblem{http.StatusNotFound, codeNotFound, "No such operation", "no commissioning with the id runs, and none is known to have ended; the node list shows what stands"}
	}
	return out, nil
}

func (s *controllerServer) CancelCommissioningOperation(_ context.Context, r api.CancelCommissioningOperationRequestObject) (api.CancelCommissioningOperationResponseObject, error) {
	if !commissioningIDPattern.MatchString(r.Operation) {
		return nil, badRequest("operation: not 1 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	if err := s.h.commissionings.stop(r.Operation, errCommissioningCancelled); err != nil {
		return nil, err
	}
	return api.CancelCommissioningOperation204Response{}, nil
}

// commissionNode runs one commissioning of a checked request, apart from it:
// the device is on its way through the steps whether or not the browser that
// asked stays. Its steps and its end are commissioning_progress events and the
// operation's record. It can be cancelled, and the host's stop cancels it,
// until the source says that the device is asked to join for good
// (PairOptions.Committed).
func (s *controllerServer) commissionNode(ctx context.Context, b *api.CommissionRequest, code string) (ControllerNode, error) { //nolint:contextcheck // the commissioning outlives the request by design
	id := newCommissioningID()
	if b.CommissioningID != nil {
		id = *b.CommissioningID
	}
	w, err := s.h.begin(ctx, 0, stopUndo)
	if err != nil {
		return nil, err
	}
	defer w.end()
	if err := s.h.commissionings.begin(id, w.cancel, commissioning{}); err != nil {
		return nil, err
	}
	bound := defaultCommissionTimeout
	opts := pairOptionsOf(b)
	runCtx, cancel := w.ctx, context.CancelFunc(func() {})
	switch {
	case b.TimeoutSeconds != nil:
		bound = time.Duration(*b.TimeoutSeconds) * time.Second
		runCtx, cancel = context.WithTimeout(w.ctx, bound)
	case code == "":
		// go-fabric bounds a discovered device's commissioning by its context
		// and the device's own budgets only, and by the context only until
		// CommissioningComplete is started; from there each exchange's response
		// timeout bounds it (controller/commissioner/flow.go:393-406 at v0.52.0).
		runCtx, cancel = context.WithTimeout(w.ctx, bound)
	default:
		// The search for a code's device has a bound of the source's own, and
		// the steps after it theirs: one deadline around both would take from
		// the steps what the search took.
		opts.CommissionTimeout = defaultCommissionTimeout
		opts.Search = func(_ context.Context, search time.Duration) {
			w.limit(search+defaultCommissionTimeout+commissionGrace, errWorkBound)
		}
	}
	defer cancel()
	w.limit(bound+commissionGrace, errWorkBound)

	var warnings []string
	publish := func(ctx context.Context, d controllerEventData, change func(*operation[commissioning])) {
		if !s.h.commissionings.record(id, *d.Phase != "started", func(op *operation[commissioning]) {
			op.state.phase = *d.Phase
			if change != nil {
				change(op)
			}
			d.CommissioningID, d.Seq, d.Cancellable = &id, ptr(op.seq), ptr(!op.held)
		}) {
			return
		}
		s.h.ctrlHub.Publish(context.WithoutCancel(ctx), Event{Type: EventCommissioningProgress, Data: d})
	}
	started := func() controllerEventData { return controllerEventData{Phase: ptr("started")} }
	// Each step the source reports is a started event with the step: a client
	// that reads the phase alone sees "started".
	opts.Progress = func(ctx context.Context, st PairingStep) {
		d := started()
		d.Step = pairingStepOf(st)
		publish(ctx, d, func(op *operation[commissioning]) { op.state.reached(*d.Step) })
	}
	// The source's BLE decision is a started event with ble, once, before the
	// first step: a reason word, nothing from the request.
	opts.Transport = func(ctx context.Context, t BLEDecision) {
		d := started()
		d.BLE = &bleDecision{Used: t.Used, Reason: string(t.Reason)}
		publish(ctx, d, func(op *operation[commissioning]) { op.state.ble = d.BLE })
	}
	opts.Committed = func(ctx context.Context) {
		w.setRule(stopFinish)
		publish(ctx, started(), func(op *operation[commissioning]) { op.held = true })
	}
	opts.Warning = func(_ context.Context, k PairWarning) { warnings = append(warnings, string(k)) }
	publish(ctx, started(), nil)
	fail := func(ctx context.Context, err error) {
		doc := keptProblem(problemDocument(ctx, slog.New(slog.DiscardHandler), http.MethodPost, s.h.prefix+"/controller/commission", err))
		d := controllerEventData{Phase: ptr("failed"), Detail: ptr(progressDetail(err))}
		if report, ok := reportIDOf(err); ok {
			d.ReportID = &report
		}
		publish(ctx, d, func(op *operation[commissioning]) { op.state.problem = doc })
	}
	// A source that panics leaves no commissioning that runs for ever.
	returned := false
	defer func() {
		if !returned {
			fail(w.ctx, errors.New("the source panicked"))
		}
	}()

	n, err := run(w, func(ctx context.Context) (ControllerNode, error) {
		n, err := s.pair(runCtx, b, code, opts)
		if err != nil {
			err = s.commissioningError(ctx, err)
			fail(ctx, err)
			return nil, err
		}
		d := controllerEventData{Phase: ptr("succeeded"), NodeIDHex: ptr(hex64(n.ID())), Warnings: warnings}
		publish(ctx, d, func(op *operation[commissioning]) { op.state.node, op.state.warnings = d.NodeIDHex, warnings })
		return n, nil
	})
	returned = true
	if errors.Is(err, errUnfinished) {
		// No event and no end: whether the device joined is not known here.
		return nil, stopping(commissionStopped)
	}
	return n, err
}

// commissionStopped is the 503's detail of a commissioning the stop ended.
const commissionStopped = "the commissioning was ended by the stop; the node list shows what stands"

// reached puts a step's report into the list: a step's last phase counts.
func (c *commissioning) reached(st pairingStep) {
	i := slices.IndexFunc(c.steps, func(o pairingStep) bool { return o.Number == st.Number && o.Sub == st.Sub && o.Name == st.Name })
	if i < 0 {
		c.steps = append(c.steps, st)
		return
	}
	c.steps[i] = st
}

// pair is the source's commissioning of what the request names.
func (s *controllerServer) pair(ctx context.Context, b *api.CommissionRequest, code string, opts PairOptions) (ControllerNode, error) {
	if code != "" {
		return s.src.Pair(ctx, code, opts)
	}
	d := Discovered{InstanceName: b.Discovered.InstanceName}
	if b.Discovered.LongDiscriminator != nil {
		// 0 is a valid discriminator, told from "not sent" by the flag.
		d.LongDiscriminator = uint16(*b.Discovered.LongDiscriminator) //nolint:gosec // range-checked by CommissionNode
		d.HasLongDiscriminator = true
	}
	return s.src.CommissionDiscovered(ctx, d, uint32(*b.Passcode), opts) //nolint:gosec // range-checked by CommissionNode
}

// commissioningProblem is a commissioning's own refusal or failure: its
// problem, its word for the stream, and the source's error, whose report id it
// keeps.
type commissioningProblem struct {
	apiProblem
	word string
	err  error
}

func (p *commissioningProblem) Error() string { return p.apiProblem.Error() }

func (p *commissioningProblem) Unwrap() []error { return []error{&p.apiProblem, p.err} }

// commissioningError is the source's error as the commissioning's problem: a
// device that may have joined is that whatever ended the wait for it, else by
// the reason its context ended when that is the error, else by the source's
// kinds.
func (s *controllerServer) commissioningError(ctx context.Context, err error) error {
	own := func(status int, code, title, detail, word string) error {
		return &commissioningProblem{apiProblem{status, code, title, detail}, word, err}
	}
	if errors.Is(err, ErrCommissioningUnconfirmed) {
		return own(http.StatusBadGateway, codeCommissioningUnconfirmed, "Not confirmed", "the device did not answer the last message; it may have joined. If its code no longer works, it needs a factory reset", "unconfirmed")
	}
	if errors.Is(err, context.Canceled) {
		cause := context.Cause(ctx)
		switch {
		case errors.Is(cause, errCommissioningCancelled):
			return own(http.StatusConflict, codeCommissioningCancelled, "Cancelled", "the commissioning was cancelled", "cancelled")
		case errors.Is(cause, errServerStopping):
			return own(http.StatusServiceUnavailable, codeServiceUnready, "The server is stopping", commissionStopped, "stopping")
		case errors.Is(cause, errWorkBound):
			return own(http.StatusBadGateway, codeNodeError, "The node failed", "the commissioning took too long", "timeout")
		}
	}
	switch {
	case errors.Is(err, ErrAlreadyCommissioned):
		return own(http.StatusConflict, codeAlreadyCommissioned, "Already commissioned", "the node list shows the device already", "already_commissioned")
	case errors.Is(err, ErrAlreadyOnFabric):
		return own(http.StatusConflict, codeAlreadyOnFabric, "Already on the fabric", "the device holds this controller's fabric already. It may be a node of the list; only when it is not, it needs a factory reset", "already_on_fabric")
	case errors.Is(err, ErrConflict):
		return own(http.StatusConflict, codeConflict, "The controller is busy with the device", err.Error(), "conflict")
	}
	return err
}

// problemDocument is the problem controllerError answers for err to a request of
// method and path; its log line goes to log.
func problemDocument(ctx context.Context, log *slog.Logger, method, path string, err error) json.RawMessage {
	r, rerr := http.NewRequestWithContext(ctx, method, path, http.NoBody)
	if rerr != nil {
		return nil // a route's own method and path
	}
	w := &capture{header: http.Header{}}
	(&handler{log: log}).controllerError(w, r, err)
	return bytes.TrimSpace(w.body.Bytes())
}

// keptProblem is a problem document without its texts about this one failure:
// a source's error text may repeat what the device sent, and the record
// outlives the request that asked. The members of terms_required stay, which
// the repetition needs.
func keptProblem(doc json.RawMessage) json.RawMessage {
	var p struct {
		Type             string          `json:"type"`
		Code             string          `json:"code"`
		Title            string          `json:"title"`
		Status           int             `json:"status"`
		ReportID         string          `json:"report_id,omitempty"`
		Version          *uint16         `json:"version,omitempty"`
		Acknowledgements json.RawMessage `json:"acknowledgements,omitempty"`
		Deadline         json.RawMessage `json:"deadline,omitempty"`
	}
	if json.Unmarshal(doc, &p) != nil {
		return nil // problemDocument built none
	}
	kept, _ := json.Marshal(p) //nolint:errchkjson // strings, numbers and what was JSON
	return kept
}

// capture is an answer kept in memory.
type capture struct {
	header http.Header
	body   bytes.Buffer
}

func (c *capture) Header() http.Header         { return c.header }
func (c *capture) Write(b []byte) (int, error) { return c.body.Write(b) }
func (c *capture) WriteHeader(int)             {}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// linkHandler is a handler over the in-memory controller with the nodes that
// show links.
func linkHandler(t *testing.T) (*handler, *http.ServeMux, *MemoryController) {
	t.Helper()
	h, mux, m := controllerHandler(t, nil)
	m.AddLinkSample()
	return h, mux, m
}

// stubLinks is the in-memory link source with some calls replaced.
type stubLinks struct {
	LinkSource
	apply  func(ctx context.Context, approve func([]LinkChange) error) (LinkResult, error)
	remove func(ctx context.Context) (LinkResult, error)
	// removeSteps is remove with the progress function.
	removeSteps func(ctx context.Context, progress func(context.Context, LinkStep)) (LinkResult, error)
	plan        func(ctx context.Context) ([]LinkChange, error)
}

func (l stubLinks) Plan(ctx context.Context, req LinkRequest) ([]LinkChange, error) {
	if l.plan == nil {
		return l.LinkSource.Plan(ctx, req)
	}
	return l.plan(ctx)
}

func (l stubLinks) Apply(ctx context.Context, req LinkRequest, wait time.Duration, approve func([]LinkChange) error, progress func(context.Context, LinkStep)) (LinkResult, error) {
	if l.apply == nil {
		return l.LinkSource.Apply(ctx, req, wait, approve, progress)
	}
	return l.apply(ctx, approve)
}

func (l stubLinks) Remove(ctx context.Context, req LinkRemoval, wait time.Duration, progress func(context.Context, LinkStep)) (LinkResult, error) {
	if l.removeSteps != nil {
		return l.removeSteps(ctx, progress)
	}
	if l.remove == nil {
		return l.LinkSource.Remove(ctx, req, wait, progress)
	}
	return l.remove(ctx)
}

type stubLinkController struct {
	*MemoryController
	links stubLinks
}

func (c stubLinkController) Links() LinkSource { return c.links }

func stubHandler(t *testing.T, l stubLinks) (*handler, *http.ServeMux) {
	t.Helper()
	m := NewMemoryController()
	m.AddLinkSample()
	l.LinkSource = m.Links()
	return newTestHandler(t, testOptions{noNode: true, controller: stubLinkController{m, l}})
}

// linkEvents records every link_progress of h.
func linkEvents(t *testing.T, h *handler) *recorder {
	t.Helper()
	r := &recorder{}
	t.Cleanup(h.ctrlHub.Subscribe(func(ctx context.Context, ev Event) {
		if ev.Type == EventLinkProgress {
			r.add(ctx, ev)
		}
	}))
	return r
}

func (r *recorder) progress() []api.LinkProgress {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]api.LinkProgress, 0, len(r.events))
	for _, e := range r.events {
		out = append(out, e.Data.(api.LinkProgress))
	}
	return out
}

// stepOf is an event's step, "" without one.
func stepOf(p api.LinkProgress) LinkStepKind {
	if p.Step == nil {
		return ""
	}
	return LinkStepKind(*p.Step)
}

// planned puts the plan of the fixture's request into it, as a page does with
// planLinks' answer: with -update the digest follows the changes.
func planned(t *testing.T, mux http.Handler, name string) {
	t.Helper()
	if !*update {
		return
	}
	f, path := readFixture(t, name)
	var body map[string]any
	if err := json.Unmarshal(f.Request.Body, &body); err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(map[string]any{"source": body["source"], "targets": body["targets"]})
	var plan api.LinkPlan
	rec := do(t, mux, http.MethodPost, "/controller/links/plan", string(b))
	if err := json.Unmarshal(rec.Body.Bytes(), &plan); err != nil || plan.Plan == "" {
		t.Fatalf("plan %d %s", rec.Code, rec.Body)
	}
	body["plan"] = plan.Plan
	f.Request.Body, _ = json.Marshal(body)
	writeFixture(t, path, &f)
}

func TestLinkFixtures(t *testing.T) {
	for _, name := range []string{
		"controller-links.200",
		"controller-links-endpoints.200",
		"controller-links-plan.200",
		"controller-links-plan.200-empty",
		"controller-links-plan.400",
		"controller-links-plan.404",
		"controller-links-plan.409-not-bindable",
		"controller-links-plan.409-not-read",
		"controller-links-remove.200",
		"controller-links-remove.409-grant-needed",
		"controller-links-cancel.404",
		"controller-links-check.200-silent",
	} {
		t.Run(name, func(t *testing.T) {
			_, mux, _ := linkHandler(t)
			runFixture(t, mux, name)
		})
	}
	for name, limit := range map[string]int{"controller-links-plan.409-acl-full": 1, "controller-links-plan.409-limits-unknown": -1} {
		t.Run(name, func(t *testing.T) {
			_, mux, m := linkHandler(t)
			m.LinkEntries = limit
			runFixture(t, mux, name)
		})
	}
	t.Run("controller-links-create.200", func(t *testing.T) {
		_, mux, _ := linkHandler(t)
		planned(t, mux, "controller-links-create.200")
		runFixture(t, mux, "controller-links-create.200")
	})
	t.Run("controller-links-check.200-not-observable", func(t *testing.T) {
		_, mux, m := linkHandler(t)
		m.nodes[0x22].disabled = true
		runFixture(t, mux, "controller-links-check.200-not-observable")
		// Beside one that reports, it is named.
		rec := do(t, mux, http.MethodPost, "/controller/links/check", `{"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["6"]},{"node_id_hex":"11","endpoint":1,"clusters_hex":["6"]}],"timeout_seconds":1}`)
		if want := `{"not_observable":[{"endpoint":1,"node_id_hex":"0000000000000022"}],"state":"silent"}`; strings.TrimSpace(rec.Body.String()) != want {
			t.Errorf("%s, want %s", rec.Body, want)
		}
	})
	t.Run("controller-links-check.200", func(t *testing.T) {
		_, mux, m := linkHandler(t)
		stop := make(chan struct{})
		defer close(stop)
		go func() {
			for {
				select {
				case <-stop:
					return
				case <-time.After(10 * time.Millisecond):
					m.publish(context.Background(), ControllerEvent{Type: EventNodeUpdated, Node: 0x22})
				}
			}
		}()
		runFixture(t, mux, "controller-links-check.200")
	})
}

// A failed step of a creation takes back what was written: the answer says
// that nothing changed, or what stands and that the removal takes it off.
func TestLinkFixtures_CreateFails(t *testing.T) {
	refuse := func(kinds ...LinkStepKind) func(context.Context, LinkStep) error {
		return func(_ context.Context, st LinkStep) error {
			if slices.Contains(kinds, st.Kind) {
				return fmt.Errorf("%w: status 0x01", ErrNodeFailed)
			}
			return nil
		}
	}
	for name, c := range map[string]struct {
		prepare func(h *handler, m *MemoryController)
		before  bool // the lists are as before afterwards
	}{
		"controller-links-create.502-failed": {func(_ *handler, m *MemoryController) { m.OnLinkStep = refuse(LinkStepWriteBinding) }, true},
		"controller-links-create.502-stands": {func(_ *handler, m *MemoryController) {
			m.OnLinkStep = refuse(LinkStepWriteBinding, LinkStepWithdraw)
		}, false},
		"controller-links-create.409-binding-full": {func(_ *handler, m *MemoryController) {
			m.OnLinkStep = func(_ context.Context, st LinkStep) error {
				if st.Kind == LinkStepWriteBinding {
					return ErrLinkBindingFull
				}
				return nil
			}
		}, true},
		"controller-links-create.409-cancelled": {func(h *handler, m *MemoryController) {
			m.OnLinkStep = func(_ context.Context, st LinkStep) error {
				if st.Kind == LinkStepAwaitWake && h.linkOps.stop("page-0001", errLinkCancelled) != nil {
					return errors.New("the operation is not running")
				}
				return nil
			}
		}, true},
		"controller-links-create.409-plan-changed": {func(_ *handler, m *MemoryController) {
			// Someone else links the first target meanwhile.
			_, _ = m.nodes[0x21].Write(context.Background(), AttributePath{2, clusterBinding, attributeBinding}, json.RawMessage(
				`[{"node":34,"endpoint":1,"cluster":6,"fabricIndex":1}]`), WriteOptions{})
		}, false},
		"controller-links-create.409-conflict": {func(h *handler, _ *MemoryController) { _ = h.linkOps.begin("page-0001", func(error) {}, linkRun{}) }, true},
	} {
		t.Run(name, func(t *testing.T) {
			h, mux, m := linkHandler(t)
			planned(t, mux, name)
			c.prepare(h, m)
			lists := func() string {
				return string(m.nodes[0x11].spec.values[AttributePath{0, clusterAccessControl, attributeACL}]) + string(m.nodes[0x21].spec.values[AttributePath{2, clusterBinding, attributeBinding}])
			}
			was := normaliseLists(t, lists())
			events := linkEvents(t, h)
			rec := runFixture(t, mux, name)
			p := problemOf(t, rec)
			if got := normaliseLists(t, lists()); (got == was) != c.before && !strings.HasSuffix(name, "plan-changed") {
				t.Errorf("the lists after it\n%s\nbefore it\n%s", got, was)
			}
			if strings.HasSuffix(name, "conflict") {
				if len(events.progress()) != 0 {
					t.Error("a refused id published events of the running operation")
				}
				return
			}
			// The last event repeats the answer.
			var body linkProblemBody
			_ = json.Unmarshal(rec.Body.Bytes(), &body)
			got := events.progress()
			last := got[len(got)-1]
			if last.Phase != "failed" || last.Code == nil || *last.Code != p.Code || string(mustJSON(last.LinkOutcome)) != string(mustJSON(body.LinkOutcome)) || got[0].Phase != "started" {
				t.Errorf("events %s, problem %s", mustJSON(got), rec.Body)
			}
			if rec := do(t, mux, http.MethodDelete, "/controller/links/operations/page-0001", ""); rec.Code != http.StatusNotFound {
				t.Errorf("cancel after the end: %d", rec.Code)
			}
		})
	}
}

// normaliseLists compares lists by value: an entry added and taken back leaves
// the JSON written anew.
func normaliseLists(t *testing.T, s string) string {
	t.Helper()
	var out []string
	dec := json.NewDecoder(strings.NewReader(s))
	for dec.More() {
		var v []map[string]any
		if err := dec.Decode(&v); err != nil {
			t.Fatal(err)
		}
		for _, e := range v {
			for k, x := range e {
				if x == nil {
					delete(e, k)
				}
			}
		}
		out = append(out, string(mustJSON(v)))
	}
	return strings.Join(out, "\n")
}

// The failures only a device's own behaviour makes: a write that got no
// answer, a list that changed after the Bindings went, a node that slept on.
func TestLinkFixtures_Outcomes(t *testing.T) {
	onOff := datatype.ClusterID(6)
	grant := func(state LinkGrantStanding, err error) []LinkGrantOutcome {
		return []LinkGrantOutcome{{Subject: 0x21, Target: LinkEnd{0x22, 1}, Cluster: &onOff, State: state, Err: err}}
	}
	for name, err := range map[string]*LinkFailure{
		"controller-links-create.502-asleep": {
			Outcome: LinkOutcome{Stage: LinkStageBinding, Node: 0x21, Binding: LinkBindingUnchanged, Grants: grant(LinkGrantGone, nil)}, Err: ErrLinkNodeAsleep,
		},
		"controller-links-remove.409-changed": {
			Outcome: LinkOutcome{Stage: LinkStageACL, Node: 0x22, Binding: LinkBindingWritten, Grants: grant(LinkGrantStands, nil)}, Err: ErrLinkPlanChanged,
		},
		"controller-links-remove.502-unconfirmed": {
			Outcome: LinkOutcome{Stage: LinkStageACL, Node: 0x22, Binding: LinkBindingWritten, Grants: grant(LinkGrantUnconfirmed, errors.New("no answer"))},
			Err:     fmt.Errorf("%w: no answer", ErrNodeFailed),
		},
	} {
		t.Run(name, func(t *testing.T) {
			_, mux := stubHandler(t, stubLinks{
				apply:  func(context.Context, func([]LinkChange) error) (LinkResult, error) { return LinkResult{}, err },
				remove: func(context.Context) (LinkResult, error) { return LinkResult{}, err },
			})
			runFixture(t, mux, name)
		})
	}
}

// changed and recovery for every outcome, of a creation and of a removal.
func TestLinkOutcome_ChangedAndRecovery(t *testing.T) {
	type want struct {
		changed  bool
		recovery api.LinkOutcomeRecovery
	}
	retry, undo := api.LinkOutcomeRecoveryRetry, api.LinkOutcomeRecoveryUndo
	for _, c := range []struct {
		binding        LinkBindingOutcome
		grant          LinkGrantStanding // "" for none
		create, remove want
	}{
		{LinkBindingUnchanged, "", want{false, retry}, want{false, retry}},
		{LinkBindingUnchanged, LinkGrantGone, want{false, retry}, want{true, retry}},
		{LinkBindingUnchanged, LinkGrantStands, want{true, undo}, want{false, retry}},
		{LinkBindingUnchanged, LinkGrantUnconfirmed, want{true, undo}, want{true, retry}},
		{LinkBindingUnchanged, LinkGrantNeeded, want{true, retry}, want{true, retry}},
		{LinkBindingRestored, LinkGrantGone, want{false, retry}, want{true, retry}},
		{LinkBindingWritten, LinkGrantStands, want{true, undo}, want{true, retry}},
		{LinkBindingPartial, LinkGrantGone, want{true, undo}, want{true, retry}},
		{LinkBindingUnknown, LinkGrantGone, want{true, undo}, want{true, retry}},
	} {
		o := LinkOutcome{Stage: LinkStageACL, Binding: c.binding}
		if c.grant != "" {
			o.Grants = []LinkGrantOutcome{{State: c.grant}}
		}
		for create, w := range map[bool]want{true: c.create, false: c.remove} {
			if got := linkOutcome(memoryNames(), &o, create); (want{got.Changed, got.Recovery}) != w {
				t.Errorf("%s, grant %q, create %v: %v %s, want %+v", c.binding, c.grant, create, got.Changed, got.Recovery, w)
			}
		}
	}
}

// memoryNames names clusters for nodes the in-memory controller holds or not.
func memoryNames() linkNames { return (&controllerServer{src: NewMemoryController()}).linkNames() }

// A link's cluster is named in the version of the target, which serves it; of
// the source for a target the controller does not hold.
func TestLinkNames_TheTargetsVersion(t *testing.T) {
	const at16, at17, unknown datatype.NodeID = 1, 2, 3
	src := versionedNodes{MemoryController: NewMemoryController(), stated: map[datatype.NodeID]uint32{at16: 0x01060100, at17: 0x01070000}}
	names := (&controllerServer{src: src}).linkNames()
	smoke := datatype.ClusterID(0x0434) // SmokeConcentrationMeasurement, new in Matter 1.7
	for _, c := range []struct {
		target, source datatype.NodeID
		want           string
	}{
		{at17, at16, "SmokeConcentrationMeasurement"},
		{at16, at17, ""},
		{unknown, at17, "SmokeConcentrationMeasurement"},
		{unknown, unknown, ""},
	} {
		id, name := names(c.target, c.source, &smoke)
		if got := cmp.Or(name, new(string)); id == nil || *id != "0x0434" || *got != c.want {
			t.Errorf("target %d, source %d: %q, want %q", c.target, c.source, *got, c.want)
		}
	}
}

// versionedNodes holds nodes that state the versions given.
type versionedNodes struct {
	*MemoryController
	stated map[datatype.NodeID]uint32
}

func (v versionedNodes) Node(id datatype.NodeID) (ControllerNode, bool) {
	stated, ok := v.stated[id]
	return versionedNode{stated: stated}, ok
}

type versionedNode struct {
	ControllerNode
	stated uint32
}

func (n versionedNode) Properties() NodeProperties {
	return NodeProperties{SpecificationVersion: n.stated}
}

// Where an operation stands: the wait that still holds beside the step it
// announced, its end with what the answer said, 404 for one not known.
func TestLinkFixtures_Operation(t *testing.T) {
	at := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
	onOff := datatype.ClusterID(6)
	begin := func(t *testing.T) (*operations[linkRun], *http.ServeMux) {
		t.Helper()
		h, mux, _ := linkHandler(t)
		now := at
		h.linkOps.now = func() time.Time { return now }
		if err := h.linkOps.begin("page-0001", func(error) {}, linkRun{
			kind: api.LinkOperationKindCreate, source: linkOperationEnd(LinkEnd{0x21, 2}),
			targets: linkOperationEnds([]LinkTarget{{LinkEnd: LinkEnd{0x22, 1}, Clusters: []datatype.ClusterID{onOff}}}),
		}); err != nil {
			t.Fatal(err)
		}
		now = at.Add(30 * time.Second)
		recordLink(&h.linkOps, "page-0001", api.LinkProgress{Phase: api.LinkProgressPhaseStarted})
		recordLink(&h.linkOps, "page-0001", linkStep(LinkStep{Kind: LinkStepAwaitWake, Node: 0x21, CheckIn: at.Add(time.Hour), Deadline: at.Add(2 * time.Minute)}, at))
		recordLink(&h.linkOps, "page-0001", linkStep(LinkStep{Kind: LinkStepWriteBinding, Node: 0x21}, at))
		return &h.linkOps, mux
	}
	_, mux := begin(t)
	runFixture(t, mux, "controller-links-operation.200-running")
	ops, mux := begin(t)
	recordLink(ops, "page-0001", api.LinkProgress{Phase: api.LinkProgressPhaseSucceeded, Result: &api.LinkResult{
		Changes: linkChanges(memoryNames(), []LinkChange{{Source: LinkEnd{0x21, 2}, Target: LinkEnd{0x22, 1}, Cluster: &onOff}}), UnknownNodes: []string{},
	}})
	runFixture(t, mux, "controller-links-operation.200-succeeded")
	ops, mux = begin(t)
	recordLink(ops, "page-0001", api.LinkProgress{Phase: api.LinkProgressPhaseFailed, Code: ptr(codeLinkNodeAsleep), NodeIDHex: ptr(hex64(datatype.NodeID(0x21))), LinkOutcome: linkOutcome(memoryNames(), &LinkOutcome{
		Stage: LinkStageBinding, Node: 0x21, Binding: LinkBindingUnchanged, Grants: []LinkGrantOutcome{{Subject: 0x21, Target: LinkEnd{0x22, 1}, Cluster: &onOff, State: LinkGrantGone}},
	}, true)})
	runFixture(t, mux, "controller-links-operation.200-failed")
	if rec := do(t, mux, http.MethodDelete, "/controller/links/operations/page-0001", ""); rec.Code != http.StatusNotFound {
		t.Errorf("cancel of an ended operation: %d", rec.Code)
	}
	// The list: what runs, then what ended.
	ops, mux = begin(t)
	recordLink(ops, "page-0001", api.LinkProgress{Phase: api.LinkProgressPhaseFailed, Code: ptr(codeLinkCancelled)})
	if err := ops.begin("page-0002", func(error) {}, linkRun{kind: api.LinkOperationKindRemove}); err != nil {
		t.Fatal(err)
	}
	recordLink(ops, "page-0002", api.LinkProgress{Phase: api.LinkProgressPhaseStarted})
	runFixture(t, mux, "controller-links-operations.200")
	_, mux, _ = linkHandler(t)
	runFixture(t, mux, "controller-links-operation.404")
}

// A wait holds through the one step it announced; a queued step until the next
// event.
func TestLinkOperations_Wait(t *testing.T) {
	type st struct {
		kind LinkStepKind
		node datatype.NodeID
		wait LinkStepKind
	}
	for name, steps := range map[string][]st{
		"announced, then beyond":  {{LinkStepAwaitWake, 1, LinkStepAwaitWake}, {LinkStepWriteBinding, 1, LinkStepAwaitWake}, {LinkStepRead, 1, ""}},
		"another node":            {{LinkStepSleepyNode, 1, LinkStepSleepyNode}, {LinkStepWriteACL, 2, ""}},
		"one wait after another":  {{LinkStepAwaitWake, 1, LinkStepAwaitWake}, {LinkStepRead, 1, LinkStepAwaitWake}, {LinkStepAwaitWake, 2, LinkStepAwaitWake}, {LinkStepRead, 2, LinkStepAwaitWake}},
		"queued, then its source": {{LinkStepQueued, 1, LinkStepQueued}, {LinkStepRead, 1, ""}},
	} {
		ops := operations[linkRun]{limit: maxLinkOperations}
		_ = ops.begin("op-00001", func(error) {}, linkRun{})
		for i, s := range steps {
			recordLink(&ops, "op-00001", linkStep(LinkStep{Kind: s.kind, Node: s.node}, time.Now()))
			var got api.LinkOperation
			ops.get("op-00001", func(op *operation[linkRun], now time.Time) { got = linkOperationOf(op, now) })
			wait := LinkStepKind("")
			if got.Wait != nil {
				wait = stepOf(*got.Wait)
			}
			if wait != s.wait || stepOf(got.Progress) != s.kind || got.Progress.Seq != i+1 {
				t.Errorf("%s, step %d: wait %q, progress %s; want wait %q", name, i, wait, mustJSON(got.Progress), s.wait)
			}
		}
	}
}

// Ends are kept for a while and in a small number, running operations are
// limited, and an id that is known is not used twice.
func TestLinkOperations_Bounds(t *testing.T) {
	now := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
	ops := operations[linkRun]{limit: maxLinkOperations, full: errLinkOperationsFull, now: func() time.Time { return now }}
	end := func(id string) {
		t.Helper()
		if err := ops.begin(id, func(error) {}, linkRun{}); err != nil {
			t.Fatalf("%s: %v", id, err)
		}
		recordLink(&ops, id, api.LinkProgress{Phase: api.LinkProgressPhaseSucceeded})
	}
	for i := range keptEnds + 5 {
		now = now.Add(time.Second)
		end(fmt.Sprintf("ended-%03d", i))
	}
	known := func(i int) bool {
		return ops.get(fmt.Sprintf("ended-%03d", i), func(*operation[linkRun], time.Time) {})
	}
	if known(4) || !known(5) || !known(keptEnds+4) {
		t.Errorf("kept %v %v %v, want the last %d", known(4), known(5), known(keptEnds+4), keptEnds)
	}
	if err := ops.begin("ended-010", func(error) {}, linkRun{}); !errors.Is(err, errOperationTaken) {
		t.Errorf("an id that ran: %v", err)
	}
	now = now.Add(keptEndsFor)
	if known(keptEnds+4) || len(ops.by) != 0 {
		t.Errorf("after %v %d operations are known", keptEndsFor, len(ops.by))
	}
	for i := range maxLinkOperations {
		if err := ops.begin(fmt.Sprintf("running-%02d", i), func(error) {}, linkRun{}); err != nil {
			t.Fatal(err)
		}
	}
	now = now.Add(24 * time.Hour)
	if err := ops.begin("one-more", func(error) {}, linkRun{}); !errors.Is(err, errLinkOperationsFull) {
		t.Errorf("beyond the limit: %v", err)
	}
	recordLink(&ops, "running-00", api.LinkProgress{Phase: api.LinkProgressPhaseFailed})
	if err := ops.begin("one-more", func(error) {}, linkRun{}); err != nil {
		t.Errorf("after one ended: %v", err)
	}
}

func TestLinkFixtures_TooManyOperations(t *testing.T) {
	h, mux, _ := linkHandler(t)
	planned(t, mux, "controller-links-create.409-too-many")
	for i := range maxLinkOperations {
		_ = h.linkOps.begin(fmt.Sprintf("running-%02d", i), func(error) {}, linkRun{})
	}
	runFixture(t, mux, "controller-links-create.409-too-many")
}

func TestLinkFixtures_Cancel(t *testing.T) {
	h, mux, _ := linkHandler(t)
	var cause error
	_ = h.linkOps.begin("page-0001", func(err error) { cause = err }, linkRun{})
	runFixture(t, mux, "controller-links-cancel.204")
	if !errors.Is(cause, errLinkCancelled) {
		t.Fatalf("cancelled with %v", cause)
	}
}

// Every sentinel answers its own code, with the node a refusal names, bare and
// after the operation had begun.
func TestLinkProblems(t *testing.T) {
	codes := map[string]bool{}
	for _, c := range linkCodes {
		codes[c.code] = true
		for _, begun := range []bool{false, true} {
			var err error = &LinkRefusal{Node: 0x22, Needed: 5, Limit: 4, Err: fmt.Errorf("%w: x", c.err)}
			if begun {
				err = &LinkFailure{Outcome: LinkOutcome{Stage: LinkStageCheck, Binding: LinkBindingUnchanged}, Err: err}
			}
			_, mux := stubHandler(t, stubLinks{remove: func(context.Context) (LinkResult, error) { return LinkResult{}, err }})
			rec := do(t, mux, http.MethodPost, "/controller/links/remove", removeBody("op-00001"))
			var p linkProblemBody
			_ = json.Unmarshal(rec.Body.Bytes(), &p)
			if rec.Code != c.status || p.Code != c.code || p.NodeIDHex == nil || *p.NodeIDHex != "0000000000000022" || (p.LinkOutcome != nil) != begun {
				t.Errorf("%v begun %v: %d %s", c.err, begun, rec.Code, rec.Body)
			}
			if (p.Needed != nil) != (c.code == codeLinkACLFull) || (p.Limit != nil) != (c.code == codeLinkACLFull) {
				t.Errorf("%v: needed and limit: %s", c.err, rec.Body)
			}
		}
	}
	if len(codes) != 8 {
		t.Errorf("%d codes", len(codes))
	}
}

func removeBody(operation string) string {
	return `{"source":{"node_id_hex":"21","endpoint":1},"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["6"]}],"operation":"` + operation + `"}`
}

// The operation outlives its request: a client that leaves does not end it, a
// cancel does, and a second operation with the id is refused meanwhile.
func TestLinkOperation_OutlivesItsRequest(t *testing.T) {
	started, release := make(chan context.Context, 1), make(chan struct{})
	h, mux := stubHandler(t, stubLinks{remove: func(ctx context.Context) (LinkResult, error) {
		started <- ctx
		select {
		case <-release:
			return LinkResult{}, nil
		case <-ctx.Done():
			return LinkResult{}, &LinkFailure{Outcome: LinkOutcome{Stage: LinkStageCheck, Binding: LinkBindingUnchanged}, Err: ctx.Err()}
		}
	}})
	events := linkEvents(t, h)
	run := func(id string) (leave func(), done chan *httptest.ResponseRecorder) {
		rctx, leave := context.WithCancel(t.Context())
		done = make(chan *httptest.ResponseRecorder, 1)
		go func() {
			req := httptest.NewRequestWithContext(rctx, http.MethodPost, DefaultPrefix+"/controller/links/remove", strings.NewReader(removeBody(id)))
			req.Header.Set(TokenHeader, testToken)
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			done <- rec
		}()
		return leave, done
	}
	leave, done := run("op-00001")
	ctx := <-started
	leave()
	if rec := do(t, mux, http.MethodPost, "/controller/links/remove", removeBody("op-00001")); rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeConflict {
		t.Errorf("a second operation with the id: %d %s", rec.Code, rec.Body)
	}
	if ctx.Err() != nil {
		t.Fatal("the operation ended with its request")
	}
	close(release)
	if rec := <-done; rec.Code != http.StatusOK {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if got := events.progress(); len(got) != 2 || got[1].Phase != "succeeded" || got[1].Result == nil || got[1].Operation != "op-00001" {
		t.Fatalf("events %s", mustJSON(got))
	}

	release = make(chan struct{})
	leave, done = run("op-00002")
	defer leave()
	<-started
	if rec := do(t, mux, http.MethodDelete, "/controller/links/operations/op-00002", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("cancel %d %s", rec.Code, rec.Body)
	}
	if rec := <-done; rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeLinkCancelled {
		t.Fatalf("cancelled: %d %s", rec.Code, rec.Body)
	}
}

// Options.Done ends the running operations as a cancel does, however many run:
// what they wrote is taken back before they answer. A new one is refused.
func TestLinkOperation_DoneTakesEverythingBack(t *testing.T) {
	h, mux, m := linkHandler(t)
	done := make(chan struct{})
	h.hostDone = done
	m.LinkWake = time.Hour
	events := linkEvents(t, h)
	// The kitchen's own operation stands before its Binding write, its grant
	// written; those of the sleeping switch wait for it and for each other.
	m.OnLinkStep = func(ctx context.Context, st LinkStep) error {
		if st.Kind == LinkStepWriteBinding && st.Node == 0x11 {
			<-ctx.Done()
			return ctx.Err()
		}
		return nil
	}
	lists := func() string {
		out := ""
		for _, id := range []datatype.NodeID{0x11, 0x20, 0x21, 0x22} {
			n := m.nodes[id]
			n.mu.Lock()
			for _, p := range []AttributePath{{0, clusterAccessControl, attributeACL}, {1, clusterBinding, attributeBinding}, {2, clusterBinding, attributeBinding}} {
				if v, ok := n.spec.values[p]; ok {
					out += string(v) + "\n"
				}
			}
			n.mu.Unlock()
		}
		return normaliseLists(t, out)
	}
	before := lists()
	requests := []string{
		`"source":{"node_id_hex":"11","endpoint":1},"targets":[{"node_id_hex":"20","endpoint":2,"clusters_hex":["6"]}]`,
		`"source":{"node_id_hex":"21","endpoint":2},"targets":[{"node_id_hex":"11","endpoint":1,"clusters_hex":["6"]}]`,
		`"source":{"node_id_hex":"21","endpoint":1},"targets":[{"node_id_hex":"20","endpoint":2,"clusters_hex":["6"]}]`,
	}
	send := func(i int) *httptest.ResponseRecorder {
		var plan api.LinkPlan
		_ = json.Unmarshal(do(t, mux, http.MethodPost, "/controller/links/plan", `{`+requests[i]+`}`).Body.Bytes(), &plan)
		return do(t, mux, http.MethodPost, "/controller/links", `{`+requests[i]+`,"plan":"`+plan.Plan+`","operation":"stopped-`+strconv.Itoa(i)+`"}`)
	}
	answers := make(chan *httptest.ResponseRecorder, len(requests))
	for i := range requests {
		go func() { answers <- send(i) }()
	}
	waiting := func() bool {
		n := 0
		for _, p := range events.progress() {
			switch st := stepOf(p); {
			case st == LinkStepAwaitWake, st == LinkStepQueued, st == LinkStepWriteBinding && *p.NodeIDHex == hex64(datatype.NodeID(0x11)):
				n++
			}
		}
		return n >= len(requests)
	}
	for range 500 {
		if waiting() {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !waiting() || lists() == before {
		t.Fatalf("the operations do not wait with grants written: %s", mustJSON(events.progress()))
	}
	close(done)
	for range requests {
		select {
		case rec := <-answers:
			var p linkProblemBody
			_ = json.Unmarshal(rec.Body.Bytes(), &p)
			if rec.Code != http.StatusConflict || p.Code != codeLinkCancelled || p.LinkOutcome == nil || p.LinkOutcome.Changed || !strings.Contains(p.Detail, "stopping") {
				t.Errorf("answer %d %s", rec.Code, rec.Body)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("an operation outlives Options.Done")
		}
	}
	if now := lists(); now != before {
		t.Errorf("afterwards\n%s\nbefore\n%s", now, before)
	}
	for _, r := range []struct{ path, body string }{
		{"", `{` + requests[0] + `,"plan":"x","operation":"after-0001"}`},
		{"/remove", removeBody("after-0002")},
	} {
		rec := do(t, mux, http.MethodPost, "/controller/links"+r.path, r.body)
		if p := problemOf(t, rec); rec.Code != http.StatusServiceUnavailable || p.Code != codeServiceUnready || !strings.Contains(p.Detail, "stopping") {
			t.Errorf("a new operation after Done: %d %s", rec.Code, rec.Body)
		}
	}
	if len(h.linkOps.by) != len(requests) {
		t.Errorf("%d operations known, want the %d that ran", len(h.linkOps.by), len(requests))
	}
}

// A rollback that takes longer than its time does not hold the host's stop:
// the request answers without a claim about the devices, and what the source
// tells afterwards is no event of an operation that ended.
func TestLinkOperation_DoneBoundsTheRollback(t *testing.T) {
	started, release := make(chan func(context.Context, LinkStep), 1), make(chan struct{})
	h, mux := stubHandler(t, stubLinks{removeSteps: func(_ context.Context, progress func(context.Context, LinkStep)) (LinkResult, error) {
		started <- progress
		<-release
		return LinkResult{}, nil
	}})
	done := make(chan struct{})
	h.hostDone, h.grace = done, 20*time.Millisecond
	events := linkEvents(t, h)
	answer := make(chan *httptest.ResponseRecorder, 1)
	go func() { answer <- do(t, mux, http.MethodPost, "/controller/links/remove", removeBody("op-00001")) }()
	progress := <-started
	close(done)
	select {
	case rec := <-answer:
		p := problemOf(t, rec)
		if rec.Code != http.StatusServiceUnavailable || p.Code != codeServiceUnready || strings.Contains(rec.Body.String(), "link_outcome") {
			t.Errorf("%d %s", rec.Code, rec.Body)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the rollback holds the request")
	}
	n := len(events.progress())
	progress(t.Context(), LinkStep{Kind: LinkStepWithdraw, Node: 0x22})
	close(release)
	if got := events.progress(); len(got) != n || got[n-1].Phase != api.LinkProgressPhaseFailed {
		t.Errorf("events %s", mustJSON(got))
	}
}

// A plan that reads a node and a watch hold the stop as little.
func TestLinks_DoneEndsAWatchAndAPlan(t *testing.T) {
	for path, body := range map[string]string{
		"/check": `{"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["6"]}],"timeout_seconds":60}`,
		"/plan":  `{"source":{"node_id_hex":"21","endpoint":1},"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["6"]}]}`,
	} {
		h, mux := stubHandler(t, stubLinks{plan: func(ctx context.Context) ([]LinkChange, error) {
			<-ctx.Done()
			return nil, ctx.Err()
		}})
		done := make(chan struct{})
		h.hostDone = done
		answer := make(chan *httptest.ResponseRecorder, 1)
		go func() { answer <- do(t, mux, http.MethodPost, "/controller/links"+path, body) }()
		time.Sleep(20 * time.Millisecond)
		close(done)
		select {
		case rec := <-answer:
			if rec.Code != http.StatusServiceUnavailable || problemOf(t, rec).Code != codeServiceUnready {
				t.Errorf("%s: %d %s", path, rec.Code, rec.Body)
			}
		case <-time.After(3 * time.Second):
			t.Errorf("%s outlives Options.Done", path)
		}
	}
}

// Requests outside the contract's bounds are refused before the source is
// asked.
func TestLinks_BadRequests(t *testing.T) {
	_, mux := stubHandler(t, stubLinks{
		apply:  func(context.Context, func([]LinkChange) error) (LinkResult, error) { panic("asked") },
		remove: func(context.Context) (LinkResult, error) { panic("asked") },
	})
	const src, target = `"source":{"node_id_hex":"21","endpoint":1}`, `{"node_id_hex":"22","endpoint":1,"clusters_hex":["6"]}`
	many := strings.TrimSuffix(strings.Repeat(target+",", 17), ",")
	for _, c := range []struct{ path, body string }{
		{"/plan", `{` + src + `,"targets":[]}`},
		{"/plan", `{` + src + `,"targets":[` + many + `]}`},
		{"/plan", `{` + src + `,"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["6"],"all_clusters":true}]}`},
		{"/plan", `{` + src + `,"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":[]}]}`},
		{"/plan", `{` + src + `,"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["6","0x0006"]}]}`},
		{"/plan", `{` + src + `,"targets":[{"node_id_hex":"22","endpoint":65535,"clusters_hex":["6"]}]}`},
		{"/plan", `{` + src + `,"targets":[{"node_id_hex":"x","endpoint":1,"clusters_hex":["6"]}]}`},
		{"/plan", `{` + src + `,"targets":[{"node_id_hex":"22","endpoint":1,"clusters_hex":["zz"]}]}`},
		{"/plan", `{` + src + `,"targets":[` + target + `],"plan":"x"}`},
		{"", `{` + src + `,"targets":[` + target + `],"operation":"op-00001"}`},
		{"", `{` + src + `,"targets":[` + target + `],"plan":"x","operation":"short"}`},
		{"", `{` + src + `,"targets":[` + target + `],"plan":"x","operation":"op-00001","wait_seconds":9}`},
		{"", `{` + src + `,"targets":[` + target + `],"plan":"x","operation":"op-00001","wait_seconds":901}`},
		{"/remove", `{"operation":"op-00001"}`},
		{"/remove", `{` + src + `,"operation":"op-00001"}`},
		{"/remove", `{"targets":[` + target + `],"operation":"op-00001"}`},
		{"/remove", `{"grants":[],"operation":"op-00001"}`},
		{"/remove", `{"grants":[{"subject_hex":"x","node_id_hex":"22","endpoint":1,"all_clusters":true}],"operation":"op-00001"}`},
		{"/remove", `{"grants":[{"subject_hex":"21","node_id_hex":"22","endpoint":1}],"operation":"op-00001"}`},
		{"/check", `{"targets":[` + target + `],"timeout_seconds":61}`},
		{"/check", `{"targets":[]}`},
	} {
		rec := do(t, mux, http.MethodPost, "/controller/links"+c.path, c.body)
		if rec.Code != http.StatusBadRequest || problemOf(t, rec).Code != codeBadRequest {
			t.Errorf("%s %s: %d %s", c.path, c.body, rec.Code, rec.Body)
		}
	}
	if rec := do(t, mux, http.MethodDelete, "/controller/links/operations/short", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("cancel of a malformed id: %d", rec.Code)
	}
}

// A source without links answers 501 on every link route and says so in the
// capabilities.
func TestLinks_NotServed(t *testing.T) {
	_, mux, m := controllerHandler(t, nil)
	if body := do(t, mux, http.MethodGet, "/controller/status", "").Body.String(); !strings.Contains(body, `"links":true`) {
		t.Errorf("status %s", body)
	}
	m.NoLinks = true
	runFixture(t, mux, "controller-links.501")
	if body := do(t, mux, http.MethodGet, "/controller/status", "").Body.String(); !strings.Contains(body, `"links":false`) {
		t.Errorf("status %s", body)
	}
	checked := 0
	for _, op := range contractOps(t) {
		if !strings.HasPrefix(op.path, "/controller/links") {
			continue
		}
		checked++
		body := ""
		if op.body {
			const source = `"source":{"node_id_hex":"0000000000000011","endpoint":1},"targets":[]`
			body = `{` + source + `,"plan":"p","operation":"op-00001"}`
			switch {
			case strings.HasSuffix(op.path, "/plan"):
				body = `{` + source + `}`
			case strings.HasSuffix(op.path, "/check"):
				body = `{"targets":[]}`
			case strings.HasSuffix(op.path, "/remove"):
				body = `{"operation":"op-00001"}`
			}
		}
		if rec := do(t, mux, op.method, samplePath(op.path), body); rec.Code != http.StatusNotImplemented || problemOf(t, rec).Code != codeNotImplemented {
			t.Errorf("%s %s: %d %s", op.method, op.path, rec.Code, rec.Body)
		}
	}
	if checked != 9 {
		t.Errorf("%d link routes", checked)
	}
}

// A step carries the end of its wait as a time and as the seconds left.
func TestLinkStep_Remaining(t *testing.T) {
	at := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		deadline time.Time
		want     string
	}{
		{at.Add(90*time.Second + time.Millisecond), `"remaining_seconds":91`},
		{at.Add(-time.Second), `"remaining_seconds":0`},
	} {
		got := string(mustJSON(linkStep(LinkStep{Kind: LinkStepAwaitWake, Node: 0x21, Deadline: c.deadline}, at)))
		if !strings.Contains(got, c.want) || strings.Contains(got, "check_in") {
			t.Errorf("%s, want %s", got, c.want)
		}
	}
	if got := string(mustJSON(linkStep(LinkStep{Kind: LinkStepWriteACL, Node: 0x21}, at))); strings.Contains(got, "deadline") || strings.Contains(got, "remaining") {
		t.Errorf("an unbounded step: %s", got)
	}
}

// The in-memory source: a link made and removed leaves the lists as they
// were, a second creation writes nothing, a repair writes the grant alone, and
// a sleeping node is waited for.
func TestMemoryLinks_Lifecycle(t *testing.T) {
	h, mux, m := linkHandler(t)
	m.LinkWake = time.Millisecond
	events := linkEvents(t, h)
	created := 0
	create := func(body string) (api.LinkPlan, api.LinkResult) {
		t.Helper()
		created++
		var plan api.LinkPlan
		rec := do(t, mux, http.MethodPost, "/controller/links/plan", `{`+body+`}`)
		if err := json.Unmarshal(rec.Body.Bytes(), &plan); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("plan %d %s", rec.Code, rec.Body)
		}
		rec = do(t, mux, http.MethodPost, "/controller/links", `{`+body+`,"plan":"`+plan.Plan+`","operation":"create-`+strconv.Itoa(created)+`"}`)
		var res api.LinkResult
		if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("create %d %s", rec.Code, rec.Body)
		}
		return plan, res
	}
	const link = `"source":{"node_id_hex":"21","endpoint":2},"targets":[{"node_id_hex":"11","endpoint":1,"all_clusters":true}]`
	was := m.Links().Links()
	if plan, res := create(link); len(res.Changes) != 2 || res.Changes[0].Kind != api.LinkChangeKindGrant || len(plan.Warnings) != 1 || plan.Warnings[0].Code != api.LinkWarningCodeAwaitWake {
		t.Errorf("plan %+v, result %+v", plan, res)
	}
	got := events.progress()
	steps := make([]string, 0, len(got))
	for _, p := range got {
		steps = append(steps, string(p.Phase)+" "+string(stepOf(p)))
	}
	if want := []string{"started ", "step write_acl", "step await_wake", "step write_binding", "succeeded "}; !slices.Equal(steps, want) {
		t.Errorf("steps %q, want %q", steps, want)
	}
	if plan, res := create(link); !plan.Empty || len(res.Changes) != 0 {
		t.Errorf("again: %+v %+v", plan, res)
	}
	if rec := do(t, mux, http.MethodPost, "/controller/links/remove", `{`+link+`,"operation":"op-00002"}`); rec.Code != http.StatusOK {
		t.Fatalf("remove %d %s", rec.Code, rec.Body)
	}
	if now := m.Links().Links(); string(mustJSON(linkRows(memoryNames(), now.Bindings))) != string(mustJSON(linkRows(memoryNames(), was.Bindings))) || len(now.Grants) != len(was.Grants) {
		t.Errorf("after the removal %+v\nbefore %+v", now, was)
	}
	// The light's binding onto the sensor lacks its grant.
	if _, res := create(`"source":{"node_id_hex":"11","endpoint":1},"targets":[{"node_id_hex":"12","endpoint":1,"clusters_hex":["6"]}]`); len(res.Changes) != 1 || res.Changes[0].Kind != api.LinkChangeKindGrant {
		t.Errorf("repair %+v", res)
	}
	m.LinkWake = time.Hour
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	_, err := m.Links().Remove(ctx, LinkRemoval{Source: LinkEnd{0x21, 1}, Targets: []LinkTarget{{LinkEnd: LinkEnd{0x22, 1}, Clusters: []datatype.ClusterID{6}}}}, time.Millisecond, nil)
	if fail, ok := errors.AsType[*LinkFailure](err); !ok || !errors.Is(err, ErrLinkNodeAsleep) || fail.Outcome.Grants[0].State != LinkGrantStands {
		t.Errorf("a node that sleeps on: %v", err)
	}
}

// A second operation of the same source says that it waits, goes on when the
// first has ended, and can be cancelled while it waits; one of another source
// does not wait.
func TestMemoryLinks_Queued(t *testing.T) {
	h, mux, m := linkHandler(t)
	events := linkEvents(t, h)
	hold := make(chan struct{})
	m.OnLinkStep = func(ctx context.Context, st LinkStep) error {
		if st.Kind == LinkStepWriteBinding && st.Node == 0x21 {
			select {
			case <-hold:
			case <-ctx.Done():
			}
		}
		return nil
	}
	remove := func(op, node string) chan *httptest.ResponseRecorder {
		done := make(chan *httptest.ResponseRecorder, 1)
		body := strings.Replace(removeBody(op), `"node_id_hex":"21"`, `"node_id_hex":"`+node+`"`, 1)
		go func() { done <- do(t, mux, http.MethodPost, "/controller/links/remove", body) }()
		return done
	}
	reached := func(op string, step LinkStepKind) {
		t.Helper()
		for range 500 {
			if slices.ContainsFunc(events.progress(), func(p api.LinkProgress) bool { return p.Operation == op && stepOf(p) == step }) {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("%s did not reach %s: %s", op, step, mustJSON(events.progress()))
	}
	first := remove("op-00001", "21")
	reached("op-00001", LinkStepWriteBinding)
	second, third := remove("op-00002", "21"), remove("op-00003", "21")
	reached("op-00002", LinkStepQueued)
	reached("op-00003", LinkStepQueued)
	if rec := <-remove("op-00004", "11"); rec.Code != http.StatusOK {
		t.Errorf("another source waits: %d %s", rec.Code, rec.Body)
	}
	if rec := do(t, mux, http.MethodDelete, "/controller/links/operations/op-00003", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("cancel: %d", rec.Code)
	}
	if rec := <-third; problemOf(t, rec).Code != codeLinkCancelled || !strings.Contains(rec.Body.String(), `"changed":false`) {
		t.Errorf("cancelled while it waits: %s", rec.Body)
	}
	close(hold)
	if a, b := <-first, <-second; a.Code != http.StatusOK || b.Code != http.StatusOK || !strings.Contains(b.Body.String(), `"changes":[]`) {
		t.Errorf("first %d %s, second %d %s", a.Code, a.Body, b.Code, b.Body)
	}
	if len(m.linkSources) != 0 {
		t.Errorf("sources still held: %v", m.linkSources)
	}
}

// link_source follows the endpoints, and a Descriptor list that is not read
// makes no claim.
func TestLinkSourceOf(t *testing.T) {
	bind, press := NodeCluster{ID: clusterBinding}, NodeCluster{ID: clusterSwitch}
	client := []ClientCluster{{ID: 6}}
	for _, c := range []struct {
		ep     NodeEndpoint
		reason api.LinkEndpointSourceReason
		source string
	}{
		{NodeEndpoint{Clusters: []NodeCluster{bind}, ClientClusters: client}, "", "capable"},
		{NodeEndpoint{Clusters: []NodeCluster{bind, press}, ClientClusters: client}, "", "capable"},
		{NodeEndpoint{Clusters: []NodeCluster{press}, ClientClusters: []ClientCluster{}}, api.LinkEndpointSourceReasonEventsOnly, "events_only"},
		{NodeEndpoint{Clusters: []NodeCluster{bind}, ClientClusters: []ClientCluster{}}, api.LinkEndpointSourceReasonNoClientClusters, ""},
		{NodeEndpoint{ClientClusters: client}, api.LinkEndpointSourceReasonNoBindingCluster, ""},
		{NodeEndpoint{Clusters: []NodeCluster{bind}}, api.LinkEndpointSourceReasonNotRead, ""},
	} {
		ok, reason := canControl(&c.ep)
		got := linkSourceOf([]NodeEndpoint{{ClientClusters: []ClientCluster{}}, c.ep})
		if ok != (c.reason == "") || reason != c.reason || (got == nil) != (c.source == "") || (got != nil && string(*got) != c.source) {
			t.Errorf("%+v: %v %q, source %v", c.ep, ok, reason, got)
		}
	}
}

// The identity of a dataset: a warning on storing one, nothing of a damaged
// one but that it is, no invalid timestamp.
func TestCredentials_DatasetIdentity(t *testing.T) {
	_, mux, m := controllerHandler(t, nil)
	m.creds.DoubtThread(func(id string, _ []byte) string { return fmt.Sprintf("a newer dataset than %q is known", id) })
	runFixture(t, mux, "controller-credentials-set.200-warning")
	ch := uint16(11)
	for _, c := range []struct {
		d    ThreadDatasetIdentity
		want string
	}{
		{ThreadDatasetIdentity{Damaged: true, Channel: &ch, ExtPANID: "00112233"}, `"dataset":{"damaged":true}`},
		{ThreadDatasetIdentity{ExtPANID: "aabb", ActiveTimestamp: ptr(uint64(invalidTimestamp))}, `"dataset":{"ext_pan_id":"AABB"}`},
		{ThreadDatasetIdentity{ActiveTimestamp: ptr(uint64(0xFFFFFFFFFFFF0001))}, `"active_timestamp":"18446744073709486081","active_timestamp_seconds":281474976710655`},
	} {
		m.creds.MarkDataset("mesh", c.d)
		if body := do(t, mux, http.MethodGet, "/controller/credentials", "").Body.String(); !strings.Contains(body, c.want) {
			t.Errorf("%+v: %s", c.d, body)
		}
	}
}

// A link operation's time begins again when it has waited for another one on
// the node, whose time is not its own; either wait that takes too long says
// which it was, and the steps' deadlines are the operation's.
func TestLinkOperation_Bounds(t *testing.T) {
	const wait = 2 * time.Minute // removeBody names none: the default
	hang := func(ctx context.Context) (LinkResult, error) {
		<-ctx.Done()
		return LinkResult{}, &LinkFailure{Outcome: LinkOutcome{Stage: LinkStageCheck, Binding: LinkBindingUnchanged}, Err: ctx.Err()}
	}
	synctest.Test(t, func(t *testing.T) {
		for name, c := range map[string]struct {
			do     func(ctx context.Context, step func(LinkStepKind)) (LinkResult, error)
			status int
			code   string
			after  time.Duration
		}{
			"hangs": {func(ctx context.Context, _ func(LinkStepKind)) (LinkResult, error) { return hang(ctx) }, http.StatusBadGateway, codeLinkFailed, wait + linkWork},
			"asleep": {func(ctx context.Context, step func(LinkStepKind)) (LinkResult, error) {
				step(LinkStepAwaitWake)
				step(LinkStepWriteBinding)
				return hang(ctx)
			}, http.StatusBadGateway, codeLinkNodeAsleep, wait + linkWork},
			"hears nothing": {func(context.Context, func(LinkStepKind)) (LinkResult, error) {
				time.Sleep(time.Hour)
				return LinkResult{}, nil
			}, http.StatusInternalServerError, codeInternal, wait + 2*linkWork},
			"queued for ever": {func(ctx context.Context, step func(LinkStepKind)) (LinkResult, error) {
				step(LinkStepQueued)
				return hang(ctx)
			}, http.StatusConflict, codeConflict, linkQueue},
			"queued, then hangs": {func(ctx context.Context, step func(LinkStepKind)) (LinkResult, error) {
				step(LinkStepQueued)
				time.Sleep(linkQueue - time.Second)
				step(LinkStepRead)
				return hang(ctx)
			}, http.StatusBadGateway, codeLinkFailed, linkQueue - time.Second + wait + linkWork},
		} {
			h, mux := stubHandler(t, stubLinks{removeSteps: func(ctx context.Context, progress func(context.Context, LinkStep)) (LinkResult, error) {
				return c.do(ctx, func(k LinkStepKind) { progress(ctx, LinkStep{Kind: k, Node: 0x21}) })
			}})
			events := linkEvents(t, h)
			at := time.Now()
			rec := do(t, mux, http.MethodPost, "/controller/links/remove", removeBody("op-00001"))
			if rec.Code != c.status || problemOf(t, rec).Code != c.code || time.Since(at) != c.after {
				t.Errorf("%s: after %v %d %s; want %d %s after %v", name, time.Since(at), rec.Code, rec.Body, c.status, c.code, c.after)
			}
			for _, p := range events.progress() {
				if k := stepOf(p); k == LinkStepQueued && (p.Deadline == nil || p.Deadline.Sub(at) != linkQueue) || k == LinkStepAwaitWake && (p.Deadline == nil || p.Deadline.Sub(at) != wait+linkWork) {
					t.Errorf("%s: %s", name, mustJSON(p))
				}
			}
		}
		time.Sleep(time.Hour) // the one that hears nothing returns
	})
}

// A cancel that crosses a failure does not hide it: the source says why it
// ended.
func TestLinkOperation_CancelKeepsTheFailure(t *testing.T) {
	failed, goOn := make(chan struct{}), make(chan struct{})
	_, mux := stubHandler(t, stubLinks{remove: func(context.Context) (LinkResult, error) {
		close(failed)
		<-goOn
		return LinkResult{}, &LinkFailure{Outcome: LinkOutcome{Stage: LinkStageBinding, Binding: LinkBindingRestored}, Err: ErrLinkBindingFull}
	}})
	out := make(chan *httptest.ResponseRecorder, 1)
	go func() { out <- do(t, mux, http.MethodPost, "/controller/links/remove", removeBody("op-00001")) }()
	<-failed
	do(t, mux, http.MethodDelete, "/controller/links/operations/op-00001", "")
	close(goOn)
	if rec := <-out; problemOf(t, rec).Code != codeLinkBindingFull {
		t.Errorf("answered %s", rec.Body)
	}
}

// A source that hears no stop goes on telling steps while the operation's end
// is published.
func TestLinkOperation_StepsAfterTheStop(t *testing.T) {
	release, returned := make(chan struct{}), make(chan struct{})
	h, mux := stubHandler(t, stubLinks{removeSteps: func(ctx context.Context, progress func(context.Context, LinkStep)) (LinkResult, error) {
		defer close(returned)
		kinds := []LinkStepKind{LinkStepQueued, LinkStepRead}
		for i := 0; ; i++ {
			select {
			case <-release:
				return LinkResult{}, nil
			default:
				progress(ctx, LinkStep{Kind: kinds[i%2], Node: 0x21})
			}
		}
	}})
	stopped := make(chan struct{})
	h.grace = 20 * time.Millisecond
	h.hostDone = stopped
	time.AfterFunc(20*time.Millisecond, func() { close(stopped) })
	if rec := do(t, mux, http.MethodPost, "/controller/links/remove", removeBody("op-00001")); rec.Code != http.StatusServiceUnavailable {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
	close(release)
	<-returned
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"regexp"
	"slices"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// clusterSwitch is Switch (0x003B), whose presses are events: an endpoint
// that serves it reports them and controls nothing itself.
const clusterSwitch datatype.ClusterID = 0x003B

// EventLinkProgress is a createLinks' or removeLinks' start, steps and end on
// the controller stream (contract 0.28.0, LinkProgress).
const EventLinkProgress = "link_progress"

// The bounds of the link routes, the contract's.
const (
	maxLinkTargets  = 16
	maxLinkRemovals = 64
	maxLinkClusters = 64

	defaultLinkWait = 120 * time.Second
	minLinkWait     = 10
	maxLinkWait     = 900
	// linkWork is what an operation has beside the wait for a sleeping node.
	linkWork = 2 * time.Minute
	// linkStopTime is what an operation has to take back what it wrote once
	// the host stops (Options.Done); its request then answers whether it is
	// through or not, so a server's shutdown of five seconds waits for it.
	linkStopTime = 4 * time.Second
	// linkPlanTimeout bounds a plan that has to read a list first.
	linkPlanTimeout = 30 * time.Second

	defaultLinkCheck = 30
	maxLinkCheck     = 60
)

// linkOperationPattern is the contract's LinkRequest.operation.
var linkOperationPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

// errLinkCancelled ends the context of an operation cancelLinkOperation
// cancels.
var errLinkCancelled = errors.New("fabricui: the operation was cancelled")

// errServerStopping ends the context of a link call when the host stops
// (Options.Done).
var errServerStopping = errors.New("fabricui: the server is stopping")

// stopping is the 503 of a link call that the host's stop ends or keeps from
// starting.
func stopping(detail string) error { return serviceUnready("The server is stopping", detail) }

// untilDone is ctx, cancelled with errServerStopping when the host stops;
// release ends the watch for it.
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

func isStopping(ctx context.Context) bool { return errors.Is(context.Cause(ctx), errServerStopping) }

// The bounds of linkOperations: how many run at once, how many that ended are
// kept, and for how long.
const (
	maxLinkOperations = 16
	keptLinkEnds      = 32
	keptLinkEndsFor   = 15 * time.Minute
)

var (
	errLinkOperationTaken = &apiProblem{http.StatusConflict, codeConflict, "The operation is known already", "an operation with the id runs or ran a short while ago"}
	errLinkOperationsFull = &apiProblem{http.StatusConflict, codeLinkTooMany, "Too many operations", fmt.Sprintf("%d link operations run already; wait until one has ended", maxLinkOperations)}
)

// linkOperations are the operations that run and the last ones that ended, by
// the id their requests named: this process's, for a client that lost the
// answer or missed events. The zero value is ready.
type linkOperations struct {
	mu sync.Mutex
	by map[string]*linkOperation
	// now is the clock; nil is the system's.
	now func() time.Time
	// stopTime replaces linkStopTime in a test.
	stopTime time.Duration
}

type linkOperation struct {
	cancel context.CancelCauseFunc
	// last is the last event, wait the one of a wait that still holds,
	// announced whether the step it announced was told.
	last      api.LinkProgress
	wait      *api.LinkProgress
	announced bool
	// ended is zero while it runs.
	ended time.Time
}

func (o *linkOperations) clock() time.Time {
	if o.now != nil {
		return o.now()
	}
	return time.Now()
}

// forget drops the ends that are too old or too many; the caller holds mu.
func (o *linkOperations) forget() {
	var ends []string
	for id, op := range o.by {
		if !op.ended.IsZero() {
			if o.clock().Sub(op.ended) >= keptLinkEndsFor {
				delete(o.by, id)
			} else {
				ends = append(ends, id)
			}
		}
	}
	slices.SortFunc(ends, func(a, b string) int { return o.by[a].ended.Compare(o.by[b].ended) })
	for len(ends) > keptLinkEnds {
		delete(o.by, ends[0])
		ends = ends[1:]
	}
}

// begin adds an operation: refused while its id is known, so that a repeated
// request does not run twice, and while too many run.
func (o *linkOperations) begin(id string, cancel context.CancelCauseFunc) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.forget()
	if _, taken := o.by[id]; taken {
		return errLinkOperationTaken
	}
	running := 0
	for _, op := range o.by {
		if op.ended.IsZero() {
			running++
		}
	}
	if running >= maxLinkOperations {
		return errLinkOperationsFull
	}
	if o.by == nil {
		o.by = map[string]*linkOperation{}
	}
	o.by[id] = &linkOperation{cancel: cancel}
	return nil
}

// record numbers an operation's event, keeps it and returns it as it is
// published; false for one after the operation's end.
func (o *linkOperations) record(id string, p api.LinkProgress) (api.LinkProgress, bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	op := o.by[id]
	if op == nil || !op.ended.IsZero() {
		return api.LinkProgress{}, false
	}
	p.Operation, p.Seq = id, op.last.Seq+1
	switch {
	case p.Phase == api.LinkProgressPhaseSucceeded || p.Phase == api.LinkProgressPhaseFailed:
		op.wait, op.ended, op.cancel = nil, o.clock(), nil
	case p.Step == nil:
	case isLinkWait(*p.Step):
		op.wait, op.announced = &p, false
	case op.wait != nil && !op.announced && *op.wait.Step != api.LinkProgressStepQueued && *op.wait.NodeIDHex == *p.NodeIDHex:
		// The step the wait announced: its request is the one that waits.
		op.announced = true
	default:
		op.wait = nil
	}
	op.last = p
	return p, true
}

func isLinkWait(st api.LinkProgressStep) bool {
	return st == api.LinkProgressStepQueued || st == api.LinkProgressStepAwaitWake || st == api.LinkProgressStepSleepyNode
}

// get is where an operation stands; false for one that is not known.
func (o *linkOperations) get(id string) (api.LinkOperation, bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.forget()
	op, ok := o.by[id]
	if !ok || op.last.Seq == 0 {
		return api.LinkOperation{}, false
	}
	at := func(p api.LinkProgress) api.LinkProgress {
		p.RemainingSeconds = linkSecondsLeft(p.Deadline, o.clock())
		return p
	}
	out := api.LinkOperation{Progress: at(op.last)}
	if op.wait != nil {
		out.Wait = ptr(at(*op.wait))
	}
	return out, true
}

// linkSecondsLeft are the seconds until deadline at now, rounded up; nil
// without one.
func linkSecondsLeft(deadline *time.Time, now time.Time) *int {
	if deadline == nil {
		return nil
	}
	return ptr(int(math.Ceil(max(0, deadline.Sub(now).Seconds()))))
}

// cancel tells a running operation to end; false when none with the id runs.
func (o *linkOperations) cancel(id string) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	op, ok := o.by[id]
	if !ok || !op.ended.IsZero() {
		return false
	}
	op.cancel(errLinkCancelled)
	return true
}

// links is the source's link operation, or the 501 of one that has none.
func (s *controllerServer) links() (LinkSource, error) {
	l := s.src.Links()
	if l == nil {
		return nil, &apiProblem{http.StatusNotImplemented, codeNotImplemented, "Not implemented", "the host's controller does not serve links"}
	}
	return l, nil
}

// --- what a link can be made of ---

// canControl is whether an endpoint can be the source of a link, with the
// contract's source_reason when it cannot.
func canControl(ep *NodeEndpoint) (bool, api.LinkEndpointSourceReason) {
	serves := func(id datatype.ClusterID) bool {
		return slices.ContainsFunc(ep.Clusters, func(c NodeCluster) bool { return c.ID == id })
	}
	switch {
	case ep.ClientClusters == nil:
		return false, api.LinkEndpointSourceReasonNotRead
	case serves(clusterBinding) && len(ep.ClientClusters) > 0:
		return true, ""
	case serves(clusterSwitch):
		return false, api.LinkEndpointSourceReasonEventsOnly
	case !serves(clusterBinding):
		return false, api.LinkEndpointSourceReasonNoBindingCluster
	}
	return false, api.LinkEndpointSourceReasonNoClientClusters
}

// linkSourceOf is the node list's link_source; nil for a node that is
// neither.
func linkSourceOf(eps []NodeEndpoint) *api.ControllerNodeSummaryLinkSource {
	var out *api.ControllerNodeSummaryLinkSource
	for i := range eps {
		ok, reason := canControl(&eps[i])
		if ok {
			return ptr(api.ControllerNodeSummaryLinkSourceCapable)
		}
		if reason == api.LinkEndpointSourceReasonEventsOnly {
			out = ptr(api.ControllerNodeSummaryLinkSourceEventsOnly)
		}
	}
	return out
}

func (s *controllerServer) ListLinkEndpoints(context.Context, api.ListLinkEndpointsRequestObject) (api.ListLinkEndpointsResponseObject, error) {
	l, err := s.links()
	if err != nil {
		return nil, err
	}
	out := api.ListLinkEndpoints200JSONResponse{Endpoints: []api.LinkEndpoint{}}
	for _, n := range s.src.Nodes() {
		delivery, conn := api.LinkDelivery(l.Delivery(n.ID())), api.ConnectionState(n.ConnectionState())
		eps := n.Endpoints()
		slices.SortFunc(eps, func(a, b NodeEndpoint) int { return cmp.Compare(a.Number, b.Number) })
		for i := range eps {
			ep := &eps[i]
			e := api.LinkEndpoint{
				NodeIDHex: hex64(n.ID()), Endpoint: int(ep.Number), Name: optString(ep.Name), NodeLabel: optString(ep.Bridged.NodeLabel),
				DeviceTypes: nodeDeviceTypes(ep), ServerClusters: nodeClusters(ep), ClientClusters: clientClusters(ep),
				Delivery: delivery, Connection: conn,
			}
			var reason api.LinkEndpointSourceReason
			if e.Source, reason = canControl(ep); !e.Source {
				e.SourceReason = &reason
			}
			out.Endpoints = append(out.Endpoints, e)
		}
	}
	return out, nil
}

// --- the list ---

func linkEnd(e LinkEnd) api.LinkEnd {
	return api.LinkEnd{NodeIDHex: hex64(e.Node), Endpoint: int(e.Endpoint)}
}

func compareEnds(a, b LinkEnd) int {
	return cmp.Or(cmp.Compare(a.Node, b.Node), cmp.Compare(a.Endpoint, b.Endpoint))
}

// compareClusters orders the whole endpoint before its clusters.
func compareClusters(a, b *datatype.ClusterID) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return -1
	case b == nil:
		return 1
	}
	return cmp.Compare(*a, *b)
}

// linkNames gives a cluster's id and name as the contract carries them, both
// absent for the whole endpoint. The name is that of the target's Matter
// version, which serves the cluster; of the source's for a target the
// controller does not hold.
type linkNames func(target, source datatype.NodeID, c *datatype.ClusterID) (id, name *string)

// linkNames reads each node's version once, for one answer.
func (s *controllerServer) linkNames() linkNames {
	versions := map[datatype.NodeID]*schema.VersionProfile{}
	of := func(id datatype.NodeID) *schema.VersionProfile {
		v, seen := versions[id]
		if !seen {
			if n, ok := s.src.Node(id); ok {
				v = schema.VersionProfileNearest(n.Properties().SpecificationVersion)
			}
			versions[id] = v
		}
		return v
	}
	return func(target, source datatype.NodeID, c *datatype.ClusterID) (id, name *string) {
		if c == nil {
			return nil, nil
		}
		version := cmp.Or(of(target), of(source), schema.VersionProfileNearest(0))
		n, _ := version.ClusterName(*c)
		return ptr(hexID(*c)), optString(n)
	}
}

// linkStates are the states from the worst to the best: a link's state is the
// first its clusters have.
var linkStates = []LinkState{LinkGrantMissing, LinkTargetUnknown, LinkNotRead, LinkOK}

func (s *controllerServer) ListLinks(context.Context, api.ListLinksRequestObject) (api.ListLinksResponseObject, error) {
	l, err := s.links()
	if err != nil {
		return nil, err
	}
	o, names := l.Links(), s.linkNames()
	return api.ListLinks200JSONResponse{
		Links: linkRows(names, o.Bindings), Grants: grantRows(names, o.Grants), Unread: unreadRows(o.Unread), OtherBindings: otherRows(o.Others),
	}, nil
}

// linkRows groups the Bindings by source and target. Two equal Bindings are
// one entry.
func linkRows(names linkNames, in []LinkBinding) []api.Link {
	in = slices.Clone(in)
	slices.SortStableFunc(in, func(a, b LinkBinding) int {
		return cmp.Or(compareEnds(a.Source, b.Source), compareEnds(a.Target, b.Target), compareClusters(a.Cluster, b.Cluster))
	})
	out := []api.Link{}
	for i, b := range in {
		if i == 0 || in[i-1].Source != b.Source || in[i-1].Target != b.Target {
			out = append(out, api.Link{Source: linkEnd(b.Source), Target: linkEnd(b.Target), State: api.LinkState(b.State)})
		} else if compareClusters(in[i-1].Cluster, b.Cluster) == 0 {
			continue
		}
		row := &out[len(out)-1]
		id, name := names(b.Target.Node, b.Source.Node, b.Cluster)
		row.Clusters = append(row.Clusters, api.LinkCluster{ClusterHex: id, Name: name, State: api.LinkState(b.State)})
		if slices.Index(linkStates, b.State) < slices.Index(linkStates, LinkState(row.State)) {
			row.State = api.LinkState(b.State)
		}
	}
	return out
}

// grantRows groups the grants by target and subject. The state is the
// subject's, so one row has one.
func grantRows(names linkNames, in []LinkGrant) []api.LinkGrant {
	in = slices.Clone(in)
	slices.SortStableFunc(in, func(a, b LinkGrant) int {
		return cmp.Or(compareEnds(a.Target, b.Target), cmp.Compare(a.Subject, b.Subject), compareClusters(a.Cluster, b.Cluster))
	})
	out := []api.LinkGrant{}
	for i, g := range in {
		if i == 0 || in[i-1].Subject != g.Subject || in[i-1].Target != g.Target {
			out = append(out, api.LinkGrant{SubjectHex: hex64(g.Subject), Target: linkEnd(g.Target), State: api.LinkGrantState(g.State)})
		} else if compareClusters(in[i-1].Cluster, g.Cluster) == 0 {
			continue
		}
		row := &out[len(out)-1]
		id, name := names(g.Target.Node, g.Subject, g.Cluster)
		row.Clusters = append(row.Clusters, api.LinkGrantCluster{ClusterHex: id, Name: name})
	}
	return out
}

func unreadRows(in []LinkUnread) []api.LinkUnread {
	out := make([]api.LinkUnread, 0, len(in))
	for _, u := range in {
		row := api.LinkUnread{NodeIDHex: hex64(u.Node), List: api.LinkUnreadListBinding, Endpoint: optUint(u.Endpoint)}
		if u.AccessControl {
			row.List, row.Endpoint = api.LinkUnreadListAccessControl, nil
		}
		out = append(out, row)
	}
	return out
}

func otherRows(in []LinkEnd) []api.OtherBindings {
	in = slices.Clone(in)
	slices.SortFunc(in, compareEnds)
	out := []api.OtherBindings{}
	for i, e := range in {
		if i == 0 || in[i-1] != e {
			out = append(out, api.OtherBindings{NodeIDHex: hex64(e.Node), Endpoint: int(e.Endpoint)})
		}
		out[len(out)-1].Count++
	}
	return out
}

// --- requests ---

func linkEndOf(field, node string, endpoint int) (LinkEnd, error) {
	id, err := parseNodeID(field+".node_id_hex", node)
	if err != nil {
		return LinkEnd{}, err
	}
	if endpoint == endpointWildcard {
		return LinkEnd{}, badRequest("%s.endpoint: %d is not an endpoint number", field, endpoint)
	}
	ep, err := endpointOf(field+".endpoint", endpoint)
	return LinkEnd{Node: id, Endpoint: ep}, err
}

// linkTargetOf is a target with exactly one of clusters_hex and all_clusters.
func linkTargetOf(field, node string, endpoint int, clusters *[]string, all *bool) (LinkTarget, error) {
	end, err := linkEndOf(field, node, endpoint)
	if err != nil {
		return LinkTarget{}, err
	}
	t := LinkTarget{LinkEnd: end, AllClusters: all != nil && *all}
	if (clusters != nil) == t.AllClusters {
		return LinkTarget{}, badRequest("%s: clusters_hex or all_clusters, exactly one of them", field)
	}
	if t.AllClusters {
		return t, nil
	}
	if len(*clusters) == 0 || len(*clusters) > maxLinkClusters {
		return LinkTarget{}, badRequest("%s.clusters_hex: 1 to %d clusters", field, maxLinkClusters)
	}
	for _, c := range *clusters {
		id, err := parseHex32[datatype.ClusterID](field+".clusters_hex", c)
		if err != nil {
			return LinkTarget{}, err
		}
		if slices.Contains(t.Clusters, id) {
			return LinkTarget{}, badRequest("%s.clusters_hex: %s twice", field, hexID(id))
		}
		t.Clusters = append(t.Clusters, id)
	}
	return t, nil
}

func linkTargetsOf(in []api.LinkTarget, limit int) ([]LinkTarget, error) {
	if len(in) == 0 || len(in) > limit {
		return nil, badRequest("targets: 1 to %d targets", limit)
	}
	out := make([]LinkTarget, 0, len(in))
	for i, t := range in {
		target, err := linkTargetOf(fmt.Sprintf("targets[%d]", i), t.NodeIDHex, t.Endpoint, t.ClustersHex, t.AllClusters)
		if err != nil {
			return nil, err
		}
		out = append(out, target)
	}
	return out, nil
}

func linkRequestOf(source api.LinkEndRef, targets []api.LinkTarget) (LinkRequest, error) {
	src, err := linkEndOf("source", source.NodeIDHex, source.Endpoint)
	if err != nil {
		return LinkRequest{}, err
	}
	ts, err := linkTargetsOf(targets, maxLinkTargets)
	return LinkRequest{Source: src, Targets: ts}, err
}

func linkRemovalOf(b *api.LinkRemovalRequest) (LinkRemoval, error) {
	var out LinkRemoval
	var err error
	if (b.Source != nil) != (b.Targets != nil) {
		return out, badRequest("source and targets belong together")
	}
	if b.Targets == nil && b.Grants == nil {
		return out, badRequest("source and targets, or grants, are required")
	}
	if b.Targets != nil {
		if out.Source, err = linkEndOf("source", b.Source.NodeIDHex, b.Source.Endpoint); err != nil {
			return out, err
		}
		if out.Targets, err = linkTargetsOf(*b.Targets, maxLinkRemovals); err != nil {
			return out, err
		}
	}
	if b.Grants == nil {
		return out, nil
	}
	if len(*b.Grants) == 0 || len(*b.Grants) > maxLinkRemovals {
		return out, badRequest("grants: 1 to %d grants", maxLinkRemovals)
	}
	for i, g := range *b.Grants {
		field := fmt.Sprintf("grants[%d]", i)
		subject, err := parseNodeID(field+".subject_hex", g.SubjectHex)
		if err != nil {
			return out, err
		}
		target, err := linkTargetOf(field, g.NodeIDHex, g.Endpoint, g.ClustersHex, g.AllClusters)
		if err != nil {
			return out, err
		}
		out.Grants = append(out.Grants, LinkGrantTarget{Subject: subject, LinkTarget: target})
	}
	return out, nil
}

// --- the plan ---

func linkChanges(names linkNames, in []LinkChange) []api.LinkChange {
	out := make([]api.LinkChange, 0, len(in))
	for _, c := range in {
		id, name := names(c.Target.Node, c.Source.Node, c.Cluster)
		w := api.LinkChange{Action: api.LinkChangeActionAdd, Target: linkEnd(c.Target), ClusterHex: id, Name: name}
		if c.Remove {
			w.Action = api.LinkChangeActionRemove
		}
		if c.Grant {
			w.Kind, w.NodeIDHex, w.SubjectHex = api.LinkChangeKindGrant, hex64(c.Target.Node), ptr(hex64(c.Source.Node))
		} else {
			w.Kind, w.NodeIDHex, w.SourceEndpoint = api.LinkChangeKindBinding, hex64(c.Source.Node), ptr(int(c.Source.Endpoint))
		}
		out = append(out, w)
	}
	return out
}

// linkDigest names a plan by what it changes: createLinks takes it back and
// writes only while the plan made then has the same one, so nothing is
// written that the user did not see, and the server keeps no plan.
func linkDigest(changes []api.LinkChange) string {
	b, _ := json.Marshal(changes) // strings and numbers: it cannot fail
	sum := sha256.Sum256(b)
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (s *controllerServer) linkWarnings(l LinkSource, req LinkRequest) []api.LinkWarning {
	nodes := []datatype.NodeID{req.Source.Node}
	for _, t := range req.Targets {
		if !slices.Contains(nodes, t.Node) {
			nodes = append(nodes, t.Node)
		}
	}
	out := []api.LinkWarning{}
	for _, id := range nodes {
		warn := func(c api.LinkWarningCode) { out = append(out, api.LinkWarning{Code: c, NodeIDHex: hex64(id)}) }
		switch l.Delivery(id) {
		case LinkDeliverAwaitWake:
			warn(api.LinkWarningCodeAwaitWake)
		case LinkDeliverSleepy:
			warn(api.LinkWarningCodeSleepy)
		default:
			if n, ok := s.src.Node(id); ok && n.ConnectionState() != ConnectionConnected {
				warn(api.LinkWarningCodeOffline)
			}
		}
	}
	return out
}

func (s *controllerServer) PlanLinks(ctx context.Context, r api.PlanLinksRequestObject) (api.PlanLinksResponseObject, error) {
	l, err := s.links()
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, badRequest("the body {source, targets} is required")
	}
	req, err := linkRequestOf(r.Body.Source, r.Body.Targets)
	if err != nil {
		return nil, err
	}
	ctx, release := s.h.untilDone(ctx)
	defer release()
	ctx, cancel := context.WithTimeout(ctx, linkPlanTimeout)
	defer cancel()
	changes, err := l.Plan(ctx, req)
	if err != nil {
		if isStopping(ctx) {
			return nil, stopping("the plan was not made")
		}
		return nil, s.linkError(ctx, err, false)
	}
	wire := linkChanges(s.linkNames(), changes)
	return api.PlanLinks200JSONResponse{Plan: linkDigest(wire), Empty: len(wire) == 0, Changes: wire, Warnings: s.linkWarnings(l, req)}, nil
}

// --- the operations ---

func (s *controllerServer) CreateLinks(ctx context.Context, r api.CreateLinksRequestObject) (api.CreateLinksResponseObject, error) {
	l, err := s.links()
	if err != nil {
		return nil, err
	}
	b := r.Body
	if b == nil {
		return nil, badRequest("the body {source, targets, plan, operation} is required")
	}
	req, err := linkRequestOf(b.Source, b.Targets)
	if err != nil {
		return nil, err
	}
	if b.Plan == "" {
		return nil, badRequest("plan is required: the plan of planLinks")
	}
	approve := func(changes []LinkChange) error {
		if linkDigest(linkChanges(s.linkNames(), changes)) != b.Plan {
			return ErrLinkPlanChanged
		}
		return nil
	}
	res, err := s.operateLinks(ctx, b.Operation, b.WaitSeconds, true, func(ctx context.Context, wait time.Duration, progress func(context.Context, LinkStep)) (LinkResult, error) {
		return l.Apply(ctx, req, wait, approve, progress)
	})
	if err != nil {
		return nil, err
	}
	return api.CreateLinks200JSONResponse(*res), nil
}

func (s *controllerServer) RemoveLinks(ctx context.Context, r api.RemoveLinksRequestObject) (api.RemoveLinksResponseObject, error) {
	l, err := s.links()
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, badRequest("the body {source, targets, grants, operation} is required")
	}
	req, err := linkRemovalOf(r.Body)
	if err != nil {
		return nil, err
	}
	res, err := s.operateLinks(ctx, r.Body.Operation, r.Body.WaitSeconds, false, func(ctx context.Context, wait time.Duration, progress func(context.Context, LinkStep)) (LinkResult, error) {
		return l.Remove(ctx, req, wait, progress)
	})
	if err != nil {
		return nil, err
	}
	return api.RemoveLinks200JSONResponse(*res), nil
}

func (s *controllerServer) CancelLinkOperation(_ context.Context, r api.CancelLinkOperationRequestObject) (api.CancelLinkOperationResponseObject, error) {
	if _, err := s.links(); err != nil {
		return nil, err
	}
	if !linkOperationPattern.MatchString(r.Operation) {
		return nil, badRequest("operation: not 8 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	if !s.h.linkOps.cancel(r.Operation) {
		return nil, &apiProblem{http.StatusNotFound, codeNotFound, "No such operation", "no link operation with the id runs"}
	}
	return api.CancelLinkOperation204Response{}, nil
}

func (s *controllerServer) GetLinkOperation(_ context.Context, r api.GetLinkOperationRequestObject) (api.GetLinkOperationResponseObject, error) {
	if _, err := s.links(); err != nil {
		return nil, err
	}
	if !linkOperationPattern.MatchString(r.Operation) {
		return nil, badRequest("operation: not 8 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	op, ok := s.h.linkOps.get(r.Operation)
	if !ok {
		return nil, &apiProblem{http.StatusNotFound, codeNotFound, "No such operation", "no link operation with the id runs, and none is known to have ended"}
	}
	return api.GetLinkOperation200JSONResponse(op), nil
}

// operateLinks runs a creation or a removal and reports it on the stream. It
// runs apart from the request: a client that leaves — a phone that locks on
// the way to the switch — does not end it, cancelLinkOperation does, and so
// does the host's stop (Options.Done), after which none begins. Its own bound
// is the wait for a sleeping node and linkWork.
func (s *controllerServer) operateLinks(ctx context.Context, operation string, wait *int, create bool, do func(context.Context, time.Duration, func(context.Context, LinkStep)) (LinkResult, error)) (*api.LinkResult, error) {
	if !linkOperationPattern.MatchString(operation) {
		return nil, badRequest("operation: not 8 to 64 of A-Z, a-z, 0-9, _ and -")
	}
	bound := defaultLinkWait
	if wait != nil {
		if *wait < minLinkWait || *wait > maxLinkWait {
			return nil, badRequest("wait_seconds: %d is not %d to %d", *wait, minLinkWait, maxLinkWait)
		}
		bound = time.Duration(*wait) * time.Second
	}
	select {
	case <-s.h.hostDone:
		return nil, stopping("nothing was started: the server is stopping")
	default:
	}
	ctx, release := s.h.untilDone(context.WithoutCancel(ctx))
	defer release()
	ctx, stop := context.WithTimeout(ctx, bound+linkWork)
	defer stop()
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	if err := s.h.linkOps.begin(operation, cancel); err != nil {
		return nil, err
	}
	publish := func(ctx context.Context, p api.LinkProgress) {
		if p, ok := s.h.linkOps.record(operation, p); ok {
			s.h.ctrlHub.Publish(context.WithoutCancel(ctx), Event{Type: EventLinkProgress, Data: p})
		}
	}
	publish(ctx, api.LinkProgress{Phase: api.LinkProgressPhaseStarted})
	// A source that panics leaves no operation that runs for ever.
	ended := false
	defer func() {
		if !ended {
			publish(ctx, api.LinkProgress{Phase: api.LinkProgressPhaseFailed, Code: ptr(codeInternal)})
		}
	}()
	res, err := s.untilStopped(ctx, func() (LinkResult, error) {
		return do(ctx, bound, func(ctx context.Context, st LinkStep) { publish(ctx, linkStep(st, time.Now())) })
	})
	ended = true
	if err != nil {
		err = s.linkError(ctx, err, create)
		p := api.LinkProgress{Phase: api.LinkProgressPhaseFailed, Code: ptr(linkErrorCode(err))}
		if lp, ok := errors.AsType[*linkProblem](err); ok {
			p.NodeIDHex, p.Needed, p.Limit, p.LinkOutcome = lp.node, lp.needed, lp.limit, lp.outcome
		}
		publish(ctx, p)
		return nil, err
	}
	out := api.LinkResult{Changes: linkChanges(s.linkNames(), res.Changes), Retries: res.Retries, UnknownNodes: []string{}}
	for _, id := range res.UnknownNodes {
		out.UnknownNodes = append(out.UnknownNodes, hex64(id))
	}
	publish(ctx, api.LinkProgress{Phase: api.LinkProgressPhaseSucceeded, Result: &out})
	return &out, nil
}

// untilStopped is do's answer, waited for no longer than linkStopTime once the
// host stops: do then goes on by itself until the controller closes, and
// nobody can say here what stands.
func (s *controllerServer) untilStopped(ctx context.Context, do func() (LinkResult, error)) (LinkResult, error) {
	type answer struct {
		res      LinkResult
		err      error
		panicked any
	}
	answers := make(chan answer, 1)
	go func() {
		var a answer
		defer func() {
			a.panicked = recover()
			answers <- a
		}()
		a.res, a.err = do()
	}()
	ended := func(a answer) (LinkResult, error) {
		if a.panicked != nil {
			panic(a.panicked) // the server's own recovery answers it
		}
		return a.res, a.err
	}
	select {
	case a := <-answers:
		return ended(a)
	case <-s.h.hostDone:
	}
	late := time.NewTimer(cmp.Or(s.h.linkOps.stopTime, linkStopTime))
	defer late.Stop()
	select {
	case a := <-answers:
		return ended(a)
	case <-late.C:
	}
	s.h.log.WarnContext(ctx, "fabricui.controller.link_unfinished", slog.String("reason", "the server stopped before the operation had taken back what it wrote"))
	return LinkResult{}, stopping("the operation did not end before the server stopped; the list of links shows what stands")
}

// linkStep is a step as the stream carries it at now.
func linkStep(st LinkStep, now time.Time) api.LinkProgress {
	p := api.LinkProgress{
		Phase: api.LinkProgressPhaseStep, Step: ptr(api.LinkProgressStep(st.Kind)), NodeIDHex: ptr(hex64(st.Node)),
		CheckIn: optTime(st.CheckIn), Deadline: optTime(st.Deadline),
	}
	p.RemainingSeconds = linkSecondsLeft(p.Deadline, now)
	return p
}

// --- refusals and failures ---

// linkProblem is a link_* problem with its members.
type linkProblem struct {
	status        int
	code, title   string
	detail        string
	node          *string
	needed, limit *int
	outcome       *api.LinkOutcome
}

func (p *linkProblem) Error() string { return p.title + ": " + p.detail }

type linkCode struct {
	err         error
	status      int
	code, title string
}

// linkCodes are the problems of a LinkSource's sentinels.
var linkCodes = []linkCode{
	{ErrLinkPlanChanged, http.StatusConflict, codeLinkPlanChanged, "The devices' lists changed"},
	{ErrLinkACLFull, http.StatusConflict, codeLinkACLFull, "No room for the grant"},
	{ErrLinkLimitsUnknown, http.StatusConflict, codeLinkLimitsUnknown, "The room for grants is unknown"},
	{ErrLinkNotBindable, http.StatusConflict, codeLinkNotBindable, "The source cannot be linked"},
	{ErrLinkNotRead, http.StatusConflict, codeLinkNotRead, "The node does not report its lists"},
	{ErrLinkGrantNeeded, http.StatusConflict, codeLinkGrantNeeded, "A link needs the grant"},
	{ErrLinkBindingFull, http.StatusConflict, codeLinkBindingFull, "No room for the link"},
	{ErrLinkNodeAsleep, http.StatusBadGateway, codeLinkNodeAsleep, "The node did not wake"},
}

// linkError is a LinkSource's error as the operation's problem: cancelled
// when ctx was cancelled by cancelLinkOperation, a sentinel by linkCodes, any
// other failure that had begun link_failed. What is neither keeps the port's
// kinds.
func (s *controllerServer) linkError(ctx context.Context, err error, create bool) error {
	p := &linkProblem{detail: err.Error()}
	fail, begun := errors.AsType[*LinkFailure](err)
	if begun {
		p.outcome = linkOutcome(s.linkNames(), &fail.Outcome, create)
		p.node = p.outcome.NodeIDHex
	}
	if ref, ok := errors.AsType[*LinkRefusal](err); ok {
		p.node = ptr(hex64(ref.Node))
		if errors.Is(err, ErrLinkACLFull) {
			p.needed, p.limit = &ref.Needed, &ref.Limit
		}
	}
	i := slices.IndexFunc(linkCodes, func(c linkCode) bool { return errors.Is(err, c.err) })
	if a, ok := errors.AsType[*apiProblem](err); ok {
		return a // the handler's own
	}
	switch {
	case isStopping(ctx):
		p.status, p.code, p.title, p.detail = http.StatusConflict, codeLinkCancelled, "Cancelled", "the operation was cancelled: the server is stopping"
	case errors.Is(context.Cause(ctx), errLinkCancelled):
		p.status, p.code, p.title, p.detail = http.StatusConflict, codeLinkCancelled, "Cancelled", "the operation was cancelled"
	case i >= 0:
		p.status, p.code, p.title = linkCodes[i].status, linkCodes[i].code, linkCodes[i].title
	case begun:
		p.status, p.code, p.title = http.StatusBadGateway, codeLinkFailed, "The operation failed"
	default:
		return declared(err, kinds400, kinds404, kinds409, kinds502)
	}
	return p
}

// linkErrorCode is the problem code controllerError answers linkError's
// result with, for the stream.
func linkErrorCode(err error) string {
	if p, ok := errors.AsType[*linkProblem](err); ok {
		return p.code
	}
	if p, ok := errors.AsType[*apiProblem](err); ok {
		return p.code
	}
	for _, k := range []struct {
		kinds []error
		code  string
	}{{kinds404, codeNotFound}, {kinds400, codeBadRequest}, {kinds409, codeConflict}, {kinds502, codeNodeError}} {
		if slices.ContainsFunc(k.kinds, func(kind error) bool { return errors.Is(err, kind) }) {
			return k.code
		}
	}
	return codeInternal
}

// linkOutcome is what stands and the action that follows. A removal that is
// asked for again finishes what it left; a creation that left something is
// taken back by the removal of the same links. A grant left to someone else's
// Binding stays.
func linkOutcome(names linkNames, o *LinkOutcome, create bool) *api.LinkOutcome {
	out := &api.LinkOutcome{
		Stage: api.LinkOutcomeStage(o.Stage), Binding: api.LinkOutcomeBinding(o.Binding), Grants: []api.LinkGrantOutcome{},
		Changed:  o.Binding != LinkBindingUnchanged && o.Binding != LinkBindingRestored,
		Recovery: api.LinkOutcomeRecoveryRetry,
	}
	if o.Node != 0 {
		out.NodeIDHex = ptr(hex64(o.Node))
	}
	// Before a creation no grant of it stood, before a removal every one did.
	before, undo := LinkGrantStands, create && out.Changed
	if create {
		before = LinkGrantGone
	}
	for _, g := range o.Grants {
		id, name := names(g.Target.Node, g.Subject, g.Cluster)
		w := api.LinkGrantOutcome{SubjectHex: hex64(g.Subject), Target: linkEnd(g.Target), ClusterHex: id, Name: name, State: api.LinkGrantOutcomeState(g.State)}
		if g.Err != nil {
			w.Detail = ptr(g.Err.Error())
		}
		out.Changed = out.Changed || g.State != before
		undo = undo || (create && g.State != before && g.State != LinkGrantNeeded)
		out.Grants = append(out.Grants, w)
	}
	if undo {
		out.Recovery = api.LinkOutcomeRecoveryUndo
	}
	return out
}

// linkProblemBody is a link_* problem with its extension members.
type linkProblemBody struct {
	problem
	NodeIDHex   *string          `json:"node_id_hex,omitempty"`
	Needed      *int             `json:"needed,omitempty"`
	Limit       *int             `json:"limit,omitempty"`
	LinkOutcome *api.LinkOutcome `json:"link_outcome,omitempty"`
}

func (h *handler) writeLinkProblem(w http.ResponseWriter, r *http.Request, p *linkProblem) {
	if p.status == http.StatusBadGateway {
		h.log.WarnContext(r.Context(), "fabricui.controller.link_failed", slog.String("path", r.URL.Path), slog.String("code", p.code), slog.String("error", p.detail))
	}
	writeProblemBody(w, p.status, p.code, linkProblemBody{
		problem: newProblem(r, p.status, p.code, p.title, p.detail), NodeIDHex: p.node, Needed: p.needed, Limit: p.limit, LinkOutcome: p.outcome,
	})
}

// --- the check ---

func (s *controllerServer) CheckLinks(ctx context.Context, r api.CheckLinksRequestObject) (api.CheckLinksResponseObject, error) {
	l, err := s.links()
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, badRequest("the body {targets} is required")
	}
	targets, err := linkTargetsOf(r.Body.Targets, maxLinkTargets)
	if err != nil {
		return nil, err
	}
	seconds := defaultLinkCheck
	if t := r.Body.TimeoutSeconds; t != nil {
		if *t < 1 || *t > maxLinkCheck {
			return nil, badRequest("timeout_seconds: %d is not 1 to %d", *t, maxLinkCheck)
		}
		seconds = *t
	}
	ctx, release := s.h.untilDone(ctx)
	defer release()
	ctx, cancel := context.WithTimeout(ctx, time.Duration(seconds)*time.Second)
	defer cancel()
	got, err := l.Watch(ctx, targets)
	if isStopping(ctx) {
		return nil, stopping("the watch ended early")
	}
	if err != nil {
		return nil, declared(err, kinds400, kinds404)
	}
	out := api.CheckLinks200JSONResponse{State: api.LinkCheckState(got.State)}
	if got.State == LinkReacted {
		out.Target = ptr(linkEnd(got.Target))
		out.ClusterHex, out.Name = s.linkNames()(got.Target.Node, got.Target.Node, &got.Cluster)
	}
	if len(got.NotObservable) > 0 {
		ends := make([]api.LinkEnd, 0, len(got.NotObservable))
		for _, e := range got.NotObservable {
			ends = append(ends, linkEnd(e))
		}
		out.NotObservable = &ends
	}
	return out, nil
}

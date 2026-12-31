// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"thingfabric.dev/go-fabric/cluster/spec/binding"
	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/controller/link"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// Links is the controller's link operation, go-fabric's controller/link: the
// list and the plan from the controller's images, a write only after a look at
// the devices.
func (s *source) Links() fabricui.LinkSource {
	// Not the operator: nil once the controller closes, which is no
	// statement about the host.
	return links{s}
}

type links struct{ s *source }

// operator is go-fabric's operator; [controller.ErrClosed] once the controller
// closes.
func (l links) operator() (*link.Operator, error) {
	if op := l.s.ctrl.Links(); op != nil {
		return op, nil
	}
	return nil, controller.ErrClosed
}

func linkEnd(e link.Endpoint) fabricui.LinkEnd {
	return fabricui.LinkEnd{Node: e.Node, Endpoint: e.Endpoint}
}

func linkEndpoint(e fabricui.LinkEnd) link.Endpoint {
	return link.Endpoint{Node: e.Node, Endpoint: e.Endpoint}
}

// bindingStates and grantStates are the findings of link.Evaluate as the port
// names them. A binding onto the source's own node needs no grant.
var (
	bindingStates = map[link.FindingKind]fabricui.LinkState{
		link.Covered: fabricui.LinkOK, link.Local: fabricui.LinkOK, link.Missing: fabricui.LinkGrantMissing,
		link.TargetUnknown: fabricui.LinkTargetUnknown, link.Unread: fabricui.LinkNotRead,
	}
	grantStates = map[link.FindingKind]fabricui.LinkGrantState{
		link.Orphan: fabricui.GrantOrphan, link.SubjectUnknown: fabricui.GrantSubjectUnknown, link.SubjectUnread: fabricui.GrantSubjectUnread,
	}
)

func (l links) Links() fabricui.LinkOverview {
	op, err := l.operator()
	if err != nil {
		return fabricui.LinkOverview{}
	}
	return overview(op.Image())
}

// overview is what a state tells of links, and which lists it lacks.
func overview(st link.State) fabricui.LinkOverview {
	var o fabricui.LinkOverview
	for _, f := range link.Evaluate(st) {
		if f.Kind == link.Skipped {
			o.Others = append(o.Others, linkEnd(f.Link.Source))
			continue
		}
		if state, ok := bindingStates[f.Kind]; ok {
			o.Bindings = append(o.Bindings, fabricui.LinkBinding{Source: linkEnd(f.Link.Source), Target: linkEnd(f.Link.Target), Cluster: f.Link.Cluster, State: state})
		}
		if state, ok := grantStates[f.Kind]; ok {
			o.Grants = append(o.Grants, fabricui.LinkGrant{Subject: f.Grant.Subject, Target: linkEnd(f.Grant.Target), Cluster: f.Grant.Cluster, State: state})
		}
	}
	for _, id := range slices.Sorted(maps.Keys(st.Nodes)) {
		n := st.Nodes[id]
		if n.Unknown {
			continue
		}
		if n.Bindings == nil {
			o.Unread = append(o.Unread, fabricui.LinkUnread{Node: id})
		}
		for _, ep := range n.UnreadBindings {
			o.Unread = append(o.Unread, fabricui.LinkUnread{Node: id, Endpoint: &ep})
		}
		if n.ACL == nil {
			o.Unread = append(o.Unread, fabricui.LinkUnread{Node: id, AccessControl: true})
		}
	}
	return o
}

func (l links) Delivery(id datatype.NodeID) fabricui.LinkDelivery {
	if n, ok := l.s.lookup(id); ok {
		switch n.n.Delivery(context.Background()).Kind {
		case client.DeliverHeld:
			return fabricui.LinkDeliverAwaitWake
		case client.DeliverSleepy:
			return fabricui.LinkDeliverSleepy
		case client.DeliverNow:
		}
	}
	return fabricui.LinkDeliverNow
}

// --- plans ---

func requestOf(req fabricui.LinkRequest) link.Request {
	out := link.Request{Source: linkEndpoint(req.Source)}
	for _, t := range req.Targets {
		out.Targets = append(out.Targets, link.Target{Endpoint: linkEndpoint(t.LinkEnd), Clusters: t.Clusters, AllClusters: t.AllClusters})
	}
	return out
}

// eachCluster calls fn for each cluster a target names, nil for the whole
// endpoint.
func eachCluster(t fabricui.LinkTarget, fn func(*datatype.ClusterID)) {
	if t.AllClusters {
		fn(nil)
	}
	for _, c := range t.Clusters {
		fn(&c)
	}
}

func removalOf(req fabricui.LinkRemoval) link.Removal {
	var out link.Removal
	for _, t := range req.Targets {
		eachCluster(t, func(c *datatype.ClusterID) {
			out.Links = append(out.Links, link.Link{Source: linkEndpoint(req.Source), Target: linkEndpoint(t.LinkEnd), Cluster: c})
		})
	}
	for _, g := range req.Grants {
		eachCluster(g.LinkTarget, func(c *datatype.ClusterID) {
			out.Grants = append(out.Grants, link.Grant{Subject: g.Subject, Target: linkEndpoint(g.LinkEnd), Cluster: c})
		})
	}
	return out
}

// planFrom plans on the images. A refusal that a fresher list of the refused
// node may lift — one the image lacks, one that is full or needed by it —
// is not given from the image: that node's lists are read, once per node, and
// the plan is made again.
func planFrom(ctx context.Context, op *link.Operator, step func(link.Step), plan func(link.State) (link.Plan, error)) (link.Plan, error) {
	st := op.Image()
	read := map[datatype.NodeID]bool{}
	for {
		p, err := plan(st)
		ref, ok := errors.AsType[*link.Refusal](err)
		if !ok || read[ref.Node] || !liftable(ref.Err) {
			return p, err
		}
		fresh, err := op.Read(ctx, link.Query{Bindings: []datatype.NodeID{ref.Node}, ACLs: []datatype.NodeID{ref.Node}}, step)
		if err != nil {
			return link.Plan{}, err
		}
		read[ref.Node] = true
		for id, n := range fresh.Nodes {
			if _, have := st.Nodes[id]; id == ref.Node || !have {
				st.Nodes[id] = n
			}
		}
	}
}

// creation and removal plan a request on a state.
func creation(req fabricui.LinkRequest) func(link.State) (link.Plan, error) {
	r := requestOf(req)
	return func(st link.State) (link.Plan, error) {
		p, err := link.PlanLinks(st, r)
		return p, sourceRefusal(req.Source.Node, err)
	}
}

func removal(source datatype.NodeID, r link.Removal) func(link.State) (link.Plan, error) {
	return func(st link.State) (link.Plan, error) {
		p, err := link.PlanRemoval(st, r)
		return p, sourceRefusal(source, err)
	}
}

// sourceRefusal makes a source endpoint without a Binding list a refusal of
// its node, so that it is told from a read that found no list.
func sourceRefusal(source datatype.NodeID, err error) error {
	if _, ok := errors.AsType[*link.Refusal](err); !ok && errors.Is(err, client.ErrNoList) {
		return &link.Refusal{Node: source, Err: err}
	}
	return err
}

func liftable(err error) bool {
	return errors.Is(err, link.ErrNotRead) || errors.Is(err, link.ErrLimitsUnknown) || errors.Is(err, link.ErrACLEntriesExhausted) || errors.Is(err, link.ErrGrantNeeded)
}

// additions are a creation's changes in the order they are written.
func additions(p *link.Plan) []fabricui.LinkChange {
	var out []fabricui.LinkChange
	for _, n := range p.ACL {
		for _, g := range n.Added {
			out = append(out, grantChange(g, false))
		}
	}
	for _, b := range p.AddedBindings {
		out = appendBinding(out, p.Source, b, false)
	}
	return out
}

func grantChange(g link.Grant, remove bool) fabricui.LinkChange {
	return fabricui.LinkChange{Grant: true, Remove: remove, Source: fabricui.LinkEnd{Node: g.Subject}, Target: linkEnd(g.Target), Cluster: g.Cluster}
}

// appendBinding appends a unicast Binding; a plan changes no other.
func appendBinding(out []fabricui.LinkChange, source link.Endpoint, b binding.TargetStruct, remove bool) []fabricui.LinkChange {
	if b.Node == nil || b.Endpoint == nil {
		return out
	}
	return append(out, fabricui.LinkChange{Remove: remove, Source: linkEnd(source), Target: fabricui.LinkEnd{Node: *b.Node, Endpoint: *b.Endpoint}, Cluster: b.Cluster})
}

// planWait is how long a plan waits for a sleeping node whose list the image
// lacks: less than the handler's bound of a plan, so that the answer says that
// the node sleeps.
const planWait = 20 * time.Second

func (l links) Plan(ctx context.Context, req fabricui.LinkRequest) ([]fabricui.LinkChange, error) {
	op, err := l.operator()
	if err != nil {
		return nil, err
	}
	p, err := planFrom(client.WithICDAwaitTimeout(ctx, planWait), op, nil, creation(req))
	if err != nil {
		return nil, linkError(err)
	}
	return additions(&p), nil
}

// --- operations ---

var stepKinds = map[link.StepKind]fabricui.LinkStepKind{
	link.StepRead: fabricui.LinkStepRead, link.StepAwaitWake: fabricui.LinkStepAwaitWake, link.StepSleepyNode: fabricui.LinkStepSleepyNode,
	link.StepWriteACL: fabricui.LinkStepWriteACL, link.StepWriteBinding: fabricui.LinkStepWriteBinding, link.StepRetry: fabricui.LinkStepRetry,
	link.StepRestoreBinding: fabricui.LinkStepRestoreBinding, link.StepWithdraw: fabricui.LinkStepWithdraw, link.StepQueued: fabricui.LinkStepQueued,
}

// steps hands go-fabric's steps to the port; one the port does not name is
// left out.
func steps(ctx context.Context, progress func(context.Context, fabricui.LinkStep)) func(link.Step) {
	return func(st link.Step) {
		if kind, ok := stepKinds[st.Kind]; ok && progress != nil {
			progress(ctx, fabricui.LinkStep{Kind: kind, Node: st.Node, CheckIn: st.CheckIn, Deadline: st.Deadline})
		}
	}
}

func (l links) Apply(ctx context.Context, req fabricui.LinkRequest, wait time.Duration, approve func([]fabricui.LinkChange) error, progress func(context.Context, fabricui.LinkStep)) (fabricui.LinkResult, error) {
	op, err := l.operator()
	if err != nil {
		return fabricui.LinkResult{}, err
	}
	ctx = client.WithICDAwaitTimeout(ctx, wait)
	step := steps(ctx, progress)
	p, err := planFrom(ctx, op, step, creation(req))
	if err != nil {
		return fabricui.LinkResult{}, unbegun(err)
	}
	changes := additions(&p)
	if err := approve(changes); err != nil {
		return fabricui.LinkResult{}, err
	}
	res, err := op.Apply(ctx, p, step)
	if err != nil {
		return fabricui.LinkResult{}, failure(err, &res)
	}
	return fabricui.LinkResult{Changes: changes, Retries: res.Retries}, nil
}

// Remove plans on the images and lets go-fabric make the plan again on the
// devices before it writes. The user named what is to go, no list of changes:
// when the images say that nothing of it stands, or turn out to be behind, the
// devices are read and the removal is planned on that.
func (l links) Remove(ctx context.Context, req fabricui.LinkRemoval, wait time.Duration, progress func(context.Context, fabricui.LinkStep)) (fabricui.LinkResult, error) {
	op, err := l.operator()
	if err != nil {
		return fabricui.LinkResult{}, err
	}
	ctx = client.WithICDAwaitTimeout(ctx, wait)
	step := steps(ctx, progress)
	r := removalOf(req)
	plan := removal(req.Source.Node, r)
	p, err := planFrom(ctx, op, step, plan)
	if err != nil {
		return fabricui.LinkResult{}, unbegun(err)
	}
	var res link.Result
	behind := p.Empty()
	if !behind {
		res, err = op.Apply(ctx, p, step)
		ae, ok := errors.AsType[*link.ApplyError](err)
		behind = ok && ae.Stage == link.StageCheck && errors.Is(err, link.ErrStalePlan)
	}
	if behind {
		st, rerr := op.Read(ctx, r.Query(), step)
		if rerr != nil {
			return fabricui.LinkResult{}, unbegun(rerr)
		}
		if p, err = plan(st); err != nil {
			return fabricui.LinkResult{}, unbegun(err)
		}
		res, err = op.Apply(ctx, p, step)
	}
	if err != nil {
		return fabricui.LinkResult{}, failure(err, &res)
	}
	out := fabricui.LinkResult{Retries: res.Retries, UnknownNodes: res.UnknownTargets}
	if res.Binding {
		for _, b := range p.RemovedBindings {
			out.Changes = appendBinding(out.Changes, p.Source, b, true)
		}
	}
	for _, g := range res.Removed {
		out.Changes = append(out.Changes, grantChange(g, true))
	}
	return out, nil
}

// --- errors ---

// linkKinds are go-fabric's refusals and failures in the port's kinds.
var linkKinds = []struct{ is, kind error }{
	{link.ErrStalePlan, fabricui.ErrLinkPlanChanged},
	{link.ErrACLEntriesExhausted, fabricui.ErrLinkACLFull},
	{link.ErrLimitsUnknown, fabricui.ErrLinkLimitsUnknown},
	{link.ErrBindingTableFull, fabricui.ErrLinkBindingFull},
	{link.ErrGrantNeeded, fabricui.ErrLinkGrantNeeded},
	{link.ErrNotRead, fabricui.ErrLinkNotRead},
	{link.ErrUnknownNode, fabricui.ErrNodeNotFound},
	{link.ErrNoClusters, fabricui.ErrInvalidArgument},
	{link.ErrConflictingClusters, fabricui.ErrInvalidArgument},
	{link.ErrSeveralSources, fabricui.ErrInvalidArgument},
}

// linkError maps an error of controller/link to the port's kinds; the node a
// refusal names stays with it.
func linkError(err error) error {
	ref, refused := errors.AsType[*link.Refusal](err)
	kind := error(nil)
	for _, k := range linkKinds {
		if errors.Is(err, k.is) {
			kind = k.kind
			break
		}
	}
	ae, applied := errors.AsType[*link.ApplyError](err)
	_, asleep := errors.AsType[*client.ICDPeerAsleepError](err)
	switch {
	case kind != nil:
	case asleep:
		kind = fabricui.ErrLinkNodeAsleep
	case errors.Is(err, client.ErrNoList):
		// Without a list to write a Binding into, the source is refused by
		// the plan or fails its write; the same of an ACL is a node that does
		// not report it.
		kind = fabricui.ErrLinkNotRead
		if refused || (applied && ae.Stage == link.StageBinding) {
			kind = fabricui.ErrLinkNotBindable
		}
	default:
		return nodeError(err)
	}
	mapped := fmt.Errorf("%w: %w", kind, err)
	if refused {
		return &fabricui.LinkRefusal{Node: ref.Node, Needed: ref.Needed, Limit: ref.Limit, Err: mapped}
	}
	return mapped
}

// unbegun is an error before the first write: a refusal, or a node that did
// not answer a read, after which everything is as it was.
func unbegun(err error) error {
	mapped := linkError(err)
	if _, refused := errors.AsType[*link.Refusal](err); refused {
		return mapped
	}
	return &fabricui.LinkFailure{Outcome: fabricui.LinkOutcome{Stage: fabricui.LinkStageCheck, Binding: fabricui.LinkBindingUnchanged}, Err: mapped}
}

var (
	stages = map[link.Stage]fabricui.LinkStage{
		link.StageCheck: fabricui.LinkStageCheck, link.StageACL: fabricui.LinkStageACL, link.StageBinding: fabricui.LinkStageBinding,
	}
	bindingOutcomes = map[link.BindingOutcome]fabricui.LinkBindingOutcome{
		link.BindingUnchanged: fabricui.LinkBindingUnchanged, link.BindingWritten: fabricui.LinkBindingWritten, link.BindingRestored: fabricui.LinkBindingRestored,
		link.BindingPartial: fabricui.LinkBindingPartial, link.BindingUnknown: fabricui.LinkBindingUnknown,
	}
)

// failure is a failed apply with what stands; res is what it had written, a
// removal's grants among it.
func failure(err error, res *link.Result) error {
	ae, ok := errors.AsType[*link.ApplyError](err)
	if !ok {
		return unbegun(err)
	}
	out := fabricui.LinkOutcome{Stage: stages[ae.Stage], Node: ae.Node, Binding: bindingOutcomes[ae.Binding]}
	for _, g := range res.Removed {
		out.Grants = append(out.Grants, grantOutcome(g, fabricui.LinkGrantGone, nil))
	}
	for _, g := range ae.Grants {
		state := fabricui.LinkGrantGone
		switch {
		case errors.Is(g.Err, link.ErrNotConfirmed):
			state = fabricui.LinkGrantUnconfirmed
		case errors.Is(g.Err, link.ErrGrantNeeded):
			state = fabricui.LinkGrantNeeded
		case g.Stands:
			state = fabricui.LinkGrantStands
		}
		out.Grants = append(out.Grants, grantOutcome(g.Grant, state, g.Err))
	}
	return &fabricui.LinkFailure{Outcome: out, Err: linkError(err)}
}

func grantOutcome(g link.Grant, state fabricui.LinkGrantStanding, err error) fabricui.LinkGrantOutcome {
	return fabricui.LinkGrantOutcome{Subject: g.Subject, Target: linkEnd(g.Target), Cluster: g.Cluster, State: state, Err: err}
}

// --- the check ---

// watched is one cluster a watch compares.
type watched struct {
	end     fabricui.LinkEnd
	cluster *client.Cluster
	version datatype.DataVersion
}

// Watch compares the data versions of the clusters the targets name whenever a
// node's image changes, which its default subscription does. A cluster without
// a version, and a node without that subscription, cannot be watched.
func (l links) Watch(ctx context.Context, targets []fabricui.LinkTarget) (fabricui.LinkReaction, error) {
	seen := make(chan fabricui.LinkReaction, 1)
	var stops []func()
	var silent []fabricui.LinkEnd
	defer func() {
		for _, stop := range stops {
			stop()
		}
	}()
	for _, t := range targets {
		n, ok := l.s.lookup(t.Node)
		if !ok {
			return fabricui.LinkReaction{}, fmt.Errorf("%w: %016X", fabricui.ErrNodeNotFound, uint64(t.Node))
		}
		list := watchedOf(n.n, t)
		if len(list) == 0 || !n.n.SubscriptionActive() {
			silent = append(silent, t.LinkEnd)
			continue
		}
		look := func(context.Context) {
			for _, w := range list {
				if v, ok := w.cluster.Version(); ok && v != w.version {
					select {
					case seen <- fabricui.LinkReaction{State: fabricui.LinkReacted, Target: w.end, Cluster: w.cluster.ID()}:
					default:
					}
					return
				}
			}
		}
		stops = append(stops, n.n.OnChanged(look))
		look(ctx) // a report between the versions above and the registration
	}
	if len(stops) == 0 {
		return fabricui.LinkReaction{State: fabricui.LinkNotObservable, NotObservable: silent}, nil
	}
	select {
	case r := <-seen:
		r.NotObservable = silent
		return r, nil
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return fabricui.LinkReaction{State: fabricui.LinkSilent, NotObservable: silent}, nil
		}
		return fabricui.LinkReaction{}, ctx.Err()
	}
}

// watchedOf are the clusters of a target whose version the image knows: those
// it names, or every one of the endpoint.
func watchedOf(n *client.Node, t fabricui.LinkTarget) []watched {
	ep := n.Endpoint(t.Endpoint)
	if ep == nil {
		return nil
	}
	var out []watched
	for _, c := range ep.Clusters() {
		if !t.AllClusters && !slices.Contains(t.Clusters, c.ID()) {
			continue
		}
		if v, ok := c.Version(); ok {
			out = append(out, watched{t.LinkEnd, c, v})
		}
	}
	return out
}

// clientClusters is an endpoint's Descriptor ClientList with what a link
// proposes; nil while the image lacks the list.
func clientClusters(version *schema.VersionProfile, ep *client.Endpoint) []fabricui.ClientCluster {
	var ids []datatype.ClusterID
	if !endpointValue(version, ep, clusterDescriptor, attrClientList, &ids) {
		return nil
	}
	return proposals(version, ids)
}

// proposals are the clusters of a ClientList, each once and by ascending id,
// with what a link proposes of it. link.MatchClusters answers that for a pair
// of lists, and the proposal is a property of the cluster alone: it is asked
// for one cluster at a time, for the list is the device's to make long and a
// match looks each id up in the other list.
func proposals(version *schema.VersionProfile, ids []datatype.ClusterID) []fabricui.ClientCluster {
	ids = slices.Compact(slices.Sorted(slices.Values(ids)))
	out := make([]fabricui.ClientCluster, 0, len(ids))
	for i := range ids {
		one := ids[i : i+1]
		for _, m := range link.MatchClusters(version, one, one) {
			out = append(out, fabricui.ClientCluster{ID: m.Cluster, Name: clusterName(version, m.Cluster, nil), Propose: m.Proposed})
		}
	}
	return out
}

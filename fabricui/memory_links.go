// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"

	"thingfabric.dev/go-fabric/datatype"
)

// Links implements [ControllerSource]: links over the Binding and ACL lists
// the in-memory nodes hold, the lists the raw routes read and write; nil with
// NoLinks. It knows the grants it writes itself and no more of the
// access-control rules than a demonstration needs; go-fabric's controller/link
// has them.
func (m *MemoryController) Links() LinkSource {
	if m.NoLinks {
		return nil
	}
	return memoryLinks{m}
}

type memoryLinks struct{ m *MemoryController }

// The privilege and the auth mode of a grant, as on the wire.
const (
	memoryOperate = 3
	memoryCASE    = 2
)

type memoryBinding struct {
	Node     *datatype.NodeID         `json:"node,omitempty"`
	Group    *datatype.GroupID        `json:"group,omitempty"`
	Endpoint *datatype.EndpointNumber `json:"endpoint,omitempty"`
	Cluster  *datatype.ClusterID      `json:"cluster,omitempty"`
	Fabric   int                      `json:"fabricIndex"`
}

type memoryGrant struct {
	Cluster    *datatype.ClusterID      `json:"cluster"`
	Endpoint   *datatype.EndpointNumber `json:"endpoint"`
	DeviceType *datatype.DeviceTypeID   `json:"deviceType"`
}

type memoryEntry struct {
	Privilege int           `json:"privilege"`
	AuthMode  int           `json:"authMode"`
	Subjects  []uint64      `json:"subjects"`
	Targets   []memoryGrant `json:"targets"`
	Fabric    int           `json:"fabricIndex"`
}

// ours reports an entry of the shape a link writes: one node, Operate, each
// target an endpoint.
func (e *memoryEntry) ours() bool {
	return e.Privilege == memoryOperate && e.AuthMode == memoryCASE && len(e.Subjects) == 1 && len(e.Targets) > 0 &&
		!slices.ContainsFunc(e.Targets, func(t memoryGrant) bool { return t.Endpoint == nil || t.DeviceType != nil })
}

// memoryLinkState is what the nodes hold; a list a node lacks is absent.
type memoryLinkState struct {
	ids      []datatype.NodeID
	bindings map[LinkEnd][]memoryBinding
	unread   []LinkUnread
	acl      map[datatype.NodeID][]memoryEntry
}

func (l memoryLinks) state() memoryLinkState {
	s := memoryLinkState{bindings: map[LinkEnd][]memoryBinding{}, acl: map[datatype.NodeID][]memoryEntry{}}
	l.m.mu.Lock()
	nodes := maps.Clone(l.m.nodes)
	l.m.mu.Unlock()
	s.ids = slices.Sorted(maps.Keys(nodes))
	for _, id := range s.ids {
		n := nodes[id]
		n.mu.Lock()
		for i := range n.spec.endpoints {
			ep := &n.spec.endpoints[i]
			if !slices.ContainsFunc(ep.Clusters, func(c NodeCluster) bool { return c.ID == clusterBinding }) {
				continue
			}
			var list []memoryBinding
			if json.Unmarshal(n.spec.values[AttributePath{ep.Number, clusterBinding, attributeBinding}], &list) != nil {
				s.unread = append(s.unread, LinkUnread{Node: id, Endpoint: ptr(ep.Number)})
				continue
			}
			s.bindings[LinkEnd{id, ep.Number}] = list
		}
		var acl []memoryEntry
		if json.Unmarshal(n.spec.values[AttributePath{0, clusterAccessControl, attributeACL}], &acl) == nil {
			s.acl[id] = acl
		} else {
			s.unread = append(s.unread, LinkUnread{Node: id, AccessControl: true})
		}
		n.mu.Unlock()
	}
	return s
}

func (s *memoryLinkState) holds(id datatype.NodeID) bool { return slices.Contains(s.ids, id) }

// each calls fn for every Binding that is a link.
func (s *memoryLinkState) each(fn func(source, target LinkEnd, cluster *datatype.ClusterID)) {
	for _, source := range slices.SortedFunc(maps.Keys(s.bindings), compareEnds) {
		for _, b := range s.bindings[source] {
			if b.Node != nil && b.Endpoint != nil {
				fn(source, LinkEnd{*b.Node, *b.Endpoint}, b.Cluster)
			}
		}
	}
}

func (s *memoryLinkState) bound(source, target LinkEnd, cluster *datatype.ClusterID) bool {
	return slices.ContainsFunc(s.bindings[source], func(b memoryBinding) bool {
		return b.Node != nil && b.Endpoint != nil && (LinkEnd{*b.Node, *b.Endpoint}) == target && compareClusters(b.Cluster, cluster) == 0
	})
}

// covered reports an entry on the target's node that lets subject in.
func (s *memoryLinkState) covered(subject datatype.NodeID, target LinkEnd, cluster *datatype.ClusterID) bool {
	return slices.ContainsFunc(s.acl[target.Node], func(e memoryEntry) bool {
		return e.Privilege >= memoryOperate && e.AuthMode == memoryCASE &&
			(len(e.Subjects) == 0 || slices.Contains(e.Subjects, uint64(subject))) &&
			(len(e.Targets) == 0 || slices.ContainsFunc(e.Targets, func(t memoryGrant) bool {
				return t.DeviceType == nil && (t.Endpoint == nil || *t.Endpoint == target.Endpoint) &&
					(t.Cluster == nil || (cluster != nil && *t.Cluster == *cluster))
			}))
	})
}

// needed reports a Binding of subject, on any endpoint, that the grant is for.
func (s *memoryLinkState) needed(subject datatype.NodeID, target LinkEnd, cluster *datatype.ClusterID) bool {
	found := false
	s.each(func(source, t LinkEnd, c *datatype.ClusterID) {
		found = found || (source.Node == subject && t == target && compareClusters(c, cluster) == 0)
	})
	return found
}

func (l memoryLinks) Links() LinkOverview {
	s := l.state()
	o := LinkOverview{Unread: s.unread}
	s.each(func(source, target LinkEnd, cluster *datatype.ClusterID) {
		b := LinkBinding{Source: source, Target: target, Cluster: cluster, State: LinkGrantMissing}
		_, read := s.acl[target.Node]
		switch {
		case target.Node == source.Node:
			b.State = LinkOK
		case !s.holds(target.Node):
			b.State = LinkTargetUnknown
		case !read:
			b.State = LinkNotRead
		case s.covered(source.Node, target, cluster):
			b.State = LinkOK
		}
		o.Bindings = append(o.Bindings, b)
	})
	for source, list := range s.bindings {
		for _, b := range list {
			if b.Node == nil || b.Endpoint == nil {
				o.Others = append(o.Others, source)
			}
		}
	}
	for _, id := range s.ids {
		for i := range s.acl[id] {
			e := &s.acl[id][i]
			if !e.ours() {
				continue
			}
			subject := datatype.NodeID(e.Subjects[0])
			state := GrantOrphan
			if !s.holds(subject) {
				state = GrantSubjectUnknown
			} else if slices.ContainsFunc(s.unread, func(u LinkUnread) bool { return u.Node == subject && !u.AccessControl }) {
				state = GrantSubjectUnread
			}
			for _, t := range e.Targets {
				if g := (LinkGrant{Subject: subject, Target: LinkEnd{id, *t.Endpoint}, Cluster: t.Cluster, State: state}); !s.needed(subject, g.Target, g.Cluster) {
					o.Grants = append(o.Grants, g)
				}
			}
		}
	}
	return o
}

func (l memoryLinks) Delivery(id datatype.NodeID) LinkDelivery {
	n, ok := l.m.Node(id)
	if !ok {
		return LinkDeliverNow
	}
	if icd, ok := n.ICD(); ok && icd.Registered && icd.OperatingMode == "lit" {
		if icd.Awake {
			return LinkDeliverNow
		}
		return LinkDeliverAwaitWake
	}
	if p := n.Properties(); p.IntermittentlyConnected || p.ThreadSleepyEndDevice {
		return LinkDeliverSleepy
	}
	return LinkDeliverNow
}

// namedClusters are the clusters a target names, nil for the whole endpoint.
func namedClusters(t LinkTarget) []*datatype.ClusterID {
	if t.AllClusters {
		return []*datatype.ClusterID{nil}
	}
	out := make([]*datatype.ClusterID, 0, len(t.Clusters))
	for i := range t.Clusters {
		out = append(out, &t.Clusters[i])
	}
	return out
}

func (l memoryLinks) Plan(_ context.Context, req LinkRequest) ([]LinkChange, error) {
	s := l.state()
	if !s.holds(req.Source.Node) {
		return nil, fmt.Errorf("%w: %016X", ErrNodeNotFound, uint64(req.Source.Node))
	}
	if _, ok := s.bindings[req.Source]; !ok {
		return nil, &LinkRefusal{Node: req.Source.Node, Err: ErrLinkNotBindable}
	}
	var grants, bindings []LinkChange
	for _, t := range req.Targets {
		if !s.holds(t.Node) {
			return nil, fmt.Errorf("%w: %016X", ErrNodeNotFound, uint64(t.Node))
		}
		if _, ok := s.acl[t.Node]; !ok {
			return nil, &LinkRefusal{Node: t.Node, Err: ErrLinkNotRead}
		}
		for _, c := range namedClusters(t) {
			if t.Node != req.Source.Node && !s.covered(req.Source.Node, t.LinkEnd, c) {
				if err := l.room(&s, req.Source.Node, t.Node); err != nil {
					return nil, err
				}
				grants = append(grants, LinkChange{Grant: true, Source: LinkEnd{Node: req.Source.Node}, Target: t.LinkEnd, Cluster: c})
			}
			if !s.bound(req.Source, t.LinkEnd, c) {
				bindings = append(bindings, LinkChange{Source: req.Source, Target: t.LinkEnd, Cluster: c})
			}
		}
	}
	return append(grants, bindings...), nil
}

// room refuses a grant that needs an entry the node has no room for.
func (l memoryLinks) room(s *memoryLinkState, subject, node datatype.NodeID) error {
	limit := l.m.LinkEntries
	switch {
	case limit < 0:
		return &LinkRefusal{Node: node, Err: ErrLinkLimitsUnknown}
	case limit == 0:
		limit = 4
	}
	acl := s.acl[node]
	if len(acl) >= limit && !slices.ContainsFunc(acl, func(e memoryEntry) bool { return e.ours() && e.Subjects[0] == uint64(subject) }) {
		return &LinkRefusal{Node: node, Needed: len(acl) + 1, Limit: limit, Err: ErrLinkACLFull}
	}
	return nil
}

// memoryOperation is one running operation.
type memoryOperation struct {
	memoryLinks
	wait     time.Duration
	progress func(context.Context, LinkStep)
	awake    map[datatype.NodeID]bool
}

func (o *memoryOperation) step(ctx context.Context, st LinkStep) error {
	if o.progress != nil {
		o.progress(ctx, st)
	}
	if o.m.OnLinkStep != nil {
		if err := o.m.OnLinkStep(ctx, st); err != nil {
			return err
		}
	}
	return ctx.Err()
}

// hold waits until no other operation works on one of the source nodes and
// takes them; release gives them back. They are taken in node order, so two
// operations do not wait for each other.
func (o *memoryOperation) hold(ctx context.Context, nodes ...datatype.NodeID) (release func(), err error) {
	slices.Sort(nodes)
	nodes = slices.Compact(nodes)
	ended := make(chan struct{})
	taken := 0
	release = func() {
		o.m.mu.Lock()
		for _, id := range nodes[:taken] {
			delete(o.m.linkSources, id)
		}
		o.m.mu.Unlock()
		close(ended)
	}
	for _, id := range nodes {
		for told := false; ; told = true {
			o.m.mu.Lock()
			other, busy := o.m.linkSources[id]
			if !busy {
				if o.m.linkSources == nil {
					o.m.linkSources = map[datatype.NodeID]chan struct{}{}
				}
				o.m.linkSources[id] = ended
				taken++
			}
			o.m.mu.Unlock()
			if !busy {
				break
			}
			if !told {
				end, _ := ctx.Deadline()
				err = o.step(ctx, LinkStep{Kind: LinkStepQueued, Node: id, Deadline: end})
			}
			if err == nil {
				select {
				case <-other:
				case <-ctx.Done():
					err = ctx.Err()
				}
			}
			if err != nil {
				release()
				return nil, &LinkFailure{Outcome: LinkOutcome{Stage: LinkStageCheck, Node: id, Binding: LinkBindingUnchanged}, Err: err}
			}
		}
	}
	return release, nil
}

// reach tells a step on a node as go-fabric's operation does, a wait for the
// node before it, and then waits for a node that sleeps, once per operation.
func (o *memoryOperation) reach(ctx context.Context, kind LinkStepKind, id datatype.NodeID) error {
	delivery, now := o.Delivery(id), time.Now()
	sleeps := delivery == LinkDeliverAwaitWake && !o.awake[id]
	wait := LinkStep{Node: id}
	switch {
	case sleeps:
		wait.Kind, wait.CheckIn, wait.Deadline = LinkStepAwaitWake, now.Add(time.Hour), now.Add(o.wait)
	case delivery == LinkDeliverSleepy:
		wait.Kind, wait.Deadline = LinkStepSleepyNode, now.Add(30*time.Second)
	}
	if wait.Kind != "" {
		if err := o.step(ctx, wait); err != nil {
			return err
		}
	}
	if err := o.step(ctx, LinkStep{Kind: kind, Node: id}); err != nil || !sleeps {
		return err
	}
	timer := time.NewTimer(min(o.m.LinkWake, o.wait))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
	}
	if o.m.LinkWake > o.wait {
		return ErrLinkNodeAsleep
	}
	o.awake[id] = true
	return nil
}

// write makes the changes of one node's list.
func (o *memoryOperation) write(ctx context.Context, kind LinkStepKind, node datatype.NodeID, changes []LinkChange) error {
	if err := o.reach(ctx, kind, node); err != nil {
		return err
	}
	o.m.mu.Lock()
	n, ok := o.m.nodes[node]
	o.m.mu.Unlock()
	if !ok {
		return fmt.Errorf("%w: %016X", ErrNodeNotFound, uint64(node))
	}
	n.mu.Lock()
	for i := range changes {
		n.link(&changes[i])
	}
	n.mu.Unlock()
	o.m.publish(ctx, ControllerEvent{Type: EventNodeUpdated, Node: node})
	return nil
}

// look reads the lists of nodes, in this order; a node that is not held is
// left out. A failure there is one before the first write.
func (o *memoryOperation) look(ctx context.Context, nodes ...datatype.NodeID) error {
	for i, id := range nodes {
		if _, held := o.m.Node(id); !held || slices.Contains(nodes[:i], id) {
			continue
		}
		if err := o.reach(ctx, LinkStepRead, id); err != nil {
			return &LinkFailure{Outcome: LinkOutcome{Stage: LinkStageCheck, Node: id, Binding: LinkBindingUnchanged}, Err: err}
		}
	}
	return nil
}

// link makes one change; the caller holds mu.
func (n *memoryNode) link(c *LinkChange) {
	if !c.Grant {
		path := AttributePath{c.Source.Endpoint, clusterBinding, attributeBinding}
		var list []memoryBinding
		_ = json.Unmarshal(n.spec.values[path], &list)
		if c.Remove {
			list = slices.DeleteFunc(list, func(b memoryBinding) bool {
				return b.Node != nil && b.Endpoint != nil && (LinkEnd{*b.Node, *b.Endpoint}) == c.Target && compareClusters(b.Cluster, c.Cluster) == 0
			})
		} else {
			list = append(list, memoryBinding{Node: &c.Target.Node, Endpoint: &c.Target.Endpoint, Cluster: c.Cluster, Fabric: 1})
		}
		n.spec.values[path] = mustJSON(nonNil(list))
		return
	}
	path := AttributePath{0, clusterAccessControl, attributeACL}
	var acl []memoryEntry
	_ = json.Unmarshal(n.spec.values[path], &acl)
	target := memoryGrant{Cluster: c.Cluster, Endpoint: &c.Target.Endpoint}
	entry := slices.IndexFunc(acl, func(e memoryEntry) bool { return e.ours() && e.Subjects[0] == uint64(c.Source.Node) })
	switch {
	case c.Remove:
		for i := range acl {
			if acl[i].ours() && acl[i].Subjects[0] == uint64(c.Source.Node) {
				acl[i].Targets = slices.DeleteFunc(acl[i].Targets, func(t memoryGrant) bool {
					return *t.Endpoint == c.Target.Endpoint && compareClusters(t.Cluster, c.Cluster) == 0
				})
			}
		}
		// Without its last target an entry would grant the whole node.
		acl = slices.DeleteFunc(acl, func(e memoryEntry) bool { return e.Targets != nil && len(e.Targets) == 0 })
	case entry >= 0:
		acl[entry].Targets = append(acl[entry].Targets, target)
	default:
		acl = append(acl, memoryEntry{Privilege: memoryOperate, AuthMode: memoryCASE, Subjects: []uint64{uint64(c.Source.Node)}, Targets: []memoryGrant{target}, Fabric: 1})
	}
	n.spec.values[path] = mustJSON(acl)
}

// byNode groups the changes of a kind by the node that is written, in node
// order.
func byNode(changes []LinkChange, grant bool) (nodes []datatype.NodeID, of map[datatype.NodeID][]LinkChange) {
	of = map[datatype.NodeID][]LinkChange{}
	for _, c := range changes {
		if c.Grant == grant {
			node := c.Source.Node
			if grant {
				node = c.Target.Node
			}
			of[node] = append(of[node], c)
		}
	}
	return slices.Sorted(maps.Keys(of)), of
}

func (l memoryLinks) operation(wait time.Duration, progress func(context.Context, LinkStep)) *memoryOperation {
	return &memoryOperation{memoryLinks: l, wait: wait, progress: progress, awake: map[datatype.NodeID]bool{}}
}

// Apply implements [LinkSource]: the grants, then the Bindings. A failure
// takes the grants back, unless OnLinkStep refuses the withdraw step.
func (l memoryLinks) Apply(ctx context.Context, req LinkRequest, wait time.Duration, approve func([]LinkChange) error, progress func(context.Context, LinkStep)) (LinkResult, error) {
	o := l.operation(wait, progress)
	release, err := o.hold(ctx, req.Source.Node)
	if err != nil {
		return LinkResult{}, err
	}
	defer release()
	changes, err := l.Plan(ctx, req)
	if err != nil {
		return LinkResult{}, err
	}
	if err := approve(changes); err != nil {
		return LinkResult{}, err
	}
	if len(changes) == 0 {
		return LinkResult{}, nil
	}
	var written []LinkChange
	nodes, grants := byNode(changes, true)
	// The lists it finds as they should be are looked at, not written.
	var asIs []datatype.NodeID
	for _, t := range req.Targets {
		if t.Node != req.Source.Node && !slices.Contains(nodes, t.Node) {
			asIs = append(asIs, t.Node)
		}
	}
	slices.Sort(asIs)
	if len(changes) == len(slices.Concat(slices.Collect(maps.Values(grants))...)) {
		asIs = append(asIs, req.Source.Node)
	}
	if err := o.look(ctx, asIs...); err != nil {
		return LinkResult{}, err
	}
	for _, id := range nodes {
		if err := o.write(ctx, LinkStepWriteACL, id, grants[id]); err != nil {
			return LinkResult{}, o.failed(ctx, LinkStageACL, id, written, err)
		}
		written = append(written, grants[id]...)
	}
	sources, bindings := byNode(changes, false)
	for _, id := range sources {
		if err := o.write(ctx, LinkStepWriteBinding, id, bindings[id]); err != nil {
			return LinkResult{}, o.failed(ctx, LinkStageBinding, id, written, err)
		}
	}
	return LinkResult{Changes: changes}, nil
}

// failed takes the written grants back and tells what stands.
func (o *memoryOperation) failed(ctx context.Context, stage LinkStage, node datatype.NodeID, written []LinkChange, cause error) error {
	ctx = context.WithoutCancel(ctx)
	out := LinkOutcome{Stage: stage, Node: node, Binding: LinkBindingUnchanged}
	nodes, grants := byNode(written, true)
	for _, id := range nodes {
		back := slices.Clone(grants[id])
		for i := range back {
			back[i].Remove = true
		}
		err := o.write(ctx, LinkStepWithdraw, id, back)
		for _, c := range back {
			g := LinkGrantOutcome{Subject: c.Source.Node, Target: c.Target, Cluster: c.Cluster, State: LinkGrantGone, Err: err}
			if err != nil {
				g.State = LinkGrantStands
			}
			out.Grants = append(out.Grants, g)
		}
	}
	return &LinkFailure{Outcome: out, Err: cause}
}

// removal is what req takes off, and the target nodes that are not held.
func (l memoryLinks) removal(req LinkRemoval) (changes []LinkChange, unknown []datatype.NodeID, err error) {
	s := l.state()
	if len(req.Targets) > 0 && !s.holds(req.Source.Node) {
		return nil, nil, fmt.Errorf("%w: %016X", ErrNodeNotFound, uint64(req.Source.Node))
	}
	type candidate struct {
		LinkGrant
		named bool
	}
	var grants []candidate
	for _, t := range req.Targets {
		if !s.holds(t.Node) && !slices.Contains(unknown, t.Node) {
			unknown = append(unknown, t.Node)
		}
		for _, c := range namedClusters(t) {
			if s.bound(req.Source, t.LinkEnd, c) {
				changes = append(changes, LinkChange{Remove: true, Source: req.Source, Target: t.LinkEnd, Cluster: c})
			}
			grants = append(grants, candidate{LinkGrant: LinkGrant{Subject: req.Source.Node, Target: t.LinkEnd, Cluster: c}})
		}
	}
	slices.Sort(unknown)
	for _, c := range changes {
		s.bindings[c.Source] = slices.DeleteFunc(s.bindings[c.Source], func(b memoryBinding) bool {
			return b.Node != nil && b.Endpoint != nil && (LinkEnd{*b.Node, *b.Endpoint}) == c.Target && compareClusters(b.Cluster, c.Cluster) == 0
		})
	}
	for _, g := range req.Grants {
		if !s.holds(g.Node) {
			return nil, nil, fmt.Errorf("%w: %016X", ErrNodeNotFound, uint64(g.Node))
		}
		if slices.ContainsFunc(s.unread, func(u LinkUnread) bool { return u.Node == g.Subject && !u.AccessControl }) {
			return nil, nil, &LinkRefusal{Node: g.Subject, Err: ErrLinkNotRead}
		}
		for _, c := range namedClusters(g.LinkTarget) {
			grants = append(grants, candidate{LinkGrant{Subject: g.Subject, Target: g.LinkEnd, Cluster: c}, true})
		}
	}
	for _, g := range grants {
		if s.needed(g.Subject, g.Target, g.Cluster) {
			if g.named {
				return nil, nil, &LinkRefusal{Node: g.Target.Node, Err: ErrLinkGrantNeeded}
			}
			continue
		}
		if slices.ContainsFunc(s.acl[g.Target.Node], func(e memoryEntry) bool {
			return e.ours() && e.Subjects[0] == uint64(g.Subject) && slices.ContainsFunc(e.Targets, func(t memoryGrant) bool {
				return *t.Endpoint == g.Target.Endpoint && compareClusters(t.Cluster, g.Cluster) == 0
			})
		}) {
			changes = append(changes, LinkChange{Grant: true, Remove: true, Source: LinkEnd{Node: g.Subject}, Target: g.Target, Cluster: g.Cluster})
		}
	}
	return changes, unknown, nil
}

// Remove implements [LinkSource]: the Bindings, then the grants. A failure
// leaves what was not reached.
func (l memoryLinks) Remove(ctx context.Context, req LinkRemoval, wait time.Duration, progress func(context.Context, LinkStep)) (LinkResult, error) {
	o := l.operation(wait, progress)
	var subjects []datatype.NodeID
	if len(req.Targets) > 0 {
		subjects = append(subjects, req.Source.Node)
	}
	for _, g := range req.Grants {
		subjects = append(subjects, g.Subject)
	}
	release, err := o.hold(ctx, subjects...)
	if err != nil {
		return LinkResult{}, err
	}
	defer release()
	changes, unknown, err := l.removal(req)
	if err != nil {
		return LinkResult{}, err
	}
	out := LinkOutcome{Binding: LinkBindingUnchanged}
	nodes, grants := byNode(changes, true)
	standing := func(state LinkGrantStanding, of ...datatype.NodeID) {
		for _, id := range of {
			for _, c := range grants[id] {
				out.Grants = append(out.Grants, LinkGrantOutcome{Subject: c.Source.Node, Target: c.Target, Cluster: c.Cluster, State: state})
			}
		}
	}
	// The targets' grants, then every Binding list they rest on.
	var lists []datatype.NodeID
	for _, t := range req.Targets {
		if t.Node != req.Source.Node {
			lists = append(lists, t.Node)
		}
	}
	for _, g := range req.Grants {
		lists = append(lists, g.Node)
	}
	if err := o.look(ctx, append(lists, subjects...)...); err != nil {
		if fail, ok := errors.AsType[*LinkFailure](err); ok {
			standing(LinkGrantStands, nodes...)
			fail.Outcome.Grants = out.Grants
		}
		return LinkResult{}, err
	}
	sources, bindings := byNode(changes, false)
	for _, id := range sources {
		if err := o.write(ctx, LinkStepWriteBinding, id, bindings[id]); err != nil {
			out.Stage, out.Node = LinkStageBinding, id
			standing(LinkGrantStands, nodes...)
			return LinkResult{}, &LinkFailure{Outcome: out, Err: err}
		}
		out.Binding = LinkBindingWritten
	}
	if len(sources) > 0 && len(nodes) > 0 {
		// Once more: the wait for the source may have been long.
		if err := o.look(ctx, subjects...); err != nil {
			if fail, ok := errors.AsType[*LinkFailure](err); ok {
				out.Stage, out.Node, out.Grants = LinkStageACL, fail.Outcome.Node, nil
				standing(LinkGrantStands, nodes...)
				fail.Outcome = out
			}
			return LinkResult{}, err
		}
	}
	for i, id := range nodes {
		if err := o.write(ctx, LinkStepWriteACL, id, grants[id]); err != nil {
			out.Stage, out.Node = LinkStageACL, id
			standing(LinkGrantGone, nodes[:i]...)
			standing(LinkGrantStands, nodes[i:]...)
			return LinkResult{}, &LinkFailure{Outcome: out, Err: err}
		}
	}
	return LinkResult{Changes: changes, UnknownNodes: unknown}, nil
}

// Watch implements [LinkSource]: the first change of a node a target names is
// a reaction of the first cluster it names. A disabled node reports nothing.
func (l memoryLinks) Watch(ctx context.Context, targets []LinkTarget) (LinkReaction, error) {
	var silent []LinkEnd
	for _, t := range targets {
		n, ok := l.m.Node(t.Node)
		if !ok {
			return LinkReaction{}, fmt.Errorf("%w: %016X", ErrNodeNotFound, uint64(t.Node))
		}
		if !n.SubscriptionActive() {
			silent = append(silent, t.LinkEnd)
		}
	}
	if len(silent) == len(targets) {
		return LinkReaction{State: LinkNotObservable, NotObservable: silent}, nil
	}
	seen := make(chan LinkReaction, 1)
	defer l.m.Observe(func(_ context.Context, e ControllerEvent) {
		i := slices.IndexFunc(targets, func(t LinkTarget) bool { return t.Node == e.Node })
		if e.Type != EventNodeUpdated || i < 0 {
			return
		}
		r := LinkReaction{State: LinkReacted, Target: targets[i].LinkEnd, NotObservable: silent}
		if len(targets[i].Clusters) > 0 {
			r.Cluster = targets[i].Clusters[0]
		}
		select {
		case seen <- r:
		default:
		}
	})()
	select {
	case r := <-seen:
		return r, nil
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return LinkReaction{State: LinkSilent, NotObservable: silent}, nil
		}
		return LinkReaction{}, ctx.Err()
	}
}

// AddLinkSample adds four nodes that show links in every state, for a
// demonstration and the pages' tests (contract 0.28.0): a sleeping dimmer
// switch 0x21 with two endpoints, a dimmable light 0x22, a push button 0x23
// that reports events only, and a fan 0x24 whose lists the controller has not
// read. Call it before the handler serves.
func (m *MemoryController) AddLinkSample() {
	id := datatype.NodeID(0x21)
	root := NodeEndpoint{Number: 0, DeviceTypes: []NodeDeviceType{{ID: 0x0016, Name: "RootNode", Revision: 4}}, Clusters: []NodeCluster{
		{ID: 0x001D, Name: "Descriptor", Revision: 3}, {ID: clusterAccessControl, Name: "AccessControl", Revision: 3},
	}}
	sample := func(name string, product uint16, eps ...NodeEndpoint) memorySpec {
		return memorySpec{
			basic:     NodeBasic{VendorID: 0xFFF1, VendorName: "Test Vendor", ProductID: product, ProductName: name, NodeLabel: name},
			record:    NodeRecord{FabricIndexOnPeer: 1, Addresses: []string{fmt.Sprintf("[fd00::%x]:5540", product)}, CommissionedAt: memoryTime},
			props:     NodeProperties{SupportsThread: true, DeviceTypes: []datatype.DeviceTypeID{0x0016, eps[0].DeviceTypes[0].ID}},
			endpoints: append([]NodeEndpoint{cloneEndpoint(root)}, eps...),
			values:    map[AttributePath]json.RawMessage{},
			conn:      ConnectionConnected,
		}
	}
	identify := NodeCluster{ID: 0x0003, Name: "Identify", Revision: 6}
	onOff, level := NodeCluster{ID: 0x0006, Name: "OnOff", Revision: 6}, NodeCluster{ID: 0x0008, Name: "LevelControl", Revision: 7}
	list := NodeCluster{ID: clusterBinding, Name: "Binding", Revision: 1}
	dimmer := func(n datatype.EndpointNumber) NodeEndpoint {
		return NodeEndpoint{
			Number: n, DeviceTypes: []NodeDeviceType{{ID: 0x0104, Name: "DimmerSwitch", Revision: 4}}, Clusters: []NodeCluster{identify, list},
			ClientClusters: []ClientCluster{{ID: 0x0003, Name: "Identify"}, {ID: 0x0006, Name: "OnOff", Propose: true}, {ID: 0x0008, Name: "LevelControl", Propose: true}},
		}
	}

	wall := sample("Wall Switch", 0x8021, dimmer(1), dimmer(2))
	wall.props.IntermittentlyConnected, wall.props.LongIdleTimeOperating, wall.props.BatteryPowered = true, true, true
	wall.icd = &ICDState{LITSupported: true, Registered: true, OperatingMode: "lit", Available: true, NextCheckIn: memoryTime.Add(time.Hour), LastCheckIn: memoryTime}
	wall.values[AttributePath{1, clusterBinding, attributeBinding}] = json.RawMessage(
		`[{"node":34,"endpoint":1,"cluster":6,"fabricIndex":1},{"node":153,"endpoint":1,"cluster":6,"fabricIndex":1}]`)
	wall.values[AttributePath{2, clusterBinding, attributeBinding}] = json.RawMessage(
		`[{"node":36,"endpoint":1,"cluster":6,"fabricIndex":1},{"group":1,"fabricIndex":1}]`)

	light := sample("Ceiling Light", 0x8022, NodeEndpoint{
		Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x0101, Name: "DimmableLight", Revision: 4}},
		Clusters: []NodeCluster{identify, onOff, level},
	})
	button := sample("Push Button", 0x8023, NodeEndpoint{
		Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x000F, Name: "GenericSwitch", Revision: 4}},
		Clusters: []NodeCluster{{ID: clusterSwitch, Name: "Switch", Revision: 2, Features: []string{"MomentarySwitch"}}},
	})
	fan := sample("Fan", 0x8024, NodeEndpoint{
		Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x002B, Name: "Fan", Revision: 4}}, Clusters: []NodeCluster{onOff, list},
	})

	m.mu.Lock()
	defer m.mu.Unlock()
	for _, s := range []*memorySpec{&wall, &light, &button, &fan} {
		m.nodes[id] = newMemoryNode(m, id, *s)
		id++
	}
	const admin = `{"privilege":5,"authMode":2,"subjects":[112233],"targets":null,"fabricIndex":1}`
	acl := AttributePath{0, clusterAccessControl, attributeACL}
	m.nodes[0x22].spec.values[acl] = json.RawMessage(`[` + admin +
		`,{"privilege":3,"authMode":2,"subjects":[33],"targets":[{"cluster":6,"endpoint":1,"deviceType":null},{"cluster":8,"endpoint":1,"deviceType":null}],"fabricIndex":1}` +
		`,{"privilege":3,"authMode":2,"subjects":[152],"targets":[{"cluster":null,"endpoint":1,"deviceType":null}],"fabricIndex":1}` +
		`,{"privilege":3,"authMode":2,"subjects":[36],"targets":[{"cluster":6,"endpoint":1,"deviceType":null}],"fabricIndex":1}]`)
	delete(m.nodes[0x24].spec.values, acl)
	for i := range m.nodes[0x24].spec.endpoints {
		m.nodes[0x24].spec.endpoints[i].ClientClusters = nil
	}
}

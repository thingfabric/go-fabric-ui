// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/cluster/spec/accesscontrol"
	"thingfabric.dev/go-fabric/cluster/spec/binding"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/controller/link"
	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// Every refusal and failure of go-fabric's link operation has its kind, bare
// and in the wrappers it comes in, and keeps the node and the numbers.
func TestLinkError(t *testing.T) {
	for _, c := range []struct{ err, kind error }{
		{link.ErrStalePlan, fabricui.ErrLinkPlanChanged},
		{fmt.Errorf("%w: %w", link.ErrStalePlan, link.ErrGrantNeeded), fabricui.ErrLinkPlanChanged},
		{link.ErrACLEntriesExhausted, fabricui.ErrLinkACLFull},
		{link.ErrLimitsUnknown, fabricui.ErrLinkLimitsUnknown},
		{link.ErrBindingTableFull, fabricui.ErrLinkBindingFull},
		{link.ErrGrantNeeded, fabricui.ErrLinkGrantNeeded},
		{link.ErrNotRead, fabricui.ErrLinkNotRead},
		{link.ErrUnknownNode, fabricui.ErrNodeNotFound},
		{link.ErrNoClusters, fabricui.ErrInvalidArgument},
		{link.ErrConflictingClusters, fabricui.ErrInvalidArgument},
		{link.ErrSeveralSources, fabricui.ErrInvalidArgument},
		{link.ErrACLFull, fabricui.ErrNodeFailed},
		{&client.ICDPeerAsleepError{Timeout: time.Minute}, fabricui.ErrLinkNodeAsleep},
		{client.ErrNoList, fabricui.ErrLinkNotRead},
		{client.ErrDisabled, fabricui.ErrConflict},
		{errors.New("no answer"), fabricui.ErrNodeFailed},
	} {
		if got := linkError(c.err); !errors.Is(got, c.kind) || !errors.Is(got, c.err) {
			t.Errorf("%v: %v, want %v", c.err, got, c.kind)
		}
		got := failure(&link.ApplyError{Stage: link.StageACL, Node: 7, Err: c.err, Binding: link.BindingUnchanged}, &link.Result{})
		if fail, ok := errors.AsType[*fabricui.LinkFailure](got); !ok || !errors.Is(got, c.kind) || fail.Outcome.Node != 7 {
			t.Errorf("applied %v: %v", c.err, got)
		}
	}
	ref, ok := errors.AsType[*fabricui.LinkRefusal](linkError(&link.Refusal{Node: 5, Needed: 5, Limit: 4, Err: link.ErrACLEntriesExhausted}))
	if !ok || ref.Node != 5 || ref.Needed != 5 || ref.Limit != 4 {
		t.Errorf("refusal %+v", ref)
	}
	if err := unbegun(&link.Refusal{Node: 5, Err: client.ErrNoList}); !errors.Is(err, fabricui.ErrLinkNotBindable) {
		t.Errorf("a source without a list: %v", err)
	}
	if err := linkError(&link.ApplyError{Stage: link.StageBinding, Err: client.ErrNoList}); !errors.Is(err, fabricui.ErrLinkNotBindable) {
		t.Errorf("a source that lost its list: %v", err)
	}
	if fail, ok := errors.AsType[*fabricui.LinkFailure](unbegun(errors.New("no answer"))); !ok || fail.Outcome.Stage != fabricui.LinkStageCheck || fail.Outcome.Binding != fabricui.LinkBindingUnchanged {
		t.Errorf("a failed read %+v", fail)
	}
}

// What stands after a failure: every outcome of the Bindings, every standing
// of a grant, the grants that went before it among them.
func TestLinkFailure_Outcome(t *testing.T) {
	grant := func(n datatype.NodeID) link.Grant {
		return link.Grant{Subject: 1, Target: link.Endpoint{Node: n, Endpoint: 1}}
	}
	res := link.Result{Binding: true, Removed: []link.Grant{grant(2)}}
	err := failure(&link.ApplyError{Stage: link.StageACL, Node: 3, Err: link.ErrStalePlan, Binding: link.BindingWritten, Grants: []link.GrantOutcome{
		{Grant: grant(3), Stands: true, Err: fmt.Errorf("%w: no answer", link.ErrNotConfirmed)},
		{Grant: grant(4), Stands: true, Err: link.ErrGrantNeeded},
		{Grant: grant(5), Stands: true},
		{Grant: grant(6)},
	}}, &res)
	fail, ok := errors.AsType[*fabricui.LinkFailure](err)
	if !ok || !errors.Is(err, fabricui.ErrLinkPlanChanged) || fail.Outcome.Stage != fabricui.LinkStageACL || fail.Outcome.Binding != fabricui.LinkBindingWritten {
		t.Fatalf("%v %+v", err, fail)
	}
	want := map[datatype.NodeID]fabricui.LinkGrantStanding{
		2: fabricui.LinkGrantGone, 3: fabricui.LinkGrantUnconfirmed, 4: fabricui.LinkGrantNeeded, 5: fabricui.LinkGrantStands, 6: fabricui.LinkGrantGone,
	}
	if len(fail.Outcome.Grants) != len(want) {
		t.Errorf("grants %+v", fail.Outcome.Grants)
	}
	for _, g := range fail.Outcome.Grants {
		if g.State != want[g.Target.Node] || g.Subject != 1 {
			t.Errorf("node %d: %s, want %s", g.Target.Node, g.State, want[g.Target.Node])
		}
	}
	for from, to := range map[link.BindingOutcome]fabricui.LinkBindingOutcome{
		link.BindingUnchanged: "unchanged", link.BindingWritten: "written", link.BindingRestored: "restored", link.BindingPartial: "partial", link.BindingUnknown: "unknown",
	} {
		if got := bindingOutcomes[from]; got != to || string(got) != from.String() {
			t.Errorf("%s: %q", from, got)
		}
	}
	for kind := link.StepAwaitWake; kind <= link.StepQueued; kind++ {
		if stepKinds[kind] == "" {
			t.Errorf("step %s has no name", kind)
		}
	}
}

// The list from a state: each finding's state, and what the state lacks by
// name.
func TestLinkOverview(t *testing.T) {
	const sw, lt, gone, blank, self = 1, 2, 9, 3, 1
	onOff := datatype.ClusterID(6)
	to := func(n datatype.NodeID) binding.TargetStruct {
		ep := datatype.EndpointNumber(1)
		return binding.TargetStruct{Node: &n, Endpoint: &ep, Cluster: &onOff}
	}
	group := datatype.GroupID(1)
	o := overview(link.State{Nodes: map[datatype.NodeID]link.NodeState{
		sw: {
			ACL:            &link.NodeACL{Entries: []accesscontrol.AccessControlEntryStruct{}},
			Bindings:       map[datatype.EndpointNumber][]binding.TargetStruct{1: {to(lt), to(gone), to(blank), to(self), {Group: &group}}},
			UnreadBindings: []datatype.EndpointNumber{4},
		},
		lt:    {ACL: &link.NodeACL{Entries: []accesscontrol.AccessControlEntryStruct{}}, Bindings: map[datatype.EndpointNumber][]binding.TargetStruct{}},
		blank: {},
		gone:  {Unknown: true},
	}})
	states := make([]fabricui.LinkState, 0, len(o.Bindings))
	for _, b := range o.Bindings {
		states = append(states, b.State)
	}
	if got, want := fmt.Sprint(states), "[grant_missing target_unknown not_read ok]"; got != want {
		t.Errorf("states %s, want %s", got, want)
	}
	if len(o.Others) != 1 || o.Others[0] != (fabricui.LinkEnd{Node: sw, Endpoint: 1}) {
		t.Errorf("others %+v", o.Others)
	}
	if len(o.Unread) != 3 || *o.Unread[0].Endpoint != 4 || o.Unread[1].Node != blank || o.Unread[1].Endpoint != nil || !o.Unread[2].AccessControl {
		t.Errorf("unread %+v", o.Unread)
	}
}

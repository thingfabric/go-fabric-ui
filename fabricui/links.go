// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"fmt"
	"time"

	"thingfabric.dev/go-fabric/datatype"
)

// LinkSource is the controller's link operation (contract 0.28.0): the
// Bindings of a source endpoint together with the grants on the target nodes
// that let the source control them, listed, planned, written and removed as
// one. Links, Delivery and Watch send nothing to a node.
//
// Plan, Apply and Remove answer a refusal, with nothing written, as one of
// the ErrLink… sentinels (a [*LinkRefusal] where it concerns a node),
// [ErrInvalidArgument] or [ErrNodeNotFound]; Apply and Remove answer a
// failure once they had begun to ask a device as a [*LinkFailure], which
// says what stands. The clusters of a target keep the order of the request.
type LinkSource interface {
	// Links is what the controller's images of its nodes tell of links.
	Links() LinkOverview
	// Delivery tells what becomes of a request to the node now;
	// [LinkDeliverNow] for a node the source does not know.
	Delivery(node datatype.NodeID) LinkDelivery
	// Plan is what creating the links would write, in write order; empty
	// when they stand. It may read from a node a list its image lacks.
	Plan(ctx context.Context, req LinkRequest) ([]LinkChange, error)
	// Apply plans req, passes the changes to approve and writes them once
	// it answers nil; approve's error is returned as it is, with nothing
	// written. wait bounds each wait for a sleeping node. When ctx ends it
	// takes back what it wrote, beyond ctx, before it returns: ctx ends with
	// cancelLinkOperation and when the host stops ([Options].Done), and from
	// then the source is waited for at most four seconds, so the controller
	// has to outlive the handler's requests by the host's order of stops.
	// progress
	// gets each step as it begins and must not block; a wait for a node is told
	// before the step whose request waits, and that step at once after it
	// ([LinkStep]).
	Apply(ctx context.Context, req LinkRequest, wait time.Duration, approve func([]LinkChange) error, progress func(context.Context, LinkStep)) (LinkResult, error)
	// Remove removes links of one source endpoint and grants, in one
	// operation; what does not stand is no error.
	Remove(ctx context.Context, req LinkRemoval, wait time.Duration, progress func(context.Context, LinkStep)) (LinkResult, error)
	// Watch waits until a cluster a target names changes, or ctx ends: a
	// passed deadline is [LinkSilent], no error.
	Watch(ctx context.Context, targets []LinkTarget) (LinkReaction, error)
}

// LinkEnd is one endpoint of one node.
type LinkEnd struct {
	Node     datatype.NodeID
	Endpoint datatype.EndpointNumber
}

// LinkTarget is a target endpoint with what a link names on it: Clusters,
// or AllClusters for a Binding without a cluster. The handler passes exactly
// one of the two.
type LinkTarget struct {
	LinkEnd
	Clusters    []datatype.ClusterID
	AllClusters bool
}

// LinkRequest asks for links from Source to each of Targets.
type LinkRequest struct {
	Source  LinkEnd
	Targets []LinkTarget
}

// LinkRemoval asks for the links from Source to each of Targets, and for
// Grants, to go. Targets or Grants may be empty, not both; Source counts only
// with Targets.
type LinkRemoval struct {
	Source  LinkEnd
	Targets []LinkTarget
	Grants  []LinkGrantTarget
}

// LinkGrantTarget names the grants for Subject on a target.
type LinkGrantTarget struct {
	Subject datatype.NodeID
	LinkTarget
}

// LinkState is how a Binding stands (the contract's LinkState).
type LinkState string

// The states of a Binding.
const (
	// LinkOK: a grant covers it, or it needs none.
	LinkOK LinkState = "ok"
	// LinkGrantMissing: the target's node refuses the source.
	LinkGrantMissing LinkState = "grant_missing"
	// LinkTargetUnknown: the controller holds no node with the target's id.
	LinkTargetUnknown LinkState = "target_unknown"
	// LinkNotRead: the target's access control is not known.
	LinkNotRead LinkState = "not_read"
)

// LinkGrantState is what is known of a grant no known Binding needs (the
// contract's LinkGrant.state).
type LinkGrantState string

// The states of such a grant.
const (
	// GrantOrphan: the subject's Bindings are all known, none needs it.
	GrantOrphan LinkGrantState = "orphan"
	// GrantSubjectUnknown: the controller holds no node with the subject's
	// id.
	GrantSubjectUnknown LinkGrantState = "subject_unknown"
	// GrantSubjectUnread: not all of the subject's Bindings are known.
	GrantSubjectUnread LinkGrantState = "subject_unread"
)

// LinkOverview is every Binding and unneeded grant a source knows of, each
// on its own; the handler groups them by endpoint pair and orders them.
type LinkOverview struct {
	Bindings []LinkBinding
	Grants   []LinkGrant
	Unread   []LinkUnread
	// Others are the endpoints that hold a Binding which is no link, to a
	// group or without a node and an endpoint: one entry per Binding.
	Others []LinkEnd
}

// LinkBinding is one Binding from Source onto Target; Cluster nil is the
// whole endpoint.
type LinkBinding struct {
	Source, Target LinkEnd
	Cluster        *datatype.ClusterID
	State          LinkState
}

// LinkGrant is one grant for Subject on Target that no known Binding needs.
type LinkGrant struct {
	Subject datatype.NodeID
	Target  LinkEnd
	Cluster *datatype.ClusterID
	State   LinkGrantState
}

// LinkUnread is a list the controller's image of Node lacks: its access
// control, or the Bindings of Endpoint, nil when no endpoint of the node is
// known.
type LinkUnread struct {
	Node          datatype.NodeID
	AccessControl bool
	Endpoint      *datatype.EndpointNumber
}

// LinkDelivery is what becomes of a request to a node (the contract's
// LinkDelivery).
type LinkDelivery string

// The deliveries.
const (
	LinkDeliverNow       LinkDelivery = "now"
	LinkDeliverAwaitWake LinkDelivery = "await_wake"
	LinkDeliverSleepy    LinkDelivery = "sleepy"
)

// LinkChange is one entry a plan adds to or removes from a device's list.
type LinkChange struct {
	// Grant is a grant for Source.Node on Target's node; else the change is
	// a Binding of Source. Source.Endpoint is 0 with a grant.
	Grant bool
	// Remove takes the entry off; else it is added.
	Remove         bool
	Source, Target LinkEnd
	Cluster        *datatype.ClusterID
}

// LinkResult is what an operation wrote.
type LinkResult struct {
	Changes []LinkChange
	Retries int
	// UnknownNodes are the target nodes of a removal the controller does not
	// hold, whose grants could not be looked at.
	UnknownNodes []datatype.NodeID
}

// LinkStepKind names a step of an operation (the contract's
// LinkProgress.step).
type LinkStepKind string

// The steps.
const (
	LinkStepQueued         LinkStepKind = "queued"
	LinkStepRead           LinkStepKind = "read"
	LinkStepAwaitWake      LinkStepKind = "await_wake"
	LinkStepSleepyNode     LinkStepKind = "sleepy_node"
	LinkStepWriteACL       LinkStepKind = "write_acl"
	LinkStepWriteBinding   LinkStepKind = "write_binding"
	LinkStepRetry          LinkStepKind = "retry"
	LinkStepRestoreBinding LinkStepKind = "restore_binding"
	LinkStepWithdraw       LinkStepKind = "withdraw"
)

// LinkStep is one step as it begins on Node; with [LinkStepQueued] the node
// another operation works on. LinkStepAwaitWake and LinkStepSleepyNode announce
// the next step on the same node: the source tells that one too before the
// request goes out and waits, so the wait holds through it.
type LinkStep struct {
	Kind LinkStepKind
	Node datatype.NodeID
	// CheckIn is when a sleeping node is expected, Deadline when the wait
	// for it or the attempt ends; zero when unknown.
	CheckIn, Deadline time.Time
}

// LinkStage is where an operation failed (the contract's
// LinkOutcome.stage).
type LinkStage string

// The stages.
const (
	LinkStageCheck   LinkStage = "check"
	LinkStageACL     LinkStage = "acl"
	LinkStageBinding LinkStage = "binding"
)

// LinkBindingOutcome is what stands of the source's Bindings after a failure
// (the contract's LinkOutcome.binding).
type LinkBindingOutcome string

// The outcomes of the source's Bindings.
const (
	LinkBindingUnchanged LinkBindingOutcome = "unchanged"
	LinkBindingWritten   LinkBindingOutcome = "written"
	LinkBindingRestored  LinkBindingOutcome = "restored"
	LinkBindingPartial   LinkBindingOutcome = "partial"
	LinkBindingUnknown   LinkBindingOutcome = "unknown"
)

// LinkGrantStanding is whether a target holds a grant after a failure (the
// contract's LinkGrantOutcome.state).
type LinkGrantStanding string

// The standings. A write that got no answer leaves its grant unconfirmed; one
// that stands since someone else's Binding needs it by now is needed.
const (
	LinkGrantStands      LinkGrantStanding = "stands"
	LinkGrantGone        LinkGrantStanding = "gone"
	LinkGrantUnconfirmed LinkGrantStanding = "unconfirmed"
	LinkGrantNeeded      LinkGrantStanding = "needed"
)

// LinkOutcome is what stands after a failed operation.
type LinkOutcome struct {
	Stage LinkStage
	// Node is the one it failed on; 0 when that is not known.
	Node    datatype.NodeID
	Binding LinkBindingOutcome
	// Grants are, of a creation, those it had written, of a removal those it
	// was to remove.
	Grants []LinkGrantOutcome
}

// LinkGrantOutcome is one grant of a [LinkOutcome].
type LinkGrantOutcome struct {
	Subject datatype.NodeID
	Target  LinkEnd
	Cluster *datatype.ClusterID
	State   LinkGrantStanding
	// Err is why it could not be written or taken back; nil when unknown.
	Err error
}

// LinkReactionState is what a [LinkSource.Watch] saw (the contract's
// LinkCheck.state).
type LinkReactionState string

// The reactions.
const (
	LinkReacted       LinkReactionState = "reacted"
	LinkSilent        LinkReactionState = "silent"
	LinkNotObservable LinkReactionState = "not_observable"
)

// LinkReaction is the first change a watch saw; Target and Cluster are set
// with [LinkReacted]. NotObservable are the targets no report comes of.
type LinkReaction struct {
	State         LinkReactionState
	NotObservable []LinkEnd

	Target  LinkEnd
	Cluster datatype.ClusterID
}

// The refusals and failures of a [LinkSource], for errors.Is; each is the
// problem code of its name.
var (
	// ErrLinkPlanChanged: a device's lists changed since the plan (409).
	ErrLinkPlanChanged = errors.New("fabricui: the devices' lists changed since the plan")
	// ErrLinkACLFull: a target node has no room for the grant (409).
	ErrLinkACLFull = errors.New("fabricui: the node has no room for another access-control entry")
	// ErrLinkLimitsUnknown: a target node does not say how much room it has
	// (409).
	ErrLinkLimitsUnknown = errors.New("fabricui: the node does not report its access-control limits")
	// ErrLinkNotBindable: the source endpoint has no Binding list (409).
	ErrLinkNotBindable = errors.New("fabricui: the endpoint has no Binding list")
	// ErrLinkNotRead: a node does not report a list the operation rests on
	// (409).
	ErrLinkNotRead = errors.New("fabricui: the node does not report its lists")
	// ErrLinkGrantNeeded: a Binding rests on a grant that was to go (409).
	ErrLinkGrantNeeded = errors.New("fabricui: a Binding needs the grant")
	// ErrLinkBindingFull: the source has no room for the Bindings (409).
	ErrLinkBindingFull = errors.New("fabricui: the source has no room for another Binding")
	// ErrLinkNodeAsleep: a sleeping node did not wake in time (502).
	ErrLinkNodeAsleep = errors.New("fabricui: the node did not wake in time")
)

// LinkRefusal is a refusal that concerns Node: Err wraps its sentinel. Needed
// and Limit are the access-control entries with [ErrLinkACLFull].
type LinkRefusal struct {
	Node          datatype.NodeID
	Needed, Limit int
	Err           error
}

func (e *LinkRefusal) Error() string { return fmt.Sprintf("%v (node %016X)", e.Err, uint64(e.Node)) }

func (e *LinkRefusal) Unwrap() error { return e.Err }

// LinkFailure is an operation that failed after it had begun to ask a device:
// Err is the cause, Outcome what stands.
type LinkFailure struct {
	Outcome LinkOutcome
	Err     error
}

func (e *LinkFailure) Error() string { return e.Err.Error() }

func (e *LinkFailure) Unwrap() error { return e.Err }

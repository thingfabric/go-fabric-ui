// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matter.js, Copyright 2022-2026 Matter.js Authors, Apache-2.0.

package gofabric

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/softwareupdate"
	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// updates is the controller's update manager (controller.SoftwareUpdates,
// go-fabric v0.37.0) as a fabricui.SoftwareUpdateSource: QueuedUpdates,
// AvailableUpdates, QueryUpdates over the ledgers and the stored images,
// AddUpdateConsent.
type updates struct {
	s *source
	m *controller.SoftwareUpdates
	// query is the manager's QueryUpdates over every node. A test seam.
	query func(ctx context.Context) ([]softwareupdate.PeerUpdate, error)
	// available is the manager's AvailableUpdates. A test seam.
	available func() []controller.OTAAvailableUpdate
}

func newUpdates(s *source, m *controller.SoftwareUpdates) *updates {
	return &updates{s: s, m: m, query: func(ctx context.Context) ([]softwareupdate.PeerUpdate, error) {
		return m.QueryUpdates(ctx, nil, true)
	}, available: m.AvailableUpdates}
}

// Available is the update the manager found per node and keeps across a
// restart (controller.SoftwareUpdates.AvailableUpdates, go-fabric v0.37.0,
// go-fabric#733): the update's vendor, product and version, the version
// the node ran when it was found, when, and the last failed check of the
// node's product after it (contract 0.21.0). LedgerOnly, the manager's
// own bookkeeping of the check's scope, stays here.
func (u *updates) Available() []fabricui.FoundUpdate {
	found := u.available()
	out := make([]fabricui.FoundUpdate, 0, len(found))
	for i := range found {
		f := &found[i]
		out = append(out, fabricui.FoundUpdate{
			AvailableUpdate: fabricui.AvailableUpdate{
				NodeID: f.Peer.NodeID, VendorID: f.Info.VendorID, ProductID: f.Info.ProductID,
				SoftwareVersion: f.Info.SoftwareVersion, SoftwareVersionString: f.Info.SoftwareVersionString,
			},
			NodeSoftwareVersion: f.NodeSoftwareVersion, CheckedAt: f.CheckedAt,
			CheckFailedAt: f.CheckFailedAt, CheckError: f.CheckError,
		})
	}
	return out
}

func (u *updates) Queue() []fabricui.PendingUpdate {
	q := u.m.QueuedUpdates()
	out := make([]fabricui.PendingUpdate, 0, len(q))
	for _, p := range q {
		e := fabricui.PendingUpdate{
			NodeID: p.Peer.NodeID, VendorID: p.VendorID, ProductID: p.ProductID,
			TargetSoftwareVersion: p.TargetSoftwareVersion,
			// "in-progress" on the manager, "in_progress" on the wire.
			Status:     strings.ReplaceAll(string(p.Status), "-", "_"),
			ProgressAt: p.LastProgressUpdateTime, Transferred: p.BDXTransferred, Length: p.BDXDataLength,
		}
		if p.LastProgressStatus != nil {
			e.ProgressStatus = p.LastProgressStatus.String()
		}
		out = append(out, e)
	}
	return out
}

// Check is QueryUpdates over every node. go-fabric passes over a product whose
// check failed, returns the updates of the others and joins one
// *softwareupdate.ProductCheckError per failed product, naming the product's
// nodes (go-fabric#555; controller/softwareupdate/check_error.go:8-59 and
// manager.go:1829-1843 at v0.24.1). Each of those nodes is one of the
// fabricui.UpdateCheckFailures, with its product's cause, beside the updates
// found (contract 0.11.0); no node is checked again. An error that names no
// product fails the whole check.
func (u *updates) Check(ctx context.Context) ([]fabricui.AvailableUpdate, error) {
	found, err := u.query(ctx)
	if err == nil {
		return availableOf(found), nil
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	products := softwareupdate.ProductCheckErrors(err)
	if len(products) == 0 {
		return nil, err
	}
	var failed fabricui.UpdateCheckFailures
	for _, p := range products {
		for _, peer := range p.Peers {
			failed = append(failed, fabricui.UpdateCheckFailure{NodeID: peer.NodeID, Err: p.Err})
		}
	}
	if len(failed) == 0 {
		// No product names a node (go-fabric builds none without one at
		// v0.24.1): nothing to attribute, so the check failed as a whole.
		return nil, err
	}
	return availableOf(found), failed
}

// Images lists the stored images (softwareupdate.Images.Find without a
// filter, controller/softwareupdate/images.go:688 at v0.34.0; StoredImage
// :60-76, Mode :37-43). Find reports no error; the handler sorts. Without
// ControllerOptions.Images the list is empty (the capability is false and
// the handler does not call it).
func (u *updates) Images(ctx context.Context) ([]fabricui.StoredImage, error) {
	imgs := u.s.opts.Images
	if imgs == nil {
		return nil, nil
	}
	found := imgs.Find(ctx, softwareupdate.FindOptions{})
	out := make([]fabricui.StoredImage, 0, len(found))
	for _, f := range found {
		out = append(out, fabricui.StoredImage{
			Filename: f.Filename, VendorID: f.VendorID, ProductID: f.ProductID,
			SoftwareVersion: f.SoftwareVersion, SoftwareVersionString: f.SoftwareVersionString,
			MinApplicable: f.MinApplicable, MaxApplicable: f.MaxApplicable,
			Mode: string(f.Mode), Size: int64(f.Size), SpecificationVersion: f.SpecificationVersion,
		})
	}
	return out, nil
}

func availableOf(found []softwareupdate.PeerUpdate) []fabricui.AvailableUpdate {
	out := make([]fabricui.AvailableUpdate, 0, len(found))
	for _, f := range found {
		out = append(out, fabricui.AvailableUpdate{
			NodeID: f.Peer.NodeID, VendorID: f.Info.VendorID, ProductID: f.Info.ProductID,
			SoftwareVersion: f.Info.SoftwareVersion, SoftwareVersionString: f.Info.SoftwareVersionString,
		})
	}
	return out
}

// watchUpdates subscribes the source to the update manager's events
// (controller.SoftwareUpdates.Observe: in order, one at a time, on the
// manager's goroutine and off its locks): each is an update event on the
// controller stream with its kind, the node, the target version for the
// kinds that carry one and the error's text. Nothing of a consent, an
// image or a credential beyond the version reaches the event.
// transfer_progress (go-fabric v0.36.0, contract 0.20.0) carries the
// transfer's bytes; withdrawn (go-fabric v0.37.0, contract 0.21.0) the
// withdrawn update's version; status (contract 0.31.0) says only that the
// queue tells something new.
func (s *source) watchUpdates(m *controller.SoftwareUpdates) {
	unobserve := m.Observe(func(ctx context.Context, e softwareupdate.UpdateEvent) {
		if streamedUpdateKind(e.Kind) {
			s.publish(ctx, updateEvent(&e))
		}
	})
	s.topoMu.Lock()
	s.unobserve = unobserve
	s.topoMu.Unlock()
}

// streamedUpdateKind reports whether the stream carries an update event of the
// kind: those the contract's update_kind names. The state of the consent store
// (softwareupdate.UpdateConsentStoreFailed, UpdateConsentStoreWorks) is not
// among them.
func streamedUpdateKind(k softwareupdate.UpdateEventKind) bool {
	return k != softwareupdate.UpdateConsentStoreFailed && k != softwareupdate.UpdateConsentStoreWorks
}

// updateEvent is a manager's event as the port's update event. Target
// is the found version of UpdateAvailable, the withdrawn one of
// UpdateWithdrawn, the consent's of UpdateConsentChanged and the queued
// entry's otherwise (go-fabric controller/softwareupdate/events.go:186-189 at
// v0.46.0). A check that ended carries none
// (controller/internal/updates/manager_check.go:240-244 at v0.46.0), and no
// node either when it was of every node.
func updateEvent(e *softwareupdate.UpdateEvent) fabricui.ControllerEvent {
	out := fabricui.ControllerEvent{Type: fabricui.EventUpdate, Node: e.Peer.NodeID, UpdateKind: e.Kind.String()}
	if e.Kind != softwareupdate.UpdateCheckFinished && e.Target.TargetSoftwareVersion != 0 {
		v := e.Target.TargetSoftwareVersion
		out.UpdateVersion = &v
	}
	if e.Err != nil {
		out.UpdateErr = e.Err.Error()
		out.UpdateCancelled = errors.Is(e.Err, softwareupdate.ErrUpdateCancelled)
	}
	if e.Kind == softwareupdate.UpdateTransferProgress {
		n := e.Transferred
		out.UpdateTransferred = &n
		if e.Length != nil {
			l := *e.Length
			out.UpdateLength = &l
		}
	}
	return out
}

// Consent records the consent (controller.SoftwareUpdates.AddUpdateConsent).
// Since go-fabric v0.24.0 the manager drops a consent that would not raise the
// node's version, where it knows that version, and answers false, as it does
// for a consent it keeps for a node not applicable for updates
// (controller/softwareupdate/manager.go:2345-2354 at v0.24.1); the two are not
// told apart, so neither is an error here. Errors: see consentError.
func (u *updates) Consent(ctx context.Context, nodeID datatype.NodeID, vendorID datatype.VendorID, productID uint16, version uint32) error {
	n, ok := u.s.lookup(nodeID)
	if !ok {
		return fabricui.ErrNodeNotFound
	}
	addr, _ := n.n.PeerAddress()
	_, err := u.m.AddUpdateConsent(ctx, addr, softwareupdate.Target{VendorID: vendorID, ProductID: productID, TargetSoftwareVersion: version})
	return consentError(err)
}

// Withdraw is controller.SoftwareUpdates.RemoveConsent of one version, which
// is no error when none stands (controller/internal/updates/manager_consent.go:200-262
// at v0.52.0). softwareupdate.ErrConsentNotStored stays an error: the consent
// may be back after a restart.
func (u *updates) Withdraw(_ context.Context, nodeID datatype.NodeID, version uint32) error {
	n, ok := u.s.lookup(nodeID)
	if !ok {
		return fabricui.ErrNodeNotFound
	}
	return u.withdraw(n, version)
}

// withdraw is Withdraw for a node looked up: one that has gone since has no
// address, and RemoveConsent of none would be a success.
func (u *updates) withdraw(n *node, version uint32) error {
	addr, ok := n.n.PeerAddress()
	if !ok {
		return fabricui.ErrNodeNotFound
	}
	return u.m.RemoveConsent(addr, version)
}

// consentError is AddUpdateConsent's error as the port's. A vendor or product
// that differs from the node's (softwareupdate.ErrMismatch) is the request's
// error, decided before any node is asked: an invalid argument, not the node's
// failure. softwareupdate.ErrNoNode (go-fabric v0.24.0) is a node removed
// between the lookup and the consent: no such node, 404. Any other refusal is
// the manager's (500, as the route declares), never a node's 502 or 409.
func consentError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, softwareupdate.ErrMismatch):
		return fmt.Errorf("%w: %w", fabricui.ErrInvalidArgument, err)
	case errors.Is(err, softwareupdate.ErrNoNode):
		return fmt.Errorf("%w: %w", fabricui.ErrNodeNotFound, err)
	}
	return err
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package gofabric

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/controller/softwareupdate"
	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

func peerUpdate(id datatype.NodeID, v uint32) softwareupdate.PeerUpdate {
	return softwareupdate.PeerUpdate{Peer: client.PeerAddress{NodeID: id}, Info: softwareupdate.SoftwareUpdateInfo{VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: v}}
}

// productFailed is go-fabric's error of one product's failed check for
// the nodes.
func productFailed(cause error, nodes ...datatype.NodeID) error {
	pe := &softwareupdate.ProductCheckError{VendorID: 0xFFF1, ProductID: 0x8002, SoftwareVersion: 1, Err: cause}
	for _, id := range nodes {
		pe.Peers = append(pe.Peers, client.PeerAddress{NodeID: id})
	}
	return pe
}

// go-fabric's QueryUpdates returns the updates of the products whose
// check succeeded with one ProductCheckError per failed product: Check
// keeps the updates and names every node of a failed product with its
// product's cause, without checking any node again (decision 70,
// UR-P4-adpt-192, decision 80).
func TestUpdates_CheckNamesTheNodesOfEachFailedProduct(t *testing.T) {
	download := errors.New("download failed")
	checksum := errors.New("the ledger record states no checksum")
	calls := 0
	u := &updates{query: func(context.Context) ([]softwareupdate.PeerUpdate, error) {
		calls++
		return []softwareupdate.PeerUpdate{peerUpdate(1, 2)}, errors.Join(productFailed(download, 2, 4), productFailed(checksum, 3))
	}}
	found, err := u.Check(context.Background())
	failures, ok := errors.AsType[fabricui.UpdateCheckFailures](err)
	if !ok || len(failures) != 3 {
		t.Fatalf("err %v", err)
	}
	want := []struct {
		id    datatype.NodeID
		cause error
	}{{2, download}, {4, download}, {3, checksum}}
	// Each node carries its own product's cause, not the joined error
	// with every product's (UR-P4-test-402).
	for i, w := range want {
		if failures[i].NodeID != w.id || failures[i].Err != w.cause { //nolint:errorlint // the cause itself, not one it wraps
			t.Errorf("failure %d: %+v, want node %d with exactly %v", i, failures[i], w.id, w.cause)
		}
	}
	if len(found) != 1 || found[0].NodeID != 1 {
		t.Errorf("found %+v", found)
	}
	if calls != 1 {
		t.Errorf("%d checks, want the one over every node", calls)
	}
}

// An error that names no product fails the whole check: no node is
// blamed for it.
func TestUpdates_CheckAnErrorWithoutAProduct(t *testing.T) {
	u := &updates{query: func(context.Context) ([]softwareupdate.PeerUpdate, error) {
		return []softwareupdate.PeerUpdate{peerUpdate(1, 2)}, errors.New("manager closed")
	}}
	found, err := u.Check(context.Background())
	if _, partial := errors.AsType[fabricui.UpdateCheckFailures](err); err == nil || partial || found != nil {
		t.Errorf("found %v, err %v; want the whole check failed", found, err)
	}
}

// Products that name no node leave nothing to attribute: the check
// failed as a whole, not a partial result with no errors (UR-P4-doc-407).
func TestUpdates_CheckProductsWithoutNodes(t *testing.T) {
	u := &updates{query: func(context.Context) ([]softwareupdate.PeerUpdate, error) {
		return []softwareupdate.PeerUpdate{peerUpdate(1, 2)}, errors.Join(productFailed(errors.New("refused")))
	}}
	found, err := u.Check(context.Background())
	if _, partial := errors.AsType[fabricui.UpdateCheckFailures](err); err == nil || partial || found != nil {
		t.Errorf("found %v, err %v; want the whole check failed", found, err)
	}
}

// AddUpdateConsent's refusals as the port's: a mismatch is the request's,
// a node removed meanwhile is no such node (404, UR-P4-err-406), any
// other the manager's.
func TestConsentError(t *testing.T) {
	other := errors.New("manager closed")
	for _, c := range []struct {
		err  error
		want error
	}{
		{nil, nil},
		{fmt.Errorf("%w: vendor", softwareupdate.ErrMismatch), fabricui.ErrInvalidArgument},
		{fmt.Errorf("%w: peer 1/0000000000000011", softwareupdate.ErrNoNode), fabricui.ErrNodeNotFound},
		{other, other},
	} {
		got := consentError(c.err)
		if (c.want == nil) != (got == nil) || (c.want != nil && !errors.Is(got, c.want)) {
			t.Errorf("consentError(%v) = %v, want %v", c.err, got, c.want)
		}
	}
	if err := consentError(other); errors.Is(err, fabricui.ErrNodeNotFound) || errors.Is(err, fabricui.ErrInvalidArgument) {
		t.Errorf("the manager's refusal became %v", err)
	}
}

// A cancelled request ends the check with the cancellation.
func TestUpdates_CheckCancelled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	u := &updates{query: func(context.Context) ([]softwareupdate.PeerUpdate, error) {
		return nil, errors.Join(productFailed(context.Canceled, 1))
	}}
	if _, err := u.Check(ctx); !errors.Is(err, context.Canceled) {
		t.Errorf("err %v", err)
	}
	if _, partial := errors.AsType[fabricui.UpdateCheckFailures](func() error { _, err := u.Check(ctx); return err }()); partial {
		t.Error("a cancelled check names failed nodes")
	}
}

// Without ControllerOptions.Images, or without the controller's update
// manager, the source serves no image list (contract 0.19.0).
func TestCapabilities_UpdateImagesNeedStoreAndManager(t *testing.T) {
	images := softwareupdate.NewImages(softwareupdate.ImagesConfig{Blobs: &softwareupdate.MemoryBlobs{}})
	for name, opts := range map[string]ControllerOptions{"no store": {}, "store, no manager": {Images: images}} {
		s := ControllerOf(&controller.Controller{}, opts)
		if s.Capabilities().UpdateImages {
			t.Errorf("%s: update_images true, want false", name)
		}
		s.Close()
	}
	u := &updates{s: &source{}}
	if list, err := u.Images(context.Background()); err != nil || len(list) != 0 {
		t.Fatalf("Images without a store: %v, %v; want none", list, err)
	}
}

// Available is the manager's AvailableUpdates as the port's FoundUpdate
// (go-fabric v0.37.0, contract 0.21.0): the update, the version the node
// ran, when it was found and the later failed check, field for field.
func TestUpdates_AvailableMapsTheManagersList(t *testing.T) {
	at := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)
	u := &updates{available: func() []controller.OTAAvailableUpdate {
		return []controller.OTAAvailableUpdate{
			{
				Peer:                client.PeerAddress{NodeID: 7},
				Info:                softwareupdate.SoftwareUpdateInfo{VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 3, SoftwareVersionString: "3.0"},
				NodeSoftwareVersion: 2, CheckedAt: at, CheckFailedAt: at.Add(time.Hour), CheckError: "ledger down", LedgerOnly: true,
			},
			{Peer: client.PeerAddress{NodeID: 8}, Info: softwareupdate.SoftwareUpdateInfo{VendorID: 0xFFF1, ProductID: 0x8002, SoftwareVersion: 9}, CheckedAt: at},
		}
	}}
	got := u.Available()
	want := []fabricui.FoundUpdate{
		{
			AvailableUpdate:     fabricui.AvailableUpdate{NodeID: 7, VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 3, SoftwareVersionString: "3.0"},
			NodeSoftwareVersion: 2, CheckedAt: at, CheckFailedAt: at.Add(time.Hour), CheckError: "ledger down",
		},
		{AvailableUpdate: fabricui.AvailableUpdate{NodeID: 8, VendorID: 0xFFF1, ProductID: 0x8002, SoftwareVersion: 9}, CheckedAt: at},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Available:\n got %+v\nwant %+v", got, want)
	}
	if got := (&updates{available: func() []controller.OTAAvailableUpdate { return nil }}).Available(); got == nil || len(got) != 0 {
		t.Errorf("none: %#v", got)
	}
}

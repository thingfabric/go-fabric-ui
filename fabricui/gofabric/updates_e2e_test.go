// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/softwareupdate"
	"thingfabric.dev/go-fabric/device"
	"thingfabric.dev/go-fabric/fabrictest"
	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// go-fabric's real update manager fails one product and checks the other. A
// product's check fails only where Images.DownloadUpdate fails, and the
// manager goes on with the next product
// (controller/softwareupdate/manager.go:1980-1981 and :1907-1911 at v0.30.0);
// offline — NewImages without a ledger — it fails when no valid image is
// stored (images.go:1105-1106 at v0.30.0). Which stored image does that for
// one product alone was not read; this test establishes it: two commissioned
// nodes of two products, a newer local image of each stored, and one
// product's image corrupted in the store afterwards (its last payload byte
// flipped, the header intact). The route lists the good product's update,
// names the other node in errors, and the stream carries one check_finished.
func TestEndToEnd_UpdateCheckFailsOneProduct(t *testing.T) {
	blobs := &softwareupdate.MemoryBlobs{}
	images := softwareupdate.NewImages(softwareupdate.ImagesConfig{Blobs: blobs})
	product := func(pid uint16) func(*node.Config) {
		dir := t.TempDir()
		return func(cfg *node.Config) {
			cfg.ProductDescription.ProductID = pid
			// The OTA requestor makes it a node the manager updates.
			cfg.OTA = &node.OTAConfig{Dir: dir, Applier: testApplier{}}
		}
	}
	s := newCtrlSiteWith(t, ctrlSiteOptions{
		// The images are local ones: since go-fabric v0.35.0 the check
		// offers stored local images only with AllowLocalImages, and
		// AllowTestImages no longer does (issue 708).
		ota:       &controller.OTAConfig{Images: images, AllowLocalImages: true},
		configure: product(0x8101),
	})
	plug, err := device.NewOnOffPlugInUnit(t.Context(), device.Options{Surface: testPolicies, StableKey: device.StringKey("plug:2"), Name: "Plug 2"})
	if err != nil {
		t.Fatal(err)
	}
	second := s.site.AddDevice(fabrictest.Topology{Bridged: []node.Endpoint{plug}, Configure: product(0x8102)})
	good := commissionSiteDevice(t, s)
	sp, err := second.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	var added nodeDetail
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, &added)
	bad := added.Node.NodeIDHex
	s.waitEvent(fabricui.EventSubscription)

	ctx := context.Background()
	for _, n := range s.src.Nodes() {
		b := n.Basic()
		img, err := node.CreateOTAImage(node.OTAImageOptions{
			VendorID: b.VendorID, ProductID: b.ProductID, SoftwareVersion: 0x10000, SoftwareVersionString: "99.0",
			Payload: []byte("the payload of the image"),
		})
		if err != nil {
			t.Fatal(err)
		}
		st, err := images.Store(ctx, img, softwareupdate.ModeLocal, nil)
		if err != nil {
			t.Fatal(err)
		}
		if fmt.Sprintf("%016X", n.ID()) == bad {
			// The header still reads; the payload no longer matches its digest.
			img[len(img)-1] ^= 0xFF
			if err := blobs.Put(ctx, st.Filename, img); err != nil {
				t.Fatal(err)
			}
		}
	}

	updates := s.controllerStream(fabricui.EventUpdate)
	var list struct {
		Updates []struct {
			NodeIDHex string `json:"node_id_hex"`
		} `json:"updates"`
		Errors []struct {
			NodeIDHex string `json:"node_id_hex"`
			Error     string `json:"error"`
		} `json:"errors"`
	}
	s.json(http.MethodPost, "/controller/updates/check", "", http.StatusOK, &list)
	if len(list.Errors) != 1 || list.Errors[0].NodeIDHex != bad || list.Errors[0].Error == "" {
		t.Fatalf("errors %+v, want the node %s; updates %+v good %s", list.Errors, bad, list.Updates, good)
	}
	if len(list.Updates) != 1 || list.Updates[0].NodeIDHex != good {
		t.Fatalf("updates %+v, want the node %s", list.Updates, good)
	}
	finished := 0
	quiet := time.After(2 * time.Second)
	for done := false; !done; {
		select {
		case d := <-updates:
			if strings.Contains(d, `"update_kind":"check_finished"`) {
				finished++
			}
		case <-quiet:
			done = true
		}
	}
	if finished != 1 {
		t.Fatalf("%d check_finished, want 1", finished)
	}
}

// The stored images through the handler (contract 0.19.0): a real
// softwareupdate.Images with three images of two products, stored out of
// order, is listed by vendor, product, then version descending, with the
// header's applicable range and the mode; capabilities.update_images is
// true with the store and the controller's update manager.
func TestEndToEnd_UpdateImages(t *testing.T) {
	images := softwareupdate.NewImages(softwareupdate.ImagesConfig{Blobs: &softwareupdate.MemoryBlobs{}})
	s := newCtrlSiteWith(t, ctrlSiteOptions{ota: &controller.OTAConfig{Images: images, AllowTestImages: true}})
	ctx := context.Background()
	low := uint32(2)
	for _, c := range []struct {
		pid     uint16
		version uint32
		mode    softwareupdate.Mode
		min     *uint32
	}{
		{0x8002, 7, softwareupdate.ModeLocal, nil},
		{0x8001, 3, softwareupdate.ModeLocal, &low},
		{0x8001, 5, softwareupdate.ModeTest, nil},
	} {
		img, err := node.CreateOTAImage(node.OTAImageOptions{
			VendorID: 0xFFF1, ProductID: c.pid, SoftwareVersion: c.version, SoftwareVersionString: fmt.Sprintf("%d.0", c.version),
			MinApplicableSoftwareVersion: c.min, Payload: []byte("the payload of the image"),
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := images.Store(ctx, img, c.mode, nil); err != nil {
			t.Fatal(err)
		}
	}
	var status struct {
		Capabilities struct {
			UpdateImages bool `json:"update_images"`
		} `json:"capabilities"`
	}
	s.json(http.MethodGet, "/controller/status", "", http.StatusOK, &status)
	if !status.Capabilities.UpdateImages {
		t.Fatal("capabilities.update_images false, want true")
	}
	var list struct {
		Images []struct {
			ProductID     int    `json:"product_id"`
			Version       int64  `json:"software_version"`
			VersionString string `json:"software_version_string"`
			Mode          string `json:"mode"`
			Min           *int64 `json:"min_applicable"`
			Size          int64  `json:"size"`
			Filename      string `json:"filename"`
			Max           *int64 `json:"max_applicable"`
		} `json:"images"`
	}
	s.json(http.MethodGet, "/controller/updates/images", "", http.StatusOK, &list)
	got := make([]string, 0, len(list.Images))
	for _, im := range list.Images {
		if im.Size <= 0 || im.Filename == "" || im.Max != nil {
			t.Fatalf("image %+v: want a size, a filename and no maximum", im)
		}
		minimum := "-"
		if im.Min != nil {
			minimum = fmt.Sprint(*im.Min)
		}
		got = append(got, fmt.Sprintf("%04x/%d/%s/%s/%s", im.ProductID, im.Version, im.VersionString, im.Mode, minimum))
	}
	want := []string{"8001/5/5.0/test/-", "8001/3/3.0/local/2", "8002/7/7.0/local/-"}
	if strings.Join(got, " ") != strings.Join(want, " ") {
		t.Fatalf("images %v, want %v", got, want)
	}
}

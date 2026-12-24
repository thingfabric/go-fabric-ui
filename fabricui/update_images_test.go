// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
)

// The stored images (contract 0.19.0): the list by vendor, product and
// version descending; 403 without admin rights; 501 without the
// capability.
func TestUpdateImages_Fixtures(t *testing.T) {
	for _, c := range []struct {
		name  string
		setup func(*MemoryController)
	}{
		{name: "controller-updates-images.200"},
		{name: "controller-updates-images.403"},
		{name: "controller-updates-images.501", setup: func(m *MemoryController) { m.NoUpdateImages = true }},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, mux, m := controllerHandler(t, nil)
			if c.setup != nil {
				c.setup(m)
			}
			runFixture(t, mux, c.name)
		})
	}
}

// updatesOnly is an update source without the image port.
type updatesOnly struct{ SoftwareUpdateSource }

// countingImages counts its calls and answers err.
type countingImages struct {
	SoftwareUpdateSource
	calls int
	err   error
}

func (c *countingImages) Images(context.Context) ([]StoredImage, error) {
	c.calls++
	return nil, c.err
}

// imagesController swaps the in-memory controller's update source.
type imagesController struct {
	*MemoryController
	updates SoftwareUpdateSource
}

func (c imagesController) SoftwareUpdates() SoftwareUpdateSource { return c.updates }

// The capability alone does not serve the list: without an OTA provider,
// or with one that does not implement UpdateImageSource, the route answers
// 501 without calling anything and capabilities.update_images is false.
func TestUpdateImages_NotServed(t *testing.T) {
	m := NewMemoryController()
	for name, src := range map[string]ControllerSource{
		"no provider":   imagesController{m, nil},
		"no image port": imagesController{m, updatesOnly{m.SoftwareUpdates()}},
	} {
		t.Run(name, func(t *testing.T) {
			_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
			rec := do(t, mux, http.MethodGet, "/controller/updates/images", "")
			if rec.Code != http.StatusNotImplemented {
				t.Fatalf("status %d, want 501", rec.Code)
			}
			rec = do(t, mux, http.MethodGet, "/controller/status", "")
			if !strings.Contains(rec.Body.String(), `"update_images":false`) {
				t.Fatalf("status %s, want update_images false", rec.Body)
			}
		})
	}
	// Capability false: the port is not called.
	m.NoUpdateImages = true
	c := &countingImages{SoftwareUpdateSource: m.SoftwareUpdates()}
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: imagesController{m, c}})
	if rec := do(t, mux, http.MethodGet, "/controller/updates/images", ""); rec.Code != http.StatusNotImplemented || c.calls != 0 {
		t.Fatalf("status %d, %d calls; want 501 and none", rec.Code, c.calls)
	}
}

// A source error is 500 with the cause in the log, not in the answer.
func TestUpdateImages_SourceError(t *testing.T) {
	var log bytes.Buffer
	m := NewMemoryController()
	c := &countingImages{SoftwareUpdateSource: m.SoftwareUpdates(), err: errors.New("the store is unreadable")}
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: imagesController{m, c}, log: &log})
	rec := do(t, mux, http.MethodGet, "/controller/updates/images", "")
	if rec.Code != http.StatusInternalServerError || c.calls != 1 {
		t.Fatalf("status %d, %d calls; want 500 and one", rec.Code, c.calls)
	}
	if strings.Contains(rec.Body.String(), "unreadable") {
		t.Fatalf("the cause reached the answer: %s", rec.Body)
	}
	if !strings.Contains(log.String(), "the store is unreadable") {
		t.Fatalf("the cause is not in the log: %s", log.String())
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/controller/commissioner"
	"thingfabric.dev/go-fabric/fabrictest"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// After the factory reset the node pairs on its own configured code only: a
// window a controller opened before it is closed, and the code of that window
// commissions nobody.
func TestEndToEnd_FactoryResetEndsAnAdministratorsWindow(t *testing.T) {
	s := newCtrlSiteWith(t, ctrlSiteOptions{})
	sp, err := s.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	var n struct {
		Node struct {
			NodeIDHex string `json:"node_id_hex"`
		} `json:"node"`
	}
	s.json(http.MethodPost, "/controller/commission", fmt.Sprintf(`{"code":%q}`, sp.Manual), http.StatusOK, &n)
	s.waitEvent(fabricui.EventSubscription)
	var win struct {
		Passcode uint32 `json:"passcode"`
	}
	s.json(http.MethodPost, "/controller/nodes/"+n.Node.NodeIDHex+"/window", `{"timeout_seconds":600}`, http.StatusOK, &win)
	var st struct {
		Open bool   `json:"commissioning_window_open"`
		Kind string `json:"window_kind"`
	}
	s.json(http.MethodGet, "/node/status", "", http.StatusOK, &st)
	if st.Kind != "enhanced" || win.Passcode == 0 {
		t.Fatalf("before the reset: window %+v, passcode %v", st, win.Passcode != 0)
	}
	s.json(http.MethodPost, "/node/maintenance/factory-reset", `{"confirm":"remove-all-fabrics"}`, http.StatusNoContent, nil)
	s.json(http.MethodGet, "/node/status", "", http.StatusOK, &st)
	if !st.Open || st.Kind != "own" {
		t.Fatalf("after the reset: %+v, want the node's own window", st)
	}

	ctx, cancel := context.WithTimeout(t.Context(), 60*time.Second)
	defer cancel()
	second := s.site.AddController(fabrictest.ControllerOptions{Label: "Second"})
	if _, err := second.Commission(ctx, s.dev, fabrictest.CommissionOptions{
		Edit: func(o *commissioner.Options) { o.Passcode = win.Passcode },
	}); err == nil || ctx.Err() != nil {
		t.Fatalf("the code of the window from before the reset: %v, want a refusal", err)
	}
	if _, err := second.Commission(ctx, s.dev, fabrictest.CommissionOptions{}); err != nil {
		t.Fatalf("the node's own code after the reset: %v", err)
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/fabricui"
	"thingfabric.dev/go-fabric-ui/fabricui/gofabric"
)

// statusOf is the status the report routes answer a source's error with
// (fabricui's reportProblem): what a host's other surface maps it onto.
func statusOf(err error) int {
	switch {
	case err == nil:
		return http.StatusOK
	case errors.Is(err, fabricui.ErrInvalidArgument):
		return http.StatusBadRequest
	case errors.Is(err, fabricui.ErrNoRecord), errors.Is(err, fabricui.ErrNodeNotFound), errors.Is(err, fabricui.ErrEndpointNotFound):
		return http.StatusNotFound
	case errors.Is(err, fabricui.ErrNotImplemented):
		return http.StatusNotImplemented
	}
	return http.StatusInternalServerError
}

// ControllerReports is the source the controller routes serve: it lists
// the reports the route lists, and a Diagnose through it and a POST
// /controller/diagnostic-reports cut the same kinds and refuse the same
// requests the same way — with or without the pages.
func TestControllerReports_SameRefusalsAsTheRoute(t *testing.T) {
	s := newCtrlSite(t)
	src := gofabric.ControllerReports(s.ctrl)

	for _, c := range []struct {
		name   string
		req    fabricui.DiagnoseRequest
		body   string
		status int
	}{
		{"startup, the controller's own cut", fabricui.DiagnoseRequest{Kind: fabricui.DiagnoseStartup}, `{"kind":"startup"}`, 0},
		{"a kind the controller does not cut", fabricui.DiagnoseRequest{Kind: fabricui.DiagnoseComposition}, `{"kind":"composition"}`, http.StatusBadRequest},
		{"reachability of a node not commissioned", fabricui.DiagnoseRequest{Kind: fabricui.DiagnoseReachability, Node: datatype.NodeID(0x99)}, `{"kind":"reachability","node_id_hex":"99"}`, http.StatusNotFound},
		{"update of a node not commissioned", fabricui.DiagnoseRequest{Kind: fabricui.DiagnoseUpdate, Node: datatype.NodeID(0x99)}, `{"kind":"update","node_id_hex":"99"}`, http.StatusNotFound},
	} {
		t.Run(c.name, func(t *testing.T) {
			var err error
			ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()
			if runErr := s.site.Run(ctx, func(ctx context.Context) error {
				_, err = src.Diagnose(ctx, c.req)
				return nil
			}); runErr != nil {
				t.Fatal(runErr)
			}
			got := statusOf(err)
			if c.status != 0 && got != c.status {
				t.Fatalf("ControllerReports Diagnose: %v (%d), want %d", err, got, c.status)
			}
			if status, out := s.call(http.MethodPost, "/controller/diagnostic-reports", c.body); status != got {
				t.Fatalf("POST: %d, the source answers %d (%v): %s", status, got, err, out)
			}
		})
	}

	var list struct {
		Reports []struct {
			ID string `json:"id"`
		} `json:"reports"`
	}
	s.json(http.MethodGet, "/controller/diagnostic-reports", "", http.StatusOK, &list)
	heads := src.Reports("")
	if len(heads) != len(list.Reports) {
		t.Fatalf("ControllerReports lists %d reports, the route %d", len(heads), len(list.Reports))
	}
	for i := range heads {
		if heads[i].ID != list.Reports[i].ID {
			b, _ := json.Marshal(list)
			t.Fatalf("report %d: %s, the route %s", i, heads[i].ID, b)
		}
		if _, ok := src.Report(heads[i].ID); !ok {
			t.Fatalf("Report(%s): not kept", heads[i].ID)
		}
	}
}

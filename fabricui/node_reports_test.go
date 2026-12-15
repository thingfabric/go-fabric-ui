// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package fabricui_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/device"
	"thingfabric.dev/go-fabric/fabrictest"
	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// NodeReports is the source the node routes serve: a Diagnose through it
// and a POST /node/diagnostic-reports refuse the same request the same
// way (issue 132).
func TestNodeReports_SameRefusalsAsTheRoute(t *testing.T) {
	site := fabrictest.NewSite(t, fabrictest.Options{})
	plug, err := device.NewOnOffPlugInUnit(t.Context(), device.Options{StableKey: device.StringKey("plug:1"), Name: "Plug"})
	if err != nil {
		t.Fatal(err)
	}
	n := site.AddDevice(fabrictest.Topology{Bridged: []node.Endpoint{plug}}).Node()
	srv := httptest.NewServer(fabricui.Handler(fabricui.Options{Node: n, Admin: func(*http.Request) bool { return true }}))
	t.Cleanup(srv.Close)
	src := fabricui.NodeReports(n)

	ep := datatype.EndpointNumber(99)
	for _, c := range []struct {
		name    string
		req     fabricui.DiagnoseRequest
		body    string
		wantErr error
		status  int
	}{
		{"endpoint the node does not serve", fabricui.DiagnoseRequest{Kind: fabricui.DiagnoseCommand, Endpoint: &ep}, `{"kind":"command","endpoint":99}`, fabricui.ErrEndpointNotFound, http.StatusNotFound},
		{"fabric the node neither holds nor recorded", fabricui.DiagnoseRequest{Kind: fabricui.DiagnoseReachability, FabricIndex: 7}, `{"kind":"reachability","fabric_index":7}`, fabricui.ErrNoRecord, http.StatusNotFound},
	} {
		t.Run(c.name, func(t *testing.T) {
			if _, err := src.Diagnose(t.Context(), c.req); !errors.Is(err, c.wantErr) {
				t.Fatalf("NodeReports Diagnose: %v, want %v", err, c.wantErr)
			}
			req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, srv.URL+fabricui.DefaultPrefix+"/node/diagnostic-reports", strings.NewReader(c.body))
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set(fabricui.RequestHeader, "1")
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			resp.Body.Close()
			if resp.StatusCode != c.status {
				t.Fatalf("POST: %d, want %d", resp.StatusCode, c.status)
			}
		})
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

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
	plug, err := device.NewOnOffPlugInUnit(t.Context(), device.Options{Surface: testPolicies, StableKey: device.StringKey("plug:1"), Name: "Plug"})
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

// hostDoc is a report the host keeps of its own kind.
type hostDoc struct{ s fabricui.ReportSummary }

func (d hostDoc) Summary() fabricui.ReportSummary { return d.s }

func (d hostDoc) JSON(fabricui.ReportVariant) ([]byte, error) {
	return json.Marshal(map[string]string{"id": d.s.ID, "kind": d.s.Kind})
}

func (d hostDoc) Markdown(fabricui.ReportVariant) string { return "# " + d.s.Kind }

// withHost is a host's report source for a node: the node's own, and one
// report of the host's kind "server".
type withHost struct {
	fabricui.DiagnosticReportSource
	doc hostDoc
}

func (w withHost) Reports(kind string) []fabricui.ReportSummary {
	out := w.DiagnosticReportSource.Reports(kind)
	if kind == "" || kind == w.doc.s.Kind {
		out = append(out, w.doc.s)
	}
	return out
}

func (w withHost) Report(id string) (fabricui.ReportDocument, bool) {
	if id == w.doc.s.ID {
		return w.doc, true
	}
	return w.DiagnosticReportSource.Report(id)
}

// A host's report source (Options.NodeReports, NodeEntry.Reports) is what
// a node's pages serve: its own kind lists and reads beside the node's,
// on the default node and on another one, and a node without one serves
// the node's reports alone.
func TestNodeReports_HostAddsItsOwnKind(t *testing.T) {
	site := fabrictest.NewSite(t, fabrictest.Options{})
	plug, err := device.NewOnOffPlugInUnit(t.Context(), device.Options{Surface: testPolicies, StableKey: device.StringKey("plug:1"), Name: "Plug"})
	if err != nil {
		t.Fatal(err)
	}
	n := site.AddDevice(fabrictest.Topology{Bridged: []node.Endpoint{plug}}).Node()
	host := func(id string) fabricui.DiagnosticReportSource {
		return withHost{fabricui.NodeReports(n), hostDoc{fabricui.ReportSummary{
			ID: id, Kind: "server", Role: "device", Outcome: "succeeded", Trigger: "start",
			Start: time.Unix(1, 0), End: time.Unix(2, 0),
		}}}
	}
	srv := httptest.NewServer(fabricui.Handler(fabricui.Options{
		Node: n, NodeReports: host("srv-default"),
		Nodes: []fabricui.NodeEntry{
			{Key: "second", Source: n, Reports: host("srv-second")},
			{Key: "plain", Source: n},
		},
		Admin: func(*http.Request) bool { return true },
	}))
	t.Cleanup(srv.Close)
	get := func(path string) (int, []byte) {
		t.Helper()
		req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, srv.URL+fabricui.DefaultPrefix+path, http.NoBody)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set(fabricui.RequestHeader, "1")
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, b
	}
	ids := func(path string) []string {
		t.Helper()
		status, b := get(path)
		if status != http.StatusOK {
			t.Fatalf("GET %s: %d %s", path, status, b)
		}
		var l struct {
			Reports []struct{ ID, Kind string } `json:"reports"`
		}
		if err := json.Unmarshal(b, &l); err != nil {
			t.Fatal(err)
		}
		out := make([]string, 0, len(l.Reports))
		for _, r := range l.Reports {
			out = append(out, r.ID)
		}
		return out
	}
	for _, c := range []struct{ base, id string }{
		{"/node", "srv-default"},
		{"/nodes/default", "srv-default"},
		{"/nodes/second", "srv-second"},
	} {
		if got := ids(c.base + "/diagnostic-reports?kind=server"); !slices.Equal(got, []string{c.id}) {
			t.Fatalf("%s kind server: %v, want [%s]", c.base, got, c.id)
		}
		if got := ids(c.base + "/diagnostic-reports"); !slices.Contains(got, c.id) {
			t.Fatalf("%s every kind: %v, want %s among them", c.base, got, c.id)
		}
		if status, b := get(c.base + "/diagnostic-reports/" + c.id + "?format=markdown"); status != http.StatusOK || string(b) != "# server" {
			t.Fatalf("%s report: %d %q", c.base, status, b)
		}
	}
	if got := ids("/nodes/plain/diagnostic-reports?kind=server"); len(got) != 0 {
		t.Fatalf("a node without a host source lists %v", got)
	}
	if status, _ := get("/nodes/plain/diagnostic-reports/srv-default"); status != http.StatusNotFound {
		t.Fatalf("a node without a host source reads the host's report: %d", status)
	}
}

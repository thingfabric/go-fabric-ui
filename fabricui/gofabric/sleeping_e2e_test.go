// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// A write for a sleeping device is refused at once, waits for the device when
// the request says so, and is never sent once its request is gone.
func TestEndToEnd_SleepingDevice(t *testing.T) {
	s := newSleepingLinkSite(t, ctrlSiteOptions{})
	n := "/controller/nodes/" + s.sw
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Minute)
	defer cancel()
	sleeps := func() {
		t.Helper()
		if err := s.site.Eventually(ctx, "the switch asleep", s.asleep); err != nil {
			t.Fatal(err)
		}
	}
	write := func(label, wait string) string {
		return fmt.Sprintf(`{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":%q%s}`, label, wait)
	}
	label := func() string {
		t.Helper()
		var got struct {
			Values []struct {
				Value string `json:"value"`
			} `json:"values"`
		}
		s.json(http.MethodPost, n+"/attributes", `{"paths":[{"endpoint":0,"cluster_hex":"28","attribute_hex":"5"}],"wait_seconds":300}`, http.StatusOK, &got)
		if len(got.Values) != 1 {
			t.Fatalf("read %+v", got)
		}
		return got.Values[0].Value
	}

	before := label()
	sleeps()
	clock := s.site.Clock()
	start := clock.Now()
	status, out := s.call(http.MethodPut, n+"/attributes", write("at once", ""))
	if status != http.StatusBadGateway || !strings.Contains(string(out), `"code":"node_asleep"`) || !strings.Contains(string(out), `"node_id_hex":"`+s.sw+`"`) {
		t.Fatalf("a write to a sleeping device: %d %s", status, out)
	}
	if took := clock.Now().Sub(start); took > 5*time.Second {
		t.Errorf("refused after %v, want at once", took)
	}
	status, out = s.call(http.MethodDelete, n, "")
	if status != http.StatusBadGateway || !strings.Contains(string(out), `"code":"node_asleep"`) {
		t.Fatalf("a decommissioning of a sleeping device: %d %s", status, out)
	}
	var list struct {
		Nodes []struct {
			ID         string `json:"node_id_hex"`
			Asleep     bool   `json:"asleep"`
			Unfinished bool   `json:"decommission_unfinished"`
		} `json:"nodes"`
	}
	s.json(http.MethodGet, "/controller/nodes", "", http.StatusOK, &list)
	for _, e := range list.Nodes {
		if e.Asleep != (e.ID == s.sw) || e.Unfinished {
			t.Errorf("node %s: asleep %t, decommissioning unfinished %t", e.ID, e.Asleep, e.Unfinished)
		}
	}

	// The browser leaves while its write waits.
	var node fabricui.ControllerNode
	for _, c := range s.src.Nodes() {
		if c.ID() == s.swID {
			node = c
		}
	}
	sleeps()
	gone, leave := context.WithCancel(ctx)
	defer leave()
	answered := make(chan struct{})
	go func() {
		defer close(answered)
		req, err := http.NewRequestWithContext(gone, http.MethodPut, s.srv.URL+fabricui.DefaultPrefix+n+"/attributes", strings.NewReader(write("gone", `,"wait_seconds":900`)))
		if err != nil {
			t.Error(err)
			return
		}
		req.Header.Set(fabricui.TokenHeader, s.token)
		req.Header.Set("Content-Type", "application/json")
		if resp, err := s.srv.Client().Do(req); err == nil {
			defer resp.Body.Close()
			t.Errorf("the write was answered %d before its browser left", resp.StatusCode)
		}
	}()
	select {
	case <-answered:
		return
	case <-time.After(300 * time.Millisecond): // the clock stands still: the device sleeps on
	}
	leave()
	<-answered
	if err := s.site.Run(ctx, func(ctx context.Context) error { return node.AwaitAwake(ctx, 15*time.Minute) }); err != nil {
		t.Fatalf("the switch did not check in: %v", err)
	}
	if err := s.site.Advance(ctx, 2*time.Minute); err != nil {
		t.Fatal(err)
	}
	if got := label(); got != before {
		t.Fatalf("the label is %q after the browser left, want %q", got, before)
	}

	sleeps()
	var st json.RawMessage
	s.json(http.MethodPut, n+"/attributes", write("when it wakes", `,"wait_seconds":900`), http.StatusOK, &st)
	if got := label(); got != "when it wakes" {
		t.Fatalf("the label is %q (%s)", got, st)
	}
}

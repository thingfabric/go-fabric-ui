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

// A write for a sleeping device is refused at once. As an operation it waits
// for the device: one that was cancelled is never sent, one whose browser left
// is.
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
	write := func(label string) string {
		return fmt.Sprintf(`{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":%q}`, label)
	}
	var node fabricui.ControllerNode
	for _, c := range s.src.Nodes() {
		if c.ID() == s.swID {
			node = c
		}
	}
	wakes := func() {
		t.Helper()
		if err := s.site.Run(ctx, func(ctx context.Context) error { return node.AwaitAwake(ctx, 15*time.Minute) }); err != nil {
			t.Fatalf("the switch did not check in: %v", err)
		}
	}
	label := func() string {
		t.Helper()
		wakes()
		var got struct {
			Values []struct {
				Value string `json:"value"`
			} `json:"values"`
		}
		s.json(http.MethodPost, n+"/attributes", `{"paths":[{"endpoint":0,"cluster_hex":"28","attribute_hex":"5"}]}`, http.StatusOK, &got)
		if len(got.Values) != 1 {
			t.Fatalf("read %+v", got)
		}
		return got.Values[0].Value
	}

	before := label()
	sleeps()
	clock := s.site.Clock()
	start := clock.Now()
	status, out := s.call(http.MethodPut, n+"/attributes", write("at once"))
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

	// start sends a write that waits, and returns once the operation does; the
	// clock stands still meanwhile, so the device sleeps on.
	type operation struct {
		Phase  string `json:"phase"`
		Sent   bool   `json:"sent"`
		Status int    `json:"im_status"`
	}
	const operations = "/controller/wake/operations/"
	stands := func(id string) (op operation, known bool) {
		t.Helper()
		status, out := s.call(http.MethodGet, operations+id, "")
		if status == http.StatusNotFound {
			return op, false
		}
		if err := json.Unmarshal(out, &op); err != nil || status != http.StatusOK {
			t.Fatalf("%s: %d %s", id, status, out)
		}
		return op, true
	}
	begin := func(ctx context.Context, id, label string) (answer chan int) {
		t.Helper()
		answer = make(chan int, 1)
		go func() {
			req, err := http.NewRequestWithContext(ctx, http.MethodPut, s.srv.URL+fabricui.DefaultPrefix+n+"/attributes?wake_operation="+id, strings.NewReader(write(label)))
			if err != nil {
				t.Error(err)
				return
			}
			req.Header.Set(fabricui.TokenHeader, s.token)
			req.Header.Set("Content-Type", "application/json")
			resp, err := s.srv.Client().Do(req)
			if err != nil {
				answer <- 0
				return
			}
			defer resp.Body.Close()
			answer <- resp.StatusCode
		}()
		for {
			if op, known := stands(id); known {
				if op.Phase != "started" || op.Sent {
					t.Fatalf("%s while the device sleeps: %+v", id, op)
				}
				return answer
			}
			select {
			case status := <-answer:
				t.Fatalf("%s: answered %d before it waited", id, status)
			case <-time.After(10 * time.Millisecond):
			}
		}
	}

	sleeps()
	answer := begin(ctx, "cancelled-1", "cancelled")
	if status, out := s.call(http.MethodDelete, operations+"cancelled-1", ""); status != http.StatusNoContent {
		t.Fatalf("cancel: %d %s", status, out)
	}
	if status := <-answer; status != http.StatusConflict {
		t.Errorf("the cancelled write: %d", status)
	}
	wakes()
	if err := s.site.Advance(ctx, 2*time.Minute); err != nil {
		t.Fatal(err)
	}
	if got := label(); got != before {
		t.Fatalf("the label is %q after the cancel, want %q", got, before)
	}

	sleeps()
	gone, leave := context.WithCancel(ctx)
	defer leave()
	answer = begin(gone, "left-1", "when it wakes")
	leave()
	if status := <-answer; status != 0 {
		t.Errorf("the write was answered %d before its browser left", status)
	}
	if err := s.site.Eventually(ctx, "the write's end", func() bool {
		op, _ := stands("left-1")
		return op.Phase != "started"
	}); err != nil {
		t.Fatal(err)
	}
	if op, _ := stands("left-1"); op.Phase != "succeeded" || !op.Sent || op.Status != 0 {
		t.Errorf("the write ended %+v", op)
	}
	if status, out := s.call(http.MethodDelete, operations+"left-1", ""); status != http.StatusConflict {
		t.Errorf("cancel of what was sent: %d %s", status, out)
	}
	if got := label(); got != "when it wakes" {
		t.Fatalf("the label is %q", got)
	}
}

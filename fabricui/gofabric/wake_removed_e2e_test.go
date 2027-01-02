// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// go-fabric ends the wait for a device that is removed or the registration of
// which is dropped as if it had woken; the write that waits is not sent then.
func TestEndToEnd_SleepingDeviceRemovedWhileAWriteWaits(t *testing.T) {
	forget := func(ctx context.Context, src fabricui.ControllerSource, n fabricui.ControllerNode) error {
		return src.Forget(ctx, n.ID(), fabricui.ForgetOptions{WithoutDevice: true})
	}
	unregister := func(ctx context.Context, _ fabricui.ControllerSource, n fabricui.ControllerNode) error {
		return n.UnregisterICD(ctx, true)
	}
	for _, c := range []struct {
		name, path, body string
		// beside is done past the handler, as a host's own API does.
		beside func(context.Context, fabricui.ControllerSource, fabricui.ControllerNode) error
	}{
		{"forgotten", "/forget", `{"confirm":"forget-without-device"}`, nil},
		{"registration dropped", "/icd/unregister", `{"force":true}`, nil},
		{"forgotten by the host", "", "", forget},
		{"registration dropped by the host", "", "", unregister},
	} {
		t.Run(c.name, func(t *testing.T) {
			s := newSleepingLinkSite(t, ctrlSiteOptions{})
			n := "/controller/nodes/" + s.sw
			ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
			defer cancel()
			if err := s.site.Eventually(ctx, "the switch asleep", s.asleep); err != nil {
				t.Fatal(err)
			}
			answer := make(chan int, 1)
			go func() {
				req, err := http.NewRequestWithContext(ctx, http.MethodPut, s.srv.URL+fabricui.DefaultPrefix+n+"/attributes?wake_operation=op-1", strings.NewReader(`{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":"x"}`))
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
			const route = "/controller/wake/operations/op-1"
			for {
				if status, _ := s.call(http.MethodGet, route, ""); status == http.StatusOK {
					break
				}
				select {
				case status := <-answer:
					t.Fatalf("answered %d before it waited", status)
				case <-time.After(10 * time.Millisecond):
				}
			}
			if c.beside != nil {
				node, ok := s.src.Node(s.swID)
				if !ok {
					t.Fatal("the switch is not listed")
				}
				if err := c.beside(ctx, s.src, node); err != nil {
					t.Fatal(err)
				}
			} else if status, out := s.call(http.MethodPost, n+c.path, c.body); status >= 300 {
				t.Fatalf("%s: %d %s", c.path, status, out)
			}
			// The site's clock stands still, so the device sleeps on.
			if status := <-answer; status < 400 {
				t.Errorf("the write: %d", status)
			}
			var op struct {
				Phase   string `json:"phase"`
				Sent    bool   `json:"sent"`
				Problem struct {
					Code string `json:"code"`
				} `json:"problem"`
			}
			if status, out := s.call(http.MethodGet, route, ""); status != http.StatusOK || json.Unmarshal(out, &op) != nil || op.Phase != "failed" || op.Sent || op.Problem.Code != "wake_node_gone" {
				t.Errorf("the operation: %d %s", status, out)
			}
		})
	}
}

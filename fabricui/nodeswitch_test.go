// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// stubSource is a partial NodeSource: the embedded nil interface stands
// for every method but LocalAddr.
type stubSource struct {
	fabricui.NodeSource
	addr string
}

func (s *stubSource) LocalAddr() string { return s.addr }

// Readers on several goroutines see one target or the other while the
// test swaps them, never a torn or empty one; -race (make race) is the
// assertion that matters.
func TestNodeSwitch_SwapUnderConcurrentReader(t *testing.T) {
	a, b := &stubSource{addr: "[::]:5540"}, &stubSource{addr: "[::]:5541"}
	sw := fabricui.NewNodeSwitch(a)
	stop := make(chan struct{})
	var wg sync.WaitGroup
	errs := make(chan string, 8)
	for range 8 {
		wg.Go(func() {
			for {
				select {
				case <-stop:
					return
				default:
				}
				if got := sw.LocalAddr(); got != a.addr && got != b.addr {
					errs <- "LocalAddr " + got
					return
				}
				if c := sw.Current(); c != a && c != b {
					errs <- "Current is neither target"
					return
				}
			}
		})
	}
	for i := range 1000 {
		if i%2 == 0 {
			sw.Set(b)
		} else {
			sw.Set(a)
		}
	}
	close(stop)
	wg.Wait()
	close(errs)
	for e := range errs {
		t.Error(e)
	}
	if sw.Current() != a || sw.LocalAddr() != a.addr {
		t.Fatalf("after the last Set: %v", sw.LocalAddr())
	}
}

// A switch never holds nil: NewNodeSwitch and Set refuse it at the call
// that is wrong.
func TestNodeSwitch_NilRefused(t *testing.T) {
	for _, c := range []struct {
		want string
		call func()
	}{
		{"fabricui: NewNodeSwitch: nil source", func() { fabricui.NewNodeSwitch(nil) }},
		{"fabricui: NodeSwitch.Set: nil source", func() { fabricui.NewNodeSwitch(&stubSource{}).Set(nil) }},
	} {
		func() {
			defer func() {
				if r := recover(); r != c.want {
					t.Errorf("panic %v, want %q", r, c.want)
				}
			}()
			c.call()
		}()
	}
}

// A pending switch has no target: the methods with an error return
// ErrNodePending, the others the zero value, a subscription observes
// nothing; Set makes it running and SetPending pending again, with the
// host's reason and a zero since taken as the time of the call.
func TestNodeSwitch_PendingRunningPending(t *testing.T) {
	before := time.Now()
	sw := fabricui.NewPendingNodeSwitch(fabricui.NodePending{Reason: "waiting"})
	p, pending := sw.Pending()
	if !pending || p.Reason != "waiting" || p.Since.Before(before) {
		t.Fatalf("new pending switch: %+v %v", p, pending)
	}
	if sw.Current() != nil {
		t.Fatal("a pending switch has a target")
	}
	if _, err := sw.FabricInfos(context.Background()); !errors.Is(err, fabricui.ErrNodePending) {
		t.Fatalf("FabricInfos: %v", err)
	}
	if err := sw.OpenOwnWindow(context.Background(), time.Minute); !errors.Is(err, fabricui.ErrNodePending) {
		t.Fatalf("OpenOwnWindow: %v", err)
	}
	if _, err := sw.SetupPayload(); !errors.Is(err, fabricui.ErrNodePending) {
		t.Fatalf("SetupPayload: %v", err)
	}
	if _, ok := sw.Health(); ok || sw.LocalAddr() != "" || sw.Window().Open || sw.Clock() == nil {
		t.Fatal("a pending switch answers as a node")
	}
	sw.Observe(node.Observers{})()
	sw.OnHealthSample(func(context.Context, node.HealthSample) {})()

	a := &stubSource{addr: "[::]:5540"}
	sw.Set(a)
	if _, pending := sw.Pending(); pending || sw.Current() != a || sw.LocalAddr() != a.addr {
		t.Fatal("Set did not make the switch running on its target")
	}
	since := time.Date(2026, 12, 12, 8, 0, 0, 0, time.UTC)
	sw.SetPending(fabricui.NodePending{Reason: "erased", Since: since})
	if p, pending := sw.Pending(); !pending || p.Reason != "erased" || !p.Since.Equal(since) || sw.Current() != nil {
		t.Fatalf("SetPending from running: %+v %v", p, pending)
	}
}

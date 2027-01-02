// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"errors"
	"log/slog"
	"sync/atomic"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/contract"
	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/attestation"
	"thingfabric.dev/go-fabric/fabrictest"

	"thingfabric.dev/go-fabric-ui/fabricui"
	"thingfabric.dev/go-fabric-ui/fabricui/gofabric"
)

// TestInterruptedDecommission: a controller closed while a device was told to
// leave lists the node with its decommissioning unfinished at the next start
// and does not connect to it. Decommission finishes it on the device, Forget
// drops it here alone, and KeepCommissioned connects to it again; another node
// refuses both.
func TestInterruptedDecommission(t *testing.T) {
	t.Parallel()
	for name, settle := range map[string]func(r *interruptedRig){
		"decommission": func(r *interruptedRig) {
			r.run(func(ctx context.Context) error { return r.src.Decommission(ctx, r.node.ID()) })
			r.gone()
			if fabrics, err := r.dev.Node().FabricInfos(r.t.Context()); err != nil || len(fabrics) != 0 {
				r.t.Errorf("the device is still on a fabric: %+v %v", fabrics, err)
			}
		},
		"forget": func(r *interruptedRig) {
			r.run(func(ctx context.Context) error { return r.src.Forget(ctx, r.node.ID(), fabricui.ForgetOptions{}) })
			r.gone()
			if fabrics, err := r.dev.Node().FabricInfos(r.t.Context()); err != nil || len(fabrics) != 1 {
				r.t.Errorf("the device was reached: %+v %v", fabrics, err)
			}
		},
		"keep": func(r *interruptedRig) {
			r.run(r.node.KeepCommissioned)
			r.eventually("the subscription", r.node.SubscriptionActive)
			if r.node.DecommissionUnfinished() {
				r.t.Error("the decommissioning is still unfinished")
			}
			r.run(func(ctx context.Context) error {
				if err := r.node.KeepCommissioned(ctx); !errors.Is(err, fabricui.ErrConflict) {
					r.t.Errorf("a second keep: %v, want a conflict", err)
				}
				if err := r.src.Forget(ctx, r.node.ID(), fabricui.ForgetOptions{}); !errors.Is(err, fabricui.ErrConflict) {
					r.t.Errorf("forgetting an ordinary node: %v, want a conflict", err)
				}
				return nil
			})
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			settle(newInterruptedRig(t))
		})
	}
}

// A device that is broken or gone cannot be told to leave; its node goes from
// the list once the user confirmed that the device is not told.
func TestForget_WithoutTheDevice(t *testing.T) {
	t.Parallel()
	r := newPairRig(t)
	n, err := r.pair(r.code(), fabricui.PairOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if err := r.dev.Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := r.run(2*time.Minute, func(ctx context.Context) error { return r.src.Decommission(ctx, n.ID()) }); !errors.Is(err, fabricui.ErrNodeFailed) {
		t.Errorf("decommission: %v, want the node's failure", err)
	}
	if err := r.run(time.Minute, func(ctx context.Context) error {
		return r.src.Forget(ctx, n.ID(), fabricui.ForgetOptions{WithoutDevice: true})
	}); err != nil || len(r.src.Nodes()) != 0 {
		t.Errorf("forget: %v, %d nodes left", err, len(r.src.Nodes()))
	}
}

// interruptedRig is a controller started again after its predecessor was
// closed while it told the device to leave.
type interruptedRig struct {
	t    *testing.T
	site *fabrictest.Site
	dev  *fabrictest.Device
	src  gofabric.Source
	node fabricui.ControllerNode
}

func (r *interruptedRig) run(fn func(context.Context) error) {
	r.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	if err := r.site.Run(ctx, fn); err != nil {
		r.t.Fatal(err)
	}
}

func (r *interruptedRig) eventually(what string, cond func() bool) {
	r.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	if err := r.site.Eventually(ctx, what, cond); err != nil {
		r.t.Fatal(err)
	}
}

func (r *interruptedRig) gone() {
	r.t.Helper()
	if nodes := r.src.Nodes(); len(nodes) != 0 {
		r.t.Errorf("%d nodes, want none", len(nodes))
	}
}

// invokeCount is a tracer that counts the invokes that begin.
type invokeCount struct{ n atomic.Int32 }

func (c *invokeCount) StartSpan(ctx context.Context, name string, _ contract.SpanStart) (context.Context, contract.Span) {
	if name == contract.SpanIMInvoke {
		c.n.Add(1)
	}
	return ctx, noSpan{}
}

// noSpan records nothing.
type noSpan struct{}

func (noSpan) Recording() bool               { return false }
func (noSpan) SetAttributes(...slog.Attr)    {}
func (noSpan) AddEvent(string, ...slog.Attr) {}
func (noSpan) Fail(error)                    {}
func (noSpan) End()                          {}

func newInterruptedRig(t *testing.T) *interruptedRig {
	t.Helper()
	r := &interruptedRig{t: t, site: fabrictest.NewSite(t, fabrictest.Options{})}
	r.dev = r.site.AddDevice(fabrictest.Topology{})
	cfg := r.site.ControllerConfig(fabrictest.ControllerOptions{})
	invokes := &invokeCount{}
	cfg.Tracer = invokes
	var first *controller.Controller
	r.run(func(ctx context.Context) (err error) { first, err = controller.New(ctx, cfg); return err })
	payload, err := r.dev.Node().SetupPayload()
	if err != nil {
		t.Fatal(err)
	}
	r.run(func(ctx context.Context) error {
		_, err := first.Pair(ctx, controller.ByCode(payload.Manual), controller.PairOptions{OnAttestationFailure: attestation.Policy{On: attestation.Accept}})
		return err
	})
	if err := r.dev.Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
	n := first.Registry().Commissioned()[0]
	before := invokes.n.Load()
	ended := make(chan struct{})
	go func() { defer close(ended); _ = first.Registry().Decommission(context.WithoutCancel(t.Context()), n) }()
	// Not n.DecommissionUnfinished: the node says so while its note is being
	// stored, before the device is told, and a controller closed then takes the
	// note back.
	r.eventually("RemoveFabric under way", func() bool { return invokes.n.Load() > before })
	r.run(first.Close)
	<-ended
	if err := r.dev.Start(t.Context()); err != nil {
		t.Fatal(err)
	}

	again := r.site.ControllerConfig(fabrictest.ControllerOptions{})
	again.DB = cfg.DB
	var ctrl *controller.Controller
	r.run(func(ctx context.Context) (err error) { ctrl, err = controller.New(ctx, again); return err })
	r.src = gofabric.ControllerOf(ctrl, gofabric.ControllerOptions{})
	t.Cleanup(func() {
		r.src.Close()
		r.run(ctrl.Close)
	})
	nodes := r.src.Nodes()
	if len(nodes) != 1 || !nodes[0].DecommissionUnfinished() || nodes[0].SubscriptionActive() {
		t.Fatalf("%d nodes after the restart, want the one, its decommissioning unfinished", len(nodes))
	}
	r.node = nodes[0]
	return r
}

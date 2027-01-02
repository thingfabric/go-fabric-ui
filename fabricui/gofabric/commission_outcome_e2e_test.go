// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"errors"
	"log/slog"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/attestation"
	"thingfabric.dev/go-fabric/fabrictest"
	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/fabricui"
	"thingfabric.dev/go-fabric-ui/fabricui/gofabric"
)

// pairRig is one device and one controller, paired through the adapter.
type pairRig struct {
	t    *testing.T
	site *fabrictest.Site
	dev  *fabrictest.Device
	cfg  controller.Config
	ctrl *controller.Controller
	src  gofabric.Source
}

func newPairRig(t *testing.T) *pairRig {
	t.Helper()
	r := &pairRig{t: t, site: fabrictest.NewSite(t, fabrictest.Options{})}
	r.dev = r.site.AddDevice(fabrictest.Topology{})
	r.cfg = r.site.ControllerConfig(fabrictest.ControllerOptions{})
	// One connection: a PRAGMA a test sets holds for the controller's writes.
	r.cfg.DB.SetMaxOpenConns(1)
	if err := r.run(time.Minute, func(ctx context.Context) (err error) { r.ctrl, err = controller.New(ctx, r.cfg); return err }); err != nil {
		t.Fatal(err)
	}
	r.src = gofabric.ControllerOf(r.ctrl, gofabric.ControllerOptions{
		Pair:   controller.PairOptions{OnAttestationFailure: attestation.Policy{On: attestation.Accept}},
		Logger: slog.New(slog.DiscardHandler),
	})
	t.Cleanup(func() { r.src.Close(); _ = r.run(time.Minute, r.ctrl.Close) })
	return r
}

func (r *pairRig) run(d time.Duration, fn func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(context.Background(), d)
	defer cancel()
	return r.site.Run(ctx, fn)
}

func (r *pairRig) code() string {
	r.t.Helper()
	p, err := r.dev.Node().SetupPayload()
	if err != nil {
		r.t.Fatal(err)
	}
	return p.Manual
}

func (r *pairRig) pair(code string, o fabricui.PairOptions) (n fabricui.ControllerNode, err error) {
	err = r.run(3*time.Minute, func(ctx context.Context) (err error) { n, err = r.src.Pair(ctx, code, o); return err })
	return n, err
}

// windowCode opens a further window on the device and is its code.
func (r *pairRig) windowCode() string {
	r.t.Helper()
	creds, err := node.NewWindowCredentials(5 * time.Minute)
	if err == nil {
		err = r.dev.Node().OpenBasicWindow(r.t.Context(), creds)
	}
	if err != nil {
		r.t.Fatal(err)
	}
	_, manual, err := r.dev.Node().PairingCodesFor(creds)
	if err != nil {
		r.t.Fatal(err)
	}
	return manual
}

// A device that answers nothing to CommissioningComplete may have joined: the
// commissioning is not reported as failed, and no cancellation ends it from
// there.
func TestPair_Unconfirmed(t *testing.T) {
	t.Parallel()
	r := newPairRig(t)
	committed := 0
	n, err := r.pair(r.code(), fabricui.PairOptions{Committed: func(context.Context) {
		committed++
		// The command arrives; what the device says from now on does not.
		to := r.dev.Addr().String()
		r.site.Net().Filter(func(d fabrictest.Datagram) bool { return d.From.String() != to })
	}})
	r.site.Net().Filter(nil)
	if n != nil || !errors.Is(err, fabricui.ErrCommissioningUnconfirmed) {
		t.Errorf("node %v, error %v", n, err)
	}
	if committed != 1 {
		t.Errorf("committed %d times", committed)
	}
	if f, err := r.dev.Node().FabricInfos(t.Context()); err != nil || len(f) != 1 {
		t.Errorf("the device holds %d fabrics, %v; the test needs one that joined", len(f), err)
	}
}

// A node whose record the store did not take is commissioned, and says that
// it is not saved.
func TestPair_NotSaved(t *testing.T) {
	t.Parallel()
	r := newPairRig(t)
	var warnings []fabricui.PairWarning
	n, err := r.pair(r.code(), fabricui.PairOptions{
		Progress: func(_ context.Context, st fabricui.PairingStep) {
			if st.Number == 20 && st.Phase == "succeeded" {
				_, _ = r.cfg.DB.Exec("PRAGMA query_only=ON")
			}
		},
		Warning: func(_ context.Context, w fabricui.PairWarning) { warnings = append(warnings, w) },
	})
	_, _ = r.cfg.DB.Exec("PRAGMA query_only=OFF")
	if err != nil || n == nil || len(warnings) != 1 || warnings[0] != fabricui.PairNotSaved {
		t.Errorf("node %v, error %v, warnings %v", n != nil, err, warnings)
	}
}

// A device that is here already, one that is on our fabric without a node
// here, and a cancelled search each say what they are.
func TestPair_Refusals(t *testing.T) {
	t.Parallel()
	r := newPairRig(t)
	if _, err := r.pair(r.code(), fabricui.PairOptions{}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.pair(r.windowCode(), fabricui.PairOptions{}); !errors.Is(err, fabricui.ErrAlreadyCommissioned) {
		t.Errorf("a device of the list: %v", err)
	}
	if err := r.dev.Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := r.run(time.Minute, func(ctx context.Context) error {
		return r.ctrl.Registry().Forget(ctx, r.ctrl.Registry().Commissioned()[0])
	}); err != nil {
		t.Fatal(err)
	}
	if err := r.dev.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := r.pair(r.windowCode(), fabricui.PairOptions{}); !errors.Is(err, fabricui.ErrAlreadyOnFabric) {
		t.Errorf("a device of the fabric: %v", err)
	}
	err := r.run(3*time.Minute, func(ctx context.Context) error {
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		_, err := r.src.Pair(ctx, r.code(), fabricui.PairOptions{Progress: func(_ context.Context, st fabricui.PairingStep) {
			if st.Name == "Discovery" && st.Phase == "started" {
				cancel()
			}
		}})
		return err
	})
	if !errors.Is(err, context.Canceled) || errors.Is(err, fabricui.ErrNoDevice) {
		t.Errorf("a cancelled search: %v", err)
	}
}

// The search's bound is the host's, else go-fabric's own.
func TestPair_NamesItsSearch(t *testing.T) {
	t.Parallel()
	r := newPairRig(t)
	for _, c := range []struct{ host, want time.Duration }{{0, controller.DefaultPairTimeout}, {5 * time.Minute, 5 * time.Minute}} {
		src := gofabric.ControllerOf(r.ctrl, gofabric.ControllerOptions{Pair: controller.PairOptions{SearchTimeout: c.host}, Logger: slog.New(slog.DiscardHandler)})
		var got []time.Duration
		ctx, cancel := context.WithCancel(t.Context())
		_, _ = src.Pair(ctx, r.code(), fabricui.PairOptions{Search: func(_ context.Context, d time.Duration) { got = append(got, d); cancel() }})
		cancel()
		src.Close()
		if len(got) != 1 || got[0] != c.want {
			t.Errorf("host %v: named %v, want %v once", c.host, got, c.want)
		}
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"thingfabric.dev/go-fabric/cluster/spec/icdmanagement"
	switchdef "thingfabric.dev/go-fabric/cluster/spec/switchcluster"
	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/device"
	"thingfabric.dev/go-fabric/fabrictest"
	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/fabricui"
	"thingfabric.dev/go-fabric-ui/internal/api"
)

// linkSite is a ctrlSite whose device bridges a dimmer switch (twice), an
// on/off switch and a push button, with a second device that bridges a
// dimmable light, both commissioned.
type linkSite struct {
	*ctrlSite
	sw, light            string // node ids
	swID, lightID        datatype.NodeID
	dim, dim2, press, lt int
	lightDev             *fabrictest.Device
	operations           int
}

// operation is a new operation id.
func (s *linkSite) operation() string {
	s.operations++
	return fmt.Sprintf("operation-%d", s.operations)
}

func bridged[T node.Endpoint](t *testing.T, build func(context.Context, device.Options, ...device.Declaration) (T, error), name string, decls ...device.Declaration) T {
	t.Helper()
	ep, err := build(t.Context(), device.Options{Surface: testPolicies, StableKey: device.StringKey(name), Name: name}, decls...)
	if err != nil {
		t.Fatal(err)
	}
	return ep
}

func endpointNumber(t *testing.T, ep interface {
	EndpointNumber() (datatype.EndpointNumber, bool)
},
) int {
	t.Helper()
	n, ok := ep.EndpointNumber()
	if !ok {
		t.Fatal("the endpoint has no number")
	}
	return int(n)
}

func newLinkSite(t *testing.T) *linkSite {
	t.Helper()
	return newLinkSiteWith(t, ctrlSiteOptions{})
}

// newLinkSiteWith is a linkSite on a ctrlSite with options.
func newLinkSiteWith(t *testing.T, o ctrlSiteOptions) *linkSite {
	t.Helper()
	dim, dim2 := bridged(t, device.NewDimmerSwitch, "dimmer"), bridged(t, device.NewDimmerSwitch, "dimmer2")
	press, lt := bridged(t, device.NewGenericSwitch, "button", switchdef.Declare{Features: switchdef.FeatureMomentarySwitch}), bridged(t, device.NewDimmableLight, "light")
	o.more = []node.Endpoint{dim, dim2, press}
	s := &linkSite{ctrlSite: newCtrlSiteWith(t, o)}
	s.lightDev = s.site.AddDevice(fabrictest.Topology{Bridged: []node.Endpoint{lt}, Configure: func(cfg *node.Config) {
		cfg.Commissioning.Discriminator = fabrictest.DefaultDiscriminator + 1
	}})
	if icd := s.dev.Node().ICD(); icd != nil {
		if err := icd.SetOperatingMode(t.Context(), node.ICDModeLIT); err != nil {
			t.Fatal(err)
		}
	}
	s.sw = s.commission(s.dev)
	s.light = s.commission(s.lightDev)
	s.swID, s.lightID = nodeID(t, s.sw), nodeID(t, s.light)
	s.dim, s.dim2, s.press, s.lt = endpointNumber(t, dim), endpointNumber(t, dim2), endpointNumber(t, press), endpointNumber(t, lt)
	// The images follow the nodes' first subscriptions.
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := s.site.Eventually(ctx, "both nodes in the images", func() bool {
		known := 0
		for _, n := range s.src.Nodes() {
			if !n.SubscriptionActive() || n.ConnectionState() != fabricui.ConnectionConnected {
				return false
			}
			eps := n.Endpoints()
			for i := range eps {
				if eps[i].ClientClusters != nil {
					known++
				}
			}
		}
		return known >= 9 && len(s.src.Links().Links().Unread) == 0
	}); err != nil {
		t.Fatal(err)
	}
	return s
}

func nodeID(t *testing.T, hex string) datatype.NodeID {
	t.Helper()
	var id uint64
	if _, err := fmt.Sscanf(hex, "%X", &id); err != nil {
		t.Fatal(err)
	}
	return datatype.NodeID(id)
}

func (s *ctrlSite) commission(dev *fabrictest.Device) string {
	s.t.Helper()
	p, err := dev.Node().SetupPayload()
	if err != nil {
		s.t.Fatal(err)
	}
	var detail struct {
		Node struct {
			NodeIDHex string `json:"node_id_hex"`
		} `json:"node"`
	}
	s.json(http.MethodPost, "/controller/commission", mustJSON(s.t, map[string]string{"code": p.QR}), http.StatusOK, &detail)
	return detail.Node.NodeIDHex
}

func (s *linkSite) request(ep int, clusters ...string) string {
	target := map[string]any{"node_id_hex": s.light, "endpoint": s.lt}
	if len(clusters) > 0 {
		target["clusters_hex"] = clusters
	} else {
		target["all_clusters"] = true
	}
	b := mustJSON(s.t, map[string]any{"source": map[string]any{"node_id_hex": s.sw, "endpoint": ep}, "targets": []any{target}})
	return strings.TrimSuffix(strings.TrimPrefix(b, "{"), "}")
}

func (s *linkSite) create(ep int, clusters ...string) api.LinkResult {
	s.t.Helper()
	var plan api.LinkPlan
	req := s.request(ep, clusters...)
	s.json(http.MethodPost, "/controller/links/plan", `{`+req+`}`, http.StatusOK, &plan)
	var res api.LinkResult
	s.json(http.MethodPost, "/controller/links", `{`+req+`,"plan":"`+plan.Plan+`","operation":"`+s.operation()+`"}`, http.StatusOK, &res)
	if mustJSON(s.t, res.Changes) != mustJSON(s.t, plan.Changes) {
		s.t.Errorf("wrote %+v, planned %+v", res.Changes, plan.Changes)
	}
	return res
}

func (s *linkSite) list() api.LinkList {
	s.t.Helper()
	var l api.LinkList
	s.json(http.MethodGet, "/controller/links", "", http.StatusOK, &l)
	return l
}

// eventually waits until the list, which follows the nodes' reports, is ok.
func (s *linkSite) eventually(what string, ok func(api.LinkList) bool) api.LinkList {
	s.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err := s.site.Eventually(ctx, what, func() bool { return ok(s.quickList()) }); err != nil {
		s.t.Fatalf("%v: %+v", err, s.quickList())
	}
	return s.list()
}

// quickList is the list without a request, for a condition the site's clock
// runs under.
func (s *linkSite) quickList() api.LinkList {
	o := s.src.Links().Links()
	out := api.LinkList{}
	for _, b := range o.Bindings {
		out.Links = append(out.Links, api.Link{State: api.LinkState(b.State)})
	}
	for _, g := range o.Grants {
		out.Grants = append(out.Grants, api.LinkGrant{State: api.LinkGrantState(g.State)})
	}
	return out
}

// dataVersionMember is a list's data_version in a body.
var dataVersionMember = regexp.MustCompile(`"data_version":\d+,?`)

// lists are the light's ACL and the switch's bindings as the routes answer
// them, without their data versions: those move on with every write, a list
// that is as it was before included.
func (s *linkSite) lists() (acl, bindings string) {
	s.t.Helper()
	_, a := s.call(http.MethodGet, "/controller/nodes/"+s.light+"/acl", "")
	_, b := s.call(http.MethodGet, "/controller/nodes/"+s.sw+"/bindings", "")
	return dataVersionMember.ReplaceAllString(string(a), ""), dataVersionMember.ReplaceAllString(string(b), "")
}

// Links on two real nodes: what the pages offer, a link made, seen, shared
// between two switches, tried and removed, with every list as it was
// afterwards.
func TestEndToEnd_Links(t *testing.T) {
	s := newLinkSite(t)
	const onOff, level = "0x0006", "0x0008"

	// The endpoints and the badge.
	var eps api.LinkEndpointList
	s.json(http.MethodGet, "/controller/links/endpoints", "", http.StatusOK, &eps)
	find := func(node string, ep int) api.LinkEndpoint {
		i := slices.IndexFunc(eps.Endpoints, func(e api.LinkEndpoint) bool { return e.NodeIDHex == node && e.Endpoint == ep })
		if i < 0 {
			t.Fatalf("no endpoint %s/%d in %+v", node, ep, eps)
		}
		return eps.Endpoints[i]
	}
	dim := find(s.sw, s.dim)
	var proposed []string
	for _, c := range dim.ClientClusters {
		if c.Propose {
			proposed = append(proposed, c.IDHex)
		}
	}
	if !dim.Source || !slices.Contains(proposed, onOff) || !slices.Contains(proposed, level) || slices.Contains(proposed, "0x0003") || len(dim.ClientClusters) <= len(proposed) {
		t.Errorf("the dimmer switch %+v", dim)
	}
	if b := find(s.sw, s.press); b.Source || b.SourceReason == nil || *b.SourceReason != api.LinkEndpointSourceReasonEventsOnly {
		t.Errorf("the push button %+v", b)
	}
	if l := find(s.light, s.lt); l.Delivery != api.LinkDeliveryNow || l.Connection != api.ConnectionStateConnected {
		t.Errorf("the light %+v", l)
	}
	var nodes api.ControllerNodeList
	s.json(http.MethodGet, "/controller/nodes", "", http.StatusOK, &nodes)
	for _, n := range nodes.Nodes {
		if capable := n.LinkSource != nil && *n.LinkSource == api.ControllerNodeSummaryLinkSourceCapable; n.NodeIDHex == s.sw && !capable {
			t.Errorf("link_source of the switch: %v", n.LinkSource)
		}
	}

	acl, bindings := s.lists()
	progress := s.linkProgress()
	if res := s.create(s.dim, onOff, level); len(res.Changes) != 4 || res.Changes[0].Kind != api.LinkChangeKindGrant || res.Changes[3].Kind != api.LinkChangeKindBinding {
		t.Errorf("created %+v", res)
	}
	steps := progress()
	if w, b := slices.Index(steps, "step write_acl"), slices.Index(steps, "step write_binding"); w < 0 || b < w || steps[0] != "started " || steps[len(steps)-1] != "succeeded " {
		t.Errorf("steps %q: the grant goes first", steps)
	}
	if now, _ := s.lists(); !strings.Contains(now, `"administer"`) {
		t.Errorf("the administrator's entry is gone: %s", now)
	}
	l := s.eventually("the link in the images", func(l api.LinkList) bool {
		return len(l.Links) == 2 && l.Links[0].State == api.LinkStateOk && l.Links[1].State == api.LinkStateOk
	})
	if len(l.Links) != 1 || len(l.Links[0].Clusters) != 2 || l.Links[0].State != api.LinkStateOk || len(l.Grants) != 0 || len(l.Unread) != 0 {
		t.Errorf("list %+v", l)
	}
	// Asked for again, nothing is missing.
	if res := s.create(s.dim, onOff, level); len(res.Changes) != 0 {
		t.Errorf("again: %+v", res)
	}
	// Endpoint 2 of the switch shares the grant, which stays with the first
	// link gone.
	if res := s.create(s.dim2, onOff); len(res.Changes) != 1 {
		t.Errorf("shared: %+v", res)
	}
	remove := func(ep int, clusters ...string) api.LinkResult {
		var res api.LinkResult
		s.json(http.MethodPost, "/controller/links/remove", `{`+s.request(ep, clusters...)+`,"operation":"`+s.operation()+`"}`, http.StatusOK, &res)
		return res
	}
	if res := remove(s.dim, onOff, level); len(res.Changes) != 3 {
		t.Errorf("removed %+v, want two Bindings and the grant nothing shares", res)
	}

	// The check: silent while nothing happens, a reaction when the light
	// changes.
	var check api.LinkCheck
	s.json(http.MethodPost, "/controller/links/check", `{"targets":[{"node_id_hex":"`+s.light+`","endpoint":`+fmt.Sprint(s.lt)+`,"clusters_hex":["0x0006"]}],"timeout_seconds":1}`, http.StatusOK, &check)
	if check.State != api.LinkCheckStateSilent {
		t.Errorf("check %+v", check)
	}
	if got := s.watchWhile(func() {
		s.json(http.MethodPost, "/controller/nodes/"+s.light+"/commands", fmt.Sprintf(`{"endpoint":%d,"cluster_hex":"0x0006","command_hex":"0x02"}`, s.lt), http.StatusOK, nil)
	}); got.State != fabricui.LinkReacted || got.Cluster != 6 || got.Target.Node != s.lightID {
		t.Errorf("reaction %+v", got)
	}

	if res := remove(s.dim2, onOff); len(res.Changes) != 2 {
		t.Errorf("removed the last %+v", res)
	}
	if res := remove(s.dim2, onOff); len(res.Changes) != 0 {
		t.Errorf("removed again %+v", res)
	}
	if a, b := s.lists(); a != acl || b != bindings {
		t.Errorf("the lists afterwards\n%s\n%s\nbefore\n%s\n%s", a, b, acl, bindings)
	}
}

// watchWhile watches the light while fn runs.
func (s *linkSite) watchWhile(fn func()) fabricui.LinkReaction {
	s.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	got := make(chan fabricui.LinkReaction, 1)
	go func() {
		r, _ := s.src.Links().Watch(ctx, []fabricui.LinkTarget{{LinkEnd: fabricui.LinkEnd{Node: s.lightID, Endpoint: datatype.EndpointNumber(s.lt)}, Clusters: []datatype.ClusterID{6, 8}}}) //nolint:gosec // an endpoint number
		got <- r
	}()
	time.Sleep(50 * time.Millisecond) // the watch stands
	fn()
	var r fabricui.LinkReaction
	if err := s.site.Run(ctx, func(ctx context.Context) error {
		select {
		case r = <-got:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}); err != nil {
		s.t.Fatal(err)
	}
	return r
}

// linkProgress records the link events of the controller's stream until the
// returned function is called, which waits for the end of an operation.
func (s *ctrlSite) linkProgress() func() []string {
	s.t.Helper()
	events := s.controllerStream(fabricui.EventLinkProgress)
	return func() []string {
		s.t.Helper()
		var out []string
		for {
			select {
			case data := <-events:
				var p struct{ Phase, Step string }
				if err := json.Unmarshal([]byte(data), &p); err != nil {
					s.t.Fatal(err)
				}
				out = append(out, p.Phase+" "+p.Step)
				if p.Phase == "succeeded" || p.Phase == "failed" {
					return out
				}
			case <-time.After(30 * time.Second):
				s.t.Fatalf("no end of the operation after %q", out)
			}
		}
	}
}

// newSleepingLinkSite is a linkSite whose switch is a LIT ICD that sleeps for
// the controller until it checks in.
func newSleepingLinkSite(t *testing.T, o ctrlSiteOptions) *linkSite {
	t.Helper()
	o.configure = func(cfg *node.Config) {
		cfg.ICD = &node.ICDConfig{
			Mode: node.ICDModeLIT, IdleModeDuration: 30 * time.Second, ActiveModeDuration: time.Second, ActiveModeThreshold: 5 * time.Second, MaximumCheckInBackoff: 30 * time.Second,
			UserActiveModeTrigger: &node.ICDUserActiveModeTrigger{Hint: icdmanagement.UserActiveModeTriggerPowerCycle}, DynamicSITLIT: true,
		}
	}
	s := newLinkSiteWith(t, o)
	// Registered for a subject without a subscription, the switch sleeps for
	// the controller until it checks in.
	icd := func() *client.ICDClient {
		for _, n := range s.ctrl.Registry().Commissioned() {
			if a, ok := n.PeerAddress(); ok && a.NodeID == s.swID {
				return n.ICD()
			}
		}
		t.Fatal("the switch is not commissioned")
		return nil
	}()
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	if err := s.site.Eventually(ctx, "the registration", icd.Registered); err != nil {
		t.Fatal(err)
	}
	if err := s.site.Run(ctx, func(ctx context.Context) error {
		if err := icd.Unregister(ctx); err != nil {
			return err
		}
		if err := icd.Register(ctx, client.ICDRegisterOptions{MonitoredSubject: 0xABCD}); err != nil && !errors.Is(err, client.ErrICDOperation) {
			return err
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return s
}

// asleep reports the switch as sleeping for the controller.
func (s *linkSite) asleep() bool {
	return s.src.Links().Delivery(s.swID) == fabricui.LinkDeliverAwaitWake
}

// stepSource is a source whose link steps a test sees as they are told.
type stepSource struct {
	fabricui.ControllerSource
	on func(ctx context.Context, st fabricui.LinkStep)
}

func (s stepSource) Links() fabricui.LinkSource { return stepLinks{s.ControllerSource.Links(), s.on} }

type stepLinks struct {
	fabricui.LinkSource
	on func(ctx context.Context, st fabricui.LinkStep)
}

func (l stepLinks) Apply(ctx context.Context, req fabricui.LinkRequest, wait time.Duration, approve func([]fabricui.LinkChange) error, progress func(context.Context, fabricui.LinkStep)) (fabricui.LinkResult, error) {
	return l.LinkSource.Apply(ctx, req, wait, approve, func(ctx context.Context, st fabricui.LinkStep) {
		progress(ctx, st)
		l.on(ctx, st)
	})
}

// Options.Done while one operation waits for the sleeping switch and another
// one of the switch waits for it: both answer in time, and the grant that was
// written is off the light again.
func TestEndToEnd_DoneTakesTheGrantBack(t *testing.T) {
	done, queued := make(chan struct{}), make(chan struct{})
	var wrote atomic.Bool
	var once sync.Once
	waits := make(chan struct{})
	s := newSleepingLinkSite(t, ctrlSiteOptions{done: done, wrap: func(src fabricui.ControllerSource) fabricui.ControllerSource {
		return stepSource{src, func(ctx context.Context, st fabricui.LinkStep) {
			switch st.Kind {
			case fabricui.LinkStepWriteACL:
				wrote.Store(true)
			case fabricui.LinkStepAwaitWake:
				// The host stops now, with the second one in the queue.
				once.Do(func() {
					close(waits)
					<-queued
					close(done)
					select {
					case <-ctx.Done():
					case <-time.After(5 * time.Second):
						t.Error("the operation outlives Options.Done")
					}
				})
			case fabricui.LinkStepQueued:
				close(queued)
			default:
			}
		}}
	}})
	acl, bindings := s.lists()
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	if err := s.site.Eventually(ctx, "the switch asleep", s.asleep); err != nil {
		t.Fatal(err)
	}
	bodies := make([]string, 0, 2)
	for i, ep := range []int{s.dim, s.dim2} {
		var plan api.LinkPlan
		req := s.request(ep, "0x0006")
		s.json(http.MethodPost, "/controller/links/plan", `{`+req+`}`, http.StatusOK, &plan)
		bodies = append(bodies, fmt.Sprintf(`{%s,"plan":%q,"operation":"stopped-%d"}`, req, plan.Plan, i))
	}
	type answer struct {
		status int
		body   string
	}
	answers := make([]answer, len(bodies))
	var wg sync.WaitGroup
	for i := range bodies {
		wg.Go(func() {
			if i > 0 {
				<-waits
			}
			st, out := s.call(http.MethodPost, "/controller/links", bodies[i])
			answers[i] = answer{st, string(out)}
		})
	}
	wg.Wait()
	for i, a := range answers {
		if a.status != http.StatusConflict || !strings.Contains(a.body, `"link_cancelled"`) || !strings.Contains(a.body, `"changed":false`) {
			t.Errorf("operation %d: %d %s", i, a.status, a.body)
		}
	}
	if !wrote.Load() {
		t.Error("no grant was written before the wait: the test shows nothing")
	}
	// After Done no request waits for a sleeping node.
	sw, _ := s.src.Node(s.swID)
	if err := s.site.Run(ctx, func(ctx context.Context) error { return sw.AwaitAwake(ctx, time.Minute) }); err != nil {
		t.Fatal(err)
	}
	if a, b := s.lists(); a != acl || b != bindings {
		t.Errorf("the lists afterwards\n%s\n%s\nbefore\n%s\n%s", a, b, acl, bindings)
	}
	if st, out := s.call(http.MethodPost, "/controller/links", strings.Replace(bodies[0], "stopped-0", "stopped-9", 1)); st != http.StatusServiceUnavailable {
		t.Errorf("a new operation after Done: %d %s", st, out)
	}
}

// The steps of an operation whose source sleeps come from the in-memory source,
// which the pages are built and tried against, in the order go-fabric tells
// them: the wait, at once the step it announces, and only then the request
// that waits.
func TestEndToEnd_SleepingSourceStepsAsInMemory(t *testing.T) {
	type step struct {
		kind fabricui.LinkStepKind
		role string
	}
	onOff := []datatype.ClusterID{6}
	record := func(t *testing.T, l fabricui.LinkSource, source, target fabricui.LinkEnd, run func(func(context.Context)), waiting func(since time.Duration)) (created, removed []step) {
		t.Helper()
		var mu sync.Mutex
		var got []step
		var told time.Time
		progress := func(_ context.Context, st fabricui.LinkStep) {
			mu.Lock()
			defer mu.Unlock()
			role := "source"
			if st.Node == target.Node {
				role = "target"
			}
			// The step after the wait is told while the node still sleeps.
			if n := len(got); n > 0 && got[n-1].kind == fabricui.LinkStepAwaitWake {
				waiting(time.Since(told))
			}
			told = time.Now()
			got = append(got, step{st.Kind, role})
		}
		take := func() []step {
			mu.Lock()
			defer mu.Unlock()
			out := got
			got = nil
			return out
		}
		targets := []fabricui.LinkTarget{{LinkEnd: target, Clusters: onOff}}
		var err error
		run(func(ctx context.Context) {
			_, err = l.Apply(ctx, fabricui.LinkRequest{Source: source, Targets: targets}, 10*time.Minute, func([]fabricui.LinkChange) error { return nil }, progress)
		})
		if err != nil {
			t.Fatalf("create: %v after %v", err, take())
		}
		created = take()
		run(func(ctx context.Context) {
			_, err = l.Remove(ctx, fabricui.LinkRemoval{Source: source, Targets: targets}, 10*time.Minute, progress)
		})
		if err != nil {
			t.Fatalf("remove: %v after %v", err, take())
		}
		return created, take()
	}

	s := newSleepingLinkSite(t, ctrlSiteOptions{})
	links := s.src.Links()
	source := fabricui.LinkEnd{Node: s.swID, Endpoint: datatype.EndpointNumber(s.dim)}   //nolint:gosec // an endpoint number
	target := fabricui.LinkEnd{Node: s.lightID, Endpoint: datatype.EndpointNumber(s.lt)} //nolint:gosec // an endpoint number
	run := func(fn func(context.Context)) {
		t.Helper()
		ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
		defer cancel()
		if err := s.site.Eventually(ctx, "the switch asleep", s.asleep); err != nil {
			t.Fatal(err)
		}
		if err := s.site.Run(ctx, func(ctx context.Context) error { fn(ctx); return nil }); err != nil {
			t.Fatal(err)
		}
	}
	created, removed := record(t, links, source, target, run, func(time.Duration) {
		if !s.asleep() {
			t.Error("the announced step came after the switch woke")
		}
		go func() { // the press of a button
			s.dev.Node().ICD().EnterIdleMode()
			s.dev.Node().ICD().RequestActiveMode()
		}()
	})

	m := fabricui.NewMemoryController()
	m.AddLinkSample()
	m.LinkWake = 500 * time.Millisecond
	memCreated, memRemoved := record(t, m.Links(), fabricui.LinkEnd{Node: 0x21, Endpoint: 2}, fabricui.LinkEnd{Node: 0x11, Endpoint: 1}, func(fn func(context.Context)) { fn(t.Context()) }, func(since time.Duration) {
		if since >= m.LinkWake {
			t.Errorf("in memory the announced step came %v after the wait, when the switch was awake", since)
		}
	})

	if !slices.Contains(created, step{fabricui.LinkStepAwaitWake, "source"}) || !slices.Contains(removed, step{fabricui.LinkStepAwaitWake, "source"}) {
		t.Fatalf("no wait: created %v, removed %v", created, removed)
	}
	if !slices.Equal(created, memCreated) {
		t.Errorf("create\n go-fabric %v\n in memory %v", created, memCreated)
	}
	if !slices.Equal(removed, memRemoved) {
		t.Errorf("remove\n go-fabric %v\n in memory %v", removed, memRemoved)
	}
}

// Every state of a link the devices can show, each with its action: a grant
// that is missing is added, a Binding onto a node the controller does not hold
// goes and its answer names the node, a grant without a Binding goes, one of
// an unknown subject too, one a Binding rests on does not.
func TestEndToEnd_LinkStatesAndActions(t *testing.T) {
	s := newLinkSite(t)
	bindings := func(list string) {
		s.json(http.MethodPut, "/controller/nodes/"+s.sw+"/bindings", fmt.Sprintf(`{"endpoint":%d,"bindings":[%s]}`, s.dim, list), http.StatusOK, nil)
	}
	light := fmt.Sprintf(`"node_id_hex":%q,"endpoint":%d`, s.light, s.lt)
	bindings(fmt.Sprintf(`{%s,"cluster_hex":"0x0006"},{"node_id_hex":"99","endpoint":1,"cluster_hex":"0x0006"},{"group":1}`, light))
	var acl api.ACLEntryList
	s.json(http.MethodGet, "/controller/nodes/"+s.light+"/acl", "", http.StatusOK, &acl)
	entries := make([]any, 0, len(acl.Entries)+2)
	for _, e := range acl.Entries {
		entries = append(entries, map[string]any{"privilege": e.Privilege, "auth_mode": e.AuthMode, "subjects_hex": e.SubjectsHex, "targets": e.Targets})
	}
	for _, subject := range []string{s.sw, "98"} {
		entries = append(entries, map[string]any{"privilege": "operate", "auth_mode": "case", "subjects_hex": []string{subject}, "targets": []any{map[string]any{"cluster_hex": "0x0008", "endpoint": s.lt}}})
	}
	s.json(http.MethodPut, "/controller/nodes/"+s.light+"/acl", mustJSON(t, map[string]any{"entries": entries}), http.StatusOK, nil)

	l := s.eventually("the states in the images", func(l api.LinkList) bool { return len(l.Links) == 2 && len(l.Grants) == 2 })
	states := map[string]api.LinkState{}
	for _, row := range l.Links {
		states[row.Target.NodeIDHex] = row.State
	}
	if states[s.light] != api.LinkStateGrantMissing || states["0000000000000099"] != api.LinkStateTargetUnknown {
		t.Errorf("links %+v", l.Links)
	}
	grants := map[string]api.LinkGrantState{}
	for _, g := range l.Grants {
		grants[g.SubjectHex] = g.State
	}
	if grants[s.sw] != api.LinkGrantStateOrphan || grants["0000000000000098"] != api.LinkGrantStateSubjectUnknown {
		t.Errorf("grants %+v", l.Grants)
	}
	if len(l.OtherBindings) != 1 || l.OtherBindings[0].Count != 1 {
		t.Errorf("other Bindings %+v", l.OtherBindings)
	}

	if res := s.create(s.dim, "0x0006"); len(res.Changes) != 1 || res.Changes[0].Kind != api.LinkChangeKindGrant {
		t.Errorf("repair %+v", res)
	}
	var p struct{ Code string }
	s.json(http.MethodPost, "/controller/links/remove", fmt.Sprintf(`{"grants":[{"subject_hex":%q,%s,"clusters_hex":["0x0006"]}],"operation":"remove-1"}`, s.sw, light), http.StatusConflict, &p)
	if p.Code != "link_grant_needed" {
		t.Errorf("a needed grant: %+v", p)
	}
	var res api.LinkResult
	s.json(http.MethodPost, "/controller/links/remove", fmt.Sprintf(
		`{"source":{"node_id_hex":%q,"endpoint":%d},"targets":[{"node_id_hex":"99","endpoint":1,"clusters_hex":["0x0006"]}],"grants":[{"subject_hex":%q,%s,"clusters_hex":["0x0008"]},{"subject_hex":"98",%s,"clusters_hex":["0x0008"]}],"operation":"remove-2"}`,
		s.sw, s.dim, s.sw, light, light), http.StatusOK, &res)
	if len(res.Changes) != 3 || !slices.Equal(res.UnknownNodes, []string{"0000000000000099"}) {
		t.Errorf("cleaned up %+v", res)
	}
	l = s.eventually("one link left", func(l api.LinkList) bool {
		return len(l.Links) == 1 && len(l.Grants) == 0 && l.Links[0].State == api.LinkStateOk
	})
	if len(l.OtherBindings) != 1 {
		t.Errorf("the group Binding is gone: %+v", l)
	}
}

// Refusals and failures against the devices: an unknown target, an endpoint
// without Bindings, a plan someone overtook, and a source that does not answer
// any more, after which the grants are gone again.
func TestEndToEnd_LinkRefusalsAndFailure(t *testing.T) {
	s := newLinkSite(t)
	code := func(method, path, body string, status int) (p struct {
		Code        string           `json:"code"`
		LinkOutcome *api.LinkOutcome `json:"link_outcome"`
	},
	) {
		t.Helper()
		s.json(method, path, body, status, &p)
		return p
	}
	src := func(ep int) string {
		return fmt.Sprintf(`"source":{"node_id_hex":%q,"endpoint":%d}`, s.sw, ep)
	}
	target := fmt.Sprintf(`"targets":[{"node_id_hex":%q,"endpoint":%d,"clusters_hex":["0x0006"]}]`, s.light, s.lt)
	if p := code(http.MethodPost, "/controller/links/plan", `{`+src(s.dim)+`,"targets":[{"node_id_hex":"99","endpoint":1,"clusters_hex":["0x0006"]}]}`, http.StatusNotFound); p.Code != "not_found" {
		t.Errorf("%+v", p)
	}
	if p := code(http.MethodPost, "/controller/links/plan", `{`+src(s.press)+`,`+target+`}`, http.StatusConflict); p.Code != "link_not_bindable" {
		t.Errorf("%+v", p)
	}
	acl, _ := s.lists()
	if p := code(http.MethodPost, "/controller/links", `{`+src(s.dim)+`,`+target+`,"plan":"another","operation":"create-1"}`, http.StatusConflict); p.Code != "link_plan_changed" || p.LinkOutcome != nil {
		t.Errorf("%+v", p)
	}
	if now, _ := s.lists(); now != acl {
		t.Errorf("a refused plan was written: %s", now)
	}

	// The source falls silent when its Binding is to be written.
	req := fabricui.LinkRequest{
		Source:  fabricui.LinkEnd{Node: s.swID, Endpoint: datatype.EndpointNumber(s.dim)},                                                                        //nolint:gosec // an endpoint number
		Targets: []fabricui.LinkTarget{{LinkEnd: fabricui.LinkEnd{Node: s.lightID, Endpoint: datatype.EndpointNumber(s.lt)}, Clusters: []datatype.ClusterID{6}}}, //nolint:gosec // an endpoint number
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	addr := s.dev.Addr().String()
	var failed error
	if err := s.site.Run(ctx, func(ctx context.Context) error {
		_, failed = s.src.Links().Apply(ctx, req, time.Minute, func([]fabricui.LinkChange) error { return nil }, func(_ context.Context, st fabricui.LinkStep) {
			if st.Kind == fabricui.LinkStepWriteBinding {
				s.site.Net().Filter(func(d fabrictest.Datagram) bool { return d.From.String() != addr })
			}
		})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	s.site.Net().Filter(nil)
	fail, ok := errors.AsType[*fabricui.LinkFailure](failed)
	if !ok || fail.Outcome.Stage != fabricui.LinkStageBinding || fail.Outcome.Node != s.swID || len(fail.Outcome.Grants) != 1 || fail.Outcome.Grants[0].State != fabricui.LinkGrantGone {
		t.Fatalf("%v %+v", failed, fail)
	}
	if now, _ := s.lists(); now != acl {
		t.Errorf("the grant was not taken back: %s", now)
	}
}

// A plan needs no node to answer; after Close the source says so, never an
// empty fabric's 200.
func TestLinks_ClosedController(t *testing.T) {
	s := newCtrlSite(t)
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	l := s.src.Links()
	if err := s.site.Run(ctx, s.ctrl.Close); err != nil {
		t.Fatal(err)
	}
	req := fabricui.LinkRequest{Source: fabricui.LinkEnd{Node: 1, Endpoint: 1}, Targets: []fabricui.LinkTarget{{LinkEnd: fabricui.LinkEnd{Node: 2, Endpoint: 1}, AllClusters: true}}}
	if _, err := l.Plan(ctx, req); !errors.Is(err, controller.ErrClosed) {
		t.Errorf("plan: %v", err)
	}
	if o := l.Links(); len(o.Bindings) != 0 {
		t.Errorf("links %+v", o)
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Package gofabric binds the controller page family to go-fabric's
// controller: [ControllerOf] is a [fabricui.ControllerSource] over a
// *controller.Controller, the one place in this module that knows the
// controller facade. Beside the facade every package may import, the
// import guard (internal/arch, its adapter list) allows it exactly: the
// controller facade controller, controller/client,
// controller/commissioner and controller/softwareupdate, the network
// graph controller/topology, the link operation controller/link, the
// diagnostic shapes diag, the DNS-SD identifiers client/discovery, the Thread
// dataset codec thread, and the generated cluster definitions it encodes ACL
// and Binding entries with (cluster/spec and its accesscontrol,
// basicinformation, binding, icdmanagement and operationalcredentials). A host
// passes it in
// fabricui.Options.Controller:
//
//	ctrl, err := controller.New(ctx, cfg)
//	svc := topology.New(ctrl, topology.Config{Clock: cfg.Clock})
//	hooks := gofabric.NewHooks()
//	src := gofabric.ControllerOf(ctrl, gofabric.ControllerOptions{Hooks: hooks, Credentials: store, Topology: svc})
//	mux.Handle("/", fabricui.Handler(fabricui.Options{Node: n, Controller: src}))
//	// … on shutdown: svc.Close() and hooks.Close() (or src.Close()
//	// without hooks) before ctrl.Close(ctx)
//
// The facade calls are those go-fabric-server's controllerapi makes per
// WebSocket command (cmd_node.go, cmd_commission.go, cmd_interact.go,
// cmd_acl.go, cmd_icd.go at v0.3.2), made once here.
package gofabric

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"thingfabric.dev/go-fabric/client/discovery"
	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/controller/commissioner"
	"thingfabric.dev/go-fabric/controller/softwareupdate"
	"thingfabric.dev/go-fabric/controller/topology"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
	"thingfabric.dev/go-fabric/thread"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// Credentials is the host's credential store as a commissioning reads it:
// the routes' [fabricui.CredentialStore] and the secrets a pairing that
// names a credential needs. *fabricui.MemoryCredentials satisfies it.
// WiFi and Thread run under the pairing's context, cancellation included:
// a store that reads with I/O ends its read with the pairing.
type Credentials interface {
	fabricui.CredentialStore
	WiFi(ctx context.Context, id string) (ssid, passphrase string, ok bool)
	Thread(ctx context.Context, id string) (dataset []byte, ok bool)
}

// ControllerOptions configure [ControllerOf].
type ControllerOptions struct {
	// Hooks deliver the nodes' transitions to the controller stream;
	// ControllerOf registers them on the controller's registry. Nil leaves the stream with the handler's own
	// events (commissioning progress) and the update events the source
	// observes on the controller's update manager; the host then closes
	// the source itself ([Source.Close]), which Hooks.Close does
	// otherwise.
	Hooks *Hooks
	// Credentials is the host's Wi-Fi and Thread credential store; nil
	// serves none (the credential routes answer 503).
	Credentials Credentials
	// Pair is the template of every commissioning: the attestation
	// policy, the default subscription, the BLE central. The network a
	// request names is set on a copy.
	Pair controller.PairOptions
	// Logger receives the adapter's logs; nil is slog.Default(). Nothing
	// it logs carries a passcode or a credential.
	Logger *slog.Logger
	// Topology is the host's network graph of the controller's nodes,
	// which GET /controller/topology serves and whose changes reach the
	// stream as topology_changed. It is the host's: built with
	// topology.New after controller.New, and closed by the host on
	// shutdown. Nil serves no graph (the route answers 501).
	Topology *topology.Service
	// OnboardingCodes serves the onboarding inventory (contract 0.13.0):
	// GET /controller/inventory hands out the onboarding codes
	// go-fabric keeps (controller.Config.KeepOnboardingCodes) or a user
	// attached, and PUT and DELETE /controller/nodes/{id}/onboarding-code
	// attach and remove one. A code is a setup passcode: set it only
	// behind an access control fit for an export of the fabric's keys.
	// The handler serves the routes only with fabricui.Options.Admin;
	// false (the default) answers them 501.
	OnboardingCodes bool
	// Images is the controller's update image store: the same store the
	// host passes as controller.OTAConfig.Images. GET
	// /controller/updates/images lists what it holds (contract 0.19.0,
	// softwareupdate.Images.Find); the list is read-only. Nil serves no
	// image list: capabilities.update_images is false and the route
	// answers 501, as it does while the controller runs no update
	// manager.
	Images *softwareupdate.Images
}

// ThreadDatasetName is a Thread operational dataset's network name, read with
// go-fabric's thread decoder; a dataset that does not decode wraps
// fabricui.ErrInvalidCredential. It is the threadName of
// fabricui.NewMemoryCredentials for a store that checks what it keeps.
func ThreadDatasetName(dataset []byte) (string, error) {
	ds, err := thread.DecodeDataset(dataset)
	if err != nil {
		return "", fmt.Errorf("%w: %w", fabricui.ErrInvalidCredential, err)
	}
	if ds.NetworkName == nil || *ds.NetworkName == "" {
		return "", fmt.Errorf("%w: the dataset names no network", fabricui.ErrInvalidCredential)
	}
	return *ds.NetworkName, nil
}

// Source is the controller family's source over a controller, with what
// ends the work it runs beside the requests.
type Source interface {
	fabricui.ControllerSource
	// Close releases the source's subscriptions to the topology service
	// and the update manager, cancels a running label push and waits for
	// it. [Hooks.Close] calls it; a host without hooks calls it before it
	// closes the controller. It is idempotent.
	Close()
}

// ControllerOf is the controller family's source over ctrl.
func ControllerOf(ctrl *controller.Controller, opts ControllerOptions) Source {
	s := &source{ctrl: ctrl, opts: opts, events: fabricui.NewEvents(), log: opts.Logger, now: time.Now}
	s.ctx, s.cancel = context.WithCancel(context.Background())
	s.push = s.pushLabelTo
	if s.log == nil {
		s.log = slog.Default()
	}
	if opts.Topology != nil {
		s.watchTopology(opts.Topology)
	}
	if m := ctrl.SoftwareUpdates(); m != nil {
		s.watchUpdates(m)
	}
	if opts.Hooks != nil {
		opts.Hooks.bind(s)
	}
	return s
}

// source is the adapter.
type source struct {
	ctrl   *controller.Controller
	opts   ControllerOptions
	events *fabricui.Events
	log    *slog.Logger

	// mu guards discovered and discoveredAt: the devices the last
	// discovery answered, by instance name, for CommissionDiscovered, and
	// when it answered. now is the clock; a test sets it.
	mu           sync.Mutex
	discovered   map[string]client.Device
	discoveredAt time.Time
	now          func() time.Time

	// topoState holds the subscriptions to opts.Topology and to the
	// controller's update manager, released by Close.
	topoState

	// ctx is the source's life: Close cancels it, and the label push
	// derives from it.
	ctx    context.Context //nolint:containedctx // the source's own lifetime, not a request's
	cancel context.CancelFunc
	// labelMu guards the label push's state: label, the last label set
	// through SetFabricLabel; closed after Close, pushing while the push
	// worker runs, again when a label was set during a push. pushes
	// counts the running worker; Close waits for it.
	labelMu        sync.Mutex
	label          string
	closed         bool
	pushing, again bool
	pushes         sync.WaitGroup
	// push sends label to the nodes; a test replaces it.
	push func(ctx context.Context, label string) error
}

func (s *source) publish(ctx context.Context, e fabricui.ControllerEvent) {
	s.events.Publish(ctx, fabricui.Event{Type: e.Type, Data: e})
}

func (s *source) Fabric() fabricui.ControllerFabric {
	f := s.ctrl.Fabric()
	if f == nil {
		return fabricui.ControllerFabric{}
	}
	out := fabricui.ControllerFabric{
		FabricID: f.FabricID, FabricIndex: f.FabricIndex, NodeID: f.RootNodeID,
		VendorID: f.RootVendorID, Label: f.CurrentLabel(),
	}
	if f.Identity != nil {
		id := f.Identity.CompressedFabricID
		out.CompressedFabricID = beUint64(id[:])
	}
	return out
}

func beUint64(b []byte) uint64 {
	var v uint64
	for _, x := range b {
		v = v<<8 | uint64(x)
	}
	return v
}

func (s *source) Capabilities() fabricui.ControllerCapabilities {
	return fabricui.ControllerCapabilities{
		BLE: s.opts.Pair.BLE != nil, Diagnostics: true, OnboardingCodes: s.opts.OnboardingCodes,
		UpdateImages: s.opts.Images != nil && s.ctrl.SoftwareUpdates() != nil,
	}
}

// nodeOf wraps a commissioned node; false while it has no peer address.
func (s *source) nodeOf(n *client.Node) (*node, bool) {
	if n == nil {
		return nil, false
	}
	addr, ok := n.PeerAddress()
	if !ok {
		return nil, false
	}
	return &node{s: s, n: n, id: addr.NodeID}, true
}

func (s *source) Nodes() []fabricui.ControllerNode {
	var nodes []*node
	reg := s.ctrl.Registry()
	if reg == nil {
		return []fabricui.ControllerNode{}
	}
	for _, n := range reg.Commissioned() {
		if w, ok := s.nodeOf(n); ok {
			nodes = append(nodes, w)
		}
	}
	slices.SortFunc(nodes, func(a, b *node) int {
		switch {
		case a.id < b.id:
			return -1
		case a.id > b.id:
			return 1
		}
		return 0
	})
	out := make([]fabricui.ControllerNode, 0, len(nodes))
	for _, n := range nodes {
		out = append(out, n)
	}
	return out
}

// lookup is the commissioned node with the id — go-fabric-server's
// Server.node (controllerapi/cmd_node.go:24-35 at v0.3.2).
func (s *source) lookup(id datatype.NodeID) (*node, bool) {
	return s.nodeOf(commissioned(s.ctrl, id))
}

func (s *source) Node(id datatype.NodeID) (fabricui.ControllerNode, bool) {
	n, ok := s.lookup(id)
	if !ok {
		return nil, false
	}
	return n, true
}

// networkOf is the network a commissioning provisions, from the stored
// credentials the request names.
func (s *source) networkOf(ctx context.Context, o fabricui.PairOptions) (*commissioner.WiFiNetwork, *commissioner.ThreadNetwork, error) {
	if o.WiFiID == "" && o.ThreadID == "" {
		return nil, nil, nil
	}
	if s.opts.Credentials == nil {
		return nil, nil, fmt.Errorf("%w: the host stores no credentials", fabricui.ErrInvalidArgument)
	}
	var wifi *commissioner.WiFiNetwork
	var th *commissioner.ThreadNetwork
	if o.WiFiID != "" {
		ssid, pass, ok := s.opts.Credentials.WiFi(ctx, o.WiFiID)
		if !ok {
			return nil, nil, fmt.Errorf("%w: wifi %q", fabricui.ErrUnknownCredential, o.WiFiID)
		}
		wifi = &commissioner.WiFiNetwork{SSID: ssid, Credentials: pass}
	}
	if o.ThreadID != "" {
		ds, ok := s.opts.Credentials.Thread(ctx, o.ThreadID)
		if !ok {
			return nil, nil, fmt.Errorf("%w: thread %q", fabricui.ErrUnknownCredential, o.ThreadID)
		}
		th = &commissioner.ThreadNetwork{OperationalDataset: ds}
	}
	return wifi, th, nil
}

// capabilityBLE is the BLE bit of a QR payload's discovery capabilities
// (controller.PairingCode.Capabilities).
const capabilityBLE = 1 << 1

// bleFor is a commissioning's BLE decision from the host-side inputs: a
// central, the code's discovery capabilities (a manual code names none and
// allows every transport; a QR code allows BLE with bit 1, go-fabric
// client/discovery/session.go:73-93 at v0.18.0), network_only and a named
// credential — go-fabric refuses BLE without a network
// (controller/controller.go:674-676 at v0.18.0). The switch is the reasons'
// precedence: the operator's network_only before the device's code before the
// missing network.
func bleFor(central bool, pc controller.PairingCode, networkOnly, network bool) fabricui.BLEDecision {
	switch {
	case !central:
		return fabricui.BLEDecision{Reason: fabricui.BLESkipNoCentral}
	case networkOnly:
		return fabricui.BLEDecision{Reason: fabricui.BLESkipNetworkOnly}
	case !pc.Manual && pc.Capabilities&capabilityBLE == 0:
		return fabricui.BLEDecision{Reason: fabricui.BLESkipCode}
	case !network:
		return fabricui.BLEDecision{Reason: fabricui.BLESkipNoNetwork}
	default:
		return fabricui.BLEDecision{Used: true}
	}
}

// Pair pairs the device code names — controller.Controller.Pair with
// controller.ByCode, over BLE when
// bleFor says so: the template has a central, the request does not rule it
// out, the code allows it and a named credential puts the device on its
// network, the four inputs go-fabric-server's commission_with_code decides on
// (controllerapi/cmd_commission.go:132-135 at main b947c93). The decision is
// stated, never silent: through PairOptions.Transport always, and as the log
// line fabricui.pair.ble_skipped with its reason when a central is not used.
func (s *source) Pair(ctx context.Context, code string, o fabricui.PairOptions) (fabricui.ControllerNode, error) {
	pc, err := controller.ParsePairingCode(code)
	if err != nil {
		return nil, fmt.Errorf("%w: not a QR payload or a manual pairing code", fabricui.ErrInvalidArgument)
	}
	wifi, th, err := s.networkOf(ctx, o)
	if err != nil {
		return nil, err
	}
	d := bleFor(s.opts.Pair.BLE != nil, pc, o.NetworkOnly, wifi != nil || th != nil)
	opts := s.opts.Pair
	opts.BLE, opts.WiFi, opts.Thread = nil, wifi, th
	opts.CommissionTimeout = commissionBound(o.CommissionTimeout, opts.CommissionTimeout)
	if d.Used {
		opts.BLE = s.opts.Pair.BLE
	}
	if s.opts.Pair.BLE != nil && !d.Used {
		s.log.Info("fabricui.pair.ble_skipped", slog.String("reason", string(d.Reason)))
	}
	if o.Transport != nil {
		o.Transport(context.WithoutCancel(ctx), d)
	}
	if o.Search != nil {
		o.Search(context.WithoutCancel(ctx), searchBound(opts.SearchTimeout))
	}
	n, err := s.commission(ctx, controller.ByCode(code), opts, o)
	if err != nil {
		return nil, err
	}
	w, ok := s.nodeOf(n)
	if !ok {
		return nil, fmt.Errorf("%w: the commissioned node has no peer address", fabricui.ErrNodeFailed)
	}
	return w, nil
}

// searchBound is how long go-fabric's Pair searches for a code's device with
// the host template's SearchTimeout (controller/pair_race.go:47-50 at v0.52.0).
func searchBound(template time.Duration) time.Duration {
	if template > 0 {
		return template
	}
	return controller.DefaultPairTimeout
}

// commissionBound is the commissioning's bound after the search: the smaller
// of the port's and the host template's when both are set, else the one that
// is; zero for none. The handler's 600 s never lengthens a host's shorter
// bound.
func commissionBound(port, template time.Duration) time.Duration {
	if port > 0 && (template <= 0 || port < template) {
		return port
	}
	return template
}

// progressFor is the commissioning's progress hook: the template's, then
// the port's with the step in the port's shape (go-fabric
// controller.PairOptions.Progress, controller/controller.go:611-618 at
// v0.18.0; the phases commissioner.StepStarted…StepSkipped,
// controller/commissioner/progress.go:15-32 at v0.18.0). The step's error
// stays here: the port's step carries none. Nil when neither is set.
func progressFor(host func(context.Context, controller.PairingStep), port func(context.Context, fabricui.PairingStep)) func(context.Context, controller.PairingStep) {
	if port == nil {
		return host
	}
	return func(ctx context.Context, st controller.PairingStep) {
		if host != nil {
			host(ctx, st)
		}
		port(ctx, fabricui.PairingStep{Number: st.Number, Sub: st.Sub, Name: st.Name, Phase: st.Phase.String()})
	}
}

// stepComplete is go-fabric's step that asks the device to join for good
// (controller/commissioner/flow.go:294 at v0.52.0).
const stepComplete = "GeneralCommissioning.Complete"

// pairing is what one commissioning's steps say about its end.
type pairing struct {
	// asked is set by the Started report of step 20.1, which comes just before
	// the cut-off (controller/commissioner/flow.go:334-338, :1663 at v0.52.0).
	// unanswered is set when the command was sent and failed with anything but
	// the device's refusal.
	asked, unanswered atomic.Bool
	// subscribing is set by step Subscribe 21.1: go-fabric reports it once the
	// commissioning completed and the node starts (commissioner.SubscribeStep).
	subscribing atomic.Bool
}

// follow wraps progress with p's marks and committed.
func (p *pairing) follow(progress func(context.Context, controller.PairingStep), committed func(context.Context)) func(context.Context, controller.PairingStep) {
	return func(ctx context.Context, st controller.PairingStep) {
		switch sub := commissioner.SubscribeStep; {
		case st.Number == sub.Number && st.Sub == sub.Sub && st.Phase == commissioner.StepStarted:
			p.subscribing.Store(true)
		case st.Name == stepComplete && st.Phase == commissioner.StepStarted:
			if !p.asked.Swap(true) && committed != nil {
				committed(ctx)
			}
		case st.Name == stepComplete && st.Phase == commissioner.StepFailed:
			_, refused := errors.AsType[*commissioner.GeneralCommissioningError](st.Err)
			p.unanswered.Store(!refused && !endedBeforeCutOff(st.Err))
		}
		if progress != nil {
			progress(ctx, st)
		}
	}
}

// endedBeforeCutOff reports whether err of step 20.1 is a cancellation or a
// bound that came before CommissioningComplete was sent. From the cut-off on the
// step hears neither: it runs without the caller's cancellation, and the end of
// its own wait is an exchange.PeerUnresponsiveError (controller/commissioner/
// flow.go:401-406, :1663-1664, overdue.go:35-45 at v0.52.0).
func endedBeforeCutOff(err error) bool {
	return errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)
}

// commission runs controller.Controller.Pair on target and settles its end: a
// node whose start failed is commissioned, one whose record the store did not
// take too, with a warning, and a device that did not answer
// CommissioningComplete may be.
func (s *source) commission(ctx context.Context, target controller.PairTarget, opts controller.PairOptions, o fabricui.PairOptions) (*client.Node, error) {
	var p pairing
	opts.Progress = p.follow(progressFor(opts.Progress, o.Progress), o.Committed)
	opts.TermsAndConditions = termsOf(o.TermsAndConditions, opts.TermsAndConditions)
	n, err := s.ctrl.Pair(ctx, target, opts)
	switch {
	case err == nil:
		return n, nil
	case s.commissionedDespite(n, err, &p.subscribing):
		if errors.Is(err, client.ErrNotPersisted) && o.Warning != nil {
			o.Warning(context.WithoutCancel(ctx), fabricui.PairNotSaved)
		}
		return n, nil
	case p.unanswered.Load():
		return nil, withReport(err, fmt.Errorf("%w: %w", fabricui.ErrCommissioningUnconfirmed, err))
	case errors.Is(err, controller.ErrNoDevice) && errors.Is(ctx.Err(), context.Canceled):
		// A cancelled search has found no device.
		return nil, ctx.Err()
	}
	return nil, commissionError(err)
}

// termsOf is the request's Terms and Conditions acknowledgement as
// go-fabric's (controller.PairOptions.TermsAndConditions, controller/
// controller.go:654-663 at v0.19.1; commissioner.Options.TermsAndConditions,
// controller/commissioner/commissioner.go:154-167 at v0.19.1), else the host
// template's. The host's Edit runs after it, as go-fabric's Pair runs it
// (controller/controller.go:752-768 at v0.19.1): what the host edits stays the
// host's.
func termsOf(tc *fabricui.TermsAcknowledgement, template *commissioner.TermsAndConditionsAcknowledgement) *commissioner.TermsAndConditionsAcknowledgement {
	if tc == nil {
		return template
	}
	return &commissioner.TermsAndConditionsAcknowledgement{Version: tc.Version, Acknowledgements: tc.Acknowledgements}
}

// commissionError maps a commissioning's error to the port's kinds. A
// device that requires terms and conditions is the port's
// *ErrTermsRequired with its version and deadline
// (commissioner.TermsRequiredError, controller/commissioner/
// errors.go:158-176 at v0.19.1).
//
// controller.ErrConfiguration and controller.ErrClosed are the host's state,
// not the request's fault and no node's answer, so they keep no port kind and
// answer 500 with the cause in the log. A closed controller answers ErrClosed
// on both paths since go-fabric v0.38.0, no longer ErrConfiguration; what
// ErrConfiguration still carries is, on the code path, the host's Pair
// template — its Address beside a used BLE (go-fabric
// controller/pair_target.go:176-178 at v0.50.0) or one without IP or port
// (DeviceAt, controller/controller.go:1713-1720 at v0.50.0). The refusals
// of a controller.Discovered target (controller/pair_target.go:126-141 at
// v0.50.0) do not arrive: CommissionDiscovered clears BLE and
// Address, Discover reports a device only once it has an address
// (client/discovery/session.go:58-65 at v0.18.0), and the handler refuses an
// invalid passcode first. discoverDevices answers the same closed controller
// 500.
//
// The error keeps the id of the diagnostic report go-fabric kept of the
// attempt (a *diagreport.Error in err's chain, go-fabric v0.40.0): the
// mapped error is wrapped in one again, so the handler's problem and the
// failed commissioning_progress carry it as report_id (contract 0.24.0).
func commissionError(err error) error { return withReport(err, commissionKind(err)) }

// withReport is mapped with the report id err carries.
func withReport(err, mapped error) error {
	if id, ok := diagreport.ReportID(err); ok {
		if _, kept := diagreport.ReportID(mapped); !kept {
			return &diagreport.Error{ReportID: id, Err: mapped}
		}
	}
	return mapped
}

// commissionKind is err in the port's kinds.
func commissionKind(err error) error {
	var terms *commissioner.TermsRequiredError
	if errors.As(err, &terms) {
		return &fabricui.ErrTermsRequired{Version: terms.Version, Deadline: terms.Deadline}
	}
	switch {
	case errors.Is(err, client.ErrAlreadyCommissioned):
		return fmt.Errorf("%w: %w", fabricui.ErrAlreadyCommissioned, err)
	case errors.Is(err, commissioner.ErrDeviceAlreadyCommissionedToThisFabric):
		return fmt.Errorf("%w: %w", fabricui.ErrAlreadyOnFabric, err)
	case errors.Is(err, client.ErrFabricOperationInProgress):
		return fmt.Errorf("%w: %w", fabricui.ErrConflict, err)
	case errors.Is(err, controller.ErrPairingCode):
		return fmt.Errorf("%w: %w", fabricui.ErrInvalidArgument, err)
	case errors.Is(err, controller.ErrConfiguration), errors.Is(err, controller.ErrClosed):
		return err
	case errors.Is(err, controller.ErrNoDevice):
		return fabricui.ErrNoDevice
	case errors.Is(err, context.Canceled):
		return err
	}
	return fmt.Errorf("%w: %w", fabricui.ErrNodeFailed, err)
}

func identifierOf(f fabricui.DiscoverFilter) (discovery.Identifier, error) {
	switch f.Kind {
	case "", "any":
		return discovery.AnyCommissionable(), nil
	case "long_discriminator":
		if f.Value > 0x0FFF {
			return discovery.Identifier{}, fmt.Errorf("%w: a long discriminator has 12 bits", fabricui.ErrInvalidArgument)
		}
		return discovery.ByLongDiscriminator(uint16(f.Value)), nil
	case "short_discriminator":
		if f.Value > 0x0F {
			return discovery.Identifier{}, fmt.Errorf("%w: a short discriminator has 4 bits", fabricui.ErrInvalidArgument)
		}
		return discovery.ByShortDiscriminator(uint8(f.Value)), nil
	case "vendor":
		if f.Value > 0xFFFF {
			return discovery.Identifier{}, fmt.Errorf("%w: a vendor id has 16 bits", fabricui.ErrInvalidArgument)
		}
		return discovery.ByVendor(datatype.VendorID(f.Value)), nil
	case "device_type":
		return discovery.ByDeviceType(datatype.DeviceTypeID(f.Value)), nil
	}
	return discovery.Identifier{}, fmt.Errorf("%w: filter %q", fabricui.ErrInvalidArgument, f.Kind)
}

// Discover lists the commissionable devices — controller.Controller.Discover,
// as go-fabric-server's discover (controllerapi/cmd_commission.go:335-347 at v0.3.2).
func (s *source) Discover(ctx context.Context, f fabricui.DiscoverFilter, timeout time.Duration) ([]fabricui.Discovered, error) {
	id, err := identifierOf(f)
	if err != nil {
		return nil, err
	}
	found, err := s.ctrl.Discover(ctx, id, timeout)
	if err != nil {
		return nil, err
	}
	s.remember(found)
	out := make([]fabricui.Discovered, 0, len(found))
	for i := range found {
		out = append(out, discoveredOf(&found[i]))
	}
	return out, nil
}

func discoveredOf(d *client.Device) fabricui.Discovered {
	out := fabricui.Discovered{
		InstanceName: d.InstanceID, Hostname: d.Hostname, LongDiscriminator: d.D, HasLongDiscriminator: true, CommissioningMode: d.CM,
		Addresses: []string{},
	}
	for _, a := range d.Addresses {
		out.Addresses = append(out.Addresses, a.IP.String())
		if out.Port == 0 {
			out.Port = a.Port
		}
	}
	if d.VP != nil {
		vendor, product, _ := cutPlus(*d.VP)
		if v, ok := discovery.ParseTxtDecimal(vendor, 0xFFFF); ok {
			out.VendorID = datatype.VendorID(v) //nolint:gosec // ParseTxtDecimal bounds it by 0xFFFF
		}
		if p, ok := discovery.ParseTxtDecimal(product, 0xFFFF); ok {
			out.ProductID = uint16(p) //nolint:gosec // ParseTxtDecimal bounds it by 0xFFFF
		}
	}
	if d.DT != nil {
		out.DeviceType = *d.DT
	}
	if d.DN != nil {
		out.DeviceName = *d.DN
	}
	if d.PH != nil {
		out.PairingHint = *d.PH
	}
	if d.PI != nil {
		out.PairingInstruction = *d.PI
	}
	return out
}

func cutPlus(s string) (a, b string, ok bool) {
	for i := range len(s) {
		if s[i] == '+' {
			return s[:i], s[i+1:], true
		}
	}
	return s, "", false
}

// rediscoverWindow is how long CommissionDiscovered searches again for a
// device the adapter no longer holds.
const rediscoverWindow = 5 * time.Second

// discoveredMaxAge is how long a discovery's answers stand in for the
// device: an older one may have moved, so CommissionDiscovered finds it
// again.
const discoveredMaxAge = 2 * time.Minute

// remember replaces the cached devices with a discovery's answers: only
// the last discovery's are kept, so anything on the network that
// advertises does not grow the cache.
func (s *source) remember(found []client.Device) {
	m := make(map[string]client.Device, len(found))
	for i := range found {
		m[found[i].InstanceID] = found[i]
	}
	s.mu.Lock()
	s.discovered, s.discoveredAt = m, s.now()
	s.mu.Unlock()
}

// cached is the device the last discovery answered by instance name,
// false when it did not or the answer is older than discoveredMaxAge.
func (s *source) cached(instance string) (client.Device, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, ok := s.discovered[instance]
	if !ok || s.now().Sub(s.discoveredAt) > discoveredMaxAge {
		return client.Device{}, false
	}
	return d, true
}

// forget drops a commissioned device from the cache.
func (s *source) forget(instance string) {
	s.mu.Lock()
	delete(s.discovered, instance)
	s.mu.Unlock()
}

// CommissionDiscovered commissions a discovered device with its passcode
// through controller.Controller.Pair with controller.Discovered, the target
// for a device a discovery found (go-fabric#553,
// controller/pair_target.go:108-146 at v0.50.0): the template's attestation policy, its zero value
// rejecting, the pairing trace in DiagnosticEvents and pair.failures
// (go-fabric-ui#81). The BLE decision does not apply — the device came
// from a DNS-SD discovery and is reached at its addresses — so it reports
// no PairOptions.Transport, and the template's BLE and Address are not
// handed on.
func (s *source) CommissionDiscovered(ctx context.Context, d fabricui.Discovered, passcode uint32, o fabricui.PairOptions) (fabricui.ControllerNode, error) {
	dev, ok := s.cached(d.InstanceName)
	if !ok {
		if !d.HasLongDiscriminator {
			return nil, fabricui.ErrNoDevice
		}
		found, err := s.ctrl.Discover(ctx, discovery.ByLongDiscriminator(d.LongDiscriminator), rediscoverWindow)
		if err != nil {
			return nil, commissionError(err)
		}
		i := slices.IndexFunc(found, func(f client.Device) bool { return d.InstanceName == "" || f.InstanceID == d.InstanceName })
		if i < 0 {
			return nil, fabricui.ErrNoDevice
		}
		dev = found[i]
	}
	wifi, th, err := s.networkOf(ctx, o)
	if err != nil {
		return nil, err
	}
	opts := s.opts.Pair
	opts.BLE, opts.Address, opts.WiFi, opts.Thread = nil, nil, wifi, th
	opts.CommissionTimeout = commissionBound(o.CommissionTimeout, opts.CommissionTimeout)
	n, err := s.commission(ctx, controller.Discovered(dev, passcode), opts, o)
	if err != nil {
		return nil, err
	}
	s.forget(d.InstanceName)
	w, ok := s.nodeOf(n)
	if !ok {
		return nil, fmt.Errorf("%w: the commissioned node has no peer address", fabricui.ErrNodeFailed)
	}
	return w, nil
}

// Decommission removes our fabric from the node — client.Registry.Decommission
// (go-fabric-server's remove_node, controllerapi/cmd_node.go:81-94 at v0.3.2).
func (s *source) Decommission(ctx context.Context, id datatype.NodeID) error {
	n, ok := s.lookup(id)
	if !ok {
		return fabricui.ErrNodeNotFound
	}
	reg := s.ctrl.Registry()
	if reg == nil {
		return fabricui.ErrNodeNotFound
	}
	err := reg.Decommission(unheld(ctx), n.n)
	if _, ok := errors.AsType[*client.ICDPeerAsleepError](err); ok {
		return n.error(ctx, err)
	}
	return decommissionError(err)
}

// Forget drops a node here — client.Registry.Forget, which does not reach the
// device. go-fabric forgets any node; the port keeps it to those whose
// decommissioning was interrupted and to what the user confirmed.
func (s *source) Forget(ctx context.Context, id datatype.NodeID, o fabricui.ForgetOptions) error {
	n, ok := s.lookup(id)
	if !ok {
		return fabricui.ErrNodeNotFound
	}
	if !o.WithoutDevice && !n.n.DecommissionUnfinished() {
		return fmt.Errorf("%w: the node's decommissioning was not interrupted", fabricui.ErrConflict)
	}
	reg := s.ctrl.Registry()
	if reg == nil {
		return fabricui.ErrNodeNotFound
	}
	return registryError(reg.Forget(ctx, n.n))
}

// registryError maps an error of a registry call that reaches no node: a
// conflict for an operation under way, any other the controller's own (500).
func registryError(err error) error {
	if errors.Is(err, client.ErrFabricOperationInProgress) {
		return fmt.Errorf("%w: %w", fabricui.ErrConflict, err)
	}
	return err
}

// decommissionError is nodeError, but for a removal the controller's store
// did not take: that is the controller's failure, no node's (500).
func decommissionError(err error) error {
	if errors.Is(err, client.ErrNotPersisted) {
		return err
	}
	return nodeError(err)
}

// labelPushTimeout bounds the background push of a new fabric label to
// the connected nodes.
const labelPushTimeout = 2 * time.Minute

// SetFabricLabel sets the fabric's label at once and pushes it to the
// connected nodes in the background (client.Registry.SetFabricLabel), as
// go-fabric-server's set_default_fabric_label answers before the push
// (controllerapi/cmd_server.go:217-286 at v0.3.2).
func (s *source) SetFabricLabel(ctx context.Context, label string) error {
	f := s.ctrl.Fabric()
	if f == nil {
		// The controller's state, not a node's failure: 500.
		return errors.New("the controller has no fabric")
	}
	// The fabric's label and the label the worker pushes change together:
	// a push of an older label sets the fabric's label back to it
	// (client.Registry.SetFabricLabel sets it on the fabrics), so the
	// worker pushes this label, never the fabric's label as it read it.
	s.labelMu.Lock()
	if err := f.SetLabel(ctx, label); err != nil {
		s.labelMu.Unlock()
		if errors.Is(err, commissioner.ErrLabel) {
			return fmt.Errorf("%w: %w", fabricui.ErrInvalidArgument, err)
		}
		return err
	}
	s.label = label
	s.labelMu.Unlock()
	s.pushLabel() //nolint:contextcheck // the push outlives the request by design
	return nil
}

// pushLabel starts the label push worker, or asks the running one for
// another round. The push outlives the request on purpose: the answer
// does not wait. One worker at a time sends the label as it stands when
// a round starts, so the pushes end at the last label set, never at an
// older one a late goroutine still held.
func (s *source) pushLabel() {
	s.labelMu.Lock()
	defer s.labelMu.Unlock()
	switch {
	case s.closed:
		return
	case s.pushing:
		s.again = true
		return
	}
	s.pushing = true
	s.pushes.Add(1)
	go s.pushRounds() //nolint:contextcheck // the push outlives the request by design
}

// pushRounds is the worker: a round per label set while it runs, each
// bounded by labelPushTimeout and cancelled by Close.
func (s *source) pushRounds() {
	defer s.pushes.Done()
	for {
		s.labelMu.Lock()
		s.again = false
		label := s.label
		s.labelMu.Unlock()
		ctx, cancel := context.WithTimeout(s.ctx, labelPushTimeout)
		if err := s.push(ctx, label); err != nil {
			s.log.Warn("fabricui.gofabric.label_push_failed", slog.String("error", err.Error()))
		}
		cancel()
		s.labelMu.Lock()
		if !s.again || s.closed {
			s.pushing = false
			s.labelMu.Unlock()
			return
		}
		s.labelMu.Unlock()
	}
}

// pushLabelTo sends label to the connected nodes
// (client.Registry.SetFabricLabel, which sets it on the fabrics again).
// A round pushes the last label set when it starts, and a label set
// during it asks for another round, so the last round leaves the last
// label on the fabric and nothing older returns.
func (s *source) pushLabelTo(ctx context.Context, label string) error {
	reg := s.ctrl.Registry()
	if reg == nil {
		return nil
	}
	return reg.SetFabricLabel(ctx, label)
}

// Close implements [Source].
func (s *source) Close() {
	s.labelMu.Lock()
	s.closed = true
	s.labelMu.Unlock()
	if s.cancel != nil {
		s.cancel()
	}
	s.pushes.Wait()
	s.closeTopology()
}

func (s *source) Credentials() fabricui.CredentialStore {
	if s.opts.Credentials == nil {
		return nil
	}
	return s.opts.Credentials
}

func (s *source) SoftwareUpdates() fabricui.SoftwareUpdateSource {
	m := s.ctrl.SoftwareUpdates()
	if m == nil {
		return nil
	}
	return newUpdates(s, m)
}

func (s *source) Observe(fn func(ctx context.Context, e fabricui.ControllerEvent)) (unsubscribe func()) {
	return s.events.Subscribe(func(ctx context.Context, e fabricui.Event) {
		if ce, ok := e.Data.(fabricui.ControllerEvent); ok {
			fn(ctx, ce)
		}
	})
}

// nodeError maps an interaction's error to the port's kinds: a value
// that does not fit its type is an invalid argument, an ICD refusal over
// other administrators its own conflict (fabricui.ErrICDMultiAdmin), the
// client's other refusals a conflict, anything else the node's failure.
func nodeError(err error) error {
	if _, ok := errors.AsType[*client.ICDMultiAdminError](err); ok {
		// Before ErrICDOperation, which go-fabric's error also matches.
		return fmt.Errorf("%w: %w", fabricui.ErrICDMultiAdmin, err)
	}
	switch {
	case err == nil:
		return nil
	case errors.Is(err, client.ErrJSONValue), errors.Is(err, client.ErrRequestTooLarge), errors.Is(err, client.ErrMalformedRequest):
		// A value that does not fit, or a request go-fabric refuses before it
		// sends anything (too large for one message where it must fit,
		// malformed): the request's error, not the node's.
		return fmt.Errorf("%w: %w", fabricui.ErrInvalidArgument, err)
	case errors.Is(err, context.Canceled):
		return err
	case errors.Is(err, client.ErrICDOperation), errors.Is(err, client.ErrDisabled), errors.Is(err, client.ErrFabricOperationInProgress):
		// The client's own state refuses the call before the node is asked: a
		// conflict, not the node's failure.
		return fmt.Errorf("%w: %w", fabricui.ErrConflict, err)
	}
	return fmt.Errorf("%w: %w", fabricui.ErrNodeFailed, err)
}

// commissionedDespite reports a commissioning that happened although it
// returned err: go-fabric returns the node with the error of its start after
// CommissioningComplete (the Subscribe step, already reported as failed
// through the progress hook), and the node stays commissioned
// (controller/client/fabricops.go:229-235 at v0.22.2). The commissioning is
// answered as done and the failed start is logged. started is this call's mark
// of step Subscribe 21.1 ([pairing]): a node commissioned before the call
// is returned with its refusal too (ErrAlreadyCommissioned), and that call
// commissioned nothing.
func (s *source) commissionedDespite(n *client.Node, err error, started *atomic.Bool) bool {
	if !started.Load() || n == nil || !n.IsCommissioned() {
		return false
	}
	s.log.Warn("fabricui.pair.start_failed", slog.String("node", n.ID()), slog.String("error", err.Error()))
	return true
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matter.js, Copyright 2022-2026 Matter.js Authors, Apache-2.0. Portions derived from matterjs-server, Copyright 2025-2026 Open Home Foundation, Apache-2.0.

package fabricui

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/contract"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
)

// MemoryCredentials is an in-memory [CredentialStore]: a host without a
// store of its own, the in-memory controller and the tests use it. WiFi
// and Thread hand a stored secret to the commissioning that names it; no
// route reads them.
type MemoryCredentials struct {
	mu         sync.Mutex
	threadName func([]byte) (string, error)
	wifi       map[string]wifiCredential
	thread     map[string]threadCredential
	// defaults are the entries MarkDefault flagged, by kind and id.
	defaults map[Credential]bool
	// identities are what MarkDataset stated, by id; doubt is DoubtThread's.
	identities map[string]ThreadDatasetIdentity
	doubt      func(id string, dataset []byte) string
}

type wifiCredential struct{ ssid, passphrase string }

type threadCredential struct {
	name    string
	dataset []byte
}

// NewMemoryCredentials returns an empty store. threadName reads a Thread
// dataset's network name and refuses a dataset no device could join
// (gofabric.ThreadDatasetName, over go-fabric's thread); nil
// names a dataset by its id and accepts any non-empty one.
func NewMemoryCredentials(threadName func(dataset []byte) (string, error)) *MemoryCredentials {
	return &MemoryCredentials{threadName: threadName, wifi: map[string]wifiCredential{}, thread: map[string]threadCredential{}, defaults: map[Credential]bool{}, identities: map[string]ThreadDatasetIdentity{}}
}

// MarkDefault flags the entry kind and id as the host's default, the
// Credential.Default List reports while the entry is stored: a test seam
// for a host's own default (contract 0.7.1, Credential.default).
func (m *MemoryCredentials) MarkDefault(kind CredentialKind, id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.defaults[Credential{Kind: kind, ID: id}] = true
}

// MarkDataset states what the Thread dataset id says about its network, the
// Credential.Dataset List reports while the entry is stored, until SetThread
// replaces it (contract 0.28.0): the store reads no dataset itself.
func (m *MemoryCredentials) MarkDataset(id string, d ThreadDatasetIdentity) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.identities[id] = d
}

// DoubtThread sets what SetThread asks for its warning, "" for none (contract
// 0.28.0): a test seam for a host that knows a newer dataset.
func (m *MemoryCredentials) DoubtThread(fn func(id string, dataset []byte) string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.doubt = fn
}

// List implements [CredentialStore]: Wi-Fi first, each kind by id.
func (m *MemoryCredentials) List(context.Context) ([]Credential, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]Credential, 0, len(m.wifi)+len(m.thread))
	for _, id := range slices.Sorted(maps.Keys(m.wifi)) {
		out = append(out, Credential{Kind: CredentialWiFi, ID: id, Name: m.wifi[id].ssid, Default: m.defaults[Credential{Kind: CredentialWiFi, ID: id}]})
	}
	for _, id := range slices.Sorted(maps.Keys(m.thread)) {
		c := Credential{Kind: CredentialThread, ID: id, Name: m.thread[id].name, Default: m.defaults[Credential{Kind: CredentialThread, ID: id}]}
		if d, ok := m.identities[id]; ok {
			c.Dataset = &d
		}
		out = append(out, c)
	}
	return out, nil
}

// SetWiFi implements [CredentialStore].
func (m *MemoryCredentials) SetWiFi(_ context.Context, id, ssid, passphrase string) error {
	if id == "" || ssid == "" {
		return fmt.Errorf("%w: a Wi-Fi credential needs an id and an SSID", ErrInvalidCredential)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.wifi[id] = wifiCredential{ssid: ssid, passphrase: passphrase}
	return nil
}

// SetThread implements [CredentialStore].
func (m *MemoryCredentials) SetThread(_ context.Context, id string, dataset []byte) (warning string, err error) {
	if id == "" || len(dataset) == 0 {
		return "", fmt.Errorf("%w: a Thread dataset needs an id and a dataset", ErrInvalidCredential)
	}
	name := id
	if m.threadName != nil {
		n, err := m.threadName(dataset)
		if err != nil {
			return "", err
		}
		name = n
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.thread[id] = threadCredential{name: name, dataset: slices.Clone(dataset)}
	delete(m.identities, id)
	if m.doubt != nil {
		warning = m.doubt(id, slices.Clone(dataset))
	}
	return warning, nil
}

// Remove implements [CredentialStore].
func (m *MemoryCredentials) Remove(_ context.Context, kind CredentialKind, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch kind {
	case CredentialWiFi:
		if _, ok := m.wifi[id]; ok {
			delete(m.wifi, id)
			return nil
		}
	case CredentialThread:
		if _, ok := m.thread[id]; ok {
			delete(m.thread, id)
			delete(m.identities, id)
			return nil
		}
	}
	return fmt.Errorf("%w: %s %q", ErrUnknownCredential, kind, id)
}

// WiFi is the stored Wi-Fi credential id names, for a commissioning.
func (m *MemoryCredentials) WiFi(_ context.Context, id string) (ssid, passphrase string, ok bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	c, ok := m.wifi[id]
	return c.ssid, c.passphrase, ok
}

// Thread is the stored Thread dataset id names, for a commissioning.
func (m *MemoryCredentials) Thread(_ context.Context, id string) (dataset []byte, ok bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	c, ok := m.thread[id]
	return slices.Clone(c.dataset), ok
}

// The in-memory controller's fixed values. The codes are those of the test
// device in connectedhomeip's chip-tool guide: passcode 20202021,
// discriminator 3840 and the codes for them
// (docs/development_controllers/chip-tool/chip_tool_guide.md:256-257, :398 and
// :898 at 043d5633).
const (
	memoryPasscode   = 20202021
	memoryManualCode = "34970112332"
	memoryQRCode     = "MT:Y.K9042C00KA0648G00"
	memoryInstance   = "1A2B3C4D5E6F7788"
	memoryLongDisc   = 3840
)

// memoryTime is the in-memory controller's clock: every time it reports
// is relative to it, so recorded answers stay the same.
var memoryTime = time.Date(2026, 10, 20, 8, 0, 0, 0, time.UTC)

// MemoryController is an in-memory [ControllerSource]: two commissioned
// nodes — a light on Wi-Fi with a pending update and a Binding cluster,
// and a sleepy ICD contact sensor on Thread — one commissionable device a
// discovery finds, a credential store with the Thread entry mesh as its
// default, and an update queue. A
// commissioning reports the steps Discovery 2.1, PASE 2.2 and Subscribe
// 21.1 through PairOptions.Progress, the names go-fabric gives the steps
// around matter.js's flow (controller/controller.go:623-631 at v0.18.0);
// a check and a consent emit update events of the kinds check_finished
// and consent_changed. The handler
// tests record the contract's fixtures from it; a host shows the pages
// with it before it has a controller. It is safe for concurrent use.
type MemoryController struct {
	// Topology is the graph NetworkTopology serves; nil answers
	// ErrNotImplemented (GET /controller/topology: 501). Set it before
	// the handler serves.
	Topology *NetworkTopology
	// BLE stands for a Bluetooth LE central: Capabilities reports it, and
	// Pair reports through PairOptions.Transport that it is used when the
	// request names a credential and network_only is off (contract
	// 0.7.1). Set it before the handler serves.
	BLE bool
	// Terms, when set, is the commissionable device's terms requirement:
	// a commissioning without an acknowledgement of Terms.Version or later
	// fails with it after PASE (contract 0.8.0, terms_required), and the
	// device stays commissionable. Set it before the handler serves.
	Terms *ErrTermsRequired
	// NoDiagnostics stands for a source that serves no diagnostics
	// (contract 0.9.0): Diagnostics reports false, the three diagnostic
	// routes answer 501 and capabilities.diagnostics is false. Set it
	// before the handler serves.
	NoDiagnostics bool
	// FabricLabelPinned stands for a host that pins the fabric label:
	// SetFabricLabel refuses with ErrConflict (contract 0.15.0).
	FabricLabelPinned bool
	// NoOnboardingCodes stands for a source that serves no onboarding
	// inventory (contract 0.13.0): capabilities.onboarding_codes is false
	// and the three routes answer 501. Set it before the handler serves.
	NoOnboardingCodes bool
	// NoUpdateImages stands for a source that serves no stored update
	// images (contract 0.19.0): capabilities.update_images is false and
	// GET /controller/updates/images answers 501. Set it before the
	// handler serves.
	NoUpdateImages bool
	// OnboardingMismatch, when set, is what the next SetOnboardingCode answers
	// (once) instead of storing: a test seam for go-fabric's identity checks,
	// which the in-memory controller does not run. Set it before the handler
	// serves, or between requests — never while a request may run, since the
	// field is not guarded.
	OnboardingMismatch *OnboardingMismatch
	// NoDiagnosticReports stands for a source that keeps no diagnostic
	// reports (contract 0.24.0): DiagnosticReports is nil,
	// capabilities.diagnostic_reports false and the report routes answer
	// 501. Set it before the handler serves.
	NoDiagnosticReports bool
	// NoLinks stands for a source that serves no links (contract 0.28.0):
	// Links is nil, capabilities.links false and the link routes answer 501.
	// Set it before the handler serves.
	NoLinks bool
	// LinkEntries is the number of access-control entries a node allows the
	// fabric, 4 when 0; a negative one stands for nodes that do not report
	// it.
	LinkEntries int
	// LinkWake is how long a sleeping node sleeps on once a link operation
	// waits for it; one longer than the wait fails the operation with
	// ErrLinkNodeAsleep.
	LinkWake time.Duration
	// OnLinkStep, when set, runs before each step of a link operation; its
	// error fails the step: a test seam for a node that refuses.
	OnLinkStep func(ctx context.Context, st LinkStep) error

	mu sync.Mutex
	// linkSources are the source nodes link operations work on; a channel
	// closes when its operation ends.
	linkSources map[datatype.NodeID]chan struct{}
	// reports are the kept diagnostic reports; reportSeq numbers them.
	reports   *MemoryReports
	reportSeq int
	// codes are the kept onboarding codes, by node id.
	codes   map[datatype.NodeID]memoryCode
	fabric  ControllerFabric
	nodes   map[datatype.NodeID]*memoryNode
	creds   *MemoryCredentials
	updates *memoryUpdates
	next    datatype.NodeID
	subs    *Events
	// paired is whether the commissionable device was commissioned.
	paired bool
	// lastPair is the PairOptions of the last commissioning, without its
	// Progress and Transport (the handler tests read it).
	lastPair PairOptions
}

var _ ControllerSource = (*MemoryController)(nil)

// NewMemoryController returns the in-memory controller in its initial
// state.
func NewMemoryController() *MemoryController {
	m := &MemoryController{
		fabric: ControllerFabric{
			FabricID: 0x0000000000000001, CompressedFabricID: 0x87E1B004E235A130, FabricIndex: 1,
			NodeID: 0x000000000001B669, VendorID: 0xFFF1, Label: "fabric-ui",
		},
		nodes: map[datatype.NodeID]*memoryNode{},
		codes: map[datatype.NodeID]memoryCode{},
		creds: NewMemoryCredentials(nil),
		next:  0x13,
		subs:  NewEvents(),
		// The controller's start leaves a clean startup report, as
		// go-fabric's does.
		reports: NewMemoryReports(),
	}
	m.updates = &memoryUpdates{m: m}
	m.reports.Keep(context.Background(), memoryStartupReport(m.reportNumber(), diagreport.TriggerStart))
	_ = m.creds.SetWiFi(context.Background(), "home", "HomeNet", "secret-passphrase")
	_, _ = m.creds.SetThread(context.Background(), "mesh", []byte{0x03, 0x04, 'M', 'e', 's', 'h'})
	m.creds.MarkDataset("mesh", ThreadDatasetIdentity{
		Channel: ptr(uint16(15)), PANID: ptr(uint16(0xBEEF)), ExtPANID: "DEAD00BEEF00CAFE", ActiveTimestamp: ptr(uint64(1_766_500_000 << 16)),
	})
	m.creds.MarkDefault(CredentialThread, "mesh")
	light := newMemoryNode(m, 0x11, memoryLight())
	sensor := newMemoryNode(m, 0x12, memorySensor())
	bridge := newMemoryNode(m, 0x20, memoryBridge())
	m.nodes[light.id], m.nodes[sensor.id], m.nodes[bridge.id] = light, sensor, bridge
	m.updates.queue = []PendingUpdate{{
		NodeID: light.id, VendorID: 0xFFF1, ProductID: 0x8001, TargetSoftwareVersion: 2,
		Status: "queued", ProgressStatus: "WaitForConsent",
	}}
	// The updates the controller keeps from its checks (contract 0.21.0):
	// the light's, and the sensor's, whose product's later check failed.
	m.updates.found = []FoundUpdate{
		{
			AvailableUpdate:     AvailableUpdate{NodeID: sensor.id, VendorID: 0xFFF1, ProductID: 0x8003, SoftwareVersion: 5, SoftwareVersionString: "2.4"},
			NodeSoftwareVersion: 4, CheckedAt: memoryTime.Add(-time.Hour),
			CheckFailedAt: memoryTime, CheckError: "the ledger did not answer",
		},
		{
			AvailableUpdate:     AvailableUpdate{NodeID: light.id, VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 2, SoftwareVersionString: "1.1.0"},
			NodeSoftwareVersion: 1, CheckedAt: memoryTime,
		},
	}
	return m
}

func (m *MemoryController) publish(ctx context.Context, e ControllerEvent) {
	m.subs.Publish(ctx, Event{Type: e.Type, Data: e})
}

// Fabric implements [ControllerSource].
func (m *MemoryController) Fabric() ControllerFabric {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.fabric
}

// Capabilities implements [ControllerSource]: a central when BLE is set.
func (m *MemoryController) Capabilities() ControllerCapabilities {
	return ControllerCapabilities{BLE: m.BLE, Diagnostics: !m.NoDiagnostics, OnboardingCodes: !m.NoOnboardingCodes, UpdateImages: !m.NoUpdateImages}
}

// Nodes implements [ControllerSource].
func (m *MemoryController) Nodes() []ControllerNode {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]ControllerNode, 0, len(m.nodes))
	for _, id := range slices.Sorted(maps.Keys(m.nodes)) {
		out = append(out, m.nodes[id])
	}
	return out
}

// Node implements [ControllerSource].
func (m *MemoryController) Node(id datatype.NodeID) (ControllerNode, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	n, ok := m.nodes[id]
	return n, ok
}

// Pair implements [ControllerSource]: the commissionable device's manual
// or QR code commissions it once; another code that reads as a code finds
// no device; anything else is an invalid code. A code that reads as one
// reports the BLE decision through o.Transport first (memoryBLE).
func (m *MemoryController) Pair(ctx context.Context, code string, o PairOptions) (ControllerNode, error) {
	code = strings.ReplaceAll(strings.TrimSpace(code), "-", "")
	if !strings.HasPrefix(code, "MT:") && !isDigits(code) {
		return nil, fmt.Errorf("%w: not a QR payload or a manual pairing code", ErrInvalidArgument)
	}
	m.record(o)
	if o.Transport != nil {
		o.Transport(context.WithoutCancel(ctx), memoryBLE(m.BLE, o))
	}
	report := progressOf(context.WithoutCancel(ctx), o)
	report(memoryStepDiscovery, "started")
	if code != memoryManualCode && code != memoryQRCode {
		report(memoryStepDiscovery, "failed")
		// The search found no device: a report of the attempt, as
		// go-fabric keeps one (diagreport device-not-found).
		kind := "manual"
		if strings.HasPrefix(code, "MT:") {
			kind = "qr"
		}
		r := memoryPairingReport(m.reportNumber(), kind)
		m.reports.Keep(ctx, r)
		return nil, &diagreport.Error{ReportID: r.ID, Err: ErrNoDevice}
	}
	report(memoryStepDiscovery, "succeeded")
	n, err := m.commission(ctx, o, report)
	if err == nil {
		// Kept as go-fabric's Config.KeepOnboardingCodes keeps it: the
		// device accepted the code's passcode.
		c := memoryCode{manual: memoryManualCode, source: OnboardingPaired, storedAt: memoryTime}
		if code == memoryQRCode {
			c.qr = memoryQRCode
		}
		m.mu.Lock()
		m.codes[n.ID()] = c
		m.mu.Unlock()
	}
	return n, err
}

// The steps a memory commissioning reports: go-fabric's own names before
// and after matter.js's flow (commissioner.StepDiscovery, StepPASE,
// StepSubscribe; controller/commissioner/progress.go:78-80 at v0.18.0).
var (
	memoryStepDiscovery = PairingStep{Number: 2, Sub: 1, Name: "Discovery"}
	memoryStepPASE      = PairingStep{Number: 2, Sub: 2, Name: "PASE"}
	memoryStepSubscribe = PairingStep{Number: 21, Sub: 1, Name: "Subscribe"}
)

// memoryBLE is the in-memory controller's BLE decision from the inputs it
// has: a central, network_only and a named credential, in the
// precedence of the reasons. code_without_ble is the go-fabric adapter's
// alone (gofabric's bleFor), because only go-fabric parses a code's
// discovery capabilities.
func memoryBLE(central bool, o PairOptions) BLEDecision {
	switch {
	case !central:
		return BLEDecision{Reason: BLESkipNoCentral}
	case o.NetworkOnly:
		return BLEDecision{Reason: BLESkipNetworkOnly}
	case o.WiFiID == "" && o.ThreadID == "":
		return BLEDecision{Reason: BLESkipNoNetwork}
	default:
		return BLEDecision{Used: true}
	}
}

// record keeps o as the last commissioning's options.
func (m *MemoryController) record(o PairOptions) {
	o.Progress, o.Transport = nil, nil
	m.mu.Lock()
	m.lastPair = o
	m.mu.Unlock()
}

// progressOf reports a step in a phase through o.Progress, if set.
func progressOf(ctx context.Context, o PairOptions) func(st PairingStep, phase string) {
	return func(st PairingStep, phase string) {
		if o.Progress != nil {
			st.Phase = phase
			o.Progress(ctx, st)
		}
	}
}

func isDigits(s string) bool {
	if len(s) != 11 && len(s) != 21 {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// commission commissions the commissionable device once, reporting PASE
// and Subscribe.
func (m *MemoryController) commission(ctx context.Context, o PairOptions, report func(PairingStep, string)) (ControllerNode, error) {
	m.mu.Lock()
	if m.paired {
		m.mu.Unlock()
		return nil, ErrNoDevice
	}
	if req := m.Terms; req != nil && (o.TermsAndConditions == nil || o.TermsAndConditions.Version < req.Version) {
		m.mu.Unlock()
		report(memoryStepPASE, "started")
		report(memoryStepPASE, "succeeded")
		e := *req
		return nil, &e
	}
	m.paired = true
	for m.nodes[m.next] != nil {
		m.next++
	}
	n := newMemoryNode(m, m.next, memoryPlug())
	m.next++
	m.nodes[n.id] = n
	m.mu.Unlock()
	report(memoryStepPASE, "started")
	report(memoryStepPASE, "succeeded")
	if o.Committed != nil {
		o.Committed(context.WithoutCancel(ctx))
	}
	m.publish(ctx, ControllerEvent{Type: EventNodeAdded, Node: n.id})
	report(memoryStepSubscribe, "started")
	report(memoryStepSubscribe, "succeeded")
	return n, nil
}

// Discover implements [ControllerSource]: the commissionable device,
// until it is commissioned, when the filter selects it.
func (m *MemoryController) Discover(_ context.Context, f DiscoverFilter, _ time.Duration) ([]Discovered, error) {
	m.mu.Lock()
	paired := m.paired
	m.mu.Unlock()
	d := Discovered{
		InstanceName: memoryInstance, Hostname: "plug-1.local.", Addresses: []string{"fd00::12"}, Port: 5540,
		LongDiscriminator: memoryLongDisc, VendorID: 0xFFF1, ProductID: 0x8002, DeviceType: 0x010A,
		DeviceName: "Plug", CommissioningMode: 1, PairingHint: 33,
	}
	if paired {
		return []Discovered{}, nil
	}
	switch f.Kind {
	case "", "any":
	case "long_discriminator":
		if f.Value != uint32(d.LongDiscriminator) {
			return []Discovered{}, nil
		}
	case "short_discriminator":
		if f.Value != uint32(d.LongDiscriminator>>8) {
			return []Discovered{}, nil
		}
	case "vendor":
		if f.Value != uint32(d.VendorID) {
			return []Discovered{}, nil
		}
	case "device_type":
		if f.Value != uint32(d.DeviceType) {
			return []Discovered{}, nil
		}
	default:
		return nil, fmt.Errorf("%w: filter %q", ErrInvalidArgument, f.Kind)
	}
	return []Discovered{d}, nil
}

// CommissionDiscovered implements [ControllerSource].
func (m *MemoryController) CommissionDiscovered(ctx context.Context, d Discovered, passcode uint32, o PairOptions) (ControllerNode, error) {
	m.record(o)
	report := progressOf(context.WithoutCancel(ctx), o)
	if d.InstanceName != memoryInstance {
		return nil, ErrNoDevice
	}
	if passcode != memoryPasscode {
		report(memoryStepPASE, "started")
		report(memoryStepPASE, "failed")
		return nil, fmt.Errorf("%w: PASE failed: the device refused the passcode", ErrNodeFailed)
	}
	return m.commission(ctx, o, report)
}

// Decommission implements [ControllerSource].
func (m *MemoryController) Decommission(ctx context.Context, id datatype.NodeID) error {
	m.mu.Lock()
	if _, ok := m.nodes[id]; !ok {
		m.mu.Unlock()
		return ErrNodeNotFound
	}
	delete(m.nodes, id)
	delete(m.codes, id)
	m.mu.Unlock()
	m.publish(ctx, ControllerEvent{Type: EventNodeRemoved, Node: id})
	return nil
}

// Forget implements [ControllerSource].
func (m *MemoryController) Forget(ctx context.Context, id datatype.NodeID, o ForgetOptions) error {
	n, ok := m.Node(id)
	if !ok {
		return ErrNodeNotFound
	}
	if !o.WithoutDevice && !n.DecommissionUnfinished() {
		return ErrConflict
	}
	return m.Decommission(ctx, id)
}

// memoryCode is a node's kept onboarding code.
type memoryCode struct {
	qr, manual string
	source     OnboardingSource
	checks     OnboardingChecks
	storedAt   time.Time
}

// memoryQRShape is the shape of a QR code's text, as the page's scan
// module accepts it (ui/src/lib/scan/index.ts, isPayload).
var memoryQRShape = regexp.MustCompile(`^MT:[0-9A-Z.-]+$`)

// OnboardingInventory implements [ControllerSource]: every node by id,
// with its kept code.
func (m *MemoryController) OnboardingInventory() []OnboardingEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]OnboardingEntry, 0, len(m.nodes))
	for _, id := range slices.Sorted(maps.Keys(m.nodes)) {
		out = append(out, m.entryLocked(id))
	}
	return out
}

// entryLocked is the node's inventory entry; m.mu is held.
func (m *MemoryController) entryLocked(id datatype.NodeID) OnboardingEntry {
	b := m.nodes[id].Basic()
	e := OnboardingEntry{
		NodeID: id, Label: b.NodeLabel, VendorName: b.VendorName, ProductName: b.ProductName,
		SerialNumber: b.SerialNumber, VendorID: b.VendorID, ProductID: b.ProductID,
		DecommissionUnfinished: m.nodes[id].DecommissionUnfinished(),
	}
	if c, ok := m.codes[id]; ok {
		e.HasCode, e.QRCode, e.ManualCode = true, NewSecretText(c.qr), NewSecretText(c.manual)
		e.Source, e.Checks, e.StoredAt = c.source, c.checks, c.storedAt
	}
	return e
}

// SetOnboardingCode implements [ControllerSource]. It validates the shape
// only — it is the test port, not a second decoder: a text of the QR
// code's shape is a QR code (its manual form the fixed test code), 11 or
// 21 digits after dropping every other character a manual code, anything
// else invalid. A QR code passes all three identity checks, a manual
// code the discriminator's, a 21-digit one also vendor and product.
// OnboardingMismatch, when set, is answered once instead.
func (m *MemoryController) SetOnboardingCode(_ context.Context, id datatype.NodeID, code string) (OnboardingEntry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.nodes[id]; !ok {
		return OnboardingEntry{}, ErrNodeNotFound
	}
	c := memoryCode{source: OnboardingAttached, storedAt: memoryTime}
	text := strings.TrimSpace(code)
	digits := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, text)
	switch {
	case memoryQRShape.MatchString(text):
		c.qr, c.manual = text, memoryManualCode
		c.checks = OnboardingChecks{Vendor: true, Product: true, Discriminator: true}
	case !strings.HasPrefix(text, "MT:") && (len(digits) == 11 || len(digits) == 21):
		c.manual = digits
		c.checks = OnboardingChecks{Discriminator: true, Vendor: len(digits) == 21, Product: len(digits) == 21}
	default:
		return OnboardingEntry{}, &OnboardingInvalid{Reason: "Invalid pairing code"}
	}
	if mm := m.OnboardingMismatch; mm != nil {
		m.OnboardingMismatch = nil
		e := *mm
		return OnboardingEntry{}, &e
	}
	if have, ok := m.codes[id]; ok && have.source == OnboardingPaired && (have.qr == c.qr && c.qr != "" || have.qr == "" && have.manual == c.manual) {
		// The very code the node was paired with stays paired.
		return m.entryLocked(id), nil
	}
	m.codes[id] = c
	return m.entryLocked(id), nil
}

// ClearOnboardingCode implements [ControllerSource].
func (m *MemoryController) ClearOnboardingCode(_ context.Context, id datatype.NodeID) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.nodes[id]; !ok {
		return ErrNodeNotFound
	}
	delete(m.codes, id)
	return nil
}

// SetFabricLabel implements [ControllerSource].
func (m *MemoryController) SetFabricLabel(_ context.Context, label string) error {
	if m.FabricLabelPinned {
		return fmt.Errorf("%w: the fabric label is pinned by the host", ErrConflict)
	}
	m.mu.Lock()
	m.fabric.Label = label
	m.mu.Unlock()
	return nil
}

// Credentials implements [ControllerSource].
func (m *MemoryController) Credentials() CredentialStore { return m.creds }

// SoftwareUpdates implements [ControllerSource].
func (m *MemoryController) SoftwareUpdates() SoftwareUpdateSource { return m.updates }

// Observe implements [ControllerSource].
func (m *MemoryController) Observe(fn func(ctx context.Context, e ControllerEvent)) (unsubscribe func()) {
	return m.subs.Subscribe(func(ctx context.Context, e Event) {
		if ce, ok := e.Data.(ControllerEvent); ok {
			fn(ctx, ce)
		}
	})
}

// NetworkTopology implements [ControllerSource]: the graph in Topology,
// refreshed or not; without one GET /controller/topology answers 501.
func (m *MemoryController) NetworkTopology(context.Context, bool) (NetworkTopology, error) {
	if m.Topology == nil {
		return NetworkTopology{}, ErrNotImplemented
	}
	return *m.Topology, nil
}

// Diagnostics implements [ControllerSource] (contract 0.9.0): one peer
// per commissioned node, by node id; a connected node holds one resumed
// CASE session over UDP, a node waiting for discovery none. The
// controller tracks no session-id occupancy.
func (m *MemoryController) Diagnostics() (ControllerDiagnostics, bool) {
	if m.NoDiagnostics {
		return ControllerDiagnostics{}, false
	}
	m.mu.Lock()
	nodes := make([]*memoryNode, 0, len(m.nodes))
	for _, id := range slices.Sorted(maps.Keys(m.nodes)) {
		nodes = append(nodes, m.nodes[id])
	}
	local, fabric, compressed := m.fabric.NodeID, m.fabric.FabricIndex, m.fabric.CompressedFabricID
	m.mu.Unlock()
	out := ControllerDiagnostics{AsOf: memoryTime}
	for i, n := range nodes {
		p := ControllerPeer{
			FabricIndex: fabric, NodeID: n.id, Registered: true, State: n.ConnectionState(),
			SubscriptionActive: n.SubscriptionActive(), DiscoveredNames: []string{},
		}
		if icd, ok := n.ICD(); ok {
			p.LastCheckInAt, p.NextExpectedCheckIn = icd.LastCheckIn, icd.NextCheckIn
		}
		if p.State == ConnectionConnected {
			id := datatype.SessionID(0x100 + i) //nolint:gosec // a handful of nodes
			rec := n.Record()
			p.OperationalAddress, p.OperationalHost, p.Reachable = rec.Addresses[0], rec.OperationalHost, true
			p.DiscoveredNames = []string{fmt.Sprintf("%016X-%016X", compressed, n.id)}
			p.SessionIDs = []datatype.SessionID{id}
			out.Sessions = append(out.Sessions, ControllerSession{
				ID: id, FabricIndex: fabric, PeerNodeID: n.id, LocalNodeID: local,
				LastPeerActivity: memoryTime.Add(-30 * time.Second), PeerIdle: 30 * time.Second,
				CreatedAt: memoryTime.Add(-10 * time.Minute), Resumed: true, Transport: "udp",
			})
		} else {
			p.TimeOffline = 15 * time.Minute
		}
		out.Peers = append(out.Peers, p)
	}
	return out, true
}

// DiagnoseMDNS implements [ControllerSource]: no_operational_names while a
// commissioned node waits for device discovery, as go-fabric's browse-side
// finding (mdns/diagnose_browse.go at v0.21.0).
func (m *MemoryController) DiagnoseMDNS() []MDNSFinding {
	if m.NoDiagnostics {
		return nil
	}
	m.mu.Lock()
	nodes := slices.Collect(maps.Values(m.nodes))
	m.mu.Unlock()
	for _, n := range nodes {
		if n.ConnectionState() == ConnectionWaitingForDiscovery {
			return []MDNSFinding{{
				Severity: "warning", Code: "no_operational_names",
				Message: fmt.Sprintf("None of the %d commissioned nodes has an operational record in the DNS-SD cache; "+
					"the controller's browse gets no answer on this network.", len(nodes)),
			}}
		}
	}
	return []MDNSFinding{}
}

// DiagnosticEvents implements [ControllerSource]: the sensor's missed
// Check-In and the light's session, newest first as the port says, in
// go-fabric's sentences (controller/diagnostics.go at v0.21.0).
func (m *MemoryController) DiagnosticEvents() []DiagnosticEvent {
	if m.NoDiagnostics {
		return nil
	}
	return []DiagnosticEvent{
		{
			At: memoryTime.Add(-5 * time.Minute), Kind: "icd", Severity: "warning",
			Message: "Node 0000000000000012 missed its expected check-in.",
			Detail:  map[string]string{"node_id": "0000000000000012", "fabric_index": "1"},
		},
		{
			At: memoryTime.Add(-10 * time.Minute), Kind: "session", Severity: "info",
			Message: "A secure session with node 0000000000000011 was established.",
			Detail:  map[string]string{"node_id": "0000000000000011", "fabric_index": "1", "session_id": "256", "transport": "udp", "resumed": "true"},
		},
	}
}

// OnDiagnosticEvent implements [ControllerSource]: the in-memory trace
// does not grow, so fn is never called; nil without diagnostics.
func (m *MemoryController) OnDiagnosticEvent(func(context.Context, DiagnosticEvent)) (unsubscribe func()) {
	if m.NoDiagnostics {
		return nil
	}
	return func() {}
}

// memoryUpdates is the in-memory update queue.
type memoryUpdates struct {
	m     *MemoryController
	queue []PendingUpdate
	// found is what the controller keeps from its checks (Available).
	found []FoundUpdate
}

// Available lists the updates found, not in the handler's order.
func (u *memoryUpdates) Available() []FoundUpdate {
	u.m.mu.Lock()
	defer u.m.mu.Unlock()
	return slices.Clone(u.found)
}

func (u *memoryUpdates) Queue() []PendingUpdate {
	u.m.mu.Lock()
	defer u.m.mu.Unlock()
	return slices.Clone(u.queue)
}

// Images lists the stored images: the light's update, an older one and
// the sensor's, not in the handler's order (contract 0.19.0).
func (u *memoryUpdates) Images(context.Context) ([]StoredImage, error) {
	one := uint32(1)
	return []StoredImage{
		{Filename: "fff1.8003.test.5", VendorID: 0xFFF1, ProductID: 0x8003, SoftwareVersion: 5, SoftwareVersionString: "2.4", Mode: "test", Size: 2048},
		{Filename: "fff1.8001.local.1", VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 1, SoftwareVersionString: "1.0.0", Mode: "local", Size: 1024},
		{
			Filename: "fff1.8001.prod.2", VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 2, SoftwareVersionString: "1.1.0",
			MinApplicable: &one, MaxApplicable: &one, Mode: "prod", Size: 1536000, SpecificationVersion: 0x01040200,
		},
	}, nil
}

// Check finds the light's update and emits check_finished, as go-fabric's
// manager does after a check (softwareupdate.UpdateCheckFinished).
func (u *memoryUpdates) Check(ctx context.Context) ([]AvailableUpdate, error) {
	u.m.publish(ctx, ControllerEvent{Type: EventUpdate, UpdateKind: "check_finished"})
	return []AvailableUpdate{{NodeID: 0x11, VendorID: 0xFFF1, ProductID: 0x8001, SoftwareVersion: 2, SoftwareVersionString: "1.1.0"}}, nil
}

// Consent starts the queued update or queues a new one and emits
// consent_changed with the target version (softwareupdate.
// UpdateConsentChanged). A known node whose vendor or product differs is
// an invalid argument, as the adapter answers go-fabric's
// softwareupdate.ErrMismatch.
func (u *memoryUpdates) Consent(ctx context.Context, node datatype.NodeID, vendorID datatype.VendorID, productID uint16, version uint32) error {
	if n, ok := u.m.Node(node); ok {
		if b := n.Basic(); b.VendorID != vendorID || b.ProductID != productID {
			return fmt.Errorf("%w: node %016X is vendor %#04x, product %#04x", ErrInvalidArgument, node, b.VendorID, b.ProductID)
		}
	}
	u.consent(node, vendorID, productID, version)
	u.m.publish(ctx, ControllerEvent{Type: EventUpdate, Node: node, UpdateKind: "consent_changed", UpdateVersion: &version})
	return nil
}

// Withdraw drops the queued update to version.
func (u *memoryUpdates) Withdraw(ctx context.Context, node datatype.NodeID, version uint32) error {
	u.m.mu.Lock()
	u.queue = slices.DeleteFunc(u.queue, func(p PendingUpdate) bool { return p.NodeID == node && p.TargetSoftwareVersion == version })
	u.m.mu.Unlock()
	u.m.publish(ctx, ControllerEvent{Type: EventUpdate, Node: node, UpdateKind: "consent_changed", UpdateVersion: &version})
	return nil
}

func (u *memoryUpdates) consent(node datatype.NodeID, vendorID datatype.VendorID, productID uint16, version uint32) {
	u.m.mu.Lock()
	defer u.m.mu.Unlock()
	for i, p := range u.queue {
		if p.NodeID == node && p.VendorID == vendorID && p.ProductID == productID && p.TargetSoftwareVersion == version {
			u.queue[i].Status, u.queue[i].ProgressStatus, u.queue[i].ProgressAt = "in_progress", "Querying", memoryTime
			return
		}
	}
	u.queue = append(u.queue, PendingUpdate{NodeID: node, VendorID: vendorID, ProductID: productID, TargetSoftwareVersion: version, Status: "queued"})
}

// memorySpec is what a memory node is made of.
type memorySpec struct {
	basic     NodeBasic
	record    NodeRecord
	props     NodeProperties
	endpoints []NodeEndpoint
	values    map[AttributePath]json.RawMessage
	conn      ConnectionState
	icd       *ICDState
	// tags, conformance and inventory are what EndpointDetail and
	// ClusterDetail serve beyond endpoints and values.
	tags        map[datatype.EndpointNumber][]SemanticTag
	conformance map[datatype.EndpointNumber]Conformance
	inventory   map[memoryClusterKey]memoryCluster
	// events are what Events serves, oldest first.
	events []EventRecord
	// silent are the record's addresses a ping finds not answering.
	silent map[string]bool
}

// memoryClusterKey is one cluster of one endpoint.
type memoryClusterKey struct {
	endpoint datatype.EndpointNumber
	cluster  datatype.ClusterID
}

// memoryCluster is a cluster's inventory beyond its values.
type memoryCluster struct {
	featureMap  uint32
	features    []ClusterFeature
	dataVersion datatype.DataVersion
	// names are the attribute names; an id named here is listed even
	// without a value.
	names     map[datatype.AttributeID]string
	accepted  []ClusterElement
	generated []ClusterElement
}

// memoryNode is one node of the in-memory controller.
type memoryNode struct {
	m    *MemoryController
	id   datatype.NodeID
	mu   sync.Mutex
	spec memorySpec
	// disabled and subscribed are the node's management state.
	disabled, subscribed bool
	// unfinished: a decommissioning of the node was interrupted.
	unfinished bool
}

func newMemoryNode(m *MemoryController, id datatype.NodeID, s memorySpec) *memoryNode {
	s.record.FabricIndex = 1
	for i := range s.endpoints {
		s.endpoints[i].ClientClusters = nonNil(s.endpoints[i].ClientClusters)
	}
	// Every node holds our fabric and the controller's Administer entry.
	s.values[AttributePath{0, clusterOperationalCredentials, attributeCurrentFabricIndex}] = json.RawMessage(`1`)
	s.values[AttributePath{0, clusterOperationalCredentials, attributeFabrics}] = json.RawMessage(fmt.Sprintf(
		`[{"rootPublicKey":"BA==","vendorId":65521,"fabricId":1,"nodeId":%d,"label":"fabric-ui","fabricIndex":1},`+
			`{"rootPublicKey":"BA==","vendorId":4937,"fabricId":2,"nodeId":%d,"label":"Home","fabricIndex":2}]`, id, id+0x1000))
	s.values[AttributePath{0, clusterAccessControl, attributeACL}] = json.RawMessage(
		`[{"privilege":5,"authMode":2,"subjects":[112233],"targets":null,"fabricIndex":1}]`)
	return &memoryNode{m: m, id: id, spec: s, subscribed: s.conn == ConnectionConnected}
}

func memoryLight() memorySpec {
	return memorySpec{
		basic: NodeBasic{VendorID: 0xFFF1, VendorName: "Test Vendor", ProductID: 0x8001, ProductName: "Light", NodeLabel: "Kitchen", SerialNumber: "L-0001", SoftwareVersion: "1.0.0"},
		record: NodeRecord{
			FabricIndexOnPeer: 1, Addresses: []string{"[fd00::11]:5540", "192.168.1.11:5540"}, Hostname: "light-1.local.",
			OperationalHost: "0123456789abcdef.local",
			DiscoveredAt:    memoryTime.Add(-time.Hour), CommissionedAt: memoryTime.Add(-time.Hour),
		},
		silent: map[string]bool{"192.168.1.11:5540": true},
		props:  NodeProperties{SupportsWiFi: true, MainsPowered: true, SpecificationVersion: 0x01060100, DeviceTypes: []datatype.DeviceTypeID{0x0016, 0x0100}},
		endpoints: []NodeEndpoint{
			{Number: 0, DeviceTypes: []NodeDeviceType{{ID: 0x0016, Name: "RootNode", Revision: 4}}, Clusters: []NodeCluster{
				{ID: 0x001D, Name: "Descriptor", Revision: 3},
				{ID: clusterAccessControl, Name: "AccessControl", Revision: 3},
				{ID: 0x0028, Name: "BasicInformation", Revision: 5},
				{ID: clusterOperationalCredentials, Name: "OperationalCredentials", Revision: 2},
			}},
			{Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x0100, Name: "OnOffLight", Revision: 3}}, Clusters: []NodeCluster{
				{ID: 0x0003, Name: "Identify", Revision: 6},
				{ID: 0x0006, Name: "OnOff", Revision: 6, Features: []string{"Lighting"}},
				{ID: clusterBinding, Name: "Binding", Revision: 1},
			}, ClientClusters: []ClientCluster{{ID: 0x0406, Name: "OccupancySensing", Propose: true}}},
		},
		values: map[AttributePath]json.RawMessage{
			{0, 0x0028, 0x0003}:         json.RawMessage(`"Light"`),
			{0, 0x0028, 0x0005}:         json.RawMessage(`"Kitchen"`),
			{1, memoryIdentify, 0x0000}: json.RawMessage(`0`),
			{1, memoryIdentify, 0x0001}: json.RawMessage(`1`),
			{1, 0x0006, 0x0000}:         json.RawMessage(`true`),
			{1, clusterBinding, attributeBinding}: json.RawMessage(
				`[{"node":18,"endpoint":1,"cluster":6,"fabricIndex":1}]`),
			{1, 0x0006, 0x4000}: json.RawMessage(`true`),
			{1, 0x0006, 0xFFFC}: json.RawMessage(`1`),
		},
		conn: ConnectionConnected,
		// Endpoint 1: CommonNumber (7) tag 1, "One".
		tags: map[datatype.EndpointNumber][]SemanticTag{1: {{Namespace: 7, Tag: 1, Label: "One"}}},
		conformance: map[datatype.EndpointNumber]Conformance{
			0: {Status: ConformanceIncomplete, Unjudged: []ClusterElement{{ID: uint32(clusterAccessControl), Name: "AccessControl"}}},
			1: {Status: ConformanceClean},
		},
		inventory: map[memoryClusterKey]memoryCluster{
			{1, 0x0006}: {
				featureMap: 0x1, features: []ClusterFeature{{Code: "LT", Title: "Lighting", Bit: 0}}, dataVersion: 7,
				names:    map[datatype.AttributeID]string{0x0000: "OnOff", 0x4000: "GlobalSceneControl", 0xFFFC: "FeatureMap"},
				accepted: []ClusterElement{{0x00, "Off"}, {0x01, "On"}, {0x02, "Toggle"}},
			},
			{1, memoryIdentify}: {
				names:    map[datatype.AttributeID]string{0x0000: "IdentifyTime", 0x0001: "IdentifyType"},
				accepted: []ClusterElement{{0x00, "Identify"}, {0x40, "TriggerEffect"}},
			},
		},
		// BasicInformation ShutDown (0x01, no data) and StartUp (0x00).
		events: []EventRecord{
			{Number: 41, Priority: "critical", Endpoint: 0, Cluster: 0x0028, Event: 0x01, Name: "ShutDown", EpochMS: ptr(memoryTime.Add(-2 * time.Minute).UnixMilli())},
			{
				Number: 42, Priority: "critical", Endpoint: 0, Cluster: 0x0028, Event: 0x00, Name: "StartUp",
				EpochMS: ptr(memoryTime.Add(-time.Minute).UnixMilli()), Data: json.RawMessage(`{"softwareVersion":1}`),
			},
		},
	}
}

func memorySensor() memorySpec {
	return memorySpec{
		basic: NodeBasic{VendorID: 0xFFF1, VendorName: "Test Vendor", ProductID: 0x8003, ProductName: "Contact Sensor", SoftwareVersion: "2.3"},
		record: NodeRecord{
			FabricIndexOnPeer: 1, Addresses: []string{"[fd00::12:1]:5540"},
			DiscoveredAt: memoryTime.Add(-2 * time.Hour), CommissionedAt: memoryTime.Add(-2 * time.Hour),
		},
		props: NodeProperties{
			SupportsThread: true, BatteryPowered: true, IntermittentlyConnected: true, LongIdleTimeOperating: true,
			ThreadSleepyEndDevice: true, IdleModeDuration: time.Hour, SpecificationVersion: 0x01040000, DeviceTypes: []datatype.DeviceTypeID{0x0016, 0x0015},
		},
		endpoints: []NodeEndpoint{
			{Number: 0, DeviceTypes: []NodeDeviceType{{ID: 0x0016, Name: "RootNode", Revision: 4}}, Clusters: []NodeCluster{
				{ID: 0x001D, Name: "Descriptor", Revision: 3}, {ID: 0x0046, Name: "IcdManagement", Revision: 3, Features: []string{"CheckInProtocolSupport", "LongIdleTimeSupport"}},
			}},
			{Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x0015, Name: "ContactSensor", Revision: 2}}, Clusters: []NodeCluster{
				{ID: 0x0045, Name: "BooleanState", Revision: 2},
			}},
		},
		values: map[AttributePath]json.RawMessage{
			{1, 0x0045, 0x0000}: json.RawMessage(`false`),
		},
		conn: ConnectionWaitingForDiscovery,
		icd: &ICDState{
			LITSupported: true, Registered: true, OperatingMode: "lit", Available: true,
			NextCheckIn: memoryTime.Add(time.Hour), LastCheckIn: memoryTime,
		},
	}
}

// memoryBridge is a bridge (contract 0.22.0): an Aggregator on endpoint 1
// with two bridged devices — endpoint 2 with a serial number, a label, a
// product name and a unique id, endpoint 3 unreachable with a label only.
func memoryBridge() memorySpec {
	bridged := []NodeCluster{
		{ID: 0x001D, Name: "Descriptor", Revision: 3},
		{ID: 0x0039, Name: "BridgedDeviceBasicInformation", Revision: 5},
		{ID: 0x0006, Name: "OnOff", Revision: 6},
	}
	return memorySpec{
		basic: NodeBasic{VendorID: 0xFFF1, VendorName: "Test Vendor", ProductID: 0x8004, ProductName: "Bridge", NodeLabel: "Hallway Bridge", SerialNumber: "B-0001", SoftwareVersion: "3.1"},
		record: NodeRecord{
			FabricIndexOnPeer: 1, Addresses: []string{"[fd00::13]:5540"}, Hostname: "bridge-1.local.",
			DiscoveredAt: memoryTime.Add(-3 * time.Hour), CommissionedAt: memoryTime.Add(-3 * time.Hour),
		},
		props: NodeProperties{SupportsEthernet: true, MainsPowered: true, SpecificationVersion: 0x01040000, DeviceTypes: []datatype.DeviceTypeID{0x0016, 0x000E, 0x0013, 0x0100}},
		endpoints: []NodeEndpoint{
			{Number: 0, DeviceTypes: []NodeDeviceType{{ID: 0x0016, Name: "RootNode", Revision: 4}}, Clusters: []NodeCluster{
				{ID: 0x001D, Name: "Descriptor", Revision: 3},
				{ID: 0x0028, Name: "BasicInformation", Revision: 5},
			}},
			{Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x000E, Name: "Aggregator", Revision: 2}}, Clusters: []NodeCluster{
				{ID: 0x001D, Name: "Descriptor", Revision: 3},
			}},
			{
				Number: 2, Parent: ptr(datatype.EndpointNumber(1)), Reachable: ptr(true),
				Bridged:     BridgedIdentity{SerialNumber: "BD-2002", NodeLabel: "Desk Lamp", ProductName: "Lamp", UniqueID: "lamp-2002"},
				DeviceTypes: []NodeDeviceType{{ID: 0x0013, Name: "BridgedNode", Revision: 3}, {ID: 0x0100, Name: "OnOffLight", Revision: 3}},
				Clusters:    slices.Clone(bridged),
			},
			{
				Number: 3, Parent: ptr(datatype.EndpointNumber(1)), Reachable: ptr(false),
				Bridged:     BridgedIdentity{NodeLabel: "Porch Light"},
				DeviceTypes: []NodeDeviceType{{ID: 0x0013, Name: "BridgedNode", Revision: 3}, {ID: 0x0100, Name: "OnOffLight", Revision: 3}},
				Clusters:    slices.Clone(bridged),
			},
		},
		values: map[AttributePath]json.RawMessage{
			{2, 0x0039, 0x0005}: json.RawMessage(`"Desk Lamp"`),
			{2, 0x0039, 0x000F}: json.RawMessage(`"BD-2002"`),
			{2, 0x0039, 0x0011}: json.RawMessage(`true`),
			{2, 0x0006, 0x0000}: json.RawMessage(`false`),
			{3, 0x0039, 0x0005}: json.RawMessage(`"Porch Light"`),
			{3, 0x0039, 0x0011}: json.RawMessage(`false`),
			{3, 0x0006, 0x0000}: json.RawMessage(`false`),
		},
		conn: ConnectionConnected,
	}
}

func memoryPlug() memorySpec {
	return memorySpec{
		basic: NodeBasic{VendorID: 0xFFF1, VendorName: "Test Vendor", ProductID: 0x8002, ProductName: "Plug"},
		record: NodeRecord{
			FabricIndexOnPeer: 1, Addresses: []string{"[fd00::12]:5540"}, Hostname: "plug-1.local.",
			DiscoveredAt: memoryTime, CommissionedAt: memoryTime, Discriminator: ptr(uint16(memoryLongDisc)),
			VendorID: ptr(datatype.VendorID(0xFFF1)), ProductID: ptr(uint16(0x8002)), DeviceType: ptr(datatype.DeviceTypeID(0x010A)), DeviceName: "Plug",
		},
		props: NodeProperties{SupportsEthernet: true, MainsPowered: true, DeviceTypes: []datatype.DeviceTypeID{0x0016, 0x010A}},
		endpoints: []NodeEndpoint{
			{Number: 0, DeviceTypes: []NodeDeviceType{{ID: 0x0016, Name: "RootNode", Revision: 4}}},
			{Number: 1, DeviceTypes: []NodeDeviceType{{ID: 0x010A, Name: "OnOffPlugInUnit", Revision: 4}}, Clusters: []NodeCluster{{ID: 0x0006, Name: "OnOff", Revision: 6}}},
		},
		values: map[AttributePath]json.RawMessage{{1, 0x0006, 0x0000}: json.RawMessage(`false`)},
		conn:   ConnectionConnected,
	}
}

func (n *memoryNode) ID() datatype.NodeID { return n.id }

func (n *memoryNode) Record() NodeRecord {
	n.mu.Lock()
	defer n.mu.Unlock()
	r := n.spec.record
	r.Addresses = slices.Clone(r.Addresses)
	return r
}

func (n *memoryNode) Properties() NodeProperties {
	n.mu.Lock()
	defer n.mu.Unlock()
	p := n.spec.props
	p.DeviceTypes = slices.Clone(p.DeviceTypes)
	return p
}

func (n *memoryNode) Basic() NodeBasic {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.spec.basic
}

func (n *memoryNode) ConnectionState() ConnectionState {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.disabled {
		return ConnectionDisconnected
	}
	return n.spec.conn
}

func (n *memoryNode) SubscriptionActive() bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.subscribed && !n.disabled && n.spec.conn == ConnectionConnected
}

func (n *memoryNode) Disabled() bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.disabled
}

func (n *memoryNode) Endpoints() []NodeEndpoint {
	n.mu.Lock()
	defer n.mu.Unlock()
	out := make([]NodeEndpoint, 0, len(n.spec.endpoints))
	for i := range n.spec.endpoints {
		out = append(out, cloneEndpoint(n.spec.endpoints[i]))
	}
	return out
}

// cloneEndpoint is e with nothing shared: the parent, the reachability,
// the device types and the clusters with their features.
func cloneEndpoint(e NodeEndpoint) NodeEndpoint {
	if e.Parent != nil {
		p := *e.Parent
		e.Parent = &p
	}
	if e.Reachable != nil {
		r := *e.Reachable
		e.Reachable = &r
	}
	e.DeviceTypes = slices.Clone(e.DeviceTypes)
	e.Clusters = slices.Clone(e.Clusters)
	e.ClientClusters = slices.Clone(e.ClientClusters)
	for i := range e.Clusters {
		e.Clusters[i].Features = slices.Clone(e.Clusters[i].Features)
	}
	return e
}

// endpoint is the spec's endpoint number ep; the caller holds mu.
func (n *memoryNode) endpoint(ep datatype.EndpointNumber) (NodeEndpoint, error) {
	for i := range n.spec.endpoints {
		if n.spec.endpoints[i].Number == ep {
			return n.spec.endpoints[i], nil
		}
	}
	return NodeEndpoint{}, fmt.Errorf("%w: %d", ErrEndpointNotFound, ep)
}

func (n *memoryNode) EndpointDetail(ep datatype.EndpointNumber) (EndpointDetail, error) {
	n.mu.Lock()
	defer n.mu.Unlock()
	e, err := n.endpoint(ep)
	if err != nil {
		return EndpointDetail{}, err
	}
	d := EndpointDetail{
		Number: e.Number, Parent: e.Parent, Name: e.Name, Reachable: e.Reachable == nil || *e.Reachable, Bridged: e.Bridged,
		DeviceTypes: slices.Clone(e.DeviceTypes), Tags: slices.Clone(n.spec.tags[ep]), Labels: []EndpointLabel{}, Parts: []datatype.EndpointNumber{},
	}
	if d.Name == "" && len(e.DeviceTypes) > 0 {
		d.Name = e.DeviceTypes[0].Name
	}
	// The direct children: the root's are the top-level endpoints, any
	// other endpoint's those it is the parent of.
	for i := range n.spec.endpoints {
		o := &n.spec.endpoints[i]
		if o.Number != 0 && o.Number != ep && ((ep == 0 && o.Parent == nil) || (o.Parent != nil && *o.Parent == ep)) {
			d.Parts = append(d.Parts, o.Number)
		}
	}
	for _, c := range e.Clusters {
		d.Clusters = append(d.Clusters, n.cluster(ep, c, false))
	}
	conf := Conformance{Status: ConformanceUnknown}
	if c, ok := n.spec.conformance[ep]; ok {
		conf = c
	}
	d.Conformance = &conf
	return d, nil
}

func (n *memoryNode) ClusterDetail(ep datatype.EndpointNumber, cluster datatype.ClusterID) (ClusterDetail, error) {
	n.mu.Lock()
	defer n.mu.Unlock()
	e, err := n.endpoint(ep)
	if err != nil {
		return ClusterDetail{}, err
	}
	for _, c := range e.Clusters {
		if c.ID == cluster {
			return n.cluster(ep, c, true), nil
		}
	}
	return ClusterDetail{}, fmt.Errorf("%w: 0x%04X on endpoint %d", ErrClusterNotFound, cluster, ep)
}

// Events are the node's events numbered since or later, oldest first; with
// limit > 0 the newest limit of them.
func (n *memoryNode) Events(since datatype.EventNumber, limit int) []EventRecord {
	n.mu.Lock()
	defer n.mu.Unlock()
	out := []EventRecord{}
	for _, e := range n.spec.events {
		if e.Number >= since {
			out = append(out, e)
		}
	}
	if limit > 0 && len(out) > limit {
		out = out[len(out)-limit:]
	}
	return out
}

// cluster is one cluster's detail, with its values when values is set;
// the caller holds mu.
func (n *memoryNode) cluster(ep datatype.EndpointNumber, c NodeCluster, values bool) ClusterDetail {
	inv := n.spec.inventory[memoryClusterKey{ep, c.ID}]
	d := ClusterDetail{
		ID: c.ID, Name: c.Name, Revision: c.Revision, FeatureMap: inv.featureMap, Features: slices.Clone(inv.features),
		Accepted: slices.Clone(inv.accepted), Generated: slices.Clone(inv.generated),
	}
	if inv.dataVersion != 0 {
		d.DataVersion = ptr(inv.dataVersion)
	}
	ids := slices.Collect(maps.Keys(inv.names))
	for p := range n.spec.values {
		if p.Endpoint == ep && p.Cluster == c.ID && !slices.Contains(ids, p.Attribute) {
			ids = append(ids, p.Attribute)
		}
	}
	slices.Sort(ids)
	for _, id := range ids {
		a := ClusterAttribute{ID: id, Name: inv.names[id]}
		if v, ok := n.spec.values[AttributePath{ep, c.ID, id}]; ok && values {
			a.Value = slices.Clone(v)
		}
		d.Attributes = append(d.Attributes, a)
	}
	return d
}

// version is the data version of the cluster of p, 1 until it changes unless
// the inventory names one; the caller holds mu.
func (n *memoryNode) version(p AttributePath) datatype.DataVersion {
	return max(n.spec.inventory[memoryClusterKey{p.Endpoint, p.Cluster}].dataVersion, 1)
}

// set stores a value and moves its cluster's data version on; the caller
// holds mu.
func (n *memoryNode) set(p AttributePath, raw json.RawMessage) {
	n.spec.values[p] = raw
	if n.spec.inventory == nil {
		n.spec.inventory = map[memoryClusterKey]memoryCluster{}
	}
	key := memoryClusterKey{p.Endpoint, p.Cluster}
	c := n.spec.inventory[key]
	c.dataVersion = n.version(p) + 1
	n.spec.inventory[key] = c
}

// statusUnsupportedAttribute and statusUnsupportedCommand are the
// Interaction Model statuses the in-memory node answers for a path it
// does not have.
const (
	statusUnsupportedAttribute = 0x86
	statusUnsupportedCommand   = 0x81
)

func (n *memoryNode) Read(_ context.Context, paths []AttributePath, _ bool) ([]AttributeValue, error) {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.disabled {
		return nil, fmt.Errorf("%w: the node is disabled", ErrNodeFailed)
	}
	out := make([]AttributeValue, 0, len(paths))
	for _, p := range paths {
		if v, ok := n.spec.values[p]; ok {
			out = append(out, AttributeValue{Path: p, Value: slices.Clone(v), DataVersion: ptr(n.version(p))})
		} else {
			out = append(out, AttributeValue{Path: p, Status: statusUnsupportedAttribute})
		}
	}
	return out, nil
}

func (n *memoryNode) Write(ctx context.Context, p AttributePath, value any, opts WriteOptions) (WriteStatus, error) {
	var raw json.RawMessage
	switch v := value.(type) {
	case json.RawMessage:
		raw = slices.Clone(v)
	case []ACLEntry:
		raw = mustJSON(aclValue(v))
	case []BindingTarget:
		raw = mustJSON(bindingValue(v))
	default:
		return WriteStatus{}, fmt.Errorf("%w: a value of type %T", ErrInvalidArgument, value)
	}
	n.mu.Lock()
	_, ok := n.spec.values[p]
	stale := ok && opts.DataVersion != nil && *opts.DataVersion != n.version(p)
	if ok && !stale {
		n.set(p, raw)
	}
	n.mu.Unlock()
	switch {
	case !ok:
		return WriteStatus{Status: statusUnsupportedAttribute}, nil
	case stale:
		return WriteStatus{Status: uint8(contract.StatusDataVersionMismatch)}, nil
	}
	n.m.publish(ctx, ControllerEvent{Type: EventNodeUpdated, Node: n.id})
	return WriteStatus{}, nil
}

func mustJSON(v any) json.RawMessage {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}

// aclValue is an ACL as a read renders it, by field name, with our
// fabric's index.
func aclValue(entries []ACLEntry) []map[string]any {
	out := make([]map[string]any, 0, len(entries))
	for _, e := range entries {
		m := map[string]any{"privilege": e.Privilege, "authMode": e.AuthMode, "subjects": nil, "targets": nil, "fabricIndex": 1}
		if len(e.Subjects) > 0 {
			m["subjects"] = e.Subjects
		}
		if len(e.Targets) > 0 {
			ts := make([]map[string]any, 0, len(e.Targets))
			for _, t := range e.Targets {
				ts = append(ts, map[string]any{"cluster": t.Cluster, "endpoint": t.Endpoint, "deviceType": t.DeviceType})
			}
			m["targets"] = ts
		}
		out = append(out, m)
	}
	return out
}

func bindingValue(targets []BindingTarget) []map[string]any {
	out := make([]map[string]any, 0, len(targets))
	for _, t := range targets {
		m := map[string]any{"fabricIndex": 1}
		if t.Node != nil {
			m["node"] = *t.Node
		}
		if t.Group != nil {
			m["group"] = *t.Group
		}
		if t.Endpoint != nil {
			m["endpoint"] = *t.Endpoint
		}
		if t.Cluster != nil {
			m["cluster"] = *t.Cluster
		}
		out = append(out, m)
	}
	return out
}

func (n *memoryNode) Invoke(_ context.Context, p CommandPath, payload json.RawMessage, _ time.Duration) (InvokeResult, error) {
	switch {
	case p.Endpoint == 0 && p.Cluster == clusterOperationalCredentials && p.Command == commandRemoveFabric:
		var req struct {
			FabricIndex datatype.FabricIndex `json:"fabricIndex"`
		}
		if err := json.Unmarshal(payload, &req); err != nil {
			return InvokeResult{}, fmt.Errorf("%w: RemoveFabric: %w", ErrInvalidArgument, err)
		}
		n.mu.Lock()
		path := AttributePath{0, clusterOperationalCredentials, attributeFabrics}
		var fabrics []map[string]any
		_ = json.Unmarshal(n.spec.values[path], &fabrics)
		kept := fabrics[:0]
		status := 0x0B // NOCResponse InvalidFabricIndex
		for _, f := range fabrics {
			if idx, _ := f["fabricIndex"].(float64); datatype.FabricIndex(idx) == req.FabricIndex {
				status = 0
				continue
			}
			kept = append(kept, f)
		}
		n.set(path, mustJSON(kept))
		n.mu.Unlock()
		return InvokeResult{HasResponse: true, Command: 0x08, Response: mustJSON(map[string]any{"statusCode": status, "fabricIndex": req.FabricIndex})}, nil
	case p.Endpoint == 1 && p.Cluster == memoryIdentify && p.Command == 0x00:
		var req struct {
			IdentifyTime *uint16 `json:"identifyTime"`
		}
		if err := json.Unmarshal(payload, &req); err != nil || req.IdentifyTime == nil {
			return InvokeResult{}, fmt.Errorf("%w: Identify takes identifyTime", ErrInvalidArgument)
		}
		n.mu.Lock()
		path := AttributePath{1, memoryIdentify, 0x0000}
		_, ok := n.spec.values[path]
		if ok {
			n.set(path, mustJSON(*req.IdentifyTime))
		}
		n.mu.Unlock()
		if !ok {
			return InvokeResult{Status: statusUnsupportedCommand}, nil
		}
		return InvokeResult{}, nil
	case p.Endpoint == 1 && p.Cluster == memoryOnOff && p.Command <= 0x02:
		n.mu.Lock()
		path := AttributePath{1, memoryOnOff, 0x0000}
		v, ok := n.spec.values[path]
		if ok {
			// Off is 0, On 1; Toggle turns the value over.
			n.set(path, mustJSON(p.Command == 0x01 || (p.Command == 0x02 && string(v) != "true")))
		}
		n.mu.Unlock()
		if !ok {
			return InvokeResult{Status: statusUnsupportedCommand}, nil
		}
		return InvokeResult{}, nil
	}
	return InvokeResult{Status: statusUnsupportedCommand}, nil
}

func (n *memoryNode) OpenCommissioningWindow(_ context.Context, timeout time.Duration) (WindowInfo, error) {
	if timeout == 0 {
		timeout = 900 * time.Second
	}
	return WindowInfo{
		ManualCode: memoryManualCode, QRCode: memoryQRCode, Passcode: memoryPasscode, Discriminator: memoryLongDisc,
		VendorID: n.Basic().VendorID, ProductID: n.Basic().ProductID, Timeout: timeout,
	}, nil
}

func (n *memoryNode) RevokeCommissioningWindow(context.Context) error { return nil }

func (n *memoryNode) Interview(ctx context.Context) error {
	if n.Disabled() {
		return fmt.Errorf("%w: the node is disabled", ErrNodeFailed)
	}
	n.m.publish(ctx, ControllerEvent{Type: EventNodeUpdated, Node: n.id})
	return nil
}

// memoryPingRTT is the round trip a memory node's ping reports.
const memoryPingRTT = 12500 * time.Microsecond

// Ping probes each record address on its own, as the go-fabric adapter
// does with client.Node.PingAddress: an address in the spec's silent set
// does not answer, every other answers in memoryPingRTT. A disabled node
// holds no session to probe on and keeps the single outcome — one read
// stands for every address, and it fails.
func (n *memoryNode) Ping(context.Context) (PingResult, error) {
	addrs := n.Record().Addresses
	if n.Disabled() || len(addrs) == 0 {
		res := PingResult{Reachable: !n.Disabled(), Addresses: []PingAddress{}}
		if res.Reachable {
			res.RTT = memoryPingRTT
		} else {
			res.Error = "the node is disabled"
		}
		for _, a := range addrs {
			res.Addresses = append(res.Addresses, PingAddress{Address: a, Reachable: res.Reachable, RTT: res.RTT, Error: res.Error})
		}
		return res, nil
	}
	res := PingResult{PerAddress: true, Addresses: []PingAddress{}}
	for _, a := range addrs {
		if n.spec.silent[a] {
			res.Addresses = append(res.Addresses, PingAddress{Address: a, Error: "client: address unreachable: " + a})
			continue
		}
		res.Reachable, res.RTT = true, memoryPingRTT
		res.Addresses = append(res.Addresses, PingAddress{Address: a, Reachable: true, RTT: memoryPingRTT})
	}
	if !res.Reachable {
		res.Error = fmt.Sprintf("none of the node's %d addresses answered", len(addrs))
	}
	return res, nil
}

func (n *memoryNode) Enable(ctx context.Context) error {
	n.setDisabled(ctx, false)
	return nil
}

func (n *memoryNode) Disable(ctx context.Context) error {
	n.setDisabled(ctx, true)
	return nil
}

func (n *memoryNode) DecommissionUnfinished() bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.unfinished
}

func (n *memoryNode) KeepCommissioned(ctx context.Context) error {
	n.mu.Lock()
	was := n.unfinished
	n.unfinished = false
	n.mu.Unlock()
	if !was {
		return ErrConflict
	}
	n.m.publish(ctx, ControllerEvent{Type: EventConnection, Node: n.id, Connection: n.ConnectionState()})
	return nil
}

func (n *memoryNode) setDisabled(ctx context.Context, d bool) {
	n.mu.Lock()
	n.disabled = d
	n.mu.Unlock()
	n.m.publish(ctx, ControllerEvent{Type: EventConnection, Node: n.id, Connection: n.ConnectionState()})
}

func (n *memoryNode) SetAutoSubscribe(ctx context.Context, on bool) error {
	n.mu.Lock()
	n.subscribed = on
	n.mu.Unlock()
	n.m.publish(ctx, ControllerEvent{Type: EventSubscription, Node: n.id, Active: n.SubscriptionActive()})
	return nil
}

// AutoSubscribe is the setting SetAutoSubscribe stores; in memory it is
// the subscription too.
func (n *memoryNode) AutoSubscribe() bool {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.subscribed
}

func (n *memoryNode) Asleep() (nextCheckIn time.Time, asleep bool) {
	n.mu.Lock()
	defer n.mu.Unlock()
	if i := n.spec.icd; i != nil && i.Registered && i.Available && !i.Awake {
		return i.NextCheckIn, true
	}
	return time.Time{}, false
}

// memoryCheckIn is how long a sleeping node lets a request wait.
const memoryCheckIn = time.Second

func (n *memoryNode) AwaitAwake(ctx context.Context, wait time.Duration) error {
	next, asleep := n.Asleep()
	if !asleep {
		return nil
	}
	t := time.NewTimer(min(wait, memoryCheckIn))
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
	}
	if wait < memoryCheckIn {
		return &NodeAsleepError{Node: n.id, NextCheckIn: next}
	}
	return nil
}

func (n *memoryNode) ICD() (ICDState, bool) {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.spec.icd == nil {
		return ICDState{}, false
	}
	return *n.spec.icd, true
}

func (n *memoryNode) RegisterICD(_ context.Context, allowMultiAdmin bool) error {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.spec.icd == nil {
		return fmt.Errorf("%w: the node has no ICD Management", ErrInvalidArgument)
	}
	if !allowMultiAdmin {
		return ErrICDMultiAdmin
	}
	n.spec.icd.Registered = true
	return nil
}

func (n *memoryNode) UnregisterICD(context.Context, bool) error {
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.spec.icd == nil {
		return fmt.Errorf("%w: the node has no ICD Management", ErrInvalidArgument)
	}
	n.spec.icd.Registered = false
	return nil
}

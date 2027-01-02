// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matter.js, Copyright 2022-2026 Matter.js Authors, Apache-2.0.

package fabricui

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	gendiagdef "thingfabric.dev/go-fabric/cluster/spec/generaldiagnostics"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/schema"
	"thingfabric.dev/go-fabric/surface"
)

// update rewrites the response half of every fixture a test runs from the
// handler's answer: go test ./fabricui -run Fixture -update. Review the
// diff before committing it — the fixtures are the contract.
var update = flag.Bool("update", false, "rewrite fixture responses from the handlers")

// fixtureDir is contract/fixtures, read by these tests and by the
// TypeScript client's.
const fixtureDir = "../contract/fixtures"

// testToken is the admin token the fixtures' requests carry.
const testToken = "test-token"

// testNow is the clock of every handler test.
var testNow = time.Date(2026, 10, 25, 12, 0, 0, 0, time.UTC)

// fixture is one contract/fixtures file.
type fixture struct {
	Route   string `json:"route"`
	Request struct {
		Method  string            `json:"method"`
		Path    string            `json:"path"`
		Headers map[string]string `json:"headers,omitempty"`
		Body    json.RawMessage   `json:"body,omitempty"`
	} `json:"request"`
	Response struct {
		Status int             `json:"status"`
		Body   json.RawMessage `json:"body,omitempty"`
	} `json:"response"`
}

func readFixture(t *testing.T, name string) (f fixture, path string) {
	t.Helper()
	path = filepath.Join(fixtureDir, name+".json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("fixture %s: %v", name, err)
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatalf("fixture %s: %v", name, err)
	}
	return f, path
}

// runFixture sends the fixture's request to mux and checks the status and
// the JSON body after normalisation; with -update it writes the answer
// into the fixture instead. It returns the recorder for further checks.
func runFixture(t *testing.T, mux http.Handler, name string) *httptest.ResponseRecorder {
	t.Helper()
	f, path := readFixture(t, name)
	var body io.Reader
	if len(f.Request.Body) > 0 {
		body = bytes.NewReader(f.Request.Body)
	}
	req := httptest.NewRequestWithContext(context.Background(), f.Request.Method, DefaultPrefix+f.Request.Path, body)
	for k, v := range f.Request.Headers {
		req.Header.Set(k, v)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	got := normaliseJSON(t, rec.Body.Bytes())
	if *update {
		f.Response.Status = rec.Code
		f.Response.Body = got
		writeFixture(t, path, &f)
		return rec
	}
	if rec.Code != f.Response.Status {
		t.Fatalf("%s: status %d, fixture says %d; body %s", name, rec.Code, f.Response.Status, rec.Body)
	}
	want := normaliseJSON(t, f.Response.Body)
	if !bytes.Equal(got, want) {
		t.Fatalf("%s: body differs from the fixture\n got: %s\nwant: %s", name, got, want)
	}
	return rec
}

func writeFixture(t *testing.T, path string, f *fixture) {
	t.Helper()
	out, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, append(out, '\n'), 0o600); err != nil {
		t.Fatal(err)
	}
}

// normaliseJSON re-encodes a JSON document with sorted keys; empty stays
// empty.
func normaliseJSON(t *testing.T, raw []byte) json.RawMessage {
	t.Helper()
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	// UseNumber keeps a 64-bit numeric twin exact in the fixture text.
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		t.Fatalf("not JSON: %v: %s", err, raw)
	}
	out, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// fakeNode is the handler tests' node, as loom's handler tests fake each
// narrow port (internal/north/rest/handlers/matter_test.go at b40b289a).
type fakeNode struct {
	mu sync.Mutex

	healthOK bool
	healthy  bool
	note     string
	addr     string

	fabricList []node.FabricInfo
	fabricsErr error
	removeErr  error
	// removeFailAt fails the removal of this fabric index; removeGone
	// answers it node.ErrFabricNotFound, a fabric removed meanwhile.
	removeFailAt datatype.FabricIndex
	removeGone   datatype.FabricIndex
	removed      []datatype.FabricIndex
	// afterRemove, when set, runs after each removal: a client that
	// leaves mid-reset.
	// deafRemove hears no cancellation, as go-fabric's RemoveFabric
	// (node/node.go:2219-2221 at v0.52.0).
	deafRemove  bool
	afterRemove func()
	// reopens makes the removal of the last fabric open the node's own
	// window, as a node does that does not leave it to its host.
	reopens bool

	// open, duration, kind and disc are the window node.Window reports;
	// an open window without a kind is the node's own.
	open     bool
	duration uint16
	kind     node.WindowKind
	disc     uint16
	openErr  error
	basic    []node.WindowCredentials
	own      []time.Duration
	closeErr error
	closed   int
	// afterClose, when set, runs once the window is closed, before
	// closeWindow returns: a request that lands in that gap.
	afterClose func()
	// unannounced reports an open basic window with discriminator 0: the
	// node opened it but could not publish its record (go-fabric records
	// the discriminator once published).
	unannounced bool
	// opens counts the windows opened; each opens one second after the last,
	// so a replacing window has an OpenedAt of its own, as in go-fabric's
	// snapshot.
	opens    int
	openedAt time.Time
	// expired reports the open window's deadline as passed on the node's
	// clock while the node has not closed it yet.
	expired bool
	// beforeBasic, when set, runs at the start of openBasicWindow, outside
	// the lock: a second request that lands while the first opens.
	beforeBasic func()

	qr, manual string
	codesErr   error

	topo  node.BridgeTopology
	infos []node.EndpointInfo
	sess  node.SessionDiagnostics
	md    mdnsResponse
	// mdnsReads counts the mdns calls.
	mdnsReads atomic.Int32
	events    []node.DiagnosticEvent
	rep       surface.Report

	// details are the endpoints endpointDetail serves; detailErr fails it.
	details   map[datatype.EndpointNumber]EndpointDetail
	detailErr error
	// logged is what eventLog filters; query is the last query it ran.
	logged []EventRecord
	query  node.EventQuery

	// observers are what node.Observe registered; the fake reports its
	// route-caused transitions to them as the node does.
	observers map[int]node.Observers
	nextObs   int
	// healthFns and diagFns are what onHealthSample and onDiagnosticEvent
	// registered.
	healthFns map[int]func(context.Context, node.HealthSample)
	diagFns   map[int]func(context.Context, node.DiagnosticEvent)

	// attestationErr, boot and params are what AttestationError,
	// BootReason and SessionParameters report; reannounced counts
	// TriggerReannounce (contract 0.7.0).
	attestationErr error
	boot           gendiagdef.BootReasonEnum
	params         node.SessionParameters
	reannounced    int

	// diag keeps the node's diagnostic reports; cut, when set, cuts the
	// on-demand ones (nil answers 501), and cuts records its requests
	// (contract 0.24.0).
	diag *MemoryReports
	cut  func(context.Context, DiagnoseRequest) (*diagreport.Report, error)
	cuts []DiagnoseRequest
}

func (f *fakeNode) reports() DiagnosticReportSource {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.diag == nil {
		f.diag = NewMemoryReports()
	}
	return DiagnosticReportsOf(f.diag, func(ctx context.Context, req DiagnoseRequest) (*diagreport.Report, error) {
		f.mu.Lock()
		f.cuts = append(f.cuts, req)
		cut := f.cut
		f.mu.Unlock()
		if cut == nil {
			return nil, diagreport.ErrNoRecorder
		}
		return cut(ctx, req)
	})
}

func (f *fakeNode) attestationError() error               { return f.attestationErr }
func (f *fakeNode) bootReason() gendiagdef.BootReasonEnum { return f.boot }
func (f *fakeNode) version() *schema.VersionProfile {
	return schema.VersionProfileNearest(f.params.SpecificationVersion)
}
func (f *fakeNode) sessionParameters() node.SessionParameters { return f.params }

func (f *fakeNode) reannounce(context.Context) {
	f.mu.Lock()
	f.reannounced++
	f.mu.Unlock()
}

// reannounceCount is how often reannounce ran.
func (f *fakeNode) reannounceCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.reannounced
}

func (f *fakeNode) onHealthSample(fn func(context.Context, node.HealthSample)) (unsubscribe func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.healthFns == nil {
		f.healthFns = map[int]func(context.Context, node.HealthSample){}
	}
	id := f.nextObs
	f.nextObs++
	f.healthFns[id] = fn
	return func() {
		f.mu.Lock()
		delete(f.healthFns, id)
		f.mu.Unlock()
	}
}

func (f *fakeNode) onDiagnosticEvent(fn func(context.Context, node.DiagnosticEvent)) (unsubscribe func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.diagFns == nil {
		f.diagFns = map[int]func(context.Context, node.DiagnosticEvent){}
	}
	id := f.nextObs
	f.nextObs++
	f.diagFns[id] = fn
	return func() {
		f.mu.Lock()
		delete(f.diagFns, id)
		f.mu.Unlock()
	}
}

// sample hands s to every health callback, as the probe does.
func (f *fakeNode) sample(s node.HealthSample) {
	f.mu.Lock()
	fns := make([]func(context.Context, node.HealthSample), 0, len(f.healthFns))
	for _, fn := range f.healthFns {
		fns = append(fns, fn)
	}
	f.mu.Unlock()
	for _, fn := range fns {
		fn(context.Background(), s)
	}
}

// trace hands e to every diagnostic callback, as the trace does.
func (f *fakeNode) trace(e node.DiagnosticEvent) {
	f.mu.Lock()
	fns := make([]func(context.Context, node.DiagnosticEvent), 0, len(f.diagFns))
	for _, fn := range f.diagFns {
		fns = append(fns, fn)
	}
	f.mu.Unlock()
	for _, fn := range fns {
		fn(context.Background(), e)
	}
}

// callbackCount is how many health and diagnostic callbacks are registered.
func (f *fakeNode) callbackCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.healthFns) + len(f.diagFns)
}

// notify runs fn on every registered observer set, outside the lock.
func (f *fakeNode) notify(fn func(node.Observers)) {
	f.mu.Lock()
	list := make([]node.Observers, 0, len(f.observers))
	for _, o := range f.observers {
		list = append(list, o)
	}
	f.mu.Unlock()
	for _, o := range list {
		fn(o)
	}
}

func (f *fakeNode) observe(o node.Observers) (unsubscribe func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.observers == nil {
		f.observers = map[int]node.Observers{}
	}
	id := f.nextObs
	f.nextObs++
	f.observers[id] = o
	return func() {
		f.mu.Lock()
		delete(f.observers, id)
		f.mu.Unlock()
	}
}

// observerCount is how many observer sets are registered.
func (f *fakeNode) observerCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.observers)
}

// transition reports the current window to the observers.
func (f *fakeNode) transition() {
	w := f.window()
	f.notify(func(o node.Observers) {
		if o.OnWindowTransition != nil {
			o.OnWindowTransition(context.Background(), w)
		}
	})
}

func (f *fakeNode) health() (healthy bool, note string, ok bool) {
	return f.healthy, f.note, f.healthOK
}
func (f *fakeNode) localAddr() string { return f.addr }

func (f *fakeNode) fabrics(context.Context) ([]node.FabricInfo, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]node.FabricInfo(nil), f.fabricList...), f.fabricsErr
}

func (f *fakeNode) removeFabric(ctx context.Context, idx datatype.FabricIndex) error {
	if err := ctx.Err(); err != nil && !f.deafRemove {
		return err
	}
	f.mu.Lock()
	if f.removeGone != 0 && idx == f.removeGone {
		f.fabricList = slices.DeleteFunc(slices.Clone(f.fabricList), func(i node.FabricInfo) bool { return i.FabricIndex == idx })
		f.mu.Unlock()
		return fmt.Errorf("remove fabric %d: %w", idx, node.ErrFabricNotFound)
	}
	if f.removeErr != nil || (f.removeFailAt != 0 && idx == f.removeFailAt) {
		defer f.mu.Unlock()
		if f.removeErr != nil {
			return f.removeErr
		}
		return errors.New("store: disk /var/lib/node.db is read-only")
	}
	f.removed = append(f.removed, idx)
	f.fabricList = slices.DeleteFunc(slices.Clone(f.fabricList), func(i node.FabricInfo) bool { return i.FabricIndex == idx })
	// With its last fabric gone the node opens its own window unless one is
	// open (go-fabric node/commissioning.go reopenIfDecommissioned).
	reopen := f.reopens && len(f.fabricList) == 0 && !f.open
	if reopen {
		f.stampOpen()
		f.open, f.duration, f.kind, f.disc = true, 900, node.WindowOwn, fakeDiscriminator
	}
	after := f.afterRemove
	f.mu.Unlock()
	if after != nil {
		after()
	}
	f.notify(func(o node.Observers) {
		if o.OnFabricRemoved != nil {
			o.OnFabricRemoved(context.Background(), node.FabricInfo{FabricIndex: idx})
		}
	})
	return nil
}

// fakeDiscriminator and fakePasscode are the fake's configured
// credentials, the ones its configured codes encode.
const (
	fakeDiscriminator = 3840
	fakePasscode      = 20202021
)

func (f *fakeNode) window() node.WindowSnapshot {
	f.mu.Lock()
	defer f.mu.Unlock()
	if !f.open {
		return node.WindowSnapshot{}
	}
	w := node.WindowSnapshot{
		Open: true, Kind: f.kind, Discriminator: f.disc,
		Timeout: time.Duration(f.duration) * time.Second,
	}
	if w.Kind == node.WindowNone {
		w.Kind, w.Discriminator = node.WindowOwn, fakeDiscriminator
	}
	if w.Kind == node.WindowBasic && f.unannounced {
		w.Discriminator = 0
	}
	// Own is false exactly for an administrator's window (go-fabric
	// node/commissioning.go snapshot).
	w.Own = w.Kind != node.WindowEnhanced && w.Kind != node.WindowAdministratorBasic
	w.OpenedAt = testNow
	if !f.openedAt.IsZero() {
		w.OpenedAt = f.openedAt
	}
	w.Deadline = w.OpenedAt.Add(w.Timeout)
	if f.expired {
		w.Deadline = testNow.Add(-time.Second)
	}
	// Each open has a generation of its own, as go-fabric's (v0.32.0):
	// the window a test opened by hand is 1, the first stampOpen's 2.
	w.Generation = uint64(f.opens) + 1
	return w
}

func (f *fakeNode) openBasicWindow(_ context.Context, creds node.WindowCredentials) error {
	f.mu.Lock()
	before := f.beforeBasic
	f.mu.Unlock()
	if before != nil {
		before()
	}
	f.mu.Lock()
	if f.openErr != nil {
		defer f.mu.Unlock()
		return f.openErr
	}
	f.basic = append(f.basic, creds)
	f.stampOpen()
	f.open, f.duration = true, uint16(creds.Timeout/time.Second)
	f.kind, f.disc = node.WindowBasic, creds.Discriminator
	f.mu.Unlock()
	f.transition()
	return nil
}

func (f *fakeNode) openOwnWindow(_ context.Context, timeout time.Duration) error {
	f.mu.Lock()
	if f.openErr != nil {
		defer f.mu.Unlock()
		return f.openErr
	}
	f.own = append(f.own, timeout)
	f.stampOpen()
	f.open, f.duration = true, uint16(timeout/time.Second)
	f.kind, f.disc = node.WindowOwn, fakeDiscriminator
	f.mu.Unlock()
	f.transition()
	return nil
}

// stampOpen gives the window being opened its own OpenedAt (f.mu held).
func (f *fakeNode) stampOpen() {
	f.openedAt = testNow.Add(time.Duration(f.opens) * time.Second)
	f.opens++
	f.expired = false
}

func (f *fakeNode) closeWindow(context.Context) error {
	f.mu.Lock()
	if f.closeErr != nil {
		defer f.mu.Unlock()
		return f.closeErr
	}
	f.closed++
	f.open, f.duration, f.kind, f.disc = false, 0, node.WindowNone, 0
	after := f.afterClose
	f.afterClose = nil
	f.mu.Unlock()
	f.transition()
	if after != nil {
		after()
	}
	return nil
}

func (f *fakeNode) setupPayload() (node.SetupPayload, error) {
	if f.codesErr != nil {
		return node.SetupPayload{}, f.codesErr
	}
	return node.SetupPayload{
		Discriminator: fakeDiscriminator, Passcode: fakePasscode, VendorID: 0xFFF1, ProductID: 0x8000,
		QR: f.qr, Manual: f.manual,
	}, nil
}

func (f *fakeNode) pairingCodesFor(creds node.WindowCredentials) (qr, manual string, err error) {
	return fmt.Sprintf("MT:FRESH%04d", creds.Discriminator), fmt.Sprintf("%011d", creds.Passcode), nil
}

func (f *fakeNode) topology() node.BridgeTopology      { return f.topo }
func (f *fakeNode) endpointInfos() []node.EndpointInfo { return f.infos }
func (f *fakeNode) sessions() node.SessionDiagnostics  { return f.sess }
func (f *fakeNode) now() time.Time                     { return testNow }
func (f *fakeNode) mdns() mdnsResponse {
	f.mdnsReads.Add(1)
	return f.md
}
func (f *fakeNode) advertising() bool                        { return f.md.Advertising }
func (f *fakeNode) diagnosticEvents() []node.DiagnosticEvent { return f.events }
func (f *fakeNode) surface() surface.Report                  { return f.rep }

func (f *fakeNode) endpointDetail(_ context.Context, ep datatype.EndpointNumber) (EndpointDetail, error) {
	if f.detailErr != nil {
		return EndpointDetail{}, f.detailErr
	}
	d, ok := f.details[ep]
	if !ok {
		return EndpointDetail{}, fmt.Errorf("%w: %d", ErrEndpointNotFound, ep)
	}
	return d, nil
}

// eventLog filters logged as Node.Events does: endpoint, MinNumber, then
// the newest Limit.
func (f *fakeNode) eventLog(q node.EventQuery) []EventRecord {
	f.mu.Lock()
	f.query = q
	f.mu.Unlock()
	out := []EventRecord{}
	for _, e := range f.logged {
		// 0xFFFF is go-fabric's endpoint wildcard (im/eventlog.go:443 at
		// v0.22.2), as nil is.
		if (q.Endpoint == nil || *q.Endpoint == 0xFFFF || *q.Endpoint == e.Endpoint) && e.Number >= q.MinNumber {
			out = append(out, e)
		}
	}
	if q.Limit > 0 && len(out) > q.Limit {
		out = out[len(out)-q.Limit:]
	}
	return out
}

// sampleDetails are the endpoint details of sampleNode: the lamp at
// endpoint 2 as a node serves it — an OnOff light under the Aggregator,
// its OnOff values and its BridgedDeviceBasicInformation, a semantic tag
// and a fixed label.
func sampleDetails() map[datatype.EndpointNumber]EndpointDetail {
	dv := datatype.DataVersion(41)
	agg := datatype.EndpointNumber(1)
	return map[datatype.EndpointNumber]EndpointDetail{2: {
		Number: 2, Parent: &agg, Name: "Kitchen lamp", Reachable: true, Scope: "default",
		DeviceTypes: []NodeDeviceType{{ID: 0x0100, Name: "On/Off Light", Revision: 3}, {ID: 0x0013, Name: "BridgedNode", Revision: 3}},
		Tags:        []SemanticTag{{Namespace: 7, Tag: 1, Label: "One"}},
		Labels:      []EndpointLabel{{Label: "room", Value: "Kitchen"}},
		Parts:       []datatype.EndpointNumber{},
		Clusters: []ClusterDetail{
			{
				ID: 0x0006, Name: "OnOff", Revision: 6, FeatureMap: 0x1, DataVersion: &dv,
				Features: []ClusterFeature{{Code: "LT", Title: "Lighting", Bit: 0}},
				Attributes: []ClusterAttribute{
					{ID: 0x0000, Name: "OnOff", Value: json.RawMessage(`true`)},
					{ID: 0x4000, Name: "GlobalSceneControl", Value: json.RawMessage(`true`)},
					{ID: 0x4001, Name: "OnTime", Value: json.RawMessage(`0`)},
					{ID: 0x4002, Name: "OffWaitTime", Value: json.RawMessage(`0`)},
					{ID: 0x4003, Name: "StartUpOnOff", Value: json.RawMessage(`null`)},
					{ID: 0xFFFC, Name: "FeatureMap", Value: json.RawMessage(`1`)},
					{ID: 0xFFFD, Name: "ClusterRevision", Value: json.RawMessage(`6`)},
				},
				Accepted:  []ClusterElement{{0x00, "Off"}, {0x01, "On"}, {0x02, "Toggle"}, {0x40, "OffWithEffect"}, {0x41, "OnWithRecallGlobalScene"}, {0x42, "OnWithTimedOff"}},
				Generated: []ClusterElement{},
				Events:    []ClusterElement{},
			},
			{
				ID: 0x0039, Name: "BridgedDeviceBasicInformation", Revision: 5, DataVersion: &dv,
				Features: []ClusterFeature{},
				Attributes: []ClusterAttribute{
					{ID: 0x0001, Name: "VendorName", Status: 0x01},
					{ID: 0x0005, Name: "NodeLabel", Value: json.RawMessage(`"Kitchen lamp"`)},
					{ID: 0x0011, Name: "Reachable", Value: json.RawMessage(`true`)},
					{ID: 0x0012, Name: "UniqueId", Value: json.RawMessage(`"lamp-1"`)},
				},
				Accepted: []ClusterElement{}, Generated: []ClusterElement{},
				Events: []ClusterElement{{0x03, "ReachableChanged"}},
			},
		},
	}}
}

// sampleInfos is sampleNode's endpoint tree as Node.Endpoints lists it:
// the root and the Aggregator, then the topology's lamp, sensor and the
// sensor's humidity part, each PartsList the full-family list.
func sampleInfos() []node.EndpointInfo {
	dt := func(id datatype.DeviceTypeID, rev uint16) []node.DeviceTypeInfo {
		return []node.DeviceTypeInfo{{ID: id, Revision: rev}}
	}
	return []node.EndpointInfo{
		{Endpoint: 0, Parts: []datatype.EndpointNumber{1, 2, 3, 4}, DeviceTypes: dt(0x0016, 5)},
		{Endpoint: 1, Parent: 0, HasParent: true, Parts: []datatype.EndpointNumber{2, 3, 4}, DeviceTypes: dt(0x000E, 2)},
		{Endpoint: 2, Parent: 1, HasParent: true, DeviceTypes: dt(0x0100, 3), Name: "Kitchen lamp", Key: stringKey("lamp-1"), Scope: "default"},
		{Endpoint: 3, Parent: 1, HasParent: true, Parts: []datatype.EndpointNumber{4}, DeviceTypes: dt(0x0302, 3), Name: "Hall sensor", Key: stringKey("sensor-2"), Scope: "default"},
		{Endpoint: 4, Parent: 3, HasParent: true, DeviceTypes: dt(0x0307, 3), Name: "Hall humidity", Key: stringKey("sensor-2/humidity"), Scope: "default"},
	}
}

// sampleEventLog is sampleNode's event log: the lamp went unreachable and
// back (BridgedDeviceBasicInformation ReachableChanged), the root started.
func sampleEventLog() []EventRecord {
	at := func(d time.Duration) *int64 { ms := testNow.Add(-d).UnixMilli(); return &ms }
	return []EventRecord{
		{Number: 1, Priority: "critical", Endpoint: 0, Cluster: 0x0028, Event: 0x00, Name: "StartUp", EpochMS: at(time.Hour), Data: json.RawMessage(`{"softwareVersion":1}`)},
		{Number: 7, Priority: "info", Endpoint: 2, Cluster: 0x0039, Event: 0x03, Name: "ReachableChanged", EpochMS: at(2 * time.Minute), Data: json.RawMessage(`{"reachableNewValue":false}`)},
		{Number: 9, Priority: "info", Endpoint: 2, Cluster: 0x0039, Event: 0x03, Name: "ReachableChanged", EpochMS: at(time.Minute), Data: json.RawMessage(`{"reachableNewValue":true}`)},
	}
}

// stringKey is a node.BridgedDevice key.
type stringKey string

func (k stringKey) String() string { return string(k) }

// sampleSurface is the surface report of the node-status.200 and
// node-surface.200 fixtures: an explicit level, two profiles, two
// extensions, assembled; the effective surface of the root endpoint (a
// RootNode with its Descriptor) and of the two top-level bridged
// endpoints of sampleNode ("lamp-1" on 2, "sensor-2" on 3); a silent keep
// of the root's Descriptor and a decision of each verdict the pages tell
// apart — a silent keep, a
// profile's Warn, a profile's Remove, a removal the chain kept as
// mandatory (Keep with a reason) — beside one withheld element and one
// announced change of "lamp-1" with two element changes. Every element
// carries a kind and an origin: the report's encoding has no name for
// either's zero value (go-fabric surface/element.go:137-142 at v0.22.2).
func sampleSurface() surface.Report {
	r := surface.Policies{
		Version:    surface.Matter16,
		Level:      "1.5.1",
		Profiles:   []string{"home-assistant", "apple-home"},
		Extensions: surface.NewExtensions("BD-chip-TimeSynchronization-Features", "BD-chip-Thermostat-Events"),
	}.Report()
	r.Assembled = true
	r.Effective = surface.Surface{Root: surface.Endpoint{
		// The root's key is "" (go-fabric surface/surface.go:24 at v0.22.2).
		DeviceTypes: []surface.DeviceTypeRef{{ID: 0x0016, Revision: 5}},
		Clusters: []surface.Cluster{
			{ID: 0x001D, Revision: 3, Attributes: []datatype.AttributeID{0x0000, 0x0001, 0x0002, 0x0003, 0xFFFD}},
		},
	}, Endpoints: []surface.Endpoint{
		{
			Key: "lamp-1", Number: 2,
			DeviceTypes: []surface.DeviceTypeRef{{ID: 0x0100, Revision: 4}},
			Clusters: []surface.Cluster{
				{ID: 0x0003, Revision: 6, Attributes: []datatype.AttributeID{0x0000, 0x0001, 0xFFFD}, Accepted: []datatype.CommandID{0x00}},
				{ID: 0x0006, Revision: 6, FeatureMap: 0x1, Attributes: []datatype.AttributeID{0x0000, 0x4000, 0x4003, 0xFFFC, 0xFFFD}, Accepted: []datatype.CommandID{0x00, 0x01, 0x02}},
			},
		},
		{
			Key: "sensor-2", Number: 3,
			DeviceTypes: []surface.DeviceTypeRef{{ID: 0x0302, Revision: 3}},
			Clusters: []surface.Cluster{
				{ID: 0x0402, Revision: 4, Attributes: []datatype.AttributeID{0x0000, 0x0001, 0x0002, 0xFFFD}},
			},
		},
	}}
	onOff := surface.Element{Endpoint: "lamp-1", Cluster: 0x0006, Kind: surface.KindCluster, ID: 0x0006, Provenance: surface.ProvenanceDeviceType, Mandatory: true}
	startUp := surface.Element{Endpoint: "lamp-1", Cluster: 0x0006, Kind: surface.KindAttribute, ID: 0x4003, Provenance: surface.ProvenanceHostDeclared}
	tolerance := surface.Element{Endpoint: "sensor-2", Cluster: 0x0402, Kind: surface.KindAttribute, ID: 0x0003, Provenance: surface.ProvenanceHostDeclared}
	descriptor := surface.Element{Endpoint: "", Cluster: 0x001D, Kind: surface.KindCluster, ID: 0x001D, Provenance: surface.ProvenanceDeviceType, Mandatory: true}
	r.Decisions = []surface.Decision{
		{Element: descriptor, Policy: "level", Verdict: surface.Keep},
		{Element: onOff, Policy: "level", Verdict: surface.Keep},
		{Element: startUp, Policy: "profile:apple-home", Verdict: surface.Warn, Reason: surface.Reason{Code: surface.ReasonProfileWarn, Detail: "warning (Reported) profile apple-home: not reproduced in isolation (owner report)"}},
		{Element: tolerance, Policy: "profile:home-assistant", Verdict: surface.Remove, Reason: surface.Reason{Code: surface.ReasonProfileRemove, Detail: "home-assistant: synthetic (test)"}},
		{Element: onOff, Policy: "profile:home-assistant", Verdict: surface.Keep, Reason: surface.Reason{Code: surface.ReasonMandatoryAtPin, Overruled: surface.ReasonProfileRemove, Detail: "home-assistant: synthetic (test)"}},
	}
	r.Withheld = []surface.Element{{Endpoint: "air-1", Kind: surface.KindDeviceType, ID: 0x002C, Provenance: surface.ProvenanceDeviceType, Mandatory: true}}
	r.Changed = []surface.SurfaceChange{{
		Endpoint: "lamp-1",
		Before:   [32]byte{0x1A, 0x2B, 0x3C, 0x4D, 0x5E, 0x6F},
		After:    [32]byte{0x9A, 0x8B, 0x7C, 0x6D, 0x5E, 0x4F},
		Changes: []surface.Change{
			{Endpoint: "lamp-1", Cluster: 0x0006, Kind: surface.KindCluster, ID: 0x0006, Before: surface.State{Present: true, Revisions: []uint16{5}}, After: surface.State{Present: true, Revisions: []uint16{6}}},
			{Endpoint: "lamp-1", Cluster: 0x0006, Kind: surface.KindAttribute, ID: 0x4003, After: surface.State{Present: true}},
		},
		At: testNow.Add(-time.Minute),
	}}
	return r
}

// sampleNode is a node with two fabrics, two bridged devices (one with a
// part), one session pair, an advertisement, a trace and a surface report.
func sampleNode() *fakeNode {
	return &fakeNode{
		rep:      sampleSurface(),
		details:  sampleDetails(),
		infos:    sampleInfos(),
		logged:   sampleEventLog(),
		healthOK: true, healthy: true, note: "listener ok",
		addr: "[::]:5540",
		fabricList: []node.FabricInfo{
			{
				FabricIndex: 1, FabricID: 0x0000000000000001, NodeID: 0xB2C3D4E5F6071829,
				RootPublicKey:      []byte{0x04, 0xAA, 0xBB},
				CompressedFabricID: [8]byte{0x9C, 0x71, 0xD3, 0x8F, 0xBE, 0x48, 0xF2, 0xE5},
				VendorID:           0x1349, Label: "Home",
			},
			{
				FabricIndex: 2, FabricID: 0x00000000000000AB, NodeID: 0x0000000000000042,
				RootPublicKey:      []byte{0x04, 0x01},
				CompressedFabricID: [8]byte{1, 2, 3, 4, 5, 6, 7, 8},
				VendorID:           0x6006,
			},
		},
		qr: "MT:Y.K9042C00KA0648G00", manual: "34970112332",
		boot: 1,
		// A Matter 1.5 node without TCP: the default intervals, the revisions
		// of 1.5, one path per invoke. The intervals and the one path are
		// matter.js's defaults too
		// (packages/protocol/src/session/SessionIntervals.ts and
		// SessionParameters.ts at effbe215).
		params: node.SessionParameters{
			SessionIdleInterval: 500, SessionActiveInterval: 300, SessionActiveThreshold: 4000,
			DataModelRevision: 19, InteractionModelRevision: 13, SpecificationVersion: 0x01050000,
			MaxPathsPerInvoke: 1,
		},
		topo: node.BridgeTopology{
			Aggregator: 1,
			Devices: []node.BridgedDevice{
				{
					Key: stringKey("lamp-1"), Endpoint: 2, DeviceType: 0x0100, DeviceTypeRevision: 4, Name: "Kitchen lamp", Reachable: true,
					Clusters: []node.ClusterInfo{
						{ID: 0x0003, Name: "Identify", Revision: 6},
						{ID: 0x0006, Name: "OnOff", Revision: 6},
						{ID: 0x001D, Name: "Descriptor", Revision: 3},
						{ID: 0x0039, Name: "BridgedDeviceBasicInformation", Revision: 6},
					},
				},
				{
					Key: stringKey("sensor-2"), Endpoint: 3, DeviceType: 0x0302, DeviceTypeRevision: 3, Name: "Hall sensor", Reachable: false,
					Clusters: []node.ClusterInfo{
						{ID: 0x001D, Name: "Descriptor", Revision: 3},
						{ID: 0x0039, Name: "BridgedDeviceBasicInformation", Revision: 6},
						{ID: 0x0402, Name: "TemperatureMeasurement", Revision: 6},
					},
					Parts: []node.BridgedDevice{{
						Key: stringKey("sensor-2/humidity"), Endpoint: 4, DeviceType: 0x0307, DeviceTypeRevision: 3, Name: "Hall humidity", Reachable: true,
						Clusters: []node.ClusterInfo{{ID: 0x001D, Name: "Descriptor", Revision: 3}, {ID: 0x0405, Name: "RelativeHumidityMeasurement", Revision: 5}},
					}},
				},
			},
		},
		sess: node.SessionDiagnostics{
			AsOf: testNow,
			Sessions: []node.SessionInfo{
				{
					ID: 17, FabricIndex: 1, PeerNodeID: 0x000000000001B669, LocalNodeID: 0xB2C3D4E5F6071829,
					Subscriptions: 2, LastActivity: testNow.Add(-5 * time.Second), LastPeerActivity: testNow.Add(-45 * time.Second),
					Idle: 5 * time.Second, PeerIdle: 45 * time.Second,
				},
				{
					ID: 18, FabricIndex: 0, PASE: true,
					LastActivity: testNow.Add(-2 * time.Second), LastPeerActivity: testNow.Add(-2 * time.Second),
					Idle: 2 * time.Second, PeerIdle: 2 * time.Second,
				},
			},
			Occupancy: node.Occupancy{Live: 2, Reserved: 1, Capacity: 65535, Free: 65532},
		},
		md: mdnsResponse{
			Advertising: true,
			Services: []mdnsService{{
				ServiceType: "_matter._tcp", InstanceName: "9C71D38FBE48F2E5-B2C3D4E5F6071829", HostName: "node-host",
				Port: 5540, Addresses: []string{"fe80::1"}, Subtypes: []string{"_I9C71D38FBE48F2E5"},
				TXT: map[string]string{"SII": "5000", "SAI": "300"},
			}},
			Findings: []mdnsFinding{{Severity: "warning", Code: "link_local_only", Message: "Only a link-local address is advertised.", Service: "_matter._tcp"}},
		},
		events: []node.DiagnosticEvent{
			{At: testNow.Add(-time.Minute), Kind: "pairing", Severity: "error", Message: "A controller's pairing attempt was refused.", Detail: map[string]string{"reason": "busy"}},
			{At: testNow.Add(-2 * time.Minute), Kind: "session", Severity: "info", Message: "A controller opened a session."},
		},
	}
}

// testOptions are a handler's options in token mode with testToken.
type testOptions struct {
	node     *fakeNode
	noNode   bool
	exposure ExposureProvider
	admin    func(*http.Request) bool
	// adminSecret is Options.AdminSecret (contract 0.18.0); set, the
	// handler keeps it instead of testToken.
	adminSecret string
	reassemble  func(context.Context) error
	// erase is Options.Erase (contract 0.7.0).
	erase      func(context.Context) error
	events     EventSource
	configured bool
	allowEmpty bool
	// replaceOwn is Options.ReplaceOwnWindow (issue 99).
	replaceOwn bool
	warnings   func(context.Context) []Warning
	counters   func(context.Context) []Counter
	// hostSecrets is Options.HostSecrets (contract 0.17.0).
	hostSecrets func(context.Context) []HostSecret
	// issueURL is Options.IssueURL (contract 0.24.0).
	issueURL string
	// nodeReports is Options.NodeReports (0.25.0).
	nodeReports DiagnosticReportSource
	log         *bytes.Buffer
	controller  ControllerSource
	operations  Operations
	// exposureReason is Options.ExposureReason.
	exposureReason string
	// second, when set, is a second node under the key "second" with the
	// label "Second bridge" and the kind "bridge".
	second *fakeNode
	// registry is Options.Registry and nodeConfig Options.NodeConfig
	// (contract 0.6.0).
	registry   NodeRegistry
	nodeConfig *NodeConfigView
	// allowHost is Options.AllowHost; every test handler lists
	// httptest's default Host, example.com, in Options.AllowedHosts.
	allowHost func(*http.Request) bool
}

// newTestHandler builds a handler on the fake node and returns it with its
// routes.
func newTestHandler(tb testing.TB, o testOptions) (*handler, *http.ServeMux) {
	tb.Helper()
	logger := slog.New(slog.DiscardHandler)
	if o.log != nil {
		logger = slog.New(slog.NewTextHandler(o.log, &slog.HandlerOptions{Level: slog.LevelDebug}))
	}
	// A registry needs Options.Node; the fake node replaces it below.
	var placeholder NodeSource
	if o.registry != nil {
		placeholder = stubSource{}
	}
	h, err := newHandler(Options{
		Node: placeholder, Registry: o.registry, NodeConfig: o.nodeConfig,
		Exposure: o.exposure, Admin: o.admin, AdminSecret: o.adminSecret, Reassemble: o.reassemble, Erase: o.erase, Events: o.events,
		Logger: logger, ConfiguredWindow: o.configured, AllowEmptyTopology: o.allowEmpty, ReplaceOwnWindow: o.replaceOwn,
		Warnings: o.warnings, Counters: o.counters, HostSecrets: o.hostSecrets, IssueURL: o.issueURL, NodeReports: o.nodeReports, Controller: o.controller, Operations: o.operations, ExposureReason: o.exposureReason,
		AllowedHosts: []string{"example.com"}, AllowHost: o.allowHost,
	})
	if err != nil {
		tb.Fatal(err)
	}
	if !o.noNode {
		if o.node == nil {
			o.node = sampleNode()
		}
		h.node = o.node
	}
	if o.second != nil {
		h.nodes = []nodeEntry{{key: DefaultNodeKey, port: h.node}, {key: "second", label: "Second bridge", kind: "bridge", port: o.second}}
	}
	if o.admin == nil && o.adminSecret == "" {
		h.token = testToken
	}
	h.uiVersion = "" // no release re-records the fixtures; TestStatus_NamesTheVersion asserts it
	h.fresh = func(timeout time.Duration) (node.WindowCredentials, error) {
		return node.WindowCredentials{
			Discriminator: 1234, Passcode: 20202021, PBKDFIterations: node.PBKDFIterationsMin,
			Salt: bytes.Repeat([]byte{7}, 32), Timeout: timeout,
		}, nil
	}
	mux := http.NewServeMux()
	h.register(mux)
	return h, mux
}

// do sends one request with the admin token.
func do(t *testing.T, mux http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	var rd io.Reader
	if body != "" {
		rd = strings.NewReader(body)
	}
	req := httptest.NewRequestWithContext(context.Background(), method, DefaultPrefix+path, rd)
	req.Header.Set(TokenHeader, testToken)
	req.Header.Set(RequestHeader, "1")
	if rd != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

// problemOf decodes a problem body.
func problemOf(t *testing.T, rec *httptest.ResponseRecorder) problem {
	t.Helper()
	if ct := rec.Header().Get("Content-Type"); ct != "application/problem+json" {
		t.Fatalf("content type %q, want application/problem+json; body %s", ct, rec.Body)
	}
	var p problem
	if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	return p
}

// recorder collects the events a handler publishes.
type recorder struct {
	mu     sync.Mutex
	events []Event
}

func (r *recorder) add(_ context.Context, ev Event) {
	r.mu.Lock()
	r.events = append(r.events, ev)
	r.mu.Unlock()
}

func (r *recorder) types() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]string, 0, len(r.events))
	for _, ev := range r.events {
		out = append(out, ev.Type)
	}
	return out
}

// record subscribes as a stream does: the handler's own events, the
// host's source and the node's observers.
func record(h *handler) *recorder {
	r := &recorder{}
	h.subscribe(r.add)
	return r
}

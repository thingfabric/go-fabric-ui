// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"time"

	gendiagdef "thingfabric.dev/go-fabric/cluster/spec/generaldiagnostics"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/schema"
	"thingfabric.dev/go-fabric/surface"
)

// nodePort is what the handlers read from the node, already in the shape
// they serve. nodeAdapter implements it over a [NodeSource]; the handler
// tests implement it with a fake, as loom's handler tests fake each narrow
// port (internal/north/rest/handlers/matter_test.go at b40b289a).
type nodePort interface {
	health() (healthy bool, note string, ok bool)
	localAddr() string
	fabrics(ctx context.Context) ([]node.FabricInfo, error)
	removeFabric(ctx context.Context, fabricIndex datatype.FabricIndex) error
	// window is the commissioning window as the node serves it now.
	window() node.WindowSnapshot
	openBasicWindow(ctx context.Context, creds node.WindowCredentials) error
	openOwnWindow(ctx context.Context, timeout time.Duration) error
	closeWindow(ctx context.Context) error
	setupPayload() (node.SetupPayload, error)
	pairingCodesFor(creds node.WindowCredentials) (qr, manual string, err error)
	topology() node.BridgeTopology
	// version is the Matter version the node is described in (nodeVersion).
	version() *schema.VersionProfile
	// endpointInfos is every endpoint the node serves, the root first
	// (Node.Endpoints).
	endpointInfos() []node.EndpointInfo
	sessions() node.SessionDiagnostics
	// now is the node's clock, the one the window's deadline runs on.
	now() time.Time
	// observe registers o on the node until the returned function runs.
	observe(o node.Observers) (unsubscribe func())
	// advertising is whether the node advertises (Node.MDNSEnabled), what
	// the status needs of it; mdns is the advertisement and its diagnosis,
	// which resolves addresses.
	advertising() bool
	mdns() mdnsResponse
	diagnosticEvents() []node.DiagnosticEvent
	// surface is the node's surface report (Node.Surface).
	surface() surface.Report
	// endpointDetail is one endpoint the node serves with its values
	// (readEndpointDetail); ErrEndpointNotFound for one it does not serve,
	// node.ErrNotStarted before the node started.
	endpointDetail(ctx context.Context, ep datatype.EndpointNumber) (EndpointDetail, error)
	// eventLog are the event log's records q selects, oldest first
	// (Node.Events).
	eventLog(q node.EventQuery) []EventRecord
	// onHealthSample and onDiagnosticEvent register fn until the returned
	// function runs (Node.OnHealthSample, Node.OnDiagnosticEvent).
	onHealthSample(fn func(context.Context, node.HealthSample)) (unsubscribe func())
	onDiagnosticEvent(fn func(context.Context, node.DiagnosticEvent)) (unsubscribe func())
	// attestationError, bootReason, sessionParameters and reannounce are
	// Node.AttestationError, BootReason, SessionParameters and
	// TriggerReannounce (contract 0.7.0).
	attestationError() error
	bootReason() gendiagdef.BootReasonEnum
	sessionParameters() node.SessionParameters
	reannounce(ctx context.Context)
	// reports are the node's diagnostic reports (contract 0.24.0).
	reports() DiagnosticReportSource
}

// nodeAdapter reads a [NodeSource] through the facade only.
type nodeAdapter struct{ n NodeSource }

func (a nodeAdapter) reports() DiagnosticReportSource {
	return NodeReports(a.n)
}

func (a nodeAdapter) health() (healthy bool, note string, ok bool) {
	s, ok := a.n.Health()
	return s.Healthy, s.Note, ok
}

func (a nodeAdapter) localAddr() string { return a.n.LocalAddr() }

func (a nodeAdapter) fabrics(ctx context.Context) ([]node.FabricInfo, error) {
	return a.n.FabricInfos(ctx)
}

func (a nodeAdapter) removeFabric(ctx context.Context, fabricIndex datatype.FabricIndex) error {
	return a.n.RemoveFabric(ctx, fabricIndex)
}

// window is node.Window: Open is true for whoever opened the window, the
// node's own included, which the AdministratorCommissioning snapshot reports
// as WindowNotOpen: those attributes tell of administrator windows only, as in
// matter.js
// (packages/node/src/behaviors/administrator-commissioning/AdministratorCommissioningServer.ts,
// #windowOpened :193-206 at effbe215).
func (a nodeAdapter) window() node.WindowSnapshot { return a.n.Window() }

func (a nodeAdapter) openBasicWindow(ctx context.Context, creds node.WindowCredentials) error {
	return a.n.OpenBasicWindow(ctx, creds)
}

func (a nodeAdapter) openOwnWindow(ctx context.Context, timeout time.Duration) error {
	return a.n.OpenOwnWindow(ctx, timeout)
}

func (a nodeAdapter) closeWindow(ctx context.Context) error {
	return a.n.CloseWindow(ctx)
}

func (a nodeAdapter) setupPayload() (node.SetupPayload, error) { return a.n.SetupPayload() }

func (a nodeAdapter) pairingCodesFor(creds node.WindowCredentials) (qr, manual string, err error) {
	return a.n.PairingCodesFor(creds)
}

func (a nodeAdapter) topology() node.BridgeTopology { return a.n.Topology() }

// nodeVersion is the Matter version a node's data is named by, from the
// SpecificationVersion its session parameters state: the version it was built
// at. A node that states none, a pending one, is read as a peer that states
// none, by the oldest version (schema.VersionProfileNearest).
func nodeVersion(n NodeSource) *schema.VersionProfile {
	return schema.VersionProfileNearest(n.SessionParameters().SpecificationVersion)
}

func (a nodeAdapter) version() *schema.VersionProfile { return nodeVersion(a.n) }

func (a nodeAdapter) endpointInfos() []node.EndpointInfo { return a.n.Endpoints() }

func (a nodeAdapter) sessions() node.SessionDiagnostics { return a.n.SessionDiagnostics() }

func (a nodeAdapter) now() time.Time { return a.n.Clock().Now() }

func (a nodeAdapter) observe(o node.Observers) (unsubscribe func()) { return a.n.Observe(o) }

func (a nodeAdapter) advertising() bool { return a.n.MDNSEnabled() }

// mdns reads the live advertisement and its diagnosis. Mirrors loom
// cmd/openccu-loom/daemon_matter.go:1241-1298 at b40b289a
// (matterMdnsReporter), on the facade's MDNSEnabled, MDNSServices and
// DiagnoseMDNS.
func (a nodeAdapter) mdns() mdnsResponse {
	out := mdnsResponse{Services: []mdnsService{}, Findings: []mdnsFinding{}}
	out.Advertising = a.n.MDNSEnabled()
	services := a.n.MDNSServices()
	for i := range services {
		svc := &services[i]
		addrs := make([]string, 0, len(svc.Addresses))
		for _, ip := range svc.Addresses {
			addrs = append(addrs, ip.String())
		}
		txt := make(map[string]string, len(svc.TXT))
		for _, rec := range svc.TXT {
			txt[rec.Key] = rec.Value
		}
		subtypes := append([]string{}, svc.Subtypes...)
		out.Services = append(out.Services, mdnsService{
			ServiceType:  svc.ServiceType,
			InstanceName: svc.InstanceName,
			HostName:     svc.HostName,
			Port:         svc.Port,
			Addresses:    addrs,
			Subtypes:     subtypes,
			TXT:          txt,
		})
	}
	if !out.Advertising {
		return out
	}
	for _, f := range a.n.DiagnoseMDNS() {
		out.Findings = append(out.Findings, mdnsFinding{
			Severity: string(f.Severity),
			Code:     f.Code,
			Message:  f.Message,
			Service:  f.Service,
		})
	}
	return out
}

func (a nodeAdapter) diagnosticEvents() []node.DiagnosticEvent { return a.n.DiagnosticEvents() }

func (a nodeAdapter) surface() surface.Report { return a.n.Surface() }

func (a nodeAdapter) endpointDetail(ctx context.Context, ep datatype.EndpointNumber) (EndpointDetail, error) {
	return readEndpointDetail(ctx, a.n, ep)
}

func (a nodeAdapter) onHealthSample(fn func(context.Context, node.HealthSample)) (unsubscribe func()) {
	return a.n.OnHealthSample(fn)
}

func (a nodeAdapter) onDiagnosticEvent(fn func(context.Context, node.DiagnosticEvent)) (unsubscribe func()) {
	return a.n.OnDiagnosticEvent(fn)
}

func (a nodeAdapter) attestationError() error { return a.n.AttestationError() }

func (a nodeAdapter) bootReason() gendiagdef.BootReasonEnum { return a.n.BootReason() }

func (a nodeAdapter) sessionParameters() node.SessionParameters { return a.n.SessionParameters() }

func (a nodeAdapter) reannounce(ctx context.Context) { a.n.TriggerReannounce(ctx) }

func (a nodeAdapter) eventLog(q node.EventQuery) []EventRecord {
	evs := a.n.Events(q)
	out := make([]EventRecord, 0, len(evs))
	for i := range evs {
		out = append(out, eventRecordOf(&evs[i]))
	}
	return out
}

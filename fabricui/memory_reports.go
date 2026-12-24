// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"time"

	"thingfabric.dev/go-fabric/diagreport"
)

// MemoryReports is an in-memory keeper of diagnostic reports in go-fabric's
// shape: [DiagnosticReportsOf] serves it as a [DiagnosticReportSource].
// [MemoryController] keeps its reports in one; a test or a host's
// demonstration keeps its own with [MemoryReports.Keep]. It is safe for
// concurrent use.
type MemoryReports struct {
	mu      sync.Mutex
	reports []*diagreport.Report
	fns     map[int]func(context.Context, diagreport.Summary)
	next    int
}

var _ DiagnosticReportKeeper = (*MemoryReports)(nil)

// memoryReportsPerKind is how many reports of one kind the keeper holds,
// the oldest dropped first, as go-fabric's keeper bounds each kind.
const memoryReportsPerKind = 20

// trim drops the oldest reports of kind past memoryReportsPerKind. The
// caller holds m.mu.
func (m *MemoryReports) trim(kind diagreport.Kind) {
	n := 0
	for _, r := range m.reports {
		if r.Kind == kind {
			n++
		}
	}
	if n <= memoryReportsPerKind {
		return
	}
	drop := n - memoryReportsPerKind
	kept := m.reports[:0]
	for _, r := range m.reports {
		if r.Kind == kind && drop > 0 {
			drop--
			continue
		}
		kept = append(kept, r)
	}
	clear(m.reports[len(kept):])
	m.reports = kept
}

// NewMemoryReports returns an empty keeper.
func NewMemoryReports() *MemoryReports {
	return &MemoryReports{fns: map[int]func(context.Context, diagreport.Summary){}}
}

// Keep keeps a copy of r and tells every OnDiagnosticReport callback of
// it under ctx, as go-fabric's keeper does once a report is final.
func (m *MemoryReports) Keep(ctx context.Context, r *diagreport.Report) {
	c := r.Clone()
	m.mu.Lock()
	m.reports = append(m.reports, c)
	m.trim(c.Kind)
	fns := make([]func(context.Context, diagreport.Summary), 0, len(m.fns))
	for _, fn := range m.fns {
		fns = append(fns, fn)
	}
	m.mu.Unlock()
	for _, fn := range fns {
		fn(ctx, c.Summary())
	}
}

// DiagnosticReports implements [DiagnosticReportKeeper]: the heads of
// kind ("" every kind), newest first.
func (m *MemoryReports) DiagnosticReports(kind diagreport.Kind) []diagreport.Summary {
	m.mu.Lock()
	defer m.mu.Unlock()
	var all []*diagreport.Report
	for _, r := range m.reports {
		if kind == "" || r.Kind == kind {
			all = append(all, r)
		}
	}
	slices.SortStableFunc(all, func(a, b *diagreport.Report) int { return b.Start.Compare(a.Start) })
	out := make([]diagreport.Summary, 0, len(all))
	for _, r := range all {
		out = append(out, r.Summary())
	}
	return out
}

// DiagnosticReport implements [DiagnosticReportKeeper]: a copy of the
// report id.
func (m *MemoryReports) DiagnosticReport(id string) (*diagreport.Report, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.reports {
		if r.ID == id {
			return r.Clone(), true
		}
	}
	return nil, false
}

// OnDiagnosticReport implements [DiagnosticReportKeeper].
func (m *MemoryReports) OnDiagnosticReport(fn func(ctx context.Context, s diagreport.Summary)) (unsubscribe func()) {
	m.mu.Lock()
	defer m.mu.Unlock()
	id := m.next
	m.next++
	m.fns[id] = fn
	return func() {
		m.mu.Lock()
		delete(m.fns, id)
		m.mu.Unlock()
	}
}

// --- the in-memory controller's reports ---------------------------------

// memoryModule is the module the in-memory reports name: fixed, so the
// recorded fixtures do not move with the toolchain.
var memoryModule = diagreport.Module{Version: "(devel)", GoVersion: "go1.25", OS: "linux", Arch: "amd64"}

// memorySalt keys the in-memory reports' public hashes: fixed, for the
// same reason.
var memorySalt = []byte("fabric-ui-memory")

// memoryEnvironment is the host the in-memory reports ran on.
var memoryEnvironment = diagreport.Environment{
	Interfaces: []diagreport.Interface{{
		Name: "eth0", Up: true, Multicast: true,
		Addresses: []diagreport.Address{{IP: "fe80::1", Class: diagreport.ClassLinkLocal}, {IP: "192.168.1.10", Class: diagreport.ClassIPv4Private}},
	}},
	IPv6: true, Multicast: true, MDNS: "go-fabric client/discovery", Clock: "system", Hostname: "fabric-ui",
}

// memoryReport is the frame of an in-memory report: its number n draws its
// id and its start, n seconds after memoryTime.
func memoryReport(n int, kind diagreport.Kind, outcome diagreport.Outcome) *diagreport.Report {
	start := memoryTime.Add(time.Duration(n) * time.Second)
	return &diagreport.Report{
		Schema: diagreport.SchemaID, Kind: kind, Variant: diagreport.Full, ID: fmt.Sprintf("%016x", n),
		Role: diagreport.RoleController, Start: start, End: start.Add(1500 * time.Millisecond), Outcome: outcome,
		Module: memoryModule, Environment: memoryEnvironment, Salt: memorySalt, Steps: []diagreport.Step{},
	}
}

// memoryStartupReport is the controller's start: clean, so compact.
func memoryStartupReport(n int, trigger string) *diagreport.Report {
	r := memoryReport(n, diagreport.KindStartup, diagreport.OutcomeSucceeded)
	r.Compact = true
	r.Startup = &diagreport.Startup{Trigger: trigger}
	r.Steps = []diagreport.Step{
		{Number: 1, Name: "Store", Start: r.Start, DurationMS: 12, Result: diagreport.StepSucceeded},
		{Number: 2, Name: "Network", Start: r.Start.Add(12 * time.Millisecond), DurationMS: 3, Result: diagreport.StepSucceeded},
	}
	return r
}

// memoryPairingReport is a commissioning whose search found no device:
// go-fabric's device-not-found, with its steps and an evidence sentence.
func memoryPairingReport(n int, codeKind string) *diagreport.Report {
	r := memoryReport(n, diagreport.KindPairing, diagreport.OutcomeFailed)
	r.Error = "no device answered"
	r.Failure = &diagreport.StepError{Text: "no device answered", Kinds: []diagreport.ErrorKind{diagreport.KindNoDevice}}
	r.Pairing = &diagreport.Pairing{
		Input:     diagreport.Input{Entry: "pair", CodeKind: codeKind, Transport: "search", Network: "none", SearchTimeoutMS: 60000},
		Discovery: diagreport.Discovery{Searched: true, DurationMS: 1500},
	}
	r.Steps = []diagreport.Step{{
		Number: 2, Sub: 1, Name: "Discovery", Start: r.Start, DurationMS: 1500, Result: diagreport.StepFailed,
		Error: r.Failure,
	}}
	r.Diagnosis = diagreport.Describe(diagreport.CodeDeviceNotFound)
	r.Diagnosis.Evidence = []string{"The search ran 1.5 s and found no commissionable device with the code's discriminator."}
	return r
}

// memoryReachabilityReport is an on-demand reachability report of the
// node id: a connected node needs no diagnosis; a sleeping ICD is
// icd-asleep.
func memoryReachabilityReport(n int, id string, icd bool) *diagreport.Report {
	r := memoryReport(n, diagreport.KindReachability, diagreport.OutcomeSucceeded)
	r.Reachability = &diagreport.Reachability{Trigger: diagreport.TriggerOnDemand, FabricIndex: 1, NodeID: id, Reachable: !icd, State: "connected"}
	if icd {
		r.Reachability.State = "waiting-for-discovery"
		r.Reachability.ICD = &diagreport.ReachICD{LIT: true, Registered: true}
		r.Diagnosis = diagreport.Describe(diagreport.CodeICDAsleep)
		r.Diagnosis.Evidence = []string{"The sensor sleeps between two check-ins (LIT ICD); it was not probed."}
	}
	return r
}

// memoryOTAReport is the light's update, waiting for the user's consent.
func memoryOTAReport(n int, id string) *diagreport.Report {
	r := memoryReport(n, diagreport.KindOTA, diagreport.OutcomeFailed)
	vid, pid := uint16(0xFFF1), uint16(0x8000)
	running, target := uint32(1), uint32(2)
	r.OTA = &diagreport.OTARecord{
		Trigger: diagreport.TriggerOnDemand, Side: diagreport.OTASideProvider, Peer: id, FabricIndex: 1,
		VendorID: &vid, ProductID: &pid, RunningVersion: &running, TargetVersion: &target, Consent: "obtaining",
	}
	r.Diagnosis = diagreport.Describe(diagreport.CodeOTAConsentMissing)
	r.Diagnosis.Evidence = []string{"The update to version 2 waits for the user's consent."}
	return r
}

// DiagnosticReports implements [ControllerSource]: the reports of the
// in-memory controller — its start and every failed commissioning — and
// the on-demand reachability, update and startup reports. Nil with
// NoDiagnosticReports.
func (m *MemoryController) DiagnosticReports() DiagnosticReportSource {
	if m.NoDiagnosticReports {
		return nil
	}
	return DiagnosticReportsOf(m.reports, m.diagnose)
}

// reportNumber draws the next in-memory report's number.
func (m *MemoryController) reportNumber() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.reportSeq++
	return m.reportSeq
}

// diagnose cuts the in-memory controller's on-demand reports.
func (m *MemoryController) diagnose(ctx context.Context, req DiagnoseRequest) (*diagreport.Report, error) {
	var r *diagreport.Report
	switch req.Kind {
	case DiagnoseStartup:
		r = memoryStartupReport(m.reportNumber(), diagreport.TriggerSelfTest)
	case DiagnoseReachability, DiagnoseUpdate:
		m.mu.Lock()
		n, ok := m.nodes[req.Node]
		m.mu.Unlock()
		if !ok {
			return nil, fmt.Errorf("%w: %s", ErrNodeNotFound, hex64(req.Node))
		}
		if req.Kind == DiagnoseReachability {
			r = memoryReachabilityReport(m.reportNumber(), hex64(req.Node), n.Properties().LongIdleTimeOperating)
			break
		}
		if !slices.ContainsFunc(m.updates.Queue(), func(u PendingUpdate) bool { return u.NodeID == req.Node }) {
			return nil, diagreport.ErrNoRecord
		}
		r = memoryOTAReport(m.reportNumber(), hex64(req.Node))
	default:
		return nil, fmt.Errorf("%w: the controller does not cut %q on demand", ErrInvalidArgument, req.Kind)
	}
	m.reports.Keep(ctx, r)
	return r, nil
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 SukramJ.

package gofabric

import (
	"context"
	"errors"
	"fmt"

	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/diagreport"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// DiagnosticReports is the controller's diagnostic reports (contract
// 0.24.0) over go-fabric's keeper (Controller.DiagnosticReports,
// DiagnosticReport and OnDiagnosticReport, controller/diagreport_keep.go
// at v0.40.0), with the on-demand reachability, update and startup
// reports.
func (s *source) DiagnosticReports() fabricui.DiagnosticReportSource {
	return fabricui.DiagnosticReportsOf(s.ctrl, s.diagnose)
}

// diagnose cuts one of the controller's on-demand reports:
// Controller.DiagnoseReachability and DiagnoseUpdate of a commissioned
// node (controller/diagreport_reach_report.go:41 and
// diagreport_ota.go:218), DiagnoseStartup (diagreport_startup.go:93).
// go-fabric's ErrNoRecorder and ErrNoRecord pass through:
// fabricui.DiagnosticReportsOf maps them.
func (s *source) diagnose(ctx context.Context, req fabricui.DiagnoseRequest) (*diagreport.Report, error) {
	if req.Kind == fabricui.DiagnoseStartup {
		return s.ctrl.DiagnoseStartup(ctx)
	}
	if req.Kind != fabricui.DiagnoseReachability && req.Kind != fabricui.DiagnoseUpdate {
		return nil, fmt.Errorf("%w: the controller does not cut %q on demand", fabricui.ErrInvalidArgument, req.Kind)
	}
	n, ok := s.lookup(req.Node)
	if !ok {
		return nil, fmt.Errorf("%w: %016X", fabricui.ErrNodeNotFound, uint64(req.Node))
	}
	var r *diagreport.Report
	var err error
	if req.Kind == fabricui.DiagnoseReachability {
		r, err = s.ctrl.DiagnoseReachability(ctx, n.n)
	} else {
		r, err = s.ctrl.DiagnoseUpdate(ctx, n.n)
	}
	if errors.Is(err, client.ErrNotCommissioned) {
		// Decommissioned between the lookup and the cut.
		return nil, fmt.Errorf("%w: %w", fabricui.ErrNodeNotFound, err)
	}
	return r, err
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"context"
	"errors"
	"fmt"

	"thingfabric.dev/go-fabric/controller"
	"thingfabric.dev/go-fabric/controller/client"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/diagreport"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// ControllerReports is ctrl's [fabricui.DiagnosticReportSource], the one
// the controller routes serve: ctrl's kept reports (go-fabric's keeper,
// Controller.DiagnosticReports, DiagnosticReport and OnDiagnosticReport,
// controller/diagreport_keep.go at v0.40.0), and the on-demand cuts of
// startup, and of reachability and update of a commissioned node, with
// ctrl's refusals mapped onto [fabricui.ErrInvalidArgument],
// [fabricui.ErrNodeNotFound], [fabricui.ErrNoRecord] and
// [fabricui.ErrNotImplemented]. It is the controller's twin of
// [fabricui.NodeReports]: a host that offers the reports on another
// surface (its own API, an assistant's tools) reads them through it, so
// every surface answers the same kinds with the same refusals, with or
// without the pages.
func ControllerReports(ctrl *controller.Controller) fabricui.DiagnosticReportSource {
	return fabricui.DiagnosticReportsOf(ctrl, controllerDiagnose(ctrl))
}

// DiagnosticReports is the controller's diagnostic reports (contract
// 0.24.0): [ControllerReports] over the adapter's controller.
func (s *source) DiagnosticReports() fabricui.DiagnosticReportSource {
	return ControllerReports(s.ctrl)
}

// controllerDiagnose cuts one of ctrl's on-demand reports:
// Controller.DiagnoseReachability and DiagnoseUpdate of a commissioned
// node (go-fabric controller/diagreport_reach_report.go:41 and
// controller/diagreport_ota.go:219 at v0.46.0), DiagnoseStartup
// (controller/diagreport_startup.go:92 at v0.46.0).
// go-fabric's ErrNoRecorder and ErrNoRecord pass through:
// fabricui.DiagnosticReportsOf maps them.
func controllerDiagnose(ctrl *controller.Controller) func(context.Context, fabricui.DiagnoseRequest) (*diagreport.Report, error) {
	return func(ctx context.Context, req fabricui.DiagnoseRequest) (*diagreport.Report, error) {
		if req.Kind == fabricui.DiagnoseStartup {
			return ctrl.DiagnoseStartup(ctx)
		}
		if req.Kind != fabricui.DiagnoseReachability && req.Kind != fabricui.DiagnoseUpdate {
			return nil, fmt.Errorf("%w: the controller does not cut %q on demand", fabricui.ErrInvalidArgument, req.Kind)
		}
		n := commissioned(ctrl, req.Node)
		if n == nil {
			return nil, fmt.Errorf("%w: %016X", fabricui.ErrNodeNotFound, uint64(req.Node))
		}
		var r *diagreport.Report
		var err error
		if req.Kind == fabricui.DiagnoseReachability {
			r, err = ctrl.DiagnoseReachability(ctx, n)
		} else {
			r, err = ctrl.DiagnoseUpdate(ctx, n)
		}
		if errors.Is(err, client.ErrNotCommissioned) {
			// Decommissioned between the lookup and the cut.
			return nil, fmt.Errorf("%w: %w", fabricui.ErrNodeNotFound, err)
		}
		return r, err
	}
}

// commissioned is ctrl's commissioned node id; nil for none, and before
// the controller holds a fabric.
func commissioned(ctrl *controller.Controller, id datatype.NodeID) *client.Node {
	f, reg := ctrl.Fabric(), ctrl.Registry()
	if f == nil || reg == nil {
		return nil
	}
	n := reg.GetByAddress(f.AddressOf(id))
	if n == nil || !n.IsCommissioned() {
		return nil
	}
	return n
}

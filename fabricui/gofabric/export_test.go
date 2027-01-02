// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"thingfabric.dev/go-fabric/datatype"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// WaitLabelPush waits until the label push worker of src is idle: every
// round asked for has run. The caller sets no label meanwhile.
func WaitLabelPush(src fabricui.ControllerSource) {
	src.(*source).pushes.Wait()
}

// WithdrawAfter is Withdraw of node id with between run after the node's
// lookup.
func WithdrawAfter(src fabricui.ControllerSource, id datatype.NodeID, version uint32, between func()) error {
	s := src.(*source)
	n, ok := s.lookup(id)
	if !ok {
		return fabricui.ErrNodeNotFound
	}
	between()
	return newUpdates(s, s.ctrl.SoftwareUpdates()).withdraw(n, version)
}

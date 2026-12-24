// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"os"
	"testing"

	"thingfabric.dev/go-fabric-ui/fabricui"
	"thingfabric.dev/go-fabric-ui/internal/statusguard"
)

// TestMain runs the adapter's tests through the status guard: a status only
// the real adapter's errors produce must be declared for its operation too.
func TestMain(m *testing.M) {
	os.Exit(statusguard.Main(m, "../../contract/openapi.yaml", fabricui.DefaultPrefix))
}

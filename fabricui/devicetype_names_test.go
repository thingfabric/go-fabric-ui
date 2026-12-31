// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"testing"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"
)

func TestDeviceTypeName(t *testing.T) {
	for _, tc := range []struct {
		name string
		id   datatype.DeviceTypeID
		want string
	}{
		{"no device type", 0, ""},
		{"operator label", 0x0100, "On/Off Light"},
		{"schema name", 0x0301, "Thermostat"},
		{"unknown id in hex", 0xABCD, "0xABCD"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := deviceTypeName(schema.VersionProfileNearest(0), tc.id); got != tc.want {
				t.Errorf("deviceTypeName(0x%04X) = %q, want %q", tc.id, got, tc.want)
			}
		})
	}
}

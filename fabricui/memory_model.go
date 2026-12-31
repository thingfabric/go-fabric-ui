// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"fmt"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"
)

const (
	memoryIdentify datatype.ClusterID = 0x0003
	memoryOnOff    datatype.ClusterID = 0x0006
)

// ClusterModel is the definition of the two clusters the in-memory light can
// be commanded on, as the gofabric adapter answers them
// (TestClusterModel_MemoryIsTheDefinition holds them together): Matter
// 1.6's whatever the version, for its nodes state none newer.
func (m *MemoryController) ClusterModel(_ *schema.VersionProfile, cluster datatype.ClusterID) (ClusterModel, error) {
	u16 := ModelValue{Kind: ModelUint, Type: "uint16", Min: "0", Max: "65535"}
	flag := ModelValue{Kind: ModelBool, Type: "bool"}
	seconds := ModelValue{Kind: ModelUint, Type: "uint16", Min: "0", Max: "65534", Constraint: "max 65534"}
	const operate, manage = datatype.PrivilegeOperate, datatype.PrivilegeManage
	switch cluster {
	case memoryIdentify:
		return ClusterModel{
			ID: cluster, Name: "Identify", Revision: 6,
			Attributes: []ModelAttribute{
				{ID: 0x0000, Name: "IdentifyTime", Writable: true, WritePrivilege: operate, Value: u16},
				{ID: 0x0001, Name: "IdentifyType", WritePrivilege: operate, Value: modelEnum("IdentifyTypeEnum", "None", "LightOutput", "VisibleIndicator", "AudibleBeep", "Display", "Actuator")},
			},
			Accepted: []ModelCommand{
				{ID: 0x00, Name: "Identify", Privilege: manage, Fields: []ModelField{{ID: 0, Name: "identifyTime", Mandatory: true, Value: u16}}},
				{ID: 0x40, Name: "TriggerEffect", Privilege: manage, Fields: []ModelField{
					{ID: 0, Name: "effectIdentifier", Mandatory: true, Value: ModelValue{Kind: ModelEnum, Type: "EffectIdentifierEnum", Values: []ModelEnumValue{
						{0, "Blink"}, {1, "Breathe"}, {2, "Okay"}, {11, "ChannelChange"}, {254, "FinishEffect"}, {255, "StopEffect"},
					}}},
					{ID: 1, Name: "effectVariant", Mandatory: true, Value: modelEnum("EffectVariantEnum", "Default")},
				}},
			},
		}, nil
	case memoryOnOff:
		startUp := modelEnum("StartUpOnOffEnum", "Off", "On", "Toggle")
		startUp.Nullable = true
		return ClusterModel{
			ID: cluster, Name: "OnOff", Revision: 6,
			Attributes: []ModelAttribute{
				{ID: 0x0000, Name: "OnOff", WritePrivilege: operate, Value: flag},
				{ID: 0x4000, Name: "GlobalSceneControl", WritePrivilege: operate, Value: flag},
				{ID: 0x4001, Name: "OnTime", Writable: true, WritePrivilege: operate, Value: u16},
				{ID: 0x4002, Name: "OffWaitTime", Writable: true, WritePrivilege: operate, Value: u16},
				{ID: 0x4003, Name: "StartUpOnOff", Writable: true, WritePrivilege: manage, Value: startUp},
			},
			Accepted: []ModelCommand{
				{ID: 0x00, Name: "Off", Privilege: operate, Fields: []ModelField{}},
				{ID: 0x01, Name: "On", Privilege: operate, Fields: []ModelField{}},
				{ID: 0x02, Name: "Toggle", Privilege: operate, Fields: []ModelField{}},
				{ID: 0x40, Name: "OffWithEffect", Privilege: operate, Fields: []ModelField{
					{ID: 0, Name: "effectIdentifier", Mandatory: true, Value: modelEnum("EffectIdentifierEnum", "DelayedAllOff", "DyingLight")},
					{ID: 1, Name: "effectVariant", Mandatory: true, Value: ModelValue{Kind: ModelUint, Type: "enum8", Min: "0", Max: "255"}},
				}},
				{ID: 0x41, Name: "OnWithRecallGlobalScene", Privilege: operate, Fields: []ModelField{}},
				{ID: 0x42, Name: "OnWithTimedOff", Privilege: operate, Fields: []ModelField{
					{ID: 0, Name: "onOffControl", Mandatory: true, Value: ModelValue{
						Kind: ModelBitmap, Type: "OnOffControlBitmap", Constraint: "0 to 1", Members: []ModelBitmapMember{{Name: "AcceptOnlyWhenOn", Bit: 0, Width: 1}},
					}},
					{ID: 1, Name: "onTime", Mandatory: true, Value: seconds},
					{ID: 2, Name: "offWaitTime", Mandatory: true, Value: seconds},
				}},
			},
		}, nil
	}
	return ClusterModel{}, fmt.Errorf("%w: no definition of 0x%04X", ErrClusterNotFound, cluster)
}

// modelEnum is an enum whose values count from 0.
func modelEnum(name string, values ...string) ModelValue {
	v := ModelValue{Kind: ModelEnum, Type: name}
	for i, n := range values {
		v.Values = append(v.Values, ModelEnumValue{Value: uint64(i), Name: n}) //nolint:gosec // G115: an index
	}
	return v
}

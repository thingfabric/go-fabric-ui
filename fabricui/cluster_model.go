// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"encoding/json"
	"math"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// ClusterModel is the data model's definition of one cluster (contract
// 0.29.0), as far as a form needs it.
type ClusterModel struct {
	ID   datatype.ClusterID
	Name string
	// Revision is 0 where the definition's source states none.
	Revision   uint16
	Attributes []ModelAttribute
	// Accepted are the commands a client sends, Generated those the cluster
	// answers with.
	Accepted, Generated []ModelCommand
	// Structs are the structs the values name, each once.
	Structs []ModelStruct
}

// ModelAttribute is one attribute of a [ClusterModel].
type ModelAttribute struct {
	ID       datatype.AttributeID
	Name     string
	Writable bool
	// WritePrivilege is what a write needs; Timed whether it must be timed.
	WritePrivilege datatype.Privilege
	Timed          bool
	Value          ModelValue
}

// ModelCommand is one command of a [ClusterModel].
type ModelCommand struct {
	ID   datatype.CommandID
	Name string
	// Privilege is what an invoke needs; Timed whether it must be timed.
	Privilege datatype.Privilege
	Timed     bool
	Fields    []ModelField
}

// ModelStruct is a named struct; a [ModelValue] names it.
type ModelStruct struct {
	Name   string
	Fields []ModelField
}

// ModelField is a member of a struct or a command's payload.
type ModelField struct {
	ID uint32
	// Name is the member's key in the JSON values ("identifyTime").
	Name string
	// Mandatory is false for a field that depends on a feature.
	Mandatory bool
	Value     ModelValue
}

// ModelKind is the shape of a value, as the contract names it.
type ModelKind string

// The kinds of a [ModelValue].
const (
	ModelAny    ModelKind = "any"
	ModelBool   ModelKind = "bool"
	ModelUint   ModelKind = "uint"
	ModelInt    ModelKind = "int"
	ModelFloat  ModelKind = "float"
	ModelString ModelKind = "string"
	ModelBytes  ModelKind = "bytes"
	ModelEnum   ModelKind = "enum"
	ModelBitmap ModelKind = "bitmap"
	ModelObject ModelKind = "struct"
	ModelList   ModelKind = "list"
)

// ModelValue is the type of a value.
type ModelValue struct {
	Kind ModelKind
	// Type is the name the model gives the type ("percent").
	Type             string
	Nullable, Secret bool
	// Min and Max bound a number, in decimal; empty for none.
	Min, Max string
	// MinLength and MaxLength bound a string's or octet string's bytes or a
	// list's entries; nil for none.
	MinLength, MaxLength *int64
	// Constraint is the constraint as the model writes it.
	Constraint string
	// Default is the model's default as JSON, nil for none.
	Default json.RawMessage
	// Values are an enum's, Members a bitmap's.
	Values  []ModelEnumValue
	Members []ModelBitmapMember
	// Struct names the [ModelStruct] of a struct, empty for one the model
	// does not describe.
	Struct string
	// Entry is the type of a list's entries.
	Entry *ModelValue
}

// ModelEnumValue is one value of an enum.
type ModelEnumValue struct {
	Value uint64
	Name  string
}

// ModelBitmapMember is a flag, or a number of several bits, of a bitmap.
type ModelBitmapMember struct {
	Name       string
	Bit, Width uint
}

// GetClusterModel serves a cluster's definition; no node is asked.
func (s *controllerServer) GetClusterModel(_ context.Context, req api.GetClusterModelRequestObject) (api.GetClusterModelResponseObject, error) {
	id, err := parseHex32[datatype.ClusterID]("cluster_hex", req.ClusterHex)
	if err != nil {
		return nil, err
	}
	stated, err := specificationVersion(req.Params.SpecificationVersion)
	if err != nil {
		return nil, err
	}
	m, err := s.src.ClusterModel(schema.VersionProfileNearest(stated), id)
	if err != nil {
		return nil, declared(err, []error{ErrClusterNotFound})
	}
	out := api.GetClusterModel200JSONResponse{
		ID: int64(m.ID), IDHex: hexID(m.ID), Name: m.Name, Revision: int(m.Revision),
		Attributes: []api.ModelAttribute{}, Accepted: modelCommands(m.Accepted), Generated: modelCommands(m.Generated), Structs: []api.ModelStruct{},
	}
	for i := range m.Attributes {
		a := &m.Attributes[i]
		out.Attributes = append(out.Attributes, api.ModelAttribute{
			ID: int64(a.ID), IDHex: hexID(a.ID), Name: a.Name, Writable: a.Writable,
			WritePrivilege: modelPrivilege(a.WritePrivilege), Timed: a.Timed, Value: modelValue(a.Value),
		})
	}
	for _, st := range m.Structs {
		out.Structs = append(out.Structs, api.ModelStruct{Name: st.Name, Fields: modelFields(st.Fields)})
	}
	return out, nil
}

// specificationVersion is the query's specification_version; 0, a node that
// states none, when absent.
func specificationVersion(v *int64) (uint32, error) {
	if v == nil {
		return 0, nil
	}
	if *v < 0 || *v > math.MaxUint32 {
		return 0, badRequest("specification_version: %d is not a uint32", *v)
	}
	return uint32(*v), nil
}

func modelPrivilege(p datatype.Privilege) api.ModelPrivilege {
	switch p {
	case datatype.PrivilegeAdminister:
		return api.ModelPrivilegeAdminister
	case datatype.PrivilegeManage:
		return api.ModelPrivilegeManage
	case datatype.PrivilegeOperate:
		return api.ModelPrivilegeOperate
	default:
		return api.ModelPrivilegeView
	}
}

func modelCommands(in []ModelCommand) []api.ModelCommand {
	out := make([]api.ModelCommand, 0, len(in))
	for _, c := range in {
		out = append(out, api.ModelCommand{
			ID: int64(c.ID), IDHex: hexID(c.ID), Name: c.Name, Privilege: modelPrivilege(c.Privilege), Timed: c.Timed, Fields: modelFields(c.Fields),
		})
	}
	return out
}

func modelFields(in []ModelField) []api.ModelField {
	out := make([]api.ModelField, 0, len(in))
	for i := range in {
		f := &in[i]
		out = append(out, api.ModelField{ID: int(f.ID), Name: f.Name, Mandatory: f.Mandatory, Value: modelValue(f.Value)})
	}
	return out
}

func modelValue(v ModelValue) api.ModelValue {
	out := api.ModelValue{
		Kind: api.ModelValueKind(v.Kind), Type: v.Type, Nullable: v.Nullable, Secret: v.Secret,
		Min: optString(v.Min), Max: optString(v.Max), MinLength: v.MinLength, MaxLength: v.MaxLength,
		Constraint: optString(v.Constraint), Struct: optString(v.Struct),
	}
	if v.Default != nil {
		out.Default = ptr(v.Default)
	}
	if v.Kind == ModelEnum {
		vs := make([]api.ModelEnumValue, 0, len(v.Values))
		for _, e := range v.Values {
			vs = append(vs, api.ModelEnumValue{Value: int64(e.Value), Name: e.Name}) //nolint:gosec // G115: an enum has at most 16 bits
		}
		out.Values = &vs
	}
	if v.Kind == ModelBitmap {
		ms := make([]api.ModelBitmapMember, 0, len(v.Members))
		for _, m := range v.Members {
			ms = append(ms, api.ModelBitmapMember{Name: m.Name, Bit: int(m.Bit), Width: int(m.Width)}) //nolint:gosec // G115: at most 64
		}
		out.Members = &ms
	}
	if v.Entry != nil {
		out.Entry = ptr(modelValue(*v.Entry))
	}
	return out
}

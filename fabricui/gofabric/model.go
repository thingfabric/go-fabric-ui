// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"

	"thingfabric.dev/go-fabric/cluster/spec"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// modelAttribute is the definition of an attribute in version: the cluster's own, else
// one a host registered for a vendor ([spec.RegisterExtension]).
func modelAttribute(version *schema.VersionProfile, cluster datatype.ClusterID, id datatype.AttributeID) *spec.Attribute {
	if def := spec.DefinitionsOf(version).Cluster(cluster); def != nil {
		if a := def.Attribute(id); a != nil {
			return a
		}
	}
	for _, x := range spec.ExtensionsOf(cluster) {
		if a := x.Attribute(id); a != nil {
			return a
		}
	}
	return nil
}

// modelCommand is the definition of a command, as modelAttribute's.
func modelCommand(version *schema.VersionProfile, cluster datatype.ClusterID, id datatype.CommandID, dir spec.Direction) *spec.Command {
	if def := spec.DefinitionsOf(version).Cluster(cluster); def != nil {
		if c := def.Command(id, dir); c != nil {
			return c
		}
	}
	for _, x := range spec.ExtensionsOf(cluster) {
		if c := x.Command(id, dir); c != nil {
			return c
		}
	}
	return nil
}

// ClusterModel is the definition of a cluster in version, generated or
// registered for a vendor (go-fabric cluster/spec), with its registered
// extensions.
func (s *source) ClusterModel(version *schema.VersionProfile, cluster datatype.ClusterID) (fabricui.ClusterModel, error) {
	def, exts := spec.DefinitionsOf(version).Cluster(cluster), spec.ExtensionsOf(cluster)
	if def == nil && len(exts) == 0 {
		return fabricui.ClusterModel{}, fmt.Errorf("%w: no definition of 0x%04X in Matter %s", fabricui.ErrClusterNotFound, cluster, version.Line())
	}
	b := modelBuilder{out: fabricui.ClusterModel{ID: cluster}, names: map[*spec.Struct]string{}, taken: map[string]bool{}}
	if def != nil {
		b.out.Name, b.out.Revision = def.Name, def.Revision
		b.add(def.Attributes, def.Commands)
	}
	for _, x := range exts {
		if b.out.Name == "" {
			b.out.Name = x.Name
		}
		b.add(x.Attributes, x.Commands)
	}
	return b.out, nil
}

// modelBuilder collects a cluster's definition; names has the structs seen, so
// that one is listed once and one that holds itself ends.
type modelBuilder struct {
	out   fabricui.ClusterModel
	names map[*spec.Struct]string
	taken map[string]bool
}

func (b *modelBuilder) add(attrs []spec.Attribute, cmds []spec.Command) {
	for i := range attrs {
		a := &attrs[i]
		b.out.Attributes = append(b.out.Attributes, fabricui.ModelAttribute{
			ID: a.ID, Name: a.Name, Writable: a.Writable(), WritePrivilege: a.Access.WritePrivilege(), Timed: a.Access.Timed,
			Value: b.value(spec.AttributeField(a), a.Default),
		})
	}
	for i := range cmds {
		c := &cmds[i]
		m := fabricui.ModelCommand{
			ID: c.ID, Name: c.Name, Privilege: c.Access.WritePrivilege(), Timed: c.Access.Timed, Fields: b.fields(c.Fields),
		}
		if c.Direction == spec.Request {
			b.out.Accepted = append(b.out.Accepted, m)
		} else {
			b.out.Generated = append(b.out.Generated, m)
		}
	}
}

func (b *modelBuilder) fields(in []spec.Field) []fabricui.ModelField {
	out := make([]fabricui.ModelField, 0, len(in))
	for i := range in {
		f := &in[i]
		out = append(out, fabricui.ModelField{ID: f.ID, Name: spec.PropertyName(f.Name), Mandatory: f.Mandatory(), Value: b.value(f, f.Default)})
	}
	return out
}

// structName lists st once and answers the name it is listed under. Two
// structs of one name are told apart by a number.
func (b *modelBuilder) structName(st *spec.Struct) string {
	if n, ok := b.names[st]; ok {
		return n
	}
	name := st.Name
	for i := 2; b.taken[name]; i++ {
		name = fmt.Sprintf("%s#%d", st.Name, i)
	}
	b.names[st], b.taken[name] = name, true
	at := len(b.out.Structs)
	b.out.Structs = append(b.out.Structs, fabricui.ModelStruct{Name: name})
	fields := b.fields(st.Fields)
	b.out.Structs[at].Fields = fields
	return name
}

var modelKinds = map[spec.Kind]fabricui.ModelKind{
	spec.KindAny: fabricui.ModelAny, spec.KindBool: fabricui.ModelBool, spec.KindUint: fabricui.ModelUint, spec.KindInt: fabricui.ModelInt,
	spec.KindFloat32: fabricui.ModelFloat, spec.KindFloat64: fabricui.ModelFloat, spec.KindString: fabricui.ModelString,
	spec.KindBytes: fabricui.ModelBytes, spec.KindEnum: fabricui.ModelEnum, spec.KindBitmap: fabricui.ModelBitmap,
	spec.KindStruct: fabricui.ModelObject, spec.KindList: fabricui.ModelList,
}

func (b *modelBuilder) value(f *spec.Field, def spec.Default) fabricui.ModelValue {
	t := f.Type
	v := fabricui.ModelValue{
		Kind: modelKinds[t.Kind], Type: t.Name, Nullable: f.Quality.Nullable, Secret: f.Secret, Default: defaultJSON(def),
	}
	// "desc" says the constraint is prose, which tells a reader nothing.
	if !f.Constraint.Desc {
		v.Constraint = f.Constraint.Text
	}
	lo, hi := constraintBounds(&f.Constraint)
	switch t.Kind {
	case spec.KindUint, spec.KindInt:
		v.Min, v.Max = widthBounds(t, f.Quality.Nullable)
		if lo != nil {
			v.Min = strconv.FormatInt(*lo, 10)
		}
		if hi != nil {
			v.Max = strconv.FormatInt(*hi, 10)
		}
	case spec.KindFloat32, spec.KindFloat64:
		if lo != nil {
			v.Min = strconv.FormatInt(*lo, 10)
		}
		if hi != nil {
			v.Max = strconv.FormatInt(*hi, 10)
		}
	case spec.KindString, spec.KindBytes, spec.KindList:
		v.MinLength, v.MaxLength = lo, hi
		if t.Entry != nil {
			e := b.value(t.Entry, t.Entry.Default)
			v.Entry = &e
		}
	case spec.KindEnum:
		if t.Enum != nil {
			for i := range t.Enum.Values {
				e := &t.Enum.Values[i]
				v.Values = append(v.Values, fabricui.ModelEnumValue{Value: e.Value, Name: e.Name})
			}
		}
	case spec.KindBitmap:
		if t.Bitmap != nil {
			for i := range t.Bitmap.Members {
				m := &t.Bitmap.Members[i]
				v.Members = append(v.Members, fabricui.ModelBitmapMember{Name: m.Name, Bit: m.Bit, Width: m.Width})
			}
		}
	case spec.KindStruct:
		if t.Struct != nil {
			v.Struct = b.structName(t.Struct)
		}
	case spec.KindAny, spec.KindBool:
	}
	return v
}

// widthBounds is the range an integer's width holds.
func widthBounds(t spec.Type, nullable bool) (lo, hi string) {
	bits := t.Bits
	if bits == 0 {
		bits = 64
	}
	if t.Kind == spec.KindUint {
		return "0", strconv.FormatUint(spec.UintMax(bits, nullable), 10)
	}
	l, h := spec.IntRange(bits, nullable)
	return strconv.FormatInt(l, 10), strconv.FormatInt(h, 10)
}

// constraintBounds are the numbers a constraint states, nil for a side it
// leaves open or that depends on another value. Of alternatives ("0, 2 to 5")
// it is the range that holds them all.
func constraintBounds(c *spec.Constraint) (lo, hi *int64) {
	if len(c.Parts) > 0 {
		for i := range c.Parts {
			l, h := constraintBounds(&c.Parts[i])
			if i == 0 {
				lo, hi = l, h
				continue
			}
			lo, hi = outer(lo, l, func(a, b int64) int64 { return min(a, b) }), outer(hi, h, func(a, b int64) int64 { return max(a, b) })
		}
		return lo, hi
	}
	if c.Value != nil {
		return boundInt(c.Value), boundInt(c.Value)
	}
	return boundInt(c.Min), boundInt(c.Max)
}

func outer(a, b *int64, pick func(a, b int64) int64) *int64 {
	if a == nil || b == nil {
		return nil
	}
	v := pick(*a, *b)
	return &v
}

func boundInt(b *spec.Bound) *int64 {
	if !b.IsInt() {
		return nil
	}
	v := b.Int
	return &v
}

// defaultJSON is a default as JSON; nil for none, for one that names another
// value, for a struct's, and for an integer a float64 does not hold exactly.
func defaultJSON(d spec.Default) json.RawMessage {
	switch d := d.(type) {
	case spec.NumberDefault:
		f := float64(d)
		if math.Abs(f) > 1<<53 || math.IsNaN(f) {
			return nil
		}
		return json.RawMessage(strconv.FormatFloat(f, 'f', -1, 64))
	case spec.BoolDefault:
		return json.RawMessage(strconv.FormatBool(bool(d)))
	case spec.StringDefault:
		raw, err := json.Marshal(string(d))
		if err != nil {
			return nil
		}
		return raw
	case spec.NullDefault:
		return json.RawMessage("null")
	case spec.EmptyListDefault:
		return json.RawMessage("[]")
	}
	return nil
}

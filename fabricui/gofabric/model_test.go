// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"errors"
	"reflect"
	"slices"
	"testing"

	"thingfabric.dev/go-fabric/cluster/spec"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/fabricui"
)

// matter16 is the version the definitions below are read in.
var matter16 = schema.VersionProfileNearest(0)

func clusterModel(t *testing.T, version *schema.VersionProfile, id datatype.ClusterID) fabricui.ClusterModel {
	t.Helper()
	m, err := (&source{}).ClusterModel(version, id)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func modelCmd(t *testing.T, in []fabricui.ModelCommand, name string) fabricui.ModelCommand {
	t.Helper()
	i := slices.IndexFunc(in, func(c fabricui.ModelCommand) bool { return c.Name == name })
	if i < 0 {
		t.Fatalf("no command %s", name)
	}
	return in[i]
}

func modelField(t *testing.T, in []fabricui.ModelField, name string) fabricui.ModelField {
	t.Helper()
	i := slices.IndexFunc(in, func(f fabricui.ModelField) bool { return f.Name == name })
	if i < 0 {
		t.Fatalf("no field %s", name)
	}
	return in[i]
}

// The in-memory controller's definitions, which the contract's fixtures and
// the pages' tests are recorded from, are the generated ones.
func TestClusterModel_MemoryIsTheDefinition(t *testing.T) {
	for _, id := range []datatype.ClusterID{0x0003, 0x0006} {
		want := clusterModel(t, matter16, id)
		got, err := fabricui.NewMemoryController().ClusterModel(matter16, id)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("0x%04X:\n got %+v\nwant %+v", id, got, want)
		}
	}
}

// Every definition there is has a model whose references hold: a struct value
// names a listed struct, a list has its entries' type, and each struct is
// listed once.
func TestClusterModel_EveryDefinition(t *testing.T) {
	for _, version := range schema.VersionProfiles() {
		t.Run(version.Line(), func(t *testing.T) { everyDefinition(t, version) })
	}
}

func everyDefinition(t *testing.T, version *schema.VersionProfile) {
	t.Helper()
	n := 0
	for id := range datatype.ClusterID(0x10000) {
		if spec.DefinitionsOf(version).Cluster(id) == nil {
			continue
		}
		n++
		m := clusterModel(t, version, id)
		listed := map[string]bool{}
		for _, s := range m.Structs {
			if listed[s.Name] {
				t.Errorf("%s: struct %s is listed twice", m.Name, s.Name)
			}
			listed[s.Name] = true
		}
		var check func(where string, v fabricui.ModelValue)
		check = func(where string, v fabricui.ModelValue) {
			switch {
			case v.Kind == "":
				t.Errorf("%s: no kind", where)
			case v.Struct != "" && !listed[v.Struct]:
				t.Errorf("%s: struct %s is not listed", where, v.Struct)
			case v.Kind == fabricui.ModelList && v.Entry == nil:
				t.Errorf("%s: a list without an entry", where)
			}
			if v.Entry != nil {
				check(where+"[]", *v.Entry)
			}
		}
		fields := func(where string, in []fabricui.ModelField) {
			for i := range in {
				check(where+"."+in[i].Name, in[i].Value)
			}
		}
		for i := range m.Attributes {
			check(m.Name+"."+m.Attributes[i].Name, m.Attributes[i].Value)
		}
		for _, c := range slices.Concat(m.Accepted, m.Generated) {
			fields(m.Name+"."+c.Name, c.Fields)
		}
		for _, s := range m.Structs {
			fields(m.Name+"."+s.Name, s.Fields)
		}
	}
	if n == 0 {
		t.Fatal("no definition is registered")
	}
}

// What a form and the confirmation rest on, at DoorLock: timed, privilege,
// secret, bounds of the constraint and of the width, a nullable's width.
func TestClusterModel_DoorLock(t *testing.T) {
	m := clusterModel(t, matter16, 0x0101)
	unlock := modelCmd(t, m.Accepted, "UnlockDoor")
	if !unlock.Timed || unlock.Privilege != datatype.PrivilegeOperate {
		t.Errorf("UnlockDoor %+v", unlock)
	}
	if pin := modelField(t, unlock.Fields, "pinCode"); !pin.Value.Secret || pin.Mandatory || pin.Value.Kind != fabricui.ModelBytes {
		t.Errorf("pinCode %+v", pin)
	}
	user := modelCmd(t, m.Accepted, "SetUser")
	if user.Privilege != datatype.PrivilegeAdminister {
		t.Errorf("SetUser needs %v", user.Privilege)
	}
	if v := modelField(t, user.Fields, "userName").Value; v.MaxLength == nil || *v.MaxLength != 10 || !v.Nullable {
		t.Errorf("userName %+v", v)
	}
	if v := modelField(t, user.Fields, "userUniqueId").Value; v.Min != "0" || v.Max != "4294967294" {
		t.Errorf("userUniqueId %+v", v)
	}
	// "1 to numberOfTotalUsersSupported": the upper bound is not a number,
	// so the width's holds.
	if v := modelField(t, user.Fields, "userIndex").Value; v.Min != "1" || v.Max != "65535" || v.Constraint == "" {
		t.Errorf("userIndex %+v", v)
	}
}

// A definition is the asked version's.
func TestClusterModel_Version(t *testing.T) {
	matter17, ok := schema.VersionProfileOf("1.7")
	if !ok {
		t.Fatal("no profile of 1.7")
	}
	if a, b := clusterModel(t, matter16, 0x0006).Revision, clusterModel(t, matter17, 0x0006).Revision; a != 6 || b != 7 {
		t.Errorf("OnOff revisions %d and %d, want 6 and 7", a, b)
	}
}

func TestClusterModel_Unknown(t *testing.T) {
	if _, err := (&source{}).ClusterModel(matter16, 0xFFF1FC7E); !errors.Is(err, fabricui.ErrClusterNotFound) {
		t.Errorf("got %v", err)
	}
}

// An element a host registered for a vendor is in the model, named in the
// lists and timed where its definition says so.
func TestClusterModel_Extension(t *testing.T) {
	const attr, cmd = datatype.AttributeID(0xFFF10001), datatype.CommandID(0xFFF10002)
	spec.RegisterExtension(&spec.Extension{
		Cluster: 0x0003, Name: "Identify",
		Attributes: []spec.Attribute{{ID: attr, Name: "VendorKey", Type: spec.Type{Name: "octstr", Kind: spec.KindBytes}, Access: spec.Access{RW: spec.RWReadWrite, Timed: true}, Secret: true}},
		Commands:   []spec.Command{{ID: cmd, Name: "VendorCommand", Access: spec.Access{Timed: true}}},
	})
	if !attributeTimed(matter16, 0x0003, attr) || !commandTimed(matter16, 0x0003, cmd) || attributeTimed(matter16, 0x0003, 0) || commandTimed(matter16, 0x0003, 0) {
		t.Error("the timed elements are not told apart")
	}
	if got := commands(matter16, 0x0003, []datatype.CommandID{cmd, 0}, spec.Request); got[0].Name != "VendorCommand" || got[1].Name != "Identify" {
		t.Errorf("names %+v", got)
	}
	m := clusterModel(t, matter16, 0x0003)
	if a := m.Attributes[len(m.Attributes)-1]; a.ID != attr || !a.Writable || !a.Timed || !a.Value.Secret {
		t.Errorf("attribute %+v", a)
	}
	if c := modelCmd(t, m.Accepted, "VendorCommand"); c.ID != cmd || !c.Timed {
		t.Errorf("command %+v", c)
	}
}

func TestConstraintBounds(t *testing.T) {
	n := func(i int64) *spec.Bound { return &spec.Bound{Int: i} }
	ref := &spec.Bound{Ref: "maxLevel"}
	for name, c := range map[string]struct {
		c      spec.Constraint
		lo, hi any
	}{
		"none":         {spec.Constraint{}, nil, nil},
		"value":        {spec.Constraint{Value: n(16)}, int64(16), int64(16)},
		"range":        {spec.Constraint{Min: n(-5), Max: n(5)}, int64(-5), int64(5)},
		"reference":    {spec.Constraint{Min: n(1), Max: ref}, int64(1), nil},
		"alternatives": {spec.Constraint{Parts: []spec.Constraint{{Value: n(0)}, {Min: n(2), Max: n(5)}}}, int64(0), int64(5)},
		"open one":     {spec.Constraint{Parts: []spec.Constraint{{Value: n(0)}, {Min: n(2), Max: ref}}}, int64(0), nil},
	} {
		lo, hi := constraintBounds(&c.c)
		if !boundIs(lo, c.lo) || !boundIs(hi, c.hi) {
			t.Errorf("%s: %v %v", name, lo, hi)
		}
	}
}

func boundIs(got *int64, want any) bool {
	if got == nil {
		return want == nil
	}
	return *got == want
}

func TestDefaultJSON(t *testing.T) {
	for want, d := range map[string]spec.Default{
		"":      nil,
		"254":   spec.NumberDefault(254),
		"-1.5":  spec.NumberDefault(-1.5),
		"true":  spec.BoolDefault(true),
		`"a\""`: spec.StringDefault(`a"`),
		"null":  spec.NullDefault{},
		"[]":    spec.EmptyListDefault{},
	} {
		if got := string(defaultJSON(d)); got != want {
			t.Errorf("%T: %q, want %q", d, got, want)
		}
	}
	for _, d := range []spec.Default{spec.ReferenceDefault{Name: "maxLevel"}, spec.StructDefault{}, spec.NumberDefault(1 << 60)} {
		if got := defaultJSON(d); got != nil {
			t.Errorf("%T: %s", d, got)
		}
	}
}

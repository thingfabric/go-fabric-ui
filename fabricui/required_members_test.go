// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"maps"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// strictBody decodes data as the body of a route does, into a new v.
func strictBody(data string, v any) error {
	return decodeStrict([]byte(data), reflect.New(reflect.TypeOf(v)).Interface())
}

// A body lacks no member the contract requires, on any level, and none of
// them is null; a null element and a null body are no value either. A member
// the contract leaves optional may be absent or null, and the value of an
// attribute write may be the null of a nullable attribute, but not absent.
func TestDecodeStrict_RequiredMembers(t *testing.T) {
	const entry = `{"privilege":"operate","auth_mode":"case","subjects_hex":[],"targets":[]}`
	for _, c := range []struct {
		body any
		data string
		want string // part of the error; empty: accepted
	}{
		{api.ACLWriteRequest{}, `{"entries":[` + entry + `]}`, ""},
		{api.ACLWriteRequest{}, `{}`, `body: member "entries" is required`},
		{api.ACLWriteRequest{}, `{"entries":null}`, `body: member "entries" is required`},
		{api.ACLWriteRequest{}, `{"entries":[null]}`, `body.entries[0] is null`},
		{api.ACLWriteRequest{}, `{"entries":[{"privilege":"operate","auth_mode":"case","targets":[]}]}`, `body.entries[0]: member "subjects_hex" is required`},
		{api.ACLWriteRequest{}, `{"entries":[{"privilege":"operate","auth_mode":"case","subjects_hex":[],"targets":null}]}`, `body.entries[0]: member "targets" is required`},
		{api.ACLWriteRequest{}, `{"entries":[{"privilege":"operate","auth_mode":"case","subjects_hex":[null],"targets":[]}]}`, `subjects_hex[0] is null`},
		{api.ACLWriteRequest{}, `{"entries":[],"data_version":null}`, ""},
		{api.ACLWriteRequest{}, `null`, `body is null`},
		{api.EndpointBindingsWrite{}, `{"bindings":[]}`, `member "endpoint" is required`},
		{api.EndpointBindingsWrite{}, `{"endpoint":1}`, `member "bindings" is required`},
		{api.WriteRequest{}, `{"endpoint":1,"cluster_hex":"0x6","attribute_hex":"0x0","value":null}`, ""},
		{api.WriteRequest{}, `{"endpoint":1,"cluster_hex":"0x6","attribute_hex":"0x0"}`, `member "value" is required`},
		{api.InvokeRequest{}, `{"endpoint":1,"cluster_hex":"0x6","command_hex":"0x0"}`, ""},
		{api.CommissionRequest{}, `{"code":"1","terms_and_conditions":{"version":1}}`, `body.terms_and_conditions: member "acknowledgements" is required`},
		{updateList{}, `{"items":[{"key":"a"}]}`, `body.items[0]: member "enabled" is required`},
		{windowRequest{}, `{}`, ""},
	} {
		err := strictBody(c.data, c.body)
		if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
			t.Errorf("%T %s: %v, want %q", c.body, c.data, err, c.want)
		}
	}
}

// A body without its list does not reach the node or the provider: an absent
// list is not an empty one, which would clear what it replaces.
func TestBodies_WithoutARequiredMemberCallNothing(t *testing.T) {
	p := newMemoryProvider()
	src := NewMemoryController()
	_, mux := newTestHandler(t, testOptions{controller: src, exposure: p})
	acl := do(t, mux, http.MethodGet, "/controller/nodes/0000000000000011/acl", "").Body.String()
	for _, c := range []struct{ method, path, body string }{
		{http.MethodPut, "/controller/nodes/0000000000000011/acl", `{}`},
		{http.MethodPut, "/controller/nodes/0000000000000011/acl", `{"entries":null}`},
		{http.MethodPut, "/controller/nodes/0000000000000011/bindings", `{"endpoint":1}`},
		{http.MethodPost, "/controller/nodes/0000000000000011/auto-subscribe", `{}`},
		{http.MethodPut, "/node/exposure", `{}`},
		{http.MethodPut, "/node/exposure", `{"items":[{"key":"sensor-2"}]}`},
		{http.MethodPost, "/node/exposure/preview", `{"items":null}`},
	} {
		if rec := do(t, mux, c.method, c.path, c.body); rec.Code != http.StatusBadRequest || problemOf(t, rec).Code != codeBadRequest {
			t.Errorf("%s %s %s: %d %s, want 400", c.method, c.path, c.body, rec.Code, rec.Body)
		}
	}
	if now := do(t, mux, http.MethodGet, "/controller/nodes/0000000000000011/acl", "").Body.String(); now != acl {
		t.Errorf("the ACL changed: %s, was %s", now, acl)
	}
	if len(p.applied) != 0 {
		t.Errorf("the provider was given %v", p.applied)
	}
}

// contractRequired are the required members of the contract's schema name.
func contractRequired(t *testing.T, contract, name string) []string {
	t.Helper()
	_, rest, ok := strings.Cut(contract, "\n    "+name+":\n")
	if !ok {
		t.Fatalf("the contract has no schema %s", name)
	}
	for l := range strings.Lines(rest) {
		if !strings.HasPrefix(l, "     ") {
			break
		}
		if list, ok := strings.CutPrefix(l, "      required: ["); ok {
			return slices.Sorted(slices.Values(strings.Split(strings.TrimSuffix(strings.TrimSpace(list), "]"), ", ")))
		}
	}
	return nil
}

// The hand-written bodies require what the contract requires; the generated
// ones carry it from the generator, which marks an optional member omitempty.
func TestRequiredMembersMatchTheContract(t *testing.T) {
	b, err := os.ReadFile("../contract/openapi.yaml")
	if err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]any{
		"UpdateList": updateList{}, "Update": Update{}, "WindowRequest": windowRequest{},
		"NodeLabelRequest": nodeLabelRequest{}, "LogLevelRequest": logLevelRequest{},
		"FactoryResetRequest": factoryResetRequest{}, "EraseRequest": eraseRequest{},
		"DiagnoseRequest": api.DiagnoseRequest{}, "AclEntryWrite": api.ACLEntryWrite{}, "WriteRequest": api.WriteRequest{},
	} {
		fields := jsonFields(reflect.TypeOf(body))
		maps.DeleteFunc(fields, func(_ string, f jsonField) bool { return !f.required })
		if got, want := slices.Sorted(maps.Keys(fields)), contractRequired(t, string(b), name); !slices.Equal(got, want) {
			t.Errorf("%s requires %v, the contract %v", name, got, want)
		}
	}
}

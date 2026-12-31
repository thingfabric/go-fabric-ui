// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"

	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/schema"

	"thingfabric.dev/go-fabric-ui/internal/api"
)

// modelController answers one definition, or an error.
type modelController struct {
	*MemoryController
	model ClusterModel
	err   error
	asked *string
}

func (c modelController) ClusterModel(version *schema.VersionProfile, _ datatype.ClusterID) (ClusterModel, error) {
	if c.asked != nil {
		*c.asked = version.Line()
	}
	return c.model, c.err
}

// A definition's every part is served, an absent one left out.
func TestGetClusterModel(t *testing.T) {
	lo, hi := int64(1), int64(8)
	src := modelController{MemoryController: NewMemoryController(), model: ClusterModel{
		ID: 0xFFF1FC00, Name: "Vendor",
		Attributes: []ModelAttribute{{ID: 0xFFF10001, Name: "Keys", Writable: true, WritePrivilege: datatype.PrivilegeAdminister, Timed: true, Value: ModelValue{
			Kind: ModelList, Type: "list", MinLength: &lo, MaxLength: &hi,
			Entry: &ModelValue{Kind: ModelObject, Type: "KeyStruct", Struct: "KeyStruct"},
		}}},
		Accepted: []ModelCommand{{ID: 1, Name: "Go", Privilege: datatype.PrivilegeView, Fields: []ModelField{{
			ID: 2, Name: "level", Mandatory: true, Value: ModelValue{Kind: ModelUint, Type: "uint64", Min: "0", Max: "18446744073709551615", Default: json.RawMessage("5"), Constraint: "all"},
		}}}},
		Structs: []ModelStruct{{Name: "KeyStruct", Fields: []ModelField{{ID: 0, Name: "key", Value: ModelValue{Kind: ModelBytes, Type: "octstr", Secret: true, Nullable: true}}}}},
	}}
	_, mux := newTestHandler(t, testOptions{noNode: true, controller: src})
	rec := do(t, mux, http.MethodGet, "/controller/model/clusters/0xFFF1FC00", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("%d: %s", rec.Code, rec.Body)
	}
	var got api.ClusterModel
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	a := got.Attributes[0]
	if got.IDHex != "0xFFF1FC00" || a.IDHex != "0xFFF10001" || a.WritePrivilege != api.ModelPrivilegeAdminister || !a.Timed || !a.Writable {
		t.Errorf("%s", rec.Body)
	}
	if v := a.Value; v.Kind != "list" || *v.MinLength != 1 || *v.MaxLength != 8 || *v.Entry.Struct != "KeyStruct" || v.Min != nil || v.Values != nil {
		t.Errorf("list %+v", v)
	}
	if f := got.Accepted[0].Fields[0]; !f.Mandatory || *f.Value.Max != "18446744073709551615" || string(*f.Value.Default) != "5" || got.Accepted[0].Privilege != api.ModelPrivilegeView {
		t.Errorf("field %+v", f)
	}
	if k := got.Structs[0].Fields[0]; !k.Value.Secret || !k.Value.Nullable || k.Mandatory {
		t.Errorf("key %+v", k)
	}
	if !strings.Contains(rec.Body.String(), `"generated":[]`) {
		t.Errorf("an empty list is not []: %s", rec.Body)
	}
}

// The definition is that of the Matter version the node states, the nearest one
// served; of the oldest for one that states none.
func TestGetClusterModel_Version(t *testing.T) {
	for query, want := range map[string]string{
		"": "1.6", "?specification_version=0": "1.6", "?specification_version=17039360": "1.6", // 1.4
		"?specification_version=17170688": "1.6", "?specification_version=17235968": "1.7", // 1.6.1, 1.7
		"?specification_version=4294967295": "1.7",
	} {
		var asked string
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: modelController{MemoryController: NewMemoryController(), asked: &asked}})
		if rec := do(t, mux, http.MethodGet, "/controller/model/clusters/0x0006"+query, ""); rec.Code != http.StatusOK || asked != want {
			t.Errorf("%q: %d, asked for %q, want %q: %s", query, rec.Code, asked, want, rec.Body)
		}
	}
	for _, query := range []string{"-1", "4294967296", "1.6"} {
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: modelController{MemoryController: NewMemoryController()}})
		if rec := do(t, mux, http.MethodGet, "/controller/model/clusters/0x0006?specification_version="+query, ""); rec.Code != http.StatusBadRequest {
			t.Errorf("%q: %d, want 400", query, rec.Code)
		}
	}
}

func TestGetClusterModel_Errors(t *testing.T) {
	for name, c := range map[string]struct {
		path string
		err  error
		want int
	}{
		"no hex":        {"xyz", nil, http.StatusBadRequest},
		"no definition": {"0x0006", ErrClusterNotFound, http.StatusNotFound},
		"another error": {"0x0006", errors.New("boom"), http.StatusInternalServerError},
		"another kind":  {"0x0006", ErrNodeFailed, http.StatusInternalServerError},
	} {
		_, mux := newTestHandler(t, testOptions{noNode: true, controller: modelController{MemoryController: NewMemoryController(), err: c.err}})
		if rec := do(t, mux, http.MethodGet, "/controller/model/clusters/"+c.path, ""); rec.Code != c.want {
			t.Errorf("%s: %d, want %d: %s", name, rec.Code, c.want, rec.Body)
		}
	}
}

// A cluster detail says which value is a secret, and says nothing otherwise.
func TestClusterDetail_Secret(t *testing.T) {
	b, err := json.Marshal(clusterDetail(ClusterDetail{Attributes: []ClusterAttribute{{ID: 1, Secret: true}, {ID: 2}}}))
	if err != nil {
		t.Fatal(err)
	}
	if n := strings.Count(string(b), `"secret":true`); n != 1 || strings.Contains(string(b), `"secret":false`) {
		t.Errorf("%s", b)
	}
}

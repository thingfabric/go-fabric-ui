// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
)

// The ACL and an endpoint's bindings are read with the version of their
// cluster, and a write that names one is done only while the cluster still
// has it: a list read before someone else changed it is refused with 409, the
// node's list as it is. A write without a version is unconditional.
func TestListWrites_HoldTheVersionTheyWereReadAt(t *testing.T) {
	const node = "/controller/nodes/0000000000000011"
	for _, c := range []struct {
		what, path string
		version    func(body []byte) (*int64, error)
		write      string // with one %s for the version member
	}{
		{"acl", node + "/acl", func(body []byte) (*int64, error) {
			var l struct {
				DataVersion *int64 `json:"data_version"`
			}
			err := json.Unmarshal(body, &l)
			return l.DataVersion, err
		}, `{"entries":[{"privilege":"administer","auth_mode":"case","subjects_hex":["000000000001B669"],"targets":[]}]%s}`},
		{"bindings", node + "/bindings", func(body []byte) (*int64, error) {
			var l struct {
				Endpoints []struct {
					DataVersion *int64 `json:"data_version"`
				} `json:"endpoints"`
			}
			if err := json.Unmarshal(body, &l); err != nil || len(l.Endpoints) == 0 {
				return nil, err
			}
			return l.Endpoints[0].DataVersion, nil
		}, `{"endpoint":1,"bindings":[]%s}`},
	} {
		t.Run(c.what, func(t *testing.T) {
			_, mux, _ := controllerHandler(t, nil)
			read := func() (string, int64) {
				t.Helper()
				b := do(t, mux, http.MethodGet, c.path, "").Body.Bytes()
				v, err := c.version(b)
				if err != nil || v == nil {
					t.Fatalf("read without data_version (%v): %s", err, b)
				}
				return string(b), *v
			}
			at := func(v int64) string { return fmt.Sprintf(c.write, fmt.Sprintf(`,"data_version":%d`, v)) }
			_, first := read()
			if rec := do(t, mux, http.MethodPut, c.path, at(first)); rec.Code != http.StatusOK {
				t.Fatalf("a write at the version read: %d %s", rec.Code, rec.Body)
			}
			now, second := read()
			if second == first {
				t.Fatalf("the version stayed %d after a write", first)
			}
			rec := do(t, mux, http.MethodPut, c.path, at(first))
			if rec.Code != http.StatusConflict || problemOf(t, rec).Code != codeConflict {
				t.Fatalf("a write at an older version: %d %s, want 409 conflict", rec.Code, rec.Body)
			}
			if after, _ := read(); after != now {
				t.Fatalf("the refused write changed the list: %s, was %s", after, now)
			}
			for _, bad := range []int64{-1, 1 << 32} {
				if rec := do(t, mux, http.MethodPut, c.path, at(bad)); rec.Code != http.StatusBadRequest {
					t.Errorf("data_version %d: %d %s, want 400", bad, rec.Code, rec.Body)
				}
			}
			if rec := do(t, mux, http.MethodPut, c.path, fmt.Sprintf(c.write, "")); rec.Code != http.StatusOK {
				t.Fatalf("a write without a version: %d %s", rec.Code, rec.Body)
			}
		})
	}
}

// The raw routes do the same: a read says the version of each value, and a
// write that names one is refused once the cluster has another.
func TestRawWrite_HoldsTheVersionItWasReadAt(t *testing.T) {
	_, mux, _ := controllerHandler(t, nil)
	const node = "/controller/nodes/0000000000000011"
	read := func() int64 {
		t.Helper()
		rec := do(t, mux, http.MethodPost, node+"/attributes", `{"paths":[{"endpoint":0,"cluster_hex":"28","attribute_hex":"5"}]}`)
		var l struct {
			Values []struct {
				DataVersion *int64 `json:"data_version"`
			} `json:"values"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &l); err != nil || len(l.Values) != 1 || l.Values[0].DataVersion == nil {
			t.Fatalf("read %s", rec.Body)
		}
		return *l.Values[0].DataVersion
	}
	write := func(v int64) int {
		return do(t, mux, http.MethodPut, node+"/attributes", fmt.Sprintf(`{"endpoint":0,"cluster_hex":"28","attribute_hex":"5","value":"Hall","data_version":%d}`, v)).Code
	}
	first := read()
	if code := write(first); code != http.StatusOK {
		t.Errorf("a write at the version read: %d", code)
	}
	if code := write(first); code != http.StatusConflict {
		t.Errorf("a write at an older version: %d, want 409", code)
	}
	runFixture(t, mux, "controller-attributes-write.409")
}

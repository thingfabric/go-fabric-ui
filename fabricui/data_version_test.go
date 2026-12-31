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
		version    func(t *testing.T, body []byte) *int64
		write      string // with one %s for the version member
	}{
		{"acl", node + "/acl", func(t *testing.T, body []byte) *int64 {
			var l struct {
				DataVersion *int64 `json:"data_version"`
			}
			if err := json.Unmarshal(body, &l); err != nil {
				t.Fatal(err)
			}
			return l.DataVersion
		}, `{"entries":[{"privilege":"administer","auth_mode":"case","subjects_hex":["000000000001B669"],"targets":[]}]%s}`},
		{"bindings", node + "/bindings", func(t *testing.T, body []byte) *int64 {
			var l struct {
				Endpoints []struct {
					DataVersion *int64 `json:"data_version"`
				} `json:"endpoints"`
			}
			if err := json.Unmarshal(body, &l); err != nil || len(l.Endpoints) == 0 {
				t.Fatal(err, l)
			}
			return l.Endpoints[0].DataVersion
		}, `{"endpoint":1,"bindings":[]%s}`},
	} {
		t.Run(c.what, func(t *testing.T) {
			_, mux, _ := controllerHandler(t, nil)
			read := func() (string, int64) {
				t.Helper()
				b := do(t, mux, http.MethodGet, c.path, "").Body.Bytes()
				v := c.version(t, b)
				if v == nil {
					t.Fatalf("read without data_version: %s", b)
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

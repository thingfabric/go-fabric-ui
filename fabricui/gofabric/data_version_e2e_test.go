// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"fmt"
	"net/http"
	"testing"
)

// On a real node: a list read before another write changed it is refused with
// 409 and the node keeps the other write's list, for the ACL, which goes in
// one REPLACE, and for the bindings, whose elements go one by one.
func TestEndToEnd_ListWritesHoldTheVersionTheyWereReadAt(t *testing.T) {
	s := newSwitchSite(t)
	id := commissionSiteDevice(t, s)

	type aclList struct {
		Entries []struct {
			SubjectsHex []string `json:"subjects_hex"`
		} `json:"entries"`
		DataVersion *int64 `json:"data_version"`
	}
	readACL := func() (l aclList) {
		t.Helper()
		s.json(http.MethodGet, "/controller/nodes/"+id+"/acl", "", http.StatusOK, &l)
		if l.DataVersion == nil || len(l.Entries) == 0 {
			t.Fatalf("acl %+v", l)
		}
		return l
	}
	before := readACL()
	acl := func(subject string, version int64) string {
		return fmt.Sprintf(`{"entries":[{"privilege":"administer","auth_mode":"case","subjects_hex":%s,"targets":[]},`+
			`{"privilege":"operate","auth_mode":"case","subjects_hex":[%q],"targets":[]}],"data_version":%d}`,
			mustJSON(t, before.Entries[0].SubjectsHex), subject, version)
	}
	s.json(http.MethodPut, "/controller/nodes/"+id+"/acl", acl("0000000000000098", *before.DataVersion), http.StatusOK, nil)
	s.json(http.MethodPut, "/controller/nodes/"+id+"/acl", acl("0000000000000099", *before.DataVersion), http.StatusConflict, nil)
	if after := readACL(); len(after.Entries) != 2 || after.Entries[1].SubjectsHex[0] != "0000000000000098" || *after.DataVersion == *before.DataVersion {
		t.Fatalf("acl after the refused write %s", mustJSON(t, after))
	}

	type endpoint struct {
		Endpoint int `json:"endpoint"`
		Bindings []struct {
			NodeIDHex string `json:"node_id_hex"`
		} `json:"bindings"`
		DataVersion *int64 `json:"data_version"`
	}
	readBindings := func() endpoint {
		t.Helper()
		var l struct {
			Endpoints []endpoint `json:"endpoints"`
		}
		s.json(http.MethodGet, "/controller/nodes/"+id+"/bindings", "", http.StatusOK, &l)
		if len(l.Endpoints) == 0 || l.Endpoints[0].DataVersion == nil {
			t.Fatalf("bindings %s", mustJSON(t, l))
		}
		return l.Endpoints[0]
	}
	was := readBindings()
	bindings := func(node string, version int64) string {
		one := fmt.Sprintf(`{"node_id_hex":%q,"endpoint":1,"cluster_hex":"0x0006"},{"node_id_hex":%q,"endpoint":2,"cluster_hex":"0x0006"}`, node, node)
		return fmt.Sprintf(`{"endpoint":%d,"bindings":[%s],"data_version":%d}`, was.Endpoint, one, version)
	}
	s.json(http.MethodPut, "/controller/nodes/"+id+"/bindings", bindings("0000000000000042", *was.DataVersion), http.StatusOK, nil)
	s.json(http.MethodPut, "/controller/nodes/"+id+"/bindings", bindings("0000000000000043", *was.DataVersion), http.StatusConflict, nil)
	now := readBindings()
	if len(now.Bindings) != 2 || now.Bindings[0].NodeIDHex != "0000000000000042" || now.Bindings[1].NodeIDHex != "0000000000000042" {
		t.Fatalf("bindings after the refused write %s", mustJSON(t, now))
	}
	s.json(http.MethodPut, "/controller/nodes/"+id+"/bindings", bindings("0000000000000043", *now.DataVersion), http.StatusOK, nil)
}

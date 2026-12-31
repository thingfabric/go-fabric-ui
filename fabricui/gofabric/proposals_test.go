// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric

import (
	"testing"
	"time"

	"thingfabric.dev/go-fabric/controller/link"
	"thingfabric.dev/go-fabric/datatype"
)

// A ClientList answers what link.MatchClusters of the list with itself does:
// every cluster once, by id, each proposed or not.
func TestProposals_AsTheListMatchedWithItself(t *testing.T) {
	ids := []datatype.ClusterID{0x0300, 0x0006, 0x0003, 0x0008, 0x0006, 0xFFF1FC00, 0x0004}
	got, want := proposals(matter16, ids), link.MatchClusters(matter16, ids, ids)
	if len(got) != len(want) || len(got) != 6 {
		t.Fatalf("%d clusters, want %d", len(got), len(want))
	}
	proposed := 0
	for i, w := range want {
		if got[i].ID != w.Cluster || got[i].Propose != w.Proposed {
			t.Errorf("%d: %+v, want %+v", i, got[i], w)
		}
		if w.Proposed {
			proposed++
		}
	}
	if proposed == 0 || proposed == len(want) {
		t.Errorf("%d of %d proposed: the list shows no difference", proposed, len(want))
	}
}

// The work grows with the list, not with its square: a quarter of a million
// clusters answer in a fraction of the bound.
func TestProposals_LongList(t *testing.T) {
	ids := make([]datatype.ClusterID, 250_000)
	for i := range ids {
		ids[i] = datatype.ClusterID(i + 1)
	}
	start := time.Now()
	if got := proposals(matter16, ids); len(got) != len(ids) {
		t.Fatalf("%d clusters", len(got))
	}
	took := time.Since(start)
	t.Logf("%d clusters in %v", len(ids), took)
	if took > 5*time.Second {
		t.Errorf("%d clusters took %v", len(ids), took)
	}
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package gofabric_test

import (
	"fmt"
	"net/http"
	"testing"

	alarmdef "thingfabric.dev/go-fabric/cluster/spec/smokecoalarm"
	smokedef "thingfabric.dev/go-fabric/cluster/spec/smokeconcentrationmeasurement"
	"thingfabric.dev/go-fabric/device"
	"thingfabric.dev/go-fabric/fabrictest"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"
)

// A controller at Matter 1.6 shows a node at 1.7 by the node's version: the
// names and values of a cluster only 1.7 has, and the model a form is built from.
func TestEndToEnd_PeerOfAnotherVersion(t *testing.T) {
	policies := surface.Policies{Version: surface.Matter17}
	alarm, err := device.NewSmokeCoAlarm(t.Context(), device.Options{Surface: policies, StableKey: device.StringKey("alarm:1"), Name: "Alarm"},
		alarmdef.Declare{Features: alarmdef.FeatureSmokeAlarm}, smokedef.Declare{Features: smokedef.FeatureNumericMeasurement, Initial: smokedef.Patch{
			MeasurementUnit: new(smokedef.MeasurementUnitPpm), MeasurementMedium: new(smokedef.MeasurementMediumAir),
		}})
	if err != nil {
		t.Fatal(err)
	}
	s := newCtrlSiteWith(t, ctrlSiteOptions{surface: policies, more: []node.Endpoint{alarm}, configure: func(cfg *node.Config) { cfg.Surface = policies }})
	if v := s.site.ControllerConfig(fabrictest.ControllerOptions{}).Version; string(v) != string(surface.Matter16) {
		t.Fatalf("the controller is at %q", v)
	}
	id := commissionSiteDevice(t, s)

	var d struct {
		Properties struct {
			SpecificationVersion int64 `json:"specification_version"`
		} `json:"properties"`
		Endpoints []struct {
			Endpoint int `json:"endpoint"`
			Clusters []struct {
				IDHex string `json:"id_hex"`
				Name  string `json:"name"`
			} `json:"clusters"`
		} `json:"endpoints"`
	}
	s.json(http.MethodGet, "/controller/nodes/"+id, "", http.StatusOK, &d)
	if d.Properties.SpecificationVersion != 0x01070000 {
		t.Fatalf("the node states %08X", d.Properties.SpecificationVersion)
	}
	const smoke = "0x0434"
	ep := -1
	for _, e := range d.Endpoints {
		for _, c := range e.Clusters {
			if c.IDHex == smoke && c.Name == "SmokeConcentrationMeasurement" {
				ep = e.Endpoint
			}
		}
	}
	if ep < 0 {
		t.Fatalf("no named smoke cluster: %s", mustJSON(t, d))
	}

	type named struct {
		Name     string `json:"name"`
		Revision int    `json:"revision"`
		Features []struct {
			Code string `json:"code"`
		} `json:"features"`
		Attributes []struct {
			ID   int64  `json:"id"`
			Name string `json:"name"`
		} `json:"attributes"`
	}
	var c named
	s.json(http.MethodGet, fmt.Sprintf("/controller/nodes/%s/endpoints/%d/clusters/%s", id, ep, smoke), "", http.StatusOK, &c)
	if c.Name != "SmokeConcentrationMeasurement" || len(c.Features) != 1 || c.Features[0].Code != "MEA" || len(c.Attributes) == 0 {
		t.Fatalf("cluster detail %s", mustJSON(t, c))
	}
	for _, a := range c.Attributes {
		if a.Name == "" {
			t.Errorf("attribute 0x%04X has no name", a.ID)
		}
	}

	model := "/controller/model/clusters/" + smoke
	var m named
	s.json(http.MethodGet, fmt.Sprintf("%s?specification_version=%d", model, d.Properties.SpecificationVersion), "", http.StatusOK, &m)
	if m.Name != c.Name || m.Revision != c.Revision {
		t.Errorf("model %s, cluster %s", mustJSON(t, m), mustJSON(t, c))
	}
	if st, out := s.call(http.MethodGet, model, ""); st != http.StatusNotFound {
		t.Errorf("the oldest version's model: %d %s, want 404", st, out)
	}
}

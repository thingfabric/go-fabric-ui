// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { describe, expect, it } from "vitest";
import { routeOf } from "./route";

describe("routeOf", () => {
  it("reads the node family's pages, defaulting to status", () => {
    expect(routeOf("#/node/pair")).toEqual({ family: "node", page: "pair" });
    expect(routeOf("#/node/topology")).toEqual({ family: "node", page: "topology" });
    expect(routeOf("")).toEqual({ family: "node", page: "status" });
    expect(routeOf("#/elsewhere")).toEqual({ family: "node", page: "status" });
  });

  it("reads an endpoint's page with its number, else the endpoint list", () => {
    expect(routeOf("#/node/endpoint/0")).toEqual({ family: "node", page: "endpoint", endpoint: 0 });
    expect(routeOf("#/node/endpoint/12")).toEqual({ family: "node", page: "endpoint", endpoint: 12 });
    expect(routeOf("#/node/endpoint/x")).toEqual({ family: "node", page: "endpoints" });
    expect(routeOf("#/node/endpoint/70000")).toEqual({ family: "node", page: "endpoints" });
    expect(routeOf("#/node/endpoint")).toEqual({ family: "node", page: "endpoints" });
  });

  it("reads a node's key before its page, and the Operation page", () => {
    expect(routeOf("#/node/second/pair")).toEqual({ family: "node", page: "pair", nodeKey: "second" });
    expect(routeOf("#/node/second")).toEqual({ family: "node", page: "status", nodeKey: "second" });
    expect(routeOf("#/node/second/endpoint/3")).toEqual({ family: "node", page: "endpoint", endpoint: 3, nodeKey: "second" });
    expect(routeOf("#/node/second/endpoint/x")).toEqual({ family: "node", page: "endpoints", nodeKey: "second" });
    expect(routeOf("#/node/b%2Ec")).toEqual({ family: "node", page: "status", nodeKey: "b.c" });
    expect(routeOf("#/operation")).toEqual({ family: "operation", page: "operation" });
  });

  it("falls back to the default node's status for a malformed % sequence", () => {
    expect(routeOf("#/node/%")).toEqual({ family: "node", page: "status" });
    expect(routeOf("#/node/%E0%A4%A/pair")).toEqual({ family: "node", page: "status" });
  });

  it("reads the controller family's pages and a node's page with its tab", () => {
    expect(routeOf("#/controller/commission")).toEqual({ family: "controller", page: "commission" });
    expect(routeOf("#/controller")).toEqual({ family: "controller", page: "nodes" });
    expect(routeOf("#/controller/nodes?tab=network")).toEqual({ family: "controller", page: "nodes", tab: "network" });
    // A link to one report on a node's diagnostics page (0.26.0); a malformed id or another page drops it.
    expect(routeOf("#/node/diagnostics?report=00000000000000c1")).toEqual({ family: "node", page: "diagnostics", report: "00000000000000c1" });
    expect(routeOf("#/node/kitchen/diagnostics?report=c1")).toEqual({ family: "node", page: "diagnostics", nodeKey: "kitchen", report: "c1" });
    expect(routeOf("#/node/diagnostics?report=../x")).toEqual({ family: "node", page: "diagnostics" });
    expect(routeOf("#/node/status?report=c1")).toEqual({ family: "node", page: "status" });
    expect(routeOf("#/controller/node/11?tab=acl")).toEqual({ family: "controller", page: "node", nodeId: "0000000000000011", tab: "acl" });
    expect(routeOf("#/controller/links/new")).toEqual({ family: "controller", page: "link-new", linkPreset: {} });
    expect(routeOf("#/controller/links/new?source=21&source_ep=2&target=0000000000000022&target_ep=1&clusters=all,0x0006,x")).toEqual({
      family: "controller",
      page: "link-new",
      linkPreset: { source: { node_id_hex: "0000000000000021", endpoint: 2 }, target: { node_id_hex: "0000000000000022", endpoint: 1 }, clusters: ["all", "0x0006"] },
    });
    expect(routeOf("#/controller/links/new?source=xyz&target=22&target_ep=70000")).toEqual({ family: "controller", page: "link-new", linkPreset: { target: { node_id_hex: "0000000000000022" } } });
    expect(routeOf("#/controller/links")).toEqual({ family: "controller", page: "nodes", tab: "links" });
    expect(routeOf("#/controller/node/not-hex")).toEqual({ family: "controller", page: "node" });
    // The endpoint a match in the nodes list opens the inventory at (#120).
    expect(routeOf("#/controller/node/20?tab=inventory&endpoint=2")).toEqual({ family: "controller", page: "node", nodeId: "0000000000000020", tab: "inventory", endpoint: 2 });
    expect(routeOf("#/controller/node/20?tab=inventory&endpoint=x")).toEqual({ family: "controller", page: "node", nodeId: "0000000000000020", tab: "inventory" });
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// What the link page decides without a component, on the contract's endpoint
// list: who can be a source, the order of the targets, what a preset opens and
// what taking a set-up back removes.
import { describe, expect, it } from "vitest";
import { body } from "../../../../test/support";
import type { LinkChange, LinkEndpointList } from "../../../api/client";
import { createTranslator } from "../../../i18n";
import { ALL, fromTargets, keyOf, listed, matches, openingOf, planDifference, rechoose, sourceGroups, targetRows, toTargets, undoTargets, usableRows } from "./wizard";

const all = body<LinkEndpointList>("controller-links-endpoints.200").endpoints;
const id = (n: string) => n.padStart(16, "0");
const at = (node: string, ep: number) => all.find((e) => e.node_id_hex === id(node) && e.endpoint === ep)!;
const SWITCH = { node_id_hex: id("21"), endpoint: 2 };
const LAMP = { node_id_hex: id("22"), endpoint: 1 };

describe("sources", () => {
  it("lists the parts that can control first, and one row with the most telling reason for any other device", () => {
    const groups = sourceGroups(all);
    expect(usableRows(groups).map((r) => keyOf(r.end))).toEqual([`${id("11")}-1`, `${id("21")}-1`, `${id("21")}-2`]);
    const rest = groups.filter((g) => g.rows.every((r) => r.reason));
    expect(rest.map((g) => [g.node_id_hex, g.rows.length, g.rows[0].reason])).toEqual([
      [id("12"), 1, "no_binding_cluster"],
      [id("20"), 1, "no_binding_cluster"],
      [id("22"), 1, "no_binding_cluster"],
      [id("23"), 1, "events_only"],
      [id("24"), 1, "not_read"],
    ]);
  });

  it("greys out a source that does not fit the target chosen before", () => {
    const groups = sourceGroups(all, [at("22", 1)]);
    expect(usableRows(groups).map((r) => r.end.node_id_hex)).toEqual([id("21"), id("21")]);
    expect(groups.find((g) => g.node_id_hex === id("11"))!.rows[0].reason).toBe("no_fit");
  });
});

describe("targets", () => {
  it("ranks by the functions a link takes by itself and never offers the source", () => {
    const rows = targetRows(all, at("21", 2));
    expect(keyOf(rows[0].endpoint)).toBe(keyOf(LAMP));
    expect(rows[0].matches.map((m) => [m.hex, m.propose])).toEqual([["0x0006", true], ["0x0008", true], ["0x0003", false]]);
    expect(rows.map((r) => keyOf(r.endpoint))).not.toContain(keyOf(SWITCH));
    // An endpoint of the device itself, its root, is nothing to control.
    expect(rows.every((r) => r.endpoint.endpoint !== 0)).toBe(true);
    // A device chosen before leads whatever its rank.
    expect(targetRows(all, at("21", 2), id("24"))[0].endpoint.node_id_hex).toBe(id("24"));
  });

  it("matches a client cluster with the served one only", () => {
    expect(matches(at("11", 1), at("22", 1))).toEqual([]);
  });

  it("keeps the choices a new source can control", () => {
    const chosen = [{ ...LAMP, functions: ["0x0006", "0x0300"] }, { node_id_hex: id("12"), endpoint: 1, functions: ["0x0045"] }];
    expect(rechoose(chosen, at("21", 1), all)).toEqual([{ ...LAMP, functions: ["0x0006"] }]);
    expect(rechoose([{ ...LAMP, functions: [] }], at("21", 1), all)).toEqual([{ ...LAMP, functions: ["0x0006", "0x0008"] }]);
  });
});

describe("a preset", () => {
  it("opens at the first step without one", () => {
    expect(openingOf({}, all)).toEqual({ step: "source", targets: [], missing: false, existing: false });
  });
  it("opens at the targets for a source, and asks which part where the device has several", () => {
    expect(openingOf({ source: SWITCH }, all)).toMatchObject({ step: "target", source: SWITCH });
    expect(openingOf({ source: { node_id_hex: id("11") } }, all)).toMatchObject({ step: "target", source: { node_id_hex: id("11"), endpoint: 1 } });
    expect(openingOf({ source: { node_id_hex: id("21") } }, all)).toMatchObject({ step: "source", source: { node_id_hex: id("21"), endpoint: 1 } });
  });
  it("opens at the sources for a target, which is chosen already", () => {
    expect(openingOf({ target: { node_id_hex: id("22") } }, all)).toMatchObject({ step: "source", targets: [{ ...LAMP, functions: [] }] });
    expect(openingOf({ target: { node_id_hex: id("20") } }, all)).toMatchObject({ step: "source", targets: [], targetNode: id("20") });
  });
  it("opens at the review for a link with both ends and its functions", () => {
    expect(openingOf({ source: SWITCH, target: LAMP, clusters: ["0x6", "all"] }, all)).toEqual({
      step: "review", source: SWITCH, targets: [{ ...LAMP, functions: ["0x0006", ALL] }], missing: false, existing: true,
    });
  });
  it("says that a device is gone and starts over", () => {
    expect(openingOf({ source: { node_id_hex: id("99"), endpoint: 1 } }, all)).toMatchObject({ step: "source", missing: true });
    expect(openingOf({ source: SWITCH, target: { node_id_hex: id("99"), endpoint: 1 }, clusters: ["0x0006"] }, all)).toMatchObject({ missing: true, existing: false });
  });
});

describe("requests", () => {
  it("name an endpoint as a whole and by clusters apart, and read back as one choice", () => {
    const targets = toTargets([{ ...LAMP, functions: [ALL, "0x0006"] }]);
    expect(targets).toEqual([{ ...LAMP, all_clusters: true }, { ...LAMP, clusters_hex: ["0x0006"] }]);
    expect(fromTargets(targets)).toEqual([{ ...LAMP, functions: [ALL, "0x0006"] }]);
  });

  const change = (kind: LinkChange["kind"], cluster_hex?: string): LinkChange => ({ kind, action: "add", node_id_hex: id("22"), target: LAMP, ...(cluster_hex ? { cluster_hex } : {}) });

  it("tell what a new plan has more and less", () => {
    const d = planDifference([change("grant", "0x0006"), change("binding", "0x0006")], [change("binding", "0x0006"), change("binding", "0x0008")]);
    expect(d.added).toEqual([change("binding", "0x0008")]);
    expect(d.gone).toEqual([change("grant", "0x0006")]);
  });

  it("take back only the links the plan was to add, not one that stood and lacked its grant", () => {
    expect(undoTargets([change("grant", "0x0006"), change("grant", "0x0008"), change("binding", "0x0008")])).toEqual([{ ...LAMP, clusters_hex: ["0x0008"] }]);
    expect(undoTargets([change("binding")])).toEqual([{ ...LAMP, all_clusters: true }]);
    expect(undoTargets([change("grant", "0x0006")])).toEqual([]);
  });

  it("list names in the page's language", () => {
    expect(listed(createTranslator(() => "de"), ["A", "B", "C"])).toBe("A, B und C");
    expect(listed(createTranslator(() => "en"), ["A", "B"])).toBe("A and B");
  });
});

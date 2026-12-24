// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { describe, expect, it } from "vitest";
import type { ControllerNodeSummary, LinkEndpoint } from "../../api/client";
import { linkPresetOf, linkWizardHref, defaultRoutes } from "../../context";
import { createTranslator } from "../../i18n";
import { functionLabel, linkEndName } from "./link-words";

const t = createTranslator(() => "de");
const A = "0000000000000021";
const node = (id: string, label: string) => ({ node_id_hex: id, node_label: label }) as ControllerNodeSummary;
const ep = (id: string, endpoint: number, type: number, label?: string) =>
  ({ node_id_hex: id, endpoint, node_label: label, device_types: [{ id: type }] }) as LinkEndpoint;

describe("the words of a link", () => {
  it("names a cluster by what it does, the whole endpoint, and any other by its name", () => {
    expect(functionLabel(t, { cluster_hex: "0x0006", name: "OnOff" })).toBe("Ein/Aus");
    expect(functionLabel(t, { id_hex: "0x0300" })).toBe("Farbe");
    expect(functionLabel(t, {})).toBe("Alles");
    expect(functionLabel(t, { cluster_hex: "0xFFF10001" })).toBe("Weitere Funktion (0xFFF10001)");
  });

  it("names an end by the bridged device, the node, and its part where there are several", () => {
    const nodes = [node(A, "Schalter"), node("0000000000000022", "Bridge")];
    const eps = [ep(A, 0, 0x16), ep(A, 1, 0x104), ep(A, 2, 0x104), ep("0000000000000022", 1, 0x0e), ep("0000000000000022", 2, 0x100, "Lampe")];
    const name = (id: string, endpoint: number) => linkEndName(t, nodes, eps, { node_id_hex: id, endpoint });
    expect(name(A, 2)).toBe("Schalter, Teil 2");
    expect(name("0000000000000022", 2)).toBe("Lampe");
    expect(linkEndName(t, nodes, eps.slice(0, 2), { node_id_hex: A, endpoint: 1 })).toBe("Schalter");
    expect(name("00000000000000AB", 1)).toBe("Unbekanntes Gerät (…00AB)");
  });

  it("writes and reads the link page's address", () => {
    expect(linkWizardHref(defaultRoutes)).toBe("#/controller/links/new");
    const preset = { source: { node_id_hex: A, endpoint: 1 }, target: { node_id_hex: "0000000000000022", endpoint: 0 }, clusters: ["all", "0x0006"] };
    const href = linkWizardHref(defaultRoutes, preset);
    expect(linkPresetOf(href.split("?")[1])).toEqual(preset);
    expect(linkWizardHref({ controllerLinkNew: "/x?y=1" }, { target: { node_id_hex: A } })).toBe(`/x?y=1&target=${A}`);
  });
});

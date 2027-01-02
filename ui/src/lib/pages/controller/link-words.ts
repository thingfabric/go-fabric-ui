// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The words the link pages share: what a device, one of its parts and a
// function of it are called in a sentence. Ids and cluster names stand under
// "Details" only.
import { named } from "../../i18n";
import type { ControllerNodeSummary, LinkEndpoint } from "../../api/client";
import type { Translate } from "../../i18n";
import { nodeName } from "./format";

/** The device types that hold other endpoints or the node itself, never what a user links: Root Node, Aggregator. */
const STRUCTURAL = new Set([0x0016, 0x000e]);

/** Whether an endpoint is one of the device's own functions, not its root or an aggregator. */
export function isPart(e: Pick<LinkEndpoint, "endpoint" | "device_types">): boolean {
  return e.endpoint !== 0 && !e.device_types.every((d) => STRUCTURAL.has(d.id));
}

/** The words for the clusters a user knows; any other keeps the name the server sends. */
const FUNCTIONS: Readonly<Record<number, string>> = {
  0x0003: "controller.links.function.identify",
  0x0004: "controller.links.function.groups",
  0x0006: "controller.links.function.onoff",
  0x0008: "controller.links.function.level",
  0x0062: "controller.links.function.scenes",
  0x0101: "controller.links.function.lock",
  0x0102: "controller.links.function.cover",
  0x0201: "controller.links.function.thermostat",
  0x0202: "controller.links.function.fan",
  0x0300: "controller.links.function.color",
  0x0400: "controller.links.function.illuminance",
  0x0402: "controller.links.function.temperature",
  0x0405: "controller.links.function.humidity",
  0x0406: "controller.links.function.occupancy",
};

/** What a cluster does in a user's words; one without an id is the whole endpoint. */
export function functionLabel(t: Translate, c: { cluster_hex?: string; id_hex?: string; name?: string }): string {
  const hex = c.cluster_hex ?? c.id_hex;
  if (hex === undefined) return t("controller.links.function.all");
  const key = FUNCTIONS[parseInt(hex, 16)];
  return key ? t(key) : t("controller.links.function.other", { name: c.name || hex });
}

/** The name of a node in a sentence; a node the list does not hold is unknown, with the end of its id to tell two apart. */
export function linkNodeName(t: Translate, nodes: readonly ControllerNodeSummary[], id: string): string {
  const n = nodes.find((x) => x.node_id_hex === id);
  return n ? nodeName(n) : `${t("controller.links.unknown_node")} (…${id.slice(-4)})`;
}

/**
 * The name of one end of a link: a bridged device's own label, else the
 * node's name, with the part's number where the node has several.
 */
export function linkEndName(
  t: Translate,
  nodes: readonly ControllerNodeSummary[],
  endpoints: readonly LinkEndpoint[],
  end: { node_id_hex: string; endpoint: number },
): string {
  const node = linkNodeName(t, nodes, end.node_id_hex);
  const parts = endpoints.filter((e) => e.node_id_hex === end.node_id_hex && isPart(e));
  const own = parts.find((e) => e.endpoint === end.endpoint);
  if (own?.node_label) return own.node_label;
  return parts.length > 1 ? t("controller.links.end", { node, part: end.endpoint }) : node;
}

/** The clusters of a device another one can control: on/off, level, lock, cover, thermostat, fan, color. */
const ACTUATORS = new Set([0x0006, 0x0008, 0x0101, 0x0102, 0x0201, 0x0202, 0x0300]);

/** Whether an endpoint is something a switch can control. */
export function isControllable(e: { endpoint: number; clusters: readonly { id: number }[] }): boolean {
  return e.endpoint !== 0 && e.clusters.some((c) => ACTUATORS.has(c.id));
}

/** Why a link operation was refused or failed, in a sentence. */
export function linkRefusal(
  t: Translate,
  nodes: readonly ControllerNodeSummary[],
  p: { code?: string; detail?: string; title?: string; node_id_hex?: string; needed?: number; limit?: number },
): string {
  const node = p.node_id_hex ? linkNodeName(t, nodes, p.node_id_hex) : t("controller.links.the_device");
  // A reason the page does not know is said in the server's words.
  const other = p.detail || p.title || p.code || "";
  if (p.code?.startsWith("link_")) return named(t, `controller.links.refuse.${p.code}`, other, { node, needed: p.needed ?? "?", limit: p.limit ?? "?" });
  if (p.code === "not_found") return t("controller.links.refuse.not_found");
  return t("controller.links.refuse.other", { error: other });
}

/** Seconds as "45 s", or "2:05" from a minute on. */
export function durationText(t: Translate, seconds: number): string {
  return seconds < 60 ? t("common.seconds_short", { n: seconds }) : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Whether nothing holds the focus: what had it is gone from the page. */
export const focusLost = (): boolean => !document.activeElement || document.activeElement === document.body;

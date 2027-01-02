// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Helpers the controller pages share: a node's display name, the badge of
// a connection state, ids as the contract carries them.
import { named } from "../../i18n";
import type { ControllerNodeSummary } from "../../api/client";
import type { Translate } from "../../i18n";
import { typedMatches } from "../../context";
import { withId } from "../../kit/utils";

/** A node's name: its label, else its product, else its id. */
export function nodeName(
  n: Pick<ControllerNodeSummary, "node_label" | "product_name" | "node_id_hex">,
): string {
  return n.node_label || n.product_name || `0x${n.node_id_hex}`;
}

// Controls, format characters, and what Unicode draws as nothing.
const UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\u2800]/u;

/**
 * What a user types to show which of all nodes n is meant: its name, or its id
 * where another has the same name or the name has characters that do not show.
 */
export function nameToType(n: Parameters<typeof nodeName>[0], all: readonly Parameters<typeof nodeName>[0][]): string {
  const name = nodeName(n).trim();
  const same = all.some((x) => x.node_id_hex !== n.node_id_hex && typedMatches(name, nodeName(x)));
  return !name || same || UNSEEN.test(name) ? `0x${n.node_id_hex}` : name;
}

/** A node in a question: its name, which the device chooses, and its id. */
export function nodeWithId(n: Parameters<typeof nodeName>[0]): string {
  return withId(nodeName(n), `0x${n.node_id_hex}`);
}

/**
 * A node id in decimal, from its hex form: through BigInt, since a node id
 * is 64-bit and a JS number does not carry it. Empty for a malformed id.
 */
export function nodeIdDecimal(hex: string): string {
  if (!/^[0-9a-f]{1,16}$/i.test(hex)) return "";
  return BigInt("0x" + hex).toString(10);
}

/** The vendor of a node or a device: the name the server sends, else the id. */
export function vendorLabel(
  name: string | undefined,
  id: number | undefined,
): string {
  if (name) return name;
  if (id === undefined) return "";
  return `0x${id.toString(16).toUpperCase().padStart(4, "0")}`;
}

export type BadgeVariant =
  "default" | "success" | "warning" | "danger" | "muted";

type Connection = Pick<ControllerNodeSummary, "connection" | "asleep">;

/** Whether the node is away: not connected, and not asleep between two check-ins. */
export const isAway = (n: Connection): boolean => n.connection !== "connected" && !n.asleep;

/** The badge colour of a node's connection. */
export function connectionVariant(n: Connection): BadgeVariant {
  if (n.asleep) return "muted";
  switch (n.connection) {
    case "connected":
      return "success";
    case "reconnecting":
      return "warning";
    case "waiting_for_discovery":
      return "muted";
    default:
      return "danger";
  }
}

/** What a node's connection is called. */
export function connectionLabel(t: Translate, n: Connection): string {
  return n.asleep ? t("controller.asleep.badge") : named(t, `controller.connection.${n.connection}`, n.connection);
}

/** A 32-bit id as "0x0006", the contract's hex form. */
export function hexId(v: number): string {
  return `0x${v.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Parses a decimal number of up to five digits within 0..max; null for
 * anything else ("abc", "1.5", "-1", "1e3", a value above max). Endpoint
 * numbers are 16-bit with 0xFFFF reserved (max 65534), group ids 16-bit
 * (max 65535).
 */
export function parseUint16(s: string, max: number): number | null {
  const t = s.trim();
  if (!/^\d{1,5}$/.test(t)) return null;
  const n = Number(t);
  return n <= max ? n : null;
}

/** The largest endpoint number; 0xFFFF is reserved. */
export const MAX_ENDPOINT = 0xfffe;
/** The largest group id. */
export const MAX_GROUP = 0xffff;

/** Parses "0x0006", "6" or "0006" as hex; null when it is not hex. */
export function parseHexId(s: string): number | null {
  const t = s.trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]{1,8}$/i.test(t)) return null;
  return parseInt(t, 16);
}

/** A byte count as people read it: "512 B", "1.5 KiB", "2.0 MiB". */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

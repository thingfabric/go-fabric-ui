// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matterjs-server, Copyright 2025-2026 Open Home Foundation, Apache-2.0.

// A node's label on the device: BasicInformation.NodeLabel (endpoint 0,
// cluster 0x0028, attribute 0x0005), written through the controller's
// attribute write (issue #115). The path's constants and
// writeNodeLabel are those of matterjs-server
// packages/dashboard/src/util/node-label.ts:11-31 at 8ceddf9a: the label is
// trimmed, and a write status other than success is an error. The length
// in bytes, which that function refuses, is checked by the dialog here
// (nodeLabelTooLong).
import { utf8Length, type ControllerNodeSummary, type FabricClient } from "../../api/client";
import type { Translate } from "../../i18n";
import { draft, type Draft, type Unsaved } from "../../unsaved.svelte";
import { imStatusName, statusHex } from "../../kit/im-status";

export const NODE_LABEL_ENDPOINT = 0;
export const NODE_LABEL_CLUSTER_HEX = "0x0028";
export const NODE_LABEL_ATTRIBUTE_HEX = "0x0005";
/** The longest NodeLabel in bytes of UTF-8 (BasicInformation.NodeLabel, max 32). */
export const NODE_LABEL_MAX_BYTES = 32;

// The statuses a write of the label answers with beyond the read's map.
const WRITE_STATUS: Readonly<Record<number, string>> = {
  0x87: "CONSTRAINT_ERROR",
  0x88: "UNSUPPORTED_WRITE",
};

/** A write the device answered with a status other than success. */
export class NodeLabelWriteError extends Error {
  readonly status: number;
  constructor(status: number) {
    const name = imStatusName(status) ?? WRITE_STATUS[status];
    super(name ? `${name} (${statusHex(status)})` : statusHex(status));
    this.name = "NodeLabelWriteError";
    this.status = status;
  }
}

/** The label typed for node in the rename dialog of scope's page; the page opens the dialog again when it is changed. */
export function labelDraft(unsaved: Unsaved, t: Translate, scope: string, node: Pick<ControllerNodeSummary, "node_id_hex" | "node_label">): Draft<{ label: string }> {
  return draft(unsaved, {
    scope,
    key: `label:${node.node_id_hex}`,
    initial: () => ({ label: node.node_label ?? "" }),
    changed: (v, from) => v.label.trim() !== from.label.trim(),
    name: () => t("unsaved.name.label"),
  });
}

/** Whether label, trimmed, is longer than the device takes. */
export function nodeLabelTooLong(label: string): boolean {
  return utf8Length(label.trim()) > NODE_LABEL_MAX_BYTES;
}

/**
 * Writes label, trimmed, as the node's NodeLabel and returns what was
 * written. A refused request throws the client's error; a write the
 * device refused throws NodeLabelWriteError with its status.
 */
export async function writeNodeLabel(client: Pick<FabricClient, "writeAttribute">, nodeIdHex: string, label: string, waitSeconds?: number): Promise<string> {
  const value = label.trim();
  const res = await client.writeAttribute(nodeIdHex, {
    endpoint: NODE_LABEL_ENDPOINT,
    cluster_hex: NODE_LABEL_CLUSTER_HEX,
    attribute_hex: NODE_LABEL_ATTRIBUTE_HEX,
    value,
    wait_seconds: waitSeconds,
  });
  if (res.status !== 0) throw new NodeLabelWriteError(res.status);
  return value;
}

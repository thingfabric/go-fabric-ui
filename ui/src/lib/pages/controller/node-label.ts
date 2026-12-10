// A node's label on the device: BasicInformation.NodeLabel (endpoint 0,
// cluster 0x0028, attribute 0x0005), written through the controller's
// attribute write (issue #115). Mirrors matterjs-server
// packages/dashboard/src/util/node-label.ts at 0bd06f2: the label is
// trimmed, and a write status other than success is an error.
import { utf8Length, type FabricClient } from "../../api/client";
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

/** Whether label, trimmed, is longer than the device takes. */
export function nodeLabelTooLong(label: string): boolean {
  return utf8Length(label.trim()) > NODE_LABEL_MAX_BYTES;
}

/**
 * Writes label, trimmed, as the node's NodeLabel and returns what was
 * written. A refused request throws the client's error; a write the
 * device refused throws NodeLabelWriteError with its status.
 */
export async function writeNodeLabel(client: Pick<FabricClient, "writeAttribute">, nodeIdHex: string, label: string): Promise<string> {
  const value = label.trim();
  const res = await client.writeAttribute(nodeIdHex, {
    endpoint: NODE_LABEL_ENDPOINT,
    cluster_hex: NODE_LABEL_CLUSTER_HEX,
    attribute_hex: NODE_LABEL_ATTRIBUTE_HEX,
    value,
  });
  if (res.status !== 0) throw new NodeLabelWriteError(res.status);
  return value;
}

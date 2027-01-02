// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// How a page names and sends a request that may wait for its device.
import type { Translate } from "../../i18n";
import type { FabricClient } from "../../api/client";
import type { Wake, WakeKind, WakeSubject } from "../../wake.svelte";
import { nodeName } from "./format";

/** The request kind to node; path names what it is about on the device, never a value. */
export function wakeSubject(
  t: Translate,
  kind: WakeKind,
  node: Parameters<typeof nodeName>[0] | string,
  path: { endpoint?: string | number; cluster?: string; member?: string } = {},
): WakeSubject {
  const what = t(`wake.kind.${kind}`, { endpoint: path.endpoint ?? "", cluster: path.cluster ?? "", member: path.member ?? "" });
  // Without a name the context takes the one of its node list.
  return typeof node === "string" ? { kind, node, what } : { kind, node: node.node_id_hex, nodeName: nodeName(node), what };
}

/**
 * Sends request through wake (Wake.run, also for settle). waited: the notice
 * reports how it ended, and the page does not.
 */
export async function sendAwake<T>(wake: Wake, subject: WakeSubject, request: (client: FabricClient, wakeOperation?: string) => Promise<T>, settle?: () => void): Promise<{ answer: T; waited: boolean }> {
  let waited = false;
  const send = (client: FabricClient, op?: string) => {
    waited = op !== undefined;
    return request(client, op);
  };
  const answer = await wake.run(subject, send, settle);
  return { answer, waited };
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The sentences of the link page: what a plan writes and what stands after a
// failure.
import type { ControllerNodeSummary, LinkChange, LinkEnd, LinkEndpoint } from "../../../api/client";
import type { Translate } from "../../../i18n";
import { functionLabel, linkEndName, linkNodeName } from "../link-words";
import type { RunFailure } from "./link-run.svelte";
import { keyOf } from "./wizard";

/** The names of nodes and their parts as the page's lists give them. */
export interface Names {
  node(id: string): string;
  end(e: LinkEnd): string;
}

export function namesOf(t: Translate, nodes: readonly ControllerNodeSummary[], endpoints: readonly LinkEndpoint[]): Names {
  return { node: (id) => linkNodeName(t, nodes, id), end: (e) => linkEndName(t, nodes, endpoints, e) };
}

/** What a plan does for one target, in sentences. */
export interface TargetSentences {
  key: string;
  lines: string[];
  functions: string;
}

/** The plan by target, in the order of its changes. */
export function planSentences(t: Translate, names: Names, source: LinkEnd, changes: readonly LinkChange[]): TargetSentences[] {
  const by = new Map<string, LinkChange[]>();
  for (const c of changes) by.set(keyOf(c.target), [...(by.get(keyOf(c.target)) ?? []), c]);
  return [...by.entries()].map(([key, of]) => {
    const words = { source: names.end(source), target: names.end(of[0].target) };
    const functions = new Map([...of].sort((a, b) => (a.cluster_hex ?? "").localeCompare(b.cluster_hex ?? "")).map((c) => [c.cluster_hex, functionLabel(t, c)]));
    return {
      key,
      lines: [
        ...(of.some((c) => c.kind === "grant") ? [t("controller.links.review.grant", words)] : []),
        ...(of.some((c) => c.kind === "binding") ? [t("controller.links.review.binding", words)] : []),
      ],
      functions: t("controller.links.review.functions", { functions: [...functions.values()].join(", ") }),
    };
  });
}

const DETAILS = {
  grant: { add: "controller.links.details.grant_add", remove: "controller.links.details.grant_remove" },
  binding: { add: "controller.links.details.binding_add", remove: "controller.links.details.binding_remove" },
} as const;

/** One change with its ids, as the entry it is on the device. */
export function changeDetail(t: Translate, names: Names, c: LinkChange): string {
  const node = (id: string) => `${names.node(id)} (0x${id})`;
  const cluster = c.cluster_hex ? (c.name ? `${c.name} (${c.cluster_hex})` : c.cluster_hex) : t("controller.links.details.whole_endpoint");
  return t(DETAILS[c.kind][c.action], {
    node: node(c.node_id_hex),
    subject: c.subject_hex ? node(c.subject_hex) : "",
    source: c.source_endpoint ?? "",
    cluster,
    target: node(c.target.node_id_hex),
    endpoint: c.target.endpoint,
  });
}

/** One change in a user's words, for what a new plan has more or less. */
export function changeSentence(t: Translate, names: Names, source: LinkEnd, c: LinkChange): string {
  const words = { source: names.end(source), target: names.end(c.target) };
  return `${t(c.kind === "grant" ? "controller.links.review.grant" : "controller.links.review.binding", words)} (${functionLabel(t, c)})`;
}

const GRANT_LEFT = {
  stands: "controller.links.failed.stands",
  unconfirmed: "controller.links.failed.unconfirmed",
  needed: "controller.links.failed.needed",
} as const;

/**
 * What stands after a failure, a sentence per device. Without an outcome a
 * refusal came before a device was asked; any other error says nothing about
 * the devices, and neither does this.
 */
export function outcomeSentences(t: Translate, names: Names, kind: "create" | "undo", source: LinkEnd, f: RunFailure): string[] {
  const nothing = t(kind === "create" ? "controller.links.failed.clean" : "controller.links.remove.unchanged");
  const o = f.outcome;
  if (!o) return f.code.startsWith("link_") || f.code === "not_found" ? [nothing] : [];
  if (!o.changed) return [nothing];
  const out = kind === "undo" ? [t("controller.links.remove.incomplete")] : [];
  if (o.binding === "partial" || o.binding === "unknown" || (kind === "create" && o.binding === "written")) {
    out.push(t("controller.links.failed.binding", { node: names.end(source) }));
  }
  for (const g of o.grants) if (g.state !== "gone") out.push(t(GRANT_LEFT[g.state], { node: names.node(g.target.node_id_hex) }));
  return [...new Set(out)];
}

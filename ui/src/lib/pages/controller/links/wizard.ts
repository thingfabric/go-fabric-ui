// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// What the link page decides without a component: which endpoints can be a
// source and why the others cannot, which targets fit and in which order,
// what a preset opens, and the requests the choices become.
import type { LinkChange, LinkEnd, LinkEndpoint, LinkPlanRequest, LinkTarget } from "../../../api/client";
import type { LinkPreset, LinkPresetEnd } from "../../../context";
import type { Translate } from "../../../i18n";
import { uiLocale } from "../../../kit/dates";
import { isPart } from "../link-words";

/** The most targets one operation takes (LinkRequest.targets). */
export const MAX_TARGETS = 16;

/** The whole endpoint, where a function's cluster stands otherwise. */
export const ALL = "all";

export type WizardStep = "source" | "target" | "review";
export const STEPS: readonly WizardStep[] = ["source", "target", "review"];

/** A chosen target with its functions: cluster ids as hex, or ALL. */
export interface Chosen extends LinkEnd {
  functions: string[];
}

/** One function the source can send and the target takes. */
export interface Match {
  hex: string;
  name: string;
  propose: boolean;
}

export const keyOf = (e: LinkEnd): string => `${e.node_id_hex}-${e.endpoint}`;

const endOf = (e: LinkEnd): LinkEnd => ({ node_id_hex: e.node_id_hex, endpoint: e.endpoint });

/** A cluster id in the form the contract writes, 0x0006; ALL stays. */
export function clusterHex(c: string): string {
  return c === ALL ? ALL : `0x${parseInt(c, 16).toString(16).toUpperCase().padStart(4, "0")}`;
}

/** The functions source can control on target, those a link takes by itself first. */
export function matches(source: LinkEndpoint, target: LinkEndpoint): Match[] {
  const served = new Set(target.server_clusters.map((c) => c.id));
  return source.client_clusters
    .filter((c) => served.has(c.id))
    .map((c) => ({ hex: clusterHex(c.id_hex), name: c.name, propose: c.propose }))
    .sort((a, b) => Number(b.propose) - Number(a.propose));
}

const proposed = (m: readonly Match[]) => m.filter((x) => x.propose);

/** The functions preselected for a target. */
export const proposal = (source: LinkEndpoint, target: LinkEndpoint): string[] => proposed(matches(source, target)).map((m) => m.hex);

/** An endpoint in the target list. */
export interface TargetRow {
  endpoint: LinkEndpoint;
  matches: Match[];
}

/**
 * The endpoints source can control, the best fit first: by the functions a
 * link takes by itself, then by all of them; `first` (a node chosen before)
 * leads.
 */
export function targetRows(endpoints: readonly LinkEndpoint[], source: LinkEndpoint, first?: string): TargetRow[] {
  const own = keyOf(source);
  return endpoints
    .filter((e) => isPart(e) && keyOf(e) !== own)
    .map((endpoint) => ({ endpoint, matches: matches(source, endpoint) }))
    .filter((r) => r.matches.length > 0)
    .sort(
      (a, b) =>
        Number(b.endpoint.node_id_hex === first) - Number(a.endpoint.node_id_hex === first) ||
        proposed(b.matches).length - proposed(a.matches).length ||
        b.matches.length - a.matches.length,
    );
}

/** Why an endpoint is no source here: the contract's reason, or that it does not fit the target chosen before. */
export type Unusable = NonNullable<LinkEndpoint["source_reason"]> | "no_fit";

export interface SourceRow {
  end: LinkEnd;
  endpoint: LinkEndpoint;
  /** Absent for an endpoint that can be chosen. */
  reason?: Unusable;
  /** The row stands for the node: none of its parts can be a source. */
  whole: boolean;
}

export interface SourceGroup {
  node_id_hex: string;
  rows: SourceRow[];
}

// The reason that tells a user most, for a node none of whose parts can be chosen.
const TELLING: readonly Unusable[] = ["events_only", "no_fit", "not_read", "no_client_clusters", "no_binding_cluster"];

/**
 * The possible sources by node: nodes with a part to choose first, then one
 * row per other node with its reason. With wanted, a source has to fit one of
 * these targets.
 */
export function sourceGroups(endpoints: readonly LinkEndpoint[], wanted: readonly LinkEndpoint[] = []): SourceGroup[] {
  const byNode = new Map<string, LinkEndpoint[]>();
  for (const e of endpoints) {
    if (!isPart(e)) continue;
    byNode.set(e.node_id_hex, [...(byNode.get(e.node_id_hex) ?? []), e]);
  }
  const fits = (e: LinkEndpoint) => wanted.length === 0 || wanted.some((w) => keyOf(w) !== keyOf(e) && matches(e, w).length > 0);
  const usable: SourceGroup[] = [];
  const others: SourceGroup[] = [];
  for (const [node_id_hex, parts] of byNode) {
    const rows = parts.map((endpoint): SourceRow => {
      const reason: Unusable | undefined = !endpoint.source ? (endpoint.source_reason ?? "no_binding_cluster") : fits(endpoint) ? undefined : "no_fit";
      return { end: endOf(endpoint), endpoint, whole: false, ...(reason ? { reason } : {}) };
    });
    if (rows.some((r) => !r.reason)) usable.push({ node_id_hex, rows });
    else {
      const row = [...rows].sort((a, b) => TELLING.indexOf(a.reason!) - TELLING.indexOf(b.reason!))[0];
      others.push({ node_id_hex, rows: [{ ...row, whole: true }] });
    }
  }
  return [...usable, ...others];
}

export const usableRows = (groups: readonly SourceGroup[]): SourceRow[] => groups.flatMap((g) => g.rows.filter((r) => !r.reason));

/** What the page opens with. */
export interface Opening {
  step: WizardStep;
  source?: LinkEnd;
  targets: Chosen[];
  /** The node a target was asked for whose part is still to be chosen. */
  targetNode?: string;
  /** A device the preset names is not there. */
  missing: boolean;
  /** Both ends and their functions were given: a link to repair or to check. */
  existing: boolean;
}

function partsOf(endpoints: readonly LinkEndpoint[], end: LinkPresetEnd | undefined): LinkEndpoint[] {
  if (!end) return [];
  return endpoints.filter((e) => e.node_id_hex === end.node_id_hex && (end.endpoint === undefined ? isPart(e) : e.endpoint === end.endpoint));
}

/** Where a preset opens the page and what is chosen there. */
export function openingOf(preset: LinkPreset, endpoints: readonly LinkEndpoint[]): Opening {
  const sources = partsOf(endpoints, preset.source);
  const targets = partsOf(endpoints, preset.target);
  const missing = (!!preset.source && sources.length === 0) || (!!preset.target && targets.length === 0);
  const exact = preset.source?.endpoint !== undefined && preset.target?.endpoint !== undefined && !!preset.clusters?.length;
  if (exact && !missing) {
    return { step: "review", source: endOf(sources[0]), targets: [{ ...endOf(targets[0]), functions: [...new Set(preset.clusters!.map(clusterHex))] }], missing: false, existing: true };
  }
  const out: Opening = { step: "source", targets: [], missing, existing: false };
  if (targets.length > 1) out.targetNode = targets[0].node_id_hex;
  // A node with several switches asks which one; the first is marked.
  const usable = usableRows(sourceGroups(sources, targets));
  const source = usable[0]?.endpoint;
  if (source) out.source = endOf(source);
  if (targets.length === 1) out.targets = [{ ...endOf(targets[0]), functions: source ? proposal(source, targets[0]) : [] }];
  if (usable.length === 1) out.step = "target";
  return out;
}

/** The choices kept when the source changes: what the new source can control, with its proposal where nothing chosen is left. */
export function rechoose(chosen: readonly Chosen[], source: LinkEndpoint, endpoints: readonly LinkEndpoint[]): Chosen[] {
  return chosen.flatMap((c) => {
    const target = endpoints.find((e) => keyOf(e) === keyOf(c));
    const fit = target ? matches(source, target) : [];
    if (!target || fit.length === 0 || keyOf(c) === keyOf(source)) return [];
    const kept = c.functions.filter((f) => fit.some((m) => m.hex === f));
    return [{ ...endOf(c), functions: kept.length > 0 ? kept : proposal(source, target) }];
  });
}

/** The choices as the contract's targets; an endpoint named as a whole and by clusters stands twice. */
export function toTargets(chosen: readonly Chosen[]): LinkTarget[] {
  return chosen.flatMap((c) => {
    const clusters = c.functions.filter((f) => f !== ALL);
    return [
      ...(c.functions.includes(ALL) ? [{ ...endOf(c), all_clusters: true }] : []),
      ...(clusters.length > 0 ? [{ ...endOf(c), clusters_hex: clusters }] : []),
    ];
  });
}

export const planRequest = (source: LinkEnd, chosen: readonly Chosen[]): LinkPlanRequest => ({ source: endOf(source), targets: toTargets(chosen) });

/** The contract's targets as choices, one per endpoint. */
export function fromTargets(targets: readonly LinkTarget[]): Chosen[] {
  const out = new Map<string, Chosen>();
  for (const t of targets) {
    const c = out.get(keyOf(t)) ?? { ...endOf(t), functions: [] };
    c.functions.push(...(t.all_clusters ? [ALL] : (t.clusters_hex ?? [])));
    out.set(keyOf(t), c);
  }
  return [...out.values()];
}

const changeKey = (c: LinkChange) => [c.kind, c.action, c.node_id_hex, c.subject_hex, c.source_endpoint, keyOf(c.target), c.cluster_hex].join("|");

/** What a new plan writes that the one shown did not, and the other way round. */
export function planDifference(before: readonly LinkChange[], now: readonly LinkChange[]): { added: LinkChange[]; gone: LinkChange[] } {
  const a = new Set(before.map(changeKey));
  const b = new Set(now.map(changeKey));
  return { added: now.filter((c) => !a.has(changeKey(c))), gone: before.filter((c) => !b.has(changeKey(c))) };
}

/**
 * What taking a failed set-up back removes: the links whose Binding the plan
 * was to add. A link that stood before and lacked its grant only is not among
 * them, since the removal would take it off as well.
 */
export function undoTargets(changes: readonly LinkChange[]): LinkTarget[] {
  const added = new Map<string, Chosen>();
  for (const c of changes) {
    if (c.kind !== "binding" || c.action !== "add") continue;
    const t = added.get(keyOf(c.target)) ?? { ...endOf(c.target), functions: [] };
    t.functions.push(c.cluster_hex ?? ALL);
    added.set(keyOf(c.target), t);
  }
  return toTargets([...added.values()]);
}

/** The items as a list in the page's language: "A, B and C". */
export function listed(t: Translate, items: readonly string[]): string {
  try {
    return new Intl.ListFormat(uiLocale(t)).format(items);
  } catch {
    return items.join(", ");
  }
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Every key a page or kit component uses exists in both catalogues, and
// the catalogues hold the same keys. Mirrors openccu-loom
// assets/ui/src/lib/i18n.catalog-coverage.test.ts at b40b289a.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { catalogKeys, catalogs, createTranslator, detectLocale, englishFromSource, format, named } from "./index";
import { linkRefusal } from "../pages/controller/link-words";
import {
  DENIED_CODES,
  type AclEntry,
  type BLEDecision,
  type CommissioningOperation,
  type ConformanceVerdict,
  type ConnectionState,
  type ControllerCapabilities,
  type ControllerNodeSummary,
  type Credential,
  type DiagnosticEvent,
  type EventRecord,
  type IcdState,
  type LinkCheck,
  type LinkEndpoint,
  type LinkGrant,
  type LinkProgress,
  type LinkState,
  type LinkWarning,
  type MdnsFinding,
  type PairingStep,
  type PendingUpdate,
  type StoredImage,
  type Problem,
  type SurfaceDecision,
  type SurfaceElement,
} from "../api/client";
import { TOPOLOGY_KINDS, TOPOLOGY_STATES, TOPOLOGY_STRENGTHS } from "../kit/graph-layout";
import { IM_STATUS } from "../kit/im-status";
import type { WakeKind } from "../wake.svelte";
import { LEVELS } from "../pages/operation/log";
import { ECOSYSTEM_HINTS } from "../pages/node/ecosystems";
import { REASON_CODES, STATE_WORDS } from "../pages/node/surface";
import { HOST_KINDS, KINDS as REPORT_KINDS, OUTCOMES, RESPONSIBILITIES, STEP_RESULTS } from "../pages/reports/report";

/** The values of a Record over a contract type: a value the contract adds fails the type check. */
const of = <K extends string>(r: Record<K, true>): string[] => Object.keys(r);

// Every prefix a template-literal t() call uses, with the values its
// expression can take.
const TEMPLATE_KEYS: Record<string, readonly (string | number)[]> = {
  "common.denied.": DENIED_CODES.flatMap((c) => [c, `${c}_hint`]),
  "controller.acl.mode.": of<AclEntry["auth_mode"]>({ pase: true, case: true, group: true, unknown: true }),
  "controller.acl.privilege.": of<AclEntry["privilege"]>({ view: true, proxy_view: true, operate: true, manage: true, administer: true, unknown: true }),
  "controller.commission.ble_skipped.": of<NonNullable<BLEDecision["reason"]>>({ no_central: true, network_only: true, code_without_ble: true, no_network: true }),
  // The words of ControllerEvent.detail the page has a text for, and CommissioningOperation.warnings.
  "controller.commission.reason.": ["already_commissioned", "already_on_fabric", "bad_request", "cancelled", "conflict", "internal", "no_device", "node_error", "not_found", "stopping", "timeout", "too_many", "unconfirmed"],
  "controller.commission.warning.": of<NonNullable<CommissioningOperation["warnings"]>[number]>({ not_saved: true }),
  "controller.commission.step.": of<PairingStep["phase"]>({ started: true, succeeded: true, failed: true, skipped: true }),
  "controller.connection.": of<ConnectionState>({ connected: true, disconnected: true, reconnecting: true, waiting_for_discovery: true }),
  "controller.credential.kind_": of<Credential["kind"]>({ wifi: true, thread: true }),
  // The keys of model.ts's FormError.
  "controller.form.error.": ["required", "integer", "number", "range", "length", "hex", "encoding", "json"],
  "controller.icd.mode.": of<NonNullable<IcdState["operating_mode"]>>({ sit: true, lit: true }),
  "controller.inventory.conformance.": of<ConformanceVerdict["status"]>({ unknown: true, incomplete: true, clean: true, violated: true }),
  // Nodes.svelte TABS, Node.svelte TABS, Overview.svelte flags.
  "controller.nodes.tab.": ["list", "links", "network"],
  // The links (contract 0.28.0).
  "controller.links.state.": of<LinkState>({ ok: true, grant_missing: true, target_unknown: true, not_read: true }),
  "controller.links.grant_state.": of<LinkGrant["state"]>({ orphan: true, subject_unknown: true, subject_unread: true }).flatMap((s) => [s, `${s}_hint`]),
  "controller.links.badge.": of<NonNullable<ControllerNodeSummary["link_source"]>>({ capable: true, events_only: true }).flatMap((s) => [s, `${s}_hint`]),
  "controller.links.reason.": of<NonNullable<LinkEndpoint["source_reason"]>>({ not_read: true, events_only: true, no_binding_cluster: true, no_client_clusters: true }),
  "controller.links.warn.": of<LinkWarning["code"]>({ await_wake: true, sleepy: true, offline: true }),
  "controller.links.progress.": of<NonNullable<LinkProgress["step"]>>({
    queued: true, read: true, await_wake: true, sleepy_node: true, write_acl: true, write_binding: true, retry: true, restore_binding: true, withdraw: true,
  }),
  "controller.links.check.": of<LinkCheck["state"]>({ reacted: true, silent: true, not_observable: true }),
  "controller.links.step.": ["source", "target", "review"],
  "controller.links.refuse.": of<Extract<Problem["code"], `link_${string}`>>({
    link_plan_changed: true, link_acl_full: true, link_limits_unknown: true, link_not_bindable: true, link_not_read: true,
    link_grant_needed: true, link_binding_full: true, link_cancelled: true, link_node_asleep: true, link_failed: true, link_too_many_operations: true,
  }),
  "controller.node.tab.": ["overview", "endpoints", "inventory", "events", "attributes", "acl", "bindings", "window", "icd", "fabrics", "updates"],
  "controller.overview.flag.": [
    "supports_thread",
    "supports_wifi",
    "supports_ethernet",
    "mains_powered",
    "battery_powered",
    "intermittently_connected",
    "thread_sleepy_end_device",
  ],
  "controller.inventory.mismatch_": of<NonNullable<Problem["field"]>>({ vendor: true, product: true, discriminator: true }),
  "controller.settings.cap.": of<keyof ControllerCapabilities>({ ota: true, credentials: true, ble: true, diagnostics: true, onboarding_codes: true, update_images: true, diagnostic_reports: true, links: true, commission_operations: true, local_removal: true, wake_operations: true, update_withdrawal: true }),
  "controller.updates.status.": of<PendingUpdate["status"]>({ queued: true, in_progress: true, stalled: true }),
  "controller.updates.mode.": of<StoredImage["mode"]>({ prod: true, test: true, local: true }),
  "events.priority.": of<EventRecord["priority"]>({ debug: true, info: true, critical: true }),
  "graph.kind.": TOPOLOGY_KINDS,
  "graph.state.": TOPOLOGY_STATES,
  "graph.strength.": TOPOLOGY_STRENGTHS,
  "inventory.status.": Object.values(IM_STATUS),
  "node.diag.ecosystem.": ["apple", "google", "amazon", "smartthings", "aqara", "home_assistant", "unknown"],
  "node.diag.kind_": of<DiagnosticEvent["kind"]>({ pairing: true, session: true, discovery: true, reachability: true, icd: true, ota: true, camera: true }),
  "node.diag.severity.": of<MdnsFinding["severity"]>({ error: true, warning: true }),
  "node.pair.hints.": ECOSYSTEM_HINTS.map((h) => h.ecosystem),
  // GeneralDiagnostics BootReasonEnum 0–6, as the status page shows them.
  "node.status.boot_reason.": [0, 1, 2, 3, 4, 5, 6],
  // Surface.svelte: the cluster lists' column labels, changeKind's answers.
  "node.surface.": ["col_attributes", "col_accepted", "col_generated", "col_events"],
  "node.surface.change_": ["added", "removed", "changed"],
  "node.surface.reason.": REASON_CODES,
  "node.surface.state.": STATE_WORDS,
  "node.surface.kind.": of<SurfaceElement["kind"]>({ "device-type": true, cluster: true, feature: true, attribute: true, command: true, event: true }),
  "node.surface.verdict.": of<SurfaceDecision["verdict"]>({ keep: true, warn: true, remove: true, refuse: true }),
  "node.tab.": ["status", "pair", "fabrics", "selection", "endpoints", "surface", "diagnostics", "topology"],
  "operation.level.": LEVELS,
  // The report pages (contract 0.24.0): go-fabric's enumerations as report.ts lists them,
  // and the host kinds the catalogue names.
  "report.kind.": [...REPORT_KINDS, ...HOST_KINDS],
  // A host kind's run label (0.25.0); an unknown one falls back to its kind label.
  "report.run.": HOST_KINDS,
  "report.outcome.": OUTCOMES,
  "report.result.": STEP_RESULTS,
  "report.responsibility.": RESPONSIBILITIES,
  "wake.kind.": of<WakeKind>({ invoke: true, write: true, acl: true, bindings: true, decommission: true, interview: true, window_open: true, window_close: true, fabric_remove: true, icd_unregister: true }),
};

const SRC = fileURLToPath(new URL("../../", import.meta.url));

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.(svelte|ts)$/.test(e.name) && !e.name.endsWith(".test.ts") && !e.name.endsWith(".gen.ts")) out.push(p);
  }
  return out;
}

const code = sources(SRC).map((f) => fs.readFileSync(f, "utf8")).join("\n");
const en = new Set(catalogKeys("en"));
const de = new Set(catalogKeys("de"));
const NAMESPACES = [...new Set([...en].map((k) => k.split(".")[0]))];

// Template-literal prefixes whose key may be missing by design: the code
// asks the catalogue and shows the raw value when the key is not there
// (Graph.svelte detailName, Diagnostics.svelte ecosystemName).
// A diagnosis code and a guided step's id (report.ts) are go-fabric's and
// grow with it: the catalogue translates those it names, the report's
// English text stands for the rest (contract 0.24.0).
const FALLBACK_PREFIXES = new Set(["graph.detail.", "node.diag.ecosystem.", "report.code.", "report.step."]);

/**
 * Every string literal of `src` that names a catalogue namespace — the
 * argument of t(), both branches of a ternary inside it, and a key handed
 * to t() through a variable or a parameter alike.
 */
function literalKeys(src: string, namespaces: readonly string[]): string[] {
  const re = new RegExp(`(["'])((?:${namespaces.join("|")})\\.[a-z0-9_.]+)\\1`, "g");
  return [...src.matchAll(re)].map((m) => m[2]);
}

/** The prefix of every template literal that starts with a catalogue namespace and an interpolation. */
function templatePrefixes(src: string, namespaces: readonly string[]): string[] {
  const re = new RegExp(`\`((?:${namespaces.join("|")})\\.[a-z0-9_.]*)\\$\\{`, "g");
  return [...src.matchAll(re)].map((m) => m[1]);
}

describe("catalogues", () => {
  it("hold the same keys in English and German", () => {
    expect([...en].filter((k) => !de.has(k))).toEqual([]);
    // The report's diagnosis and step texts are German only: their English
    // is the report's own (ENGLISH_FROM_SOURCE).
    expect([...de].filter((k) => !en.has(k) && !englishFromSource(k))).toEqual([]);
  });

  // Not only the first literal of a t() call: every literal in a
  // catalogue namespace is a key, wherever it is written.
  it("define every literal key the code names, in both catalogues", () => {
    // A literal ending in a dot is a prefix, not a key (ENGLISH_FROM_SOURCE).
    const used = new Set(literalKeys(code, NAMESPACES).filter((k) => !k.endsWith(".")));
    expect(used.size).toBeGreaterThan(400);
    expect([...used].filter((k) => !en.has(k) || !de.has(k))).toEqual([]);
  });

  it("read a ternary's both keys and a key passed through a variable", () => {
    const src = `t(ok ? "node.endpoints.reachable" : "node.endpoints.unreachable_typo"); act(n, f, 'controller.nodes.removed_typo'); const k = \`graph.kind.\${x}\`;`;
    expect(literalKeys(src, NAMESPACES)).toEqual(["node.endpoints.reachable", "node.endpoints.unreachable_typo", "controller.nodes.removed_typo"]);
    expect(templatePrefixes(src, NAMESPACES)).toEqual(["graph.kind."]);
    expect(literalKeys(`"nodes.x" "common" "common.x.y"`, NAMESPACES)).toEqual(["common.x.y"]);
  });

  // A template-literal t() call builds its key at run time: every prefix
  // the code uses has an enumeration here — a Record over the contract
  // type, or the constant list the page builds from — and every key it
  // enumerates is in both catalogues. A prefix without one fails, so a
  // new call cannot pass on any key that merely starts with it. The
  // template literal need not stand in the t() call: one built into a
  // variable first counts too.
  it("define every key a template literal can build", () => {
    const prefixes = new Set(templatePrefixes(code, NAMESPACES));
    expect(prefixes.size).toBeGreaterThan(20);
    const missing = [...prefixes].filter((p) => !(p in TEMPLATE_KEYS) && !FALLBACK_PREFIXES.has(p));
    expect(missing, "a template-literal prefix without an enumeration in TEMPLATE_KEYS").toEqual([]);
    const keys = Object.entries(TEMPLATE_KEYS).flatMap(([p, vs]) => vs.map((v) => p + v));
    expect(keys.filter((k) => !en.has(k) || !de.has(k))).toEqual([]);
  });

  // Each contract enum as a Record over its type: a value the contract
  // adds fails the type check here (npm run check) until the record, and
  // with it the catalogue, names it.
  it("name every value of the contract's enumerations the pages translate", () => {
    const kinds: Record<DiagnosticEvent["kind"], true> = { pairing: true, session: true, discovery: true, reachability: true, icd: true, ota: true, camera: true };
    const severities: Record<MdnsFinding["severity"], true> = { error: true, warning: true };
    const connections: Record<ConnectionState, true> = { connected: true, disconnected: true, reconnecting: true, waiting_for_discovery: true };
    const privileges: Record<AclEntry["privilege"], true> = { view: true, proxy_view: true, operate: true, manage: true, administer: true, unknown: true };
    const modes: Record<AclEntry["auth_mode"], true> = { pase: true, case: true, group: true, unknown: true };
    const icdModes: Record<NonNullable<IcdState["operating_mode"]>, true> = { sit: true, lit: true };
    const updates: Record<PendingUpdate["status"], true> = { queued: true, in_progress: true, stalled: true };
    const credentials: Record<Credential["kind"], true> = { wifi: true, thread: true };
    const caps: Record<keyof ControllerCapabilities, true> = { ota: true, credentials: true, ble: true, diagnostics: true, onboarding_codes: true, update_images: true, diagnostic_reports: true, links: true, commission_operations: true, local_removal: true, wake_operations: true, update_withdrawal: true };
    const imageModes: Record<StoredImage["mode"], true> = { prod: true, test: true, local: true };
    const phases: Record<PairingStep["phase"], true> = { started: true, succeeded: true, failed: true, skipped: true };
    const keys = [
      ...Object.keys(kinds).map((v) => `node.diag.kind_${v}`),
      ...Object.keys(severities).map((v) => `node.diag.severity.${v}`),
      ...Object.keys(connections).map((v) => `controller.connection.${v}`),
      ...Object.keys(privileges).map((v) => `controller.acl.privilege.${v}`),
      ...Object.keys(modes).map((v) => `controller.acl.mode.${v}`),
      ...Object.keys(icdModes).map((v) => `controller.icd.mode.${v}`),
      ...Object.keys(updates).map((v) => `controller.updates.status.${v}`),
      ...Object.keys(imageModes).map((v) => `controller.updates.mode.${v}`),
      ...Object.keys(credentials).map((v) => `controller.credential.kind_${v}`),
      ...Object.keys(caps).map((v) => `controller.settings.cap.${v}`),
      ...Object.keys(phases).map((v) => `controller.commission.step.${v}`),
    ];
    expect(keys.filter((k) => !en.has(k) || !de.has(k))).toEqual([]);
  });

  it("use the same placeholders in English and German", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    const differ = Object.keys(catalogs.en).filter((k) => k in catalogs.de && names(catalogs.en[k]) !== names(catalogs.de[k]));
    expect(differ).toEqual([]);
  });

  it("name every tab of the controller's node page and every node action", () => {
    for (const v of ["overview", "endpoints", "attributes", "acl", "bindings", "window", "icd", "fabrics", "updates"]) expect(en.has(`controller.node.tab.${v}`)).toBe(true);
  });
});

describe("translator", () => {
  it("falls back from the locale to English to the key, and formats placeholders", () => {
    let loc = "de";
    const t = createTranslator(() => loc, { de: { "host.only": "nur hier" } });
    expect(t("node.tab.pair")).toBe("Koppeln");
    expect(t("host.only")).toBe("nur hier");
    expect(t("no.such.key")).toBe("no.such.key");
    loc = "fr";
    expect(t("node.tab.pair")).toBe("Pair");
    expect(t("node.status.fabrics", { count: 2 })).toBe("2 fabrics");
    expect(format("{a} {b}", { a: 1 })).toBe("1 {b}");
  });

  it("says a server's value by the catalogue, and one it does not know as it came", () => {
    const t = createTranslator(() => "de");
    expect(named(t, "controller.connection.connected", "connected")).toBe("Verbunden");
    expect(named(t, "controller.connection.future_value", "future_value")).toBe("future_value");
    expect(linkRefusal(t, [], { code: "link_future", detail: "the server's words" })).toBe("the server's words");
  });

  it("detects German from the first browser language only", () => {
    expect(detectLocale(["de-DE", "en"])).toBe("de");
    expect(detectLocale(["en-US", "de"])).toBe("en");
    expect(detectLocale([])).toBe("en");
  });
});

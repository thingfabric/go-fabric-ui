// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The controller family's state: the controller's status, the node list,
// the credentials and the update queue, and the progress of a
// commissioning, kept current by the controller stream. One instance per
// fabric-ui context, as the node store.
import {
  ApiError,
  deniedCode,
  type AvailableUpdate,
  type AvailableUpdateList,
  type FoundUpdate,
  type UpdateCheckError,
  type BLEDecision,
  type ControllerEvent,
  type ControllerNodeSummary,
  type CommissioningOperation,
  type ControllerStatus,
  type Credential,
  type FabricClient,
  isNoAnswer,
  type LinkCheck,
  type LinkCheckRequest,
  type LinkProgress,
  type PairingStep,
  type Problem,
  type UpdateQueue,
} from "./api/client";
import { subscribeControllerStream, type ControllerStreamEvent, type StreamState } from "./api/stream";
import { createHeld } from "./held";
import { askingAgain, createLive, createReader, type LiveState } from "./live.svelte";
import { pace } from "./pace";
import { inOrder, mayPass, repeat } from "./reads";
import { isAdminStatus, type Toast } from "./store.svelte";
import type { Translate } from "./i18n";

export type CommissionPhase = "idle" | "started" | "succeeded" | "failed";

export interface CommissionProgress {
  phase: CommissionPhase;
  /** The failure's kind (no_device, timeout, …) of a failed commissioning. */
  detail: string | null;
  /** The node a succeeded commissioning added. */
  nodeIdHex: string | null;
  /** The steps the controller reported, in order, each as it started and ended (0.7.0). */
  steps: PairingStep[];
  /** Whether the commissioning searches over Bluetooth LE and, if not, why (0.7.1); null until reported. */
  ble: BLEDecision | null;
  /** The diagnostic report a failed commissioning left (0.24.0); null without one. */
  reportId: string | null;
  /** Whether it can still be cancelled (0.31.0); false where the server does not say. */
  cancellable: boolean;
  /** What a success warns of (0.31.0). */
  warnings: string[];
  /** The problem a failed commissioning's request answered; null until the answer or the operation is read. */
  problem: Problem | null;
}

export interface ControllerStoreDeps {
  t: Translate;
  toast: Toast;
  /** Subscribes to the controller stream, as NodeStoreDeps.subscribe; the default opens an EventSource on the client's URL. */
  subscribe?: (onEvent: (ev: ControllerStreamEvent) => void, onResync?: () => void, onState?: (s: StreamState) => void) => () => void;
}

/**
 * The session storage's records of the operations a reload picks up. Two
 * controllers behind one proxy share an origin and so a storage: the key is
 * the address the API resolves to.
 */
const recordKey = (what: string, baseUrl: string) =>
  `fabric-ui.${what}:${typeof document === "undefined" ? baseUrl : new URL(baseUrl, document.baseURI).href}`;
export const linkRunKey = (baseUrl: string) => recordKey("link-operation", baseUrl);
export const linkRemovalKey = (baseUrl: string) => recordKey("link-removal", baseUrl);
export const commissionRunKey = (baseUrl: string) => recordKey("commissioning", baseUrl);

const IDLE: CommissionProgress = { phase: "idle", detail: null, nodeIdHex: null, steps: [], ble: null, reportId: null, cancellable: false, warnings: [], problem: null };

/** How often events may make the store read a list again, and a page that follows an epoch. */
const RELOAD_MS = 1000;

/** steps with step in its last phase. */
function withStep(steps: PairingStep[], step: PairingStep): PairingStep[] {
  const open = (s: PairingStep) => s.phase === "started" && s.number === step.number && s.sub === step.sub && s.name === step.name;
  return step.phase !== "started" && steps.some(open) ? steps.map((s) => (open(s) ? step : s)) : [...steps, step];
}

/** A node id as the events and lists carry it: 16 hex digits, upper case. */
const nodeKey = (nodeIdHex: string) => nodeIdHex.toUpperCase().padStart(16, "0");

export function createControllerStore(client: FabricClient, deps: ControllerStoreDeps) {
  let status = $state<ControllerStatus | null>(null);
  const live = createLive();
  const reader = createReader(client);
  // null until probed; false when the host serves no controller (404).
  let present = $state<boolean | null>(null);
  let statusError = $state<string | null>(null);
  // The 403 problem code of the last status read, or null (0.10.0).
  let statusDenied = $state<string | null>(null);
  // The 403 problem code the stream was refused with, or null (0.10.0).
  let streamDenied = $state<string | null>(null);
  // Set by reset() until the next status stands, as the node store's.
  let signedOut = $state(false);
  // The commissionings by id, each on its own: two browsers may pair at
  // once. An event of a server before 0.10.0 has no id ("").
  let commissionings = $state.raw<Record<string, CommissionProgress>>({});
  // The number of each one's last event; a gap hides some.
  const seqs = new Map<string, number>();
  // The commissioning begun here, and the one shown without one.
  let runId = $state<string | null>(null);
  let shownId = $state<string | null>(null);
  const progress = (): CommissionProgress => commissioningOf(runId ?? shownId ?? "") ?? IDLE;
  let nodes = $state<ControllerNodeSummary[]>([]);
  let nodesLoading = $state(false);
  let nodesError = $state<string | null>(null);
  // The pages asked for it: a gap reads it again, also when the first read failed.
  let credentialsAsked = false;
  let updatesAsked = false;
  let credentials = $state<Credential[]>([]);
  let credentialsError = $state<string | null>(null);
  // The queue and, from contract 0.21.0, the updates the controller found
  // and keeps per node (available_updates): the server's state, which
  // outlives the page, a reload and a restart (issue #115).
  let updates = $state<UpdateQueue | null>(null);
  // The nodes whose check failed in the check this page ran last, from
  // its answer's errors: the controller keeps a failed check only for a
  // node with a found update (FoundUpdate.check_error), so a node without
  // one shows the failure until the next check or a reload.
  let checkErrors = $state<UpdateCheckError[]>([]);
  let updatesError = $state<string | null>(null);
  // An update check runs on the server, its request open or given up.
  let checking = $state(false);
  // Bumped on every event about a node, so an open node page reloads.
  let revision = $state(0);
  let changed = $state<string | null>(null);
  // nodeEpochs counts each node's events. revision with changed cannot tell
  // them apart: a page's effect runs once for a burst and sees the last one.
  let nodeEpochs = $state<Record<string, number>>({});
  // gapEpoch moves when events may have been missed.
  let gapEpoch = $state(0);
  // graphEpoch moves, once per burst, on every topology_changed: the
  // network graph's page (GET /controller/topology) reloads when it does.
  let graphEpoch = $state(0);
  // diagnosticEpoch moves, once per burst, on every
  // controller_diagnostic_event (0.9.0): the diagnostics page reloads.
  let diagnosticEpoch = $state(0);
  // reportEpoch moves on every diagnostic_report (0.24.0): the reports
  // card and a node's offline hint reload.
  let reportEpoch = $state(0);
  // nodeSetEpoch moves on every node_added and node_removed, and after a gap: the onboarding
  // inventory (0.13.0), which the store does not hold, reloads.
  let nodeSetEpoch = $state(0);
  // linkEpoch moves when a link operation ended, whoever ran it (0.28.0), and after a gap:
  // the link list reloads.
  let linkEpoch = $state(0);
  // The pages that follow a link operation; each gets every event, in order.
  const held = createHeld();
  const linkListeners = new Set<(p: LinkProgress) => void>();
  const wakeListeners = new Set<(ev: ControllerEvent) => void>();
  const resyncListeners = new Set<() => void>();
  const resetListeners = new Set<() => void>();
  const commissioningListeners = new Set<(id: string, gap: boolean) => void>();

  let unsub: (() => void) | null = null;
  // The server refused the stream: unsub closes nothing.
  let streamOver = false;
  // The server takes the host's admin secret: the user is asked, not the server again.
  let adminSecret = false;
  // The stream was subscribed without the right, or has lost it: what the
  // right shows has to be read when it is there.
  let rightMissed = false;
  // connect() was called and disconnect() was not: a status that grants the
  // right opens the stream.
  let wanted = false;
  // Moves with every disconnect: what was under way then goes no further.
  let halts = 0;
  let closed = false;
  // Whether the stream was connected before: connecting again resyncs.
  let connectedBefore = false;
  const reload = pace(RELOAD_MS, () => Promise.all([loadNodes(), loadStatus()]));
  const updatesReload = pace(RELOAD_MS, () => fetchUpdates());
  const graphPace = pace(RELOAD_MS, () => graphEpoch++);
  const diagnosticPace = pace(RELOAD_MS, () => diagnosticEpoch++);

  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const isAdmin = () => isAdminStatus(status);
  // As the node store's: a status that could not be read says nothing.
  const adminDenied = () => (status !== null ? !isAdmin() : statusDenied !== null || signedOut);

  const statusReads = inOrder();
  const nodesReads = inOrder();
  const credentialsReads = inOrder();
  const updatesReads = inOrder();
  // Moves when the admin right ends, as the node store's adminGen.
  let rightGen = 0;

  /** Reads the status; a 404 marks the family absent, not an error. */
  async function loadStatus() {
    await fetchStatus();
  }

  // The loaders answer whether the server did: false is worth another try.
  async function fetchStatus(): Promise<boolean> {
    const turn = statusReads.next();
    statusError = null;
    try {
      const s = await reader.read((c) => c.controllerStatus());
      if (!turn.take()) return true;
      const wasAdmin = isAdmin();
      adminSecret = s.admin_secret === true;
      status = s;
      present = true;
      statusDenied = null;
      signedOut = false;
      if (isAdmin()) rightBack(wasAdmin);
      else rightGone();
      return true;
    } catch (err) {
      // Once the controller answered, only its own 404 says that there is
      // none: a proxy answers one for a host that is away.
      const absent = err instanceof ApiError && err.status === 404 && (!!err.problem || present !== true);
      const denied = deniedCode(err) ?? null;
      if ((turn.newest || denied !== null) && turn.take()) {
        if (absent) {
          present = false;
          status = null;
          return true;
        }
        statusError = message(err);
        // Any other failure says nothing about the controller: what was read stays.
        if (denied !== null) {
          // Another refusal is news: it is asked about as the first one was.
          if (adminDenied() && statusDenied !== denied) askAgain.stop();
          statusDenied = denied;
          status = null;
          signedOut = false;
          rightGone();
        }
      }
      return absent || !mayPass(err);
    }
  }

  // Drops what only an administrator's requests put here: the nodes, the
  // credentials' names, the updates and the commissionings but the one begun
  // here, which stays unseen. An answer still on its way is dropped too.
  function dropAdminData() {
    dropReads();
    checking = false;
    nodesError = credentialsError = updatesError = null;
    if (nodes.length > 0) nodes = [];
    if (credentials.length > 0) credentials = [];
    updates = null;
    if (checkErrors.length > 0) checkErrors = [];
    changed = shownId = null;
    keepCommissionings((id) => id === runId);
    reload.stop();
    updatesReload.stop();
  }

  // What is on its way for an administrator's pages counts no more.
  function dropReads() {
    nodesReads.drop();
    credentialsReads.drop();
    updatesReads.drop();
    rightGen++;
    nodesLoading = false;
  }

  // The right ended: its data goes, and the stream opened with it closes —
  // the server tests the right once, at the open.
  function rightGone() {
    dropAdminData();
    rightMissed = true;
    askAgain.later();
    if (deps.subscribe || streamOver) return;
    closeStream();
    live.closed();
  }

  // What went with the right is read again: by the new stream's resync, or
  // here where the channel is the host's.
  function rightBack(wasAdmin: boolean) {
    if (!wanted || wasAdmin || !(rightMissed || streamOver || !unsub)) return;
    rightMissed = false;
    if (deps.subscribe && unsub) return resync();
    closeStream();
    openStream();
  }

  // As the node store's askAgain: a refusal need not last.
  const askAgain = askingAgain(async () => {
    if (!wanted || adminSecret || signedOut || present === false) return true;
    await fetchStatus();
    if (!wanted) return true;
    if (statusError !== null || !isAdmin()) return false;
    if (!streamOver) return true;
    closeStream();
    openStream();
    // The stream's open ends it.
    return false;
  });

  /**
   * The session ended, as the node store's suspend: forgets everything read
   * and closes the stream. That the host serves a controller (present) stays,
   * and so do the operations begun here, unseen until the right is back.
   */
  function suspend() {
    disconnect();
    clearTimers();
    dropAdminData();
    statusReads.drop();
    status = null;
    statusError = statusDenied = streamDenied = null;
    signedOut = true;
    rightMissed = false;
  }

  /** The user signed out: suspend, and the operations begun here are forgotten too; the server goes on with them. */
  function reset() {
    suspend();
    credentialsAsked = updatesAsked = false;
    runId = null;
    keepCommissionings(() => false);
    for (const fn of [...resetListeners]) fn();
    try {
      for (const key of [linkRunKey, linkRemovalKey, commissionRunKey]) sessionStorage.removeItem(key(client.baseUrl));
    } catch {
      // Without a session storage nothing was kept.
    }
  }

  /** Calls fn when the user signed out (reset), until the returned function is called. */
  function onReset(fn: () => void): () => void {
    resetListeners.add(fn);
    return () => resetListeners.delete(fn);
  }

  const loadNodes = async () => void (await fetchNodes());
  async function fetchNodes(): Promise<boolean> {
    const turn = nodesReads.next();
    nodesLoading = true;
    nodesError = null;
    try {
      const list = (await reader.read((c) => c.controllerNodes())).nodes;
      if (turn.take()) nodes = list;
      return true;
    } catch (err) {
      if (turn.newest) nodesError = message(err);
      return !mayPass(err);
    } finally {
      if (turn.newest) nodesLoading = false;
    }
  }

  const loadCredentials = async () => void (await fetchCredentials());
  async function fetchCredentials(): Promise<boolean> {
    credentialsAsked = true;
    const turn = credentialsReads.next();
    credentialsError = null;
    try {
      const list = (await reader.read((c) => c.credentials())).credentials;
      if (turn.take()) credentials = list;
      return true;
    } catch (err) {
      if (turn.newest) credentialsError = message(err);
      return !mayPass(err);
    }
  }

  // For a page that asks: a failure is said at once. One of a read an event
  // or a gap caused is updatesError only.
  async function loadUpdates() {
    await fetchUpdates();
    if (updatesError !== null) deps.toast.error(updatesError);
  }

  async function fetchUpdates(): Promise<boolean> {
    updatesAsked = true;
    const turn = updatesReads.next();
    try {
      const q = await reader.read((c) => c.updates());
      if (turn.take()) {
        updates = q;
        updatesError = null;
      }
      return true;
    } catch (err) {
      if (turn.newest) updatesError = message(err);
      return !mayPass(err);
    }
  }

  /**
   * Runs the update check of every node (the "check now" trigger) and
   * reloads the server's state, which the check moved; the answer's errors
   * are kept as checkErrors. A failed check throws and keeps both. So does
   * one that takes longer than the request waits (NoAnswerError, reason
   * limit), which is no failure: checking stays until the check has ended.
   */
  async function checkUpdates(): Promise<AvailableUpdateList> {
    const mine = rightGen;
    checking = true;
    let res: AvailableUpdateList;
    const stop = new AbortController();
    const place = held.take();
    let rest: Promise<void> | undefined;
    try {
      res = await client.withSignal(stop.signal).checkUpdates();
    } catch (err) {
      rest = isNoAnswer(err) ? err.rest : undefined;
      // The check runs on without its request from contract 0.31.0 on, and
      // so does a commissioning. Nothing shows that it has begun, so its
      // request is not closed while the page still waits for the answer.
      if (rest && status?.capabilities.commission_operations === true) place.followed(() => stop.abort());
      if (mine === rightGen && !(isNoAnswer(err) && err.reason === "limit")) checking = false;
      throw err;
    } finally {
      if (rest) void rest.then(place.done);
      else place.done();
    }
    if (mine !== rightGen) return res;
    checking = false;
    checkErrors = res.errors ?? [];
    await loadUpdates();
    return res;
  }

  /** Watches a link's targets for a reaction (client.checkLinks), counted among the long requests; it has no operation that would tell its end. */
  async function checkLinks(req: LinkCheckRequest): Promise<LinkCheck> {
    const place = held.take();
    try {
      return await client.checkLinks(req);
    } finally {
      place.done();
    }
  }

  /** The update the controller found and keeps for the node, or undefined (0.21.0). */
  function foundFor(nodeIdHex: string): FoundUpdate | undefined {
    return updates?.available_updates?.find((u) => u.node_id_hex === nodeIdHex);
  }

  /**
   * Why the node's last update check failed, or undefined: the failure the
   * controller keeps beside a found update, else the one of the check this
   * page ran last.
   */
  function checkErrorFor(nodeIdHex: string): string | undefined {
    return foundFor(nodeIdHex)?.check_error ?? checkErrors.find((e) => e.node_id_hex === nodeIdHex)?.error;
  }

  /** Consents to a found update and reloads the queue; a refused consent throws. */
  async function consentUpdate(u: AvailableUpdate): Promise<void> {
    const mine = rightGen;
    await client.consentUpdate({ node_id_hex: u.node_id_hex, vendor_id: u.vendor_id, product_id: u.product_id, target_software_version: u.software_version });
    if (mine === rightGen) await loadUpdates();
  }

  /** Withdraws the consent to a node's update (capabilities.update_withdrawal, 0.31.0) and reloads the queue; a refusal throws. */
  async function withdrawUpdate(nodeIdHex: string, targetSoftwareVersion: number): Promise<void> {
    const mine = rightGen;
    await client.withdrawUpdateConsent(nodeIdHex, targetSoftwareVersion);
    if (mine === rightGen) await loadUpdates();
  }

  /**
   * The node's transfer progress in percent, from its queue entry's
   * transferred / length; null without a running transfer. The one place
   * the pages read a node's progress from.
   */
  function progressOf(nodeIdHex: string): number | null {
    const e = updates?.queue.find((u) => u.node_id_hex === nodeIdHex && u.transferred !== undefined && !!u.length);
    if (!e || e.transferred === undefined || !e.length) return null;
    return Math.min(100, Math.round((e.transferred / e.length) * 100));
  }

  function applyEvent(ev: ControllerStreamEvent) {
    // Every event of this stream is an administrator's; a host's own
    // subscription may deliver it to anyone.
    if (adminDenied()) return;
    switch (ev.type) {
      case "commissioning_progress": {
        const d = ev.data;
        const id = d.commissioning_id ?? runId ?? "";
        const last = seqs.get(id) ?? 0;
        if (d.seq !== undefined && d.seq <= last) break;
        const held = commissionings[id];
        // A step and the BLE decision (0.7.1) are reported under the phase
        // started: they join what is there, the phase stays. The
        // commissioning's own started begins anew, unless it tells that it
        // cannot be taken back any more (0.31.0).
        const part = d.step !== undefined || d.ble !== undefined;
        const phase = (d.phase ?? "started") as CommissionPhase;
        const fresh = !held || (phase === "started" && !part && d.cancellable !== false && (d.seq ?? 1) <= 1);
        const next: CommissionProgress = { ...(fresh ? IDLE : held) };
        if (d.ble) next.ble = d.ble;
        if (d.step) next.steps = withStep(next.steps, d.step);
        if (next.phase === "idle" || !part) next.phase = part ? "started" : phase;
        next.cancellable = d.cancellable ?? false;
        if (!part) {
          next.detail = d.detail ?? null;
          next.nodeIdHex = d.node_id_hex ?? null;
          next.reportId = d.report_id ?? null;
          next.warnings = d.warnings ?? [];
        }
        if (d.seq !== undefined) seqs.set(id, d.seq);
        setCommissioning(id, next, d.seq !== undefined && d.seq > last + 1);
        break;
      }
      case "update":
        // transfer_progress (0.20.0) moves the node's queue entry in place:
        // at most one a second per update, so no reload of the queue. An
        // entry the queue does not hold yet comes with the reload of its
        // transfer_started.
        if (ev.data.update_kind === "transfer_progress") {
          const node = ev.data.node_id_hex;
          const transferred = ev.data.update_transferred;
          if (updates && node && transferred !== undefined) {
            updates = {
              ...updates,
              queue: updates.queue.map((u) =>
                u.node_id_hex === node ? { ...u, transferred, length: ev.data.update_length ?? u.length } : u,
              ),
            };
          }
          break;
        }
        // The source's update events carry their kind (0.7.0): a finished
        // or failed update is worth a toast; every other kind reloads the
        // queue.
        if (ev.data.update_kind === "check_finished") checking = false;
        if (ev.data.update_kind === "done") deps.toast.success(deps.t("controller.updates.event_done", { version: ev.data.update_version ?? "" }));
        if (ev.data.update_kind === "failed") deps.toast.error(deps.t("controller.updates.event_failed", { error: ev.data.update_error ?? "" }));
        // The node runs another version now: the node list carries it.
        // The reload of the queue below drops the update the controller
        // no longer keeps — a done one, and a withdrawn one (0.21.0) —
        // and a check's failure the node no longer has.
        if (ev.data.update_kind === "done") reload.moved();
        if (ev.data.node_id_hex && (ev.data.update_kind === "available" || ev.data.update_kind === "withdrawn" || ev.data.update_kind === "done")) {
          const node = ev.data.node_id_hex;
          checkErrors = checkErrors.filter((e) => e.node_id_hex !== node);
        }
        updatesReload.moved();
        break;
      case "topology_changed":
        // The network graph's page reloads on it; no node changed, so the
        // lists stay.
        graphPace.moved();
        break;
      case "controller_diagnostic_event":
        // The diagnostics page reloads on it; the lists stay.
        diagnosticPace.moved();
        break;
      case "diagnostic_report":
        // A report was kept: the reports card and the offline hint reload.
        reportEpoch++;
        break;
      case "wake_progress":
        for (const fn of [...wakeListeners]) fn(ev.data);
        break;
      case "link_progress":
        for (const fn of [...linkListeners]) fn(ev.data);
        if (ev.data.phase === "succeeded" || ev.data.phase === "failed") linkEpoch++;
        break;
      default:
        if (ev.type === "node_added" || ev.type === "node_removed") nodeSetEpoch++;
        changed = ev.data.node_id_hex ?? null;
        if (changed !== null) nodeEpochs[nodeKey(changed)] = (nodeEpochs[nodeKey(changed)] ?? 0) + 1;
        revision++;
        reload.moved();
    }
  }

  /**
   * Calls fn with every link_progress of any operation (0.28.0) until the
   * returned function is called; the caller compares `operation` with its own.
   */
  function onLinkProgress(fn: (p: LinkProgress) => void): () => void {
    linkListeners.add(fn);
    return () => linkListeners.delete(fn);
  }

  /** Calls fn with every wake_progress (0.31.0), as onLinkProgress. */
  function onWakeProgress(fn: (ev: ControllerEvent) => void): () => void {
    wakeListeners.add(fn);
    return () => wakeListeners.delete(fn);
  }

  /**
   * Calls fn whenever events may have been missed — the stream is open again
   * after a gap —, until the returned function is called: what only events
   * tell has to be asked for then.
   */
  function onResync(fn: () => void): () => void {
    resyncListeners.add(fn);
    return () => resyncListeners.delete(fn);
  }

  /** The commissioning with this id as its events and its operation tell it; undefined while nothing is known of it. */
  function commissioningOf(id: string): CommissionProgress | undefined {
    return adminDenied() ? undefined : commissionings[id];
  }

  function setCommissioning(id: string, p: CommissionProgress, gap = false) {
    const before = commissionings[id]?.phase;
    // Without one begun here, the one shown stays until it has ended.
    if (id !== runId && (shownId === null || commissionings[shownId]?.phase !== "started")) shownId = id;
    commissionings = { ...commissionings, [id]: p };
    keepCommissionings((k, v) => k === id || k === runId || k === shownId || v.phase === "started");
    if (p.phase === "succeeded" && before !== "succeeded") reload.moved();
    for (const fn of [...commissioningListeners]) fn(id, gap);
  }

  function keepCommissionings(keep: (id: string, p: CommissionProgress) => boolean) {
    const left = Object.entries(commissionings).filter(([id, p]) => keep(id, p));
    if (left.length === Object.keys(commissionings).length) return;
    commissionings = Object.fromEntries(left);
    for (const id of [...seqs.keys()]) if (!(id in commissionings)) seqs.delete(id);
  }

  /** Takes what the server says of a commissioning (0.31.0), unless its events tell more already. */
  function applyCommissioning(op: CommissioningOperation) {
    const held = commissionings[op.commissioning_id];
    if (held && op.seq < (seqs.get(op.commissioning_id) ?? 0)) return;
    seqs.set(op.commissioning_id, op.seq);
    setCommissioning(op.commissioning_id, {
      phase: op.phase,
      detail: held?.detail ?? null,
      nodeIdHex: op.node_id_hex ?? null,
      steps: op.steps,
      ble: op.ble ?? null,
      reportId: op.problem?.report_id ?? null,
      cancellable: op.cancellable,
      warnings: op.warnings ?? [],
      problem: op.problem ?? null,
    });
  }

  /** The request of a commissioning answered: how it ended, with what the events do not carry. */
  function endCommissioning(id: string, end: { nodeIdHex: string } | { problem: Problem }) {
    const held = commissionings[id] ?? IDLE;
    setCommissioning(
      id,
      "problem" in end
        ? { ...held, phase: "failed", cancellable: false, problem: end.problem, reportId: end.problem.report_id ?? held.reportId }
        : { ...held, phase: "succeeded", cancellable: false, nodeIdHex: end.nodeIdHex },
    );
  }

  /**
   * Calls fn with the id of a commissioning that moved, and whether events of
   * it were missed, until the returned function is called.
   */
  function onCommissioning(fn: (id: string, gap: boolean) => void): () => void {
    commissioningListeners.add(fn);
    return () => commissioningListeners.delete(fn);
  }

  /** Shows no commissioning until the next one moves. */
  function resetProgress() {
    runId = shownId = null;
    keepCommissionings(() => false);
  }

  /**
   * Shows the commissioning begun here: with the id given, or a new one,
   * which the request carries as commissioning_id and its events echo.
   */
  function beginCommissioning(id = newOperationId()): string {
    runId = id;
    shownId = null;
    keepCommissionings((k) => k === id);
    return id;
  }

  // After a gap in the stream the state may be stale: reload what the
  // events would have moved, until the server answers.
  function resync() {
    missed();
    void catchUp.now();
  }

  // The pages and the operations read again what they show.
  function missed() {
    checking = false;
    if (!adminDenied()) for (const fn of [...resyncListeners]) fn();
    gapEpoch++;
    revision++;
    nodeSetEpoch++;
    linkEpoch++;
    graphEpoch++;
    diagnosticEpoch++;
    reportEpoch++;
  }

  // The last round of reads failed somewhere.
  let failedOnce = false;
  const catchUp = repeat(async () => {
    const mine = halts;
    const done = live.missed();
    // The lists are an admin's (0.10.0).
    const read = (ask: () => Promise<boolean>, asked = true) => (asked && !adminDenied() ? ask() : true);
    const reads = await Promise.all([fetchStatus(), read(fetchNodes), read(fetchUpdates, updatesAsked), read(fetchCredentials, credentialsAsked)]);
    const ok = reads.every(Boolean);
    done(ok);
    if (mine !== halts) return true;
    const again = failedOnce;
    failedOnce = !ok;
    // What failed here failed in the pages, too.
    if (ok && again) missed();
    return ok;
  });

  function onState(s: StreamState) {
    live.channel(s, !deps.subscribe);
    if (s.state === "open") {
      streamDenied = null;
      askAgain.stop();
      if (adminDenied()) askAgain.later();
    } else catchUp.stop();
    if (s.state === "lost") reader.renew();
  }

  // The stream is an admin's (0.10.0). The refusal reloads the status: a
  // session that lost its rights turns to the denied notice.
  function onStreamDenied(code: string | undefined) {
    streamOver = true;
    streamDenied = code ?? "forbidden";
    void loadStatus();
    askAgain.later();
  }

  function openStream() {
    streamOver = false;
    rightMissed = adminDenied();
    if (deps.subscribe) {
      // A host's own subscription: reload now when connecting again.
      unsub = deps.subscribe(applyEvent, resync, onState);
      if (connectedBefore) resync();
    } else {
      // Connecting again, the reload waits for the new stream's open, so
      // no event falls between the reload and the subscription.
      unsub = subscribeControllerStream(client.controllerStreamUrl(), applyEvent, client.openStream, {
        onResync: resync,
        onCheck: (id) => void client.streamAlive(id),
        resyncOnFirstOpen: connectedBefore,
        onDenied: onStreamDenied,
        onState,
      });
    }
    connectedBefore = true;
  }

  function closeStream() {
    unsub?.();
    unsub = null;
    catchUp.stop();
  }

  function connect() {
    wanted = true;
    closed = false;
    if (unsub) return;
    if (!deps.subscribe && adminDenied()) {
      // Without admin rights no stream is opened; the status says who is
      // there now, and opens it.
      if (signedOut) void catchUp.now();
      else askAgain.later();
      return;
    }
    openStream();
    if (adminDenied()) askAgain.later();
  }

  /** Closes the stream only; connect() opens it again and reloads (the shell, while another family is shown). */
  function disconnect() {
    wanted = false;
    halts++;
    closeStream();
    askAgain.stop();
    live.closed();
  }

  function clearTimers() {
    for (const p of [reload, updatesReload, graphPace, diagnosticPace]) p.stop();
  }

  // Nothing is sent from here on, as the node store's close. The operations
  // begun here ask no more either; connect() goes on with them.
  function close() {
    clearTimers();
    disconnect();
    closed = true;
    statusReads.drop();
    dropReads();
    reader.stop();
  }

  return {
    get status() { return status; },
    /** Whether what the store holds is live, as the node store's. */
    get live(): LiveState { return live.state; },
    get present() { return present; },
    get statusError() { return statusError; },
    /** The 403 problem code of the last status read, or null (0.10.0). */
    get statusDenied() { return statusDenied; },
    /** The 403 problem code the stream was refused with, or null (0.10.0); the store opens it again by itself. */
    get streamDenied() { return streamDenied; },
    /**
     * Whether the status grants admin rights (the token of token mode, or
     * ControllerStatus.admin, 0.10.0). Without them the status's other
     * members are empty or 0 and every other controller route is refused.
     */
    get isAdmin() { return isAdmin(); },
    /** Whether the last status says there is no admin right, as the node store's adminDenied. */
    get adminDenied() { return adminDenied(); },
    get nodes() { return nodes; },
    get nodesLoading() { return nodesLoading; },
    get nodesError() { return nodesError; },
    get credentials() { return credentials; },
    get credentialsError() { return credentialsError; },
    /** The queue and the updates the controller found and keeps (available_updates, 0.21.0); null before the first read. */
    get updates() { return updates; },
    /** The nodes whose check failed in the check this page ran last (0.21.0; the controller keeps a failure only beside a found update). */
    get checkErrors() { return checkErrors; },
    /** Why the last read of updates failed, or null; what was read before stays. */
    get updatesError() { return updatesError; },
    /** Whether an update check this page asked for still runs on the server. */
    get checking() { return checking; },
    foundFor,
    checkErrorFor,
    /** The commissioning begun here, else the one under way; phase idle without one. */
    get progress() { return progress(); },
    commissioningOf,
    applyCommissioning,
    endCommissioning,
    onCommissioning,
    /**
     * Moves on every event about the node and after a gap in the stream;
     * the node's page reloads when it does.
     */
    nodeEpoch(nodeIdHex: string): number { return (nodeEpochs[nodeKey(nodeIdHex)] ?? 0) + gapEpoch; },
    /** Moves when events may have been missed: what only events would have moved is read again. */
    get gapEpoch() { return gapEpoch; },
    /** Counts the events about nodes. */
    get revision() { return revision; },
    /** The node the last event named; a page follows nodeEpoch, as events come faster than it looks. */
    get changed() { return changed; },
    /** Moves once per burst of topology_changed; the network page reloads when it does. */
    get graphEpoch() { return graphEpoch; },
    /** Moves once per burst of controller_diagnostic_event (0.9.0); the diagnostics page reloads when it does. */
    get diagnosticEpoch() { return diagnosticEpoch; },
    /** Moves on every diagnostic_report (0.24.0); the reports card and a node's offline hint reload when it does. */
    get reportEpoch() { return reportEpoch; },
    /** Moves on every node_added and node_removed; the onboarding inventory reloads when it does (0.13.0). */
    get nodeSetEpoch() { return nodeSetEpoch; },
    /** Moves when a link operation ended, here or elsewhere (0.28.0); the link list reloads when it does. */
    get linkEpoch() { return linkEpoch; },
    onLinkProgress,
    onWakeProgress,
    onResync,
    onReset,
    /** close() was called, and connect() not since. */
    get closed() { return closed; },
    loadStatus,
    loadNodes,
    loadCredentials,
    loadUpdates,
    checkUpdates,
    checkLinks,
    /** The long requests of this context, which leave the browser a connection. */
    held,
    consentUpdate,
    withdrawUpdate,
    progressOf,
    applyEvent,
    resetProgress,
    beginCommissioning,
    connect,
    disconnect,
    resync,
    suspend,
    reset,
    close,
  };
}

export type ControllerStore = ReturnType<typeof createControllerStore>;

/** An operation's id of the contract's pattern (^[A-Za-z0-9_-]{1,64}$). */
export function newOperationId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

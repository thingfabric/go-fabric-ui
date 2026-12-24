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
  type ControllerNodeSummary,
  type ControllerStatus,
  type Credential,
  type FabricClient,
  type LinkProgress,
  type PairingStep,
  type UpdateQueue,
} from "./api/client";
import { subscribeControllerStream, type ControllerStreamEvent } from "./api/stream";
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
}

export interface ControllerStoreDeps {
  t: Translate;
  toast: Toast;
  /** Subscribes to the controller stream, as NodeStoreDeps.subscribe; the default opens an EventSource on the client's URL. */
  subscribe?: (onEvent: (ev: ControllerStreamEvent) => void, onResync?: () => void) => () => void;
}

const IDLE: CommissionProgress = { phase: "idle", detail: null, nodeIdHex: null, steps: [], ble: null, reportId: null };

/** How long the store waits before reloading after an event, so a burst reloads once. */
const RELOAD_DELAY = 250;

export function createControllerStore(client: FabricClient, deps: ControllerStoreDeps) {
  let status = $state<ControllerStatus | null>(null);
  // null until probed; false when the host serves no controller (404).
  let present = $state<boolean | null>(null);
  let statusError = $state<string | null>(null);
  // The 403 problem code of the last status read, or null (0.10.0).
  let statusDenied = $state<string | null>(null);
  // The 403 problem code the stream was refused with, or null (0.10.0).
  let streamDenied = $state<string | null>(null);
  // The id of the commissioning this page runs: progress events of
  // another commissioning are not shown.
  let runId: string | null = null;
  let nodes = $state<ControllerNodeSummary[]>([]);
  let nodesLoading = $state(false);
  let nodesError = $state<string | null>(null);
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
  let progress = $state<CommissionProgress>({ ...IDLE });
  // Bumped on every event about a node, so an open node page reloads.
  let revision = $state(0);
  let changed = $state<string | null>(null);
  // graphEpoch moves, once per burst, on every topology_changed: the
  // network graph's page (GET /controller/topology) reloads when it does.
  let graphEpoch = $state(0);
  // diagnosticEpoch moves, once per burst, on every
  // controller_diagnostic_event (0.9.0): the diagnostics page reloads.
  let diagnosticEpoch = $state(0);
  // reportEpoch moves on every diagnostic_report (0.24.0): the reports
  // card and a node's offline hint reload.
  let reportEpoch = $state(0);
  // nodeSetEpoch moves on every node_added and node_removed: the onboarding
  // inventory (0.13.0), which the store does not hold, reloads.
  let nodeSetEpoch = $state(0);
  // linkEpoch moves when a link operation ended, whoever ran it (0.28.0):
  // the link list reloads.
  let linkEpoch = $state(0);
  // The pages that follow a link operation; each gets every event, in order.
  const linkListeners = new Set<(p: LinkProgress) => void>();
  const resyncListeners = new Set<() => void>();

  let unsub: (() => void) | null = null;
  // Whether the stream was connected before: connecting again resyncs.
  let connectedBefore = false;
  let reload: ReturnType<typeof setTimeout> | null = null;
  let graphTimer: ReturnType<typeof setTimeout> | null = null;
  let diagnosticTimer: ReturnType<typeof setTimeout> | null = null;

  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const isAdmin = () => isAdminStatus(status);

  // Each loader counts its calls: an answer a newer call overtook is
  // dropped.
  let statusGen = 0;
  let nodesGen = 0;
  let credentialsGen = 0;
  let updatesGen = 0;

  /** Reads the status; a 404 marks the family absent, not an error. */
  async function loadStatus() {
    const mine = ++statusGen;
    statusError = null;
    try {
      const s = await client.controllerStatus();
      if (mine !== statusGen) return;
      const wasAdmin = isAdmin();
      status = s;
      present = true;
      statusDenied = null;
      // A stream refused 403 ends for good; a status that grants the
      // rights again opens it again.
      if (unsub && !deps.subscribe && streamDenied !== null && !wasAdmin && isAdmin()) {
        disconnect();
        connect();
      }
    } catch (err) {
      if (mine !== statusGen) return;
      if (err instanceof ApiError && err.status === 404) {
        present = false;
        status = null;
        return;
      }
      statusError = message(err);
      statusDenied = deniedCode(err) ?? null;
    }
  }

  async function loadNodes() {
    const mine = ++nodesGen;
    nodesLoading = true;
    nodesError = null;
    try {
      const list = (await client.controllerNodes()).nodes;
      if (mine === nodesGen) nodes = list;
    } catch (err) {
      if (mine === nodesGen) nodesError = message(err);
    } finally {
      if (mine === nodesGen) nodesLoading = false;
    }
  }

  async function loadCredentials() {
    const mine = ++credentialsGen;
    credentialsError = null;
    try {
      const list = (await client.credentials()).credentials;
      if (mine === credentialsGen) credentials = list;
    } catch (err) {
      if (mine === credentialsGen) credentialsError = message(err);
    }
  }

  async function loadUpdates() {
    const mine = ++updatesGen;
    try {
      const q = await client.updates();
      if (mine === updatesGen) updates = q;
    } catch (err) {
      if (mine === updatesGen) deps.toast.error(message(err));
    }
  }

  /**
   * Runs the update check of every node (the "check now" trigger) and
   * reloads the server's state, which the check moved; the answer's errors
   * are kept as checkErrors. A failed check throws and keeps both.
   */
  async function checkUpdates(): Promise<AvailableUpdateList> {
    const res = await client.checkUpdates();
    checkErrors = res.errors ?? [];
    await loadUpdates();
    return res;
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
    await client.consentUpdate({ node_id_hex: u.node_id_hex, vendor_id: u.vendor_id, product_id: u.product_id, target_software_version: u.software_version });
    await loadUpdates();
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

  function scheduleReload() {
    if (reload) return;
    reload = setTimeout(() => {
      reload = null;
      void loadNodes();
      void loadStatus();
    }, RELOAD_DELAY);
  }

  // A commissioning or a refresh moves the graph in steps; collapse a
  // burst into one move of the graph epoch, as the node store does.
  function scheduleGraphReload() {
    if (graphTimer) clearTimeout(graphTimer);
    graphTimer = setTimeout(() => {
      graphTimer = null;
      graphEpoch++;
    }, 300);
  }

  // A trace entry rarely comes alone (a reconnect records a session and
  // a reachability verdict): one move of the epoch per burst.
  function scheduleDiagnosticReload() {
    if (diagnosticTimer) clearTimeout(diagnosticTimer);
    diagnosticTimer = setTimeout(() => {
      diagnosticTimer = null;
      diagnosticEpoch++;
    }, 300);
  }

  function applyEvent(ev: ControllerStreamEvent) {
    switch (ev.type) {
      case "commissioning_progress": {
        // Another commissioning's progress (one started elsewhere) is not this run's.
        if (runId !== null && ev.data.commissioning_id !== undefined && ev.data.commissioning_id !== runId) break;
        const step = ev.data.step;
        const ble = ev.data.ble;
        if (ble) {
          // The BLE decision is reported under the phase started (0.7.1),
          // before the first step: it is kept, the phase stays.
          progress = { ...progress, phase: progress.phase === "idle" ? "started" : progress.phase, ble };
          break;
        }
        if (step) {
          // A step is reported under the phase started (0.7.0): it joins
          // the list, the commissioning's own phase stays.
          progress = { ...progress, phase: progress.phase === "idle" ? "started" : progress.phase, steps: [...progress.steps, step] };
          break;
        }
        const phase = (ev.data.phase ?? "started") as CommissionPhase;
        // The commissioning's own started begins a new list of steps and
        // clears the last decision.
        const fresh = phase === "started";
        progress = {
          phase,
          detail: ev.data.detail ?? null,
          nodeIdHex: ev.data.node_id_hex ?? null,
          steps: fresh ? [] : progress.steps,
          ble: fresh ? null : progress.ble,
          reportId: ev.data.report_id ?? null,
        };
        if (phase === "succeeded") scheduleReload();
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
        if (ev.data.update_kind === "done") deps.toast.success(deps.t("controller.updates.event_done", { version: ev.data.update_version ?? "" }));
        if (ev.data.update_kind === "failed") deps.toast.error(deps.t("controller.updates.event_failed", { error: ev.data.update_error ?? "" }));
        // The node runs another version now: the node list carries it.
        // The reload of the queue below drops the update the controller
        // no longer keeps — a done one, and a withdrawn one (0.21.0) —
        // and a check's failure the node no longer has.
        if (ev.data.update_kind === "done") void loadNodes();
        if (ev.data.node_id_hex && (ev.data.update_kind === "available" || ev.data.update_kind === "withdrawn" || ev.data.update_kind === "done")) {
          const node = ev.data.node_id_hex;
          checkErrors = checkErrors.filter((e) => e.node_id_hex !== node);
        }
        void loadUpdates();
        break;
      case "topology_changed":
        // The network graph's page reloads on it; no node changed, so the
        // lists stay.
        scheduleGraphReload();
        break;
      case "controller_diagnostic_event":
        // The diagnostics page reloads on it; the lists stay.
        scheduleDiagnosticReload();
        break;
      case "diagnostic_report":
        // A report was kept: the reports card and the offline hint reload.
        reportEpoch++;
        break;
      case "link_progress":
        for (const fn of [...linkListeners]) fn(ev.data);
        if (ev.data.phase === "succeeded" || ev.data.phase === "failed") linkEpoch++;
        break;
      default:
        if (ev.type === "node_added" || ev.type === "node_removed") nodeSetEpoch++;
        changed = ev.data.node_id_hex ?? null;
        revision++;
        scheduleReload();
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

  /**
   * Calls fn whenever events may have been missed — the stream is open again
   * after a gap —, until the returned function is called: what only events
   * tell has to be asked for then.
   */
  function onResync(fn: () => void): () => void {
    resyncListeners.add(fn);
    return () => resyncListeners.delete(fn);
  }

  function resetProgress() {
    progress = { ...IDLE };
  }

  /**
   * Starts a commissioning run here: draws its id, which the request
   * carries as commissioning_id and its progress events echo, and clears
   * the progress shown.
   */
  function beginCommissioning(): string {
    runId = newCommissioningId();
    progress = { ...IDLE };
    return runId;
  }

  // After a gap in the stream the state may be stale: reload what the
  // events would have moved.
  function resync() {
    void loadStatus();
    // The node list and the queue are an admin's (0.10.0).
    if (status !== null && !isAdmin()) return;
    for (const fn of [...resyncListeners]) fn();
    void loadNodes();
    if (updates !== null) void loadUpdates();
    revision++;
    graphEpoch++;
    diagnosticEpoch++;
    reportEpoch++;
  }

  function connect() {
    if (unsub) return;
    if (deps.subscribe) {
      // A host's own subscription: reload now when connecting again.
      unsub = deps.subscribe(applyEvent, resync);
      if (connectedBefore) resync();
    } else {
      // Connecting again, the reload waits for the new stream's open, so
      // no event falls between the reload and the subscription. The stream is
      // an admin's (0.10.0): without admin rights none is opened.
      if (status !== null && !isAdmin()) return;
      streamDenied = null;
      unsub = subscribeControllerStream(client.controllerStreamUrl(), applyEvent, client.openStream, {
        onResync: resync,
        resyncOnFirstOpen: connectedBefore,
        // The refusal reloads the status: a session that lost its rights
        // turns to the denied notice.
        onDenied: (code) => {
          streamDenied = code ?? "forbidden";
          void loadStatus();
        },
      });
    }
    connectedBefore = true;
  }

  /** Closes the stream only; connect() opens it again and reloads (the shell, while another family is shown). */
  function disconnect() {
    unsub?.();
    unsub = null;
  }

  function close() {
    for (const timer of [reload, graphTimer, diagnosticTimer]) if (timer) clearTimeout(timer);
    reload = graphTimer = diagnosticTimer = null;
    unsub?.();
    unsub = null;
  }

  return {
    get status() { return status; },
    get present() { return present; },
    get statusError() { return statusError; },
    /** The 403 problem code of the last status read, or null (0.10.0). */
    get statusDenied() { return statusDenied; },
    /** The 403 problem code the stream was refused with, or null; the stream is not reopened then (0.10.0). */
    get streamDenied() { return streamDenied; },
    /**
     * Whether the status grants admin rights (the token of token mode, or
     * ControllerStatus.admin, 0.10.0). Without them the status's other
     * members are empty or 0 and every other controller route is refused.
     */
    get isAdmin() { return isAdmin(); },
    get nodes() { return nodes; },
    get nodesLoading() { return nodesLoading; },
    get nodesError() { return nodesError; },
    get credentials() { return credentials; },
    get credentialsError() { return credentialsError; },
    /** The queue and the updates the controller found and keeps (available_updates, 0.21.0); null before the first read. */
    get updates() { return updates; },
    /** The nodes whose check failed in the check this page ran last (0.21.0; the controller keeps a failure only beside a found update). */
    get checkErrors() { return checkErrors; },
    foundFor,
    checkErrorFor,
    get progress() { return progress; },
    /** Counts the events about nodes; a node page reloads when it moves. */
    get revision() { return revision; },
    /** The node the last event named. */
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
    onResync,
    loadStatus,
    loadNodes,
    loadCredentials,
    loadUpdates,
    checkUpdates,
    consentUpdate,
    progressOf,
    applyEvent,
    resetProgress,
    beginCommissioning,
    connect,
    disconnect,
    resync,
    close,
  };
}

export type ControllerStore = ReturnType<typeof createControllerStore>;

/** A commissioning id of the contract's pattern (^[A-Za-z0-9_-]{1,64}$). */
function newCommissioningId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

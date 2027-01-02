// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The node family's state: status, fabrics, the selection with its pending
// changes, and the pairing flow, kept current by the event stream. Ported
// from openccu-loom assets/ui/src/lib/stores/matter.svelte.ts:23-381 at
// b40b289a: one instance per fabric-ui context rather than a module
// singleton, the five-part exposure key replaced by the provider's opaque
// item key, the WebSocket topics by the stream's event types, the
// host-readiness gate dropped.
import {
  ApiError,
  deniedCode,
  isConflict,
  type EventRecord,
  type FabricClient,
  type FabricList,
  type ExposureSchema,
  type Item,
  type Status,
  type Update,
  type Window,
} from "./api/client";
import { subscribeStream, type StreamEvent, type StreamState } from "./api/stream";
import { secondsUntil, windowSecondsLeft } from "./countdown";
import { askingAgain, createLive, createReader, type LiveState } from "./live.svelte";
import { pace } from "./pace";
import { inOrder, mayPass, repeat } from "./reads";
import { createUnsaved, draft, nodeScope, type Unsaved } from "./unsaved.svelte";
import type { Translate } from "./i18n";

export type { LiveState } from "./live.svelte";

export interface Toast {
  info(message: string): void;
  success(message: string): void;
  error(message: string): void;
}

export type CommissioningPhase = "idle" | "open" | "success";

export interface Commissioning {
  phase: CommissioningPhase;
  window: Window | null;
  remaining: number | null;
  addedFabricLabel: string | null;
  /**
   * The open window does not admit the codes the pairing answered
   * (Pairing.window_match false, 0.10.0): it was opened elsewhere, on
   * other credentials.
   */
  foreignWindow: boolean;
}

export interface NodeStoreDeps {
  t: Translate;
  toast: Toast;
  /**
   * Subscribes to the event stream; the default opens an EventSource on
   * the client's stream URL. A subscription that may have missed events
   * (a reconnect) calls onResync, and the store reloads. One that knows its
   * connection calls onState with every change of it; without that the
   * store's live stays "unknown".
   */
  subscribe?: (onEvent: (ev: StreamEvent) => void, onResync?: () => void, onState?: (s: StreamState) => void) => () => void;
  /**
   * Called on the stream's nodes_changed (0.6.0) with the keys it names, and
   * with the store's own when the server no longer knows it; the context
   * reloads its node list.
   */
  onNodesChanged?: (keys: string[]) => void;
  /** Holds the pending selection (FabricUI.unsaved); without it the store keeps it itself. */
  unsaved?: Unsaved;
}

/** A pending change that cannot be saved as the host's list stands. */
export interface StrandedChange {
  key: string;
  /** The item's name when it was changed first. */
  name: string;
  update: Update;
  /** gone: the host lists the item no more; preview and save leave it out. unmappable: it can no longer be exposed, and the host may refuse the whole save for it. */
  reason: "gone" | "unmappable";
}

/** The stream events that change the node's graph (GET /node/topology). */
const GRAPH_EVENTS = new Set<StreamEvent["type"]>([
  "session_opened",
  "session_closed",
  "subscriptions_changed",
  "endpoints_changed",
  "fabric_added",
  "fabric_removed",
  "fabric_updated",
]);

/** How often events may make the store read a list again, and a page that follows an epoch. */
const RELOAD_MS = 1000;

/** Bridged Device Basic Information and its Reachable attribute, as attribute_changed names them. */
const BRIDGED_INFO = "0x0039";
const REACHABLE = "0x0011";

const IDLE: Commissioning = { phase: "idle", window: null, remaining: null, addedFabricLabel: null, foreignWindow: false };

/** Whether a status grants admin rights: the token of token mode, or the host's verdict. */
export function isAdminStatus(s: Pick<Status, "csrf_token" | "admin"> | null | undefined): boolean {
  return !!s?.csrf_token || s?.admin === true;
}

export function createNodeStore(client: FabricClient, deps: NodeStoreDeps) {
  let status = $state<Status | null>(null);
  // When the status was read (ms since the epoch): its window_remaining_seconds counts from then.
  let statusAt = $state(0);
  function setStatus(s: Status) {
    status = s;
    statusAt = Date.now();
  }
  const live = createLive();
  const reader = createReader(client);
  let statusLoading = $state(false);
  let statusError = $state<string | null>(null);
  // The 403 problem code of the last status read, or null (0.10.0).
  let statusDenied = $state<string | null>(null);
  // The 403 problem code the stream was refused with, or null (0.10.0).
  let streamDenied = $state<string | null>(null);
  // Set by reset() until the next status stands: whoever asks next has
  // shown no right yet.
  let signedOut = $state(false);
  // The last apply stored the selection, but its rebuild failed: not in effect (0.10.0).
  let exposureNotInEffect = $state(false);
  let fabrics = $state<FabricList["fabrics"]>([]);
  let fabricsLoading = $state(false);
  let fabricsError = $state<string | null>(null);
  let schema = $state<ExposureSchema | null>(null);
  let items = $state<Item[]>([]);
  let exposureLoading = $state(false);
  let exposureError = $state<string | null>(null);
  // Whether the server compares Update.seen (ItemList.conditional, 0.31.0).
  let conditional = false;
  // items is an answer of the host: what it does not hold is gone.
  let itemsRead = $state(false);
  // The selection's page asked for it: a gap reads it again, also when the first read failed.
  let exposureAsked = false;
  // The pending changes by item key, each with what the item was when it was
  // changed first (Update.seen). They are the user's: they outlive the admin
  // right, the page and this store.
  const pendingDraft = draft<Map<string, Update>>(deps.unsaved ?? createUnsaved(), {
    scope: nodeScope(client.nodeKey),
    key: "selection",
    initial: () => new Map(),
    changed: (m) => m.size > 0,
    name: (m) => deps.t("unsaved.name.selection", { count: m.size }),
  });
  const NONE: ReadonlyMap<string, Update> = new Map();
  const pending = (): ReadonlyMap<string, Update> => (adminDenied() ? NONE : pendingDraft.value);
  // The items the last save or preview found changed by somebody else.
  let conflicts = $state<string[]>([]);
  let saving = $state(false);
  let commissioning = $state<Commissioning>({ ...IDLE });
  // topologyEpoch counts the stream's endpoints_changed and
  // surface_changed; a page that shows endpoints or their surface
  // refetches when it moves.
  let topologyEpoch = $state(0);
  // graphEpoch moves, once per burst, on every event that changes the
  // node's graph (GET /node/topology): the sessions, the fabrics and the
  // endpoints.
  let graphEpoch = $state(0);
  // gapEpoch moves when events may have been missed.
  let gapEpoch = $state(0);
  // attributeEpochs moves an endpoint's counter once per burst of its
  // attribute_changed: the endpoint page refetches when its counter moves.
  let attributeEpochs = $state<Record<number, number>>({});
  const attributePending = new Set<number>();
  // diagnosticEpoch moves once per burst of diagnostic_event: the
  // diagnostics page refetches its trace when it moves (0.5.0).
  let diagnosticEpoch = $state(0);
  // reportEpoch moves on every diagnostic_report (0.24.0): the reports
  // card reloads its list when it moves.
  let reportEpoch = $state(0);
  // clusterEvent is the last cluster_event (0.7.0): the endpoint page of
  // its endpoint adds it to the events it shows.
  let clusterEvent = $state<EventRecord | null>(null);

  let unsub: (() => void) | null = null;
  // The server ended the stream for good (403, 404): unsub closes nothing.
  let streamOver = false;
  // The server no longer knows this node (its stream answers 404).
  let gone = $state(false);
  // The server takes the host's admin secret: the user is asked, not the server again.
  let adminSecret = false;
  // Whether the stream was connected before: connecting again resyncs.
  let connectedBefore = false;
  // The token the status had when this store opened its stream: the
  // stream's admin test runs once, at its open.
  let streamToken: string | undefined;
  let countdown: ReturnType<typeof setInterval> | null = null;
  let closedTimer: ReturnType<typeof setTimeout> | null = null;
  const exposureReload = pace(RELOAD_MS, () => loadExposure());
  const healthReload = pace(RELOAD_MS, () => loadStatus());
  const graphPace = pace(RELOAD_MS, () => graphEpoch++);
  const topologyPace = pace(RELOAD_MS, () => topologyEpoch++);
  const diagnosticPace = pace(RELOAD_MS, () => diagnosticEpoch++);
  const attributePace = pace(RELOAD_MS, () => {
    for (const ep of attributePending) attributeEpochs[ep] = (attributeEpochs[ep] ?? 0) + 1;
    attributePending.clear();
  });

  // Whether the last answer about it says there is no admin right. A status
  // that could not be read says nothing: what is held stays.
  const adminDenied = () => (status !== null ? !isAdminStatus(status) : statusDenied !== null || signedOut);
  // An admin status stood since the stream was opened: the stream's admin
  // test runs once, at its open, so it goes with the right.
  let heldRight = false;
  // The stream was subscribed without the right, or has lost it: what the
  // right shows has to be read when it is there.
  let rightMissed = false;

  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

  const statusOrder = inOrder();
  const fabricsReads = inOrder();
  const exposureReads = inOrder();
  // Moves when the admin right ends: a write's answer from before says
  // nothing to whoever is there now.
  let adminGen = 0;

  // The status has three readers (loadStatus, hydrateCommissioning,
  // openWindow). They share one order: the answer of the newest read
  // stands, an older one arriving after it is dropped; statusLoading is
  // true while any read is in flight, so a dropped answer cannot leave it
  // set; and every answer that stands reopens the stream on a new token.
  let statusReads = 0;

  // Reads the status. ownsError: a failure is the store's to show
  // (statusError); the other readers throw it to their caller. A refusal is
  // the store's whoever asked.
  async function readStatus(ownsError: boolean): Promise<Status> {
    const turn = statusOrder.next();
    statusReads++;
    statusLoading = true;
    try {
      const s = await reader.read((c) => c.status());
      if (turn.take()) {
        const wasAdmin = isAdminStatus(status);
        adminSecret = s.admin_secret === true;
        setStatus(s);
        statusError = null;
        statusDenied = null;
        signedOut = false;
        if (isAdminStatus(s)) {
          heldRight = true;
          reopenOnNewToken(s);
          reopenOnRightBack(wasAdmin);
          // A server before 0.31.0 does not say; there the notice is the last apply's.
          if (s.ui_version !== undefined) exposureNotInEffect = s.reassemble_failed === true;
        } else rightGone();
      }
      return s;
    } catch (err) {
      // A refusal (403) is an answer about the right, whoever asked.
      const denied = deniedCode(err) ?? null;
      if ((ownsError || denied !== null) && turn.take()) {
        statusError = message(err);
        // Any other failure says nothing about the node: what was read stays.
        if (denied !== null) {
          // Another refusal is news: it is asked about as the first one was.
          if (adminDenied() && statusDenied !== denied) askAgain.stop();
          status = null;
          statusDenied = denied;
          signedOut = false;
          rightGone();
        }
      }
      throw err;
    } finally {
      statusReads--;
      statusLoading = statusReads > 0;
    }
  }

  // Drops what only an administrator's requests put here: the pairing
  // codes, the fabrics, the selection and the cluster events; the pending
  // changes are the user's and stay, unseen. An answer still on its way is
  // dropped too.
  function dropAdminData() {
    dropReads();
    fabricsError = exposureError = null;
    if (fabrics.length > 0) fabrics = [];
    if (items.length > 0) items = [];
    schema = null;
    itemsRead = false;
    conflicts = [];
    exposureNotInEffect = false;
    clusterEvent = null;
    exposureReload.stop();
    resetCommissioning();
  }

  // What is on its way for an administrator's pages counts no more.
  function dropReads() {
    fabricsReads.drop();
    exposureReads.drop();
    adminGen++;
    fabricsLoading = exposureLoading = false;
  }

  // The right ended: its data goes, and the stream opened with it is
  // replaced by one the server filters for a request without it.
  function rightGone() {
    dropAdminData();
    rightMissed = true;
    if (heldRight && unsub && !deps.subscribe && !streamOver) {
      closeStream();
      openStream();
    }
    heldRight = false;
    askAgain.later();
  }

  // A refusal need not last: a host that just started may not know its
  // administrators yet, and a proxy answers for one that is away. The node
  // that is gone may come back under its key. So the status is asked again,
  // and a stream that was refused is opened again, until both stand.
  const askAgain = askingAgain(async () => {
    if (!unsub || adminSecret || signedOut) return true;
    await fetchStatus();
    if (!unsub) return true;
    if (statusError !== null || !(isAdminStatus(status) || gone)) return false;
    if (!streamOver) return true;
    closeStream();
    openStream();
    // The stream's open ends it.
    return false;
  });

  /**
   * The session ended: forgets everything read and closes the stream, and
   * keeps the pending changes, unseen until the right is back. Until a status
   * answers, adminDenied is true. connect() and loadStatus() start again.
   */
  function suspend() {
    disconnect();
    clearTimers();
    dropAdminData();
    statusOrder.drop();
    status = null;
    statusError = statusDenied = streamDenied = null;
    signedOut = true;
    heldRight = rightMissed = gone = false;
    attributeEpochs = {};
  }

  /** The user signed out: suspend, and the pending changes go too. */
  function reset() {
    suspend();
    exposureAsked = false;
    user++;
    inFlight = new Map();
    lastSave = Promise.resolve();
    saving = false;
    pendingDraft.clear();
  }

  async function loadStatus() {
    await fetchStatus();
  }

  // The loaders answer whether the server did: false is worth another try.
  async function fetchStatus(): Promise<boolean> {
    statusError = null;
    try {
      await readStatus(true);
      return true;
    } catch (err) {
      return !mayPass(err);
    }
  }

  const loadFabrics = async () => void (await fetchFabrics());
  async function fetchFabrics(): Promise<boolean> {
    const turn = fabricsReads.next();
    fabricsLoading = true;
    fabricsError = null;
    try {
      const list = (await reader.read((c) => c.fabrics())).fabrics;
      if (turn.take()) fabrics = list;
      return true;
    } catch (err) {
      if (turn.newest) fabricsError = message(err);
      return !mayPass(err);
    } finally {
      if (turn.newest) fabricsLoading = false;
    }
  }

  const loadExposure = async () => void (await fetchExposure());
  async function fetchExposure(): Promise<boolean> {
    exposureAsked = true;
    const turn = exposureReads.next();
    exposureLoading = true;
    exposureError = null;
    try {
      const [s, list] = await reader.read((c) => Promise.all([c.exposureSchema(), c.exposure()]));
      if (!turn.take()) return true;
      schema = s;
      conditional = list.conditional === true;
      items = list.items;
      itemsRead = true;
      rebase();
      return true;
    } catch (err) {
      if (turn.newest) exposureError = message(err);
      return !mayPass(err);
    } finally {
      if (turn.newest) exposureLoading = false;
    }
  }

  // What the save under way sent, by item key.
  let inFlight: ReadonlyMap<string, Update> = new Map();

  function markDirty(item: Item, patch: { enabled?: boolean; name?: string }) {
    const sent = inFlight.get(item.key);
    // While a save runs the item is what was sent: taking the change back
    // then is a change of its own.
    const at = sent ? { ...item, enabled: sent.enabled, name: sent.name ?? item.name } : item;
    const held = pendingDraft.value.get(item.key);
    const base: Update = held && held !== sent ? held : { key: item.key, enabled: at.enabled, seen: { enabled: at.enabled, name: at.name } };
    setPending(item.key, asPending({ ...base, ...patch }, at) ?? sent ?? null);
  }

  // The save failed: what was changed meanwhile is a change of the item as
  // it was before, together with what was sent.
  function unsent(sent: Update[]) {
    for (const s of sent) {
      const u = pendingDraft.value.get(s.key);
      if (u && u !== s) setPending(s.key, { ...u, name: u.name ?? s.name, seen: s.seen });
    }
  }

  // The change as it is pending over the item: what the user did not touch
  // follows the item. Null when nothing is left to change.
  function asPending(u: Update, item: Item): Update | null {
    const seen = u.seen ?? { enabled: item.enabled, name: item.name };
    const next: Update = { key: u.key, enabled: u.enabled, seen: { ...seen } };
    if (u.enabled === seen.enabled) next.enabled = next.seen!.enabled = item.enabled;
    if (u.name === undefined || u.name === seen.name || u.name === item.name) next.seen!.name = item.name;
    else next.name = u.name;
    return next.enabled === item.enabled && next.name === undefined ? null : next;
  }

  function setPending(key: string, u: Update | null) {
    const map = new Map(pendingDraft.value);
    if (u) map.set(key, u);
    else map.delete(key);
    pendingDraft.value = map;
  }

  const same = (a: Update, b: Update | null) => b !== null && a.enabled === b.enabled && a.name === b.name && a.seen?.enabled === b.seen?.enabled && a.seen?.name === b.seen?.name;

  // Puts the pending changes on the items just read.
  function rebase() {
    for (const item of items) {
      const u = pendingDraft.value.get(item.key);
      if (!u) continue;
      const next = asPending(u, item);
      if (!same(u, next)) setPending(item.key, next);
    }
    conflicts = conflicts.filter((k) => pendingDraft.value.has(k));
  }

  /** Takes one pending change back. */
  function discardChange(key: string) {
    setPending(key, null);
    conflicts = conflicts.filter((k) => k !== key);
  }

  function discardDirty() {
    pendingDraft.clear();
    conflicts = [];
  }

  function stranded(): StrandedChange[] {
    if (!itemsRead) return [];
    const out: StrandedChange[] = [];
    for (const [key, update] of pending()) {
      const item = items.find((i) => i.key === key);
      if (item && item.verdict?.state !== "unmappable") continue;
      out.push({ key, update, name: item?.name ?? update.seen?.name ?? key, reason: item ? "unmappable" : "gone" });
    }
    return out;
  }

  // The pending changes a request can carry: without the items the host no
  // longer lists, for which it refuses them all.
  function sendable(): Update[] {
    const missing = new Set(stranded().filter((s) => s.reason === "gone").map((s) => s.key));
    return [...pending().values()].filter((u) => !missing.has(u.key));
  }
  // seen goes only to a server that knows it (its body is strict).
  const wire = (updates: Update[]): Update[] => (conditional ? updates : updates.map(({ seen: _, ...u }) => u));

  // A refusal because somebody else changed the items brings their present
  // state: it is shown from now on, so a second save is meant for it.
  async function conditionally<T>(request: Promise<T>): Promise<T> {
    conflicts = [];
    const mine = adminGen;
    try {
      return await request;
    } catch (err) {
      const now = isConflict(err) && err instanceof ApiError ? err.problem?.items : undefined;
      if (now && mine === adminGen) {
        const byKey = new Map(now.map((i) => [i.key, i]));
        items = items.map((i) => byKey.get(i.key) ?? i);
        for (const i of now) {
          const u = pendingDraft.value.get(i.key);
          const next = u ? asPending(u, i) : null;
          if (u) setPending(i.key, next && { ...next, seen: { enabled: i.enabled, name: i.name } });
        }
        conflicts = now.map((i) => i.key).filter((k) => pendingDraft.value.has(k));
      }
      throw err;
    }
  }

  async function preview(): Promise<Item[]> {
    const updates = sendable();
    if (updates.length === 0) return [];
    return (await conditionally(client.previewExposure(wire(updates)))).items;
  }

  // Rebuilds the node from the stored selection: a success puts a stored
  // selection the last apply could not rebuild into effect.
  async function reassemble() {
    await client.reassemble();
    exposureNotInEffect = false;
  }

  // One save at a time, also over a page that was left and opened again: the
  // next one sends what is pending once the one before it has ended.
  let lastSave: Promise<unknown> = Promise.resolve();
  // Moves with the user (reset): a save is its user's from the click on.
  let user = 0;
  function saveBulk(): Promise<number> {
    const by = user;
    const run = lastSave.then(() => save(by));
    lastSave = run.catch(() => undefined);
    return run;
  }

  async function save(by: number): Promise<number> {
    if (by !== user) return 0;
    const updates = sendable();
    if (updates.length === 0) return 0;
    const mine = adminGen;
    saving = true;
    inFlight = new Map(updates.map((u) => [u.key, u]));
    try {
      const res = await conditionally(
        client.applyExposureResult(wire(updates)).catch((err: unknown) => {
          if (by === user) unsent(updates);
          throw err;
        }),
      );
      if (by !== user) return res.applied;
      // What was changed while the save ran is another object and stays.
      const left = new Map(pendingDraft.value);
      for (const u of updates) if (left.get(u.key) === u) left.delete(u.key);
      pendingDraft.value = left;
      inFlight = new Map();
      if (mine !== adminGen) return res.applied;
      exposureNotInEffect = res.reassembled === false;
      await loadExposure();
      return res.applied;
    } catch (err) {
      if (by !== user) throw err;
      inFlight = new Map();
      if (mine === adminGen && !(isConflict(err) && (err as ApiError).problem?.items)) {
        // Part of it may stand: the host's 500 says so (Problem.applied), a
        // lost answer cannot. The list read again drops what does.
        const p = err instanceof ApiError ? err.problem : undefined;
        if (p?.applied) exposureNotInEffect = p.reassembled === false;
        await loadExposure();
      }
      throw err;
    } finally {
      if (by === user) saving = false;
    }
  }

  function stopCountdown() {
    if (countdown !== null) {
      clearInterval(countdown);
      countdown = null;
    }
  }

  // Counts to the end on the clock: a device that slept counted no seconds.
  function startCountdown(seconds: number) {
    stopCountdown();
    const until = Date.now() + seconds * 1000;
    let remaining = seconds;
    commissioning = { ...commissioning, remaining };
    countdown = setInterval(() => {
      // Never more than before: the clock may have been set back.
      remaining = Math.min(remaining, Math.max(0, Math.ceil((until - Date.now()) / 1000)));
      commissioning = { ...commissioning, remaining };
      if (remaining <= 0) {
        stopCountdown();
        if (commissioning.phase === "open") commissioning = { ...IDLE };
      }
    }, 1000);
  }

  async function openWindow(durationSeconds: number) {
    flowGen++;
    const right = adminGen;
    const win = await client.openWindow(durationSeconds);
    if (right !== adminGen) return;
    const mine = ++flowGen;
    // Which kind the window is (basic on fresh credentials, the node's
    // own on configured ones) and its deadline on the node's clock are the
    // status's to say: the first open status after the POST names it.
    shown = { adopt: true };
    commissioning = { phase: "open", window: win, remaining: win.duration_seconds, addedFabricLabel: null, foreignWindow: false };
    startCountdown(win.duration_seconds);
    // Read it now, so a later status is judged against it. A failed read
    // leaves the adoption to the next status.
    let st: Status;
    try {
      st = await readStatus(false);
    } catch {
      return;
    }
    if (mine === flowGen && commissioning.phase === "open") otherWindow(st);
  }

  // The window the open flow shows, as the status named it (kind,
  // deadline in ms on the node's clock): a fresh status naming another
  // one replaces it. adopt: the flow's own window, not yet named by a
  // status.
  let shown: { kind?: string; deadline?: number; adopt?: boolean } = {};
  // How far a deadline may move and still be the same window (clock and
  // round trip).
  const DEADLINE_SLACK_MS = 5000;
  function windowOf(st: Status): { kind?: string; deadline?: number } {
    return { kind: st.window_kind, deadline: st.window_deadline ? Date.parse(st.window_deadline) : undefined };
  }
  function otherWindow(st: Status): boolean {
    if (shown.adopt) {
      if (st.commissioning_window_open) shown = windowOf(st);
      return false;
    }
    if (st.window_kind && shown.kind && st.window_kind !== shown.kind) return true;
    const d = st.window_deadline ? Date.parse(st.window_deadline) : NaN;
    return !Number.isNaN(d) && shown.deadline !== undefined && Math.abs(d - shown.deadline) > DEADLINE_SLACK_MS;
  }

  // Counts the changes of the pairing flow (an open, a close, a fabric
  // added): a hydrate that one overtook writes nothing.
  let flowGen = 0;

  // hydrateCommissioning re-syncs the pairing flow from the node, so a
  // reload or a window opened elsewhere shows the codes and the countdown
  // instead of the empty form (loom matter.svelte.ts:282-318 at b40b289a). Without
  // admin rights it reads no codes (GET /pairing is admin-only): the Pair
  // page shows the window from the status.
  async function hydrateCommissioning() {
    if (commissioning.phase !== "idle") return;
    const mine = ++flowGen;
    // The status is read fresh: the pairing's answer is judged against
    // the window it names now.
    const st = await readStatus(false);
    if (mine !== flowGen || commissioning.phase !== "idle") return;
    if (!st.enabled || !st.commissioning_window_open || !isAdminStatus(st)) return;
    const p = await client.pairing();
    // The flow changed while the codes were read (a fabric added, the
    // window closed or opened here): that change stands.
    if (mine !== flowGen || commissioning.phase !== "idle") return;
    // The window closed between the two reads.
    if (!p.window_open) return;
    const duration = p.duration_seconds ?? st.commissioning_window_duration_seconds ?? 0;
    // What is left, as the node counts it (window_remaining_seconds,
    // 0.10.0); from the deadline on a server before it; without either
    // (a server before 0.1.2) the full duration is the upper bound.
    const left =
      p.window_remaining_seconds ?? st.window_remaining_seconds ?? secondsUntil(st.window_deadline) ?? (duration > 0 ? duration : null);
    shown = windowOf(st);
    commissioning = {
      phase: "open",
      window: {
        discriminator: p.discriminator,
        passcode: p.passcode,
        duration_seconds: duration,
        qr_code: p.qr_code,
        manual_code: p.manual_code,
      },
      remaining: left,
      addedFabricLabel: null,
      // The server says whether the open window admits these codes
      // (Pairing.window_match, 0.10.0).
      foreignWindow: p.window_match === false,
    };
    if (left !== null && left > 0) startCountdown(left);
  }

  async function closeWindow() {
    flowGen++;
    await client.closeWindow();
    flowGen++;
    stopCountdown();
    commissioning = { ...IDLE };
  }

  function resetCommissioning() {
    flowGen++;
    stopCountdown();
    commissioning = { ...IDLE };
  }

  function applyEvent(ev: StreamEvent) {
    if (GRAPH_EVENTS.has(ev.type)) graphPace.moved();
    switch (ev.type) {
      case "fabric_added":
        if (closedTimer) {
          clearTimeout(closedTimer);
          closedTimer = null;
        }
        stopCountdown();
        flowGen++;
        // The codes are done with: the success shows none. Which controller
        // came is an administrator's to see.
        if (adminDenied()) {
          void loadStatus();
          break;
        }
        commissioning = { ...commissioning, phase: "success", window: null, remaining: null, addedFabricLabel: ev.data.label || ev.data.vendor_name || null };
        void loadFabrics();
        void loadStatus();
        break;
      case "fabric_removed":
        void loadFabrics();
        void loadStatus();
        break;
      case "fabric_updated":
        void loadFabrics();
        break;
      case "commissioning_complete":
        deps.toast.success(deps.t("node.commissioning.complete", { index: ev.data.fabric_index }));
        void loadFabrics();
        void loadStatus();
        break;
      case "cluster_event":
        if (!adminDenied()) clusterEvent = ev.data;
        break;
      case "window_opened":
        // A window opened elsewhere (another tab, the host) shows its
        // codes on an idle flow, as a mount of the Pair page would.
        flowGen++;
        // A close just before belongs to the window this one replaced: its
        // timer would end the flow on an open window.
        if (closedTimer) {
          clearTimeout(closedTimer);
          closedTimer = null;
        }
        if (commissioning.phase === "idle") void hydrateCommissioning().catch(() => undefined);
        else void thenSync(loadStatus());
        break;
      case "endpoints_changed":
        // A rebuild returned nil: the handler publishes this only after
        // the host's reassemble succeeded (PUT /node/exposure, the
        // reassemble route — another tab's included) or the host
        // publishes it for a rebuild of its own, so the stored selection
        // is in effect and the last apply's notice is stale (its other-tab path).
        exposureNotInEffect = false;
        void loadStatus();
        topologyEpoch++;
        break;
      case "surface_changed":
        // No sign that the selection is in effect: go-fabric raises it for
        // any assembly whose surface drifted from the persisted one —
        // Node.Start and an Add or Remove outside the rebuild included — it
        // can precede a rebuild's error (a batch whose second reassembly
        // fails), and a rebuild that changes no persisted surface raises
        // none. The notice stays.
        void loadStatus();
        topologyEpoch++;
        break;
      case "window_closed":
        flowGen++;
        void loadStatus();
        // A commissioning closes the window just before the fabric is
        // reported; only a close that no fabric follows ends the flow.
        if (commissioning.phase === "open" && !closedTimer) {
          closedTimer = setTimeout(() => {
            closedTimer = null;
            if (commissioning.phase === "open") {
              flowGen++;
              stopCountdown();
              commissioning = { ...IDLE };
              deps.toast.info(deps.t("node.commissioning.closed"));
            }
          }, 750);
        }
        break;
      case "exposure_changed":
        exposureReload.moved();
        break;
      case "attribute_changed":
        attributePending.add(ev.data.endpoint);
        attributePace.moved();
        // A bridged device went or returned: no endpoint changes with it,
        // but the endpoint list and the graph show it.
        if (ev.data.cluster_hex === BRIDGED_INFO && ev.data.attributes?.includes(REACHABLE)) {
          topologyPace.moved();
          graphPace.moved();
        }
        break;
      case "health_sample":
        healthReload.moved();
        break;
      case "diagnostic_event":
        diagnosticPace.moved();
        break;
      case "diagnostic_report":
        reportEpoch++;
        break;
      case "nodes_changed":
        tellNodes(ev.data.keys);
        break;
    }
  }

  // After a gap in the stream the state may be stale: reload what the
  // events would have moved, until the server answers.
  function resync() {
    missed();
    void catchUp.now();
  }

  // The pages read again what they show.
  function missed() {
    gapEpoch++;
    topologyEpoch++;
    graphEpoch++;
    diagnosticEpoch++;
    reportEpoch++;
  }

  // Moves with every disconnect: what was under way then goes no further.
  let halts = 0;
  async function thenSync<T>(read: Promise<T>): Promise<T> {
    const mine = halts;
    const res = await read;
    if (mine === halts) syncCommissioning();
    return res;
  }

  // The last round of reads failed somewhere.
  let failedOnce = false;
  const catchUp = repeat(async () => {
    const mine = halts;
    const done = live.missed();
    const read = thenSync(fetchStatus());
    // The fabrics are an admin's (0.10.0): a request without admin rights is
    // refused. A node that was pending (0.23.0) has none to read; the
    // fabrics follow the fresh status, which names a node started since.
    const wanted = () => mine === halts && status?.state !== "pending" && !adminDenied();
    const first = wanted();
    tellNodes([]);
    const reads = await Promise.all([
      read,
      first ? fetchFabrics() : read.then((ok) => (ok && status !== null && wanted() ? fetchFabrics() : ok)),
      exposureAsked && !adminDenied() ? fetchExposure() : true,
    ]);
    const ok = reads.every(Boolean);
    done(ok);
    if (mine !== halts) return true;
    const again = failedOnce;
    failedOnce = !ok;
    // What failed here failed in the pages, too.
    if (ok && again) missed();
    return ok;
  });

  function tellNodes(keys: string[]) {
    try {
      deps.onNodesChanged?.(keys);
    } catch (err) {
      console.error(err);
    }
  }

  // A success of a node that holds no fabric any more is the former one's,
  // erased meanwhile. An open flow whose window the reloaded status no longer shows open
  // closed while the stream was away.
  function syncCommissioning() {
    if (commissioning.phase === "success" && status !== null && status.fabric_count === 0) {
      resetCommissioning();
    } else if (commissioning.phase === "open" && status !== null && !status.commissioning_window_open) {
      flowGen++;
      stopCountdown();
      commissioning = { ...IDLE };
    } else if (commissioning.phase === "open" && status !== null && otherWindow(status)) {
      // Another window than the one shown: its codes and the notice are
      // judged afresh.
      flowGen++;
      stopCountdown();
      commissioning = { ...IDLE };
      void hydrateCommissioning().catch(() => undefined);
    } else if (commissioning.phase === "open" && status !== null && !shown.adopt) {
      const left = windowSecondsLeft(status, statusAt);
      if (left !== null && left > 0) startCountdown(left);
    } else if (commissioning.phase === "idle" && status?.commissioning_window_open) {
      void hydrateCommissioning().catch(() => undefined);
    }
  }

  // The node stream is an open route: opened with a stale token (a daemon
  // restart, a new token per process) or before the first status brought
  // one, it is answered as one without admin rights and filtered for its
  // whole life. A status with another token reopens it; the new open
  // resyncs.
  function reopenOnNewToken(s: Status) {
    if (!unsub || deps.subscribe || !s.csrf_token || s.csrf_token === streamToken) return;
    closeStream();
    openStream();
  }

  // A stream refused 403 ends; the refusal reloads the status, which turns a
  // page that lost its rights to its notice.
  function onStreamDenied(code: string | undefined) {
    streamOver = true;
    streamDenied = code ?? "forbidden";
    void loadStatus();
    askAgain.later();
  }
  // The server does not list the node any more: whoever shows it learns it
  // from the list.
  function onStreamGone() {
    streamOver = gone = true;
    tellNodes(client.nodeKey === undefined ? [] : [client.nodeKey]);
    askAgain.later();
  }
  // The right is back: what went with it is read again, by the new stream's
  // resync, or here where the channel is the host's or went on.
  function reopenOnRightBack(wasAdmin: boolean) {
    if (!unsub || wasAdmin || !(rightMissed || streamOver)) return;
    rightMissed = false;
    if (deps.subscribe) return resync();
    closeStream();
    openStream();
  }

  function onState(s: StreamState) {
    live.channel(s, !deps.subscribe);
    if (s.state === "open") {
      streamDenied = null;
      gone = false;
      askAgain.stop();
      if (adminDenied()) askAgain.later();
    } else catchUp.stop();
    if (s.state === "lost") reader.renew();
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
      // The token the stream opens with is the one the shared client
      // sends now, not this store's last status: a scoped store connects
      // before its first status, with the token the shell's probe set.
      streamToken = client.currentToken ? client.currentToken() : status?.csrf_token;
      unsub = subscribeStream(client.streamUrl(), applyEvent, client.openStream, {
        onResync: resync,
        onCheck: (id) => void client.streamAlive(id),
        resyncOnFirstOpen: connectedBefore,
        onDenied: onStreamDenied,
        // Only a further node can be gone; without the default node's route
        // the host serves no node family.
        onGone: client.nodeKey === undefined ? undefined : onStreamGone,
        onState,
      });
    }
    connectedBefore = true;
  }

  function closeStream() {
    unsub?.();
    unsub = null;
  }

  function connect() {
    if (unsub) return;
    openStream();
    if (adminDenied()) askAgain.later();
  }

  /** Closes the stream only; connect() opens it again and reloads (the shell, while another family is shown). */
  function disconnect() {
    closeStream();
    halts++;
    catchUp.stop();
    askAgain.stop();
    live.closed();
  }

  function clearTimers() {
    stopCountdown();
    for (const p of [exposureReload, healthReload, graphPace, topologyPace, diagnosticPace, attributePace]) p.stop();
    if (closedTimer) clearTimeout(closedTimer);
    closedTimer = null;
    attributePending.clear();
  }

  // The codes go with the countdown that would have ended them: a page
  // opened later reads the window afresh (hydrateCommissioning).
  // Nothing is sent from here on: reads under way end, and their answers, as
  // a write's, lead to no other.
  function close() {
    clearTimers();
    resetCommissioning();
    disconnect();
    statusOrder.drop();
    dropReads();
    reader.stop();
  }

  return {
    get status() { return status; },
    /** Whether what the store holds is live, or as of when. */
    get live(): LiveState { return live.state; },
    get statusLoading() { return statusLoading; },
    get statusError() { return statusError; },
    /** When the status was read (ms since the epoch); Status.window_remaining_seconds counts from then. */
    get statusAt() { return statusAt; },
    /** The 403 problem code of the last status read (forbidden, host_not_allowed, origin_not_allowed), or null (0.10.0). */
    get statusDenied() { return statusDenied; },
    /** The 403 problem code the stream was refused with, or null; the store opens it again by itself. */
    get streamDenied() { return streamDenied; },
    /** Whether the server no longer knows this node: it was deleted; what is shown is its last state. */
    get gone() { return gone; },
    /** Whether the stored selection is not in effect: its rebuild failed, here or elsewhere (Status.reassemble_failed, 0.31.0; before, the own applies only). */
    get exposureNotInEffect() { return exposureNotInEffect; },
    get fabrics() { return fabrics; },
    get fabricsLoading() { return fabricsLoading; },
    get fabricsError() { return fabricsError; },
    get schema() { return schema; },
    get items() { return items; },
    get exposureLoading() { return exposureLoading; },
    get exposureError() { return exposureError; },
    get pending(): ReadonlyMap<string, Update> { return pending(); },
    get hasDirty() { return pending().size > 0; },
    /** A save is on its way, whichever page began it. */
    get saving() { return saving; },
    /** The pending changes that cannot be saved as the host's list stands; discardChange takes one out. */
    get stranded(): StrandedChange[] { return stranded(); },
    /** The keys the last save or preview found changed by somebody else (409, 0.31.0): items holds their present state, and the next save is meant for it. */
    get conflicts() { return conflicts; },
    get commissioning() { return commissioning; },
    /** Whether the status grants admin rights (the token of token mode, or the host's verdict). */
    get isAdmin() { return isAdminStatus(status); },
    /**
     * Whether the last status says there is no admin right: one without it, a
     * refused one (403), or none yet since reset(). The pages then show
     * nothing an administrator read; false while no status was read.
     */
    get adminDenied() { return adminDenied(); },
    get topologyEpoch() { return topologyEpoch; },
    get graphEpoch() { return graphEpoch; },
    /** Moves when events may have been missed; a list read in parts (the event log) is read from its start then. */
    get gapEpoch() { return gapEpoch; },
    /** Moves once per burst of diagnostic_event; the diagnostics page refetches when it does. */
    get diagnosticEpoch() { return diagnosticEpoch; },
    /** Moves on every diagnostic_report (0.24.0); the reports card reloads its list when it does. */
    get reportEpoch() { return reportEpoch; },
    /** The last cluster_event (0.7.0); the endpoint page of its endpoint adds it to its list. */
    get clusterEvent() { return clusterEvent; },
    /** Moves once per burst of attribute_changed for the endpoint; its page refetches when it does. */
    attributeEpoch(endpoint: number) { return attributeEpochs[endpoint] ?? 0; },
    loadStatus,
    loadFabrics,
    loadExposure,
    markDirty,
    discardDirty,
    discardChange,
    preview,
    saveBulk,
    reassemble,
    openWindow,
    hydrateCommissioning,
    closeWindow,
    resetCommissioning,
    applyEvent,
    connect,
    disconnect,
    resync,
    suspend,
    reset,
    close,
  };
}

export type NodeStore = ReturnType<typeof createNodeStore>;

/** The message of an error a page shows. */
export function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : err instanceof Error ? err.message : String(err);
}

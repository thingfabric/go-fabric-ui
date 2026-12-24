// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// One link operation as the page follows it. It lives beside the controller
// store, not in the page, so leaving the page neither ends nor loses it; a
// reload keeps its id in the session storage and goes on from the stream. The
// answer of the request and the stream's last event say the same, and
// whichever comes first counts.
import { ApiError, type FabricClient, type LinkChange, type LinkEnd, type LinkOutcome, type LinkPlan, type LinkProgress, type LinkTarget } from "../../../api/client";
import type { ControllerStore } from "../../../controller-store.svelte";
import { errorText } from "../../../store.svelte";

/** How long a request waits for a sleeping device: time to walk to the switch. */
export const WAIT_SECONDS = 300;

/** What the server gives an operation beside that wait, and the way there and back. */
const WORK_MS = 150_000;

/** A record of the session storage older than this says nothing any more. */
const FORGET_MS = 3_600_000;

type Step = NonNullable<LinkProgress["step"]>;

export interface RunRow {
  id: number;
  step: Step;
  node_id_hex: string;
  state: "running" | "done" | "failed";
  /** When the step was told, on this page's clock. */
  since: number;
  /** await_wake: when the wait ends, on this page's clock. */
  until?: number;
  /** await_wake: when the device reports by itself, if that is before the wait ends. */
  check_in?: string;
}

/** Why an operation failed: the problem of the answer or of the stream's last event. */
export interface RunFailure {
  code: string;
  node_id_hex?: string;
  needed?: number;
  limit?: number;
  outcome?: LinkOutcome;
  detail?: string;
}

/**
 * unknown: the page does not know whether the operation still runs — after a
 * reload, or without a word for longer than an operation can take.
 */
export type RunPhase = "running" | "unknown" | "succeeded" | "failed";

/** What the session storage keeps, no secret among it: the ends and what was to be written. */
interface RunRecord {
  kind: "create" | "undo";
  operation: string;
  source: LinkEnd;
  targets: LinkTarget[];
  changes: LinkChange[];
  /** The digest the user agreed to; empty for an undo. */
  plan: string;
  started: number;
}

/** The steps that only wait: once over, they ask for nothing and say nothing. */
export const WAITS: readonly string[] = ["queued", "await_wake", "sleepy_node"];
const ROLLBACK: readonly Step[] = ["withdraw", "restore_binding"];

/** An operation id of the contract's pattern (^[A-Za-z0-9_-]{8,64}$). */
function newOperation(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `link-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** The failure an error of a request stands for; undefined without a problem of the server. */
export function failureOf(err: unknown): RunFailure | undefined {
  const p = err instanceof ApiError ? err.problem : undefined;
  return p && { code: p.code, node_id_hex: p.node_id_hex, needed: p.needed, limit: p.limit, outcome: p.link_outcome, detail: errorText(err) };
}

function createLinkRun(client: FabricClient, controller: ControllerStore) {
  const key = `fabric-ui.link-operation:${client.baseUrl}`;
  let record = $state<RunRecord | null>(null);
  let phase = $state<RunPhase>("running");
  let rows = $state<RunRow[]>([]);
  let failure = $state<RunFailure | null>(null);
  let cancelling = $state(false);
  let lost = $state(false);
  let unsubscribe: (() => void) | null = null;
  let bound: ReturnType<typeof setTimeout> | null = null;
  let rowId = 0;

  function store(r: RunRecord | null) {
    try {
      if (r) sessionStorage.setItem(key, JSON.stringify(r));
      else sessionStorage.removeItem(key);
    } catch {
      // Without a session storage a reload forgets the operation; the links tab still shows what stands.
    }
  }

  function stop() {
    unsubscribe?.();
    unsubscribe = null;
    if (bound) clearTimeout(bound);
    bound = null;
  }

  const ended = () => phase === "succeeded" || phase === "failed";

  /** The row under way ends with state. */
  function settle(state: "done" | "failed") {
    rows = rows.map((r) => (r.state === "running" ? { ...r, state } : r));
  }

  function end(to: "succeeded" | "failed", why: RunFailure | null) {
    // A row under way after the first one taken back is no failure of its own.
    settle(to === "succeeded" || rows.some((r) => ROLLBACK.includes(r.step)) ? "done" : "failed");
    phase = to;
    failure = why;
    cancelling = lost = false;
    stop();
    store(null);
  }

  function follow(p: LinkProgress) {
    if (!record || p.operation !== record.operation || ended()) return;
    phase = "running";
    if (p.phase === "succeeded") return end("succeeded", null);
    if (p.phase === "failed") {
      return end("failed", { code: p.code ?? "internal", node_id_hex: p.node_id_hex, needed: p.needed, limit: p.limit, outcome: p.link_outcome });
    }
    if (p.phase !== "step" || !p.step) return;
    // What is taken back follows the step that failed. A wait for the node it
    // is taken back on stands between the two and is no failure.
    const first = ROLLBACK.includes(p.step) && !rows.some((r) => ROLLBACK.includes(r.step));
    let at = first ? rows.length - 1 : -1;
    while (at > 0 && WAITS.includes(rows[at].step) && rows[at].node_id_hex === p.node_id_hex) at--;
    settle("done");
    if (at >= 0) rows = rows.map((r, i) => (i === at ? { ...r, state: "failed" } : r));
    const row: RunRow = { id: ++rowId, step: p.step, node_id_hex: p.node_id_hex ?? "", state: "running", since: Date.now() };
    if (p.step === "await_wake") {
      if (p.remaining_seconds !== undefined) row.until = row.since + p.remaining_seconds * 1000;
      if (p.check_in && (!p.deadline || Date.parse(p.check_in) <= Date.parse(p.deadline))) row.check_in = p.check_in;
    }
    rows = [...rows, row];
  }

  /** Follows r from here on: a new operation, or one a reload found. */
  function begin(r: RunRecord, as: "running" | "unknown") {
    stop();
    record = r;
    phase = as;
    rows = [];
    failure = null;
    cancelling = lost = false;
    unsubscribe = controller.onLinkProgress(follow);
    const left = r.started + WAIT_SECONDS * 1000 + WORK_MS - Date.now();
    bound = setTimeout(() => {
      if (phase === "running") phase = "unknown";
    }, Math.max(0, left));
  }

  async function answer(r: RunRecord, request: Promise<unknown>) {
    const mine = () => record?.operation === r.operation && !ended();
    try {
      await request;
      if (mine()) end("succeeded", null);
    } catch (err) {
      if (!mine()) return;
      const f = failureOf(err);
      if (f) end("failed", f);
      // No word of the server: the way there broke or something on it gave up. The operation runs on.
      else lost = true;
    }
  }

  function start(kind: RunRecord["kind"], source: LinkEnd, targets: LinkTarget[], plan?: LinkPlan): RunRecord {
    const r: RunRecord = { kind, operation: newOperation(), source, targets, changes: plan?.changes ?? [], plan: plan?.plan ?? "", started: Date.now() };
    begin(r, "running");
    store(r);
    return r;
  }

  return {
    /** The operation shown, or null. */
    get record() { return record; },
    get phase() { return phase; },
    get rows() { return rows; },
    get failure() { return failure; },
    get cancelling() { return cancelling; },
    /** The request got no answer; the stream still tells the steps when it is back. */
    get lost() { return lost; },

    /** Writes a plan the user agreed to. */
    create(source: LinkEnd, targets: LinkTarget[], plan: LinkPlan): Promise<void> {
      const r = start("create", source, targets, plan);
      return answer(r, client.createLinks({ source, targets, plan: plan.plan, operation: r.operation, wait_seconds: WAIT_SECONDS }));
    },

    /** Takes off what a set-up left. */
    undo(source: LinkEnd, targets: LinkTarget[]): Promise<void> {
      const r = start("undo", source, targets);
      return answer(r, client.removeLinks({ source, targets, operation: r.operation, wait_seconds: WAIT_SECONDS }));
    },

    /**
     * Asks the server to end the operation; how it ended comes as its answer.
     * False when none runs under the id any more and no answer will come.
     */
    async cancel(): Promise<boolean> {
      if (!record || cancelling || ended()) return true;
      const operation = record.operation;
      cancelling = true;
      try {
        await client.cancelLinkOperation(operation);
        return true;
      } catch (err) {
        if (record?.operation !== operation || ended()) return true;
        cancelling = false;
        if (!(err instanceof ApiError && err.status === 404)) throw err;
        // It ended. With the request still open its answer is on the way.
        if (lost) phase = "unknown";
        return phase !== "unknown";
      }
    },

    /**
     * Picks up an operation a reload left; false when there is none. Whether
     * it still runs is not known until the stream names it.
     */
    resume(): boolean {
      if (record) return true;
      let r: RunRecord | null = null;
      try {
        r = JSON.parse(sessionStorage.getItem(key) ?? "null") as RunRecord | null;
      } catch {
        // Not readable: nothing to go on from.
      }
      if (!r?.operation || !r.source || !Array.isArray(r.targets) || !Array.isArray(r.changes) || !(Date.now() - r.started < FORGET_MS)) {
        store(null);
        return false;
      }
      begin(r, "unknown");
      return true;
    },

    /** The devices hold what the operation was to write: it ended well, unseen. */
    confirmStands() {
      if (phase === "unknown") end("succeeded", null);
    },

    /** Drops what is shown; an operation that still runs on the server does so. */
    clear() {
      stop();
      store(null);
      record = failure = null;
      rows = [];
      cancelling = lost = false;
      phase = "running";
    },
  };
}

export type LinkRun = ReturnType<typeof createLinkRun>;

const runs = new WeakMap<ControllerStore, LinkRun>();

/** The link operation of a controller; the same one on every visit of the page. */
export function linkRunOf(client: FabricClient, controller: ControllerStore): LinkRun {
  let run = runs.get(controller);
  if (!run) runs.set(controller, (run = createLinkRun(client, controller)));
  return run;
}

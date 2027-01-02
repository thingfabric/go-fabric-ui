// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// One operation of the server as a page follows it: a set-up, its undoing, a
// removal. The answer of the request and the stream's last event say the
// same, and whichever comes first counts. Where neither comes — the request
// was lost, events were missed — the server is asked, and only when it does
// not know the operation the end is not known.
import { ApiError, type FabricClient, type LinkOutcome, type LinkProgress, type LinkResult } from "../../../api/client";
import { pauseBefore } from "../../../api/pause";
import type { ControllerStore } from "../../../controller-store.svelte";
import type { Place } from "../../../held";
import { pageHidden } from "../../../reads";
import { errorText } from "../../../store.svelte";

/** How long a request waits for a sleeping device: time to walk to the switch. */
export const WAIT_SECONDS = 300;

/** What the server gives an operation beside that wait, and the way there and back: past both none runs any more. */
const WORK_MS = 150_000;

/** The pauses before the server is asked while no request is open, and as a precaution while one is. */
const ASK_MS = [10_000, 10_000, 10_000, 30_000, 60_000];
const ASK_OPEN_MS = [30_000, 60_000];

type Step = NonNullable<LinkProgress["step"]>;

export interface RunRow {
  id: number;
  step: Step;
  node_id_hex: string;
  /** held: told, but its request waits for the device the row before names. */
  state: "running" | "held" | "done" | "failed";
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

/** unknown: neither the page nor the server knows how the operation ended. */
export type RunPhase = "running" | "unknown" | "succeeded" | "failed";

/** The steps that only wait: once over, they ask for nothing and say nothing. */
export const WAITS: readonly string[] = ["queued", "await_wake", "sleepy_node"];
const ROLLBACK: readonly Step[] = ["withdraw", "restore_binding"];

/** An operation id of the contract's pattern (^[A-Za-z0-9_-]{8,64}$). */
export function newOperation(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `link-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** The failure an error of a request stands for; undefined without a problem of the server. */
export function failureOf(err: unknown): RunFailure | undefined {
  const p = err instanceof ApiError ? err.problem : undefined;
  return p && { code: p.code, node_id_hex: p.node_id_hex, needed: p.needed, limit: p.limit, outcome: p.link_outcome, detail: errorText(err) };
}

/** Whether something is known to stand as it did: the outcome says so, or a refusal that comes before a device is asked. */
export function nothingChanged(f: { code?: string; outcome?: LinkOutcome }): boolean {
  return f.outcome ? !f.outcome.changed : !!f.code?.startsWith("link_");
}

export function createOperation(client: FabricClient, controller: ControllerStore, onEnd: () => void) {
  let operation = $state<string | null>(null);
  let phase = $state<RunPhase>("running");
  let rows = $state<RunRow[]>([]);
  let failure = $state<RunFailure | null>(null);
  let result = $state<LinkResult | null>(null);
  let cancelling = $state(false);
  let lost = $state(false);
  let asking = $state(false);
  // The request is open: its answer may still come.
  let open = false;
  // Its place among the long ones, and what closes it.
  let place: Place | null = null;
  let close = () => {};
  // The number of the last event seen.
  let seen = 0;
  let rowId = 0;
  // An event of the operation was seen: the server had it.
  let told = false;
  let started = 0;
  // A cancel that waits until the server knows the operation.
  let wish: (() => void) | null = null;
  let unsubscribe: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  // How often it was asked since something was heard of it.
  let asks = 0;

  const ended = () => phase === "succeeded" || phase === "failed";

  function stop() {
    for (const fn of unsubscribe) fn();
    unsubscribe = [];
    if (timer) clearTimeout(timer);
    timer = null;
    wish?.();
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (operation === null || phase !== "running" || controller.closed) return;
    timer = setTimeout(
      () => {
        if (pageHidden()) return schedule();
        void ask();
      },
      pauseBefore(asks++, open ? ASK_OPEN_MS : ASK_MS),
    );
  }

  const waiting = () => rows.find((r) => r.state === "running" && WAITS.includes(r.step));

  /** What is under way is over. */
  function settle() {
    rows = rows.map((r) => (r.state === "running" || r.state === "held" ? { ...r, state: "done" } : r));
  }

  function end(to: "succeeded" | "failed", why: RunFailure | null, res: LinkResult | null = null) {
    if (to === "failed" && !rows.some((r) => ROLLBACK.includes(r.step))) {
      // Where a device slept on or the user gave up, the wait is what failed;
      // else the step behind it.
      const wait = waiting();
      const held = rows.find((r) => r.state === "held");
      const at = held && why?.code !== "link_node_asleep" && why?.code !== "link_cancelled" ? held : (wait ?? rows.find((r) => r.state === "running"));
      rows = rows.filter((r) => r !== held || r === at).map((r) => (r === at ? { ...r, state: "failed" } : r));
    }
    settle();
    phase = to;
    failure = why;
    result = res;
    cancelling = lost = asking = open = false;
    stop();
    onEnd();
  }

  function follow(p: LinkProgress) {
    if (p.operation !== operation || ended()) return;
    if (p.seq !== undefined && p.seq <= seen) return;
    seen = p.seq ?? seen;
    told = true;
    place?.followed(close);
    asks = 0;
    wish?.();
    phase = "running";
    schedule();
    if (p.phase === "succeeded") return end("succeeded", null, p.result ?? null);
    if (p.phase === "failed") {
      return end("failed", { code: p.code ?? "internal", node_id_hex: p.node_id_hex, needed: p.needed, limit: p.limit, outcome: p.link_outcome });
    }
    if (p.phase !== "step" || !p.step) return;
    const row: RunRow = { id: ++rowId, step: p.step, node_id_hex: p.node_id_hex ?? "", state: "running", since: Date.now() };
    const wait = waiting();
    if (wait && wait.step !== "queued" && !WAITS.includes(p.step) && wait.node_id_hex === row.node_id_hex && !rows.some((r) => r.state === "held") && !ROLLBACK.includes(p.step)) {
      // The step the wait announced: its request is the one that waits.
      rows = [...rows, { ...row, state: "held" }];
      return;
    }
    if (p.step === "await_wake") {
      if (p.remaining_seconds !== undefined) row.until = row.since + p.remaining_seconds * 1000;
      if (p.check_in && (!p.deadline || Date.parse(p.check_in) <= Date.parse(p.deadline))) row.check_in = p.check_in;
    }
    // What is taken back follows the step that failed. A wait for the node it
    // is taken back on stands between the two and is no failure; it goes on
    // while the withdrawal waits.
    let keep: RunRow | undefined;
    if (ROLLBACK.includes(p.step) && !rows.some((r) => ROLLBACK.includes(r.step))) {
      let at = rows.length - 1;
      while (at > 0 && WAITS.includes(rows[at].step) && rows[at].node_id_hex === p.node_id_hex) at--;
      const failed = rows[at];
      rows = rows.map((r) => (r === failed ? { ...r, state: "failed" } : r));
    }
    if (ROLLBACK.includes(p.step) && wait && wait.step !== "queued" && wait.node_id_hex === row.node_id_hex) keep = wait;
    rows = rows.map((r) => (r.id !== keep?.id && (r.state === "running" || r.state === "held") ? { ...r, state: "done" } : r));
    rows = [...rows, keep ? { ...row, state: "held" } : row];
  }

  /**
   * Asks the server where the operation stands. Not known there is not known
   * at all once no answer of the request will come any more: it is closed,
   * the server had the operation and has lost it, or none can run that long.
   * Before that the request may still be on its way. certain says so for a
   * cancel that found none.
   */
  async function ask(certain = false): Promise<void> {
    const mine = operation;
    if (mine === null || ended() || controller.closed) return;
    // Without the admin right nobody is told; the right's return asks again.
    if (controller.adminDenied) return schedule();
    asking = true;
    try {
      const op = await client.linkOperation(mine);
      if (operation !== mine || ended()) return;
      lost = false;
      if (op.wait) follow(op.wait);
      follow(op.progress);
      if (phase === "unknown") phase = "running";
    } catch (err) {
      if (operation !== mine || ended()) return;
      if (err instanceof ApiError && err.problem?.code === "not_found") {
        if (!open || certain || told || Date.now() - started > WAIT_SECONDS * 1000 + WORK_MS) {
          phase = "unknown";
          cancelling = lost = false;
          wish?.();
        }
      } else if (!open) lost = true;
    } finally {
      if (operation === mine && !ended()) {
        asking = false;
        schedule();
      }
    }
  }

  function resynced() {
    asks = 0;
    void ask();
  }

  return {
    get operation() { return operation; },
    get phase() { return phase; },
    get rows() { return rows; },
    get failure() { return failure; },
    get result() { return result; },
    get cancelling() { return cancelling; },
    /** The request got no answer and the server cannot be asked; the operation runs on. */
    get lost() { return lost; },
    /** The server is being asked and nothing of the operation is known here yet. */
    get asking() { return asking && rows.length === 0; },

    /** Follows an operation from here on: one whose request is sent now, or one found again. */
    begin(id: string, request?: (client: FabricClient) => Promise<LinkResult>): Promise<void> {
      stop();
      operation = id;
      phase = "running";
      rows = [];
      failure = result = null;
      cancelling = lost = asking = false;
      seen = 0;
      told = false;
      asks = 0;
      started = Date.now();
      open = request !== undefined;
      unsubscribe = [controller.onLinkProgress(follow), controller.onResync(resynced)];
      place = null;
      if (!request) return ask();
      schedule();
      const mine = () => operation === id && !ended();
      const stopped = new AbortController();
      const taken = (place = controller.held.take());
      close = () => stopped.abort();
      return request(client.withSignal(stopped.signal)).finally(taken.done).then(
        (res) => {
          if (mine()) end("succeeded", null, res);
        },
        async (err: unknown) => {
          if (!mine()) return;
          const f = failureOf(err);
          open = false;
          // Closed for another request's sake: the operation goes on.
          if (stopped.signal.aborted) return schedule();
          // conflict: the server knows the operation already, from a request
          // the network sent twice.
          if (f && f.code !== "conflict") return end("failed", f);
          // No word of the server: the way there broke or something on it gave
          // up. The operation runs on.
          lost = !f;
          await ask();
        },
      );
    },

    /**
     * Asks the server to end the operation; how it ended comes as its answer.
     * One the server does not know yet, its request still on the way, is
     * ended at its first event. A failure to ask is thrown, with the
     * operation as it was.
     */
    async cancel(): Promise<void> {
      const mine = operation;
      if (mine === null || cancelling || ended()) return;
      cancelling = true;
      const over = () => operation !== mine || phase !== "running";
      for (;;) {
        try {
          await client.cancelLinkOperation(mine);
          return;
        } catch (err) {
          if (over()) return;
          const missing = err instanceof ApiError && err.problem?.code === "not_found";
          if (missing && open && !told) {
            const known = new Promise<void>((resolve) => (wish = resolve));
            void ask();
            await known;
            wish = null;
            if (over()) return;
            continue;
          }
          cancelling = false;
          if (!missing) throw err;
          // It ended already.
          return ask(true);
        }
      }
    },

    ask,

    /** The devices hold what the operation was to write: it ended well, unseen. */
    confirm() {
      if (phase === "unknown") end("succeeded", null);
    },

    /** Drops what is shown; an operation that still runs on the server does so. */
    clear() {
      stop();
      operation = null;
      rows = [];
      failure = result = null;
      cancelling = lost = asking = open = false;
      phase = "running";
    },
  };
}

export type LinkOperationRun = ReturnType<typeof createOperation>;

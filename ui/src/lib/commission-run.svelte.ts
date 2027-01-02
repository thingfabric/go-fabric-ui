// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The commissioning begun here. It lives beside the controller store, not in
// the page: leaving the page neither ends nor loses it. Its request's answer
// and the stream's events say the same, and whichever comes first counts.
// Where neither comes, a server with capabilities.commission_operations is
// asked; the id is kept in the session storage, so a reload asks, too.
import { ApiError, type CommissionRequest, type FabricClient, type Problem } from "./api/client";
import { pauseBefore } from "./api/pause";
import { commissionRunKey, type CommissionProgress, type ControllerStore } from "./controller-store.svelte";
import { heldOf, type Place } from "./held";
import { pageHidden } from "./reads";

/** The pauses before the server is asked while no request is open, and as a precaution while one is. */
const ASK_MS = [10_000, 10_000, 10_000, 30_000, 60_000];
const ASK_OPEN_MS = [30_000, 60_000];

/** A record of the session storage older than this says nothing any more. */
const FORGET_MS = 3_600_000;

/** unknown: neither this page nor the server knows how it ended; the node list shows what stands. */
export type CommissionRunPhase = "running" | "unknown" | "succeeded" | "failed";

/** How a run ended as far as it is known. A failure learnt from an event has no problem yet. */
export interface RunEnd {
  phase: "succeeded" | "failed" | "unknown";
  problem: Problem | null;
}

interface RunRecord {
  operation: string;
  started: number;
}

function createCommissionRun(client: FabricClient, controller: ControllerStore) {
  const key = commissionRunKey(client.baseUrl);
  let id = $state<string | null>(null);
  let unknown = $state(false);
  let lost = $state(false);
  let cancelling = $state(false);
  // The request is open: its answer may still come.
  let open = false;
  // The open request's place; what closes it, and that it was closed so.
  let place: Place | null = null;
  let stop = new AbortController();
  // The server may still say why it failed.
  let why = false;
  // The server had it: an event was seen, or it was found in the storage.
  let told = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Told the end of the run it was given to.
  let onEnd: ((end: RunEnd) => void) | null = null;
  // How often it was asked since something was heard of it.
  let asks = 0;

  const progress = (): CommissionProgress | undefined => (id === null ? undefined : controller.commissioningOf(id));
  const ended = () => {
    const p = progress()?.phase;
    return p === "succeeded" || p === "failed";
  };
  // Only an event told the failure, without the problem.
  const problemMissing = () => why && !open && askable() && progress()?.phase === "failed" && !progress()?.problem;
  const done = () => ended() && !problemMissing();
  const askable = () => controller.status?.capabilities.commission_operations === true;
  // Until a status says what the server can, and while the right is missing, asking waits.
  const mayAsk = () => controller.isAdmin;

  function keep(operation: string | null) {
    try {
      if (operation) sessionStorage.setItem(key, JSON.stringify({ operation, started: Date.now() } satisfies RunRecord));
      else sessionStorage.removeItem(key);
    } catch {
      // Without a session storage a reload forgets it; the node list still shows what stands.
    }
  }

  function schedule() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (id === null || unknown || done() || controller.closed) return;
    timer = setTimeout(
      () => {
        if (pageHidden()) return schedule();
        void ask();
      },
      pauseBefore(asks++, open ? ASK_OPEN_MS : ASK_MS),
    );
  }

  function settle() {
    if (ended()) {
      unknown = lost = cancelling = false;
      keep(null);
      tell(progress()?.phase === "succeeded" ? "succeeded" : "failed");
    }
    schedule();
  }

  function tell(phase: RunEnd["phase"]) {
    onEnd?.({ phase, problem: progress()?.problem ?? null });
  }

  function follow(operation: string) {
    onEnd = null;
    id = controller.beginCommissioning(operation);
    unknown = lost = cancelling = false;
    told = false;
    why = true;
    asks = 0;
  }

  function endUnknown() {
    unknown = true;
    lost = cancelling = false;
    tell("unknown");
    schedule();
  }

  /** Asks the server where it stands. certain: one it does not know will not come any more. */
  async function ask(certain = false): Promise<void> {
    const mine = id;
    if (mine === null || done() || controller.closed) return;
    if (!mayAsk()) return schedule();
    // A server before 0.31.0 ties it to its request.
    if (!askable()) return open ? schedule() : endUnknown();
    try {
      const op = await client.commissioningOperation(mine);
      if (id !== mine) return;
      told = true;
      unknown = lost = false;
      // The answer is no event: the pauses go on growing.
      const before = asks;
      controller.applyCommissioning(op);
      asks = before;
      followed();
    } catch (err) {
      if (id !== mine || done()) return;
      if (err instanceof ApiError && err.problem?.code === "not_found") {
        if (ended()) {
          why = false;
          return;
        }
        if (!open || told || certain) return endUnknown();
      } else if (!open) lost = true;
    }
    schedule();
  }

  /** The server showed the operation: it tells the end without the request. */
  function followed() {
    const mine = stop;
    if (askable()) place?.followed(() => mine.abort());
  }

  controller.onCommissioning((moved, gap) => {
    if (moved !== id) return;
    told = true;
    followed();
    asks = 0;
    // An event of one given up: it goes on after all.
    unknown = false;
    settle();
    if (gap || problemMissing()) void ask();
  });
  controller.onResync(() => {
    asks = 0;
    void ask();
  });
  controller.onReset(clear);

  /** Drops what is shown; one that still runs on the server does so. */
  function clear() {
    keep(null);
    id = null;
    onEnd = null;
    open = unknown = lost = cancelling = false;
    schedule();
  }

  return {
    /** The commissioning_id of the one shown, or null; also while the admin right is missing. */
    get id() { return id; },
    /** null without one. */
    get phase(): CommissionRunPhase | null {
      if (id === null || controller.adminDenied) return null;
      const p = progress()?.phase;
      return p === "succeeded" || p === "failed" ? p : unknown ? "unknown" : "running";
    },
    /** What the events and the operation told: the steps, the node, the warnings, the report. */
    get progress() { return progress(); },
    /** failed: the problem the request answered, once it is known; the progress's detail says the kind before. */
    get problem(): Problem | null { return progress()?.problem ?? null; },
    /** Whether cancel() can still end it; false before the server told so. */
    get cancellable() { return !ended() && !cancelling && askable() && progress()?.cancellable === true; },
    get cancelling() { return cancelling; },
    /** The request got no answer and the server cannot be asked at the moment; the commissioning goes on. */
    get lost() { return lost; },

    /**
     * Commissions a device; the code and the passcode are in the request
     * only. Resolves once the request is over, with the phase and the problem
     * as they are then: a request without an answer is no failure, the run
     * goes on and asks. tellEnd is called with the end, whoever shows the run by
     * then, and again when more is known: a failure's problem, or the real
     * end of one that was unknown. After clear() it is not called any more.
     */
    async start(req: Omit<CommissionRequest, "commissioning_id">, tellEnd?: (end: RunEnd) => void): Promise<void> {
      const before = controller.beginCommissioning();
      follow(before);
      onEnd = tellEnd ?? null;
      keep(before);
      open = true;
      const mine = (stop = new AbortController());
      const taken = (place = heldOf(controller).take());
      schedule();
      try {
        const node = await client.withSignal(mine.signal).commission({ ...req, commissioning_id: before });
        if (id !== before) return;
        open = false;
        controller.endCommissioning(before, { nodeIdHex: node.node.node_id_hex });
      } catch (err) {
        if (id !== before) return;
        open = false;
        // Closed for another request's sake: the operation goes on.
        if (mine.signal.aborted) return schedule();
        const problem = err instanceof ApiError ? err.problem : undefined;
        if (!problem) {
          // The way there broke, or something on it gave up.
          lost = true;
          return ask();
        }
        // conflict: the device is busy, or the network sent the request twice
        // and the server knows this one already.
        if (problem.code === "conflict" && askable()) {
          await ask(true);
          if (id !== before || ended() || !unknown) return;
        }
        controller.endCommissioning(before, { problem });
      } finally {
        taken.done();
        if (place === taken) place = null;
      }
    },

    /**
     * Asks the server to end it; how it ended comes as its answer. A refusal
     * is thrown: a conflict says that it can no longer be taken back.
     */
    async cancel(): Promise<void> {
      const mine = id;
      if (mine === null || cancelling || ended()) return;
      cancelling = true;
      try {
        await client.cancelCommissioning(mine);
      } catch (err) {
        if (id !== mine || ended()) return;
        cancelling = false;
        if (!(err instanceof ApiError && err.problem?.code === "not_found")) throw err;
      }
      // It is ending, or ended already.
      await ask(!open);
    },

    /** Picks up one a reload left and asks the server for it; false when there is none. */
    resume(): boolean {
      if (id !== null) return true;
      let r: Partial<RunRecord> | null = null;
      try {
        r = JSON.parse(sessionStorage.getItem(key) ?? "null") as Partial<RunRecord> | null;
      } catch {
        // Not readable: nothing to go on from.
      }
      if (typeof r?.operation !== "string" || typeof r.started !== "number" || !(Date.now() - r.started < FORGET_MS)) {
        keep(null);
        return false;
      }
      follow(r.operation);
      told = true;
      void ask();
      return true;
    },

    clear,
  };
}

export type CommissionRun = ReturnType<typeof createCommissionRun>;

const runs = new WeakMap<ControllerStore, CommissionRun>();

/** The commissioning of a controller; the same one on every visit of the page. */
export function commissionRunOf(client: FabricClient, controller: ControllerStore): CommissionRun {
  let run = runs.get(controller);
  if (!run) runs.set(controller, (run = createCommissionRun(client, controller)));
  return run;
}

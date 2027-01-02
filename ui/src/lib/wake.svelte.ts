// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The requests that wait for a sleeping device. The server refuses a request
// to one at once (node_asleep, 0.31.0); only when the user says so is it sent
// again, as an operation of the server that waits up to 15 minutes. There is
// one of these per context, not per page: leaving the page neither ends nor
// hides a wait.
import { untrack } from "svelte";
import { ApiError, type FabricClient, type WakeOperation } from "./api/client";
import { pauseBefore } from "./api/pause";
import { newOperationId, type ControllerStore } from "./controller-store.svelte";
import type { Translate } from "./i18n";
import { nodeName } from "./pages/controller/format";
import { isAsleep, problemText } from "./pages/problem";
import { inOrder, mayPass, repeat } from "./reads";

/** How long the server waits for the device (the parameter wake_operation of contract/openapi.yaml). */
const WAIT_S = 900;
/** How long an end is shown: as long as the server keeps it. */
const KEEP_MS = 900_000;
/** The pause between two reads of the list while a request runs that nothing here would tell the end of. */
const LIST_MS = [15_000];
/** How often a cancel is sent that got no answer. */
const CANCEL_TRIES = 3;

export type WakeKind = WakeOperation["kind"];

export interface WakeSubject {
  kind: WakeKind;
  /** The node's id as hex. */
  node: string;
  nodeName?: string;
  /** Names the request in the user's language ("Unlock"); never a value of it. */
  what: string;
}

/**
 * How a cancel ended. nothing_sent: nothing was sent and nothing will be.
 * already_sent: too late, the result follows. unknown: the server did not
 * say; an entry that still waits can be cancelled again.
 */
export type WakeCancel = "nothing_sent" | "already_sent" | "unknown";

export interface WakeOutcome {
  ok: boolean;
  /** Whether the device was asked; null when that is not known. */
  sent: boolean | null;
  /** The end in the user's language. */
  text: string;
}

export interface WakeEntry {
  /** Stays the same from the offer to the end. */
  readonly id: string;
  readonly subject: WakeSubject;
  /** Whether the request was made here, not read from the server's list. */
  readonly own: boolean;
  /** offered: refused, and the user is asked whether it shall wait. */
  readonly state: "offered" | "waiting" | "sent" | "ended";
  /** offered: what the server said, with the expected check-in. */
  readonly refusal?: string;
  /** waiting: the seconds until the server gives up. */
  readonly left: number | null;
  readonly outcome?: WakeOutcome;
  /** offered: sends the request again, to wait. */
  wait(): void;
  /** waiting: takes the request back. */
  cancel(): Promise<WakeCancel>;
  /** Turns an offer down, or drops an ended entry; nothing for one that runs. */
  dismiss(): void;
}

export interface Wake {
  /** In the order they came; empty while the admin right is missing. */
  readonly entries: readonly WakeEntry[];
  /** Whether a refused request is offered to wait: a notice is mounted and the server has capabilities.wake_operations. */
  readonly offers: boolean;
  /**
   * Sends request without an id. Where the device sleeps and offers is true,
   * the promise stays open while the user is asked and the request waits;
   * request is then called once more, with the id for the client's method.
   * It uses the client it is given: the caller's own may end with its page.
   */
  run<T>(subject: WakeSubject, request: (client: FabricClient, wakeOperation?: string) => Promise<T>): Promise<T>;
  /** Whether the notice reports what err is about, so the page has nothing to show. */
  told(err: unknown): boolean;
  /** Called by the notice while it is mounted; returns the unmount. */
  mount(): () => void;
}

export interface WakeDeps {
  client: FabricClient;
  controller: ControllerStore;
  t: Translate;
}

interface Waiting {
  id: string;
  subject: WakeSubject;
  own: boolean;
  state: WakeEntry["state"];
  refusal?: string;
  /** When the server gives up, by performance.now(): a clock nobody sets. */
  until: number | null;
  outcome?: WakeOutcome;
  /** offered: answers the question whether it shall wait. */
  choose?: (wait: boolean) => void;
  /** The request is open here: it is going to tell the end. Aborts it. */
  held?: AbortController;
  /** Why it failed, from its last event; the operation itself does not say it. */
  detail?: string;
}

const runs = (w: Waiting) => w.state === "waiting" || w.state === "sent";
/** Nothing more is to learn about it. */
const settled = (w: Waiting) => w.state === "ended" && w.outcome?.sent !== null;
const sameNode = (a: string, b: string) => a.toLowerCase().padStart(16, "0") === b.toLowerCase().padStart(16, "0");

/** The problems that only a request answers that was not sent, each in its own words. */
const UNSENT: Partial<Record<string, string>> = {
  wake_cancelled: "wake.nothing_sent",
  wake_node_busy: "wake.busy",
  wake_too_many_operations: "wake.too_many",
};

export function createWake({ client, controller, t }: WakeDeps): Wake {
  let all = $state.raw<Waiting[]>([]);
  let now = $state(performance.now());
  let mounted = $state(0);
  const offers = $derived(mounted > 0 && controller.status?.capabilities.wake_operations === true && controller.isAdmin);

  const told = new WeakSet<object>();
  // Dropped here; the server's list may still have them.
  let dropped = new Set<string>();
  const ends = new Map<string, ReturnType<typeof setTimeout>>();
  let clock: ReturnType<typeof setInterval> | null = null;

  const find = (id: string) => all.find((w) => w.id === id);

  function set(next: Waiting[]) {
    all = next;
    now = performance.now();
    const counting = all.some((w) => w.until !== null && w.until > now);
    if (counting) clock ??= setInterval(() => set(all), 1000);
    else if (clock) {
      clearInterval(clock);
      clock = null;
    }
  }
  const change = (id: string, to: Partial<Waiting>) => set(all.map((w) => (w.id === id ? { ...w, ...to } : w)));
  /** Shows w last, in place of one with its id. */
  const add = (w: Waiting) => set([...all.filter((x) => x.id !== w.id), w]);

  function drop(id: string) {
    clearTimeout(ends.get(id));
    ends.delete(id);
    dropped.add(id);
    set(all.filter((w) => w.id !== id));
  }

  /** Shows how id ended; what is known already stays. */
  function end(id: string, outcome: WakeOutcome, keep = KEEP_MS) {
    const w = find(id);
    if (!w || settled(w)) return;
    change(id, { state: "ended", outcome, until: null, choose: undefined });
    clearTimeout(ends.get(id));
    ends.set(id, setTimeout(() => drop(id), keep));
  }

  const say = (ok: boolean, sent: boolean | null, key: string, vars?: Record<string, string>): WakeOutcome => ({ ok, sent, text: t(key, vars) });
  const answered = (status = 0) => (status === 0 ? say(true, true, "wake.succeeded") : say(false, true, "wake.rejected", { status: `0x${status.toString(16).toUpperCase().padStart(2, "0")}` }));
  function failed(sent: boolean | null, code: string | undefined, reason: string, detail?: string): WakeOutcome {
    // The device may be asleep again when it is asked: then it was sent.
    const unsent = detail === "unattended" ? "wake.unattended" : code === "node_asleep" ? "wake.expired" : undefined;
    const own = sent ? undefined : (UNSENT[code ?? ""] ?? (sent === false ? unsent : undefined));
    if (own) return say(false, false, own);
    return say(false, sent, sent === false ? "wake.failed_unsent" : "wake.failed", { reason });
  }

  const reads = inOrder();
  // The server's list tells of the requests no one here waits for: lost,
  // begun elsewhere, or before a reload.
  const list = repeat(async () => {
    if (!offers || controller.closed) return true;
    const unheld = all.filter((w) => runs(w) && !w.held).map((w) => w.id);
    const turn = reads.next();
    let ops: WakeOperation[];
    try {
      ops = (await client.listWakeOperations()).operations;
    } catch (err) {
      return !mayPass(err);
    }
    if (turn.take()) merge(ops, unheld);
    return !all.some((w) => runs(w) && !w.held);
  }, LIST_MS);

  function merge(ops: WakeOperation[], unheld: string[]) {
    const listed = new Set(ops.map((op) => op.wake_operation));
    dropped = new Set([...dropped].filter((id) => listed.has(id)));
    for (const op of [...ops].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))) {
      if (!dropped.has(op.wake_operation)) apply(op);
    }
    for (const id of unheld) if (!listed.has(id)) end(id, say(false, null, "wake.unknown"));
  }

  function apply(op: WakeOperation) {
    const id = op.wake_operation;
    const before = find(id);
    if (before && settled(before)) return;
    if (!before) {
      const vars = { endpoint: op.endpoint ?? "", cluster: op.cluster_hex ?? "", member: op.member_hex ?? "" };
      add({ id, subject: { kind: op.kind, node: op.node_id_hex, what: t(`wake.kind.${op.kind}`, vars) }, own: false, state: "waiting", until: null });
    }
    if (op.phase === "started") {
      clearTimeout(ends.get(id));
      change(id, { state: op.sent ? "sent" : "waiting", outcome: undefined, until: op.left_seconds === undefined ? null : performance.now() + op.left_seconds * 1000 });
      return;
    }
    // An age by the server's clock, where that and ours agree.
    const age = Date.now() - Date.parse(op.ended_at ?? "");
    const keep = age > 0 && age < KEEP_MS ? KEEP_MS - age : KEEP_MS;
    end(id, op.phase === "succeeded" ? answered(op.im_status) : failed(op.sent, op.problem?.code, op.problem?.title ?? "", before?.detail), keep);
  }

  /** The request that waits; its answer is the page's, its end the notice's. */
  async function held<T>(subject: WakeSubject, id: string, request: (client: FabricClient, wakeOperation?: string) => Promise<T>): Promise<T> {
    const stop = new AbortController();
    change(id, { held: stop });
    try {
      const answer = await request(client.withSignal(stop.signal), id);
      change(id, { held: undefined });
      end(id, answered(statusOf(subject.kind, answer)));
      return answer;
    } catch (err) {
      change(id, { held: undefined });
      if (typeof err === "object" && err !== null) told.add(err);
      const code = err instanceof ApiError ? err.problem?.code : undefined;
      // Without a problem it is a lost connection or a proxy's page; a
      // conflict says that the server knows the id already.
      if (code && code !== "conflict") end(id, failed(find(id)?.state === "sent" ? true : null, code, problemText(t, err)));
      const w = find(id);
      if (w && !settled(w)) void list.now();
      throw err;
    }
  }

  async function cancel(id: string): Promise<WakeCancel> {
    for (let i = 0; i < CANCEL_TRIES; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, pauseBefore(i - 1)));
      const w = find(id);
      if (!w) return "unknown";
      if (w.state === "sent") return "already_sent";
      if (w.state === "ended") return w.outcome?.sent === false ? "nothing_sent" : w.outcome?.sent ? "already_sent" : "unknown";
      try {
        await client.cancelWakeOperation(id);
        end(id, say(false, false, "wake.nothing_sent"));
        w.held?.abort();
        return "nothing_sent";
      } catch (err) {
        const code = err instanceof ApiError ? err.problem?.code : undefined;
        const at = find(id);
        if (code === "conflict") {
          if (at && runs(at)) change(id, { state: "sent", until: null });
          return "already_sent";
        }
        if (code === "not_found") {
          // While its request is open it may be on its way still.
          if (!at?.held) {
            end(id, say(false, null, "wake.unknown"));
            return "unknown";
          }
        } else if (!mayPass(err)) return "unknown";
      }
    }
    return "unknown";
  }

  controller.onWakeProgress((ev) => {
    const id = ev.wake_operation;
    if (!id || !offers || dropped.has(id)) return;
    const w = find(id);
    if (w && settled(w)) return;
    if (w && ev.detail) change(id, { detail: ev.detail });
    if (w && runs(w) && ev.phase === "started") {
      change(id, { state: ev.sent ? "sent" : "waiting", until: ev.sent ? null : ev.left_seconds === undefined ? w.until : performance.now() + ev.left_seconds * 1000 });
    } else if (!w?.held) void list.now();
  });
  controller.onResync(() => void list.now());
  controller.onReset(() => {
    list.stop();
    reads.drop();
    for (const timer of ends.values()) clearTimeout(timer);
    ends.clear();
    const before = all;
    dropped = new Set();
    set([]);
    for (const w of before) {
      w.choose?.(false);
      w.held?.abort();
    }
  });

  const entries = $derived(
    controller.adminDenied
      ? []
      : all.map((w): WakeEntry => {
          const node = controller.nodes.find((n) => sameNode(n.node_id_hex, w.subject.node));
          return {
            id: w.id,
            subject: w.subject.nodeName || !node ? w.subject : { ...w.subject, nodeName: nodeName(node) },
            own: w.own,
            state: w.state,
            refusal: w.refusal,
            left: w.until === null ? null : Math.max(0, Math.ceil((w.until - now) / 1000)),
            outcome: w.outcome,
            wait: () => find(w.id)?.choose?.(true),
            cancel: () => cancel(w.id),
            dismiss() {
              const at = find(w.id);
              if (!at || runs(at)) return;
              at.choose?.(false);
              drop(w.id);
            },
          };
        }),
  );

  return {
    get entries() {
      return entries;
    },
    get offers() {
      return offers;
    },
    async run(subject, request) {
      try {
        return await request(client);
      } catch (err) {
        if (!offers || !isAsleep(err)) throw err;
        const others = all.filter((w) => sameNode(w.subject.node, subject.node));
        if (others.some(runs)) {
          told.add(err);
          const id = `busy-${subject.node}`;
          add({ id, subject, own: true, state: "waiting", until: null });
          end(id, say(false, false, "wake.busy"));
          throw err;
        }
        for (const w of others.filter((w) => w.state === "offered")) {
          w.choose?.(false);
          drop(w.id);
        }
        const id = newOperationId();
        const yes = await new Promise<boolean>((choose) => add({ id, subject, own: true, state: "offered", refusal: problemText(t, err), until: null, choose }));
        if (!yes || !find(id)) {
          told.add(err);
          throw err;
        }
        change(id, { state: "waiting", refusal: undefined, choose: undefined, until: performance.now() + WAIT_S * 1000 });
        return held(subject, id, request);
      }
    },
    told: (err) => typeof err === "object" && err !== null && told.has(err),
    mount() {
      // Not the mounting effect's own dependency.
      untrack(() => mounted++);
      // What waited before this page was loaded, or while nobody was signed in.
      const stop = $effect.root(() => {
        $effect(() => {
          if (offers) untrack(() => void list.now());
        });
      });
      let over = false;
      return () => {
        if (over) return;
        over = true;
        stop();
        untrack(() => mounted--);
      };
    },
  };
}

/** The interaction status a request's 200 carries; undefined for one without. */
function statusOf(kind: WakeKind, answer: unknown): number | undefined {
  if (kind !== "invoke" && kind !== "write" && kind !== "acl" && kind !== "bindings") return undefined;
  const status = (answer as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" ? status : undefined;
}

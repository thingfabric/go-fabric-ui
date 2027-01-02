// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Requests to a device that sleeps between its check-ins. The server refuses
// them at once (node_asleep, 0.31.0). The user may then have one wait for the
// device: in sight, with the time left and a cancel, and no longer than the
// page is open. So nothing reaches a device long after it was asked for.
import { onDestroy } from "svelte";
import { isNoAnswer, type FabricClient } from "../../api/client";
import { useFabricUI } from "../../context";
import { isAsleep, problemText } from "../problem";

/** How long a request waits for the device: the most the contract allows. */
export const WAKE_SECONDS = 900;

export interface Waiting {
  readonly id: number;
  /** read: it asks the device only; send: it changes it. */
  readonly kind: "read" | "send";
  /** Which device, where the page shows several. */
  readonly name?: string;
  /** What the server said, with the expected check-in. */
  readonly refusal: string;
  /** The seconds left while it waits; null while the user is asked. */
  readonly left: number | null;
  /** Has the request wait for the device. */
  wait(): void;
  /** Ends the wait, or turns the offer down. */
  drop(): void;
}

/** Runs request; where the device sleeps, `waiting` offers to wait and the promise stays open until that ended. */
export interface Wake {
  readonly waiting: readonly Waiting[];
  run<T>(kind: Waiting["kind"], request: (client: FabricClient, waitSeconds?: number) => Promise<T>, name?: string): Promise<T>;
  /** Whether the user ended the wait err came from, and was told: it is no failure to report. */
  told(err: unknown): boolean;
}

/** Call it while the component is set up: its end ends every wait. */
export function createWake(): Wake {
  const { t, toast, client } = useFabricUI();
  type Entry = Pick<Waiting, "id" | "kind" | "name" | "refusal" | "wait" | "drop"> & { until: number | null };
  let entries = $state.raw<Entry[]>([]);
  let now = $state(Date.now());
  let ids = 0;
  const ended = new WeakSet<object>();
  let gone = false;

  const ticking = $derived(entries.some((e) => e.until !== null));
  $effect(() => {
    if (!ticking) return;
    const clock = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(clock);
  });

  /** Shows e until act is over. */
  async function shown<T>(e: Omit<Entry, "id">, act: () => Promise<T>): Promise<T> {
    const id = ++ids;
    entries = [...entries, { ...e, id }];
    try {
      return await act();
    } finally {
      entries = entries.filter((x) => x.id !== id);
    }
  }

  async function run<T>(kind: Waiting["kind"], request: (client: FabricClient, waitSeconds?: number) => Promise<T>, name?: string): Promise<T> {
    let attempt = () => request(client);
    for (;;) {
      let asleep: unknown;
      try {
        return await attempt();
      } catch (err) {
        if (!isAsleep(err) || ended.has(err) || gone) throw err;
        asleep = err;
      }
      let choose: (wait: boolean) => void = () => {};
      const choice = new Promise<boolean>((resolve) => (choose = resolve));
      const offer = { kind, name, refusal: problemText(t, asleep), until: null, wait: () => choose(true), drop: () => choose(false) };
      if (!(await shown(offer, () => choice))) {
        ended.add(asleep as object);
        throw asleep;
      }
      attempt = () => waited(kind, request, name, asleep);
    }
  }

  async function waited<T>(kind: Waiting["kind"], request: (client: FabricClient, waitSeconds?: number) => Promise<T>, name: string | undefined, asleep: unknown): Promise<T> {
    const stop = new AbortController();
    now = Date.now();
    try {
      return await shown({ kind, name, refusal: "", until: now + WAKE_SECONDS * 1000, wait: () => {}, drop: () => stop.abort() }, () => request(client.withSignal(stop.signal), WAKE_SECONDS));
    } catch (err) {
      if (!stop.signal.aborted || !isNoAnswer(err)) throw err;
      if (!gone && kind === "send") toast.info(t("controller.asleep.cancelled"));
      ended.add(asleep as object);
      throw asleep;
    }
  }

  onDestroy(() => {
    gone = true;
    for (const e of entries) e.drop();
  });

  return {
    get waiting() {
      return entries.map(({ until, ...e }) => ({ ...e, left: until === null ? null : Math.max(0, Math.ceil((until - now) / 1000)) }));
    },
    run,
    told: (err) => typeof err === "object" && err !== null && ended.has(err),
  };
}

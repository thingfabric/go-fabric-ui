// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// How a store follows its channel: whether what it shows is live, its reads
// on a connection that was lost, and the right it lost for a moment.
import { isNoAnswer, type FabricClient } from "./api/client";
import { SLOW_MS } from "./api/pause";
import type { StreamState } from "./api/stream";
import { pageHidden, repeat, type Repeat } from "./reads";

export { pageHidden } from "./reads";

/**
 * Whether what a store shows is live. unknown: its channel does not say, or
 * none is open. open: connected, and what was missed is read again. lost:
 * what is shown is as of asOf, the last sign of life (ms since the epoch;
 * null when there was none).
 */
export type LiveState = { state: "unknown" | "connecting" | "open" | "lost"; asOf: number | null };

/** The live state of a store from its channel's state and its own reads. */
export function createLive() {
  let live = $state.raw<LiveState>({ state: "unknown", asOf: null });
  let channel: StreamState["state"] | null = null;
  // Something was missed that no read has made up for. Each gap has its
  // number: a read from before the last one does not.
  let behind = false;
  let gap = 0;
  // The last sign of life before the gap.
  let asOf: number | null = null;

  function set(state: LiveState["state"]) {
    const at = state === "lost" ? asOf : null;
    if (live.state !== state || live.asOf !== at) live = { state, asOf: at };
  }
  function publish() {
    if (channel === null) set("unknown");
    else if (channel === "lost") set("lost");
    else if (channel === "open" && !behind) set("open");
    else if (live.state !== "lost") set("connecting");
  }

  return {
    get state() {
      return live;
    },
    /** What the channel says. resyncs: every open of it after the first is followed by a resync. */
    channel(s: StreamState, resyncs: boolean) {
      if (s.state !== "open" && channel !== "lost") asOf = s.lastAlive;
      if (s.state !== "open" && resyncs && channel === "open") {
        behind = true;
        gap++;
      }
      channel = s.state;
      publish();
    },
    /** Events may have been missed; the returned function takes whether what they moved was read. */
    missed(): (read: boolean) => void {
      const mine = ++gap;
      if (!behind && channel === "open") asOf = Date.now();
      behind = true;
      publish();
      return (read) => {
        if (mine !== gap) return;
        if (read) behind = false;
        else if (channel !== null) set("lost");
        publish();
      };
    },
    /** The channel was closed here. */
    closed() {
      channel = null;
      behind = false;
      gap++;
      publish();
    },
  };
}

/** Why a read was ended that is to be asked for again. */
const RENEWED = new Error("asked again");

/**
 * The store's reads, which stop() ends, and which renew() ends on a dead connection and asks for
 * again on a new one: their answers would come at their limit only.
 */
export function createReader(client: FabricClient) {
  let ctrl = new AbortController();
  function end(why?: unknown) {
    const old = ctrl;
    ctrl = new AbortController();
    old.abort(why);
  }
  return {
    async read<T>(ask: (c: FabricClient) => Promise<T>): Promise<T> {
      for (;;) {
        const { signal } = ctrl;
        try {
          return await ask(client.withSignal(signal));
        } catch (err) {
          if (signal.reason !== RENEWED || !isNoAnswer(err) || err.reason !== "aborted") throw err;
        }
      }
    },
    renew: () => end(RENEWED),
    stop: () => end(),
  };
}

/**
 * The waits before a store that was refused asks for its right again: a host
 * may lack it for some minutes after its start, and a user for good.
 */
export const ASK_AGAIN_MS: readonly number[] = [5000, 10000, 30000, 30000, 30000, 30000, 30000, 30000, SLOW_MS];

/** Repeats run after these waits, at once and from the first wait again when the page is shown or the network is back. */
export function askingAgain(run: () => Promise<boolean>): Repeat {
  let gen = 0;
  const again = repeat(async () => {
    const mine = gen;
    const done = await run();
    if (done && mine === gen) listen(false);
    return done;
  }, ASK_AGAIN_MS);
  const wake = () => {
    if (pageHidden()) return;
    gen++;
    void again.now();
  };
  function listen(on: boolean) {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const to = on ? "addEventListener" : "removeEventListener";
    document[to]("visibilitychange", wake);
    window[to]("online", wake);
  }
  return {
    now() {
      gen++;
      listen(true);
      return again.now();
    },
    later() {
      listen(true);
      again.later();
    },
    stop() {
      gen++;
      listen(false);
      again.stop();
    },
  };
}

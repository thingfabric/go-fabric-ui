// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// How a store follows its channel: whether what it shows is live, its reads
// on a connection that was lost, and the right it lost for a moment.
import { isNoAnswer, type FabricClient } from "./api/client";
import type { StreamState } from "./api/stream";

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

/**
 * The store's reads, which renew() ends on a dead connection and asks for
 * again on a new one: their answers would come at their limit only.
 */
export function createReader(client: FabricClient) {
  let ctrl = new AbortController();
  return {
    async read<T>(ask: (c: FabricClient) => Promise<T>): Promise<T> {
      for (;;) {
        const { signal } = ctrl;
        try {
          return await ask(client.withSignal(signal));
        } catch (err) {
          if (!signal.aborted || !isNoAnswer(err) || err.reason !== "aborted") throw err;
        }
      }
    },
    renew() {
      const old = ctrl;
      ctrl = new AbortController();
      old.abort();
    },
  };
}

/** The waits before a store that was refused asks for its right again: a host may lack it for a moment after its start. */
export const ASK_AGAIN_MS = [5000, 10000, 30000];

/** Whether nobody looks at the page. */
export const pageHidden = () => typeof document !== "undefined" && document.hidden;

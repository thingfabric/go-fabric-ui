// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The requests that stay open for minutes: each keeps one of the connections
// a browser has for an origin over HTTP/1.1 — six in Chromium, which the event
// streams share. With none left nothing else is sent, a cancel included.
import type { ControllerStore } from "./controller-store.svelte";

/** With the three streams (node, controller, log) this leaves one connection for everything else. */
const MOST = 2;

/** One open request's place. */
export interface Place {
  /**
   * The server showed the request's operation, which tells its end without
   * the request: from now on release may be called, once, to close it.
   */
  followed(release: () => void): void;
  /** The request is over. */
  done(): void;
}

export interface Held {
  /** Whether one more may be opened: a place is free, or a request with one can be closed. */
  readonly room: boolean;
  /** Takes a place. Over the limit the oldest request that can be is closed, at once or as soon as one can be. */
  take(): Place;
}

function createHeld(): Held {
  interface Taken {
    release?: () => void;
  }
  let taken: Taken[] = [];

  function settle() {
    while (taken.length > MOST) {
      const oldest = taken.find((p) => p.release);
      if (!oldest) return;
      taken = taken.filter((p) => p !== oldest);
      oldest.release?.();
    }
  }

  return {
    get room() {
      return taken.length < MOST || taken.some((p) => p.release);
    },
    take() {
      const mine: Taken = {};
      taken.push(mine);
      settle();
      return {
        followed(release) {
          mine.release ??= release;
          settle();
        },
        done() {
          taken = taken.filter((p) => p !== mine);
        },
      };
    },
  };
}

const all = new WeakMap<ControllerStore, Held>();

/** The places of a context, by its controller store. */
export function heldOf(controller: ControllerStore): Held {
  let held = all.get(controller);
  if (!held) all.set(controller, (held = createHeld()));
  return held;
}

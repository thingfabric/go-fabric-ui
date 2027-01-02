// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// What the stores' reads share: which answer counts, and a read that failed
// asked for again.
import { ApiError } from "./api/client";
import { pauseBefore } from "./api/pause";

/** One of several reads of the same thing. */
export interface Turn {
  /** Takes the answer: false when a newer read has answered already, or drop() came between. */
  take(): boolean;
  /** Whether no newer read was asked for. */
  readonly newest: boolean;
}

/**
 * Numbers the reads of one thing. An answer counts unless a newer one is
 * there already: dropping it because a newer read is merely on its way
 * would show nothing at all while reads keep coming.
 */
export function inOrder(): { next(): Turn; drop(): void } {
  let asked = 0;
  let taken = 0;
  return {
    next() {
      const mine = ++asked;
      return {
        take() {
          if (mine <= taken) return false;
          taken = mine;
          return true;
        },
        get newest() {
          return mine === asked;
        },
      };
    },
    /** The reads on their way count no more. */
    drop() {
      taken = ++asked;
    },
  };
}

/**
 * Whether a failed read may succeed when asked again: no answer, a proxy's
 * page or a server's failure. A problem the server answers a request with
 * (4xx, 501) is its answer.
 */
export function mayPass(err: unknown): boolean {
  if (!(err instanceof ApiError) || !err.problem) return true;
  return err.status >= 500 && err.status !== 501;
}

/** Whether nobody looks at the page. */
export const pageHidden = () => typeof document !== "undefined" && document.hidden;

export interface Repeat {
  /** Runs now, and again after growing pauses for as long as run answers false. Resolves after the first run. */
  now(): Promise<void>;
  /** As now, the first run after the first pause; nothing when one is due or running already. */
  later(): void;
  stop(): void;
}

/**
 * Repeats run until it answers true. It rests while nobody looks at the
 * page, but for the run now() asks for. A run that throws ends it.
 */
export function repeat(run: () => Promise<boolean>, pauses?: readonly number[]): Repeat {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  // Moves with every start and stop: a run from before it starts nothing.
  let gen = 0;
  let active = false;

  function stop() {
    gen++;
    active = false;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function wait() {
    timer = setTimeout(() => void once(), pauseBefore(attempt++, pauses));
  }
  async function once() {
    timer = null;
    const mine = gen;
    let done = false;
    try {
      done = attempt > 0 && pageHidden() ? false : await run();
    } catch (err) {
      console.error(err);
      done = true;
    }
    if (mine !== gen) return;
    if (done) active = false;
    else wait();
  }

  return {
    now() {
      stop();
      active = true;
      attempt = 0;
      return once();
    },
    later() {
      if (active) return;
      active = true;
      attempt = 0;
      wait();
    },
    stop,
  };
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Reloads that events ask for. Events come without a pause in a large
// installation: a timer each event starts anew would never fire, and a
// read per event would overtake the one before it.

export interface Pace {
  /** Something moved: run soon, and once more when a run is on its way already. */
  moved(): void;
  /** Forgets what moved; the answer of a run on its way still counts, and moved() starts again. */
  stop(): void;
}

/** How long the first event after a quiet time waits for the rest of its burst. */
const SETTLE_MS = 250;

/**
 * Calls run at most once every `every` ms (start to start) and never while
 * it still runs. The first moved() after a quiet time waits `settle` ms, so
 * a burst is one run; later ones do not postpone it. What moved while run
 * was on its way is run for once more. run shows its failures itself; one
 * that rejects counts as ended, and its error goes to the console.
 */
export function pace(every: number, run: () => unknown, settle = Math.min(every, SETTLE_MS)): Pace {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let due = false;
  // Moves on stop(): a run from before it starts nothing.
  let gen = 0;

  function start() {
    due = false;
    running = true;
    const mine = gen;
    timer = setTimeout(rested, every);
    void (async () => {
      try {
        await run();
      } catch (err) {
        console.error(err);
      }
      if (mine !== gen) return;
      running = false;
      next();
    })();
  }
  function rested() {
    timer = null;
    next();
  }
  function next() {
    if (due && !running && timer === null) start();
  }

  return {
    moved() {
      if (due) return;
      due = true;
      if (!running && timer === null) timer = setTimeout(rested, settle);
    },
    stop() {
      gen++;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      running = due = false;
    },
  };
}

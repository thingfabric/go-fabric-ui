// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// What moves a page that is open: the stores' epochs and the time. Call
// both while the component is set up; they end with it.
import { onDestroy, untrack } from "svelte";
import { pace } from "../pace";

/** How often an epoch makes a page read again. */
const READ_MS = 1000;

/**
 * Reads again when epoch moves: at once after a quiet time, at most once a
 * second, never two reads at a time. `of` names what the epoch is about;
 * when that changes, the page reads by itself and nothing is due.
 */
export function followEpoch(epoch: () => unknown, read: () => unknown, of: () => unknown = () => undefined): void {
  // The store waited for the burst already.
  const reading = pace(READ_MS, read, 0);
  let seen = untrack(epoch);
  let about = untrack(of);
  $effect(() => {
    const now = epoch();
    const subject = of();
    if (subject !== about) {
      about = subject;
      seen = now;
      reading.stop();
    } else if (now !== seen) {
      seen = now;
      reading.moved();
    }
  });
  onDestroy(reading.stop);
}

const MINUTE_MS = 60_000;

/**
 * The time in steps of a minute, for values that age while the page is
 * open. each runs with every step while the page is visible, and when it
 * becomes visible after one it missed.
 */
export function minutes(each?: () => unknown): { now: number } {
  let now = $state(Date.now());
  let missed = false;
  function step() {
    now = Date.now();
    missed = document.visibilityState === "hidden";
    if (!missed) each?.();
  }
  $effect(() => {
    const timer = setInterval(step, MINUTE_MS);
    const shown = () => {
      if (missed && document.visibilityState !== "hidden") step();
    };
    document.addEventListener("visibilitychange", shown);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
    };
  });
  return {
    get now() {
      return now;
    },
    /** A value read now counts from now, not from the last step. */
    set now(ms) {
      now = ms;
    },
  };
}

/** Whole seconds from since to now; 0 when the clock went back. */
export const elapsed = (since: number, now: number) => Math.max(0, Math.floor((now - since) / 1000));


/** next, or held when both read the same, so that what is drawn from it stays. */
export function unlessSame<T>(held: T, next: T): T {
  return JSON.stringify(held) === JSON.stringify(next) ? held : next;
}

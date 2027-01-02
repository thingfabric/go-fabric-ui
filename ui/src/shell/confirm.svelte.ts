// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The shell's confirm dialog state: one question at a time, answered by
// ConfirmDialog.svelte. A confirmation within GUARD_MS of a question
// being shown is ignored: the second click of a double click would
// otherwise answer the second step of a two-step confirmation, shown
// where the first one's button was. A question whose page is gone
// (ConfirmOptions.signal) is answered no and closes.
import type { Confirm, ConfirmOptions } from "../lib/context";

/** How long after a question is shown its confirmation is ignored. */
export const GUARD_MS = 500;

export function createConfirm(now: () => number = () => Date.now()) {
  let current = $state<(ConfirmOptions & { resolve: (ok: boolean | string) => void }) | null>(null);
  let shownAt = 0;
  // Counts the questions, so an old one's page closes no later question.
  let asked = 0;
  const ask: Confirm = (opts) =>
    new Promise<boolean | string>((resolve) => {
      if (opts.signal?.aborted) return resolve(false);
      current?.resolve(false);
      shownAt = now();
      current = { ...opts, resolve };
      const mine = ++asked;
      opts.signal?.addEventListener("abort", () => mine === asked && answer(false), { once: true });
    });
  /** ok: the text typed where the question wants one. */
  function answer(ok: boolean | string) {
    if (ok !== false && now() - shownAt < GUARD_MS) return;
    current?.resolve(ok);
    current = null;
  }
  return {
    get current() {
      return current;
    },
    ask,
    answer,
  };
}

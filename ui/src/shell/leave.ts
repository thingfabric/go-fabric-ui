// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Leaving a page with unsaved input by the address: the browser has moved
// already when it says so (hashchange), so a no has to move it back. Every
// entry of the history carries its number, which tells how far that is, for
// back, forward and a link alike; setting the address again would add an
// entry, and "back" would then ask at the same place for ever.

interface LeaveDeps {
  /** Whether input is lost when the page at `from` gives way to the one at `to`. */
  loses(from: string, to: string): boolean;
  /** Asks; a question asked while one is open answers that one with no. */
  ask(): Promise<boolean>;
  /** Takes the open question back. */
  withdraw(): void;
  /** Drops the input of the page at `from`. */
  discard(from: string): void;
  /** Shows the page at `to`. */
  show(to: string): void;
  /** The user stays. */
  stayed(): void;
}

/** The hashchange handler of the shell; it starts at the present address. */
export function createLeave(deps: LeaveDeps): () => void {
  const numberOf = (): unknown => (history.state as { fui?: unknown } | null)?.fui;
  const number = (n: number) => history.replaceState({ ...(history.state as object | null), fui: n }, "");

  const first = numberOf();
  // Where the browser stands, and the page that is shown.
  let position = typeof first === "number" ? first : 0;
  if (typeof first !== "number") number(position);
  let shown = { hash: location.hash, position };
  // The question that is open, by its number; null without one.
  let open: number | null = null;
  let asked = 0;

  function show() {
    shown = { hash: location.hash, position };
    deps.show(shown.hash);
  }

  async function ask() {
    const mine = (open = ++asked);
    const go = await deps.ask();
    // The address moved on meanwhile, which answered this question.
    if (mine !== open) return;
    open = null;
    if (go) {
      deps.discard(shown.hash);
      show();
      return;
    }
    deps.stayed();
    if (position !== shown.position) history.go(shown.position - position);
  }

  return () => {
    const n = numberOf();
    if (typeof n === "number") position = n;
    else number(++position);
    if (location.hash === shown.hash) {
      // Back at the page that is shown: after a no, or by the user while asked.
      shown.position = position;
      if (open !== null) {
        open = null;
        deps.withdraw();
        deps.stayed();
      }
    } else if (deps.loses(shown.hash, location.hash)) void ask();
    else {
      if (open !== null) {
        open = null;
        deps.withdraw();
      }
      show();
    }
  };
}

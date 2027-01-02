// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The codes of windows that opened after their tab was left: the answer that
// carries them comes once. They are in memory only, for the next visit.
import type { NodeWindow } from "../../../api/client";
import type { ControllerStore } from "../../../controller-store.svelte";

type Held = { win: NodeWindow; until: number };
const held = new WeakMap<ControllerStore, Map<string, Held>>();

/** Where the codes of a controller's nodes go, by node id; a sign-out forgets them, and those still to come. */
export function windowCodesOf(controller: ControllerStore): { keep(node: string, win: NodeWindow): void; take(node: string): Held | null } {
  if (!held.has(controller)) {
    held.set(controller, new Map());
    controller.onReset(() => held.set(controller, new Map()));
  }
  const codes = held.get(controller)!;
  return {
    keep: (node, win) => void codes.set(node, { win, until: Date.now() + win.timeout_seconds * 1000 }),
    take(node) {
      const at = codes.get(node);
      codes.delete(node);
      return at && at.until > Date.now() ? at : null;
    },
  };
}

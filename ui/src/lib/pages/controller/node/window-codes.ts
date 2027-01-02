// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The codes of windows that opened after their tab was left: the answer that
// carries them comes once. They are in memory only, for the next visit.
import type { NodeWindow } from "../../../api/client";
import type { ControllerStore } from "../../../controller-store.svelte";

type Held = { win: NodeWindow; until: number; timer: ReturnType<typeof setTimeout> };
const held = new WeakMap<ControllerStore, Map<string, Held>>();

/**
 * Where the codes of a controller's nodes go, by node id, until they are taken
 * or the window's time is up; a sign-out forgets them, and those still to come.
 */
export function windowCodesOf(controller: ControllerStore): { keep(node: string, win: NodeWindow): void; take(node: string): Held | null } {
  if (!held.has(controller)) {
    held.set(controller, new Map());
    controller.onReset(() => {
      for (const at of held.get(controller)!.values()) clearTimeout(at.timer);
      held.set(controller, new Map());
    });
  }
  const codes = held.get(controller)!;
  function take(node: string) {
    const at = codes.get(node);
    clearTimeout(at?.timer);
    codes.delete(node);
    return at && at.until > Date.now() ? at : null;
  }
  return {
    take,
    keep(node, win) {
      // Signed out meanwhile: nobody will take them.
      if (held.get(controller) !== codes) return;
      take(node);
      const ms = win.timeout_seconds * 1000;
      codes.set(node, { win, until: Date.now() + ms, timer: setTimeout(() => codes.delete(node), ms) });
    },
  };
}

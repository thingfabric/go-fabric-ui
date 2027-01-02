// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The codes of the windows opened here, whatever tab is shown when they come.
// They are in memory only.
import { SvelteMap } from "svelte/reactivity";
import type { NodeWindow } from "../../../api/client";
import type { ControllerStore } from "../../../controller-store.svelte";

export interface OpenWindow {
  readonly win: NodeWindow;
  /** When its time is up, by Date.now(). */
  readonly until: number;
}

export interface WindowCodes {
  /** The window of a node that is open, or that ran out since; reactive. */
  of(node: string): OpenWindow | "expired" | undefined;
  /** Call it before the request; what it returns takes the answer, unless the user signed out meanwhile. */
  opening(node: string): (win: NodeWindow) => void;
  /** The window was closed. */
  close(node: string): void;
}

const made = new WeakMap<ControllerStore, WindowCodes>();

/** The one owner of a controller's codes; they go with the window's time, a close and a sign-out. */
export function windowCodesOf(controller: ControllerStore): WindowCodes {
  const held = made.get(controller);
  if (held) return held;
  const windows = new SvelteMap<string, OpenWindow | "expired">();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let signedIn = {};
  function close(node: string) {
    clearTimeout(timers.get(node));
    timers.delete(node);
    windows.delete(node);
  }
  controller.onReset(() => {
    signedIn = {};
    for (const node of [...windows.keys()]) close(node);
  });
  const codes: WindowCodes = {
    of: (node) => windows.get(node),
    close,
    opening(node) {
      const by = signedIn;
      return (win) => {
        if (by !== signedIn) return;
        close(node);
        const ms = win.timeout_seconds * 1000;
        windows.set(node, { win, until: Date.now() + ms });
        timers.set(
          node,
          setTimeout(() => {
            timers.delete(node);
            windows.set(node, "expired");
          }, ms),
        );
      };
    },
  };
  made.set(controller, codes);
  return codes;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The requests that wait for a sleeping device. The server refuses a request
// to one at once (node_asleep, 0.31.0); only when the user says so is it sent
// again, as an operation of the server that waits up to 15 minutes. There is
// one of these per context, not per page: leaving the page neither ends nor
// hides a wait.
import type { FabricClient, WakeOperation } from "./api/client";
import type { ControllerStore } from "./controller-store.svelte";
import type { Translate } from "./i18n";

export type WakeKind = WakeOperation["kind"];

export interface WakeSubject {
  kind: WakeKind;
  /** The node's id as hex. */
  node: string;
  nodeName?: string;
  /** Names the request in the user's language ("Unlock"); never a value of it. */
  what: string;
}

/**
 * How a cancel ended. nothing_sent: nothing was sent and nothing will be.
 * already_sent: too late, the result follows. unknown: the server did not
 * say; an entry that still waits can be cancelled again.
 */
export type WakeCancel = "nothing_sent" | "already_sent" | "unknown";

export interface WakeOutcome {
  ok: boolean;
  /** Whether the device was asked; null when that is not known. */
  sent: boolean | null;
  /** The end in the user's language. */
  text: string;
}

export interface WakeEntry {
  /** Stays the same from the offer to the end. */
  readonly id: string;
  readonly subject: WakeSubject;
  /** Whether the request was made here, not read from the server's list. */
  readonly own: boolean;
  /** offered: refused, and the user is asked whether it shall wait. */
  readonly state: "offered" | "waiting" | "sent" | "ended";
  /** offered: what the server said, with the expected check-in. */
  readonly refusal?: string;
  /** waiting: the seconds until the server gives up. */
  readonly left: number | null;
  readonly outcome?: WakeOutcome;
  /** offered: sends the request again, to wait. */
  wait(): void;
  /** waiting: takes the request back. */
  cancel(): Promise<WakeCancel>;
  /** Turns an offer down, or drops an ended entry; nothing for one that runs. */
  dismiss(): void;
}

export interface Wake {
  /** In the order they came; empty while the admin right is missing. */
  readonly entries: readonly WakeEntry[];
  /** Whether a refused request is offered to wait: a notice is mounted and the server has capabilities.wake_operations. */
  readonly offers: boolean;
  /**
   * Sends request without an id. Where the device sleeps and offers is true,
   * the promise stays open while the user is asked and the request waits;
   * request is then called once more, with the id for the client's method.
   * It uses the client it is given: the caller's own may end with its page.
   */
  run<T>(subject: WakeSubject, request: (client: FabricClient, wakeOperation?: string) => Promise<T>): Promise<T>;
  /** Whether the notice reports what err is about, so the page has nothing to show. */
  told(err: unknown): boolean;
  /** Called by the notice while it is mounted; returns the unmount. */
  mount(): () => void;
}

export interface WakeDeps {
  client: FabricClient;
  controller: ControllerStore;
  t: Translate;
}

export function createWake(deps: WakeDeps): Wake {
  return {
    entries: [],
    offers: false,
    run: (_subject, request) => request(deps.client),
    told: () => false,
    mount: () => () => {},
  };
}

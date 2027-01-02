// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The removal the links tab runs: one request per source, one after another.
// It lives beside the controller store, so leaving the tab loses nothing: the
// remaining requests are sent, and a failure is there on return. A reload
// keeps what is left in the session storage: the operation under way is asked
// for, and what comes after it is offered, never sent unasked.
import type { FabricClient, LinkRemovalRequest } from "../../../api/client";
import { linkRemovalKey, type ControllerStore } from "../../../controller-store.svelte";
import { createOperation, newOperation, WAIT_SECONDS } from "./link-operation.svelte";

/** One request of a removal: the links of one source, or grants. */
export type Removal = Omit<LinkRemovalRequest, "operation" | "wait_seconds">;

/** A record of the session storage older than this says nothing any more. */
const FORGET_MS = 3_600_000;

interface Kept {
  operation: string;
  rest: Removal[];
  partly: boolean;
  started: number;
}

function createLinkRemoval(client: FabricClient, controller: ControllerStore) {
  // The request under way first, then those still to be sent.
  let rest = $state<Removal[]>([]);
  // A request before this one went through: something is gone already.
  let partly = $state(false);
  // What is left waits for the user: a reload came between.
  let offered = $state(false);
  // Counts the requests that ended, whichever way that was learnt.
  let ends = $state(0);
  let unknown = false;
  // A reload found the removal: only what is under way goes on by itself.
  let found = false;
  let done: (unknown: boolean) => void = () => {};
  const key = linkRemovalKey(client.baseUrl);

  function keep(k: Kept | null) {
    try {
      if (k) sessionStorage.setItem(key, JSON.stringify(k));
      else sessionStorage.removeItem(key);
    } catch {
      // Without a session storage a reload forgets the rest; the list still shows what stands.
    }
  }

  const op = createOperation(client, controller, () => {
    ends++;
    if (op.phase !== "succeeded") return;
    unknown ||= (op.result?.unknown_nodes.length ?? 0) > 0;
    rest = rest.slice(1);
    if (rest.length > 0) {
      partly = true;
      if (found || controller.adminDenied || controller.closed) {
        offered = true;
        op.clear();
        keep({ operation: "", rest, partly, started: Date.now() });
      } else send();
      return;
    }
    keep(null);
    op.clear();
    done(unknown);
  });

  function send() {
    const req = rest[0];
    const operation = newOperation();
    found = offered = false;
    keep({ operation, rest, partly, started: Date.now() });
    void op.begin(operation, () => client.removeLinks({ ...req, operation, wait_seconds: WAIT_SECONDS }));
  }

  function resume() {
    let k: Kept | null = null;
    try {
      k = JSON.parse(sessionStorage.getItem(key) ?? "null") as Kept | null;
    } catch {
      // Not readable: nothing to go on from.
    }
    if (typeof k?.operation !== "string" || !Array.isArray(k.rest) || k.rest.length === 0 || !(Date.now() - k.started < FORGET_MS)) return keep(null);
    rest = k.rest;
    partly = k.partly === true;
    found = true;
    if (k.operation) void op.begin(k.operation);
    else offered = true;
  }
  resume();

  // What is left names nodes: without the admin right it is not shown, and
  // the rest is offered, not sent, as after the store's close. It goes with the user; the request the
  // server has goes on there.
  controller.onReset(close);
  const shown = () => !controller.adminDenied;

  function close() {
    rest = [];
    offered = false;
    keep(null);
    op.clear();
  }

  return {
    /** Something is shown: a removal that runs, failed, whose end is not known, or whose rest is offered. */
    get active() { return shown() && (offered || op.operation !== null); },
    /** What is left of a removal a reload came into waits for "remove again". */
    get offered() { return shown() && offered; },
    /** The operation of the request under way, or null. */
    get operation() { return shown() ? op.operation : null; },
    get ends() { return ends; },
    get running() { return shown() && op.operation !== null && op.phase === "running"; },
    get phase() { return op.phase; },
    get rows() { return shown() ? op.rows : []; },
    get failure() { return shown() ? op.failure : null; },
    get cancelling() { return op.cancelling; },
    get lost() { return op.lost; },
    get partly() { return partly; },

    /** Sends the requests one after another; onDone is called once all went through, whichever page is open then. */
    start(requests: Removal[], onDone: (unknown: boolean) => void) {
      if (requests.length === 0 || (op.operation !== null && op.phase === "running")) return;
      rest = requests;
      partly = unknown = false;
      done = onDone;
      send();
    },

    /** The request that failed once more, then those after it. */
    again() {
      if (rest.length > 0 && (offered || op.phase !== "running")) send();
    },

    cancel: op.cancel,

    /** Drops a failure the user has seen. */
    close,
  };
}

export type LinkRemoval = ReturnType<typeof createLinkRemoval>;

const removals = new WeakMap<ControllerStore, LinkRemoval>();

/** The removal of a controller's links; the same one on every visit of the tab. */
export function linkRemovalOf(client: FabricClient, controller: ControllerStore): LinkRemoval {
  let r = removals.get(controller);
  if (!r) removals.set(controller, (r = createLinkRemoval(client, controller)));
  return r;
}

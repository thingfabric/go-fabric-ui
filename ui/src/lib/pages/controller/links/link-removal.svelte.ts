// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The removal the links tab runs: one request per source, one after another.
// It lives beside the controller store, so leaving the tab loses nothing: the
// remaining requests are sent, and a failure is there on return.
import type { FabricClient, LinkRemovalRequest } from "../../../api/client";
import type { ControllerStore } from "../../../controller-store.svelte";
import { createOperation, newOperation, WAIT_SECONDS } from "./link-operation.svelte";

/** One request of a removal: the links of one source, or grants. */
export type Removal = Omit<LinkRemovalRequest, "operation" | "wait_seconds">;

function createLinkRemoval(client: FabricClient, controller: ControllerStore) {
  // The request under way first, then those still to be sent.
  let rest = $state<Removal[]>([]);
  // A request before this one went through: something is gone already.
  let partly = $state(false);
  let unknown = false;
  let done: (unknown: boolean) => void = () => {};

  const op = createOperation(client, controller, () => {
    if (op.phase !== "succeeded") return;
    unknown ||= (op.result?.unknown_nodes.length ?? 0) > 0;
    rest = rest.slice(1);
    if (rest.length > 0) {
      partly = true;
      send();
      return;
    }
    op.clear();
    done(unknown);
  });

  function send() {
    const req = rest[0];
    const operation = newOperation();
    void op.begin(operation, () => client.removeLinks({ ...req, operation, wait_seconds: WAIT_SECONDS }));
  }

  return {
    /** Something is shown: a removal that runs, failed, or whose end is not known. */
    get active() { return op.operation !== null; },
    get running() { return op.operation !== null && op.phase === "running"; },
    get phase() { return op.phase; },
    get rows() { return op.rows; },
    get failure() { return op.failure; },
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
      if (rest.length > 0 && op.phase !== "running") send();
    },

    cancel: op.cancel,

    /** Drops a failure the user has seen. */
    close() {
      rest = [];
      op.clear();
    },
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

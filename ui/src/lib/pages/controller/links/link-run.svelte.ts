// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The link page's operation: a set-up, or its undoing. It lives beside the
// controller store, not in the page, so leaving the page neither ends nor
// loses it; a reload keeps its id in the session storage and asks the server
// where it stands.
import type { FabricClient, LinkChange, LinkEnd, LinkPlan, LinkTarget } from "../../../api/client";
import { linkRunKey, type ControllerStore } from "../../../controller-store.svelte";
import { createOperation, newOperation, WAIT_SECONDS } from "./link-operation.svelte";

/** A record of the session storage older than this says nothing any more. */
const FORGET_MS = 3_600_000;

/** What the session storage keeps, no secret among it: the ends and what was to be written. */
interface RunRecord {
  kind: "create" | "undo";
  operation: string;
  source: LinkEnd;
  targets: LinkTarget[];
  changes: LinkChange[];
  /** The digest the user agreed to; empty for an undo. */
  plan: string;
  started: number;
}

function createLinkRun(client: FabricClient, controller: ControllerStore) {
  const key = linkRunKey(client.baseUrl);
  let record = $state<RunRecord | null>(null);
  const op = createOperation(client, controller, () => store(null));

  function store(r: RunRecord | null) {
    try {
      if (r) sessionStorage.setItem(key, JSON.stringify(r));
      else sessionStorage.removeItem(key);
    } catch {
      // Without a session storage a reload forgets the operation; the links tab still shows what stands.
    }
  }

  // What is shown names nodes and what is written to them: without the admin
  // right it is not shown. It goes with the user; an operation the server runs
  // goes on there.
  controller.onReset(clear);
  const shown = () => !controller.adminDenied;

  function clear() {
    store(null);
    record = null;
    op.clear();
  }

  function start(kind: RunRecord["kind"], source: LinkEnd, targets: LinkTarget[], plan?: LinkPlan): string {
    const r: RunRecord = { kind, operation: newOperation(), source, targets, changes: plan?.changes ?? [], plan: plan?.plan ?? "", started: Date.now() };
    record = r;
    store(r);
    return r.operation;
  }

  return {
    /** The operation shown, or null. */
    get record() { return shown() ? record : null; },
    get phase() { return op.phase; },
    get rows() { return shown() ? op.rows : []; },
    get failure() { return shown() ? op.failure : null; },
    get cancelling() { return op.cancelling; },
    get lost() { return op.lost; },
    get asking() { return op.asking; },

    /** Writes a plan the user agreed to. */
    create(source: LinkEnd, targets: LinkTarget[], plan: LinkPlan): Promise<void> {
      const operation = start("create", source, targets, plan);
      return op.begin(operation, () => client.createLinks({ source, targets, plan: plan.plan, operation, wait_seconds: WAIT_SECONDS }));
    },

    /** Takes off what a set-up left. */
    undo(source: LinkEnd, targets: LinkTarget[]): Promise<void> {
      const operation = start("undo", source, targets);
      return op.begin(operation, () => client.removeLinks({ source, targets, operation, wait_seconds: WAIT_SECONDS }));
    },

    cancel: op.cancel,

    /** Picks up an operation a reload left and asks the server for it; false when there is none. */
    resume(): boolean {
      if (record) return true;
      let r: RunRecord | null = null;
      try {
        r = JSON.parse(sessionStorage.getItem(key) ?? "null") as RunRecord | null;
      } catch {
        // Not readable: nothing to go on from.
      }
      if (!r?.operation || !r.source || !Array.isArray(r.targets) || !Array.isArray(r.changes) || !(Date.now() - r.started < FORGET_MS)) {
        store(null);
        return false;
      }
      record = r;
      void op.begin(r.operation);
      return true;
    },

    /** The devices hold what the operation was to write: it ended well, unseen. */
    confirmStands: op.confirm,

    /** Drops what is shown; an operation that still runs on the server does so. */
    clear,
  };
}

export type LinkRun = ReturnType<typeof createLinkRun>;

const runs = new WeakMap<ControllerStore, LinkRun>();

/** The link operation of a controller; the same one on every visit of the page. */
export function linkRunOf(client: FabricClient, controller: ControllerStore): LinkRun {
  let run = runs.get(controller);
  if (!run) runs.set(controller, (run = createLinkRun(client, controller)));
  return run;
}

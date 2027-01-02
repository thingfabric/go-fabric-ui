// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The node list of the node family (GET /nodes) and the node registry's
// writes (contract 0.6.0): one store per context, shared by the shell's
// selector and every node's pages (NodeScope keeps it), reloaded after each
// write and on the stream's nodes_changed.
import { ApiError, type FabricClient, type NodeSummary } from "./api/client";
import { inOrder, mayPass, repeat } from "./reads";

export function createNodesStore(client: FabricClient) {
  let list = $state<NodeSummary[]>([]);
  let loaded = $state(false);
  let error = $state<string | null>(null);
  const reads = inOrder();

  // Reads the list. Only an answer changes it: a failed read says nothing
  // about the nodes. A 404 is the answer of a server without the route; one
  // that is no problem of the server may be a proxy's, whose host is away,
  // once the list was read. A 401 is for the user, not for another try.
  async function read(): Promise<boolean> {
    const turn = reads.next();
    let next: NodeSummary[] = [];
    try {
      next = (await client.nodes()).nodes;
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status !== 404 || (loaded && mayPass(err))) {
        if (turn.newest) error = err instanceof Error ? err.message : String(err);
        return status === 401 || !mayPass(err);
      }
    }
    if (turn.take()) {
      list = next;
      loaded = true;
      error = null;
    }
    return true;
  }
  const reading = repeat(read);

  /** Reloads the list. A failed read keeps it, sets error and is repeated until the server answers. */
  const load = () => {
    closed = false;
    return reading.now();
  };
  let closed = false;

  /** Ends the repeated read of a list that failed (the context's teardown); load() starts again. */
  function close() {
    closed = true;
    reading.stop();
    reads.drop();
  }

  // The list is read after a failure too: a lost answer does not say that
  // nothing was done.
  async function written<T>(write: Promise<T>): Promise<T> {
    try {
      return await write;
    } finally {
      if (!closed) await load();
    }
  }

  /** Creates a node and reloads the list before it answers, so the new key is listed. */
  const create = (label: string): Promise<NodeSummary> => written(client.createNode(label));
  const rename = (key: string, label: string) => written(client.renameNode(key, label));
  const remove = (key: string) => written(client.deleteNode(key));

  /** Forgets the list, and an answer still on its way (FabricUI.reset). */
  function reset() {
    reading.stop();
    reads.drop();
    list = [];
    error = null;
    loaded = false;
  }

  return {
    /** The nodes, the default first; empty until loaded. Without error, as the server last said. */
    get list() {
      return list;
    },
    /** Whether a load has answered. */
    get loaded() {
      return loaded;
    },
    /** Why the last read failed, or null; the list is the one from before it. */
    get error() {
      return error;
    },
    /** The node of key, if listed. */
    find: (key: string | undefined) => (key === undefined ? undefined : list.find((n) => n.key === key)),
    load,
    close,
    reset,
    create,
    rename,
    remove,
  };
}

export type NodesStore = ReturnType<typeof createNodesStore>;

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The ticked rows of a node's selection. They prepare a change and are none:
// they outlive the page with the node's store, and nothing asks for them.
import type { NodeStore } from "../../store.svelte";

class Ticks {
  keys = $state.raw<ReadonlySet<string>>(new Set());
}

const kept = new WeakMap<NodeStore, Ticks>();

export function ticksOf(node: NodeStore): Ticks {
  let ticks = kept.get(node);
  if (!ticks) kept.set(node, (ticks = new Ticks()));
  return ticks;
}

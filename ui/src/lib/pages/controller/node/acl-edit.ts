// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The ACL page's edit as the difference between the list that was read and
// the list on the page, so it can be put onto a list read later.
import type { AclEntry } from "../../../api/client";

// An entry has no id: two are the same when they grant the same. The node
// sets fabric_index, and the order of the subjects says nothing.
const keyOf = (e: AclEntry): string =>
  JSON.stringify([e.privilege, e.auth_mode, [...e.subjects_hex].sort(), e.targets.map((g) => [g.cluster_hex ?? null, g.endpoint ?? null, g.device_type_hex ?? null])]);

/** The entries of a that b does not have, each entry of b standing for one of a. */
export function without(a: AclEntry[], b: AclEntry[]): AclEntry[] {
  const left = new Map<string, number>();
  for (const e of b) left.set(keyOf(e), (left.get(keyOf(e)) ?? 0) + 1);
  return a.filter((e) => {
    const n = left.get(keyOf(e)) ?? 0;
    if (n > 0) left.set(keyOf(e), n - 1);
    return n === 0;
  });
}

/** The edit that made edited of read, made on now: what it removed goes, what it added and now lacks comes last. */
export function rebase(read: AclEntry[], edited: AclEntry[], now: AclEntry[]): AclEntry[] {
  return [...without(now, without(read, edited)), ...without(without(edited, read), now)];
}

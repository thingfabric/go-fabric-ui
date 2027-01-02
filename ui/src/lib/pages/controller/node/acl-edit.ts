// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The ACL page's edit as the difference between the list that was read and
// the list on the page, so it can be put onto a list read later, and the
// list as a write takes it.
import type { AclEntry, AclEntryWrite } from "../../../api/client";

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

/** The edit after the node refused it: whole, as the node may hold less than before, with what somebody else added meanwhile. */
export function keep(read: AclEntry[], edited: AclEntry[], now: AclEntry[]): AclEntry[] {
  return [...edited, ...without(now, [...read, ...edited])];
}

/**
 * The list as the write takes it: the members its schema names only, which is
 * closed. undefined when an entry names a privilege or mode the page does
 * not know (unknown).
 */
export function writable(list: AclEntry[]): AclEntryWrite[] | undefined {
  const out: AclEntryWrite[] = [];
  for (const { privilege, auth_mode, subjects_hex, targets } of list) {
    if (privilege === "unknown" || auth_mode === "unknown") return undefined;
    out.push({ privilege, auth_mode, subjects_hex, targets: targets.map(({ cluster_hex, endpoint, device_type_hex }) => ({ cluster_hex, endpoint, device_type_hex })) });
  }
  return out;
}

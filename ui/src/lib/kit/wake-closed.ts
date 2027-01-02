// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The ended entries of WakeNotice the user closed: the server tells of them
// again after a reload. Their ids only.
const KEY = "fabric-ui.wake-closed";
/** More than the server keeps. */
const MOST = 64;

export function closedWakes(): string[] {
  try {
    const ids: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function keepClosedWakes(ids: readonly string[]): void {
  try {
    if (ids.length > 0) sessionStorage.setItem(KEY, JSON.stringify(ids.slice(-MOST)));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Without a session storage they come back after a reload.
  }
}

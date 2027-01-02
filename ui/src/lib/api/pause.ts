// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The waits before something that failed is tried again.

/** The last one repeats. */
export const PAUSES_MS: readonly number[] = [1000, 2000, 5000, 10000, 30000];

/** The pause where the server answers and nothing says that it will answer otherwise. */
export const SLOW_MS = 300_000;

/**
 * The wait before try number attempt (from 0), at random between half of it
 * and all of it: the pages a restart cut off do not come back in one moment.
 */
export function pauseBefore(attempt: number, pauses: readonly number[] = PAUSES_MS): number {
  return pauses[Math.min(attempt, pauses.length - 1)] * (0.5 + Math.random() / 2);
}

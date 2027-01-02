// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The page's version against the server's: an open page outlives an update
// of the host, and then speaks another minor of the contract.

/** The version of this package, as ui/package.json has it. */
export const UI_VERSION = "0.37.0";

/**
 * How the page's version stands to the server's. unknown: the server names
 * none (before 0.38.0). behind: the server is newer, up to one minor.
 * stale: newer by two minors or a major. ahead: the server is older.
 */
export type VersionRelation = "unknown" | "current" | "behind" | "stale" | "ahead";

export type VersionState = {
  readonly page: string;
  readonly server: string | null;
  readonly relation: VersionRelation;
};

const parts = (v: string) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);

/** The relation of the page's version to the server's. */
export function versionRelation(page: string, server: string | null | undefined): VersionRelation {
  const p = parts(page);
  const s = server ? parts(server) : undefined;
  if (!p || !s) return "unknown";
  const newer = s[0] - p[0] || s[1] - p[1] || s[2] - p[2];
  if (newer === 0) return "current";
  if (newer < 0) return "ahead";
  return s[0] > p[0] || s[1] - p[1] > 1 ? "stale" : "behind";
}

/** A reactive VersionState, told the server's version with every status. */
export function createVersion(page: string = UI_VERSION): VersionState & { seen(server: string | null): void } {
  let server = $state<string | null>(null);
  return {
    page,
    get server() {
      return server;
    },
    get relation() {
      return versionRelation(page, server);
    },
    seen(v) {
      server = v;
    },
  };
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { createVersion, UI_VERSION, versionRelation } from "./version.svelte";

describe("the version", () => {
  it("is the package's", () => {
    expect(UI_VERSION).toBe((JSON.parse(fs.readFileSync("package.json", "utf8")) as { version: string }).version);
  });

  it.each([
    ["0.38.0", null, "unknown"],
    ["0.38.0", "", "unknown"],
    ["0.38.0", "dev", "unknown"],
    ["0.38.0", "0.38.0", "current"],
    ["0.38.0", "0.38.1", "behind"],
    ["0.38.4", "0.39.0", "behind"],
    ["0.38.0", "0.40.0", "stale"],
    ["0.38.0", "1.0.0", "stale"],
    ["0.38.1", "0.38.0", "ahead"],
    ["1.0.0", "0.99.0", "ahead"],
  ] as const)("page %s, server %s: %s", (page, server, relation) => {
    expect(versionRelation(page, server)).toBe(relation);
  });

  it("follows the server", () => {
    const v = createVersion("0.38.0");
    expect(v.relation).toBe("unknown");
    v.seen("0.39.0");
    expect([v.server, v.relation]).toEqual(["0.39.0", "behind"]);
  });
});

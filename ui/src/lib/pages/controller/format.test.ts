// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { describe, expect, it } from "vitest";
import { nodeIdDecimal } from "./format";

describe("nodeIdDecimal (#120)", () => {
  it("reads the hex form through BigInt, all 64 bits of it", () => {
    expect(nodeIdDecimal("000000000000000C")).toBe("12");
    expect(nodeIdDecimal("c")).toBe("12");
    // Past Number.MAX_SAFE_INTEGER a JS number would round.
    expect(nodeIdDecimal("FFFFFFFFFFFFFFFF")).toBe("18446744073709551615");
    expect(nodeIdDecimal("0020000000000001")).toBe("9007199254740993");
  });

  it("is empty for a malformed id", () => {
    expect(nodeIdDecimal("")).toBe("");
    expect(nodeIdDecimal("xyz")).toBe("");
    expect(nodeIdDecimal("10000000000000000")).toBe("");
  });
});

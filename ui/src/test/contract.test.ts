// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.
import { describe, expect, it } from "vitest";
import { bodyFaults } from "./contract";

const ACL = "/controller/nodes/0000000000000011/acl";
const entry = { privilege: "view", auth_mode: "case", subjects_hex: [], targets: [] };

describe("bodyFaults", () => {
  it("finds an absent or null required member on every level, a null in a list and an unknown member", () => {
    expect(bodyFaults("PUT", ACL, { entries: [entry] })).toEqual([]);
    expect(bodyFaults("PUT", ACL, {})).toEqual(["body.entries is missing"]);
    expect(bodyFaults("PUT", ACL, { entries: null })).toEqual(["body.entries is null"]);
    expect(bodyFaults("PUT", ACL, { entries: [{ ...entry, targets: undefined, privilege: null }, null] })).toEqual(["body.entries[0].privilege is null", "body.entries[1] is null"]);
    expect(bodyFaults("PUT", ACL, { entries: [{ privilege: "view", auth_mode: "case", subjects_hex: [] }] })).toEqual(["body.entries[0].targets is missing"]);
    expect(bodyFaults("PUT", ACL, { entries: [], version: 1 })).toEqual(["body.version is unknown"]);
  });
  it("lets the value of an attribute write be null, not absent", () => {
    const route = "/controller/nodes/0000000000000011/attributes";
    const path = { endpoint: 1, cluster_hex: "0x0006", attribute_hex: "0x4003" };
    expect(bodyFaults("PUT", route, { ...path, value: null })).toEqual([]);
    expect(bodyFaults("PUT", route, path)).toEqual(["body.value is missing"]);
  });
});

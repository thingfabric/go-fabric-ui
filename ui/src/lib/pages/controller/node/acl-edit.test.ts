// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.
import { describe, expect, it } from "vitest";
import type { AclEntry } from "../../../api/client";
import { rebase, without } from "./acl-edit";

const e = (s: string, extra: Partial<AclEntry> = {}): AclEntry => ({ privilege: "operate", auth_mode: "case", subjects_hex: [s], targets: [], ...extra });
const names = (l: AclEntry[]) => l.map((x) => x.subjects_hex.join("+"));

describe("an ACL edit on a list read later", () => {
  it("removes and adds what the edit did, and keeps what others did", () => {
    expect(names(rebase([e("a"), e("b")], [e("a"), e("c")], [e("a"), e("b"), e("d")]))).toEqual(["a", "d", "c"]);
  });
  it("does nothing twice: an entry removed or added by somebody else meanwhile", () => {
    expect(names(rebase([e("a"), e("b")], [e("a"), e("c")], [e("a"), e("c")]))).toEqual(["a", "c"]);
  });
  it("counts equal entries, and leaves out what only the node sets", () => {
    expect(names(without([e("a"), e("a")], [e("a", { fabric_index: 2 })]))).toEqual(["a"]);
    expect(without([e("a", { subjects_hex: ["x", "y"] })], [e("a", { subjects_hex: ["y", "x"] })])).toEqual([]);
    expect(without([e("a", { targets: [{ endpoint: 1 }] })], [e("a")])).toHaveLength(1);
  });
});

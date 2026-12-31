// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The forms' way between a cluster's model, what is typed and the JSON the
// server takes.
import { describe, expect, it } from "vitest";
import { ApiError, type ClusterModel, type FabricClient, type ModelField, type ModelValue } from "../../../api/client";
import { jsonFeatures, parseJson, stringifyJson } from "../../../api/json";
import { asksFirst, clusterModel, draftFields, FormError, fromFields, fromValue, holdsSecret, newDraft, redact, redactFields, REDACTED, toFields, toValue } from "./model";

const val = (kind: ModelValue["kind"], more: Partial<ModelValue> = {}): ModelValue => ({ kind, type: kind, nullable: false, secret: false, ...more });
const field = (id: number, name: string, value: ModelValue, mandatory = true): ModelField => ({ id, name, mandatory, value });

// Tree holds itself; Key holds a secret; Entry is fabric-scoped.
const M = {
  structs: [
    { name: "Tree", fields: [field(0, "size", val("uint", { min: "0", max: "255" })), field(1, "child", val("struct", { struct: "Tree" }), false)] },
    { name: "Key", fields: [field(0, "id", val("uint")), field(1, "epochKey", val("bytes", { secret: true, nullable: true }))] },
    { name: "Entry", fields: [field(1, "node", val("uint", { min: "0", max: "18446744073709551615" }), false), field(254, "fabricIndex", val("uint"))] },
  ],
};
const send = (v: ModelValue, set: Partial<ReturnType<typeof newDraft>>) => stringifyJson(toValue(v, { ...newDraft(v, M), ...set }, M, "x"));
const refused = (v: ModelValue, set: Partial<ReturnType<typeof newDraft>>) => {
  try {
    toValue(v, { ...newDraft(v, M), ...set }, M, "x");
  } catch (err) {
    return (err as FormError).key;
  }
  return "accepted";
};

describe("a value typed in the form", () => {
  it("is the JSON the server takes", () => {
    expect(send(val("bool"), { flag: true })).toBe("true");
    expect(send(val("uint"), { text: " 0x10 " })).toBe("16");
    expect(send(val("int"), { text: "-007" })).toBe("-7");
    expect(send(val("uint", { max: "18446744073709551615" }), { text: "18364758544493064721" })).toBe("18364758544493064721");
    expect(send(val("float"), { text: "-1.50" })).toBe("-1.50");
    expect(send(val("enum"), { text: "3" })).toBe("3");
    expect(send(val("string"), { text: 'a"ö' })).toBe('"a\\"ö"');
    expect(send(val("bytes"), { text: "0xDE:AD be ef", encoding: "hex" })).toBe('"3q2+7w=="');
    expect(send(val("bytes"), { text: "1234", encoding: "text" })).toBe('"MTIzNA=="');
    expect(send(val("any"), { text: '{"0":18364758544493064721}' })).toBe('{"0":18364758544493064721}');
    expect(send(val("uint", { nullable: true }), {})).toBe("null");
  });

  it("is refused with the reason where it does not fit", () => {
    expect(refused(val("uint"), { text: "" })).toBe("required");
    expect(refused(val("uint"), { text: "1.5" })).toBe("integer");
    expect(refused(val("uint", { min: "0", max: "18446744073709551614" }), { text: "18446744073709551615" })).toBe("range");
    expect(refused(val("int", { min: "-5" }), { text: "-6" })).toBe("range");
    expect(refused(val("float"), { text: "a" })).toBe("number");
    expect(refused(val("float", { max: "1" }), { text: "1.1" })).toBe("range");
    expect(refused(val("enum"), {})).toBe("required");
    expect(refused(val("any"), { text: "{" })).toBe("json");
    expect(refused(val("bytes"), { text: "abc", encoding: "hex" })).toBe("hex");
    expect(refused(val("list", { entry: val("bool"), min_length: 1 }), {})).toBe("length");
    // A length is counted in UTF-8 bytes.
    expect(refused(val("string", { max_length: 3 }), { text: "öö" })).toBe("length");
    expect(refused(val("string", { max_length: 4 }), { text: "öö" })).toBe("accepted");
  });

  it("does not guess whether an octet string is hex or text: 1234 is either", () => {
    expect(refused(val("bytes"), { text: "1234" })).toBe("encoding");
  });
});

describe("a new form", () => {
  it("takes the model's default, else null where it may be", () => {
    expect(newDraft(val("uint", { default: 254 }), M).text).toBe("254");
    expect(newDraft(val("bool", { default: true }), M).flag).toBe(true);
    expect(newDraft(val("uint", { nullable: true }), M).isNull).toBe(true);
    expect(newDraft(val("uint", { nullable: true, default: 3 }), M)).toMatchObject({ isNull: false, text: "3" });
  });

  it("leaves an optional field out, and ends at a struct that holds itself", () => {
    const fields = [field(0, "tree", val("struct", { struct: "Tree" })), field(1, "note", val("string"), false)];
    const d = draftFields(fields, M);
    d.tree.fields!.size.text = "7";
    expect(d.tree.fields!.child).toMatchObject({ on: false, fields: null });
    expect(stringifyJson(toFields(fields, d, M))).toBe('{"tree":{"size":7}}');
  });

  it("names the field a value is missing in by its path", () => {
    const list = val("list", { entry: val("struct", { struct: "Tree" }) });
    const d = newDraft(list, M);
    d.items.push(newDraft(list.entry!, M));
    expect(() => toValue(list, d, M, "trees")).toThrow("trees[0].size: required");
  });
});

describe("a value read into the form and sent back", () => {
  for (const rawJSON of [true, false]) {
    it(`is the same, a 64-bit integer exact (rawJSON ${rawJSON})`, () => {
      const was = jsonFeatures.rawJSON;
      jsonFeatures.rawJSON = rawJSON && was;
      try {
        const list = val("list", { entry: val("struct", { struct: "Entry" }) });
        const d = fromValue(list, parseJson('[{"node":18364758544493064721}]', true), M);
        expect(stringifyJson(toValue(list, d!, M, "acl"))).toBe('[{"node":18364758544493064721}]');
      } finally {
        jsonFeatures.rawJSON = was;
      }
    });
  }

  it("is keyed by name or id, without the fabric index the device sets", () => {
    const fields = M.structs[2].fields;
    expect(stringifyJson(toFields(fields, fromFields(fields, { NODE: 5, fabricIndex: 1 }, M)!, M))).toBe('{"node":5}');
    expect(stringifyJson(toFields(fields, fromFields(fields, { "1": 5, "254": 1 }, M)!, M))).toBe('{"node":5}');
  });

  it("has no form where it does not fit the model", () => {
    expect(fromValue(val("bool"), 1, M)).toBeUndefined();
    expect(fromValue(val("uint"), null, M)).toBeUndefined();
    expect(fromValue(val("bytes"), "%", M)).toBeUndefined();
    expect(fromFields(M.structs[2].fields, { other: 1 }, M)).toBeUndefined();
    expect(fromFields(M.structs[2].fields, [], M)).toBeUndefined();
  });

  it("keeps an octet string and a flag", () => {
    const b = fromValue(val("bytes"), "3q2+7w==", M)!;
    expect(b).toMatchObject({ text: "deadbeef", encoding: "hex" });
    expect(toValue(val("bytes"), b, M, "x")).toBe("3q2+7w==");
    expect(fromValue(val("bool"), true, M)!.flag).toBe(true);
  });
});

describe("a secret", () => {
  const keys = val("list", { entry: val("struct", { struct: "Key" }) });

  it("is found at any depth, also past a struct that holds itself", () => {
    expect(holdsSecret(keys, M)).toBe(true);
    expect(holdsSecret(val("struct", { struct: "Tree" }), M)).toBe(false);
  });

  it("is replaced wherever it stands, by name or id", () => {
    expect(redact(keys, [{ id: 1, epochKey: "AAAA" }, { "0": 2, "1": "BBBB" }], M)).toEqual([
      { id: 1, epochKey: REDACTED },
      { "0": 2, "1": REDACTED },
    ]);
    expect(redact(val("string", { secret: true }), "1234", M)).toBe(REDACTED);
    expect(redactFields([field(0, "passphrase", val("bytes", { secret: true }))], { passphrase: "AAAA", other: 1 }, M)).toEqual({ passphrase: REDACTED, other: 1 });
  });

  it("that is null says so", () => {
    expect(redact(keys, [{ id: 1, epochKey: null }], M)).toEqual([{ id: 1, epochKey: null }]);
  });
});

describe("asking before it is sent", () => {
  it("follows the model's privilege and timed, and what it does not describe", () => {
    expect(asksFirst({ privilege: "operate", timed: false })).toBe(false);
    expect(asksFirst({ privilege: "manage", timed: false })).toBe(false);
    expect(asksFirst({ privilege: "administer", timed: false })).toBe(true);
    expect(asksFirst({ privilege: "operate", timed: true })).toBe(true);
    expect(asksFirst(undefined)).toBe(true);
  });
});

describe("the model of a cluster", () => {
  const client = (answers: (() => Promise<ClusterModel>)[]) => {
    let asked = 0;
    return { ui: { clusterModel: () => answers[Math.min(asked++, answers.length - 1)]() } as unknown as FabricClient, asked: () => asked };
  };
  const model = { id: 3, structs: [] } as unknown as ClusterModel;

  it("is asked for once; an unknown cluster has none", async () => {
    const a = client([async () => model]);
    await Promise.all([clusterModel(a.ui, "0x0003", undefined), clusterModel(a.ui, "0x0003", undefined)]);
    expect(await clusterModel(a.ui, "0x0003", undefined)).toBe(model);
    expect(a.asked()).toBe(1);
    const b = client([() => Promise.reject(new ApiError(404, "none"))]);
    expect(await clusterModel(b.ui, "0xFFF1FC00", undefined)).toBeNull();
  });

  it("is one per version a node states", async () => {
    const asked: [string, number | undefined][] = [];
    const ui = { clusterModel: async (hex: string, version?: number) => (asked.push([hex, version]), model) } as unknown as FabricClient;
    for (const v of [0x01060100, 0x01070000, 0x01060100]) await clusterModel(ui, "0x0006", v);
    expect(asked).toEqual([["0x0006", 0x01060100], ["0x0006", 0x01070000]]);
  });

  it("is asked for again after another failure, which is not taken for an unknown cluster", async () => {
    const c = client([() => Promise.reject(new ApiError(500, "boom")), async () => model]);
    await expect(clusterModel(c.ui, "0x0003", undefined)).rejects.toThrow("boom");
    expect(await clusterModel(c.ui, "0x0003", undefined)).toBe(model);
  });
});

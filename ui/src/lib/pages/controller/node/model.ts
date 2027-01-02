// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The forms the attribute and command tabs build from a cluster's model
// (GET /controller/model/clusters/{cluster_hex}, contract 0.29.0): what a
// form holds while it is edited (Draft), its way to the JSON the server
// takes and back, and what the model says about secrets and about asking
// first. Integers are text throughout, so one beyond 2^53 stays exact.
import { ApiError, type ClusterModel, type FabricClient, type ModelCommand, type ModelField, type ModelPrivilege, type ModelValue } from "../../../api/client";
import { isRawJson, JsonText, jsonText, stringifyJson } from "../../../api/json";

/** The structs a value's type can name. */
export type Structs = Pick<ClusterModel, "structs">;

/** How the text of an octet string is read; "" until the operator says. */
export type Encoding = "" | "hex" | "text";

/** What a form holds for one value while it is edited. */
export interface Draft {
  /** Whether an optional field is sent. */
  on: boolean;
  /** Whether a nullable value is null. */
  isNull: boolean;
  /** The text of a number, enum, bitmap (its number), string, octet string or raw JSON. */
  text: string;
  flag: boolean;
  encoding: Encoding;
  /** A struct's members by name; null until the struct is opened, since one can hold itself. */
  fields: Record<string, Draft> | null;
  items: Draft[];
}

/** Why a form does not give a value: the field, and an i18n key under controller.form. */
export class FormError extends Error {
  readonly field: string;
  readonly key: string;
  readonly vars: Record<string, string | number>;
  constructor(field: string, key: string, vars: Record<string, string | number> = {}) {
    super(`${field}: ${key}`);
    this.name = "FormError";
    this.field = field;
    this.key = key;
    this.vars = vars;
  }
}

/** The FabricIndex of a fabric-scoped struct (Matter Core §7.13.6): the device sets it, a form does not offer it. */
const FABRIC_INDEX = 254;

/** The members a form shows. */
export const formFields = (fields: readonly ModelField[]) => fields.filter((f) => f.id !== FABRIC_INDEX);

/** A named struct's fields; empty for one the model does not list. */
export const structFields = (v: ModelValue, m: Structs): readonly ModelField[] => m.structs.find((s) => s.name === v.struct)?.fields ?? [];

/** Whether the value is typed as JSON: a type the model does not describe. */
export const isOpaque = (v: ModelValue) => v.kind === "any" || (v.kind === "struct" && v.struct === undefined) || (v.kind === "list" && v.entry === undefined);

/** An empty form for v: its default, null where it may be, else nothing filled in. */
export function newDraft(v: ModelValue, m: Structs, on = true): Draft {
  const d: Draft = { on, isNull: v.nullable, text: "", flag: false, encoding: "", fields: null, items: [] };
  if (v.kind === "bitmap") d.text = "0";
  if (v.default !== undefined && v.kind !== "list" && v.kind !== "bytes") {
    const def = v.default as unknown;
    if (def === null) d.isNull = v.nullable;
    else {
      d.isNull = false;
      if (typeof def === "boolean") d.flag = def;
      else d.text = String(def);
    }
  }
  if (on && !d.isNull) openStruct(v, d, m);
  return d;
}

/** Gives a struct's draft its members; a no-op for any other value and for one that has them. */
export function openStruct(v: ModelValue, d: Draft, m: Structs): void {
  if (v.kind !== "struct" || isOpaque(v) || d.fields !== null) return;
  d.fields = draftFields(structFields(v, m), m);
}

/** The drafts of a struct's or a command's fields; an optional one is left out until it is chosen. */
export function draftFields(fields: readonly ModelField[], m: Structs): Record<string, Draft> {
  return Object.fromEntries(formFields(fields).map((f) => [f.name, newDraft(f.value, m, f.mandatory)]));
}

const utf8 = (s: string) => new TextEncoder().encode(s);

function checkLength(v: ModelValue, n: number, field: string): void {
  if ((v.min_length !== undefined && n < v.min_length) || (v.max_length !== undefined && n > v.max_length)) {
    throw new FormError(field, "length", { min: v.min_length ?? 0, max: v.max_length ?? "∞" });
  }
}

function integer(v: ModelValue, text: string, field: string): JsonText {
  const t = text.trim();
  if (t === "") throw new FormError(field, "required");
  if (!/^-?\d+$/.test(t) && !/^0x[0-9a-f]+$/i.test(t)) throw new FormError(field, "integer");
  const n = BigInt(t);
  if ((v.min !== undefined && n < BigInt(v.min)) || (v.max !== undefined && n > BigInt(v.max))) {
    throw new FormError(field, "range", { min: v.min ?? "-∞", max: v.max ?? "∞" });
  }
  return new JsonText(n.toString());
}

function octets(v: ModelValue, d: Draft, field: string): string {
  if (d.encoding === "") throw new FormError(field, "encoding");
  let bytes: Uint8Array;
  if (d.encoding === "text") bytes = utf8(d.text);
  else {
    const hex = d.text.replace(/^0x/i, "").replace(/[\s:]/g, "");
    if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) throw new FormError(field, "hex");
    bytes = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  }
  checkLength(v, bytes.length, field);
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
}

/** The value the form holds, in the JSON the server takes; a FormError names the field that does not give one. */
export function toValue(v: ModelValue, d: Draft, m: Structs, field: string): unknown {
  if (v.nullable && d.isNull) return null;
  if (isOpaque(v)) {
    try {
      return jsonText(d.text);
    } catch {
      throw new FormError(field, "json");
    }
  }
  switch (v.kind) {
    case "bool":
      return d.flag;
    case "enum":
      if (d.text === "") throw new FormError(field, "required");
      return integer(v, d.text, field);
    case "uint":
    case "int":
    case "bitmap":
      return integer(v, d.text, field);
    case "float": {
      const t = d.text.trim();
      if (t === "") throw new FormError(field, "required");
      if (!/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(t)) throw new FormError(field, "number");
      if ((v.min !== undefined && Number(t) < Number(v.min)) || (v.max !== undefined && Number(t) > Number(v.max))) {
        throw new FormError(field, "range", { min: v.min ?? "-∞", max: v.max ?? "∞" });
      }
      return jsonText(t.replace(/^(-?)0+(?=\d)/, "$1"));
    }
    case "string":
      checkLength(v, utf8(d.text).length, field);
      return d.text;
    case "bytes":
      return octets(v, d, field);
    case "list": {
      checkLength(v, d.items.length, field);
      const entry = v.entry as ModelValue;
      return d.items.map((e, i) => toValue(entry, e, m, `${field}[${i}]`));
    }
    default:
      return toFields(structFields(v, m), d.fields ?? {}, m, field);
  }
}

/** The object of a struct's or a command's fields, the ones left out absent. */
export function toFields(fields: readonly ModelField[], drafts: Record<string, Draft>, m: Structs, parent = ""): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of formFields(fields)) {
    const d = drafts[f.name];
    if (!d?.on) continue;
    out[f.name] = toValue(f.value, d, m, parent ? `${parent}.${f.name}` : f.name);
  }
  return out;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v) && !isRawJson(v);

/** The form of a JSON value; undefined when the value does not fit the model, so that JSON stays the way to edit it. */
export function fromValue(v: ModelValue, value: unknown, m: Structs): Draft | undefined {
  const d: Draft = { on: true, isNull: false, text: "", flag: false, encoding: "", fields: null, items: [] };
  if (value === null) {
    if (!v.nullable && v.kind !== "any") return undefined;
    return { ...newDraft(v, m), isNull: v.nullable, text: v.kind === "any" ? "null" : "" };
  }
  if (isOpaque(v)) return { ...d, text: stringifyJson(value) };
  switch (v.kind) {
    case "bool":
      return typeof value === "boolean" ? { ...d, flag: value } : undefined;
    case "uint":
    case "int":
    case "enum":
    case "bitmap":
    case "float":
      if (isRawJson(value)) return { ...d, text: value.rawJSON };
      return typeof value === "number" ? { ...d, text: String(value) } : undefined;
    case "string":
      return typeof value === "string" ? { ...d, text: value } : undefined;
    case "bytes": {
      if (typeof value !== "string") return undefined;
      try {
        const hex = Array.from(atob(value), (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
        return { ...d, text: hex, encoding: "hex" };
      } catch {
        return undefined;
      }
    }
    case "list": {
      if (!Array.isArray(value)) return undefined;
      const items = value.map((e) => fromValue(v.entry as ModelValue, e, m));
      return items.every((e) => e !== undefined) ? { ...d, items: items as Draft[] } : undefined;
    }
    default: {
      const fields = fromFields(structFields(v, m), value, m);
      return fields && { ...d, fields };
    }
  }
}

/** The drafts of an object's members; undefined for a member the model does not name. */
export function fromFields(fields: readonly ModelField[], value: unknown, m: Structs): Record<string, Draft> | undefined {
  if (!isObject(value)) return undefined;
  const out = draftFields(fields, m);
  for (const [k, x] of Object.entries(value)) {
    const f = memberOf(fields, k);
    if (!f) return undefined;
    if (f.id === FABRIC_INDEX) continue;
    const d = fromValue(f.value, x, m);
    if (!d) return undefined;
    out[f.name] = d;
  }
  return out;
}

/** The field a JSON key names, as the server reads it: by name without regard to case, or by id. */
function memberOf(fields: readonly ModelField[], key: string): ModelField | undefined {
  return fields.find((f) => f.name.toLowerCase() === key.toLowerCase() || String(f.id) === key);
}

/** Whether v is or holds, at any depth, a value the model marks secret. */
export function holdsSecret(v: ModelValue, m: Structs, seen: Set<string> = new Set()): boolean {
  if (v.secret) return true;
  if (v.entry && holdsSecret(v.entry, m, seen)) return true;
  if (v.struct === undefined || seen.has(v.struct)) return false;
  seen.add(v.struct);
  return structFields(v, m).some((f) => holdsSecret(f.value, m, seen));
}

/** Whether one of a command's fields is or holds a secret. */
export const fieldsHoldSecret = (fields: readonly ModelField[], m: Structs) => fields.some((f) => holdsSecret(f.value, m));

/** The drafts without the secrets that still are as they were sent: a field that holds one starts anew, the others stay. */
export function forgetSecrets(fields: readonly ModelField[], drafts: Record<string, Draft>, sent: Record<string, Draft>, m: Structs): Record<string, Draft> {
  return Object.fromEntries(
    Object.entries(drafts).map(([name, d]) => {
      const f = fields.find((x) => x.name === name);
      const was = sent[name];
      if (!f || !was || !holdsSecret(f.value, m)) return [name, d];
      if (!f.value.secret && d.fields && was.fields) return [name, { ...d, fields: forgetSecrets(structFields(f.value, m), d.fields, was.fields, m) }];
      return [name, JSON.stringify(d) === JSON.stringify(was) ? newDraft(f.value, m, f.mandatory) : d];
    }),
  );
}

/** A JSON object of fields without the members that hold a secret; of a struct only the secret ones go. */
export function withoutSecrets(fields: readonly ModelField[], value: unknown, m: Structs): unknown {
  if (!isObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(value)) {
    const f = memberOf(fields, k);
    if (!f || !holdsSecret(f.value, m)) out[k] = x;
    else if (!f.value.secret && f.value.kind === "struct") out[k] = withoutSecrets(structFields(f.value, m), x, m);
  }
  return out;
}

/** What a page shows in place of a secret. */
export const REDACTED = "••••";

/** value with every secret in it replaced; a member the model does not name stays. */
export function redact(v: ModelValue, value: unknown, m: Structs): unknown {
  if (value === null || value === undefined) return value;
  if (v.secret) return REDACTED;
  if (v.entry && Array.isArray(value)) return value.map((e) => redact(v.entry as ModelValue, e, m));
  if (v.kind === "struct" && isObject(value)) return redactFields(structFields(v, m), value, m);
  return value;
}

/** redact for a command's or a struct's fields. */
export function redactFields(fields: readonly ModelField[], value: unknown, m: Structs): unknown {
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, x]) => {
      const f = memberOf(fields, k);
      return [k, f ? redact(f.value, x, m) : x];
    }),
  );
}

/**
 * Whether the page asks before it sends: the model wants administrator
 * rights for it, or a timed interaction, which it states where a late or
 * repeated message would do harm (a lock's commands). Something the model
 * does not describe is asked about too, since nothing says what it does.
 */
export function asksFirst(e: { privilege: ModelPrivilege; timed: boolean } | undefined): boolean {
  return e === undefined || e.privilege === "administer" || e.timed;
}

/** How long a timed interaction the page asks for itself stays open. */
export const TIMED_MS = 10_000;

/** The model's command with the id, sent or answered. */
export const commandOf = (list: readonly ModelCommand[] | undefined, id: number) => list?.find((c) => c.id === id);

const cache = new WeakMap<FabricClient, Map<string, Promise<ClusterModel | null>>>();

/**
 * The cluster's model in the version the node states, asked for once per
 * client: it is the same for every node of the version. null for a cluster no definition describes (404); any other failure
 * is thrown and asked again next time, since it leaves open what is secret.
 */
export function clusterModel(client: FabricClient, clusterHex: string, version: number | undefined): Promise<ClusterModel | null> {
  const key = `${clusterHex}@${version ?? ""}`;
  let models = cache.get(client);
  if (!models) cache.set(client, (models = new Map()));
  const held = models.get(key);
  if (held) return held;
  const asked = client.clusterModel(clusterHex, version).catch((err: unknown) => {
    if (err instanceof ApiError && err.status === 404) return null;
    models.delete(key);
    throw err;
  });
  models.set(key, asked);
  return asked;
}

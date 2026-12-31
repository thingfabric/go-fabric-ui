// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The contract's request bodies as a check on what the pages send: the
// server answers 400 to a body that lacks a required member or holds a null
// for one, on every level, and to a null in a list (0.30.0).
import fs from "node:fs";
import path from "node:path";
import { load } from "js-yaml";

type Schema = {
  $ref?: string;
  type?: string | string[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean | Schema;
  items?: Schema;
  allOf?: Schema[];
};
type Operation = { requestBody?: { content?: Record<string, { schema?: Schema }> } };
type Contract = { paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, Schema> } };

let contract: Contract | undefined;
const read = () => (contract ??= load(fs.readFileSync(path.resolve(process.cwd(), "../contract/openapi.yaml"), "utf8")) as Contract);

function resolve(s: Schema): Schema {
  return s.$ref ? resolve(read().components.schemas[s.$ref.split("/").at(-1)!]) : s;
}

function faults(value: unknown, schema: Schema, at: string): string[] {
  const s = resolve(schema);
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => (v === null ? [`${at}[${i}] is null`] : s.items ? faults(v, s.items, `${at}[${i}]`) : []));
  }
  if (typeof value !== "object") return [];
  const out = (s.allOf ?? []).flatMap((part) => faults(value, part, at));
  const v = value as Record<string, unknown>;
  for (const k of s.required ?? []) {
    // The value of an attribute write is the one member that may be null.
    const p = resolve(s.properties?.[k] ?? {});
    const nullable = p.type === undefined && !p.allOf;
    if (!(k in v)) out.push(`${at}.${k} is missing`);
    else if (v[k] === null && !nullable) out.push(`${at}.${k} is null`);
  }
  for (const [k, x] of Object.entries(v)) {
    const p = s.properties?.[k];
    if (p) out.push(...faults(x, p, `${at}.${k}`));
    else if (s.additionalProperties === false && !s.allOf) out.push(`${at}.${k} is unknown`);
  }
  return out;
}

/** What the server would refuse in body, sent to method and path (under the mount prefix); empty for a route the contract does not name. */
export function bodyFaults(method: string, route: string, body: unknown): string[] {
  const parts = route.split("?")[0].split("/");
  const matches = Object.entries(read().paths).filter(([p, item]) => {
    const names = p.split("/");
    return item[method.toLowerCase()] && names.length === parts.length && names.every((n, i) => n === parts[i] || (n.startsWith("{") && parts[i] !== ""));
  });
  // A literal path before one with a parameter in the same place.
  matches.sort(([a], [b]) => a.split("{").length - b.split("{").length);
  const schema = matches[0]?.[1][method.toLowerCase()].requestBody?.content?.["application/json"]?.schema;
  return schema ? faults(body, schema, "body") : [];
}

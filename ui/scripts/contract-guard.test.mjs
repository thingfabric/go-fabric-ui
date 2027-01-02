// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import {
  baselineProblem,
  closedResponseSchemas,
  diffContracts,
  fixtureUnknownFields,
  judgeBreaks,
  load,
  narrowed,
  unknownFields,
} from "./contract-guard.mjs";

const contract = (p) => fileURLToPath(new URL(`../../contract/${p}`, import.meta.url));

const base = {
  paths: { "/a": { get: { responses: { 200: {}, 503: {} } }, post: { responses: { 204: {} } } } },
  components: { schemas: { A: { required: ["x"], properties: { x: {}, y: {} } } } },
};

describe("contract guard", () => {
  it("passes the current contract against the previous release, with its accepted breaks", () => {
    const cur = load(contract("openapi.yaml"));
    const breaks = diffContracts(load(contract("previous/openapi.yaml")), cur);
    expect(judgeBreaks(breaks, cur.info["x-accepted-breaks"])).toEqual({ unaccepted: [], stale: [] });
  });

  it("holds the contract of the newest release tag in previous/", () => {
    const git = (...a) => execFileSync("git", a, { cwd: contract("."), encoding: "utf8" });
    const tag = git("describe", "--tags", "--abbrev=0").trim();
    const tagged = git("show", `${tag}:contract/openapi.yaml`);
    const read = (p) => fs.readFileSync(contract(p), "utf8");
    expect(baselineProblem({ previous: read("previous/openapi.yaml"), current: read("openapi.yaml"), tagged, tag })).toBeUndefined();
  });

  it("judges the baseline: the tag's copy, or an unmoved contract", () => {
    expect(baselineProblem({ previous: "a", current: "b", tagged: "a", tag: "v1" })).toBeUndefined();
    expect(baselineProblem({ previous: "z", current: "a", tagged: "a", tag: "v1" })).toBeUndefined();
    expect(baselineProblem({ previous: "z", current: "b", tagged: "a", tag: "v1" })).toMatch(/not the contract of v1/);
  });

  it("reports a removed released route against the 0.9.0 baseline", () => {
    const cur = load(contract("previous/openapi.yaml"));
    delete cur.paths["/controller/diagnostics"];
    expect(diffContracts(load(contract("previous/openapi.yaml")), cur)).toContain("path /controller/diagnostics removed");
  });

  it("splits breaks into unaccepted and stale entries", () => {
    expect(judgeBreaks(["a", "b"], ["b", "c"])).toEqual({ unaccepted: ["a"], stale: ["c"] });
    expect(judgeBreaks([], undefined)).toEqual({ unaccepted: [], stale: [] });
  });

  it("passes an addition", () => {
    const cur = structuredClone(base);
    cur.paths["/b"] = { get: { responses: { 200: {} } } };
    cur.components.schemas.A.properties.z = {};
    expect(diffContracts(base, cur)).toEqual([]);
  });

  it("lets a planned operation drop its placeholder responses, not its method", () => {
    const prev = structuredClone(base);
    prev.paths["/p"] = { get: { "x-status": "planned", responses: { 501: {} } } };
    const cur = structuredClone(base);
    cur.paths["/p"] = { get: { responses: { 200: {} } } };
    expect(diffContracts(prev, cur)).toEqual([]);
    cur.paths["/p"] = {};
    expect(diffContracts(prev, cur)).toEqual(["GET /p removed"]);
  });

  it("fails on what an old page reads and no longer gets: a value, an event, a route, a body", () => {
    const load1 = () => load(contract("openapi.yaml"));
    const diff = (change) => {
      const cur = load1();
      change(cur);
      return diffContracts(load1(), cur);
    };
    const body = (doc) => doc.paths["/nodes"].get.responses["200"];
    expect(diff(() => {})).toEqual([]);
    expect(diff((d) => (d.components.schemas.ConnectionState.enum[0] = "online"))).toEqual(["schema ConnectionState: value connected removed"]);
    expect(diff((d) => d.components.schemas.ConnectionState.enum.push("online"))).toEqual([]);
    expect(diff((d) => (d.paths["/node/status"].get["x-admin"] = true))).toEqual(["GET /node/status: became x-admin"]);
    expect(diff((d) => d.paths["/controller/stream"].get["x-events"].shift())).toEqual(["GET /controller/stream: event node_added removed"]);
    expect(diff((d) => (body(d).content = { "text/plain": {} }))).toEqual(["GET /nodes: response 200 application/json removed"]);
    expect(diff((d) => (body(d).content["application/json"].schema = { $ref: "#/components/schemas/Status" }))).toEqual([
      expect.stringMatching(/^GET \/nodes: response 200: type changed from .* to #\/components\/schemas\/Status$/),
    ]);
  });

  it("finds a closed schema behind allOf, anyOf and oneOf", () => {
    for (const k of ["allOf", "anyOf", "oneOf"]) {
      const doc = {
        paths: { "/a": { get: { responses: { 200: { content: { "application/json": { schema: { [k]: [{ $ref: "#/components/schemas/A" }] } } } } } } } },
        components: { schemas: { A: { additionalProperties: false } } },
      };
      expect(closedResponseSchemas(doc)).toEqual(["schema A"]);
    }
  });

  it("fails on a removed path, method, response, schema and field, and a new requirement", () => {
    const cur = structuredClone(base);
    delete cur.paths["/a"].post;
    delete cur.paths["/a"].get.responses[503];
    delete cur.components.schemas.A.properties.x;
    cur.components.schemas.A.required = ["y"];
    expect(diffContracts(base, cur)).toEqual([
      "GET /a: response 503 removed",
      "POST /a removed",
      "schema A: field x removed",
      "schema A: field y became required",
    ]);
    expect(diffContracts(base, { paths: {}, components: { schemas: {} } })).toEqual(["path /a removed", "schema A removed"]);
  });

  it("reports a response field no longer required, a changed type and a narrower request", () => {
    const req = (s) => ({ content: { "application/json": { schema: { $ref: `#/components/schemas/${s}` } } } });
    const prev = {
      paths: {
        "/a/{id}": {
          parameters: [{ $ref: "#/components/parameters/ID" }],
          get: { parameters: [{ name: "n", in: "query", schema: { type: "integer" } }], responses: { 200: req("Out") } },
          post: { requestBody: req("In"), responses: { 204: {} } },
        },
      },
      components: {
        parameters: { ID: { name: "id", in: "path", schema: { type: "string" } } },
        schemas: {
          Out: { required: ["c", "m"], properties: { c: { type: "integer" }, m: { type: "string" }, id: { type: "integer" } } },
          In: { properties: { ep: { type: "integer", minimum: 0 }, kind: { type: "string", enum: ["a", "b"] } } },
        },
      },
    };
    const cur = structuredClone(prev);
    cur.components.schemas.Out.required = ["m"];
    cur.components.schemas.Out.properties.id = { type: "string" };
    cur.components.parameters.ID.schema.pattern = "^[0-9A-F]{1,16}$";
    cur.paths["/a/{id}"].get.parameters[0].schema.maximum = 9;
    cur.components.schemas.In.properties.ep.maximum = 65534;
    cur.components.schemas.In.properties.kind.enum = ["a"];
    expect(diffContracts(prev, cur)).toEqual([
      "parameter ID: narrower (pattern)",
      "GET /a/{id}: parameter n: narrower (maximum)",
      "schema Out: field c no longer required",
      "schema Out: field id: type changed from integer to string",
      "schema In: field ep: narrower (maximum)",
      "schema In: field kind: narrower (enum)",
    ]);
    // A response's range may narrow, a request's may widen, a response field may add an enum value.
    const ok = structuredClone(prev);
    ok.components.schemas.Out.properties.m.pattern = "^x$";
    ok.components.schemas.In.properties.ep.minimum = undefined;
    ok.components.schemas.In.properties.kind.enum = ["a", "b", "c"];
    expect(diffContracts(prev, ok)).toEqual([]);
  });

  it("reports a parameter or request body an old client may leave out that became required", () => {
    const body = (required) => ({ required, content: { "application/json": { schema: { type: "object" } } } });
    const prev = {
      paths: {
        "/x": {
          get: { parameters: [{ name: "q", in: "query", schema: { type: "string" } }, { $ref: "#/components/parameters/P" }], responses: { 200: {} } },
          post: { requestBody: body(false), responses: { 204: {} } },
          put: { responses: { 204: {} } },
        },
      },
      components: { parameters: { P: { name: "p", in: "query", schema: { type: "string" } } } },
    };
    const cur = structuredClone(prev);
    cur.paths["/x"].get.parameters[0].required = true;
    cur.paths["/x"].get.parameters.push({ name: "r", in: "query", required: true, schema: { type: "string" } });
    cur.paths["/x"].parameters = [{ name: "h", in: "header", required: true, schema: { type: "string" } }];
    cur.components.parameters.P.required = true;
    cur.paths["/x"].post.requestBody.required = true;
    cur.paths["/x"].put.requestBody = body(true);
    expect(diffContracts(prev, cur)).toEqual([
      "GET /x: parameter h became required",
      "GET /x: parameter q became required",
      "GET /x: parameter p became required",
      "GET /x: parameter r became required",
      "PUT /x: parameter h became required",
      "PUT /x: request body became required",
      "POST /x: parameter h became required",
      "POST /x: request body became required",
    ]);
    // An optional addition, and a requirement that was there, pass.
    const ok = structuredClone(prev);
    ok.paths["/x"].get.parameters.push({ name: "s", in: "query", schema: { type: "string" } });
    ok.paths["/x"].put.requestBody = body(false);
    expect(diffContracts(prev, ok)).toEqual([]);
    expect(diffContracts(cur, structuredClone(cur))).toEqual([]);
  });

  it("names the keywords that narrow a value", () => {
    expect(narrowed({ maximum: 10 }, { maximum: 9, minLength: 1 })).toEqual(["maximum", "minLength"]);
    expect(narrowed({ maximum: 10, pattern: "x" }, { maximum: 11, pattern: "x" })).toEqual([]);
    // An enum widened to a pattern its every value matches is wider; one
    // value outside the pattern is narrower.
    expect(narrowed({ type: "string", enum: ["a", "b-c"] }, { type: "string", pattern: "^[a-z][a-z-]*$" })).toEqual([]);
    expect(narrowed({ type: "string", enum: ["a", "B"] }, { type: "string", pattern: "^[a-z]+$" })).toEqual(["pattern"]);
  });

  it("keeps every response schema open to unknown fields (issue #27)", () => {
    expect(closedResponseSchemas(load(contract("openapi.yaml")))).toEqual([]);
  });

  it("names a closed response schema, directly or through an item type, and not a closed request body", () => {
    const doc = {
      paths: {
        "/a": {
          post: {
            requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/In" } } } },
            responses: {
              200: { content: { "application/json": { schema: { $ref: "#/components/schemas/Out" } } } },
              400: { $ref: "#/components/responses/Problem" },
            },
          },
        },
      },
      components: {
        responses: { Problem: { content: { "application/problem+json": { schema: { type: "object", additionalProperties: false } } } } },
        schemas: {
          In: { type: "object", additionalProperties: false, properties: { x: {} } },
          Out: { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Item" } } } },
          Item: { type: "object", additionalProperties: false, properties: { y: {} } },
        },
      },
    };
    expect(closedResponseSchemas(doc)).toEqual(["POST /a: response 400", "schema Item"]);
  });

  it("records every fixture's response with fields the contract names", () => {
    const doc = load(contract("openapi.yaml"));
    const dir = contract("fixtures");
    const names = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(names.length).toBeGreaterThan(80);
    for (const f of names) {
      const fixture = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"));
      expect(fixtureUnknownFields(doc, fixture), f).toEqual([]);
    }
  });

  it("reports a fixture field the contract does not name, at its path", () => {
    const doc = load(contract("openapi.yaml"));
    const fixture = JSON.parse(fs.readFileSync(`${contract("fixtures")}/node-surface.200.json`, "utf8"));
    fixture.response.body.wire = 1;
    fixture.response.body.changed[0].changes[0].why = "x";
    expect(fixtureUnknownFields(doc, fixture)).toEqual([
      "body.changed[0].changes[0]: field why is not in the contract",
      "body: field wire is not in the contract",
    ]);
    // A free object (no properties) and a map (additionalProperties schema) judge nothing.
    expect(unknownFields({}, { type: "object" }, { any: 1 })).toEqual([]);
    expect(unknownFields({}, { type: "object", additionalProperties: { type: "string" } }, { any: "1" })).toEqual([]);
  });
});

describe("contract guard: request requirements and inline objects", () => {
  const op = (reqRef, resRef) => ({
    post: {
      requestBody: { content: { "application/json": { schema: { $ref: `#/components/schemas/${reqRef}` } } } },
      responses: { 200: { content: { "application/json": { schema: { $ref: `#/components/schemas/${resRef}` } } } } },
    },
  });
  const doc = (req, res) => ({ paths: { "/x": op("Req", "Res") }, components: { schemas: { Req: req, Res: res } } });

  it("fails on a field new to a request schema and required with it (an old client does not send it)", () => {
    const prev = doc({ type: "object", properties: { a: { type: "string" } } }, { type: "object", properties: {} });
    const cur = structuredClone(prev);
    cur.components.schemas.Req.properties.b = { type: "string" };
    cur.components.schemas.Req.required = ["b"];
    expect(diffContracts(prev, cur)).toContain("schema Req: field b became required");
  });

  it("keeps a new required field of a response-only schema additive", () => {
    const prev = doc({ type: "object", properties: {} }, { type: "object", properties: { a: { type: "string" } } });
    const cur = structuredClone(prev);
    cur.components.schemas.Res.properties.b = { type: "string" };
    cur.components.schemas.Res.required = ["b"];
    expect(diffContracts(prev, cur)).toEqual([]);
  });

  it("fails on a field removed from, or no longer required in, an inline object of a response", () => {
    const inline = () => ({ type: "object", required: ["level", "other"], properties: { level: { type: "string" }, other: { type: "integer" } } });
    const prev = doc({ type: "object", properties: {} }, { type: "object", properties: { surface: inline() } });
    const cur = structuredClone(prev);
    delete cur.components.schemas.Res.properties.surface.properties.level;
    cur.components.schemas.Res.properties.surface.required = [];
    expect(diffContracts(prev, cur)).toEqual(["schema Res: field surface: field level removed", "schema Res: field surface: field other no longer required"]);
  });

  it("fails on a member that joins the required list of an inline object of a request", () => {
    const prev = doc({ type: "object", properties: { opts: { type: "object", properties: { a: { type: "string" } } } } }, { type: "object", properties: {} });
    const cur = structuredClone(prev);
    cur.components.schemas.Req.properties.opts.properties.b = { type: "integer" };
    cur.components.schemas.Req.properties.opts.required = ["a", "b"];
    expect(diffContracts(prev, cur)).toEqual(["schema Req: field opts: field a became required", "schema Req: field opts: field b became required"]);
  });

  it("on the real contract: Status.surface.level removed is a break", () => {
    const prev = load(contract("openapi.yaml"));
    const cur = structuredClone(prev);
    const surface = cur.components.schemas.Status.properties.surface;
    expect(surface.required).toContain("level");
    delete surface.properties.level;
    surface.required = surface.required.filter((r) => r !== "level");
    expect(diffContracts(prev, cur)).toEqual(["schema Status: field surface: field level removed"]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The TypeScript half of the contract: every route of the client against
// the golden fixtures the Go handler tests check the server with.
import { describe, expect, it, vi } from "vitest";
import { ApiError, createClient, REQUEST_HEADER, TOKEN_HEADER, type CommissionRequest, type DiagnoseRequest, type FabricClient, type InvokeRequest, type Update, type WriteRequest } from "./client";
import { fixture, fixtureFetch } from "../../test/support";

type Call = (c: FabricClient, body: unknown) => Promise<unknown>;

const items = (b: unknown) => (b as { items: Update[] }).items;
const label = (b: unknown) => (b as { label: string }).label;

const NODE = "0000000000000011";
/** The id a fixture's path ends with. */
const of = (name: string) => fixture(name).request.path.split("/").at(-1)!;
const withdraw = (c: FabricClient, b: { node_id_hex: string; target_software_version: number }) => c.withdrawUpdateConsent(b.node_id_hex, b.target_software_version);

// Each fixture with the client call that sends its request.
const cases: [string, Call][] = [
  ["node-status.200", (c) => c.status()],
  ["node-status.200-disabled", (c) => c.status()],
  ["node-status.200-pending", (c) => c.status()],
  ["node-fabrics.200", (c) => c.fabrics()],
  ["node-fabrics.503", (c) => c.fabrics()],
  ["node-fabrics.503-pending", (c) => c.fabrics()],
  ["node-fabric-remove.204", (c) => c.removeFabric(2)],
  ["node-fabric-remove.400", (c) => c.removeFabric(0)],
  ["node-fabric-remove.403", (c) => c.removeFabric(2)],
  ["node-pairing.200", (c) => c.pairing()],
  ["node-pairing.200-window", (c) => c.pairing()],
  ["node-pairing.403", (c) => c.pairing()],
  ["node-pairing.503", (c) => c.pairing()],
  ["node-pairing-window.200", (c, b) => c.openWindow((b as { duration_seconds: number }).duration_seconds)],
  ["node-pairing-window.400", (c, b) => c.openWindow((b as { duration_seconds: number }).duration_seconds)],
  ["node-pairing-window.409", (c, b) => c.openWindow((b as { duration_seconds: number }).duration_seconds)],
  ["node-pairing-window.503", (c, b) => c.openWindow((b as { duration_seconds: number }).duration_seconds)],
  ["node-pairing-window-close.204", (c) => c.closeWindow()],
  ["node-endpoints.200", (c) => c.endpoints()],
  ["node-endpoint.200", (c) => c.nodeEndpointDetail(2)],
  ["node-endpoint.404", (c) => c.nodeEndpointDetail(9)],
  ["node-endpoint-events.200", (c) => c.nodeEndpointEvents(2)],
  ["node-surface.200", (c) => c.surface()],
  ["node-surface.503", (c) => c.surface()],
  ["node-sessions.200", (c) => c.sessions()],
  ["node-sessions.503", (c) => c.sessions()],
  ["node-topology.200", (c) => c.topology()],
  ["node-topology.503", (c) => c.topology()],
  ["node-mdns.200", (c) => c.mdns()],
  ["node-compatibility.200", (c) => c.compatibility()],
  ["node-events.200", (c) => c.events()],
  // The diagnostic reports (0.24.0).
  ["node-diagnostic-reports.200", (c) => c.diagnosticReports()],
  ["node-diagnostic-reports.200-host-kinds", (c) => c.diagnosticReports()],
  ["node-diagnostic-reports.200-pending", (c) => c.diagnosticReports()],
  ["node-diagnostic-report.200", (c) => c.diagnosticReport("00000000000000a1", "public")],
  ["node-diagnostic-report.404", (c) => c.diagnosticReport("00000000000000ff")],
  ["node-diagnose.200", (c, b) => c.diagnose(b as DiagnoseRequest)],
  ["node-diagnose.400", (c, b) => c.diagnose(b as DiagnoseRequest)],
  ["node-diagnose.501", (c, b) => c.diagnose(b as DiagnoseRequest)],
  ["node-exposure-schema.200", (c) => c.exposureSchema()],
  ["node-exposure-schema.503", (c) => c.exposureSchema()],
  ["node-exposure.200", (c) => c.exposure()],
  ["node-exposure-apply.200", (c, b) => c.applyExposure(items(b))],
  ["node-exposure-apply.204", (c, b) => c.applyExposure(items(b))],
  ["node-exposure-apply.400", (c, b) => c.applyExposure(items(b))],
  ["node-exposure-apply.403", (c, b) => c.applyExposure(items(b))],
  ["node-exposure-preview.200", (c, b) => c.previewExposure(items(b))],
  ["node-exposure-preview.400", (c, b) => c.previewExposure(items(b))],
  ["node-maintenance-reassemble.204", (c) => c.reassemble()],
  ["node-maintenance-reassemble.503", (c) => c.reassemble()],
  ["node-maintenance-factory-reset.204", (c) => c.factoryReset()],
  ["node-maintenance-factory-reset.400", (c) => c.factoryReset()],
  // Completeness against go-fabric v0.18.0 (0.7.0).
  ["node-status.200-attestation", (c) => c.status()],
  ["node-mdns-reannounce.204", (c) => c.reannounce()],
  ["node-mdns-reannounce.503", (c) => c.reannounce()],
  ["nodes-mdns-reannounce.404", (c) => c.forNode("unknown").reannounce()],
  ["node-maintenance-erase.204", (c) => c.erase()],
  ["node-maintenance-erase.400", (c) => c.erase()],
  ["node-maintenance-erase.501", (c) => c.erase()],
  ["nodes-maintenance-erase.404", (c) => c.forNode("unknown").erase()],
  // The node selector and a keyed node's routes (0.5.0).
  ["nodes.200", (c) => c.nodes()],
  ["nodes-status.200", (c) => c.forNode("second").status()],
  ["nodes-status.404", (c) => c.forNode("unknown").status()],
  // The node registry and the configuration block (0.6.0).
  ["nodes.200-registry", (c) => c.nodes()],
  ["nodes.200-pending", (c) => c.nodes()],
  ["nodes-status.200-registry", (c) => c.forNode("kitchen").status()],
  ["node-status.200-config", (c) => c.status()],
  ["nodes-create.201", (c, b) => c.createNode(label(b))],
  ["nodes-create.400", (c, b) => c.createNode(label(b))],
  ["nodes-create.403", (c, b) => c.createNode(label(b))],
  ["nodes-create.409", (c, b) => c.createNode(label(b))],
  ["nodes-create.503", (c, b) => c.createNode(label(b))],
  ["nodes-label.204", (c, b) => c.renameNode("kitchen", label(b))],
  ["nodes-label.400", (c, b) => c.renameNode("kitchen", label(b))],
  ["nodes-label.404", (c, b) => c.renameNode("attic", label(b))],
  ["nodes-label.409", (c, b) => c.renameNode("default", label(b))],
  ["nodes-delete.204", (c) => c.deleteNode("living-room")],
  ["nodes-delete.404", (c) => c.deleteNode("attic")],
  ["nodes-delete.409", (c) => c.deleteNode("default")],
  // Operation (0.5.0).
  ["operation-info.200", (c) => c.operationInfo()],
  ["operation-info.503", (c) => c.operationInfo()],
  ["operation-log.200", (c) => c.logRecords({ since: 2 })],
  ["operation-log.400", (c) => c.logRecords({ limit: 0 })],
  ["operation-log-level.200", (c) => c.logLevel()],
  ["operation-log-level-set.200", (c, b) => c.setLogLevel((b as { level: "debug" }).level)],
  ["operation-log-level-set.400", (c, b) => c.setLogLevel((b as { level: "debug" }).level)],
  ["operation-log-level-set.403", (c, b) => c.setLogLevel((b as { level: "debug" }).level)],
  // 0.31.0
  ["exposure-apply.409", (c, b) => c.applyExposure(items(b))],
  ["exposure-apply.500-partial", (c, b) => c.applyExposure(items(b))],
  ["controller-attributes-write.409", (c, b) => c.writeAttribute(NODE, b as WriteRequest)],
  ["controller-commission.409-already", (c, b) => c.commission(b as CommissionRequest)],
  ["controller-commission.502-unconfirmed", (c, b) => c.commission(b as CommissionRequest)],
  ["controller-commission-operations.200", (c) => c.commissioningOperations()],
  ["controller-commission-operation.200", (c) => c.commissioningOperation(of("controller-commission-operation.200"))],
  ["controller-commission-cancel.204", (c) => c.cancelCommissioning(of("controller-commission-cancel.204"))],
  ["controller-commission-cancel.404", (c) => c.cancelCommissioning(of("controller-commission-cancel.404"))],
  ["controller-commission-cancel.409", (c) => c.cancelCommissioning(of("controller-commission-cancel.409"))],
  ["controller-node.502-asleep", (c, b) => c.invokeCommand("0000000000000012", b as InvokeRequest)],
  ["controller-node.409-wake-busy", (c, b) => c.invokeCommand("0000000000000012", b as InvokeRequest, "op-more")],
  ["controller-node.409-wake-cancelled", (c, b) => c.invokeCommand("0000000000000012", b as InvokeRequest, "op-cancelled")],
  ["controller-node.409-wake-node-gone", (c, b) => c.invokeCommand("0000000000000012", b as InvokeRequest, "op-gone")],
  ["controller-wake-operation.200-unattended", (c) => c.getWakeOperation(of("controller-wake-operation.200-unattended"))],
  ["controller-wake-operations.200", (c) => c.listWakeOperations()],
  ["controller-wake-operation.200", (c) => c.getWakeOperation(of("controller-wake-operation.200"))],
  ["controller-wake-cancel.204", (c) => c.cancelWakeOperation(of("controller-wake-cancel.204"))],
  ["controller-wake-cancel.404", (c) => c.cancelWakeOperation(of("controller-wake-cancel.404"))],
  ["controller-wake-cancel.409", (c) => c.cancelWakeOperation(of("controller-wake-cancel.409"))],
  ["controller-links-operations.200", (c) => c.linkOperations()],
  ["controller-forget.204-confirmed", (c) => c.forgetNode(NODE, { withoutDevice: true })],
  ["controller-update-withdraw.204", (c, b) => withdraw(c, b as { node_id_hex: string; target_software_version: number })],
];

describe("client against the contract fixtures", () => {
  it.each(cases)("%s", async (name, call) => {
    const f = fixture(name);
    const ff = fixtureFetch([name]);
    const client = createClient("/api/v1", ff.fetch);
    const token = f.request.headers?.[TOKEN_HEADER];
    client.setToken(token);
    const result = call(client, f.request.body);
    if (f.response.status >= 400) {
      const err = await result.then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(f.response.status);
      expect((err as ApiError).problem?.code).toBe((f.response.body as { code: string }).code);
    } else if (name === "node-exposure-apply.200") {
      expect(await result).toBe((f.response.body as { applied: number }).applied);
    } else if (f.response.status === 204) {
      expect(await result).toBe(name === "node-exposure-apply.204" ? 0 : undefined);
    } else {
      expect(await result).toEqual(f.response.body);
    }
    // A status whose token is not the one sent is repeated once with it.
    const answered = (f.response.body as { csrf_token?: string } | undefined)?.csrf_token;
    const again = f.response.status === 200 && answered !== undefined && answered !== token;
    expect(ff.sent).toHaveLength(again ? 2 : 1);
    if (again) expect(ff.sent[1].headers[TOKEN_HEADER]).toBe(answered);
    const sent = ff.sent[0];
    expect(`${sent.method} ${sent.path}`).toBe(`${f.request.method} /api/v1${f.request.path}`);
    expect(sent.headers[TOKEN_HEADER]).toBe(token);
    // The factory-reset and erase refusals are the server's answers to a
    // body this client never sends; every other request body is the
    // fixture's.
    if (name !== "node-maintenance-factory-reset.400" && name !== "node-maintenance-erase.400") expect(sent.body).toEqual(f.request.body);
  });

  it("takes the admin token from the status of token mode", async () => {
    const ff = fixtureFetch(["node-pairing-window-close.204"]);
    ff.routes.set("GET /api/v1/node/status", {
      route: "GET /node/status",
      request: { method: "GET", path: "/node/status" },
      response: { status: 200, body: { ...(fixture("node-status.200").response.body as object), csrf_token: "abc" } },
    });
    const client = createClient("/api/v1/", ff.fetch);
    await client.status();
    await client.closeWindow();
    expect(ff.sent[1].headers[TOKEN_HEADER]).toBe("abc");
    expect(ff.sent[0].headers[TOKEN_HEADER]).toBeUndefined();
    expect(client.streamUrl()).toBe("/api/v1/node/stream");
  });

  it("drops every trailing slash of the base and keeps the inner ones", () => {
    const client = createClient("/api/v1///", fixtureFetch([]).fetch);
    expect(client.streamUrl()).toBe("/api/v1/node/stream");
    expect(createClient("/a//b", fixtureFetch([]).fetch).streamUrl()).toBe("/a//b/node/stream");
  });

  it("trims the base in linear time, whatever its slashes", () => {
    // A regex /\/+$/ is quadratic on many inner slashes: ~11 s here.
    const base = "a" + "/".repeat(200_000) + "x";
    const start = performance.now();
    const client = createClient(base, fixtureFetch([]).fetch);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(client.streamUrl()).toBe(`${base}/node/stream`);
  });

  it("sends since and limit as the event routes' query", async () => {
    const ff = fixtureFetch([]);
    const client = createClient("/api/v1", ff.fetch);
    await client.nodeEndpointEvents(2, { since: 8, limit: 5 }).catch(() => undefined);
    await client.controllerNodeEvents("0000000000000011", { since: 43 }).catch(() => undefined);
    expect(ff.sent.map((s) => s.path)).toEqual(["/api/v1/node/endpoints/2/events?since=8&limit=5", "/api/v1/controller/nodes/0000000000000011/events?since=43"]);
  });

  it("addresses a keyed node's routes and shares the token with it", async () => {
    const ff = fixtureFetch(["nodes-status.200"]);
    const client = createClient("/api/v1", ff.fetch);
    const second = client.forNode("second");
    expect(second.nodeKey).toBe("second");
    expect(client.nodeKey).toBeUndefined();
    expect(client.forNode("second")).toBe(second);
    expect(second.forNode()).toBe(client);
    expect(client.forNode("")).toBe(client);
    await second.status();
    await second.closeWindow().catch(() => undefined);
    await client.closeWindow().catch(() => undefined);
    expect(ff.sent.map((s) => `${s.method} ${s.path} ${s.headers[TOKEN_HEADER] ?? "-"}`)).toEqual([
      "GET /api/v1/nodes/second/status -",
      "GET /api/v1/nodes/second/status test-token",
      "POST /api/v1/nodes/second/pairing/window/close test-token",
      "POST /api/v1/node/pairing/window/close test-token",
    ]);
    expect(second.streamUrl()).toBe("/api/v1/nodes/second/stream");
    expect(client.logStreamUrl()).toBe("/api/v1/operation/log/stream");
  });

  // No hand-kept list of admin routes; the headers go on every request.
  it("sends the request header and the token on every request to a same-origin base", async () => {
    const ff = fixtureFetch(["node-status.200", "node-fabrics.200", "node-sessions.200"]);
    const client = createClient("/api/v1", ff.fetch);
    await client.status();
    client.setToken("secret");
    await client.fabrics();
    await client.sessions();
    expect(ff.sent.map((s) => [s.headers[REQUEST_HEADER], s.headers[TOKEN_HEADER]])).toEqual([
      ["1", undefined],
      ["1", "secret"],
      ["1", "secret"],
    ]);
  });

  // The token follows no base of another origin.
  it("sends the request header but no token to a base of another origin", async () => {
    const seen: Record<string, string>[] = [];
    const client = createClient("https://elsewhere.example/api/v1", async (_u, init) => {
      seen.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(null, { status: 204 });
    });
    client.setToken("secret");
    await client.closeWindow();
    expect(seen[0][REQUEST_HEADER]).toBe("1");
    expect(seen[0][TOKEN_HEADER]).toBeUndefined();
    // Under a page: an absolute base of the page's own origin gets the token, another does not.
    vi.stubGlobal("location", new URL("http://ui.test/app/"));
    try {
      const fetchImpl = async (_u: string, init?: RequestInit) => {
        seen.push((init?.headers ?? {}) as Record<string, string>);
        return new Response(null, { status: 204 });
      };
      for (const base of ["http://ui.test/api/v1", "./api/v1", "http://ui.test:8080/api/v1"]) {
        const c = createClient(base, fetchImpl);
        c.setToken("secret");
        await c.closeWindow();
      }
    } finally {
      vi.unstubAllGlobals();
    }
    expect(seen.slice(1).map((h) => h[TOKEN_HEADER])).toEqual(["secret", "secret", undefined]);
  });

  it("sends an event cursor beyond 2^53 as since_str (0.10.0)", async () => {
    const seen: string[] = [];
    const client = createClient("/api/v1", async (url) => {
      seen.push(url);
      return new Response(JSON.stringify({ events: [] }), { status: 200 });
    });
    await client.nodeEndpointEvents(1, { since: "18446744073709551615", limit: 5 });
    await client.nodeEndpointEvents(1, { since: 7 });
    expect(seen).toEqual(["/api/v1/node/endpoints/1/events?since_str=18446744073709551615&limit=5", "/api/v1/node/endpoints/1/events?since=7"]);
  });

  it("keeps a 64-bit id exact in its hex twin", async () => {
    const ff = fixtureFetch(["node-sessions.200"]);
    const s = await createClient("/api/v1", ff.fetch).sessions();
    expect(s.sessions[0].local_node_id_hex).toBe("B2C3D4E5F6071829");
    expect(Number.isSafeInteger(s.sessions[0].local_node_id)).toBe(false);
  });
});

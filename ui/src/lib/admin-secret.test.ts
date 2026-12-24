// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The host's admin secret (contract 0.18.0, Options.AdminSecret): the
// status hands out no token; the client sends the user's entry in the token
// header, a status with admin false or a 403 forbidden drops it and tells
// the listeners, and no refusal is repaired by a status reload.
import { describe, expect, it, vi } from "vitest";
import { body } from "../test/support";
import { createClient, TOKEN_HEADER, type AdminSecretNeed, type ControllerStatus, type Status } from "./api/client";

const SECRET = "right-secret";
const NODE = body<Status>("node-status.200-admin-secret");
const CONTROLLER = body<ControllerStatus>("controller-status.200-admin-secret");

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const forbidden = () => json({ code: "forbidden", title: "Admin rights required", status: 403, type: "x" }, 403);
const tokenOf = (init?: RequestInit) => ((init?.headers ?? {}) as Record<string, string>)[TOKEN_HEADER];
const sse = () => new Response(new ReadableStream<Uint8Array>(), { status: 200, headers: { "Content-Type": "text/event-stream" } });

/** A server that takes SECRET: the statuses answer admin by it, every other route 403 without it. */
function secretServer() {
  const seen: string[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const sent = tokenOf(init);
    seen.push(`${url.replace("/api/v1", "")} ${sent ?? "-"}`);
    const admin = sent === SECRET;
    if (url.endsWith("/node/status")) return json({ ...NODE, admin });
    if (url.endsWith("/controller/status")) return json({ ...CONTROLLER, admin });
    if (!admin) return forbidden();
    return url.endsWith("/stream") ? sse() : json({ fabrics: [] });
  };
  return { fetchImpl, seen };
}

function listen(client: ReturnType<typeof createClient>) {
  const needs: AdminSecretNeed[] = [];
  const off = client.onAdminSecret!((n) => needs.push(n));
  return { needs, off };
}

describe("0.18.0: the host's admin secret", () => {
  it("the fixtures: admin_secret, admin false, no csrf_token", () => {
    for (const s of [NODE, CONTROLLER]) {
      expect(s.admin_secret).toBe(true);
      expect(s.admin).toBe(false);
      expect(s.csrf_token).toBeUndefined();
    }
  });

  it("a status without the secret says it is required; no token is taken from it", async () => {
    const s = secretServer();
    const client = createClient("/api/v1", s.fetchImpl);
    const l = listen(client);
    const st = await client.status();
    expect(st.admin).toBe(false);
    expect(l.needs).toEqual(["required"]);
    expect(client.currentToken!()).toBeUndefined();
    // Not repeated: there is no token to repeat it with.
    expect(s.seen).toEqual(["/node/status -"]);
  });

  it("the secret entered is sent on every request and the status admits it", async () => {
    const s = secretServer();
    const client = createClient("/api/v1", s.fetchImpl);
    const l = listen(client);
    client.setToken(SECRET);
    expect((await client.controllerStatus()).admin).toBe(true);
    await client.fabrics();
    expect(l.needs).toEqual([]);
    expect(s.seen).toEqual([`/controller/status ${SECRET}`, `/node/fabrics ${SECRET}`]);
  });

  it("a wrong secret: the status drops it and says rejected", async () => {
    const s = secretServer();
    const client = createClient("/api/v1", s.fetchImpl);
    const l = listen(client);
    client.setToken("wrong");
    expect((await client.status()).admin).toBe(false);
    expect(l.needs).toEqual(["rejected"]);
    expect(client.currentToken!()).toBeUndefined();
  });

  it("a 403 to a request with the secret drops it, says rejected and reloads no token", async () => {
    const s = secretServer();
    const client = createClient("/api/v1", s.fetchImpl);
    const l = listen(client);
    await client.status();
    l.needs.length = 0;
    client.setToken("rotated");
    await expect(client.fabrics()).rejects.toMatchObject({ status: 403 });
    expect(l.needs).toEqual(["rejected"]);
    expect(client.currentToken!()).toBeUndefined();
    // No status reload as in token mode: the only status read is the first.
    expect(s.seen).toEqual(["/node/status -", "/node/fabrics rotated"]);
  });

  it("a refusal of an older secret leaves a newer entry in place", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const s = secretServer();
    const client = createClient("/api/v1", async (url, init) => {
      if (url.endsWith("/node/fabrics")) await gate;
      return s.fetchImpl(url, init);
    });
    await client.status();
    const l = listen(client);
    client.setToken("old");
    const pending = client.fabrics();
    client.setToken(SECRET);
    release();
    await expect(pending).rejects.toMatchObject({ status: 403 });
    expect(client.currentToken!()).toBe(SECRET);
    expect(l.needs).toEqual([]);
  });

  it("a stream refused 403 drops the secret and says rejected, without a reopen", async () => {
    const s = secretServer();
    const client = createClient("/api/v1", s.fetchImpl);
    await client.status();
    const l = listen(client);
    client.setToken("wrong");
    const events: string[] = [];
    const src = client.openStream(client.controllerStreamUrl());
    src.addEventListener("error", () => events.push("error"));
    await vi.waitFor(() => expect(events).toEqual(["error"]));
    expect(l.needs).toEqual(["rejected"]);
    expect(s.seen).toEqual(["/node/status -", "/controller/stream wrong"]);
    src.close();
  });

  it("a 429 too_many_attempts drops the secret and says throttled, on a request and on a stream", async () => {
    const throttled = () => json({ code: "too_many_attempts", title: "Too many attempts", status: 429, type: "x" }, 429);
    const seen: string[] = [];
    const client = createClient("/api/v1", async (url, init) => {
      seen.push(`${url.replace("/api/v1", "")} ${tokenOf(init) ?? "-"}`);
      if (url.endsWith("/node/status")) return json({ ...NODE, admin: false });
      return throttled();
    });
    await client.status();
    const l = listen(client);
    client.setToken(SECRET);
    await expect(client.fabrics()).rejects.toMatchObject({ status: 429 });
    expect(l.needs).toEqual(["throttled"]);
    expect(client.currentToken!()).toBeUndefined();
    client.setToken(SECRET);
    const events: string[] = [];
    const src = client.openStream(client.controllerStreamUrl());
    src.addEventListener("error", () => events.push("error"));
    await vi.waitFor(() => expect(events).toEqual(["error"]));
    expect(l.needs).toEqual(["throttled", "throttled"]);
    expect(seen).toEqual(["/node/status -", `/node/fabrics ${SECRET}`, `/controller/stream ${SECRET}`]);
    src.close();
  });

  it("unsubscribed, a listener hears nothing", async () => {
    const client = createClient("/api/v1", secretServer().fetchImpl);
    const l = listen(client);
    l.off();
    await client.status();
    expect(l.needs).toEqual([]);
  });
});

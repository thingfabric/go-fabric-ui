// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The standalone shell's probes and streams.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { body as fixtureBody, fixtureFetch } from "../test/support";
import App from "./App.svelte";
import { secretKey } from "./secret";

type Source = { url: string; closed: boolean; addEventListener: () => void; close: () => void };
let sources: Source[] = [];

beforeEach(() => {
  sources = [];
  location.hash = "";
  vi.stubGlobal(
    "EventSource",
    vi.fn(function (url: string) {
      const src: Source = {
        url,
        closed: false,
        addEventListener: () => {},
        close() {
          this.closed = true;
        },
      };
      sources.push(src);
      return src;
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A fetch over the fixtures under the shell's base; `override` answers first when it returns a response. */
function serve(names: string[], override: (url: string) => Response | undefined = () => undefined) {
  const ff = fixtureFetch(names, "./api/v1");
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => override(url) ?? ff.fetch(url, init));
  vi.stubGlobal("fetch", fetchImpl);
  return fetchImpl;
}


// The streams the shell reads through fetch (0.10.0): each request to a
// stream URL answers an event stream that stays open until it is aborted.
type Stream = { url: string; signal?: AbortSignal; headers: Record<string, string> };
let streams: Stream[] = [];
function streamAnswer(url: string, init?: RequestInit): Response | undefined {
  if (!url.endsWith("/stream")) return undefined;
  streams.push({ url, signal: init?.signal ?? undefined, headers: (init?.headers ?? {}) as Record<string, string> });
  return new Response(new ReadableStream(), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}
const live = (suffix: string) => streams.filter((s) => s.url.endsWith(suffix) && !s.signal?.aborted);

describe("a failed probe is repeated", () => {
  it("shows the controller family once its status answers after a 502", async () => {
    let calls = 0;
    serve(["controller-status.200", "controller-nodes.200"], (url) => {
      if (url.endsWith("/controller/status") && calls++ === 0) return new Response("<html>502</html>", { status: 502 });
      return undefined;
    });
    render(App);
    // The node probe answers 404 (no fixture), the controller's 502: undecided.
    expect(await screen.findByText("The server did not answer. The page tries again by itself.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { name: "Controller" })).toBeInTheDocument(), { timeout: 4000 });
    // The 502, the answer without the token, its repeat with it.
    expect(calls).toBe(3);
  });
});

describe("a family's stream only while its pages are shown", () => {
  it("opens the node stream on the node family and the controller stream on the controller family, not both", async () => {
    streams = [];
    serve(["node-status.200", "nodes.200", "controller-status.200", "controller-nodes.200"]);
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const base = inner.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    inner.mockImplementation(async (url: string, init?: RequestInit) => streamAnswer(url, init) ?? base(url, init));
    render(App);
    await waitFor(() => expect(live("/node/stream")).toHaveLength(1));
    expect(live("/controller/stream")).toHaveLength(0);
    // Read through fetch with the request header, not EventSource.
    expect(live("/node/stream")[0].headers["X-Fabric-UI"]).toBe("1");
    expect(sources).toHaveLength(0);
    location.hash = "#/controller/nodes";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => expect(live("/controller/stream")).toHaveLength(1));
    expect(live("/node/stream")).toHaveLength(0);
  });
});

describe("gated pages (0.10.0): a request without admin rights", () => {
  const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

  it("sees the node family's status and pairing tabs only, and no controller family", async () => {
    serve(["nodes.200"], (url) => {
      if (url.endsWith("/node/status")) return json(200, { ...fixtureBody<object>("node-status.200"), admin: false, csrf_token: undefined });
      if (url.endsWith("/controller/status")) return json(200, { ...fixtureBody<object>("controller-status.200"), admin: false, csrf_token: undefined });
      return undefined;
    });
    location.hash = "#/node/fabrics";
    render(App);
    expect(await screen.findByTestId("node-status")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pair" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Fabrics" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Controller" })).toBeNull();
  });

  it("sees the notice on the controller family alone", async () => {
    serve([], (url) => (url.endsWith("/controller/status") ? json(200, { ...fixtureBody<object>("controller-status.200"), admin: false, csrf_token: undefined }) : undefined));
    render(App);
    expect(await screen.findByTestId("denied")).toHaveAttribute("data-code", "forbidden");
    expect(screen.queryByRole("link", { name: "Nodes" })).toBeNull();
  });

  it("a refused address is a notice, and the shell does not ask at once again", async () => {
    let calls = 0;
    serve([], (url) => {
      if (!url.endsWith("/status")) return undefined;
      calls++;
      return json(403, { code: "host_not_allowed", title: "Host not allowed", status: 403, type: "x" });
    });
    render(App);
    expect(await screen.findByTestId("denied")).toHaveAttribute("data-code", "host_not_allowed");
    const seen = calls;
    await new Promise((r) => setTimeout(r, 1500));
    expect(calls).toBe(seen);
  });
});

describe("a first answer that does not last", () => {
  afterEach(() => vi.useRealTimers());
  const early = (status: number) => () => new Response("<html>", { status });

  for (const status of [403, 404]) {
    it(`asks again after a ${status}, and shows the families once they answer`, async () => {
      vi.useFakeTimers();
      let away = true;
      serve(["node-status.200", "nodes.200", "controller-status.200", "controller-nodes.200"], (url) => (away && !url.endsWith("/stream") ? early(status)() : undefined));
      render(App);
      await vi.advanceTimersByTimeAsync(500);
      expect(status === 403 ? screen.queryByTestId("denied") : screen.queryByText(/neither|no /i)).not.toBeNull();
      away = false;
      await vi.advanceTimersByTimeAsync(5500);
      expect(screen.queryByTestId("denied")).toBeNull();
      expect(screen.queryByTestId("node-status")).not.toBeNull();
      expect(screen.queryByRole("link", { name: "Controller" })).not.toBeNull();
    });
  }

  it("asks at once when the page is looked at again", async () => {
    vi.useFakeTimers();
    let away = true;
    serve(["node-status.200", "nodes.200"], (url) => (away && !url.endsWith("/stream") ? early(403)() : undefined));
    render(App);
    // Long after the start the pauses are long, too.
    await vi.advanceTimersByTimeAsync(3_600_000);
    away = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(50);
    expect(screen.queryByTestId("denied")).toBeNull();
    expect(screen.queryByTestId("node-status")).not.toBeNull();
  });

  it("asks no more for a family the host does not serve beside one it does", async () => {
    vi.useFakeTimers();
    const fetchImpl = serve(["node-status.200", "nodes.200"]);
    render(App);
    await vi.advanceTimersByTimeAsync(500);
    const asked = () => fetchImpl.mock.calls.filter(([u]) => u.endsWith("/controller/status")).length;
    const before = asked();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(asked()).toBe(before);
  });

  it("asks no more for a family that was refused first and is not served after all", async () => {
    vi.useFakeTimers();
    let status = 403;
    const fetchImpl = serve(["controller-status.200", "controller-nodes.200"], (url) => (url.endsWith("/node/status") ? early(status)() : undefined));
    render(App);
    await vi.advanceTimersByTimeAsync(500);
    status = 404;
    await vi.advanceTimersByTimeAsync(60_000);
    const asked = () => fetchImpl.mock.calls.filter(([u]) => u.endsWith("/node/status")).length;
    const before = asked();
    expect(before).toBeGreaterThan(1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(asked()).toBe(before);
    expect(screen.queryByTestId("denied")).toBeNull();
  });

  it("repeats no failed read of the node list after the shell is gone", async () => {
    vi.useFakeTimers();
    const fetchImpl = serve(["node-status.200"], (url) => (url.endsWith("/nodes") ? early(502)() : undefined));
    const reads = () => fetchImpl.mock.calls.filter(([u]) => u.endsWith("/nodes")).length;
    const view = render(App);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads()).toBeGreaterThan(1);
    view.unmount();
    const before = reads();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(reads()).toBe(before);
  });

  it("asks nothing after the shell is gone", async () => {
    vi.useFakeTimers();
    const fetchImpl = serve([], early(403));
    const view = render(App);
    await vi.advanceTimersByTimeAsync(500);
    view.unmount();
    const before = fetchImpl.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchImpl.mock.calls.length).toBe(before);
  });
});

describe("an inherited name is no page", () => {
  it("#/controller/__proto__ shows the nodes page", async () => {
    serve(["controller-status.200", "controller-nodes.200"]);
    location.hash = "#/controller/__proto__";
    render(App);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Controller" })).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("link", { name: "Nodes", current: "page" })).toBeInTheDocument());
    // The nodes page itself renders (its node list).
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
  });

  it("#/node/<default key>/constructor shows the status page", async () => {
    serve(["node-status.200", "nodes.200"]);
    location.hash = "#/node/default/constructor";
    render(App);
    expect(await screen.findByTestId("node-status")).toBeInTheDocument();
  });
});

describe("one probe chain, none after the shell is gone", () => {
  it("a probe in flight when the shell is destroyed schedules no retry", async () => {
    let calls = 0;
    serve([]);
    const fetchImpl = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const inner = fetchImpl.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    // The controller probe answers 502 after 100 ms.
    fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/controller/status")) {
        calls++;
        await new Promise((r) => setTimeout(r, 100));
        return new Response("<html>502</html>", { status: 502 });
      }
      return inner(url, init);
    });
    const view = render(App);
    await waitFor(() => expect(calls).toBe(1));
    view.unmount();
    await new Promise((r) => setTimeout(r, 1500));
    expect(calls).toBe(1);
  });

  it("a probe answered after the shell is destroyed asks for nothing more", async () => {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const fetchImpl = serve(["node-status.200", "nodes.200"]);
    const inner = fetchImpl.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/node/status")) await held;
      return inner(url, init);
    });
    const view = render(App);
    await waitFor(() => expect(fetchImpl.mock.calls.some(([u]) => u.endsWith("/node/status"))).toBe(true));
    view.unmount();
    const before = fetchImpl.mock.calls.length;
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchImpl.mock.calls.slice(before).map(([u]) => u)).toEqual([]);
  });
});

describe("the Operation page waits for the probes", () => {
  it("reads no log while the node status is still unanswered", async () => {
    let release = () => {};
    const statusHeld = new Promise<void>((r) => (release = r));
    const fetchImpl = serve(["node-status.200", "operation-info.200"]);
    const inner = fetchImpl.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/node/status")) await statusHeld;
      return streamAnswer(url, init) ?? inner(url, init);
    });
    location.hash = "#/node/endpoints";
    render(App);
    await waitFor(() => expect(fetchImpl.mock.calls.some(([u]) => String(u).endsWith("/operation/info"))).toBe(true));
    await new Promise((r) => setTimeout(r, 100));
    expect(fetchImpl.mock.calls.filter(([u]) => String(u).includes("/operation/log"))).toEqual([]);
    release();
    expect(await screen.findByRole("heading", { name: "Node" })).toBeInTheDocument();
    expect(fetchImpl.mock.calls.filter(([u]) => String(u).includes("/operation/log"))).toEqual([]);
  });
});

describe("a refused stream is shown", () => {
  const refused = () =>
    new Response(JSON.stringify({ code: "forbidden", title: "Admin rights required", status: 403, type: "x" }), {
      status: 403,
      headers: { "Content-Type": "application/problem+json" },
    });

  it("the node family says its live updates stopped", async () => {
    serve(["node-status.200", "nodes.200"], (url) => (url.endsWith("/stream") ? refused() : undefined));
    render(App);
    expect(await screen.findByTestId("node-status")).toBeInTheDocument();
    expect(await screen.findByTestId("stream-denied")).toHaveTextContent("Live updates stopped");
  });

  it("the controller family says its live updates stopped while the status still grants admin rights", async () => {
    serve(["controller-status.200", "controller-nodes.200"], (url) => (url.endsWith("/stream") ? refused() : undefined));
    location.hash = "#/controller/nodes";
    render(App);
    expect(await screen.findByTestId("stream-denied")).toHaveTextContent("Live updates stopped");
    expect(screen.getByRole("link", { name: "Nodes" })).toBeInTheDocument();
  });
});

describe("the Operation tab only when GET /operation/info answered", () => {
  const stream = () => new Response(new ReadableStream(), { status: 200, headers: { "Content-Type": "text/event-stream" } });
  for (const [name, answer] of [
    ["a network error", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["a proxy's 502", () => Promise.resolve(new Response("<html>502</html>", { status: 502 }))],
  ] as const) {
    it(`${name} shows no Operation tab`, async () => {
      serve(["node-status.200", "nodes.200"]);
      const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
      const base = inner.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
      inner.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/operation/info")) return answer();
        if (url.endsWith("/stream")) return stream();
        return base(url, init);
      });
      render(App);
      expect(await screen.findByRole("heading", { name: "Node" })).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 100));
      expect(screen.queryAllByText("Operation")).toEqual([]);
    });
  }

  it("an undecided answer is asked again, and the tab shows once it answers", async () => {
    let calls = 0;
    serve(["node-status.200", "nodes.200", "operation-info.200"]);
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const base = inner.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    inner.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/operation/info") && calls++ === 0) return new Response("<html>502</html>", { status: 502 });
      if (url.endsWith("/stream")) return stream();
      return base(url, init);
    });
    render(App);
    expect(await screen.findByRole("heading", { name: "Node" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Operation" }, { timeout: 3000 })).toBeInTheDocument();
    expect(calls).toBe(2);
  });
});

describe("the onboarding inventory's tab (0.13.0)", () => {
  it("shows while the host serves the inventory, and its route opens the page", async () => {
    serve(["controller-status.200-onboarding", "controller-nodes.200-onboarding", "controller-inventory.200"], streamAnswer);
    location.hash = "#/controller/inventory";
    render(App);
    const tab = await screen.findByRole("link", { name: "Inventory" });
    expect(tab.getAttribute("href")).toBe("#/controller/inventory");
    expect(await screen.findByText("Onboarding codes")).toBeInTheDocument();
  });

  it("is hidden in token mode, where the host serves no code", async () => {
    serve(["controller-status.200", "controller-nodes.200"], streamAnswer);
    location.hash = "#/controller/nodes";
    render(App);
    await screen.findByRole("heading", { name: "Controller" });
    expect(screen.queryByRole("link", { name: "Inventory" })).toBeNull();
  });
});

describe("a question over a switch of the node", () => {
  it("closes with the page that asked it and sends nothing", async () => {
    const nodes = { nodes: [{ key: "default", label: "Home", enabled: true, state: "running" }, { key: "kitchen", label: "Kitchen", enabled: true, state: "running" }] };
    const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    const fetchImpl = serve([], (url) => {
      if (url.endsWith("/nodes")) return ok(nodes);
      if (url.endsWith("/status") && !url.includes("/controller/")) return ok(fixtureBody("node-status.200"));
      if (url.endsWith("/fabrics")) return ok(fixtureBody("node-fabrics.200"));
      return streamAnswer(url);
    });
    location.hash = "#/node/kitchen/fabrics";
    render(App);
    await fireEvent.click(await screen.findByRole("button", { name: "Remove all pairings" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Kitchen");
    location.hash = "#/node/fabrics";
    window.dispatchEvent(new Event("hashchange"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(fetchImpl.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET")).toEqual([]);
  });
});

describe("the host's admin secret (0.18.0)", () => {
  const ENTRY = "right-entry-0123456789";
  const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
  // A controller-only host that takes ENTRY: the status answers admin by
  // it, the nodes and the stream 403 without it.
  function secretHost(secret = ENTRY) {
    serve(["controller-status.200-admin-secret", "controller-nodes.200"]);
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const base = inner.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    inner.mockImplementation(async (url: string, init?: RequestInit) => {
      const ok = ((init?.headers ?? {}) as Record<string, string>)["X-Fabric-UI-Token"] === secret;
      if (url.endsWith("/controller/status") && ok) return json(200, { ...fixtureBody<object>("controller-status.200"), csrf_token: undefined, admin: true, admin_secret: true });
      if (url.endsWith("/controller/status")) return base(url, init);
      if (!ok) return json(403, { code: "forbidden", title: "Admin rights required", status: 403, type: "x" });
      return streamAnswer(url, init) ?? base(url, init);
    });
  }
  async function enter(value: string) {
    await fireEvent.input(screen.getByLabelText("Admin secret"), { target: { value } });
    await fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  }
  beforeEach(() => {
    streams = [];
    sessionStorage.clear();
    location.hash = "#/controller/nodes";
  });

  it("asks once, refuses a wrong entry, and keeps the right one for the tab", async () => {
    secretHost();
    render(App);
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    expect(live("/controller/stream")).toHaveLength(0);
    await enter("wrong");
    expect(await screen.findByTestId("admin-login-rejected")).toBeInTheDocument();
    expect(sessionStorage.getItem(secretKey())).toBeNull();
    // The refused entry is cleared once its check is done.
    await waitFor(() => expect((screen.getByLabelText("Admin secret") as HTMLInputElement).value).toBe(""));
    await enter(ENTRY);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-login")).toBeNull();
    expect(sessionStorage.getItem(secretKey())).toBe(ENTRY);
    await waitFor(() => expect(live("/controller/stream")).toHaveLength(1));
    expect(live("/controller/stream")[0].headers["X-Fabric-UI-Token"]).toBe(ENTRY);
  });

  it("a stored secret is sent from the start: no form", async () => {
    sessionStorage.setItem(secretKey(), ENTRY);
    secretHost();
    render(App);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-login")).toBeNull();
  });

  it("a throttled entry says so and is not kept", async () => {
    secretHost();
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const base = inner.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    inner.mockImplementation(async (url: string, init?: RequestInit) => {
      if (((init?.headers ?? {}) as Record<string, string>)["X-Fabric-UI-Token"])
        return new Response(JSON.stringify({ code: "too_many_attempts", title: "Too many attempts", status: 429, type: "x" }), { status: 429, headers: { "Retry-After": "30" } });
      return base(url, init);
    });
    render(App);
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    await enter(ENTRY);
    expect(await screen.findByTestId("admin-login-throttled")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-login-rejected")).toBeNull();
    expect(sessionStorage.getItem(secretKey())).toBeNull();
  });

  it("a stored secret the host no longer takes is dropped and the form asks again", async () => {
    sessionStorage.setItem(secretKey(), "rotated");
    secretHost();
    render(App);
    expect(await screen.findByTestId("admin-login-rejected")).toBeInTheDocument();
    expect(sessionStorage.getItem(secretKey())).toBeNull();
  });

  it("an entry nobody answered is not kept: the form stays and says so", async () => {
    secretHost();
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const base = inner.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    render(App);
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    for (const broken of [async () => new Response("<html>502</html>", { status: 502 }), () => Promise.reject(new TypeError("Failed to fetch"))]) {
      inner.mockImplementation(broken);
      await enter(ENTRY);
      expect(await screen.findByTestId("admin-login-unanswered")).toBeInTheDocument();
      expect(screen.getByTestId("admin-login")).toBeInTheDocument();
      expect(sessionStorage.length).toBe(0);
      // The same entry again, without typing it once more.
      await waitFor(() => expect(screen.getByRole("button", { name: "Sign in" })).not.toBeDisabled());
    }
    inner.mockImplementation(base);
    await fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    expect(sessionStorage.getItem(secretKey())).toBe(ENTRY);
  });

  it("an entry a header cannot carry is refused unsent, and a stored one is ignored", async () => {
    sessionStorage.setItem(secretKey(), "right-entry-\u20ac-0123456789");
    secretHost();
    render(App);
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const calls = inner.mock.calls.length;
    for (const bad of ["right-entry-\u20ac-0123456789", "right\u200bentry", "two words"]) {
      await enter(bad);
      expect(await screen.findByTestId("admin-login-invalid")).toBeInTheDocument();
    }
    expect(inner.mock.calls.length).toBe(calls);
    await enter(ENTRY);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
  });

  it("Sign out drops the secret, empties the stores, closes the stream and asks again", async () => {
    secretHost();
    render(App);
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    await enter(ENTRY);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    await waitFor(() => expect(live("/controller/stream")).toHaveLength(1));
    await fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-login-rejected")).toBeNull();
    expect(screen.queryByText("Kitchen")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(live("/controller/stream")).toHaveLength(0);
    // Nothing of the session before is sent with the next entry.
    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const calls = inner.mock.calls.length;
    await enter("wrong");
    expect(await screen.findByTestId("admin-login-rejected")).toBeInTheDocument();
    await waitFor(() => expect((screen.getByLabelText("Admin secret") as HTMLInputElement).value).toBe(""));
    for (const [, init] of inner.mock.calls.slice(calls)) expect(((init as RequestInit)?.headers as Record<string, string>)["X-Fabric-UI-Token"]).not.toBe(ENTRY);
    await enter(ENTRY);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    await waitFor(() => expect(live("/controller/stream")).toHaveLength(1));
  });

  it("asks before Sign out drops what was typed; a refused secret keeps it", async () => {
    secretHost();
    location.hash = "#/controller/commission";
    render(App);
    await screen.findByTestId("admin-login");
    await enter(ENTRY);
    const code = () => screen.findByLabelText<HTMLInputElement>("Pairing code");
    await fireEvent.input(await code(), { target: { value: "34970112332" } });
    await fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("admin-login")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect((await code()).value).toBe("34970112332");

    const inner = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const ok = inner.getMockImplementation()!;
    inner.mockImplementation(async () => new Response(JSON.stringify({ code: "forbidden", title: "x", status: 403, type: "x" }), { status: 403 }));
    await fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
    inner.mockImplementation(ok);
    await screen.findByTestId("admin-login");
    await enter(ENTRY);
    expect((await code()).value).toBe("34970112332");

    await fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const yes = await screen.findByRole("button", { name: "Discard and go on" });
    await waitFor(() => expect(yes).toBeEnabled());
    await fireEvent.click(yes);
    await screen.findByTestId("admin-login");
    await enter(ENTRY);
    expect((await code()).value).toBe("");
  });

  it("no Sign out where the host takes no secret", async () => {
    serve(["controller-status.200", "controller-nodes.200"], (url) => streamAnswer(url));
    render(App);
    expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("the stored secret is the mount path's: another host of the origin does not get it", async () => {
    const base = document.createElement("base");
    document.head.append(base);
    try {
      base.href = "/a/";
      sessionStorage.setItem(secretKey(), ENTRY);
      base.href = "/b/";
      secretHost();
      render(App);
      expect(await screen.findByTestId("admin-login")).toBeInTheDocument();
      expect(screen.queryByTestId("admin-login-rejected")).toBeNull();
      cleanup();
      base.href = "/a/";
      render(App);
      expect(await screen.findByText("Kitchen")).toBeInTheDocument();
    } finally {
      base.remove();
    }
  });
});

describe("unsaved input", () => {
  const go = (hash: string) => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const unload = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  async function typeLabel() {
    location.hash = "#/controller/settings";
    serve(["controller-status.200", "controller-nodes.200", "controller-credentials.200"]);
    render(App);
    const field = (await screen.findByLabelText("Fabric label")) as HTMLInputElement;
    expect(unload()).toBe(false);
    await fireEvent.input(field, { target: { value: "Attic" } });
    return field;
  }

  it("is asked for before the page changes: Stay keeps page and input, the other answer drops it", async () => {
    const field = await typeLabel();
    await waitFor(() => expect(unload()).toBe(true));
    go("#/controller/commission");
    await new Promise((r) => setTimeout(r, 20));
    expect(field.isConnected).toBe(true);
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Not saved yet: a name.");
    await fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.getByLabelText("Fabric label")).toHaveValue("Attic");
    go("#/controller/settings");
    go("#/controller/commission");
    const yes = await screen.findByRole("button", { name: "Discard and go on" });
    await waitFor(() => expect(yes).toBeEnabled());
    await fireEvent.click(yes);
    await waitFor(() => expect(screen.queryByLabelText("Fabric label")).toBeNull());
    await waitFor(() => expect(unload()).toBe(false));
  });
});

describe("a keyed route before the node list is read", () => {
  it("does not show the default node in its place, and keeps the address", async () => {
    location.hash = "#/node/second/status";
    serve(["node-status.200"], (url) => (url.endsWith("/nodes") ? new Response("<html>502</html>", { status: 502 }) : undefined));
    render(App);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("node-status")).toBeNull();
    expect(screen.getByText(/^Error/)).toBeInTheDocument();
    expect(location.hash).toBe("#/node/second/status");
  });
});

describe("the node selector", () => {
  it("reads the list when it is about to be opened: another node's state reaches no stream here", async () => {
    const fetchImpl = serve(["node-status.200", "nodes.200"]);
    render(App);
    const select = await screen.findByLabelText("Node", { selector: "select" });
    const reads = () => fetchImpl.mock.calls.filter(([u]) => u.endsWith("/nodes")).length;
    await new Promise((r) => setTimeout(r, 50));
    const before = reads();
    await fireEvent.focusIn(select);
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(screen.getByLabelText("Node", { selector: "select" })).toBe(select);
  });
});

describe("a node route when the node list is read again", () => {
  const second = async () => {
    let nodes: (() => Response) | null = null;
    const fetchImpl = serve(["node-status.200", "nodes.200", "node-exposure.200", "node-exposure-schema.200"], (url) => {
      if (url.endsWith("/nodes")) return nodes?.();
      // The fixtures are the default node's; the second one answers alike.
      return undefined;
    });
    const inner = fetchImpl.getMockImplementation()!;
    fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => streamAnswer(url, init) ?? inner(url.replace("/nodes/second/", "/node/"), init));
    location.hash = "#/node/second/selection";
    render(App);
    await fireEvent.click(await screen.findByText("Hall sensor"));
    const field = await screen.findByLabelText<HTMLInputElement>("Name");
    await fireEvent.input(field, { target: { value: "Cellar" } });
    const again = async (answer: () => Response) => {
      nodes = answer;
      const reads = () => fetchImpl.mock.calls.filter(([u]) => u.endsWith("/nodes")).length;
      const before = reads();
      await fireEvent.focusIn(screen.getByLabelText("Node", { selector: "select" }));
      await waitFor(() => expect(reads()).toBe(before + 1));
      await new Promise((r) => setTimeout(r, 20));
    };
    return { field, again };
  };

  it("stays with what was typed when that fails", async () => {
    const { field, again } = await second();
    await again(() => new Response("<html>502</html>", { status: 502 }));
    expect(location.hash).toBe("#/node/second/selection");
    expect(field.isConnected).toBe(true);
    expect(field.value).toBe("Cellar");
  });

  it("goes to the default node when the list holds it no more, and says what was lost", async () => {
    const { again } = await second();
    const list = fixtureBody<{ nodes: { key: string }[] }>("nodes.200");
    await again(() => new Response(JSON.stringify({ ...list, nodes: list.nodes.slice(0, 1) })));
    await waitFor(() => expect(location.hash).not.toContain("second"));
    expect(await screen.findByText(/gone|no longer/i)).toBeInTheDocument();
  });
});

describe("what the shell says of its connection", () => {
  it("says that what it shows may be old while the stream is lost, and no longer once it is back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let end = () => {};
    let down = false;
    const fetchImpl = serve(["node-status.200", "nodes.200"]);
    const inner = fetchImpl.getMockImplementation()!;
    fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => {
      if (down) throw new TypeError("Failed to fetch");
      if (!url.endsWith("/stream")) return inner(url, init);
      // The comments the server keeps a quiet stream alive with.
      let beat: ReturnType<typeof setInterval>;
      const stream = new ReadableStream({
        start(c) {
          beat = setInterval(() => c.enqueue(new TextEncoder().encode(": ping\n\n")), 5000);
          end = () => (clearInterval(beat), c.close());
        },
        cancel: () => clearInterval(beat),
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    });
    render(App);
    await screen.findByTestId("node-status");
    await vi.advanceTimersByTimeAsync(200);
    expect(screen.queryByTestId("connection-lost")).toBeNull();
    down = true;
    end();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(screen.getByTestId("connection-lost")).toBeInTheDocument();
    down = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(screen.queryByTestId("connection-lost")).toBeNull();
    vi.useRealTimers();
  });
});

describe("a node created with unsaved input on the page", () => {
  const status = fixtureBody<Record<string, unknown>>("node-status.200");
  const nodes = fixtureBody<{ nodes: Record<string, unknown>[] }>("nodes.200");

  /** Changes the selection, then asks for a node called Two and lets the input go; `created` is the server's answer. */
  async function create(created: () => Response) {
    let made = 0;
    const ff = fixtureFetch(["node-status.200", "nodes.200", "controller-status.200", "controller-nodes.200", "node-exposure-schema.200", "node-exposure.200"], "./api/v1");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/node/status")) return new Response(JSON.stringify({ ...status, node_registry: true }));
      if (url.endsWith("/nodes") && init?.method === "POST") {
        made++;
        return created();
      }
      return streamAnswer(url, init) ?? ff.fetch(url, init);
    }));
    location.hash = "#/node/selection";
    render(App);
    const boxes = await waitFor(() => {
      const all = screen.getAllByRole<HTMLInputElement>("checkbox", { name: /select/i }).filter((x) => !x.disabled);
      expect(all.length).toBeGreaterThan(0);
      return all;
    });
    for (const b of boxes) await fireEvent.click(b);
    await fireEvent.click(await screen.findByText(/^Hide/));
    await screen.findByTestId("save-bar");
    const selector = screen.getAllByRole<HTMLSelectElement>("combobox").find((s) => [...s.options].some((o) => o.value === "+create"))!;
    await fireEvent.change(selector, { target: { value: "+create" } });
    const dialog = await screen.findByTestId("node-create-dialog");
    await fireEvent.input(dialog.querySelector("input")!, { target: { value: "Two" } });
    await fireEvent.submit(dialog.querySelector("form")!);
    const yes = await screen.findByRole("button", { name: "Discard and go on" });
    await waitFor(() => expect(yes).toBeEnabled());
    await fireEvent.click(yes);
    await waitFor(() => expect(made).toBe(1));
    return dialog;
  }

  it("keeps the input when the node cannot be created", async () => {
    const dialog = await create(() => new Response('{"code":"internal","title":"disk full","status":500,"type":"x"}', { status: 500 }));
    await waitFor(() => expect(dialog).toHaveTextContent("disk full"));
    expect(screen.getByTestId("save-bar")).toBeInTheDocument();
  });

  it("asks once when it is created", async () => {
    await create(() => new Response(JSON.stringify({ ...nodes.nodes[0], key: "two", label: "Two" }), { status: 201 }));
    await waitFor(() => expect(location.hash).toContain("two"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("Discard and go on")).toBeNull();
    expect(screen.queryByTestId("save-bar")).toBeNull();
  });
});

it("has one notice for the requests that wait, on every page", async () => {
  serve(["node-status.200", "nodes.200", "controller-status.200", "controller-nodes.200"]);
  render(App);
  const notice = await screen.findByTestId("wake-notice");
  await screen.findByLabelText("Page families");
  for (const hash of ["#/controller/updates", "#/node/status", "#/controller/nodes"]) {
    location.hash = hash;
    window.dispatchEvent(new Event("hashchange"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getAllByTestId("wake-notice")).toEqual([notice]);
  }
});

it("nothing behind a question can be reached, and the focus returns after it", async () => {
  serve(["controller-status.200", "controller-nodes.200"]);
  location.hash = "#/controller/nodes";
  render(App);
  const ask = within((await screen.findByText("Kitchen")).closest("tr")!).getByRole("button", { name: "Remove" });
  const inert = () => ask.closest("[inert]") !== null;
  expect(inert()).toBe(false);
  ask.focus();
  await fireEvent.click(ask);
  const dialog = await screen.findByRole("alertdialog");
  expect(inert()).toBe(true);
  expect(dialog.closest("[inert]")).toBeNull();
  // An inert element takes no focus.
  const focus = vi.spyOn(ask, "focus").mockImplementation(() => void expect(inert()).toBe(false));
  await fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
  expect(inert()).toBe(false);
});

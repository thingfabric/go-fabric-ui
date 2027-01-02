// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// A connection that goes silent, a network that comes back, and what the
// stream says of its connection.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./client";
import { fetchEventSource, subscribeStream, type EventSourceLike, type StreamState } from "./stream";

const enc = new TextEncoder();
const SSE = { status: 200, headers: { "Content-Type": "text/event-stream" } };

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
});
afterEach(() => vi.useRealTimers());
const show = (h: boolean) => {
  hidden = h;
  document.dispatchEvent(new Event("visibilitychange"));
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A server whose stream answers as `mode` says; say() writes to the last one. */
function server() {
  const s = { mode: "ok" as "ok" | "down" | "hang" | "mute" | "busy", opens: 0, say: (_: string) => {}, end: () => {} };
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    s.opens++;
    if (s.mode === "down") throw new TypeError("network");
    if (s.mode === "hang") return new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
    if (s.mode === "busy") return new Response("", { status: 503, headers: { "Retry-After": "120" } });
    const body = new ReadableStream<Uint8Array>({
      start: (c) => {
        s.say = (t) => c.enqueue(enc.encode(t));
        s.end = () => c.close();
        // A proxy that holds the bytes back passes the headers on.
        if (s.mode !== "mute") s.say(": connected\n\n");
      },
    });
    return new Response(body, SSE);
  };
  return { s, fetchImpl, open: fetchEventSource({ fetch: fetchImpl }) };
}

describe("a silent connection", () => {
  it("is closed and opened again after 30 s without a sign of life", async () => {
    const { s, open } = server();
    const onResync = vi.fn();
    const close = subscribeStream("/s", () => {}, open, { onResync });
    await wait(29_000);
    expect(s.opens).toBe(1);
    await wait(7_000);
    expect(s.opens).toBe(2);
    expect(onResync).toHaveBeenCalledTimes(1);
    close();
  });

  it("stays while heartbeats come", async () => {
    const { s, open } = server();
    const close = subscribeStream("/s", () => {}, open);
    for (let i = 0; i < 20; i++) {
      await wait(15_000);
      s.say(": heartbeat\n\n");
    }
    expect(s.opens).toBe(1);
    close();
  });

  it("is watched on the client's own source too", async () => {
    const { s, fetchImpl } = server();
    const close = subscribeStream("/s", () => {}, createClient("/api/v1", fetchImpl).openStream);
    await wait(36_000);
    expect(s.opens).toBe(2);
    close();
  });

  it("is noticed at once when a laptop wakes", async () => {
    const { s, open } = server();
    const close = subscribeStream("/s", () => {}, open);
    await wait(1000);
    vi.setSystemTime(Date.now() + 3_600_000); // no timer ran
    window.dispatchEvent(new Event("pageshow"));
    await wait(0);
    expect(s.opens).toBe(2);
    close();
  });

  it("is still noticed after the clock was set back", async () => {
    const { s, open } = server();
    const close = subscribeStream("/s", () => {}, open);
    await wait(1000);
    vi.setSystemTime(Date.now() - 3_600_000);
    await wait(45_000);
    expect(s.opens).toBe(2);
    close();
  });

  it("says nothing on a source that hides the heartbeats", async () => {
    const opens: EventSourceLike[] = [];
    const close = subscribeStream("/s", () => {}, () => {
      const src = { readyState: 1, close() {}, addEventListener: (t: string, fn: (e: MessageEvent) => void) => void (t === "open" && queueMicrotask(() => fn({} as MessageEvent))) };
      opens.push(src);
      return src;
    });
    await wait(600_000);
    expect(opens).toHaveLength(1);
    close();
  });

  it("silenceMs sets the limit, 0 none", async () => {
    for (const [silenceMs, opens] of [[10_000, 2], [0, 1]] as const) {
      const { s, open } = server();
      const close = subscribeStream("/s", () => {}, open, { silenceMs });
      await wait(17_000);
      expect(s.opens, String(silenceMs)).toBe(opens);
      close();
    }
  });
});

it("an open that is never answered is given up", async () => {
  const { s, open } = server();
  s.mode = "hang";
  const close = subscribeStream("/s", () => {}, open);
  await wait(36_000);
  expect(s.opens).toBe(2);
  close();
});

describe("a network that comes back", () => {
  it("opens a waiting stream at once", async () => {
    const { s, open } = server();
    s.mode = "down";
    const close = subscribeStream("/s", () => {}, open);
    await wait(60_000);
    const n = s.opens;
    window.dispatchEvent(new Event("online"));
    await wait(0);
    expect(s.opens).toBe(n + 1);
    close();
    window.dispatchEvent(new Event("online"));
    await wait(0);
    expect(s.opens).toBe(n + 1);
  });
});

describe("the pauses before a reopen", () => {
  afterEach(() => void vi.restoreAllMocks());
  for (const [random, due] of [[0, 500], [1, 1000]] as const) {
    it(`spread the pages a restart cut off: ${due} ms at ${random}`, async () => {
      vi.spyOn(Math, "random").mockReturnValue(random);
      const { s, open } = server();
      const close = subscribeStream("/s", () => {}, open);
      await wait(0);
      s.end();
      await wait(due - 1);
      expect(s.opens).toBe(1);
      await wait(2);
      expect(s.opens).toBe(2);
      close();
    });
  }
});

describe("a clock set back soon after a resync", () => {
  it("does not hold the next one back", async () => {
    const { s, open } = server();
    const onResync = vi.fn();
    const close = subscribeStream("/s", () => {}, open, { onResync, silenceMs: 0 });
    await wait(0);
    s.end();
    await wait(1000);
    expect(onResync).toHaveBeenCalledTimes(1);
    await wait(10_000);
    vi.setSystemTime(Date.now() - 3_600_000);
    s.end();
    await wait(6000);
    expect(onResync).toHaveBeenCalledTimes(2);
    close();
  });
});

describe("onState", () => {
  function watch() {
    const srv = server();
    const states: StreamState[] = [];
    const close = subscribeStream("/s", () => {}, srv.open, { onState: (x) => states.push(x) });
    return { ...srv, states, close, names: () => states.map((x) => x.state) };
  }

  it("a stream that ends and opens again was never lost", async () => {
    const w = watch();
    await wait(0);
    w.s.end();
    await wait(1000);
    expect(w.names()).toEqual(["connecting", "open", "connecting", "open"]);
    w.close();
  });

  it("is lost after the first reopen that failed, as of the last sign of life", async () => {
    const w = watch();
    await wait(10_000);
    w.s.say(": heartbeat\n\n");
    await wait(0);
    const alive = Date.now();
    await wait(5000);
    w.s.mode = "down";
    w.s.end();
    await wait(60_000);
    expect(w.names()).toEqual(["connecting", "open", "connecting", "lost"]);
    expect(w.states.at(-1)?.lastAlive).toBe(alive);
    w.s.mode = "ok";
    await wait(30_000);
    expect(w.names().at(-1)).toBe("open");
    w.close();
  });

  it("is lost after the silence, and open as soon as the next one answers", async () => {
    const w = watch();
    await wait(36_000);
    expect(w.names()).toEqual(["connecting", "open", "lost", "open"]);
    w.close();
  });

  it("a hidden tab's rest is not lost", async () => {
    const w = watch();
    await wait(0);
    show(true);
    await wait(600_000);
    show(false);
    await wait(0);
    expect(w.names()).toEqual(["connecting", "open", "connecting", "open"]);
    w.close();
  });
});

describe("a stream whose subject is gone", () => {
  const notFound = (body: string) => fetchEventSource({ fetch: async () => (opens++, new Response(body, { status: 404 })) });
  let opens = 0;
  beforeEach(() => void (opens = 0));

  it("ends on the server's 404 and says so", async () => {
    const onGone = vi.fn();
    subscribeStream("/s", () => {}, notFound('{"code":"not_found","title":"No such node"}'), { onGone });
    await wait(600_000);
    expect([opens, onGone.mock.calls.length]).toEqual([1, 1]);
  });

  it("is asked for again after a proxy's 404, and where nobody takes onGone", async () => {
    const onGone = vi.fn();
    const closes = [
      subscribeStream("/s", () => {}, notFound("404 page not found"), { onGone }),
      subscribeStream("/s", () => {}, notFound('{"code":"not_found","title":"No such node"}')),
    ];
    await wait(1000);
    expect([opens, onGone.mock.calls.length]).toEqual([4, 0]);
    closes.forEach((c) => c());
  });
});

describe("a stream whose bytes never arrive", () => {
  it("is opened again after growing pauses, and lost meanwhile", async () => {
    const { s, open } = server();
    s.mode = "mute";
    const onResync = vi.fn();
    const states: StreamState["state"][] = [];
    const close = subscribeStream("/s", () => {}, open, { onResync, onState: (x) => states.push(x.state) });
    await wait(36_000);
    expect(states).toContain("lost");
    await wait(600_000);
    const settled = s.opens;
    await wait(3_600_000);
    expect(s.opens - settled).toBeLessThanOrEqual(24);
    expect(s.opens - settled).toBeGreaterThanOrEqual(9);
    // The bytes come: from then on a silence is repaired at once.
    s.mode = "ok";
    await wait(340_000);
    const proved = s.opens;
    await wait(110_000);
    expect(s.opens - proved).toBeGreaterThanOrEqual(3);
    close();
  });
});

it("a server that is full is not asked before its time, whoever comes back", async () => {
  const { s, open } = server();
  s.mode = "busy";
  const close = subscribeStream("/s", () => {}, open);
  await wait(10);
  s.mode = "ok";
  for (let i = 0; i < 3; i++) {
    window.dispatchEvent(new Event("online"));
    show(true);
    await wait(1000);
    show(false);
    await wait(1000);
  }
  expect(s.opens).toBe(1);
  await wait(110_000);
  expect(s.opens).toBe(1);
  await wait(5000);
  expect(s.opens).toBe(2);
  close();
});

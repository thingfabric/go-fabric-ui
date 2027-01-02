// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../test/Harness.svelte";
import { body, echoT, testUI } from "../../../test/support";
import type { LogRecord } from "../../api/client";
import Operation from "./Operation.svelte";
import type { StreamState } from "../../api/stream";
import { appendRecords, formatUptime, mergeRecords, recordLine, visibleRecords } from "./log";

afterEach(cleanup);

const ALL = ["operation-info.200", "operation-log-level.200", "operation-log.200", "operation-log-level-set.200", "node-status.200"];

function rec(seq: number, level: LogRecord["level"], msg: string, attrs: Record<string, string> = {}): LogRecord {
  return { seq, level, msg, attrs, time: "2026-10-25T12:00:00Z" };
}

function renderOperation(fixtures = ALL) {
  let push: (r: LogRecord) => void = () => {};
  let deny: (code: string) => void = () => {};
  const ui = testUI({
    fixtures,
    // The page reads the ring with the route's maximum; the fixture's request reads since=2.
    answers: fixtures.includes("operation-log.200") ? { "GET /operation/log?limit=2000": { status: 200, body: body("operation-log.200") } } : {},
    subscribeLog: (fn, onDenied) => {
      push = fn;
      deny = onDenied ?? (() => {});
      return () => {};
    },
  });
  render(Harness, { ui, page: Operation });
  return { ui, push: (r: LogRecord) => push(r), deny: (code: string) => deny(code) };
}

describe("Operation", () => {
  it("shows the version, the go-fabric version, the uptime and the ring", async () => {
    const { ui } = renderOperation();
    const info = await screen.findByTestId("operation-info");
    expect(info).toHaveTextContent('operation.version:{"version":"0.5.0"}');
    expect(info).toHaveTextContent("v0.16.1-0.20261104133901-894adbcd4cd3");
    expect(info.textContent).toContain(`operation.uptime_hours:{\\"h\\":1,\\"m\\":30}`);
    expect(screen.getAllByTestId("log-record")).toHaveLength(3);
    expect(screen.getByText("subscription failed")).toBeInTheDocument();
    expect(screen.getByText("peer.node=000000000001B669")).toBeInTheDocument();
    expect(ui.sent.map((s) => s.path)).toContain("/api/v1/operation/log?limit=2000");
  });

  it("the records go with the admin right and with a reset, and are read again with the right", async () => {
    const { ui, push } = renderOperation();
    await screen.findAllByTestId("log-record");
    await waitFor(() => expect(ui.node.isAdmin).toBe(true));
    const reads = () => ui.sent.filter((s) => s.path.includes("/operation/log?")).length;
    const viewer = { ...body<object>("node-status.200"), csrf_token: undefined, admin: false };
    ui.answer("GET /node/status", { status: 200, body: viewer });
    await ui.node.loadStatus();
    await waitFor(() => expect(screen.queryByTestId("log-record")).toBeNull());
    expect(screen.getByTestId("denied")).toBeInTheDocument();
    push(rec(9, "info", "for an administrator"));
    ui.answer("GET /node/status", { status: 200, body: { ...viewer, admin: true } });
    const before = reads();
    await ui.node.loadStatus();
    expect(await screen.findAllByTestId("log-record")).toHaveLength(3);
    expect(reads()).toBe(before + 1);
    ui.reset();
    await waitFor(() => expect(screen.queryByTestId("log-record")).toBeNull());
  });

  it("appends what the stream delivers, once each, and holds it while paused", async () => {
    const { push } = renderOperation();
    await screen.findAllByTestId("log-record");
    push(body<{ records: LogRecord[] }>("operation-log.200").records[2]);
    push(rec(5, "info", "window opened"));
    await waitFor(() => expect(screen.getAllByTestId("log-record")).toHaveLength(4));
    await fireEvent.click(screen.getByText("operation.pause"));
    push(rec(6, "info", "held back"));
    await waitFor(() => expect(screen.getByTestId("paused")).toHaveTextContent('operation.paused:{"count":1}'));
    expect(screen.queryByText("held back")).toBeNull();
    await fireEvent.click(screen.getByText("operation.resume"));
    expect(await screen.findByText("held back")).toBeInTheDocument();
  });

  it("filters by level and text", async () => {
    renderOperation();
    await screen.findAllByTestId("log-record");
    await fireEvent.change(screen.getByLabelText("operation.filter_level"), { target: { value: "warn" } });
    await waitFor(() => expect(screen.getAllByTestId("log-record")).toHaveLength(2));
    await fireEvent.input(screen.getByLabelText("operation.filter_text"), { target: { value: "TIMEOUT" } });
    await waitFor(() => expect(screen.getAllByTestId("log-record")).toHaveLength(1));
  });

  it("sets the level through the admin route", async () => {
    const { ui } = renderOperation();
    await screen.findByTestId("operation-info");
    await fireEvent.change(await screen.findByLabelText("operation.level_label"), { target: { value: "debug" } });
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith('operation.level_set:{"level":"debug"}'));
    const put = ui.sent.find((s) => s.method === "PUT");
    expect(put?.body).toEqual({ level: "debug" });
    expect(put?.headers["X-Fabric-UI-Token"]).toBe("test-token");
  });

  it("keeps the level and says why when the server refuses it", async () => {
    const { ui } = renderOperation(["operation-info.200", "operation-log-level.200", "operation-log.200", "operation-log-level-set.403", "node-status.200"]);
    await screen.findByTestId("operation-info");
    await fireEvent.change(await screen.findByLabelText("operation.level_label"), { target: { value: "debug" } });
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalled());
    expect((screen.getByLabelText("operation.level_label") as HTMLSelectElement).value).toBe("info");
  });

  it("says the host serves no operation on 503", async () => {
    renderOperation(["operation-info.503"]);
    expect(await screen.findByText("operation.unavailable")).toBeInTheDocument();
  });
});

describe("operation log helpers", () => {
  it("merges by sequence number and keeps the newest", () => {
    expect(mergeRecords([rec(2, "info", "b"), rec(1, "info", "a")], [rec(2, "info", "b"), rec(3, "info", "c")]).map((r) => r.seq)).toEqual([1, 2, 3]);
    const many = Array.from({ length: 2005 }, (_, i) => rec(i + 1, "info", "x"));
    const kept = mergeRecords(many, []);
    expect(kept).toHaveLength(2000);
    expect(kept[0].seq).toBe(6);
  });

  it("filters, renders a line and formats the uptime", () => {
    const rs = [rec(1, "debug", "a"), rec(2, "warn", "b", { k: "V" })];
    expect(visibleRecords(rs, "info", "").map((r) => r.seq)).toEqual([2]);
    expect(visibleRecords(rs, "debug", "k=v").map((r) => r.seq)).toEqual([2]);
    expect(recordLine(rs[1])).toBe("2026-10-25T12:00:00Z WARN b k=V");
    // The search reads the text as it is, not as the copy quotes it.
    expect(visibleRecords([rec(3, "info", 'label "Kitchen lamp"', { n: 'a "b"' })], "debug", 'n=a "b"')).toHaveLength(1);
  });

  it("copies one record as one line, whatever its texts hold", () => {
    const line = (msg: string, attrs: Record<string, string> = {}) => recordLine(rec(1, "info", msg, attrs)).replace("2026-10-25T12:00:00Z INFO ", "");
    for (const c of ["\n", "\r", "\u2028", "\u2029", "\u0085", "\u0000", "\u001b", "\u202e", "\u2066", "\u200f"]) {
      const out = line(`left${c}2026-10-25T12:00:01Z ERROR invented`, { label: `x${c}y` });
      expect(out, JSON.stringify(c)).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u);
      expect(out.split("\n")).toHaveLength(1);
    }
    expect(line("a\nb", { label: "x\u202ey" })).toBe('"a\\nb" label="x\\u202ey"');
    // A value cannot add an attribute, nor a message one.
    expect(line("window opened", { label: "Lamp admin=true" })).toBe('window opened label="Lamp admin=true"');
    expect(line("opened admin=true")).toBe('"opened admin=true"');
    expect(line("said", { q: 'a"b', empty: "", plain: "0x11/2" })).toBe('said q="a\\"b" empty="" plain=0x11/2');
    expect(formatUptime(echoT, 90061)).toBe('operation.uptime_days:{"d":1,"h":1}');
    expect(formatUptime(echoT, 59)).toBe('operation.uptime_minutes:{"m":0}');
  });
});

describe("Operation — admin rights", () => {
  it("shows the level without the select when neither status grants admin rights", async () => {
    const st = body<Record<string, unknown>>("node-status.200");
    const ui = testUI({
      fixtures: ALL,
      answers: {
        "GET /operation/log?limit=2000": { status: 200, body: body("operation-log.200") },
        "GET /node/status": { status: 200, body: { ...st, admin: false, csrf_token: undefined } },
      },
    });
    await ui.node.loadStatus();
    render(Harness, { ui, page: Operation });
    expect(await screen.findByTestId("operation-level")).toHaveTextContent("info");
    expect(screen.queryByLabelText("operation.level_label")).toBeNull();
  });
});

describe("Operation — paused backlog and restarts", () => {
  it("starts over when a restarted daemon numbers its records from the start again", async () => {
    const { push } = renderOperation();
    const before = await screen.findAllByTestId("log-record");
    expect(before.length).toBeGreaterThan(1);
    push({ seq: 1, level: "info", msg: "new process", attrs: {}, time: "2026-10-25T13:00:00Z" });
    await waitFor(() => expect(screen.getAllByTestId("log-record")).toHaveLength(1));
    expect(screen.getByText("new process")).toBeInTheDocument();
  });
});

describe("Operation — mounted alone on a controller-only host", () => {
  it("learns the token from the controller's status when the node family answers 404", async () => {
    const ui = testUI({
      fixtures: ["operation-info.200", "operation-log-level.200", "operation-log.200", "controller-status.200"],
      answers: { "GET /operation/log?limit=2000": { status: 200, body: body("operation-log.200") } },
    });
    render(Harness, { ui, page: Operation });
    expect(await screen.findByLabelText("operation.level_label")).toBeInTheDocument();
    expect(ui.sent.some((s) => s.path === "/api/v1/controller/status")).toBe(true);
  });
});

describe("Operation — the stream after a gap", () => {
  it("reads version, level and uptime again when the stream is back", async () => {
    let state: (s: StreamState) => void = () => {};
    const ui = testUI({
      fixtures: ["operation-info.200", "operation-log-level.200", "operation-log.200", "node-status.200"],
      answers: { "GET /operation/log?limit=2000": { status: 200, body: body("operation-log.200") } },
      subscribeLog: (_fn, _denied, onState) => {
        state = onState!;
        return () => {};
      },
    });
    render(Harness, { ui, page: Operation });
    await screen.findByTestId("operation-info");
    state({ state: "open", lastAlive: 1 });
    ui.answer("GET /operation/info", { status: 200, body: { ...body<object>("operation-info.200"), version: "0.6.0", uptime_s: 60 } });
    state({ state: "lost", lastAlive: 1 });
    expect(screen.getByTestId("operation-info")).toHaveTextContent('{"version":"0.5.0"}');
    state({ state: "open", lastAlive: 2 });
    await waitFor(() => expect(screen.getByTestId("operation-info")).toHaveTextContent('{"version":"0.6.0"}'));
  });

  describe("of a server started again", () => {
    const at = (seq: number, msg: string, s: number): LogRecord => ({ ...rec(seq, "info", msg), time: new Date(1.8e12 + s * 1000).toISOString() });
    const old = [at(1, "start", 0), at(2, "listen", 1), at(3, "ready", 2), at(4, "x", 3), at(5, "y", 4)];
    const ring = [at(1, "start", 100), at(2, "listen", 101), at(3, "ready", 102)];

    it("replaces the former one's records, whatever both wrote alike", () => {
      expect(appendRecords(old, ring)).toEqual(ring);
      expect(mergeRecords(old, ring)).toEqual(ring);
    });

    it("keeps what was streamed before the ring's answer", () => {
      const early = [at(4, "s", 103), at(5, "u", 104)];
      expect(appendRecords(old, [...early, ...ring]).map((r) => r.msg)).toEqual(["start", "listen", "ready", "s", "u"]);
      expect(mergeRecords(appendRecords(old, early), ring, early)).toEqual([...ring, ...early]);
      // Numbers the former one had not reached are no part of it either.
      const ahead = [at(9, "v", 105)];
      expect(mergeRecords(appendRecords(old, ahead), ring, ahead)).toEqual([...ring, ...ahead]);
    });

    it("keeps the longer list of one that ran on", () => {
      expect(mergeRecords(old, [old[4], at(6, "z", 5)]).map((r) => r.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it("shows the ring after the gap at once, and when paused on the next click", async () => {
      type Subscribe = Parameters<NonNullable<ReturnType<typeof testUI>["subscribeLog"]>>;
      let on: Subscribe = [() => {}];
      const ui = testUI({
        fixtures: ["operation-info.200", "operation-log-level.200", "node-status.200"],
        answers: { "GET /operation/log?limit=2000": { status: 200, body: { records: old } } },
        subscribeLog: (...args) => {
          on = args;
          return () => {};
        },
      });
      render(Harness, { ui, page: Operation });
      const texts = () => screen.queryAllByTestId("log-record").map((r) => r.textContent ?? "");
      await waitFor(() => expect(texts()).toHaveLength(5));
      on[2]!({ state: "open", lastAlive: 1 });
      await fireEvent.click(screen.getByText("operation.pause"));
      on[2]!({ state: "lost", lastAlive: 1 });
      on[2]!({ state: "open", lastAlive: 2 });
      on[0](at(4, "fourth anew", 103));
      // A page that takes no ring gets its records one by one.
      if (on[3]) on[3](ring);
      else ring.forEach(on[0]);
      await waitFor(() => expect(screen.getByTestId("paused")).toHaveTextContent('"count":4'));
      expect(texts()).toHaveLength(5);
      await fireEvent.click(screen.getByText("operation.resume"));
      await waitFor(() => expect(texts()).toHaveLength(4));
      expect(texts().at(-1)).toContain("fourth anew");
    });
  });

  it("draws what comes at once as one step", () => {
    const held = Array.from({ length: 2000 }, (_, i) => rec(i + 1, "info", `r${i + 1}`));
    expect(appendRecords(held, held)).toBe(held);
    const more = appendRecords(held, [rec(2000, "info", "r2000"), rec(2001, "info", "r2001"), rec(2002, "info", "r2002")]);
    expect([more.length, more[0].seq, more.at(-1)!.seq]).toEqual([2000, 3, 2002]);
    // A restarted daemon numbers from the start again.
    const later = (r: LogRecord) => ({ ...r, time: "2026-10-25T13:00:00Z" });
    expect(appendRecords(more, [later(rec(1, "info", "anew")), later(rec(2, "info", "anew too"))]).map((r) => r.msg)).toEqual(["anew", "anew too"]);
  });
});

describe("a refused log stream is shown", () => {
  it("the log section turns to the notice when the stream is refused after the ring was read", async () => {
    const { deny } = renderOperation();
    await screen.findAllByTestId("log-record");
    deny("forbidden");
    expect(await screen.findByTestId("denied")).toHaveAttribute("data-code", "forbidden");
  });

  type Subscribe = Parameters<NonNullable<ReturnType<typeof testUI>["subscribeLog"]>>;
  function subscribed(ring: { status: number; body: unknown }) {
    let to = [] as unknown as Subscribe;
    const ended = vi.fn();
    const ui = testUI({
      fixtures: ALL,
      answers: { "GET /operation/log?limit=2000": ring },
      subscribeLog: (...args) => {
        to = args;
        return ended;
      },
    });
    render(Harness, { ui, page: Operation });
    const records = body<{ records: LogRecord[] }>("operation-log.200").records;
    return { ended, deny: () => to[1]!("forbidden"), open: () => to[2]!({ state: "open", lastAlive: 1 }), ring: () => to[3]!(records) };
  }

  it("shows the log again once the stream is open again", async () => {
    const { deny, open, ring } = subscribed({ status: 200, body: body("operation-log.200") });
    await screen.findAllByTestId("log-record");
    open();
    deny();
    await waitFor(() => expect(screen.queryByTestId("log-record")).toBeNull());
    open();
    ring();
    await waitFor(() => expect(screen.getAllByTestId("log-record").length).toBeGreaterThan(0));
    expect(screen.queryByTestId("denied")).toBeNull();
  });

  it("goes on asking after the ring was refused once", async () => {
    const { ended, ring } = subscribed({ status: 403, body: { type: "x", title: "x", status: 403, code: "forbidden" } });
    await screen.findByTestId("denied");
    expect(ended).not.toHaveBeenCalled();
    ring();
    await waitFor(() => expect(screen.getAllByTestId("log-record").length).toBeGreaterThan(0));
  });
});

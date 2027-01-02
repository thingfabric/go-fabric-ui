// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The event stream helper: GET /node/stream as typed callbacks. A host with
// a hub of its own feeds it from here (see ui/README.md).
import type {
  AttributeChangedEvent,
  ControllerEvent,
  DiagnosticEvent,
  DiagnosticReportSummary,
  EventRecord,
  ExposureEvent,
  LinkProgress,
  FabricEvent,
  HealthSampleEvent,
  LogRecord,
  NodesChangedEvent,
  SessionEvent,
  SurfaceChangedEvent,
  WindowEvent,
} from "./client";
import { parseJson } from "./json";
import { PAUSES_MS, pauseBefore, SLOW_MS } from "./pause";

/** The event types of the stream, as the contract names them. */
export const STREAM_EVENTS = [
  "fabric_added",
  "fabric_removed",
  "fabric_updated",
  "commissioning_complete",
  "window_opened",
  "window_closed",
  "endpoints_changed",
  "exposure_changed",
  "surface_changed",
  "session_opened",
  "session_closed",
  "subscriptions_changed",
  "attribute_changed",
  "cluster_event",
  "health_sample",
  "diagnostic_event",
  "diagnostic_report",
  "nodes_changed",
] as const;

export type StreamEventType = (typeof STREAM_EVENTS)[number];

export type StreamEvent =
  | { type: "fabric_added" | "fabric_removed" | "fabric_updated" | "commissioning_complete"; data: FabricEvent }
  | { type: "window_opened" | "window_closed"; data: WindowEvent }
  | { type: "endpoints_changed"; data: Record<string, never> }
  | { type: "exposure_changed"; data: ExposureEvent }
  | { type: "surface_changed"; data: SurfaceChangedEvent }
  | { type: "session_opened" | "session_closed" | "subscriptions_changed"; data: SessionEvent }
  | { type: "attribute_changed"; data: AttributeChangedEvent }
  | { type: "cluster_event"; data: EventRecord }
  | { type: "health_sample"; data: HealthSampleEvent }
  | { type: "diagnostic_event"; data: DiagnosticEvent }
  | { type: "diagnostic_report"; data: DiagnosticReportSummary }
  | { type: "nodes_changed"; data: NodesChangedEvent };

/**
 * What a channel says about its connection. lost: the first try to open it
 * again failed, or it was silent too long; a stream resting in a hidden tab
 * is not lost. lastAlive is its last sign of life (ms since the epoch), null
 * before the first.
 */
export type StreamState = { state: "connecting" | "open" | "lost"; lastAlive: number | null };

/** The part of EventSource the helper uses, so a test can hand in a fake. */
export interface EventSourceLike {
  /**
   * Whether the source fires "alive" for everything it reads, the server's
   * heartbeats included (fetchEventSource does; the browser's EventSource
   * hides them, so its silence says nothing).
   */
  readonly heartbeats?: boolean;
  /** The contract's event types, and the source's own "open", "error" and "alive". */
  addEventListener(type: string, fn: (ev: MessageEvent) => void): void;
  close(): void;
  /** 2 (CLOSED) after an error the browser does not retry: an answer other than 200 text/event-stream. */
  readonly readyState?: number;
  /**
   * The HTTP status of an answer other than 200 text/event-stream, when the
   * source knows it (fetchEventSource does; the browser's EventSource does
   * not). 403 ends the subscription; 503 waits for retryAfter (0.10.0).
   */
  readonly status?: number;
  /** The answer's Retry-After in seconds, when it carried one (0.10.0). */
  readonly retryAfter?: number;
  /** The problem code of the refused answer, when it carried a problem (0.10.0). */
  readonly problemCode?: string;
}

/**
 * Opens an event source on a URL. The browser's EventSource is one and
 * stays the default of the subscribe functions; it sends no request
 * header, so a host whose routes need them passes fetchEventSource (or
 * FabricClient.openStream) instead.
 */
export type EventSourceFactory = (url: string) => EventSourceLike;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** What fetchEventSource takes: the headers of every request and the fetch to send it with. */
export interface FetchEventSourceInit {
  /** Read on every open, so a header that changes (a token) is current. */
  headers?: () => Record<string, string>;
  fetch?: Fetch;
  /** The requests' mode; "same-origin" fails a redirect to another origin, which would take the headers along. */
  mode?: RequestMode;
}

/**
 * An EventSourceFactory over fetch (0.10.0): the stream is a GET with the
 * headers of init (credentials "same-origin"). It fires "open" on a 200
 * text/event-stream answer, "alive" for every piece read and "error" with readyState 2 on any other
 * answer, a read error or the end of the stream; status, retryAfter and
 * problemCode then say what the server answered. close() aborts the
 * request. Comments and multi-line data are parsed as EventSource does;
 * it does not reconnect by itself (the subscribe functions do).
 */
export function fetchEventSource(init: FetchEventSourceInit = {}): EventSourceFactory {
  return (url) => new FetchEventSource(url, init);
}

class FetchEventSource implements EventSourceLike {
  readonly heartbeats = true;
  readyState = 0;
  status?: number;
  retryAfter?: number;
  problemCode?: string;
  private readonly listeners = new Map<string, ((ev: MessageEvent) => void)[]>();
  private readonly ctrl = new AbortController();
  private closed = false;

  constructor(url: string, init: FetchEventSourceInit) {
    void this.run(url, init);
  }

  addEventListener(type: string, fn: (ev: MessageEvent) => void): void {
    const l = this.listeners.get(type);
    if (l) l.push(fn);
    else this.listeners.set(type, [fn]);
  }

  close(): void {
    this.closed = true;
    this.readyState = CLOSED;
    this.ctrl.abort();
  }

  private emit(type: string, data?: string, lastEventId = ""): void {
    if (this.closed && type !== "error") return;
    const ev =
      typeof MessageEvent === "function"
        ? new MessageEvent(type, { data, lastEventId })
        : ({ type, data, lastEventId } as unknown as MessageEvent);
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }

  private fail(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = CLOSED;
    this.ctrl.abort();
    for (const fn of this.listeners.get("error") ?? []) fn(new Event("error") as MessageEvent);
  }

  private async run(url: string, init: FetchEventSourceInit): Promise<void> {
    const doFetch: Fetch = init.fetch ?? ((i, o) => fetch(i, o));
    let res: Response;
    try {
      res = await doFetch(url, {
        method: "GET",
        headers: { Accept: "text/event-stream", ...(init.headers?.() ?? {}) },
        credentials: "same-origin",
        ...(init.mode ? { mode: init.mode } : {}),
        cache: "no-store",
        signal: this.ctrl.signal,
      });
    } catch {
      this.fail();
      return;
    }
    if (this.closed) return;
    const type = (res.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
    if (res.status !== 200 || type !== "text/event-stream" || !res.body) {
      this.status = res.status;
      const ra = Number.parseInt(res.headers.get("Retry-After") ?? "", 10);
      if (Number.isFinite(ra) && ra >= 0) this.retryAfter = ra;
      try {
        const p: unknown = JSON.parse(await res.text());
        if (p && typeof p === "object" && typeof (p as { code?: unknown }).code === "string") this.problemCode = (p as { code: string }).code;
      } catch {
        // not a problem
      }
      this.fail();
      return;
    }
    this.readyState = 1;
    this.emit("open");
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    const frame = { event: "", data: [] as string[], id: "" };
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (this.closed) return;
        if (done) break;
        this.emit("alive");
        buf += dec.decode(value, { stream: true });
        // A CR at the end may be the first half of a CRLF: kept for the next chunk.
        const hold = buf.endsWith("\r") ? "\r" : "";
        const lines = (hold ? buf.slice(0, -1) : buf).split(/\r\n|\r|\n/);
        buf = (lines.pop() ?? "") + hold;
        for (const line of lines) this.line(line, frame);
      }
    } catch {
      // a read error ends the stream as its end does
    }
    this.fail();
  }

  private line(line: string, f: { event: string; data: string[]; id: string }): void {
    if (line === "") {
      if (f.data.length > 0) this.emit(f.event || "message", f.data.join("\n"), f.id);
      f.event = "";
      f.data = [];
      return;
    }
    if (line.startsWith(":")) return;
    const i = line.indexOf(":");
    const name = i < 0 ? line : line.slice(0, i);
    let value = i < 0 ? "" : line.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (name === "event") f.event = value;
    else if (name === "data") f.data.push(value);
    else if (name === "id" && !value.includes("\0")) f.id = value;
  }
}

/** What the stream helpers take beside the callbacks. */
export interface StreamOptions {
  /**
   * Called when the stream opens again after a gap — the browser's own
   * reconnect, a reopen after a failed connection, a hidden tab shown
   * again: events may have been missed, so the caller reloads.
   */
  onResync?: () => void;
  /** Whether the stream closes while the page is hidden; true by default where there is a document. */
  pauseWhenHidden?: boolean;
  /**
   * Whether the first open resyncs too: the caller was subscribed before
   * and may have missed events in between (a store connecting again). The
   * reload then follows the server-side subscription, not precedes it.
   */
  resyncOnFirstOpen?: boolean;
  /**
   * Called once when the server refuses the stream with 403 (a source that
   * reports the status, as fetchEventSource does): the subscription ends
   * and is not reopened. The argument is the problem code, when one came.
   */
  onDenied?: (code: string | undefined) => void;
  /** Called once when the server answers 404: what the stream is about is gone. The subscription ends, as after onDenied. */
  onGone?: () => void;
  /**
   * Called with the id of a stream_check (0.31.0): the server is short of
   * places and keeps the one whose client answers within 4 s
   * (FabricClient.streamAlive). A stream without an answer may be ended.
   */
  onCheck?: (id: string) => void;
  /** Called with every change of the connection's state. */
  onState?: (s: StreamState) => void;
  /** How long a source with heartbeats may be silent before it is closed and opened again: 30000 by default, 0 for any time. */
  silenceMs?: number;
}

/** onResync runs at most once per this many ms; opens within it share one trailing call. */
export const RESYNC_MIN_MS = 5000;

/** How long a connection may be silent, and how long an open may take: two of the server's heartbeats. */
const SILENCE_MS = 30000;
/** The pauses after streams that opened and never said anything: each open reloads what the page shows. */
const MUTE_PAUSES_MS = [...PAUSES_MS, SLOW_MS];
/** How often the silence is looked at. */
const WATCH_MS = 5000;
const CLOSED = 2;

// Same-origin cookies only, as the client's fetch sends them
// (credentials: "same-origin").
const defaultOpen: EventSourceFactory = (u) => new EventSource(u);

/**
 * Opens the stream at url and hands each event of types with its parsed
 * data to deliver. It reopens a stream that failed for good or went silent,
 * after growing pauses and at once when the network is back; closes it while
 * the page is hidden and reopens it when shown; and calls onResync on every
 * open but the first (the first too when the page was hidden), at most once
 * per RESYNC_MIN_MS. Returns the close function.
 */
function openStream(
  url: string,
  types: readonly string[],
  deliver: (type: string, msg: MessageEvent) => void,
  open: EventSourceFactory,
  opts: StreamOptions,
): () => void {
  const doc = opts.pauseWhenHidden !== false && typeof document !== "undefined" ? document : null;
  const win = typeof window !== "undefined" ? window : null;
  const silence = opts.silenceMs ?? SILENCE_MS;
  let es: EventSourceLike | null = null;
  // Whether es is open.
  let isOpen = false;
  // Whether an open has been seen or a gap made one due: the next open
  // resyncs. A page loaded hidden opens its first stream late, after its
  // loads, so that open resyncs too.
  let resyncDue = !!doc?.hidden || !!opts.resyncOnFirstOpen;
  let attempt = 0;
  // Whether es read something after its open: a proxy may pass the open on
  // and hold back what follows, which another open does not repair.
  let proved = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // The server asked for no open before then.
  let notBefore = 0;
  let notBeforeWait = 0;
  let done = false;
  // A stream that opens and drops repeatedly (a proxy cutting idle
  // connections) reloads once per RESYNC_MIN_MS, not on every open.
  let lastResync = -Infinity;
  let resyncTimer: ReturnType<typeof setTimeout> | null = null;
  const resync = () => {
    if (!opts.onResync || resyncTimer) return;
    const run = () => {
      resyncTimer = null;
      if (done) return;
      lastResync = Date.now();
      opts.onResync?.();
    };
    // Never longer than the whole: the clock may have been set back.
    const wait = Math.min(lastResync + RESYNC_MIN_MS - Date.now(), RESYNC_MIN_MS);
    if (wait <= 0) run();
    else resyncTimer = setTimeout(run, wait);
  };

  let state: StreamState["state"] | null = null;
  let lastAlive: number | null = null;
  const say = (to: StreamState["state"]) => {
    if (state === to) return;
    state = to;
    opts.onState?.({ state, lastAlive });
  };

  // Since when the present source owes a sign of life: its opening, then
  // whatever it read last. On the clock, not a timer: a machine that slept
  // ran none.
  let quietSince = 0;
  const alive = () => (lastAlive = quietSince = Date.now());
  const prove = () => {
    alive();
    proved = true;
    attempt = 0;
  };
  const look = () => {
    if (!es || silence <= 0 || (isOpen && !es.heartbeats)) return;
    const now = Date.now();
    // The clock was set back: the span starts over.
    if (now < quietSince) quietSince = now;
    if (now - quietSince < silence) return;
    if (isOpen) say("lost");
    if (proved) {
      stop();
      start();
    } else {
      failed(0, isOpen ? MUTE_PAUSES_MS : undefined);
    }
  };

  const stop = () => {
    es?.close();
    es = null;
    isOpen = proved = false;
  };
  const start = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (state !== "lost") say("connecting");
    const src = open(url);
    es = src;
    quietSince = Date.now();
    for (const type of types) {
      src.addEventListener(type, (msg) => {
        if (es !== src) return;
        prove();
        deliver(type, msg);
      });
    }
    src.addEventListener("stream_check", (msg) => {
      if (es !== src) return;
      prove();
      const id = (parseData(msg)?.data as { id?: unknown } | null | undefined)?.id;
      if (typeof id === "string") opts.onCheck?.(id);
    });
    if (src.heartbeats) src.addEventListener("alive", () => es === src && prove());
    src.addEventListener("open", () => {
      if (es !== src) return;
      isOpen = true;
      if (src.heartbeats) alive();
      else prove();
      say("open");
      if (resyncDue) resync();
      resyncDue = true;
    });
    src.addEventListener("error", () => {
      if (es !== src) return;
      if (src.readyState !== CLOSED) {
        // The browser opens it again by itself.
        isOpen = false;
        quietSince = Date.now();
        if (state === "open") say("connecting");
        return;
      }
      if (src.status === 403) {
        // Refused for good: no retry loop; the caller shows why.
        end();
        opts.onDenied?.(src.problemCode);
        return;
      }
      if (opts.onGone && src.status === 404 && src.problemCode === "not_found") {
        end();
        opts.onGone();
        return;
      }
      // The server's limit of open streams: not before its Retry-After.
      failed(src.status === 503 && src.retryAfter !== undefined ? src.retryAfter * 1000 : 0);
    });
  };
  // The source ended, or its open did not come: the next one after a pause.
  const failed = (atLeast = 0, pauses?: readonly number[]) => {
    const wasOpen = isOpen;
    stop();
    // The end of an open stream is ordinary (a restart, a switched node);
    // lost is the connection that does not come back at the first try.
    if (!wasOpen && resyncDue) say("lost");
    else if (state !== "lost") say("connecting");
    resyncDue = true;
    notBefore = Date.now() + atLeast;
    notBeforeWait = atLeast;
    startAfter(Math.max(atLeast, pauseBefore(attempt++, pauses)));
  };
  const startAfter = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!done && !doc?.hidden) start();
    }, ms);
  };
  // Opens without waiting out a pause, but for the one the server asked for.
  const startNow = () => {
    attempt = 0;
    // Never longer than the whole: the clock may have been set back.
    const left = Math.min(notBefore - Date.now(), notBeforeWait);
    if (left > 0) startAfter(left);
    else start();
  };
  const onVisibility = () => {
    if (done || !doc) return;
    if (doc.hidden) {
      if (timer) clearTimeout(timer);
      timer = null;
      if (es) resyncDue = true;
      stop();
      if (state !== null) say("connecting");
    } else if (!es && !timer) {
      startNow();
    }
  };
  // The network is back, or the page is: no use in waiting out a pause.
  const onReturn = () => {
    if (done || doc?.hidden) return;
    if (es) look();
    else startNow();
  };

  const watch = setInterval(look, WATCH_MS);
  function end() {
    done = true;
    clearInterval(watch);
    if (timer) clearTimeout(timer);
    if (resyncTimer) clearTimeout(resyncTimer);
    doc?.removeEventListener("visibilitychange", onVisibility);
    win?.removeEventListener("online", onReturn);
    win?.removeEventListener("pageshow", onReturn);
    stop();
  }

  doc?.addEventListener("visibilitychange", onVisibility);
  win?.addEventListener("online", onReturn);
  win?.addEventListener("pageshow", onReturn);
  if (!doc?.hidden) start();
  return end;
}

/** The data of msg as JSON, or undefined when it is not JSON. */
function parseData(msg: MessageEvent, keep?: readonly string[]): { data: unknown } | undefined {
  try {
    return { data: parseJson(String(msg.data), keep) };
  } catch {
    return undefined;
  }
}

/**
 * Subscribes to the stream at `url` and calls `onEvent` for every event;
 * an event whose data is not JSON is skipped. A failed connection is
 * reopened, the stream rests while the page is hidden, and
 * `opts.onResync` says when events may have been missed. Returns the
 * close function.
 */
export function subscribeStream(
  url: string,
  onEvent: (ev: StreamEvent) => void,
  open: EventSourceFactory = defaultOpen,
  opts: StreamOptions = {},
): () => void {
  return openStream(
    url,
    STREAM_EVENTS,
    (type, msg) => {
      // An event's data keeps its integers beyond 2^53 exact, as the
      // client's event routes do.
      const p = parseData(msg, type === "cluster_event" ? ["data"] : undefined);
      if (p) onEvent({ type, data: p.data } as StreamEvent);
    },
    open,
    opts,
  );
}

/** The event types of the controller stream (GET /controller/stream). */
export const CONTROLLER_STREAM_EVENTS = [
  "node_added",
  "node_updated",
  "node_removed",
  "connection",
  "subscription",
  "commissioning_progress",
  "update",
  "topology_changed",
  "controller_diagnostic_event",
  "diagnostic_report",
  "link_progress",
  "wake_progress",
] as const;

export type ControllerStreamEventType = (typeof CONTROLLER_STREAM_EVENTS)[number];

/**
 * One controller stream event; controller_diagnostic_event (0.9.0) carries
 * a trace entry, diagnostic_report (0.24.0) a kept report's head,
 * link_progress (0.28.0) a link operation's progress, every other a
 * ControllerEvent.
 */
export type ControllerStreamEvent =
  | { type: Exclude<ControllerStreamEventType, "controller_diagnostic_event" | "diagnostic_report" | "link_progress">; data: ControllerEvent }
  | { type: "controller_diagnostic_event"; data: DiagnosticEvent }
  | { type: "diagnostic_report"; data: DiagnosticReportSummary }
  | { type: "link_progress"; data: LinkProgress };

/**
 * Subscribes to the controller stream at `url`, as subscribeStream does
 * for the node's. Returns the close function.
 */
export function subscribeControllerStream(
  url: string,
  onEvent: (ev: ControllerStreamEvent) => void,
  open: EventSourceFactory = defaultOpen,
  opts: StreamOptions = {},
): () => void {
  return openStream(
    url,
    CONTROLLER_STREAM_EVENTS,
    (type, msg) => {
      const p = parseData(msg);
      if (p) onEvent({ type, data: p.data } as ControllerStreamEvent);
    },
    open,
    opts,
  );
}

/**
 * Subscribes to the log stream at `url` (GET /operation/log/stream) and
 * calls `onRecord` for every log_record. Returns the close function.
 */
export function subscribeLogStream(
  url: string,
  onRecord: (rec: LogRecord) => void,
  open: EventSourceFactory = defaultOpen,
  opts: StreamOptions = {},
): () => void {
  return openStream(
    url,
    ["log_record"],
    (_type, msg) => {
      const p = parseData(msg);
      if (p) onRecord(p.data as LogRecord);
    },
    open,
    opts,
  );
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The Operation page's log helpers: merging the ring with the stream,
// filtering, and the text a copy puts on the clipboard.
import type { LogLevelName, LogRecord } from "../../api/client";
import type { Translate } from "../../i18n";

/** The contract's levels, lowest first (LogLevel.levels). */
export const LEVELS: readonly LogLevelName[] = ["debug", "info", "warn", "error"];

/** How many records the page keeps: the route's maximum limit. */
export const KEEP_RECORDS = 2000;

const sameRecord = (a: LogRecord, b: LogRecord) => a.seq === b.seq && a.time === b.time && a.msg === b.msg && a.level === b.level;

/** The records of one process as one list: each once, oldest first, the newest KEEP_RECORDS. */
function union(a: LogRecord[], b: LogRecord[]): LogRecord[] {
  const bySeq = new Map<number, LogRecord>();
  for (const r of [...a, ...b]) bySeq.set(r.seq, r);
  return [...bySeq.values()].sort((x, y) => x.seq - y.seq).slice(-KEEP_RECORDS);
}

/**
 * held, and the ring the server answered. A record in both says that one
 * process wrote them, which are then one list. Without one the server was
 * started again, or more was logged meanwhile than the ring holds: the ring
 * alone, as the numbers of two processes do not order their records.
 * streamed came on the connection the ring was asked on, before its answer.
 */
export function mergeRecords(held: LogRecord[], ring: LogRecord[], streamed: LogRecord[] = []): LogRecord[] {
  const now = union(ring, streamed);
  if (now.length === 0) return held.slice(-KEEP_RECORDS);
  const bySeq = new Map(now.map((r) => [r.seq, r]));
  const before = held.filter((r) => !streamed.includes(r));
  return before.some((r) => bySeq.has(r.seq) && sameRecord(r, bySeq.get(r.seq)!)) ? union(before, now) : now;
}

/**
 * records with one streamed record added. The stream delivers in order, so
 * a newer number is appended without a sort. A number at or below the
 * newest one is a record already held (dropped), a gap filled late
 * (merged), or one of a restarted daemon, which numbers from the start
 * again: then the previous process's records go, so two sequences never
 * interleave. The times are compared as times: their texts have as many
 * digits as they need, so they do not sort.
 */
export function appendRecord(records: LogRecord[], rec: LogRecord): LogRecord[] {
  const last = records.at(-1);
  if (!last || rec.seq > last.seq) return [...records, rec].slice(-KEEP_RECORDS);
  const same = records.find((r) => r.seq === rec.seq);
  if (same) return sameRecord(same, rec) ? records : [rec];
  return Date.parse(rec.time) <= Date.parse(last.time) ? union(records, [rec]) : [rec];
}

/**
 * records with the streamed ones of batch added, as appendRecord adds each, in one step.
 */
export function appendRecords(records: LogRecord[], batch: LogRecord[]): LogRecord[] {
  let out = records;
  let run: LogRecord[] = [];
  const flush = () => {
    if (run.length === 0) return;
    out = [...out, ...run].slice(-KEEP_RECORDS);
    run = [];
  };
  for (const rec of batch) {
    const last = run.at(-1) ?? out.at(-1);
    if (!last || rec.seq > last.seq) {
      run.push(rec);
      continue;
    }
    flush();
    out = appendRecord(out, rec);
  }
  flush();
  return out;
}

/** The records at minLevel or above whose message or attributes contain text (case-insensitive). */
export function visibleRecords(records: LogRecord[], minLevel: LogLevelName, text: string): LogRecord[] {
  const floor = LEVELS.indexOf(minLevel);
  const needle = text.trim().toLowerCase();
  return records.filter((r) => {
    if (LEVELS.indexOf(r.level) < floor) return false;
    if (!needle) return true;
    return searchText(r).toLowerCase().includes(needle);
  });
}

/** What the search reads: the record's texts as they are. */
function searchText(r: LogRecord): string {
  return [r.time, r.level.toUpperCase(), r.msg, ...Object.entries(r.attrs).map(([k, v]) => `${k}=${v}`)].join(" ");
}

// Characters that end a line, steer a terminal or turn the reading direction.
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** text as it is, or as JSON text when it holds an UNSAFE character or matches also. */
function quoted(text: string, also: RegExp): string {
  if (!UNSAFE.test(text) && !also.test(text)) return text;
  // JSON.stringify escapes only the C0 controls; the others are written in UTF-16 units.
  return JSON.stringify(text).replace(new RegExp(UNSAFE, "gu"), (c) =>
    Array.from({ length: c.length }, (_, i) => "\\u" + c.charCodeAt(i).toString(16).padStart(4, "0")).join(""),
  );
}

/**
 * One record as exactly one line of text: time, level, message, attributes.
 * A device or another controller chooses parts of the texts, so a text that
 * could read as another record or another attribute is quoted, its control
 * characters escaped.
 */
export function recordLine(r: LogRecord): string {
  const attrs = Object.entries(r.attrs).map(([k, v]) => `${quoted(k, /[\s="]|^$/)}=${quoted(v, /[\s="]|^$/)}`);
  return [r.time, r.level.toUpperCase(), quoted(r.msg, /[="]/), ...attrs].join(" ");
}

/** seconds as days, hours and minutes, the largest two units. */
export function formatUptime(t: Translate, seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return t("operation.uptime_days", { d, h });
  if (h > 0) return t("operation.uptime_hours", { h, m });
  return t("operation.uptime_minutes", { m });
}

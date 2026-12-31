// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from shadcn/ui, Copyright 2023 shadcn, MIT.

// Class composition and text matching for the kit. Ported from
// openccu-loom assets/ui/src/lib/utils.ts:1-65 at b40b289a; cn is
// shadcn/ui's (apps/www/lib/utils.ts:4-6, shadcn-ui/ui at a2abc4ad).
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { stringifyJson } from "../api/json";

/** Tailwind class composition: conditional classes, conflicts resolved. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * A name somebody else chose — a device, another controller, a host's
 * user — with the id it cannot imitate, for a question or a title: the name
 * between Unicode isolates and without line breaks, control characters and
 * characters that turn the reading direction, so it changes nothing of the
 * text around it. The id alone when there is no other name.
 */
export function withId(name: string, id: string): string {
  const clean = name
    .replace(/[\p{Zl}\p{Zp}\t\n\r]+/gu, " ")
    .replace(/[\p{Cc}\p{Bidi_Control}]/gu, "")
    .trim();
  return clean === "" || clean === id ? id : `\u2068${clean}\u2069 (${id})`;
}

/**
 * A case-insensitive predicate over a free-text search term: `|` separates
 * alternatives, each matched as a literal substring, so `lamp|light` finds
 * both and a pasted name with parentheses finds itself. The term is never
 * run as a regular expression: a backtracking pattern typed one character
 * at a time against host-supplied text froze the tab. Diverges from the
 * port's source, which also tried the term as a regex.
 */
export function makeTextMatcher(term: string): (text: string) => boolean {
  const alternatives = term
    .split("|")
    .map((a) => a.trim().toLowerCase())
    .filter((a) => a !== "");
  if (alternatives.length === 0) return () => true;
  return (text: string) => {
    const lower = text.toLowerCase();
    return alternatives.some((a) => lower.includes(a));
  };
}

/**
 * A generic value (an attribute's, an event's data) as indented JSON, with
 * a 64-bit integer kept as its source text printed as written
 * (stringifyJson). stringifyJson refuses an unsafe JS number, since a
 * request must not carry a rounded one; a display shows it as
 * JSON.stringify does rather than fail the page.
 */
export function formatJson(value: unknown): string {
  try {
    return stringifyJson(value, 2);
  } catch {
    return JSON.stringify(value, null, 2);
  }
}

/** Reads a string from localStorage, `fallback` when absent or unavailable. */
export function loadLS(key: string, fallback = ""): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Best-effort write to localStorage. */
export function saveLS(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable — the value simply does not persist.
  }
}

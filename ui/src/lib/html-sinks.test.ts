// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The guard of the places that turn text into markup or code. The pages show
// names, labels and log lines that devices, other controllers and hosts
// choose; Svelte's interpolation keeps them text. A {@html}, an innerHTML or
// an eval does not, so every one in the sources is listed here, and every
// listed one shows what qrSvgOrNull returns: an SVG built from the numbers of
// the module matrix, with nothing of the payload in it. Another one is a
// decision: it needs an entry, and a text that came from outside is none.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../", import.meta.url));

// "file (under src/) :: what is inserted" → how many places insert it.
const ALLOWED: Record<string, number> = {
  "lib/pages/controller/OnboardingInventory.svelte :: {@html svg}": 2,
  "lib/pages/controller/node/Window.svelte :: {@html qrSvg}": 1,
  "lib/pages/node/Pair.svelte :: {@html qrSvg}": 1,
};

const SINKS =
  /\{\s*@html\b[^}]*\}?|\b(?:innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|parseFromString|srcdoc)\b|\bdocument\s*\.\s*write(?:ln)?\b|\beval\s*\(|\bnew\s+Function\b/g;

function sinks(text: string): string[] {
  return [...text.matchAll(SINKS)].map((m) => m[0].replace(/\s+/g, " "));
}

/** The sources a page is built from: no tests and no test support. */
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (path.relative(SRC, p) !== "test") out.push(...sources(p));
    } else if (/\.(svelte|ts|js|html)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("text that becomes markup or code", () => {
  const files = new Map(sources(SRC).map((f) => [path.relative(SRC, f).split(path.sep).join("/"), fs.readFileSync(f, "utf8")]));
  const found: Record<string, number> = {};
  for (const [file, text] of files) for (const s of sinks(text)) found[`${file} :: ${s}`] = (found[`${file} :: ${s}`] ?? 0) + 1;

  it("finds each kind", () => {
    const samples = [
      "{@html name}",
      "{ @html name }",
      "el.innerHTML = name",
      'el["outerHTML"]',
      "el.insertAdjacentHTML('beforeend', name)",
      "document.write(name)",
      "eval(name)",
      "new Function(name)",
      "<iframe srcdoc={name}>",
      "range.createContextualFragment(name)",
      "new DOMParser().parseFromString(name, type)",
    ];
    for (const s of samples) expect(sinks(s), s).toHaveLength(1);
    expect(sinks("{name} medieval(1) functionName")).toEqual([]);
    expect(files.size).toBeGreaterThan(100);
  });

  it("stands in the listed places only", () => {
    expect(found).toEqual(ALLOWED);
  });

  it("shows there what qrSvgOrNull returned", () => {
    for (const id of Object.keys(ALLOWED)) {
      const [file, tag] = id.split(" :: ");
      const name = /\{@html (\w+)\}/.exec(tag)?.[1];
      const values = [...(files.get(file) ?? "").matchAll(new RegExp(`\\b(?:const|let) ${name}\\b[^=]*=(.*)`, "g"))].map((m) => m[1]);
      expect(values.length, id).toBeGreaterThan(0);
      for (const v of values) expect(v, id).toMatch(/\bqrSvgOrNull\(/);
    }
  });
});

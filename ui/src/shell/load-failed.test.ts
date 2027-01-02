// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// A page whose scripts the server does not have says so instead of staying blank.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const html = fs.readFileSync(path.resolve(process.cwd(), "src/shell/index.html"), "utf8");
const shown = () => [...document.querySelectorAll<HTMLElement>("#app p")].filter((p) => !p.hidden).map((p) => p.lang);

afterEach(() => (document.body.innerHTML = ""));

describe("the shell's index.html", () => {
  it("shows nothing at first, and a text in one language once a script fails to load", () => {
    document.body.innerHTML = html.match(/<body>([\s\S]*)<\/body>/)![1];
    new Function(html.match(/<script>([\s\S]*?)<\/script>/)![1])();
    expect(shown()).toEqual([]);
    window.dispatchEvent(new ErrorEvent("error", { message: "a script's own error" }));
    expect(shown()).toEqual([]);
    document.querySelector("script[type=module]")!.dispatchEvent(new Event("error"));
    expect(shown()).toEqual(["en"]);
  });
});

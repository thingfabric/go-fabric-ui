// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

import { expect, it } from "vitest";
import { NoAnswerError } from "../api/client";
import { createTranslator } from "../i18n";
import { problemText } from "./problem";

it("says of a request without an answer whether it may have been done", () => {
  const t = createTranslator(() => "en");
  const text = (write: boolean) => problemText(t, new NoAnswerError("limit", { kind: "list", method: write ? "PUT" : "GET", path: "/x", write }));
  expect(text(true)).not.toBe(text(false));
  for (const write of [true, false]) expect(text(write)).not.toContain("/x");
});

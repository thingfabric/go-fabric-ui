// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The surface report's structured parts as the pages say them (since
// go-fabric v0.38.0): the catalogue's English text, so the
// sentences read as go-fabric's surface.Reason.String does.
import { describe, expect, it } from "vitest";
import { createTranslator } from "../../i18n";
import { levelOrigin, noReason, reasonText, stateText } from "./surface";

const t = createTranslator(() => "en");

describe("surface text", () => {
  it("says the level's origin", () => {
    expect(levelOrigin(t, { kind: "pin" })).toBe("the pin");
    expect(levelOrigin(t, { kind: "profile", profiles: ["apple-home", "home-assistant"] })).toBe("apple-home, home-assistant");
    expect(levelOrigin(t, { kind: "later" as "pin" })).toBe("later");
  });

  it("says a reason from its code", () => {
    expect(noReason({})).toBe(true);
    expect(reasonText(t, {})).toBe("");
    expect(reasonText(t, { code: "absent-at-level", detail: "1.4.2" })).toBe("absent at level 1.4.2");
    expect(reasonText(t, { code: "absent-at-version", detail: "1.6" })).toBe("not in Matter 1.6");
    expect(reasonText(t, { code: "withheld-at-version", detail: "no server" })).toBe("withheld: no server");
    expect(reasonText(t, { code: "custom", detail: "flagged" })).toBe("flagged");
    expect(reasonText(t, { code: "mandatory-at-pin", overruled: "absent-at-level", detail: "1.4.2" })).toBe(
      "kept: mandatory at pin (absent at level 1.4.2)",
    );
    expect(reasonText(t, { code: "later" as "custom", detail: "x" })).toBe("later: x");
  });

  it("says a change's side", () => {
    expect(stateText(t, "cluster", { present: false })).toBe("");
    expect(stateText(t, "device-type", { present: true, revisions: [3, 2] })).toBe("revision 3, revision 2");
    expect(stateText(t, "device-type", { present: true, positions: [0] })).toBe("position 0");
    expect(stateText(t, "command", { present: true, list: "generated" })).toBe("generated");
    expect(stateText(t, "feature", { present: true })).toBe("set");
    expect(stateText(t, "event", { present: true })).toBe("served");
  });
});

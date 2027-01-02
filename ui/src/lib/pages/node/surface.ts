// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// What the status row, the Surface page and the endpoint page share about
// go-fabric's surface report: how the level's origin, a decision's reason,
// a change's sides and the ids read. Since go-fabric v0.38.0 the report
// carries no text form: the page renders each from
// its code.
import { named } from "../../i18n";
import type { SurfaceElementChange, SurfaceLevelOrigin, SurfaceReason, SurfaceState } from "../../api/client";
import type { Translate } from "../../i18n";

/**
 * The level's origin as the pages say it (go-fabric surface.LevelOrigin):
 * the pin, an explicit level, or the selected profiles that set it; a kind
 * the page does not know is shown as it comes.
 */
export function levelOrigin(t: Translate, origin: SurfaceLevelOrigin): string {
  switch (origin.kind) {
    case "explicit":
      return t("node.status.level_origin_explicit");
    case "pin":
      return t("node.status.level_origin_pin");
    case "profile":
      return (origin.profiles ?? []).join(", ");
    default:
      return origin.kind;
  }
}

/** The reason codes the catalogues name (go-fabric surface/reason.go reasonCodeNames). */
export const REASON_CODES = [
  "custom",
  "extension-not-enabled",
  "absent-at-level",
  "withheld",
  "feature-set-invalid",
  "surface-change-signal",
  "server-internal",
  "profile-remove",
  "profile-warn",
  "mandatory-at-pin",
  "absent-at-version",
  "withheld-at-version",
] as const satisfies readonly NonNullable<SurfaceReason["code"]>[];

const knownReason = (code: string): boolean => (REASON_CODES as readonly string[]).includes(code);

/** Whether a decision carries no reason: a silent keep's `{}`. */
export const noReason = (r: SurfaceReason): boolean => !r.code && !r.detail;

/**
 * A decision's reason as the pages say it, the catalogue's sentence for its
 * code with the detail it names (go-fabric surface.Reason.String renders
 * the same codes); "" for no reason. "mandatory-at-pin" names the reason
 * it overruled. A code the page does not know reads "<code>: <detail>".
 */
export function reasonText(t: Translate, r: SurfaceReason): string {
  if (!r.code) return r.detail ?? "";
  const detail = r.detail ?? "";
  if (!knownReason(r.code)) return detail ? `${r.code}: ${detail}` : r.code;
  if (r.code === "mandatory-at-pin") {
    return t("node.surface.reason.mandatory-at-pin", { overruled: reasonText(t, { code: r.overruled, detail }) });
  }
  return t(`node.surface.reason.${r.code}`, { detail });
}

/** The words a change's side is said in (`node.surface.state.<word>`). */
export const STATE_WORDS = ["revision", "position", "set", "served", "accepted", "generated"] as const;

/**
 * One side of an element change as the pages say it: "" where the element
 * is absent; a device type's or cluster's revisions, a device type's
 * positions when only the order moved, the list a command is in, a
 * feature "set", an attribute or event "served".
 */
export function stateText(t: Translate, kind: SurfaceElementChange["kind"], s: SurfaceState): string {
  if (!s.present) return "";
  if (s.revisions?.length) return s.revisions.map((n) => t("node.surface.state.revision", { n })).join(", ");
  if (s.positions?.length) return s.positions.map((n) => t("node.surface.state.position", { n })).join(", ");
  if (s.list) return named(t, `node.surface.state.${s.list}`, s.list);
  return t(kind === "feature" ? "node.surface.state.set" : "node.surface.state.served");
}

/**
 * An id of the report ("0x" and lowercase hex, as wide as its kind) as the
 * pages print ids: uppercase, at least four digits. A value that is not
 * hex is returned as it is.
 */
export function hexId(id: string, width = 4): string {
  const n = Number(id);
  if (!id.startsWith("0x") || !Number.isFinite(n)) return id;
  return `0x${n.toString(16).toUpperCase().padStart(width, "0")}`;
}

/** The first twelve hex digits of a digest; the page puts the full value in a title. */
export const shortDigest = (digest: string) => digest.slice(0, 12);

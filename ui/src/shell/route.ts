// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The shell's hash routes: #/node/<page>, #/node/endpoint/<number>, the
// same under a node's key (#/node/<key>/<page>, #/node/<key>/endpoint/<n>,
// contract 0.5.0), #/node[/<key>]/diagnostics?report=<id> (contract 0.26.0),
// #/controller/<page>[?tab=<tab>], #/controller/links/new[?source=<id>…] (contract 0.28.0),
// #/controller/node/<id>[?tab=<tab>[&endpoint=<n>]] and #/operation. A segment after
// #/node/ that is no page name is a node's key; the Go side refuses a key
// that is one (fabricui reservedNodeKeys). Anything else is the default
// node's first page, as before the controller family.
import { ENDPOINT_MAX, REPORT_ID_PATTERN } from "../lib/api/client";
import { controllerNodeScope, nodeScope } from "../lib/unsaved.svelte";
import { linkPresetOf, NODE_ROUTES, type LinkPreset } from "../lib/context";

export type Route = {
  family: "node" | "controller" | "operation";
  page: string;
  nodeId?: string;
  tab?: string;
  endpoint?: number;
  /** The node's key; absent for the default node. */
  nodeKey?: string;
  /** The report the node's diagnostics page opens (?report=<id>, contract 0.26.0). */
  report?: string;
  /** The page link-new: what is chosen already (linkWizardHref, contract 0.28.0). */
  linkPreset?: LinkPreset;
};

/**
 * The scope of the unsaved input on route's page (FabricUI.unsaved): moving
 * within one loses nothing. defaultKey names the node the unkeyed routes show.
 */
export function scopeOf(route: Route, defaultKey?: string): string {
  if (route.family === "node") return nodeScope(route.nodeKey === defaultKey ? undefined : route.nodeKey);
  if (route.family === "operation") return "operation";
  if (route.nodeId) return controllerNodeScope(route.nodeId);
  return route.page === "link-new" ? "controller/links/new" : `controller/${route.page}`;
}

const NODE_PAGES: readonly string[] = NODE_ROUTES;

export function routeOf(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] === "operation")
    return { family: "operation", page: "operation" };
  if (parts[0] === "controller") {
    const tab = new URLSearchParams(query).get("tab") ?? undefined;
    if (parts[1] === "node" && parts[2] && /^[0-9a-f]{1,16}$/i.test(parts[2])) {
      const ep = new URLSearchParams(query).get("endpoint") ?? "";
      const endpoint =
        /^\d+$/.test(ep) && Number(ep) <= ENDPOINT_MAX ? Number(ep) : undefined;
      return {
        family: "controller",
        page: "node",
        nodeId: parts[2].toUpperCase().padStart(16, "0"),
        tab,
        ...(endpoint !== undefined ? { endpoint } : {}),
      };
    }
    if (parts[1] === "links")
      return parts[2] === "new"
        ? { family: "controller", page: "link-new", linkPreset: linkPresetOf(query) }
        : { family: "controller", page: "nodes", tab: "links" };
    return tab
      ? { family: "controller", page: parts[1] ?? "nodes", tab }
      : { family: "controller", page: parts[1] ?? "nodes" };
  }
  if (parts[0] !== "node") return { family: "node", page: "status" };
  let rest = parts.slice(1);
  let keyed: { nodeKey?: string } = {};
  if (rest[0] !== undefined && !NODE_PAGES.includes(rest[0])) {
    // A malformed % sequence (#/node/%) is no key: the default node's
    // first page, as for any other unreadable hash.
    let key: string;
    try {
      key = decodeURIComponent(rest[0]);
    } catch {
      return { family: "node", page: "status" };
    }
    keyed = { nodeKey: key };
    rest = rest.slice(1);
  }
  if (rest[0] === "endpoint") {
    const n = Number(rest[1]);
    return /^\d+$/.test(rest[1] ?? "") && n <= ENDPOINT_MAX
      ? { family: "node", page: "endpoint", endpoint: n, ...keyed }
      : { family: "node", page: "endpoints", ...keyed };
  }
  const page = rest[0] ?? "status";
  const report = new URLSearchParams(query).get("report") ?? "";
  return page === "diagnostics" && REPORT_ID_PATTERN.test(report)
    ? { family: "node", page, ...keyed, report }
    : { family: "node", page, ...keyed };
}

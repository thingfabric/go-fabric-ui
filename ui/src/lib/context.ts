// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The fabric-ui context: what every page reads — the client, the host's
// translator, toast and confirm, the node and controller stores and the
// links between the pages. A host provides it once above the pages (provideFabricUI); the
// standalone shell provides its own.
import { getContext, hasContext, onDestroy, setContext } from "svelte";
import { ENDPOINT_MAX, NODE_ID_PATTERN, type FabricClient, type LogRecord, type TopologyRef } from "./api/client";
import { subscribeLogStream, type StreamState } from "./api/stream";
import { defaultT, type Translate } from "./i18n";
import { createNodeStore, type NodeStore, type NodeStoreDeps, type Toast } from "./store.svelte";
import { createControllerStore, type ControllerStore, type ControllerStoreDeps } from "./controller-store.svelte";
import { askingAgain } from "./live.svelte";
import { mayPass, repeat } from "./reads";
import { createNodesStore, type NodesStore } from "./nodes-store.svelte";
import { createUnsaved, type Unsaved } from "./unsaved.svelte";
import { createVersion, type VersionState } from "./version.svelte";
import { createWake, type Wake } from "./wake.svelte";

export type { Toast } from "./store.svelte";

export interface ConfirmOptions {
  title: string;
  body?: string;
  destructive?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
  /**
   * Aborted when the page that asks is gone — the user went to another
   * node. A dialog that listens closes; one that does not is answered into
   * nothing, as the page then takes every answer for no.
   */
  signal?: AbortSignal;
  /**
   * The user types `text` to confirm, in a field that `label` names. The
   * dialog offers its confirmation once typedMatches says so, and answers
   * with what was typed: a plain true confirms nothing here.
   */
  typed?: { text: string; label: string };
}

/**
 * A host's dialog. It answers true or false, and a question with `typed`
 * with the text the user typed (or false): the package compares it, so a
 * dialog without the field refuses instead of skipping it.
 */
export type Confirm = (opts: ConfirmOptions) => Promise<boolean | string>;

// As the page shows it: blanks run together, and one letter is one letter
// however it is encoded.
const asRead = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();

/** Whether what was typed is the text a question asks for; never for an empty one. */
export const typedMatches = (text: string, typed: string): boolean => asRead(text) !== "" && asRead(text) === asRead(typed);

const browserConfirm: Confirm = async (o) => {
  const text = [o.title, o.body, o.typed?.label].filter(Boolean).join("\n\n");
  return o.typed ? (window.prompt(text) ?? false) : window.confirm(text);
};

/** The hrefs the pages link each other with; a host maps them onto its router. */
export interface Routes {
  status: string;
  pair: string;
  fabrics: string;
  selection: string;
  endpoints: string;
  /** The prefix of one endpoint's page; the page appends the endpoint number (contract 0.4.1). */
  endpoint: string;
  surface: string;
  diagnostics: string;
  topology: string;
  controllerNodes: string;
  /** The nodes page's network tab. */
  controllerNetwork: string;
  controllerCommission: string;
  controllerSettings: string;
  /** The controller's diagnostics (contract 0.9.0). */
  controllerDiagnostics: string;
  /** The controller's onboarding inventory (contract 0.13.0). */
  controllerInventory: string;
  /** The controller's software updates: the nodes' updates and the stored images (contract 0.19.0). */
  controllerUpdates: string;
  /** The nodes page's link tab (contract 0.28.0). */
  controllerLinks: string;
  /** The page that creates or repairs a link (contract 0.28.0); linkWizardHref appends what is chosen already. */
  controllerLinkNew: string;
  /** The prefix of one node's page; the page appends the node's 16-digit hex id. */
  controllerNode: string;
  /** The Operation page (contract 0.5.0). */
  operation: string;
}

export const defaultRoutes: Routes = {
  status: "#/node/status",
  pair: "#/node/pair",
  fabrics: "#/node/fabrics",
  selection: "#/node/selection",
  endpoints: "#/node/endpoints",
  endpoint: "#/node/endpoint/",
  surface: "#/node/surface",
  diagnostics: "#/node/diagnostics",
  topology: "#/node/topology",
  controllerNodes: "#/controller/nodes",
  controllerNetwork: "#/controller/nodes?tab=network",
  controllerCommission: "#/controller/commission",
  controllerSettings: "#/controller/settings",
  controllerDiagnostics: "#/controller/diagnostics",
  controllerInventory: "#/controller/inventory",
  controllerUpdates: "#/controller/updates",
  controllerLinks: "#/controller/nodes?tab=links",
  controllerLinkNew: "#/controller/links/new",
  controllerNode: "#/controller/node/",
  operation: "#/operation",
};

/** The node family's routes in defaultRoutes, the ones a keyed node's routes rewrite. */
export const NODE_ROUTES = ["status", "pair", "fabrics", "selection", "endpoints", "endpoint", "surface", "diagnostics", "topology"] as const;

/**
 * The routes of the standalone shell for the node `key` lists: the node
 * family's under #/node/<key>/…, everything else as given. Without a key,
 * the routes unchanged (the default node).
 */
export function routesForNode(routes: Routes, key: string | undefined): Routes {
  if (!key) return routes;
  const out = { ...routes };
  for (const r of NODE_ROUTES) out[r] = routes[r].replace(/^#\/node\//, `#/node/${encodeURIComponent(key)}/`);
  return out;
}

/** One end chosen before the link page opens; without an endpoint, the node alone. */
export interface LinkPresetEnd {
  node_id_hex: string;
  endpoint?: number;
}

/**
 * What is chosen before the link page opens. A source opens it at the
 * targets, a target at the sources; with both ends, their endpoints and the
 * clusters — a link to repair or to check — it opens at the review.
 */
export interface LinkPreset {
  source?: LinkPresetEnd;
  target?: LinkPresetEnd;
  /** The clusters as hex, and "all" for the whole endpoint. */
  clusters?: string[];
}

/** The link page's address with preset: source, source_ep, target, target_ep, clusters (comma-separated). */
export function linkWizardHref(routes: Pick<Routes, "controllerLinkNew">, preset: LinkPreset = {}): string {
  const q: string[] = [];
  for (const side of ["source", "target"] as const) {
    const end = preset[side];
    if (!end) continue;
    q.push(`${side}=${end.node_id_hex}`);
    if (end.endpoint !== undefined) q.push(`${side}_ep=${end.endpoint}`);
  }
  if (preset.clusters?.length) q.push(`clusters=${preset.clusters.join(",")}`);
  if (q.length === 0) return routes.controllerLinkNew;
  return routes.controllerLinkNew + (routes.controllerLinkNew.includes("?") ? "&" : "?") + q.join("&");
}

/** The preset of a query linkWizardHref wrote; a part that does not read is left out. */
export function linkPresetOf(query: string | URLSearchParams): LinkPreset {
  const q = new URLSearchParams(query);
  const out: LinkPreset = {};
  for (const side of ["source", "target"] as const) {
    const node = q.get(side) ?? "";
    if (!NODE_ID_PATTERN.test(node)) continue;
    const ep = q.get(`${side}_ep`) ?? "";
    out[side] = { node_id_hex: node.toUpperCase().padStart(16, "0"), ...(/^\d+$/.test(ep) && Number(ep) <= ENDPOINT_MAX ? { endpoint: Number(ep) } : {}) };
  }
  const clusters = (q.get("clusters") ?? "").split(",").filter((c) => c === "all" || /^0x[0-9a-f]{1,8}$/i.test(c));
  if (clusters.length > 0) out.clusters = clusters;
  return out;
}

/** The pages a topology node's ref names (TopologyRef.page) that list it by the id alone. */
const REF_PAGES = ["status", "endpoints", "fabrics", "diagnostics"] as const;

/**
 * The href of a topology node's ref: the page that already lists the node,
 * on the host's routes; a controller node's own page with its id, an
 * endpoint's own page with its number. Undefined for a page these routes
 * do not know.
 */
export function refHref(ref: TopologyRef | undefined, routes: Routes): string | undefined {
  if (!ref) return undefined;
  if (ref.page === "controller_node") return NODE_ID_PATTERN.test(ref.id) ? routes.controllerNode + ref.id : undefined;
  if (ref.page === "endpoints" && /^\d+$/.test(ref.id)) return routes.endpoint + ref.id;
  return (REF_PAGES as readonly string[]).includes(ref.page) ? routes[ref.page as (typeof REF_PAGES)[number]] : undefined;
}

export interface FabricUI {
  client: FabricClient;
  t: Translate;
  toast: Toast;
  /** Asks the user; true only for a yes, with the text typed where the question wants one. */
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  node: NodeStore;
  /** The node list (GET /nodes) and the node registry's writes (0.6.0); shared by every node's context. */
  nodes: NodesStore;
  controller: ControllerStore;
  /**
   * The requests that wait for a sleeping device (contract 0.31.0). A page
   * sends through it; the host renders one WakeNotice in its frame, without
   * which no request is offered to wait.
   */
  wake: Wake;
  routes: Routes;
  /**
   * Subscribes to the log stream (GET /operation/log/stream); returns the
   * close function. onDenied is called with the 403 problem code each time
   * the stream is refused; the default opens it again after a while, a
   * host's own may end there. onState is called with every change of the
   * connection, and onRing with the ring's records after a gap, as one list:
   * up to 2000, of which the page may have some. Without it they come one by
   * one.
   */
  subscribeLog: (
    onRecord: (rec: LogRecord) => void,
    onDenied?: (code: string) => void,
    onState?: (s: StreamState) => void,
    onRing?: (records: LogRecord[]) => void,
  ) => () => void;
  /** The input no request has sent yet. A host with a router of its own asks here before it leaves the pages; they own no beforeunload. */
  unsaved: Unsaved;
  /** The page's version against the server's, from every status; reactive. */
  version: VersionState;
  /** Loads the page anew (FabricUIOptions.reload); asks once before unsaved input is lost. */
  reload: () => Promise<void>;
  /**
   * The session ended, not by the user's will: forgets what was read and the
   * token, and closes the streams, but keeps the unsaved input and the ids of
   * running operations for the same user's return. For another user call reset.
   */
  suspend: () => void;
  /**
   * The user signed out: forgets everything the stores read, the client's
   * token or secret, the unsaved input and the ids of running operations,
   * and closes the streams. A host that keeps one context across users calls it at
   * every sign-out. Pages still shown turn to their notice; the next
   * loadStatus() or connect() starts for whoever is there then.
   */
  reset: () => void;
}

export interface FabricUIOptions {
  client: FabricClient;
  t?: Translate;
  toast?: Toast;
  confirm?: Confirm;
  routes?: Partial<Routes>;
  subscribe?: NodeStoreDeps["subscribe"];
  subscribeController?: ControllerStoreDeps["subscribe"];
  /** Subscribes to the log stream; the default opens an EventSource on the client's log stream URL. */
  subscribeLog?: FabricUI["subscribeLog"];
  /** Loads the host's page anew; location.reload() by default. */
  reload?: () => void;
}

const KEY = Symbol.for("@thingfabric/fabric-ui");

const consoleToast: Toast = {
  info: (m) => console.info(m),
  success: (m) => console.info(m),
  error: (m) => console.error(m),
};

/** Builds a context; the node store is created on the client. */
export function createFabricUI(opts: FabricUIOptions): FabricUI {
  const t = opts.t ?? defaultT;
  const toast = opts.toast ?? consoleToast;
  const unsaved = createUnsaved();
  const nodes = createNodesStore(opts.client);
  const node = createNodeStore(opts.client, { t, toast, subscribe: opts.subscribe, unsaved, onNodesChanged: () => void nodes.load() });
  const controller = createControllerStore(opts.client, { t, toast, subscribe: opts.subscribeController });
  const ask = opts.confirm ?? browserConfirm;
  const confirm: FabricUI["confirm"] = async (o) => {
    const answer = await ask(o);
    if (!o.typed || !answer || o.signal?.aborted) return !!answer && !o.signal?.aborted;
    if (typeof answer === "string" && typedMatches(o.typed.text, answer)) return true;
    toast.error(t("confirm.not_typed"));
    return false;
  };
  const wake = createWake({ client: opts.client, controller, t });
  const version = createVersion();
  opts.client.onServerVersion?.(version.seen);
  function suspend() {
    opts.client.setToken(undefined);
    node.suspend();
    controller.suspend();
    nodes.reset();
  }
  function reset() {
    suspend();
    node.reset();
    controller.reset();
    unsaved.discard();
  }
  return {
    client: opts.client,
    t,
    toast,
    confirm,
    node,
    nodes,
    controller,
    wake,
    routes: { ...defaultRoutes, ...opts.routes },
    subscribeLog: opts.subscribeLog ?? ((...to) => logSubscription(opts.client, ...to)),
    unsaved,
    version,
    async reload() {
      if (unsaved.any()) {
        const go = await confirm({
          title: t("unsaved.title"),
          body: t("unsaved.reload_body", { names: unsaved.names().join(", ") }),
          confirmLabel: t("unsaved.discard"),
          cancelLabel: t("unsaved.stay"),
          destructive: true,
        });
        if (!go) return;
        unsaved.discard();
      }
      (opts.reload ?? (() => location.reload()))();
    },
    suspend,
    reset,
  };
}

/** How many of the newest ring records a log resync reads: all the route gives, as nothing says how many were missed. */
const LOG_RESYNC_LIMIT = 2000;

/**
 * The default log subscription: the stream, and after a gap in it (a
 * reconnect, a hidden tab shown again) the newest page of the ring, asked for
 * until it answers. Not "since the last streamed record": a gap before any
 * streamed record, or a daemon restart that numbers from 1 again, would read
 * nothing. The page merges by seq. A refused stream (403) is said, and opened
 * again after growing pauses: the right may be missing for a moment.
 */
function logSubscription(...[client, onRecord, onDenied, onState, onRing]: [FabricClient, ...Parameters<FabricUI["subscribeLog"]>]): () => void {
  let unsub = () => {};
  let closed = false;
  let opened = false;
  // The server refused the stream, and none has been opened since.
  let over = false;
  const ring = repeat(async () => {
    let records: LogRecord[];
    try {
      records = (await client.logRecords({ limit: LOG_RESYNC_LIMIT })).records;
    } catch (err) {
      return !mayPass(err);
    }
    if (closed) return true;
    if (onRing) onRing(records);
    else records.forEach(onRecord);
    return true;
  });
  // The stream's open ends it.
  const openAgain = askingAgain(async () => {
    if (over) open();
    return false;
  });
  function open() {
    over = false;
    unsub();
    unsub = subscribeLogStream(client.logStreamUrl(), onRecord, client.openStream, {
      resyncOnFirstOpen: opened,
      onResync: () => void ring.now(),
      onCheck: (id) => void client.streamAlive(id),
      onDenied: (code) => {
        over = true;
        onDenied?.(code ?? "forbidden");
        openAgain.later();
      },
      onState: (s) => {
        if (s.state === "open") openAgain.stop();
        else ring.stop();
        onState?.(s);
      },
    });
    opened = true;
  }
  open();
  return () => {
    closed = true;
    ring.stop();
    openAgain.stop();
    unsub();
  };
}

/** Puts ui into the component context; call it in the component above the pages. */
export function provideFabricUI(ui: FabricUI): FabricUI {
  setContext(KEY, ui);
  return ui;
}

/**
 * The context the pages read; it throws outside provideFabricUI. Its
 * confirm is the calling component's: a question is about what that
 * component shows, and a dialog outlives a change of the route. Once the
 * component is destroyed, its questions are answered no, whatever the
 * dialog says, so the action behind one never meets another node.
 */
export function useFabricUI(): FabricUI {
  const ui = getContext<FabricUI | undefined>(KEY);
  if (!ui) throw new Error("fabric-ui: no context — call provideFabricUI above the pages");
  const page = new AbortController();
  onDestroy(() => page.abort());
  return {
    ...ui,
    confirm: async (opts) => !page.signal.aborted && (await ui.confirm({ ...opts, signal: page.signal })) && !page.signal.aborted,
  };
}

/** The translator of the context, or English outside one (the kit uses it). */
export function useT(): Translate {
  return hasContext(KEY) ? getContext<FabricUI>(KEY).t : defaultT;
}

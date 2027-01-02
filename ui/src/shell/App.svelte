<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The standalone shell the Go module serves at "/": the page families the
     host serves, found by presence — GET /node/status and GET
     /controller/status; a 404 hides a family, as does a disabled node next
     to a controller —, hash routing (#/node/<page>, #/controller/<page>,
     #/controller/node/<id>), the header with the family's tabs, toasts and
     the confirm dialog, the theme bridge. Contract 0.5.0 adds the node
     selector (GET /nodes; shown when the host lists more than one node,
     #/node/<key>/… for any but the default) and the Operation page
     (#/operation; its tab shows when GET /operation/info answers).
     Contract 0.6.0 adds the node registry: with Status.node_registry and
     admin rights the selector shows (one node is enough) and ends in
     "Create node…" — a label dialog, POST /nodes, then the new node's
     selection page; the list reloads on the stream's nodes_changed, and a
     keyed route whose node the list no longer holds goes to the default
     node. The API is "./api/v1" relative
     to the page, so the shell works under any base path (an Ingress among
     them). The probes repeat with a backoff while one is undecided (an
     answer that is neither the family nor a 404), and a refusal is asked
     again after longer pauses; with nothing to show,
     the shell says the server did not answer and offers a retry. A
     family's stream is open only while its pages are shown;
     the stream helper closes it while the tab is hidden. Contract 0.18.0
     adds the host's admin secret: while a status says admin_secret and the
     page holds no accepted secret, a login form takes the place of the
     pages and no stream opens; the secret is kept in the tab's
     sessionStorage (secret.ts) and sent on every request, and a refusal
     drops it and shows the form again. "Sign out" in the header drops it
     too, with everything the pages read. -->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { ApiError, createClient, deniedCode } from "../lib/api/client";
  import { askingAgain, pageHidden } from "../lib/live.svelte";
  import { createFabricUI, provideFabricUI, routesForNode } from "../lib/context";
  import { createTranslator, detectLocale } from "../lib/i18n";
  import { applySkin, isEmbedded, startHaBridge } from "../lib/theme/ha-bridge";
  import PageHeader from "../lib/kit/PageHeader.svelte";
  import PageShell from "../lib/kit/PageShell.svelte";
  import LoadingState from "../lib/kit/LoadingState.svelte";
  import EmptyState from "../lib/kit/EmptyState.svelte";
  import DeniedState from "../lib/kit/DeniedState.svelte";
  import Button from "../lib/kit/Button.svelte";
  import Select from "../lib/kit/Select.svelte";
  import Tabs from "../lib/kit/Tabs.svelte";
  import Operation from "../lib/pages/operation/Operation.svelte";
  import NodeFamily from "./NodeFamily.svelte";
  import NodeScope from "./NodeScope.svelte";
  import NodeStatus from "../lib/pages/node/Status.svelte";
  import NodePair from "../lib/pages/node/Pair.svelte";
  import NodeFabrics from "../lib/pages/node/Fabrics.svelte";
  import NodeSelection from "../lib/pages/node/Selection.svelte";
  import NodeEndpoints from "../lib/pages/node/Endpoints.svelte";
  import NodeSurface from "../lib/pages/node/Surface.svelte";
  import NodeDiagnostics from "../lib/pages/node/Diagnostics.svelte";
  import NodeTopology from "../lib/pages/node/Topology.svelte";
  import ControllerNodes from "../lib/pages/controller/Nodes.svelte";
  import ControllerCommission from "../lib/pages/controller/Commission.svelte";
  import ControllerNode from "../lib/pages/controller/Node.svelte";
  import ControllerLinkWizard from "../lib/pages/controller/links/LinkWizard.svelte";
  import ControllerSettings from "../lib/pages/controller/Settings.svelte";
  import ControllerDiagnostics from "../lib/pages/controller/Diagnostics.svelte";
  import ControllerInventory from "../lib/pages/controller/OnboardingInventory.svelte";
  import ControllerUpdates from "../lib/pages/controller/Updates.svelte";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import NodeCreateDialog from "./NodeCreateDialog.svelte";
  import AdminLogin, { type LoginResult } from "./AdminLogin.svelte";
  import { keepSecret, storedSecret } from "./secret";
  import type { AdminSecretNeed } from "../lib/api/client";
  import Toaster from "./Toaster.svelte";
  import { createConfirm } from "./confirm.svelte";
  import { createToasts } from "./toast.svelte";
  import { nodeScope } from "../lib/unsaved.svelte";
  import { routeOf, scopeOf, type Route } from "./route";
  import { createLeave } from "./leave";
  import ConnectionNotice from "../lib/kit/ConnectionNotice.svelte";
  import WakeNotice from "../lib/kit/WakeNotice.svelte";
  import VersionNotice from "../lib/kit/VersionNotice.svelte";
  import ErrorState from "../lib/kit/ErrorState.svelte";

  let locale = $state(detectLocale());
  const t = createTranslator(() => locale);
  const toasts = createToasts();
  const confirm = createConfirm();
  const ui = provideFabricUI(createFabricUI({ client: createClient("./api/v1"), t, toast: toasts.toast, confirm: confirm.ask }));
  const node = ui.node;
  const controller = ui.controller;

  // Why the login form shows; null while it does not. A refusal stays one
  // until the user's next entry, also when a poll without the secret
  // reports it required.
  let secretNeed = $state<AdminSecretNeed | null>(null);
  const initialSecret = storedSecret();
  if (initialSecret) ui.client.setToken(initialSecret);
  const NEED_RANK: Record<AdminSecretNeed, number> = { required: 0, rejected: 1, throttled: 2 };
  // Counts the refusals, so a login tells whether its check met one.
  let refusals = 0;
  const offSecret =
    ui.client.onAdminSecret?.((need) => {
      refusals++;
      keepSecret(null);
      // The pages were shown with the secret: what they read goes with it.
      // While the families are still probed, the status itself says so.
      // What was typed stays for the one who knows the secret.
      if (probed && secretNeed === null) ui.suspend();
      // The stronger reason stays: throttled over rejected over required.
      if (NEED_RANK[need] >= NEED_RANK[secretNeed ?? "required"]) secretNeed = need;
    }) ?? (() => {});
  // Sends the entry: the statuses of the families the host serves answer
  // whether it is the secret (a refusal reaches the listener above). The
  // form stays until they granted the rights, so the pages and streams
  // start with them. Only a status that says so accepts the entry: one no
  // server answered is neither kept nor sent any further.
  async function login(secret: string): Promise<LoginResult> {
    const before = refusals;
    // The entry's own check decides the notice anew.
    secretNeed = "required";
    ui.client.setToken(secret);
    await Promise.all([nodeServed ? node.loadStatus() : undefined, controller.present ? controller.loadStatus() : undefined]);
    if (refusals !== before) return "refused";
    if (!(nodeServed && node.isAdmin) && !controller.isAdmin) {
      ui.client.setToken(undefined);
      return "unanswered";
    }
    // A host that takes no secret any more needs none kept.
    if (takesSecret) keepSecret(secret);
    secretNeed = null;
    void ui.nodes.load();
    return "accepted";
  }
  const takesSecret = $derived(node.status?.admin_secret === true || controller.status?.admin_secret === true);
  const signedIn = $derived(secretNeed === null && takesSecret && (node.isAdmin || controller.isAdmin));
  async function signOut() {
    if (ui.unsaved.any() && !(await askDiscard("unsaved.sign_out_body"))) return;
    keepSecret(null);
    secretNeed = "required";
    creating = false;
    confirm.answer(false);
    ui.reset();
  }

  const nodePages = { status: NodeStatus, pair: NodePair, fabrics: NodeFabrics, selection: NodeSelection, endpoints: NodeEndpoints, surface: NodeSurface, diagnostics: NodeDiagnostics, topology: NodeTopology };
  const controllerPages = { nodes: ControllerNodes, commission: ControllerCommission, settings: ControllerSettings, diagnostics: ControllerDiagnostics, inventory: ControllerInventory, updates: ControllerUpdates };

  // null until probed: whether GET /node/status answered (not 404).
  let nodeServed = $state<boolean | null>(null);
  // The nodes GET /nodes lists, the default first; empty until loaded or
  // from a server before 0.5.0.
  const nodeList = $derived(ui.nodes.list);
  // Whether GET /operation/info answered; a failure is no answer.
  let operationServed = $state(false);
  let route = $state<Route>(routeOf(location.hash));

  // --- unsaved input ---

  /** The one question before input is lost. It is the shell's own: no page's end answers it. */
  const askDiscard = async (body: string, scope?: string) =>
    !!(await confirm.ask({
      title: t("unsaved.title"),
      body: t(body, { names: ui.unsaved.names(scope).join(", ") }),
      confirmLabel: t("unsaved.discard"),
      cancelLabel: t("unsaved.stay"),
      destructive: true,
    }));
  const scopeAt = (hash: string) => scopeOf(routeOf(hash), ui.nodes.list[0]?.key);
  let shownHash = location.hash;
  const onHash = createLeave({
    loses: (from, to) => scopeAt(from) !== scopeAt(to) && ui.unsaved.any(scopeAt(from)),
    ask: () => askDiscard("unsaved.leave_body", scopeAt(shownHash)),
    withdraw: () => confirm.answer(false),
    discard: (from) => ui.unsaved.discard(scopeAt(from)),
    show: (to) => {
      shownHash = to;
      route = routeOf(to);
    },
    // The selector shows the node that was chosen: it is built anew on the one that stays.
    stayed: () => selectorEpoch++,
  });
  // The listener is there only while something would be lost: with one, a
  // browser keeps no page for its back button.
  $effect(() => {
    if (!ui.unsaved.any()) return;
    const ask = (e: BeforeUnloadEvent) => {
      if (!ui.unsaved.any()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  });

  // The node family shows when the node route answers and either serves a
  // node or no controller is there to show instead.
  const nodeFamily = $derived(nodeServed === true && (node.status?.enabled !== false || controller.present !== true));
  // Without admin rights the controller family has no page to show
  // (0.10.0): beside the node family it is hidden, alone it says why.
  const controllerFamily = $derived(controller.present === true && (controller.isAdmin || !nodeFamily));
  // A status the server refuses (403, 0.10.0) decides its family too: the
  // shell says why, and askAgain below asks whether that lasts.
  let nodeDenied = $state<string | null>(null);
  const denied = $derived(nodeDenied ?? controller.statusDenied);
  const controllerDecided = $derived(controller.present !== null || controller.statusDenied !== null);
  const probed = $derived(nodeServed !== null && controllerDecided);
  // The Operation page waits for the probes as the families do: its log
  // is an admin's, and the token arrives with the status, so an
  // Operation page chosen before them reads the log without it.
  const family = $derived<"node" | "controller" | "operation" | null>(
    route.family === "operation" && operationServed && probed
      ? "operation"
      : route.family === "controller" && controllerFamily
        ? "controller"
        : nodeFamily
          ? "node"
          : controllerFamily
            ? "controller"
            : operationServed && probed
              ? "operation"
              : null,
  );

  const familyTabs = $derived([
    ...(nodeFamily ? [{ key: "node", label: t("shell.family.node"), href: ui.routes.status }] : []),
    ...(controllerFamily ? [{ key: "controller", label: t("shell.family.controller"), href: ui.routes.controllerNodes }] : []),
    ...(operationServed ? [{ key: "operation", label: t("shell.family.operation"), href: ui.routes.operation }] : []),
  ]);

  // The node the node family shows: the route's key when GET /nodes lists
  // it and it is not the default; undefined is the default node.
  const defaultKey = $derived(nodeList[0]?.key);
  const nodeKey = $derived(
    route.family === "node" && route.nodeKey && route.nodeKey !== defaultKey && nodeList.some((n) => n.key === route.nodeKey) ? route.nodeKey : undefined,
  );
  // The node registry (0.6.0): creating a node needs the registry and
  // admin rights — the token of token mode, or the host's admin verdict.
  const isAdmin = $derived(node.isAdmin);
  const canCreate = $derived(node.status?.node_registry === true && isAdmin);
  // CREATE is the selector's last entry; no key matches it (a key starts
  // with a letter or digit).
  const CREATE = "+create";
  let creating = $state(false);
  // Moves to rebuild the selector after "Create node…", so it shows the
  // current node again.
  let selectorEpoch = $state(0);
  const nodeOptions = $derived([
    ...nodeList.map((n) => ({ value: n.key, label: !n.enabled ? t("shell.node_disabled", { label: n.label }) : n.state === "pending" ? t("shell.node_pending", { label: n.label }) : n.label })),
    ...(canCreate ? [{ value: CREATE, label: t("shell.node_create") }] : []),
  ]);
  function selectNode(key: string) {
    if (key === CREATE) {
      creating = true;
      selectorEpoch++;
      return;
    }
    location.hash = key === defaultKey ? ui.routes.status : routesForNode(ui.routes, key).status;
  }
  async function createNode(label: string) {
    const from = scopeAt(shownHash);
    const loses = ui.unsaved.any(from);
    if (loses && !(await askDiscard("unsaved.leave_body", from))) return;
    const created = await ui.nodes.create(label);
    // Before the address moves, or leaving the page would ask again.
    if (loses) ui.unsaved.discard(from);
    ui.unsaved.discard("shell");
    creating = false;
    location.hash = routesForNode(ui.routes, created.key).selection;
    ui.toast.info(t("shell.node_created", { label: created.label }));
  }
  // A keyed route whose node the server's list does not hold — one deleted
  // here or elsewhere — goes to the default node's status. Nothing typed for
  // it can be saved any more, so this does not ask, but says so.
  $effect(() => {
    const key = route.family === "node" ? route.nodeKey : undefined;
    if (key && ui.nodes.loaded && ui.nodes.error === null && key !== defaultKey && !nodeList.some((n) => n.key === key)) {
      untrack(() => {
        const names = ui.unsaved.names(nodeScope(key));
        if (names.length > 0) {
          ui.toast.info(t("unsaved.node_gone", { names: names.join(", ") }));
          ui.unsaved.discard(nodeScope(key));
        }
      });
      location.hash = ui.routes.status;
    }
  });
  // Which node a keyed route means is known once the list is read: until
  // then the default node is not shown in its place.
  const nodeUnknown = $derived(route.family === "node" && !!route.nodeKey && !ui.nodes.loaded);
  const controllerTabs = $derived([
    { key: "nodes", label: t("controller.tab.nodes"), href: ui.routes.controllerNodes },
    // The nodes' software updates and the stored images (0.19.0); the page
    // says so itself when the controller runs no OTA provider.
    { key: "updates", label: t("controller.tab.updates"), href: ui.routes.controllerUpdates },
    // The onboarding inventory (0.13.0), while the host serves it; the
    // page itself says so when its route is opened.
    ...(ui.controller.status?.capabilities.onboarding_codes
      ? [{ key: "inventory", label: t("controller.tab.inventory"), href: ui.routes.controllerInventory }]
      : []),
    { key: "commission", label: t("controller.tab.commission"), href: ui.routes.controllerCommission },
    { key: "settings", label: t("controller.tab.settings"), href: ui.routes.controllerSettings },
    // Hidden while the source serves no diagnostics (0.9.0); the page
    // itself says so when its route is opened.
    ...(ui.controller.status?.capabilities.diagnostics
      ? [{ key: "diagnostics", label: t("controller.tab.diagnostics"), href: ui.routes.controllerDiagnostics }]
      : []),
  ]);

  // Object.hasOwn, not in: an inherited name (#/controller/__proto__) is no page.
  const controllerPage = $derived(route.family === "controller" && Object.hasOwn(controllerPages, route.page) ? (route.page as keyof typeof controllerPages) : "nodes");

  // The last failure of a probe that stays undecided; shown when no
  // family can be.
  let probeError = $state<string | null>(null);
  const PROBE_BACKOFF_MS = [1000, 2000, 5000, 10000, 30000];
  let probeAttempt = 0;
  let probeTimer: ReturnType<typeof setTimeout> | null = null;
  // Counts the probe chains: a retry or the shell's end supersedes the one
  // in flight, which then schedules nothing.
  let probeGen = 0;

  async function probeNode() {
    try {
      await ui.client.status();
      nodeServed = true;
      nodeDenied = null;
    } catch (err) {
      const code = deniedCode(err);
      if (code) {
        nodeDenied = code;
        nodeServed = false;
        return;
      }
      if (!(err instanceof ApiError && err.status === 404)) {
        // Neither the family nor its absence: probe again.
        probeError = err instanceof Error ? err.message : String(err);
        return;
      }
      nodeDenied = null;
      nodeServed = false;
    }
    if (destroyed) return;
    if (nodeServed) void node.loadStatus();
    await ui.nodes.load();
  }

  async function probeController() {
    await controller.loadStatus();
    if (controller.present === null && controller.statusDenied === null) probeError = controller.statusError;
  }

  // Probes what is still undecided, and again with a backoff while
  // something is.
  async function probe() {
    const mine = ++probeGen;
    if (probeTimer) clearTimeout(probeTimer);
    probeTimer = null;
    await Promise.all([nodeServed === null ? probeNode() : undefined, !controllerDecided ? probeController() : undefined]);
    if (mine !== probeGen) return;
    if (nodeServed !== null && controllerDecided) {
      probeError = null;
      return;
    }
    const wait = PROBE_BACKOFF_MS[Math.min(probeAttempt++, PROBE_BACKOFF_MS.length - 1)];
    probeTimer = setTimeout(() => void probe(), wait);
  }

  function retryProbe() {
    probeAttempt = 0;
    void probe();
  }

  // The Operation tab shows on an answer only. A refusal (403), no route
  // (404) or no operations port (503) decides against it until askAgain;
  // anything else (a
  // network error, a proxy's 502) is asked again with the families'
  // backoff.
  let operationAttempt = 0;
  let operationTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;
  async function probeOperation() {
    operationTimer = null;
    try {
      await ui.client.operationInfo();
      operationServed = true;
    } catch (err) {
      operationServed = false;
      if (destroyed || (err instanceof ApiError && (err.status === 403 || err.status === 404 || err.status === 503))) return;
      const wait = PROBE_BACKOFF_MS[Math.min(operationAttempt++, PROBE_BACKOFF_MS.length - 1)];
      operationTimer = setTimeout(() => void probeOperation(), wait);
    }
  }

  // A host may lack the right for a moment after its start, and a proxy may
  // answer 403 or 404 for one that is away: a refusal, and a page with
  // nothing to show, are asked again. Who is asked for the secret is not.
  const refused = $derived(probed && secretNeed === null && (family === null || nodeDenied !== null || controller.statusDenied !== null));
  const askAgain = askingAgain(async () => {
    if (pageHidden()) return false;
    await Promise.all([
      nodeServed ? undefined : probeNode(),
      controller.present ? undefined : probeController(),
      operationServed || operationTimer ? undefined : probeOperation(),
    ]);
    return !refused;
  });
  $effect(() => {
    if (refused) askAgain.later();
    else askAgain.stop();
  });

  let stopBridge = () => {};
  let media: MediaQueryList | null = null;
  const onScheme = (e: MediaQueryListEvent) => document.documentElement.classList.toggle("dark", e.matches);

  onMount(() => {
    window.addEventListener("hashchange", onHash);
    applySkin("ha");
    stopBridge = startHaBridge();
    if (!isEmbedded() && window.matchMedia) {
      media = window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", onScheme);
    }
    void probe();
    void probeOperation();
  });

  // A family's stream is open only while its pages are shown: the default
  // node's while the node family shows it (a keyed node's is NodeScope's),
  // the controller's while the controller family shows. Connecting again
  // reloads what the stream missed.
  $effect(() => {
    const on = secretNeed === null && family === "node" && nodeKey === undefined;
    untrack(() => (on ? node.connect() : node.disconnect()));
  });
  $effect(() => {
    const on = secretNeed === null && family === "controller";
    untrack(() => (on ? controller.connect() : controller.disconnect()));
  });

  onDestroy(() => {
    probeGen++;
    destroyed = true;
    askAgain.stop();
    if (probeTimer) clearTimeout(probeTimer);
    if (operationTimer) clearTimeout(operationTimer);
    window.removeEventListener("hashchange", onHash);
    media?.removeEventListener("change", onScheme);
    stopBridge();
    offSecret();
    node.close();
    controller.close();
    ui.nodes.close();
  });

  const ControllerCurrent = $derived(controllerPages[controllerPage]);
</script>

<!-- Behind a dialog nothing takes the focus or a click. -->
<div inert={confirm.current !== null || creating}>
<PageShell>
  <PageHeader
    title={family === "controller" ? t("controller.title") : family === "operation" ? t("operation.title") : t("node.title")}
    subtitle={family === "controller" ? t("controller.subtitle") : family === "operation" ? t("operation.subtitle") : t("node.subtitle")}
  >
    {#snippet actions()}
      {#if family === "node" && (nodeList.length > 1 || (canCreate && nodeList.length > 0))}
        {#key selectorEpoch}
          <!-- Another node's state reaches no stream of this page: the list is read when it is about to be opened. -->
          <span class="contents" onfocusin={() => void ui.nodes.load()}>
          <Select
            class="w-auto"
            ariaLabel={t("shell.node")}
            value={nodeKey ?? defaultKey}
            onValueChange={selectNode}
            options={nodeOptions}
          />
          </span>
        {/key}
      {/if}
      <Select
        class="w-auto"
        ariaLabel={t("shell.language")}
        value={locale}
        onValueChange={(v) => (locale = v === "de" ? "de" : "en")}
        options={[
          { value: "en", label: "English" },
          { value: "de", label: "Deutsch" },
        ]}
      />
      {#if signedIn}
        <Button variant="outline" onclick={() => void signOut()}>{t("shell.sign_out")}</Button>
      {/if}
    {/snippet}
  </PageHeader>
  <VersionNotice version={ui.version} onReload={() => void ui.reload()} class="mb-3" />
  <WakeNotice />
  {#if !probed && family === null && probeError}
    <EmptyState message={t("shell.probe_failed")} description={probeError}>
      {#snippet action()}
        <Button variant="outline" onclick={retryProbe}>{t("common.reload")}</Button>
      {/snippet}
    </EmptyState>
  {:else if !probed && family === null}
    <LoadingState message={t("common.loading")} />
  {:else if secretNeed !== null && (family !== null || probed)}
    <AdminLogin need={secretNeed} onLogin={login} />
  {:else if family === null && denied}
    <DeniedState code={denied} />
  {:else if family === null}
    <EmptyState message={t("shell.no_family")} />
  {:else}
    {#if familyTabs.length > 1}
      <Tabs items={familyTabs} active={family} variant="segmented" class="mb-3" ariaLabel={t("shell.families")} />
    {/if}
    {#if family === "node" && nodeUnknown}
      {#if ui.nodes.error !== null}
        <ErrorState message={ui.nodes.error} onRetry={() => void ui.nodes.load()} />
      {:else}
        <LoadingState message={t("common.loading")} />
      {/if}
    {:else if family === "node"}
      {#key nodeKey ?? ""}
        <NodeScope {nodeKey}>
          <NodeFamily route={route.family === "node" ? route : { family: "node", page: "status" }} pages={nodePages} />
        </NodeScope>
      {/key}
    {:else if family === "operation"}
      <Operation />
    {:else if !controller.isAdmin}
      <!-- Every controller page but the status is an admin's (0.10.0). -->
      <DeniedState code={controller.streamDenied ?? "forbidden"} />
    {:else}
      {#if controller.streamDenied}
        <!-- A refused stream ends for good: no event reaches the pages until a status grants the rights again. -->
        <p class="mb-3 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="status" data-testid="stream-denied">
          {t("common.stream_denied")}
        </p>
      {/if}
      <ConnectionNotice live={controller.live} class="mb-3" />
      <Tabs items={controllerTabs} active={route.nodeId ? "nodes" : controllerPage} />
      <div class="mt-4">
        {#if route.nodeId}
          {#key route.nodeId}
            <ControllerNode nodeId={route.nodeId} tab={route.tab} endpoint={route.endpoint} />
          {/key}
        {:else if route.linkPreset}
          <!-- Another preset is another link: the page starts over. -->
          {#key JSON.stringify(route.linkPreset)}
            <ControllerLinkWizard preset={route.linkPreset} />
          {/key}
        {:else if controllerPage === "nodes"}
          <ControllerNodes tab={route.tab} />
        {:else}
          <ControllerCurrent />
        {/if}
      </div>
    {/if}
  {/if}
</PageShell>
</div>

<Toaster entries={toasts.entries} dismiss={toasts.dismiss} closeLabel={t("common.close")} />
{#if creating}
  <NodeCreateDialog onCreate={createNode} onClose={() => (creating = false)} />
{/if}
<ConfirmDialog current={confirm.current} answer={confirm.answer} cancelLabel={t("common.cancel")} confirmLabel={t("common.confirm")} />

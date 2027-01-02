<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The links of the fabric (contract 0.28.0): which device controls which
     without the controller. One card per link with its state in words and the
     action for it — repair and check open the link page at its review —, the
     grants no link needs under "Clean up", and what could not be looked at.
     A removal runs here: any number of entries, one request per source, with
     its steps, the wait for a sleeping switch and a cancel in a bar that stays
     in view. Ids and cluster names stand under Details only. -->
<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { linkWizardHref, useFabricUI } from "../../context";
  import { createWake } from "./wake.svelte";
  import AsleepNotice from "./AsleepNotice.svelte";
  import { problemText } from "../problem";
  import {
    ApiError,
    type Link,
    type LinkEndpoint,
    type LinkGrant,
    type LinkList,
    type LinkOperation,
    type LinkState,
    type LinkTarget,
  } from "../../api/client";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import { withId } from "../../kit/utils";
  import type { BadgeVariant } from "./format";
  import { durationText, focusLost, functionLabel, linkEndName, linkNodeName, linkRefusal } from "./link-words";
  import { nothingChanged } from "./links/link-operation.svelte";
  import { linkRemovalOf, type Removal } from "./links/link-removal.svelte";
  import { linkRunOf } from "./links/link-run.svelte";
  import { named } from "../../i18n";
  import { inOrder } from "../../reads";
  import { pace } from "../../pace";
  import { followEpoch } from "../follow.svelte";

  const { t, toast, confirm, client, controller, routes } = useFabricUI();

  const wake = createWake();

  let list = $state<LinkList | null>(null);
  let endpoints = $state<LinkEndpoint[]>([]);
  let error = $state<string | null>(null);
  // The entries picked for one removal, by key.
  const picked = new SvelteSet<string>();
  // The nodes that are being read again.
  const reading = new SvelteSet<string>();

  const reads = inOrder();
  async function load() {
    const turn = reads.next();
    try {
      const [l, e, o] = await Promise.all([client.links(), client.linkEndpoints(), loadOperations()]);
      if (!turn.take()) return;
      list = l;
      endpoints = e.endpoints;
      operations = o;
      error = null;
      const keys = new Set([...l.links.map(linkKey), ...l.grants.map(grantKey)]);
      for (const k of [...picked]) if (!keys.has(k)) picked.delete(k);
    } catch (err) {
      if (turn.newest) error = problemText(t, err);
    }
  }

  onMount(() => {
    void load();
    void controller.loadNodes();
  });

  // The list follows the nodes' reports and the operations of other pages.
  // The page's own removal reloads it too, twice: a proxy may hold the stream
  // back, and the devices' reports follow the answer.
  let later: ReturnType<typeof setTimeout> | null = null;
  const removal = linkRemovalOf(client, controller);
  // The set-up page's operation: how it ends is said here, too.
  const setup = linkRunOf(client, controller);
  onMount(() => void setup.resume());
  const setupShown = $derived(setup.record !== null && setup.phase !== "succeeded" ? setup.record : null);
  const setupText = $derived.by(() => {
    if (!setupShown) return "";
    const undo = setupShown.kind === "undo";
    const names = { source: endName(setupShown.source), targets: endNames(setupShown.targets) };
    if (setup.phase === "running") return t(undo ? "controller.links.run.title_undo" : "controller.links.run.title_running", names);
    if (setup.phase === "unknown") return t(undo ? "controller.links.progress.unknown_undo" : "controller.links.progress.unknown");
    return t(undo ? "controller.links.run.title_failed_undo" : "controller.links.run.title_failed", names);
  });

  // What runs on the server (0.31.0), whoever began it.
  let operations = $state<LinkOperation[]>([]);
  const running = $derived(operations.filter((o) => !o.ended_at));
  const others = $derived(running.filter((o) => o.progress.operation !== setup.record?.operation && o.progress.operation !== removal.operation));
  // The status under which the server said that it has no such list (one
  // before 0.31.0): until the next status it is not asked again.
  let without: { status: typeof controller.status } | null = null;
  async function loadOperations(): Promise<LinkOperation[]> {
    const status = untrack(() => controller.status);
    if (without?.status === status) return [];
    try {
      return (await client.linkOperations()).operations;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) without = { status };
      // The links stand without it.
      return [];
    }
  }
  // A step of one that is listed moves it; one that is not is asked for. The
  // end moves linkEpoch.
  const asking = pace(1000, async () => void (operations = await loadOperations()));
  onMount(() =>
    controller.onLinkProgress((p) => {
      if (operations.some((o) => o.progress.operation === p.operation)) operations = operations.map((o) => (o.progress.operation === p.operation && p.seq > o.progress.seq ? { ...o, progress: p, wait: undefined } : o));
      else asking.moved();
    }),
  );
  function otherText(o: LinkOperation): string {
    if (!o.source || !o.targets) return t("controller.links.run.other_grants");
    return t(o.kind === "create" ? "controller.links.run.other_create" : "controller.links.run.other_remove", { source: endName(o.source), targets: endNames(o.targets) });
  }
  // A set-up writes the grant before the link: until it ended, the grant is no leftover.
  const inUse = (g: LinkGrant) =>
    running.some((o) => o.kind === "create" && o.source?.node_id_hex === g.subject_hex && o.targets?.some((x) => x.node_id_hex === g.target.node_id_hex && x.endpoint === g.target.endpoint));
  let ends = removal.ends;
  followEpoch(() => `${controller.revision}/${controller.linkEpoch}/${controller.gapEpoch}/${removal.ends}`, load);
  $effect(() => {
    if (removal.ends === ends) return;
    ends = removal.ends;
    if (later) clearTimeout(later);
    later = setTimeout(() => void load(), 3000);
  });

  type End = { node_id_hex: string; endpoint: number };
  const nodes = $derived(controller.nodes);
  const endKey = (e: End) => `${e.node_id_hex}-${e.endpoint}`;
  const linkKey = (l: Link) => `l:${endKey(l.source)}:${endKey(l.target)}`;
  const grantKey = (g: LinkGrant) => `g:${g.subject_hex}:${endKey(g.target)}`;
  const endName = (e: End) => linkEndName(t, nodes, endpoints, e);
  const endNames = (ends: readonly End[]) => [...new Set(ends.map(endName))].join(", ");
  const nodeOf = (id: string) => linkNodeName(t, nodes, id);
  const linkText = (l: Link) => t("controller.links.controls", { source: endName(l.source), target: endName(l.target) });
  const grantText = (g: LinkGrant) => t("controller.links.grant", { source: nodeOf(g.subject_hex), target: endName(g.target) });

  const stateVariant: Record<LinkState, BadgeVariant> = { ok: "success", grant_missing: "danger", target_unknown: "warning", not_read: "muted" };
  const grantVariant: Record<LinkGrant["state"], BadgeVariant> = { orphan: "muted", subject_unknown: "warning", subject_unread: "muted" };

  function stateHint(l: Link): string {
    const names = { source: endName(l.source), target: endName(l.target) };
    if (l.state === "grant_missing") return t("controller.links.state.grant_missing_hint", names);
    if (l.state === "not_read") return t("controller.links.state.not_read_hint", { target: names.target });
    return t("controller.links.state.target_unknown_hint");
  }
  function grantHint(g: LinkGrant): string {
    if (inUse(g)) return t("controller.links.grant_state.in_use_hint");
    if (g.state === "subject_unread") return t("controller.links.grant_state.subject_unread_hint", { source: nodeOf(g.subject_hex) });
    return g.state === "orphan" ? t("controller.links.grant_state.orphan_hint") : t("controller.links.grant_state.subject_unknown_hint");
  }

  const reviewHref = (l: Link) => linkWizardHref(routes, { source: l.source, target: l.target, clusters: l.clusters.map((c) => c.cluster_hex ?? "all") });

  // The nodes a list of which is missing, each once.
  const unreadNodes = $derived([...new Set((list?.unread ?? []).map((u) => u.node_id_hex))]);

  async function readAgain(id: string) {
    reading.add(id);
    try {
      await wake.run("read", (c, wait) => c.interviewNode(id, wait), nodeOf(id));
      await load();
    } catch (err) {
      if (!wake.told(err)) toast.error(problemText(t, err));
    } finally {
      reading.delete(id);
    }
  }

  // --- removal ---

  // How many targets, and how many grants, one request takes.
  const MAX_ENTRIES = 64;

  /** The clusters of an entry as a request names them: by id, and the whole endpoint apart. */
  function targetsOf({ node_id_hex, endpoint }: End, clusters: readonly { cluster_hex?: string }[]): LinkTarget[] {
    const hex = clusters.flatMap((c) => (c.cluster_hex ? [c.cluster_hex] : []));
    return [
      ...(hex.length > 0 ? [{ node_id_hex, endpoint, clusters_hex: hex }] : []),
      ...(clusters.some((c) => !c.cluster_hex) ? [{ node_id_hex, endpoint, all_clusters: true }] : []),
    ];
  }

  function chunks<T>(all: T[]): T[][] {
    return Array.from({ length: Math.ceil(all.length / MAX_ENTRIES) }, (_, i) => all.slice(i * MAX_ENTRIES, (i + 1) * MAX_ENTRIES));
  }

  /** The requests for entries: one operation writes one source, so one per source; the grants go apart. */
  function requestsOf(links: readonly Link[], grants: readonly LinkGrant[]): Removal[] {
    const out: Removal[] = [];
    for (const key of new Set(links.map((l) => endKey(l.source)))) {
      const of = links.filter((l) => endKey(l.source) === key);
      const source = { node_id_hex: of[0].source.node_id_hex, endpoint: of[0].source.endpoint };
      for (const targets of chunks(of.flatMap((l) => targetsOf(l.target, l.clusters)))) out.push({ source, targets });
    }
    for (const part of chunks(grants.flatMap((g) => targetsOf(g.target, g.clusters).map((x) => ({ ...x, subject_hex: g.subject_hex }))))) out.push({ grants: part });
    return out;
  }

  let now = $state(Date.now());
  const clock = setInterval(() => (now = Date.now()), 1000);
  onDestroy(() => {
    clearInterval(clock);
    if (later) clearTimeout(later);
    asking.stop();
    // A failure the user has seen is not shown again; one that comes later is.
    if (removal.phase === "failed") removal.close();
  });

  let bar = $state<HTMLElement | null>(null);
  let top = $state<HTMLElement | null>(null);

  function run(requests: Removal[], done: string) {
    removal.start(requests, (unknown) => {
      picked.clear();
      toast.success(unknown ? `${done} ${t("controller.links.remove.done_unknown")}` : done);
    });
  }

  // The control that had the focus is gone with what it stood in: the bar
  // takes it while it is there, else the list.
  const shows = $derived(removal.offered ? "offered" : removal.active ? removal.phase : "");
  let shown: string | null = null;
  $effect(() => {
    const v = shows;
    if (shown !== null && shown !== v) {
      void tick().then(() => {
        if (focusLost()) (v === "" ? top : bar)?.focus({ preventScroll: true });
      });
    }
    shown = v;
  });

  // A question says which devices it means by their ids too: names repeat,
  // and a device chooses its own.
  const endWithId = (e: End) => withId(endName(e), t("controller.links.details.node_endpoint", { node: `0x${e.node_id_hex}`, endpoint: e.endpoint }));
  const nodeWithId = (id: string) => withId(nodeOf(id), `0x${id}`);
  const linkWithIds = (l: Link) => t("controller.links.controls", { source: endWithId(l.source), target: endWithId(l.target) });
  const grantWithIds = (g: LinkGrant) => t("controller.links.grant", { source: nodeWithId(g.subject_hex), target: endWithId(g.target) });
  // As many entries as a question lists; the others are counted.
  const NAMED = 5;

  async function removeLink(l: Link) {
    const names = { source: endWithId(l.source), target: endWithId(l.target) };
    const ok = await confirm({
      title: t("controller.links.remove.confirm"),
      body: l.state === "target_unknown" ? `${linkWithIds(l)}. ${t("controller.links.remove.confirm_unknown", { source: names.source })}` : t("controller.links.remove.confirm_body", names),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) run(requestsOf([l], []), t("controller.links.remove.done"));
  }

  async function removeGrant(g: LinkGrant) {
    const ok = await confirm({
      title: t("controller.links.grant_remove.confirm"),
      body:
        g.state === "subject_unknown"
          ? `${grantWithIds(g)} ${t("controller.links.grant_remove.confirm_unknown")}`
          : t("controller.links.grant_remove.confirm_body", { source: nodeWithId(g.subject_hex), target: endWithId(g.target) }),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) run(requestsOf([], [g]), t("controller.links.grant_remove.done"));
  }

  async function removePicked() {
    const links = (list?.links ?? []).filter((l) => picked.has(linkKey(l)));
    const grants = (list?.grants ?? []).filter((g) => picked.has(grantKey(g)) && !inUse(g));
    const count = links.length + grants.length;
    if (count < 2) return links[0] ? removeLink(links[0]) : grants[0] ? removeGrant(grants[0]) : undefined;
    const unknown = links.some((l) => l.state === "target_unknown") || grants.some((g) => g.state === "subject_unknown");
    const named = [...links.map((l) => `${linkWithIds(l)}.`), ...grants.map(grantWithIds)];
    const listed = named.slice(0, NAMED).join(" ") + (count > NAMED ? ` ${t("controller.links.remove.more", { count: count - NAMED })}` : "");
    const ok = await confirm({
      title: t("controller.links.remove.title_many", { count }),
      body: `${listed} ${t("controller.links.remove.body_many")}` + (unknown ? ` ${t("controller.links.remove.body_many_unknown")}` : ""),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) run(requestsOf(links, grants), t("controller.links.remove.done_many", { count }));
  }

  async function cancel() {
    try {
      await removal.cancel();
    } catch (err) {
      toast.error(problemText(t, err));
    }
  }

  function pick(key: string, on: boolean) {
    if (on) picked.add(key);
    else picked.delete(key);
  }

  // The wait that holds, or the step under way.
  const current = $derived(removal.rows.find((x) => x.state === "running"));
  const left = $derived(current?.until === undefined ? null : Math.max(0, Math.ceil((current.until - Math.max(now, current.since)) / 1000)));
  const stepText = $derived.by(() => {
    if (removal.cancelling) return t("controller.links.progress.cancelling");
    return current ? named(t, `controller.links.progress.${current.step}`, current.step, { node: nodeOf(current.node_id_hex) }) : t("controller.links.progress.started");
  });
  const checkIn = $derived(current?.check_in ? new Date(current.check_in).toLocaleTimeString(t("common.locale"), { hour: "2-digit", minute: "2-digit" }) : null);
  const busy = $derived(removal.running);
  const nothing = $derived(list !== null && list.links.length === 0);

  // Links that look like the kit's buttons, 44 px high for a thumb.
  const LINK = "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]";
  const PRIMARY = `${LINK} bg-[var(--fui-primary-fill)] text-[var(--fui-on-primary)] hover:bg-[var(--fui-primary-fill-hover)]`;
  const OUTLINE = `${LINK} border border-[var(--ha-divider-color)] text-[var(--ha-primary-text-color)] hover:bg-[var(--ha-secondary-background-color)]`;
</script>

{#snippet details(source: string, target: End, clusters: { cluster_hex?: string; name?: string; state?: LinkState }[])}
  <details class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">
    <summary class="cursor-pointer rounded py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]">{t("common.details")}</summary>
    <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      <dt>{t("controller.links.details.source")}</dt>
      <dd class="min-w-0 break-words">{source}</dd>
      <dt>{t("controller.links.details.target")}</dt>
      <dd class="min-w-0 break-words">{t("controller.links.details.node_endpoint", { node: `0x${target.node_id_hex}`, endpoint: target.endpoint })}</dd>
      <dt>{t("controller.links.details.clusters")}</dt>
      <dd class="min-w-0">
        <ul>
          {#each clusters as c, i (i)}
            <li>
              {c.cluster_hex ? `${c.name ?? ""} ${c.cluster_hex}`.trim() : t("controller.links.details.whole_endpoint")}{c.state ? ` · ${named(t, `controller.links.state.${c.state}`, c.state)}` : ""}
            </li>
          {/each}
        </ul>
      </dd>
    </dl>
  </details>
{/snippet}

{#snippet chips(clusters: { cluster_hex?: string; name?: string }[])}
  <ul class="mt-1 flex flex-wrap gap-1">
    {#each clusters as c, i (i)}
      <li><Badge variant="muted">{functionLabel(t, c)}</Badge></li>
    {/each}
  </ul>
{/snippet}

{#snippet picker(key: string, label: string)}
  <label class="-ml-2 -mt-1 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
    <input
      type="checkbox"
      class="h-5 w-5 accent-[var(--ha-primary-color)]"
      checked={picked.has(key)}
      disabled={busy}
      onchange={(e) => pick(key, e.currentTarget.checked)}
      aria-label={t("controller.links.select_label", { link: label })}
    />
  </label>
{/snippet}

{#snippet removeButton(text: string, act: () => void, alone: boolean)}
  <Button size="lg" variant="ghost" class={`px-3 text-sm text-[var(--fui-error-text)] ${alone ? "-ml-3" : ""}`} disabled={busy} aria-label={t("controller.links.remove_label", { link: text })} onclick={act}>{t("common.remove")}</Button>
{/snippet}

<!-- What the keyboard reaches scrolls clear of the bar at the bottom. -->
<div class="space-y-4 focus:outline-none [&_:is(a,button,input,summary)]:scroll-mb-48" role="group" aria-label={t("controller.links.list")} tabindex="-1" bind:this={top}>
  {#if !nothing}
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="min-w-0 flex-1 basis-64 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.links.intro")}</p>
      <a href={linkWizardHref(routes)} class={`${PRIMARY} w-full sm:w-auto`} data-testid="link-create">{t("controller.links.create")}</a>
    </div>
  {/if}

  {#if setupShown}
    <Card class="p-4" data-testid="link-setup">
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-0 flex-1 basis-56 text-sm" role={setup.phase === "failed" ? "alert" : "status"}>
          <p class={setup.phase === "failed" ? "font-medium text-[var(--fui-error-text)]" : "text-[var(--ha-primary-text-color)]"}>{setupText}</p>
          {#if setup.phase === "failed" && setup.failure}<p class="text-[var(--ha-secondary-text-color)]">{linkRefusal(t, nodes, setup.failure)}</p>{/if}
          {#if setup.phase === "running" && setup.lost}<p class="text-[var(--ha-secondary-text-color)]">{t("controller.links.progress.lost")}</p>{/if}
        </div>
        <a href={linkWizardHref(routes)} class={OUTLINE}>{t("controller.links.run.show")}</a>
        {#if setup.phase !== "running"}<Button size="lg" variant="ghost" class="text-sm" onclick={() => setup.clear()}>{t("common.close")}</Button>{/if}
      </div>
    </Card>
  {/if}
  {#if others.length > 0}
    <section aria-labelledby="fui-links-running" data-testid="links-running">
      <h3 id="fui-links-running" class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.links.run.others")}</h3>
      <ul class="mt-1 space-y-1 text-sm text-[var(--ha-secondary-text-color)]">
        {#each others as o, i (i)}
          {const step = $derived((o.wait ?? o.progress).step)}
          <li>{otherText(o)}{step ? ` · ${named(t, `controller.links.progress.${step}`, step, { node: nodeOf((o.wait ?? o.progress).node_id_hex ?? "") })}` : ""}</li>
        {/each}
      </ul>
    </section>
  {/if}
  {#if error}
    <ErrorState message={error} onRetry={() => void load()} />
  {/if}
  {#if !list}
    {#if !error}<LoadingState message={t("common.loading")} />{/if}
  {:else}
    {#if nothing}
      <Card>
        <EmptyState message={t("controller.links.empty")} description={t("controller.links.empty_hint")} icon="mdi:link">
          {#snippet action()}
            <a href={linkWizardHref(routes)} class={PRIMARY} data-testid="link-create">{t("controller.links.create")}</a>
          {/snippet}
        </EmptyState>
      </Card>
    {:else}
      <ul class="space-y-3" aria-label={t("controller.links.list")} data-testid="links">
        {#each list.links as l (linkKey(l))}
          {const text = $derived(linkText(l))}
          <li>
            <Card class="p-4 pb-1" data-testid="link">
              <div class="flex items-start gap-1">
                {@render picker(linkKey(l), text)}
                <div class="min-w-0 flex-1 pt-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="min-w-0 break-words text-sm font-medium text-[var(--ha-primary-text-color)]">{text}</h3>
                    <Badge variant={stateVariant[l.state]}>{named(t, `controller.links.state.${l.state}`, l.state)}</Badge>
                  </div>
                  {@render chips(l.clusters)}
                  {#if l.state !== "ok"}
                    <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{stateHint(l)}</p>
                  {/if}
                  <div class="mt-2 flex flex-wrap items-center gap-2">
                    {#if l.state === "grant_missing"}
                      <a href={reviewHref(l)} class={OUTLINE} aria-label={t("controller.links.repair_label", { link: text })}>{t("controller.links.repair")}</a>
                    {:else if l.state === "not_read"}
                      <a href={reviewHref(l)} class={OUTLINE} aria-label={t("controller.links.check_label", { link: text })}>{t("controller.links.check_link")}</a>
                    {/if}
                    {@render removeButton(text, () => void removeLink(l), l.state !== "grant_missing" && l.state !== "not_read")}
                  </div>
                  {@render details(t("controller.links.details.node_endpoint", { node: `0x${l.source.node_id_hex}`, endpoint: l.source.endpoint }), l.target, l.clusters)}
                </div>
              </div>
            </Card>
          </li>
        {/each}
      </ul>
    {/if}

    {#if list.grants.length > 0}
      <section aria-labelledby="fui-links-cleanup" data-testid="links-cleanup">
        <h3 id="fui-links-cleanup" class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.links.cleanup")}</h3>
        <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.links.cleanup_hint")}</p>
        <ul class="mt-2 space-y-3">
          {#each list.grants as g (grantKey(g))}
            {const text = $derived(grantText(g))}
            <li>
              <Card class="p-4 pb-1" data-testid="link-grant">
                <div class="flex items-start gap-1">
                  {#if !inUse(g)}{@render picker(grantKey(g), text)}{/if}
                  <div class="min-w-0 flex-1 pt-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <h4 class="min-w-0 break-words text-sm font-medium text-[var(--ha-primary-text-color)]">{text}</h4>
                      <Badge variant={inUse(g) ? "muted" : grantVariant[g.state]}>{inUse(g) ? t("controller.links.grant_state.in_use") : named(t, `controller.links.grant_state.${g.state}`, g.state)}</Badge>
                    </div>
                    {@render chips(g.clusters)}
                    <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{grantHint(g)}</p>
                    {#if !inUse(g)}<div class="mt-2">{@render removeButton(text, () => void removeGrant(g), true)}</div>{/if}
                    {@render details(`0x${g.subject_hex}`, g.target, g.clusters)}
                  </div>
                </div>
              </Card>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if unreadNodes.length > 0}
      <section aria-labelledby="fui-links-unread" data-testid="links-unread">
        <h3 id="fui-links-unread" class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.links.unread")}</h3>
        <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.links.unread_hint")}</p>
        <AsleepNotice {wake} />
        <ul class="mt-2 space-y-1">
          {#each unreadNodes as id (id)}
            <li class="flex flex-wrap items-center gap-3 text-sm">
              <span class="min-w-0 break-words">{nodeOf(id)}</span>
              <Button size="lg" variant="outline" class="px-3 text-sm" disabled={reading.has(id)} aria-label={t("controller.links.read_again_label", { device: nodeOf(id) })} onclick={() => void readAgain(id)}>{t("controller.links.read_again")}</Button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if list.other_bindings.length > 0}
      <ul class="space-y-1 text-sm text-[var(--ha-secondary-text-color)]" data-testid="links-other">
        {#each list.other_bindings as o (endKey(o))}
          <li>{o.count === 1 ? t("controller.links.other_one", { device: endName(o) }) : t("controller.links.other_many", { device: endName(o), count: o.count })}</li>
        {/each}
      </ul>
    {/if}
  {/if}

  <!-- The bar stays in view: on a phone the entry that is removed may be far up the list. -->
  {#if removal.active || picked.size > 0}
    <div class="sticky bottom-0 z-10 pb-2">
      <Card class="p-4" data-testid="link-bar">
        <div tabindex="-1" bind:this={bar} class="flex flex-wrap items-center gap-3 focus-visible:outline-none">
          {#if removal.running}
            <div class="min-w-0 flex-1 basis-56 text-sm">
              <div role="status">
                <p class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.links.remove.running")}</p>
                <p class="text-[var(--ha-secondary-text-color)]">{stepText}</p>
                {#if removal.lost}<p class="text-[var(--ha-secondary-text-color)]">{t("controller.links.progress.lost")}</p>{/if}
                {#if checkIn && !removal.cancelling}<p class="text-[var(--ha-secondary-text-color)]">{t("controller.links.progress.check_in", { time: checkIn })}</p>{/if}
              </div>
              <!-- Outside the live region: a countdown is not read out every second. -->
              {#if left !== null && !removal.cancelling}
                <p class="text-xs text-[var(--ha-secondary-text-color)]" data-testid="link-remaining">{t("controller.links.progress.remaining", { time: durationText(t, left) })}</p>
              {/if}
            </div>
            <Button size="lg" variant="outline" class="text-sm" disabled={removal.cancelling} onclick={() => void cancel()}>{t("common.cancel")}</Button>
          {:else if removal.active}
            {const f = $derived(removal.failure)}
            <div class="min-w-0 flex-1 basis-56 text-sm" role="alert" data-testid="link-failure">
              {#if removal.offered}
                <p class="text-[var(--ha-primary-text-color)]">{t("controller.links.remove.incomplete")}</p>
              {:else if !f}
                <p class="text-[var(--ha-primary-text-color)]">{t("controller.links.progress.unknown_undo")}</p>
              {:else}
                <!-- What is not known is not claimed: neither head stands without a word of the server on the devices. -->
                {#if removal.partly || f.outcome?.changed}
                  <p class="font-medium text-[var(--fui-error-text)]">{t("controller.links.remove.incomplete")}</p>
                {:else if nothingChanged(f)}
                  <p class="font-medium text-[var(--fui-error-text)]">{t("controller.links.remove.unchanged")}</p>
                {/if}
                <p class="text-[var(--ha-secondary-text-color)]">{linkRefusal(t, nodes, f)}</p>
              {/if}
            </div>
            <div class="flex flex-wrap gap-2">
              {#if f?.code !== "link_grant_needed"}
                <Button size="lg" class="text-sm" onclick={() => removal.again()}>{t("controller.links.remove.again")}</Button>
              {/if}
              <Button size="lg" variant="ghost" class="text-sm" onclick={() => removal.close()}>{t("common.close")}</Button>
            </div>
          {:else}
            <Button size="lg" variant="outline-destructive" class="w-full text-sm sm:w-auto" onclick={() => void removePicked()}>{t("controller.links.remove_selected", { count: picked.size })}</Button>
          {/if}
        </div>
      </Card>
    </div>
  {/if}
</div>

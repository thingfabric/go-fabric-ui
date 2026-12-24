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
  import { onDestroy, onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { linkWizardHref, useFabricUI } from "../../context";
  import { errorText } from "../../store.svelte";
  import {
    ApiError,
    type Link,
    type LinkEndpoint,
    type LinkGrant,
    type LinkList,
    type LinkProgress,
    type LinkRemovalRequest,
    type LinkResult,
    type LinkState,
    type LinkTarget,
    type Problem,
  } from "../../api/client";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import EmptyState from "../../kit/EmptyState.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import LoadingState from "../../kit/LoadingState.svelte";
  import type { BadgeVariant } from "./format";
  import { durationText, functionLabel, linkEndName, linkNodeName, linkRefusal } from "./link-words";

  const { t, toast, confirm, client, controller, routes } = useFabricUI();

  let list = $state<LinkList | null>(null);
  let endpoints = $state<LinkEndpoint[]>([]);
  let error = $state<string | null>(null);
  // The entries picked for one removal, by key.
  const picked = new SvelteSet<string>();
  // The nodes that are being read again.
  const reading = new SvelteSet<string>();

  // A newer load wins.
  let seq = 0;
  async function load() {
    const mine = ++seq;
    try {
      const [l, e] = await Promise.all([client.links(), client.linkEndpoints()]);
      if (mine !== seq) return;
      list = l;
      endpoints = e.endpoints;
      error = null;
      const keys = new Set([...l.links.map(linkKey), ...l.grants.map(grantKey)]);
      for (const k of [...picked]) if (!keys.has(k)) picked.delete(k);
    } catch (err) {
      if (mine === seq) error = errorText(err);
    }
  }

  onMount(() => {
    void load();
    void controller.loadNodes();
  });

  // The list follows the nodes' reports and the operations of other pages;
  // several events are one reload.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let first = true;
  $effect(() => {
    void controller.revision;
    void controller.linkEpoch;
    if (first) {
      first = false;
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void load(), 300);
  });

  type End = { node_id_hex: string; endpoint: number };
  const nodes = $derived(controller.nodes);
  const endKey = (e: End) => `${e.node_id_hex}-${e.endpoint}`;
  const linkKey = (l: Link) => `l:${endKey(l.source)}:${endKey(l.target)}`;
  const grantKey = (g: LinkGrant) => `g:${g.subject_hex}:${endKey(g.target)}`;
  const endName = (e: End) => linkEndName(t, nodes, endpoints, e);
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
    if (g.state === "subject_unread") return t("controller.links.grant_state.subject_unread_hint", { source: nodeOf(g.subject_hex) });
    return g.state === "orphan" ? t("controller.links.grant_state.orphan_hint") : t("controller.links.grant_state.subject_unknown_hint");
  }

  const reviewHref = (l: Link) => linkWizardHref(routes, { source: l.source, target: l.target, clusters: l.clusters.map((c) => c.cluster_hex ?? "all") });

  // The nodes a list of which is missing, each once.
  const unreadNodes = $derived([...new Set((list?.unread ?? []).map((u) => u.node_id_hex))]);

  async function readAgain(id: string) {
    reading.add(id);
    try {
      await client.interviewNode(id);
      await load();
    } catch (err) {
      toast.error(errorText(err));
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

  type Removal = Omit<LinkRemovalRequest, "operation">;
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

  type Running = { operation: string; step?: LinkProgress; until: number | null; cancelling: boolean; lost: boolean };
  let running = $state<Running | null>(null);
  type Failure = {
    problem: Partial<Pick<Problem, "detail" | "title" | "node_id_hex" | "needed" | "limit" | "link_outcome">> & { code?: string };
    rest: Removal[];
    done: string;
    /** An earlier request of the same removal went through: something is gone already. */
    partly: boolean;
  };
  let failure = $state<Failure | null>(null);
  let now = $state(Date.now());
  const clock = setInterval(() => (now = Date.now()), 1000);
  const left = $derived(running?.until ? Math.max(0, Math.ceil((running.until - now) / 1000)) : null);

  // The end of an operation whose request was lost comes on the stream.
  let ended: ((p: LinkProgress) => void) | null = null;
  const unlisten = controller.onLinkProgress((p) => {
    if (!running || p.operation !== running.operation) return;
    if (p.phase === "step") {
      now = Date.now();
      running.step = p;
      running.until = p.remaining_seconds === undefined ? null : now + p.remaining_seconds * 1000;
    } else if (p.phase !== "started") ended?.(p);
  });
  onDestroy(() => {
    unlisten();
    clearInterval(clock);
    if (timer) clearTimeout(timer);
  });

  const newOperation = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

  type Ended = { result: LinkResult } | { problem: Failure["problem"] };
  async function removeOne(req: Removal): Promise<Ended> {
    const operation = newOperation();
    running = { operation, until: null, cancelling: false, lost: false };
    const end = new Promise<LinkProgress>((resolve) => (ended = resolve));
    try {
      return { result: await client.removeLinks({ ...req, operation }) };
    } catch (err) {
      if (err instanceof ApiError) return { problem: err.problem ?? { detail: err.message } };
      // No answer: the operation runs on, its last event says how it ended.
      if (running) running.lost = true;
      const p = await end;
      return p.phase === "succeeded" ? { result: p.result ?? { changes: [], retries: 0, unknown_nodes: [] } } : { problem: p };
    } finally {
      ended = null;
      running = null;
    }
  }

  let bar = $state<HTMLElement | null>(null);

  async function run(requests: Removal[], done: string, partly = false) {
    if (running) return;
    failure = null;
    let unknown = false;
    for (let i = 0; i < requests.length; i++) {
      const res = await removeOne(requests[i]);
      if ("problem" in res) {
        failure = { problem: res.problem, rest: requests.slice(i), done, partly: partly || i > 0 };
        void load();
        await tick();
        bar?.focus();
        return;
      }
      unknown ||= res.result.unknown_nodes.length > 0;
    }
    picked.clear();
    toast.success(unknown ? `${done} ${t("controller.links.remove.done_unknown")}` : done);
    void load();
  }

  async function removeLink(l: Link) {
    const names = { source: endName(l.source), target: endName(l.target) };
    const ok = await confirm({
      title: t("controller.links.remove.confirm"),
      body: l.state === "target_unknown" ? t("controller.links.remove.confirm_unknown", { source: names.source }) : t("controller.links.remove.confirm_body", names),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) await run(requestsOf([l], []), t("controller.links.remove.done"));
  }

  async function removeGrant(g: LinkGrant) {
    const ok = await confirm({
      title: t("controller.links.grant_remove.confirm"),
      body:
        g.state === "subject_unknown"
          ? t("controller.links.grant_remove.confirm_unknown")
          : t("controller.links.grant_remove.confirm_body", { source: nodeOf(g.subject_hex), target: endName(g.target) }),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) await run(requestsOf([], [g]), t("controller.links.grant_remove.done"));
  }

  async function removePicked() {
    const links = (list?.links ?? []).filter((l) => picked.has(linkKey(l)));
    const grants = (list?.grants ?? []).filter((g) => picked.has(grantKey(g)));
    const count = links.length + grants.length;
    if (count < 2) return links[0] ? removeLink(links[0]) : grants[0] ? removeGrant(grants[0]) : undefined;
    const unknown = links.some((l) => l.state === "target_unknown") || grants.some((g) => g.state === "subject_unknown");
    const ok = await confirm({
      title: t("controller.links.remove.title_many", { count }),
      body: t("controller.links.remove.body_many") + (unknown ? ` ${t("controller.links.remove.body_many_unknown")}` : ""),
      destructive: true,
      confirmLabel: t("common.remove"),
    });
    if (ok) await run(requestsOf(links, grants), t("controller.links.remove.done_many", { count }));
  }

  async function cancel() {
    if (!running) return;
    running.cancelling = true;
    // A 404 is an operation that just ended: its own answer says how.
    await client.cancelLinkOperation(running.operation).catch(() => undefined);
  }

  function pick(key: string, on: boolean) {
    if (on) picked.add(key);
    else picked.delete(key);
  }

  const stepText = $derived.by(() => {
    const st = running?.step;
    if (running?.cancelling) return t("controller.links.progress.cancelling");
    if (running?.lost) return t("controller.links.progress.lost");
    if (!st?.step) return t("controller.links.progress.started");
    return t(`controller.links.progress.${st.step}`, { node: nodeOf(st.node_id_hex ?? "") });
  });
  const checkIn = $derived(
    running?.step?.step === "await_wake" && running.step.check_in
      ? new Date(running.step.check_in).toLocaleTimeString(t("common.locale"), { hour: "2-digit", minute: "2-digit" })
      : null,
  );
  const busy = $derived(running !== null);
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
              {c.cluster_hex ? `${c.name ?? ""} ${c.cluster_hex}`.trim() : t("controller.links.details.whole_endpoint")}{c.state ? ` · ${t(`controller.links.state.${c.state}`)}` : ""}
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
<div class="space-y-4 [&_:is(a,button,input,summary)]:scroll-mb-48">
  {#if !nothing}
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="min-w-0 flex-1 basis-64 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.links.intro")}</p>
      <a href={linkWizardHref(routes)} class={`${PRIMARY} w-full sm:w-auto`} data-testid="link-create">{t("controller.links.create")}</a>
    </div>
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
          {@const text = linkText(l)}
          <li>
            <Card class="p-4 pb-1" data-testid="link">
              <div class="flex items-start gap-1">
                {@render picker(linkKey(l), text)}
                <div class="min-w-0 flex-1 pt-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="min-w-0 break-words text-sm font-medium text-[var(--ha-primary-text-color)]">{text}</h3>
                    <Badge variant={stateVariant[l.state]}>{t(`controller.links.state.${l.state}`)}</Badge>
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
            {@const text = grantText(g)}
            <li>
              <Card class="p-4 pb-1" data-testid="link-grant">
                <div class="flex items-start gap-1">
                  {@render picker(grantKey(g), text)}
                  <div class="min-w-0 flex-1 pt-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <h4 class="min-w-0 break-words text-sm font-medium text-[var(--ha-primary-text-color)]">{text}</h4>
                      <Badge variant={grantVariant[g.state]}>{t(`controller.links.grant_state.${g.state}`)}</Badge>
                    </div>
                    {@render chips(g.clusters)}
                    <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{grantHint(g)}</p>
                    <div class="mt-2">{@render removeButton(text, () => void removeGrant(g), true)}</div>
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
  {#if running || failure || picked.size > 0}
    <div class="sticky bottom-0 z-10 pb-2">
      <Card class="p-4" data-testid="link-bar">
        <div tabindex="-1" bind:this={bar} class="flex flex-wrap items-center gap-3 focus-visible:outline-none">
          {#if running}
            <div class="min-w-0 flex-1 basis-56 text-sm">
              <div role="status">
                <p class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.links.remove.running")}</p>
                <p class="text-[var(--ha-secondary-text-color)]">{stepText}</p>
                {#if checkIn && !running.cancelling}<p class="text-[var(--ha-secondary-text-color)]">{t("controller.links.progress.check_in", { time: checkIn })}</p>{/if}
              </div>
              <!-- Outside the live region: a countdown is not read out every second. -->
              {#if left !== null && !running.cancelling && running.step?.step === "await_wake"}
                <p class="text-xs text-[var(--ha-secondary-text-color)]" data-testid="link-remaining">{t("controller.links.progress.remaining", { time: durationText(t, left) })}</p>
              {/if}
            </div>
            <Button size="lg" variant="outline" class="text-sm" disabled={running.cancelling} onclick={() => void cancel()}>{t("common.cancel")}</Button>
          {:else if failure}
            {@const f = failure}
            <div class="min-w-0 flex-1 basis-56 text-sm" role="alert" data-testid="link-failure">
              <p class="font-medium text-[var(--fui-error-text)]">{f.partly || f.problem.link_outcome?.changed ? t("controller.links.remove.incomplete") : t("controller.links.remove.unchanged")}</p>
              <p class="text-[var(--ha-secondary-text-color)]">{linkRefusal(t, nodes, f.problem)}</p>
            </div>
            <div class="flex flex-wrap gap-2">
              {#if f.problem.code !== "link_grant_needed"}
                <Button size="lg" class="text-sm" onclick={() => void run(f.rest, f.done, f.partly)}>{t("controller.links.remove.again")}</Button>
              {/if}
              <Button size="lg" variant="ghost" class="text-sm" onclick={() => (failure = null)}>{t("common.close")}</Button>
            </div>
          {:else}
            <Button size="lg" variant="outline-destructive" class="w-full text-sm sm:w-auto" onclick={() => void removePicked()}>{t("controller.links.remove_selected", { count: picked.size })}</Button>
          {/if}
        </div>
      </Card>
    </div>
  {/if}
</div>

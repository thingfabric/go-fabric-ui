<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The page that sets a link up (contract 0.28.0): which switch controls,
     what it controls, what will be written; then the operation with its steps.
     A preset opens it further on: a source at the targets, a target at the
     sources, a link that stands at the review, where it is repaired or
     checked. Nothing is written before the review was shown. -->
<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { useFabricUI, type LinkPreset } from "../../../context";
  import { ApiError, type LinkChange, type LinkEnd, type LinkEndpoint, type LinkPlan, type LinkTarget } from "../../../api/client";
  import { problemText } from "../../problem";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import DeniedState from "../../../kit/DeniedState.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import LoadingState from "../../../kit/LoadingState.svelte";
  import { cn } from "../../../kit/utils";
  import { draft } from "../../../unsaved.svelte";
  import LinkRunView from "./LinkRunView.svelte";
  import ReviewStep from "./ReviewStep.svelte";
  import SourceStep from "./SourceStep.svelte";
  import TargetStep from "./TargetStep.svelte";
  import { failureOf, type RunFailure } from "./link-operation.svelte";
  import { linkRunOf } from "./link-run.svelte";
  import { namesOf } from "./link-text";
  import { fromTargets, keyOf, listed, openingOf, planRequest, rechoose, sourceGroups, STEPS, targetRows, type Chosen, type WizardStep } from "./wizard";

  let { preset = {} }: { preset?: LinkPreset } = $props();
  const { t, client, controller, routes, unsaved } = useFabricUI();
  const run = linkRunOf(client, controller);

  let endpoints = $state<LinkEndpoint[] | null>(null);
  let error = $state<string | null>(null);
  let denied = $state<string | null>(null);

  type Choice = {
    /** The preset the page was opened with. */
    preset: string;
    step: WizardStep;
    sourceEnd?: LinkEnd;
    chosen: Chosen[];
    /** The node a target was asked for whose part is still open. */
    targetNode?: string;
    existing: boolean;
    /** What was chosen by the page's address, or was sent. */
    from: string;
  };
  const picks = (v: Choice) => JSON.stringify([v.sourceEnd ?? null, v.chosen]);
  const NOTHING: Choice = { preset: "", step: "source", chosen: [], existing: false, from: "" };
  const kept = draft<Choice>(unsaved, {
    scope: "controller/links/new",
    key: "link",
    initial: () => ({ ...NOTHING, from: picks(NOTHING) }),
    changed: (v) => picks(v) !== v.from,
    name: () => t("unsaved.name.link"),
  });
  const step = $derived(kept.value.step);
  const sourceEnd = $derived(kept.value.sourceEnd);
  const chosen = $derived(kept.value.chosen);
  const targetNode = $derived(kept.value.targetNode);
  const existing = $derived(kept.value.existing);
  let missing = $state(false);

  let plan = $state<LinkPlan | null>(null);
  let planFailure = $state<RunFailure | null>(null);
  let planning = $state(false);
  // The changes agreed to before a plan changed under them.
  let before = $state<readonly LinkChange[] | null>(null);

  const all = $derived(endpoints ?? []);
  const names = $derived(namesOf(t, controller.nodes, all));
  const find = (e: LinkEnd | undefined) => (e ? all.find((x) => keyOf(x) === keyOf(e)) : undefined);
  const source = $derived(find(sourceEnd));
  // Opened for a target, the sources are those that fit it.
  const wanted = $derived(
    preset.target && !preset.source
      ? all.filter((e) => e.node_id_hex === preset.target!.node_id_hex && (preset.target!.endpoint === undefined ? e.endpoint !== 0 : e.endpoint === preset.target!.endpoint))
      : [],
  );
  const wantedName = $derived(wanted.length === 0 ? undefined : wanted.length === 1 ? names.end(wanted[0]) : names.node(wanted[0].node_id_hex));
  const groups = $derived(sourceGroups(all, wanted));
  const targets = $derived(source ? targetRows(all, source, targetNode) : []);
  const complete = $derived(chosen.length > 0 && chosen.every((c) => c.functions.length > 0));
  const at = $derived(STEPS.indexOf(step));
  const title = $derived(!existing ? t("controller.links.wizard.title") : plan && !plan.empty ? t("controller.links.wizard.repair_title") : t("controller.links.wizard.check_title"));
  const STEP_TITLES: Record<WizardStep, string> = { source: "controller.links.step.source", target: "controller.links.step.target", review: "controller.links.step.review" };

  // Where nothing is left to write, the review names what stands.
  const stepTitle = $derived(
    step === "review" && sourceEnd && (existing || plan?.empty) && !(plan && !plan.empty)
      ? t("controller.links.controls", { source: names.end(sourceEnd), target: listed(t, chosen.map(names.end)) })
      : t(STEP_TITLES[step]),
  );

  async function load() {
    error = denied = null;
    try {
      const [e] = await Promise.all([client.linkEndpoints(), controller.nodes.length === 0 ? controller.loadNodes() : undefined]);
      endpoints = e.endpoints;
      if (!run.record) open();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) denied = err.problem?.code ?? "forbidden";
      else error = problemText(t, err);
    }
  }

  function open() {
    const asked = JSON.stringify(preset);
    // What was chosen on an earlier visit goes on, unless the address asks for another link.
    if (!kept.changed || (Object.keys(preset).length > 0 && kept.value.preset !== asked)) {
      const o = openingOf(preset, all);
      missing = o.missing;
      const next: Choice = { preset: asked, step: o.step, sourceEnd: o.source, chosen: o.targets, targetNode: o.targetNode, existing: o.existing, from: "" };
      kept.value = { ...next, from: picks(next) };
    }
    if (kept.value.step === "review") void makePlan();
  }

  // The latest question counts.
  let planSeq = 0;
  async function makePlan(): Promise<LinkPlan | null> {
    const mine = ++planSeq;
    if (!sourceEnd) return null;
    planning = true;
    plan = planFailure = null;
    try {
      const p = await client.planLinks(planRequest(sourceEnd, chosen));
      if (mine !== planSeq) return null;
      plan = p;
      return p;
    } catch (err) {
      if (mine === planSeq) planFailure = failureOf(err) ?? { code: "", detail: problemText(t, err) };
      return null;
    } finally {
      if (mine === planSeq) planning = false;
    }
  }

  function go(to: WizardStep) {
    before = null;
    kept.value.step = to;
    missing = false;
    if (to === "review") void makePlan();
  }

  function selectSource(end: LinkEnd) {
    kept.value.sourceEnd = end;
    missing = false;
    const e = find(end);
    if (e) kept.value.chosen = rechoose(chosen, e, all);
  }

  function next() {
    if (step === "source" && source) {
      // A target chosen before the source gets its functions here.
      if (wanted.length === 1 && chosen.length === 0) kept.value.chosen = rechoose([{ node_id_hex: wanted[0].node_id_hex, endpoint: wanted[0].endpoint, functions: [] }], source, all);
      go("target");
    } else if (step === "target" && complete) go("review");
    else if (step === "review" && plan && !plan.empty && sourceEnd) apply(plan);
  }

  function apply(p: LinkPlan) {
    if (!sourceEnd) return;
    before = null;
    const req = planRequest(sourceEnd, chosen);
    kept.value.from = picks(kept.value);
    void run.create(req.source, req.targets, p);
  }

  /** The links of an operation, chosen again. */
  function resume(r: { source: LinkEnd; targets: LinkTarget[] }) {
    Object.assign(kept.value, { sourceEnd: r.source, chosen: fromTargets(r.targets) });
    kept.value.from = picks(kept.value);
  }

  /** From an operation back to the review of the same links with a new plan. */
  async function review(changed: boolean) {
    const r = run.record;
    if (!r) return;
    const agreed = r.changes;
    resume(r);
    run.clear();
    kept.value.step = "review";
    missing = false;
    before = changed ? agreed : null;
    await makePlan();
  }

  // The same plan is written without asking again; any other is shown first.
  async function retry() {
    const r = run.record;
    if (!r) return;
    const { plan: agreed, changes } = r;
    resume(r);
    const p = await makePlan();
    if (p && !p.empty && p.plan === agreed) return apply(p);
    run.clear();
    kept.value.step = "review";
    before = p && !p.empty ? changes : null;
  }

  // The plan changed under the write before a device was written: show the new one.
  $effect(() => {
    if (run.record?.kind === "create" && run.phase === "failed" && run.failure?.code === "link_plan_changed" && !run.failure.outcome?.changed) untrack(() => void review(true));
  });

  // Where the server does not know how it went, the devices may: when a plan
  // of the same links has nothing to write, they stand.
  async function ask() {
    const r = run.record;
    if (!r || r.kind !== "create" || run.phase !== "unknown") return;
    try {
      const p = await client.planLinks({ source: r.source, targets: r.targets });
      if (p.empty && run.record?.operation === r.operation) run.confirmStands();
    } catch {
      // Not known then; the page says so.
    }
  }

  $effect(() => {
    if (run.phase === "unknown") untrack(() => void ask());
  });

  onMount(() => {
    run.resume();
    void load();
  });
  onDestroy(() => {
    // An end the user has seen is not shown again; a running operation goes on.
    if (run.phase === "succeeded" || run.phase === "failed") run.clear();
  });

  // The heading of what opens next takes the focus, so the keyboard and a
  // screen reader go on at its start.
  let root = $state<HTMLElement | null>(null);
  const view = $derived(run.record ? `run-${run.record.operation}` : step);
  let seen: string | null = null;
  $effect(() => {
    const v = view;
    if (!endpoints) return;
    if (seen !== null && seen !== v) {
      void tick().then(() => {
        const h = root?.querySelector<HTMLElement>("#link-step-title");
        h?.focus({ preventScroll: true });
        root?.scrollIntoView?.({ block: "nearest" });
        h?.scrollIntoView?.({ block: "nearest" });
      });
    }
    seen = v;
  });

  const OUTLINE_LINK =
    "inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--ha-divider-color)] px-4 text-sm font-medium text-[var(--ha-primary-text-color)] hover:bg-[var(--ha-secondary-background-color)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]";
</script>

<div class="mx-auto max-w-2xl" bind:this={root} data-testid="link-wizard">
  {#if denied}
    <DeniedState code={denied} />
  {:else if error}
    <ErrorState message={error} onRetry={load} />
  {:else if !endpoints}
    <LoadingState />
  {:else if run.record}
    <Card class="p-4">
      <LinkRunView {run} {names} busy={planning} onRetry={retry} onReview={() => review(false)} onDone={() => run.clear()} />
    </Card>
  {:else}
    <h2 class="text-xl font-semibold text-[var(--ha-primary-text-color)]">{title}</h2>
    <!-- A link that stands is opened at its review: no step led there. -->
    {#if !existing || step !== "review"}
    <nav aria-label={t("controller.links.wizard.steps")} class="mt-3">
      <ol class="flex gap-2">
        {#each STEPS as s, i (i)}
          <li class="min-w-0 flex-1" aria-current={s === step ? "step" : undefined}>
            <span class={cn("block h-1.5 rounded-full", i <= at ? "bg-[var(--ha-primary-color)]" : "bg-[var(--ha-divider-color)]")} aria-hidden="true"></span>
            <span class={cn("mt-1 hidden text-xs sm:block", s === step ? "font-medium text-[var(--ha-primary-text-color)]" : "text-[var(--ha-secondary-text-color)]")}>{t(STEP_TITLES[s])}</span>
          </li>
        {/each}
      </ol>
    </nav>
    {/if}
    <form
      class="mt-3"
      onsubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      {#if !existing || step !== "review"}
        <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.links.wizard.step_of", { n: at + 1, total: STEPS.length })}</p>
      {/if}
      <h3 id="link-step-title" tabindex="-1" class="mb-3 text-lg font-semibold text-[var(--ha-primary-text-color)] focus:outline-none">{stepTitle}</h3>
      {#if missing}
        <p class="mb-3 rounded-lg border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="link-preset-missing">{t("controller.links.wizard.preset_missing")}</p>
      {/if}
      {#if step === "source"}
        {#if wantedName}<p class="mb-3 text-sm text-[var(--ha-secondary-text-color)]" data-testid="link-chosen-target">{t("controller.links.wizard.chosen_target", { target: wantedName })}</p>{/if}
        <SourceStep {groups} {names} selected={sourceEnd} wanted={wantedName} onSelect={selectSource} />
      {:else if step === "target" && source}
        <TargetStep {source} rows={targets} {names} {chosen} onChange={(c) => (kept.value.chosen = c)} />
      {:else if sourceEnd}
        <ReviewStep source={sourceEnd} {chosen} {names} {plan} failure={planFailure} {before} onRetry={() => void makePlan()} />
      {/if}

      <!-- The way on stays in reach of the thumb however long the list is. -->
      <div class="sticky bottom-0 z-10 mt-4 border-t border-[var(--ha-divider-color)] bg-[var(--ha-primary-background-color)] py-3">
        {#if step === "target" && chosen.length > 0}
          <p class="mb-2 truncate text-xs text-[var(--ha-secondary-text-color)]" role="status">
            {t("controller.links.wizard.selected", { count: chosen.length })}: {listed(t, chosen.map(names.end))}
          </p>
        {/if}
        <div class="flex justify-between gap-2">
          {#if step === "source"}
            <a class={OUTLINE_LINK} href={routes.controllerLinks}>{t("common.cancel")}</a>
          {:else}
            <Button variant="outline" class="min-h-11" onclick={() => go(STEPS[at - 1])} data-testid="link-back">{t("controller.links.wizard.back")}</Button>
          {/if}
          {#if step === "source"}
            <Button type="submit" class="min-h-11" disabled={!source || groups.every((g) => g.rows.every((r) => r.reason || keyOf(r.end) !== keyOf(source)))} data-testid="link-next">{t("controller.links.wizard.next")}</Button>
          {:else if step === "target"}
            <Button type="submit" class="min-h-11" disabled={!complete} data-testid="link-next">{t("controller.links.wizard.next")}</Button>
          {:else if plan?.empty}
            <a class={cn(OUTLINE_LINK, "border-transparent bg-[var(--fui-primary-fill)] text-[var(--fui-on-primary)] hover:bg-[var(--fui-primary-fill-hover)]")} href={routes.controllerLinks} data-testid="link-done">{t("controller.links.wizard.done")}</a>
          {:else}
            <Button type="submit" class="min-h-11" disabled={!plan || planning} data-testid="link-apply">{t("controller.links.wizard.apply")}</Button>
          {/if}
        </div>
      </div>
    </form>
  {/if}
</div>

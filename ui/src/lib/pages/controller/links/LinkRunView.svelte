<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- A link operation while it runs and after it ended: a row per step, the
     press of a button a sleeping device waits for with the time left, cancel,
     and at the end what stands with the action that follows. -->
<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { useFabricUI } from "../../../context";
  import { errorText } from "../../../store.svelte";
  import Button from "../../../kit/Button.svelte";
  import Icon from "../../../kit/Icon.svelte";
  import Spinner from "../../../kit/Spinner.svelte";
  import { uiLocale } from "../../../kit/dates";
  import { durationText, focusLost, linkRefusal } from "../link-words";
  import LinkTry from "./LinkTry.svelte";
  import { WAITS, type RunRow } from "./link-operation.svelte";
  import type { LinkRun } from "./link-run.svelte";
  import { outcomeSentences, type Names } from "./link-text";
  import { fromTargets, listed, undoTargets } from "./wizard";
  import { named } from "../../../i18n";

  type Props = {
    run: LinkRun;
    names: Names;
    /** A new plan is being made for a retry. */
    busy: boolean;
    /** Plan again; write at once when the plan is the one agreed to. */
    onRetry: () => void;
    /** Plan again and show it. */
    onReview: () => void;
    onDone: () => void;
  };
  let { run, names, busy, onRetry, onReview, onDone }: Props = $props();
  const { t, toast, controller, routes } = useFabricUI();

  let now = $state(Date.now());
  const clock = setInterval(() => (now = Date.now()), 1000);
  onDestroy(() => clearInterval(clock));

  const record = $derived(run.record!);
  const undoing = $derived(record.kind === "undo");
  const words = $derived({ source: names.end(record.source), targets: listed(t, fromTargets(record.targets).map(names.end)) });
  const rowText = (r: RunRow) => named(t, `controller.links.progress.${r.step}`, r.step, { node: names.node(r.node_id_hex) });
  // The wait that holds, or the step under way.
  const current = $derived(run.rows.find((r) => r.state === "running"));
  const title = $derived(
    run.phase === "running"
      ? undoing ? t("controller.links.remove.running") : t("controller.links.progress.title")
      : undoing ? t("controller.links.undo") : t("controller.links.wizard.title"),
  );
  // A wait that is over asks for nothing any more, and a step that waits behind
  // one has not begun.
  const shown = $derived(run.rows.filter((r) => r.state !== "held" && (r.state !== "done" || !WAITS.includes(r.step))));
  const stateText: Record<Exclude<RunRow["state"], "held">, string> = {
    running: "controller.links.progress.running",
    done: "controller.links.progress.done",
    failed: "controller.links.progress.failed",
  };

  const failure = $derived(run.phase === "failed" ? run.failure : null);
  const stands = $derived(failure ? outcomeSentences(t, names, record.kind, record.source, failure) : []);
  // What the operation did not reach goes back only where it added a link.
  const undo = $derived(!undoing && failure?.outcome?.recovery === "undo" ? undoTargets(record.changes) : []);
  // Where the same request is refused again, the choice has to change.
  const RECHOOSE = ["link_binding_full", "link_acl_full", "link_not_bindable", "link_limits_unknown", "not_found"];

  const until = (iso: string) => new Date(iso).toLocaleTimeString(uiLocale(t), { hour: "2-digit", minute: "2-digit" });
  // The clock ticks once a second and may stand before the step was told.
  const secondsLeft = (r: RunRow, until: number) => Math.max(0, Math.ceil((until - Math.max(now, r.since)) / 1000));

  const undoAgain = () => void run.undo(record.source, record.targets);

  async function cancel() {
    try {
      await run.cancel();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  // Cancel goes with the end, and with it the focus: the heading takes it.
  let heading = $state<HTMLElement | null>(null);
  let seen: string | null = null;
  $effect(() => {
    const phase = run.phase;
    if (seen !== null && seen !== phase) void tick().then(() => focusLost() && heading?.focus({ preventScroll: true }));
    seen = phase;
  });

  const DONE =
    "inline-flex min-h-11 items-center justify-center rounded-md bg-[var(--fui-primary-fill)] px-4 text-sm font-medium text-[var(--fui-on-primary)] hover:bg-[var(--fui-primary-fill-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]";
  const CLOSE =
    "inline-flex min-h-11 items-center justify-center rounded-md border border-[var(--ha-divider-color)] px-4 text-sm font-medium text-[var(--ha-primary-text-color)] hover:bg-[var(--ha-secondary-background-color)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]";
</script>

{#snippet done()}
  <a class={DONE} href={routes.controllerLinks} onclick={onDone} data-testid="link-done">{t("controller.links.wizard.done")}</a>
{/snippet}

<div class="space-y-4" data-testid="link-run" data-phase={run.phase}>
  <h2 id="link-step-title" tabindex="-1" bind:this={heading} class="text-lg font-semibold text-[var(--ha-primary-text-color)] focus:outline-none">{title}</h2>

  <!-- The step under way is read out; the time left is not, second by second. -->
  <p class="sr-only" role="status">
    {#if run.phase === "running"}{run.cancelling ? t("controller.links.progress.cancelling") : current ? rowText(current) : t("controller.links.progress.started")}{/if}
  </p>

  {#if shown.length > 0}
    <ol class="space-y-2" data-testid="link-steps">
      {#each shown as r (r.id)}
        <li class="flex items-start gap-3 text-sm text-[var(--ha-primary-text-color)]" data-step={r.step} data-state={r.state}>
          <span class="mt-0.5 shrink-0" aria-hidden="true">
            {#if r.state === "running"}<Spinner size={18} />
            {:else if r.state === "failed"}<Icon name="mdi:alert-circle" size={18} class="text-[var(--fui-error-text)]" aria-label="" />
            {:else}<Icon name="mdi:check-circle" size={18} class="text-[var(--fui-success-text)]" aria-label="" />{/if}
          </span>
          <span class="min-w-0 flex-1">
            <span class={r.state === "running" && r.step === "await_wake" ? "font-medium" : ""}>{rowText(r)}</span>
            <span class="sr-only">({r.state === "held" ? "" : t(stateText[r.state])})</span>
            {#if r.state === "running" && r.until !== undefined}
              <span class="block text-[var(--ha-secondary-text-color)] tabular-nums" aria-live="off" data-testid="link-time-left">
                {t("controller.links.progress.remaining", { time: durationText(t, secondsLeft(r, r.until)) })}
              </span>
            {/if}
            {#if r.state === "running" && r.check_in}
              <span class="block text-[var(--ha-secondary-text-color)]">{t("controller.links.progress.check_in", { time: until(r.check_in) })}</span>
            {/if}
          </span>
        </li>
      {/each}
    </ol>
  {:else if run.phase === "running"}
    <p class="flex items-center gap-3 text-sm text-[var(--ha-primary-text-color)]" aria-hidden="true"><Spinner size={18} />{run.asking ? t("controller.links.review.loading") : t("controller.links.progress.started")}</p>
  {/if}

  {#if run.phase === "running"}
    <p class="text-sm text-[var(--ha-secondary-text-color)]" data-testid="link-run-hint">{run.lost ? t("controller.links.progress.lost") : t("controller.links.progress.leave_hint")}</p>
    <Button variant="outline" class="min-h-11" disabled={run.cancelling} onclick={cancel} data-testid="link-cancel">
      {run.cancelling ? t("controller.links.progress.cancelling") : t("common.cancel")}
    </Button>
  {:else if run.phase === "unknown"}
    <p class="text-sm text-[var(--ha-primary-text-color)]" role="status" data-testid="link-unknown">{undoing ? t("controller.links.progress.unknown_undo") : t("controller.links.progress.unknown")}</p>
    <div class="flex flex-wrap gap-2">
      {#if undoing}
        <Button class="min-h-11" onclick={undoAgain}>{t("controller.links.remove.again")}</Button>
      {:else}
        <Button class="min-h-11" disabled={busy} onclick={onReview}>{t("controller.links.review_again")}</Button>
      {/if}
      <a class={CLOSE} href={routes.controllerLinks} onclick={onDone}>{t("common.close")}</a>
    </div>
  {:else if run.phase === "succeeded"}
    <p class="flex items-start gap-2 text-sm text-[var(--ha-primary-text-color)]" role="status" data-testid="link-succeeded">
      <Icon name="mdi:check-circle" size={18} class="mt-0.5 shrink-0 text-[var(--fui-success-text)]" aria-label="" />
      <span class="min-w-0">{undoing ? t("controller.links.undone") : t("controller.links.progress.succeeded", words)}</span>
    </p>
    {#if !undoing}<LinkTry source={record.source} targets={record.targets} {names} />{/if}
    <div class="flex flex-wrap gap-2">
      {@render done()}
    </div>
  {:else if failure}
    <div class="space-y-1 rounded-lg border border-[var(--ha-error-color)] p-3 text-sm" role="alert" data-testid="link-failed">
      <p class="text-[var(--fui-error-text)]">{linkRefusal(t, controller.nodes, failure)}</p>
      {#each stands as line, i (i)}<p class="text-[var(--ha-primary-text-color)]">{line}</p>{/each}
    </div>
    <div class="flex flex-wrap gap-2">
      {#if undoing}
        <Button class="min-h-11" onclick={undoAgain}>{t("controller.links.remove.again")}</Button>
      {:else}
        {#if undo.length > 0}
          <Button class="min-h-11" disabled={busy} onclick={() => void run.undo(record.source, undo)} data-testid="link-undo">{t("controller.links.undo")}</Button>
        {/if}
        {#if RECHOOSE.includes(failure.code)}
          <Button variant="outline" class="min-h-11" disabled={busy} onclick={onReview}>{t("controller.links.review_again")}</Button>
        {:else}
          <Button variant={undo.length > 0 ? "outline" : "default"} class="min-h-11" disabled={busy} onclick={onRetry} data-testid="link-retry">{t("controller.links.retry")}</Button>
        {/if}
      {/if}
      <a
        class={CLOSE}
        href={routes.controllerLinks}
        onclick={onDone}
        data-testid="link-close">{t("common.close")}</a>
    </div>
  {/if}
</div>

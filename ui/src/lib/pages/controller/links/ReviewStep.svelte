<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The third step: what will be written, in sentences, before anything is.
     The entries with their ids stand under Details; what may slow the set-up
     down or refuses it comes first. A plan that changed since it was agreed to
     says what is new and what fell away. -->
<script lang="ts">
  import type { LinkChange, LinkEnd, LinkPlan } from "../../../api/client";
  import { useFabricUI } from "../../../context";
  import Button from "../../../kit/Button.svelte";
  import Icon from "../../../kit/Icon.svelte";
  import LoadingState from "../../../kit/LoadingState.svelte";
  import { linkRefusal } from "../link-words";
  import LinkTry from "./LinkTry.svelte";
  import type { RunFailure } from "./link-operation.svelte";
  import { changeDetail, changeSentence, planSentences, type Names } from "./link-text";
  import { planDifference, toTargets, type Chosen } from "./wizard";
  import { named } from "../../../i18n";

  type Props = {
    source: LinkEnd;
    chosen: Chosen[];
    names: Names;
    plan: LinkPlan | null;
    failure: RunFailure | null;
    /** The changes agreed to before the devices changed; null otherwise. */
    before: readonly LinkChange[] | null;
    onRetry: () => void;
  };
  let { source, chosen, names, plan, failure, before, onRetry }: Props = $props();
  const { t, controller } = useFabricUI();

  const sentences = $derived(plan ? planSentences(t, names, source, plan.changes) : []);
  const difference = $derived(plan && before ? planDifference(before, plan.changes) : null);
</script>

<div class="space-y-3" data-testid="link-review-step">
  {#if before}
    <div class="rounded-lg border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="link-plan-changed">
      <p>{t("controller.links.refuse.link_plan_changed")}</p>
      {#if difference && (difference.added.length > 0 || difference.gone.length > 0)}
        <ul class="mt-2 list-disc space-y-1 pl-5">
          {#each difference.added as c, i (i)}<li>{t("controller.links.review.changed_new", { change: changeSentence(t, names, source, c) })}</li>{/each}
          {#each difference.gone as c, i (i)}<li>{t("controller.links.review.changed_gone", { change: changeSentence(t, names, source, c) })}</li>{/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#if failure}
    <div class="rounded-lg border border-[var(--ha-error-color)] p-3 text-sm" role="alert" data-testid="link-refusal">
      <p class="text-[var(--fui-error-text)]">{linkRefusal(t, controller.nodes, failure)}</p>
      <Button variant="outline" class="mt-2 min-h-11" onclick={onRetry}>{t("controller.links.review_again")}</Button>
    </div>
  {:else if !plan}
    <LoadingState message={t("controller.links.review.loading")} />
  {:else}
    {#if plan.warnings.length > 0 && !plan.empty}
      <ul class="space-y-2" data-testid="link-warnings">
        {#each plan.warnings as w, i (i)}
          <li class="flex items-start gap-2 rounded-lg border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]">
            <Icon name="mdi:information-outline" size={18} class="mt-0.5 shrink-0 text-[var(--fui-warning-text)]" aria-label="" />
            <span class="min-w-0">{named(t, `controller.links.warn.${w.code}`, w.code, { node: names.node(w.node_id_hex) })}</span>
          </li>
        {/each}
      </ul>
    {/if}
    {#if plan.empty}
      <p class="flex items-center gap-2 text-sm text-[var(--ha-primary-text-color)]" role="status" data-testid="link-plan-empty">
        <Icon name="mdi:check-circle" size={18} class="shrink-0 text-[var(--fui-success-text)]" aria-label="" />
        {t("controller.links.review.empty")}
      </p>
      <LinkTry {source} targets={toTargets(chosen)} {names} />
    {:else}
      <ul class="space-y-2" data-testid="link-plan">
        {#each sentences as s, i (i)}
          <li class="space-y-1 rounded-lg border border-[var(--ha-divider-color)] p-3 text-sm text-[var(--ha-primary-text-color)]">
            {#each s.lines as line, j (j)}<p>{line}</p>{/each}
            <p class="text-[var(--ha-secondary-text-color)]">{s.functions}</p>
          </li>
        {/each}
      </ul>
      <details class="text-xs text-[var(--ha-secondary-text-color)]" data-testid="link-plan-details">
        <summary class="cursor-pointer rounded py-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]">{t("common.details")}</summary>
        <ul class="space-y-1">
          {#each plan.changes as c, i (i)}<li class="break-words [overflow-wrap:anywhere]">{changeDetail(t, names, c)}</li>{/each}
        </ul>
      </details>
    {/if}
  {/if}
</div>

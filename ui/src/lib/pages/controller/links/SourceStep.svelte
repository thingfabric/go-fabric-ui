<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The first step: which switch controls. The parts that can, by device; the
     others greyed out with the reason in one line. A device that only reports
     presses is what a user looks for here, so it is always listed; the rest
     shows on request, and when a search finds it. -->
<script lang="ts">
  import type { LinkEnd } from "../../../api/client";
  import { useFabricUI } from "../../../context";
  import Badge from "../../../kit/Badge.svelte";
  import Input from "../../../kit/Input.svelte";
  import EmptyState from "../../../kit/EmptyState.svelte";
  import { cn, makeTextMatcher } from "../../../kit/utils";
  import { connectionLabel, connectionVariant } from "../format";
  import type { Names } from "./link-text";
  import { keyOf, usableRows, type SourceGroup, type SourceRow, type Unusable } from "./wizard";
  import { named } from "../../../i18n";

  type Props = {
    groups: SourceGroup[];
    names: Names;
    selected?: LinkEnd;
    /** The name of the target chosen before, whose controls are looked for. */
    wanted?: string;
    onSelect: (end: LinkEnd) => void;
  };
  let { groups, names, selected, wanted, onSelect }: Props = $props();
  const { t } = useFabricUI();

  let search = $state("");
  let all = $state(false);

  const nameOf = (r: SourceRow) => (r.whole ? names.node(r.end.node_id_hex) : names.end(r.end));
  // Two devices of one name are told apart by the end of their ids.
  const twice = $derived.by(() => {
    const ids = new Map<string, Set<string>>();
    for (const r of groups.flatMap((g) => g.rows)) ids.set(nameOf(r), (ids.get(nameOf(r)) ?? new Set()).add(r.end.node_id_hex));
    return new Set([...ids].filter(([, of]) => of.size > 1).map(([name]) => name));
  });
  const usable = $derived(usableRows(groups));
  const matcher = $derived(makeTextMatcher(search));
  const shown = $derived(
    groups
      .map((g) => ({
        ...g,
        rows: g.rows.filter((r) => {
          if (!matcher(`${nameOf(r)} ${names.node(g.node_id_hex)}`)) return false;
          return !r.reason || all || search.trim() !== "" || r.reason === "events_only" || usable.length === 0;
        }),
      }))
      .filter((g) => g.rows.length > 0),
  );
  const hidden = $derived(usable.length > 0 && groups.some((g) => g.rows.some((r) => r.reason && r.reason !== "events_only")));

  const reasonText = (r: Unusable) => (r === "no_fit" ? t("controller.links.wizard.no_source_fit", { target: wanted ?? "" }) : named(t, `controller.links.reason.${r}`, r));
</script>

<div class="space-y-3" data-testid="link-source-step">
  {#if usable.length === 0}
    <EmptyState
      icon="mdi:link"
      class="py-6"
      message={wanted ? t("controller.links.wizard.no_source_for", { target: wanted }) : t("controller.links.wizard.no_source")}
      description={t("controller.links.wizard.no_source_hint")}
    />
  {/if}
  {#if groups.length > 0}
    <Input
      type="search"
      class="h-11"
      bind:value={search}
      placeholder={t("controller.links.wizard.search_source")}
      aria-label={t("controller.links.wizard.search_source")}
      onkeydown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
    />
  {/if}
  <div role="radiogroup" aria-labelledby="link-step-title" class="space-y-3">
    {#each shown as g, i (i)}
      <div role="group" aria-label={names.node(g.node_id_hex)}>
        {#if g.rows.length > 1}
          <p class="mb-1 text-sm font-medium text-[var(--ha-secondary-text-color)]">{names.node(g.node_id_hex)}</p>
        {/if}
        <ul class="divide-y divide-[var(--ha-divider-color)] rounded-lg border border-[var(--ha-divider-color)]">
          {#each g.rows as r, j (j)}
            <li>
              <label
                class={cn(
                  "flex min-h-11 items-center gap-3 px-3 py-2",
                  r.reason ? "cursor-not-allowed text-[var(--ha-secondary-text-color)]" : "cursor-pointer text-[var(--ha-primary-text-color)] hover:bg-[var(--ha-secondary-background-color)]",
                )}
                data-testid={r.reason ? "link-source-unusable" : "link-source"}
              >
                <input
                  type="radio"
                  name="link-source"
                  class="size-5 shrink-0 accent-[var(--ha-primary-color)] disabled:opacity-40"
                  value={keyOf(r.end)}
                  disabled={!!r.reason}
                  checked={!!selected && !r.reason && keyOf(selected) === keyOf(r.end)}
                  onchange={() => onSelect(r.end)}
                />
                <span class="min-w-0 flex-1">
                  <span class="block break-words">
                    {nameOf(r)}{#if twice.has(nameOf(r))}{" "}<span class="text-xs text-[var(--ha-secondary-text-color)]">(…{r.end.node_id_hex.slice(-4)})</span>{/if}
                  </span>
                  {#if r.reason}<span class="block text-xs">{reasonText(r.reason)}</span>{/if}
                </span>
                {#if !r.reason && r.endpoint.delivery === "now" && r.endpoint.connection !== "connected"}
                  <Badge variant={connectionVariant(r.endpoint.connection)}>{connectionLabel(t, r.endpoint.connection)}</Badge>
                {/if}
              </label>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  </div>
  {#if groups.length > 0 && shown.length === 0}
    <p class="text-sm text-[var(--ha-secondary-text-color)]" role="status">{t("controller.links.wizard.no_match")}</p>
  {/if}
  {#if hidden}
    <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--ha-secondary-text-color)]">
      <input type="checkbox" class="size-5 accent-[var(--ha-primary-color)]" bind:checked={all} />
      {t("controller.links.wizard.show_unusable")}
    </label>
  {/if}
</div>

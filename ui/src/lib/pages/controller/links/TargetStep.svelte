<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The second step: what is controlled, and with which functions. The best
     fit stands first; choosing a device marks the functions a link takes by
     itself, each to be switched off or on. -->
<script lang="ts">
  import type { LinkEndpoint } from "../../../api/client";
  import { useFabricUI } from "../../../context";
  import Badge from "../../../kit/Badge.svelte";
  import EmptyState from "../../../kit/EmptyState.svelte";
  import Icon from "../../../kit/Icon.svelte";
  import Input from "../../../kit/Input.svelte";
  import { cn, makeTextMatcher } from "../../../kit/utils";
  import { connectionLabel, connectionVariant } from "../format";
  import { functionLabel } from "../link-words";
  import type { Names } from "./link-text";
  import { ALL, clusterHex, keyOf, MAX_TARGETS, type Chosen, type TargetRow } from "./wizard";

  type Props = {
    source: LinkEndpoint;
    rows: TargetRow[];
    names: Names;
    chosen: Chosen[];
    onChange: (chosen: Chosen[]) => void;
  };
  let { source, rows, names, chosen, onChange }: Props = $props();
  const { t } = useFabricUI();

  let search = $state("");
  const matcher = $derived(makeTextMatcher(search));
  const nameOf = (r: TargetRow) => names.end(r.endpoint);
  const twice = $derived.by(() => {
    const all = rows.map(nameOf);
    return new Set(all.filter((n, i) => all.indexOf(n) !== i));
  });
  const pick = (r: TargetRow) => chosen.find((c) => keyOf(c) === keyOf(r.endpoint));
  // A chosen device stays in view whatever the search says.
  const shown = $derived(rows.filter((r) => pick(r) || matcher(`${nameOf(r)} ${names.node(r.endpoint.node_id_hex)}`)));
  const full = $derived(chosen.length >= MAX_TARGETS);

  function choose(r: TargetRow, on: boolean) {
    const { node_id_hex, endpoint } = r.endpoint;
    const rest = chosen.filter((c) => keyOf(c) !== keyOf(r.endpoint));
    onChange(on ? [...rest, { node_id_hex, endpoint, functions: r.matches.filter((m) => m.propose).map((m) => m.hex) }] : rest);
  }

  function toggle(c: Chosen, hex: string) {
    const functions = c.functions.includes(hex) ? c.functions.filter((f) => f !== hex) : [...c.functions, hex];
    onChange(chosen.map((x) => (keyOf(x) === keyOf(c) ? { ...x, functions } : x)));
  }

  /** The functions to choose from: what fits, and what a link to repair names besides. */
  function chipsOf(r: TargetRow, c: Chosen): { hex: string; label: string }[] {
    const extra = c.functions.filter((f) => !r.matches.some((m) => m.hex === f));
    return [
      ...extra.map((hex) => {
        const known = r.endpoint.server_clusters.find((s) => clusterHex(s.id_hex) === hex);
        return { hex, label: functionLabel(t, hex === ALL ? {} : { cluster_hex: hex, name: known?.name }) };
      }),
      ...r.matches.map((m) => ({ hex: m.hex, label: functionLabel(t, { cluster_hex: m.hex, name: m.name }) })),
    ];
  }
</script>

<div class="space-y-3" data-testid="link-target-step">
  <p class="text-sm text-[var(--ha-secondary-text-color)]" data-testid="link-chosen-source">{t("controller.links.wizard.chosen_source", { source: names.end(source) })}</p>
  {#if rows.length === 0}
    <EmptyState icon="mdi:link" class="py-6" message={t("controller.links.wizard.no_target", { source: names.end(source) })} />
  {:else}
    <Input
      type="search"
      class="h-11"
      bind:value={search}
      placeholder={t("controller.links.wizard.search_target")}
      aria-label={t("controller.links.wizard.search_target")}
      onkeydown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
    />
    <ul aria-labelledby="link-step-title" class="divide-y divide-[var(--ha-divider-color)] rounded-lg border border-[var(--ha-divider-color)]">
      {#each shown as r, i (i)}
        {const c = $derived(pick(r))}
        <li data-testid="link-target">
          <label class={cn("flex min-h-11 items-center gap-3 px-3 py-2", !c && full ? "cursor-not-allowed text-[var(--ha-secondary-text-color)]" : "cursor-pointer text-[var(--ha-primary-text-color)] hover:bg-[var(--ha-secondary-background-color)]")}>
            <input
              type="checkbox"
              class="size-5 shrink-0 accent-[var(--ha-primary-color)]"
              checked={!!c}
              disabled={!c && full}
              onchange={(e) => choose(r, e.currentTarget.checked)}
            />
            <span class="min-w-0 flex-1 break-words">
              {nameOf(r)}{#if twice.has(nameOf(r))}{" "}<span class="text-xs text-[var(--ha-secondary-text-color)]">(…{r.endpoint.node_id_hex.slice(-4)})</span>{/if}
            </span>
            {#if r.endpoint.delivery === "now" && r.endpoint.connection !== "connected"}
              <Badge variant={connectionVariant(r.endpoint.connection)}>{connectionLabel(t, r.endpoint.connection)}</Badge>
            {/if}
          </label>
          {#if c}
            <fieldset class="px-3 pb-3 sm:pl-11">
              <legend class="mb-1 text-xs text-[var(--ha-secondary-text-color)]">{t("controller.links.wizard.functions", { source: names.end(source), target: nameOf(r) })}</legend>
              <div class="flex flex-wrap gap-2">
                {#each chipsOf(r, c) as chip, j (j)}
                  {const on = $derived(c.functions.includes(chip.hex))}
                  <button
                    type="button"
                    aria-pressed={on}
                    class={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ha-primary-color)]",
                      on
                        ? "border-[var(--ha-primary-color)] bg-[color-mix(in_srgb,var(--ha-primary-color)_15%,transparent)] font-medium text-[var(--fui-primary-text)]"
                        : "border-[var(--ha-divider-color)] text-[var(--ha-secondary-text-color)] hover:bg-[var(--ha-secondary-background-color)]",
                    )}
                    onclick={() => toggle(c, chip.hex)}
                  >
                    <Icon name={on ? "mdi:check-circle" : "mdi:circle-outline"} size={16} aria-label="" />
                    {chip.label}
                  </button>
                {/each}
              </div>
              {#if c.functions.length === 0}
                <p class="mt-2 text-xs text-[var(--fui-error-text)]" role="alert">{t("controller.links.wizard.functions_required")}</p>
              {/if}
            </fieldset>
          {/if}
        </li>
      {/each}
    </ul>
    {#if shown.length === 0}
      <p class="text-sm text-[var(--ha-secondary-text-color)]" role="status">{t("controller.links.wizard.no_match")}</p>
    {/if}
    {#if full}
      <p class="text-sm text-[var(--ha-secondary-text-color)]" role="status">{t("controller.links.wizard.target_limit", { max: MAX_TARGETS })}</p>
    {/if}
  {/if}
</div>

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The requests a sleeping device holds up (wake.svelte.ts): the offer to
     wait for it, and the wait with the time left and a cancel. -->
<script lang="ts">
  import { useT } from "../../context";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import Spinner from "../../kit/Spinner.svelte";
  import { durationText } from "./link-words";
  import type { Wake } from "./wake.svelte";

  let { wake }: { wake: Wake } = $props();
  const t = useT();
</script>

{#each wake.waiting as w (w.id)}
  <Card class="mb-3 p-3" data-testid="asleep">
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <div class="min-w-0 flex-1 basis-64">
        <p class="text-[var(--ha-primary-text-color)]" role="status">
          {#if w.name}<span class="font-medium">{w.name}:</span>{/if}
          {#if w.left !== null}<Spinner size={16} />{/if}
          {w.left === null ? w.refusal : t("controller.asleep.waiting")}
        </p>
        <!-- Outside the live region: a countdown is not read out every second. -->
        {#if w.left === null}
          <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.asleep.limit")}</p>
        {:else}
          <p class="text-xs text-[var(--ha-secondary-text-color)] tabular-nums" data-testid="asleep-left">{t("controller.asleep.left", { time: durationText(t, w.left) })}</p>
        {/if}
      </div>
      {#if w.left === null}
        <Button size="sm" onclick={w.wait}>{t(w.kind === "read" ? "controller.asleep.read" : "controller.asleep.send")}</Button>
        <Button size="sm" variant="outline" onclick={w.drop}>{t("common.close")}</Button>
      {:else}
        <Button size="sm" variant="outline" onclick={w.drop}>{t("common.cancel")}</Button>
      {/if}
    </div>
  </Card>
{/each}

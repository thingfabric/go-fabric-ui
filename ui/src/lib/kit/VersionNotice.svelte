<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Says that the page and the server are of different versions
     (FabricUI.version) and offers to load the page anew. The notice of a page
     one minor behind can be closed until the server changes again. -->
<script lang="ts">
  import { useT } from "../context";
  import type { VersionState } from "../version.svelte";
  import Button from "./Button.svelte";
  import { cn } from "./utils";

  let { version, onReload, class: className }: { version: VersionState; onReload: () => void; class?: string } = $props();
  const t = useT();

  let closedFor = $state<string | null>(null);
  const shown = $derived(version.relation === "stale" || version.relation === "ahead" || (version.relation === "behind" && closedFor !== version.server));
  const KEYS: Record<string, string> = { behind: "version.behind", stale: "version.stale", ahead: "version.ahead" };
</script>

{#if shown}
  <div class={cn("flex flex-wrap items-center gap-2 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]", className)} role="status" data-testid="version-notice">
    <span class="min-w-0 flex-1">{t(KEYS[version.relation], { page: version.page, server: version.server ?? "" })}</span>
    <Button size="sm" variant="outline" onclick={onReload}>{t("version.reload")}</Button>
    {#if version.relation === "behind"}
      <Button size="sm" variant="ghost" onclick={() => (closedFor = version.server)}>{t("common.close")}</Button>
    {/if}
  </div>
{/if}

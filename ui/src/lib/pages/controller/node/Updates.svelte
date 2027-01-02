<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The node's entries of the update queue, an available update to
     consent to, and the check. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { useFabricUI } from "../../../context";
  import { problemText } from "../../problem";
  import type { AvailableUpdate } from "../../../api/client";
  import { formatDate } from "../../../kit/dates";
  import Badge from "../../../kit/Badge.svelte";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import EmptyState from "../../../kit/EmptyState.svelte";
  import { named } from "../../../i18n";

  let { nodeId }: { nodeId: string } = $props();
  const { t, toast, controller } = useFabricUI();

  // The update the controller found and keeps for this node (contract
  // 0.21.0, issue #115), shared with the Updates page through the store,
  // and why its check failed, or null; another node's failure does not
  // fail it (contract 0.11.0).
  const found = $derived(controller.foundFor(nodeId));
  const checkError = $derived(controller.checkErrorFor(nodeId) ?? null);
  let busy = $state(false);

  // Whether a read of the queue finished: before it, and after one that
  // failed (the store toasts and keeps updates null), the page says
  // nothing about the queue rather than that it is empty.
  let loaded = $state(false);
  onMount(() => {
    void controller.loadUpdates().finally(() => (loaded = true));
  });

  const queue = $derived((controller.updates?.queue ?? []).filter((u) => u.node_id_hex === nodeId));

  async function check() {
    busy = true;
    try {
      const res = await controller.checkUpdates();
      const mine = res.updates.some((u) => u.node_id_hex === nodeId) || controller.foundFor(nodeId) !== undefined;
      const failed = res.errors?.some((e) => e.node_id_hex === nodeId) ?? false;
      if (!mine && !failed) toast.info(t("controller.updates.none_available"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function consent(u: AvailableUpdate) {
    busy = true;
    try {
      await controller.consentUpdate(u);
      toast.success(t("controller.updates.consented"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }
</script>

{#if controller.updates && !controller.updates.available}
  <EmptyState message={t("controller.updates.unavailable")} />
{:else}
  <Card class="p-4" data-testid="node-updates">
    {#if controller.updates === null}
      <p class="text-sm text-[var(--ha-secondary-text-color)]">{loaded ? t("controller.updates.queue_unknown") : t("common.loading")}</p>
    {:else if queue.length === 0}
      <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.updates.queue_empty")}</p>
    {:else}
      <ul class="space-y-1 text-sm">
        {#each queue as u, i (i)}
          <li class="flex flex-wrap items-center gap-2">
            <span>{t("controller.updates.version", { version: u.target_software_version })}</span>
            <Badge>{named(t, `controller.updates.status.${u.status}`, u.status)}</Badge>
            {#if u.progress_status}<span class="text-xs text-[var(--ha-secondary-text-color)]">{u.progress_status}</span>{/if}
            {#if u.transferred !== undefined && u.length}<span class="text-xs">{controller.progressOf(nodeId)}%</span>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={busy} onclick={() => void check()}>{t("controller.updates.check")}</Button>
      {#if found}
        <Button disabled={busy} onclick={() => void consent(found)}>{t("controller.updates.consent", { version: found.software_version_string || String(found.software_version) })}</Button>
      {/if}
    </div>
    {#if found}
      <p class="mt-2 text-xs text-[var(--ha-secondary-text-color)]" data-testid="updates-found">
        {t("controller.updates.found", { version: found.software_version_string || String(found.software_version) })}
        {t("controller.updates.found_at", { date: formatDate(t, found.checked_at), version: found.node_software_version })}
      </p>
    {/if}
    {#if checkError !== null}
      <p class="mt-2 text-sm text-[var(--fui-error-text)]" role="alert" data-testid="updates-check-error">{t("controller.updates.check_failed", { error: checkError })}</p>
    {/if}
  </Card>
{/if}

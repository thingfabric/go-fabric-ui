<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- What becomes of a node's update: its place in the queue, since when it
     waits, and the withdrawal where the server offers it (0.31.0); without
     one, how the last attempt failed. -->
<script lang="ts">
  import { useFabricUI } from "../../context";
  import { named } from "../../i18n";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import { problemText, timeText } from "../problem";
  import { nodeWithId } from "./format";

  let { nodeId, empty }: { nodeId: string; empty: string } = $props();
  const { t, toast, confirm, controller } = useFabricUI();

  const queue = $derived((controller.updates?.queue ?? []).filter((u) => u.node_id_hex === nodeId));
  const failure = $derived(controller.updates?.failures?.find((f) => f.node_id_hex === nodeId));
  const withdrawable = $derived(controller.status?.capabilities.update_withdrawal === true);
  const percent = $derived(controller.progressOf(nodeId));
  let busy = $state(false);

  async function withdraw(version: number) {
    const node = controller.nodes.find((n) => n.node_id_hex === nodeId) ?? { node_id_hex: nodeId };
    busy = true;
    try {
      const ok = await confirm({
        title: t("controller.updates.withdraw_confirm"),
        body: t("controller.updates.withdraw_body", { name: nodeWithId(node), version }),
        destructive: true,
        confirmLabel: t("controller.updates.withdraw"),
      });
      if (!ok) return;
      await controller.withdrawUpdate(nodeId, version);
      toast.success(t("controller.updates.withdrawn"));
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }
</script>

{#each queue as u, i (i)}
  <div class="flex flex-wrap items-center gap-2 text-sm">
    <Badge>{named(t, `controller.updates.status.${u.status}`, u.status)}</Badge>
    <span class="text-xs">{t("controller.updates.version", { version: u.target_software_version })}</span>
    {#if u.progress_status}<span class="text-xs text-[var(--ha-secondary-text-color)]">{u.progress_status}</span>{/if}
    {#if percent !== null}<span class="text-xs" data-testid="updates-row-progress">{percent}%</span>{/if}
    {#if u.queued_at && u.status !== "in_progress"}<span class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.updates.queued_since", { time: timeText(t, u.queued_at) })}</span>{/if}
    {#if withdrawable}<Button size="sm" variant="ghost" disabled={busy} onclick={() => void withdraw(u.target_software_version)}>{t("controller.updates.withdraw")}</Button>{/if}
  </div>
{:else}
  {#if failure}
    <p class="text-xs text-[var(--fui-error-text)]" data-testid="update-failed">
      {failure.target_software_version === undefined
        ? t("controller.updates.last_failed", { time: timeText(t, failure.failed_at), error: failure.error })
        : t("controller.updates.last_failed_to", { version: failure.target_software_version, time: timeText(t, failure.failed_at), error: failure.error })}
    </p>
  {:else}
    <span class="text-xs text-[var(--ha-secondary-text-color)]">{empty}</span>
  {/if}
{/each}

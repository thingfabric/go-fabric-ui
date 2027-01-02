<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The node's ICD icd; registering this controller as its check-in
     client, or unregistering it. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { useFabricUI } from "../../../context";
  import { sendAwake, wakeSubject } from "../wake-subject";
  import { problemText } from "../../problem";
  import { ApiError, type ControllerNodeDetail, type IcdState } from "../../../api/client";
  import Badge from "../../../kit/Badge.svelte";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import EmptyState from "../../../kit/EmptyState.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import LoadingState from "../../../kit/LoadingState.svelte";
  import { formatDate } from "../../../kit/dates";
  import { nodeWithId } from "../format";
  import { followEpoch } from "../../follow.svelte";
  import { named } from "../../../i18n";

  let { nodeId: shown, detail, returns = 0 }: { nodeId: string; detail: ControllerNodeDetail; returns?: number } = $props();
  // What this tab asks for goes to its own node, also once the page shows another.
  const nodeId = untrack(() => shown);
  const { t, toast, confirm, client, controller, wake } = useFabricUI();

  let icd = $state<IcdState | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);

  async function load(quiet = false) {
    if (!quiet) error = null;
    try {
      icd = await client.nodeIcd(nodeId);
      error = null;
    } catch (err) {
      if (!quiet) error = problemText(t, err);
    }
  }
  onMount(() => void load());
  followEpoch(
    () => controller.gapEpoch + returns,
    () => (busy ? undefined : load(true)),
  );

  async function register(allowMultiAdmin = false) {
    busy = true;
    try {
      icd = await client.registerNodeIcd(nodeId, allowMultiAdmin);
      toast.success(t("controller.icd.registered_done"));
    } catch (err) {
      // Other administrators' vendors may not support LIT: ask, then
      // retry. Only that refusal asks (icd_multi_admin, 0.12.0); any other
      // 409 is the client's own state.
      if (!allowMultiAdmin && err instanceof ApiError && err.problem?.code === "icd_multi_admin") {
        busy = false;
        const ok = await confirm({ title: t("controller.icd.multi_admin"), body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${problemText(t, err)}`, confirmLabel: t("controller.icd.register") });
        if (ok) await register(true);
        return;
      }
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function unregister(force: boolean) {
    // Forgetting does not tell the node, which keeps a check-in
    // registration for a client that no longer listens: it asks first.
    if (force) {
      const ok = await confirm({
        title: t("controller.icd.forget_confirm"),
        body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${t("controller.icd.forget_confirm_body")}`,
        destructive: true,
        confirmLabel: t("controller.icd.forget"),
      });
      if (!ok) return;
    }
    busy = true;
    try {
      const sent = await sendAwake(wake, wakeSubject(t, "icd_unregister", detail.node), (c, op) => c.unregisterNodeIcd(nodeId, force, op));
      icd = sent.answer;
      if (!sent.waited) toast.success(t("controller.icd.unregistered_done"));
    } catch (err) {
      if (!wake.told(err)) toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }
</script>

{#if error}
  <ErrorState message={error} onRetry={() => void load()} />
{:else if !icd}
  <LoadingState message={t("common.loading")} />
{:else if !icd.supported}
  <EmptyState message={t("controller.icd.unsupported")} />
{:else}
  <Card class="p-4" data-testid="node-icd">
    <div class="flex flex-wrap gap-1">
      <Badge variant={icd.registered ? "success" : "muted"}>{icd.registered ? t("controller.icd.registered") : t("controller.icd.unregistered")}</Badge>
      {#if icd.operating_mode}<Badge>{named(t, `controller.icd.mode.${icd.operating_mode}`, icd.operating_mode)}</Badge>{/if}
      {#if icd.lit_supported}<Badge variant="muted">{t("controller.icd.lit_supported")}</Badge>{/if}
      {#if icd.awake}<Badge variant="success">{t("controller.icd.awake")}</Badge>{/if}
      {#if icd.available === false}<Badge variant="warning">{t("controller.icd.unavailable")}</Badge>{/if}
    </div>
    <dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.icd.next_check_in")}</dt><dd>{icd.next_check_in ? formatDate(t, icd.next_check_in) : "–"}</dd>
      <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.icd.last_check_in")}</dt><dd>{icd.last_check_in ? formatDate(t, icd.last_check_in) : "–"}</dd>
    </dl>
    <div class="mt-3 flex flex-wrap gap-2">
      {#if icd.registered}
        <Button variant="outline" disabled={busy} onclick={() => void unregister(false)}>{t("controller.icd.unregister")}</Button>
        <Button variant="outline-destructive" disabled={busy} onclick={() => void unregister(true)}>{t("controller.icd.forget")}</Button>
      {:else}
        <Button disabled={busy} onclick={() => void register()}>{t("controller.icd.register")}</Button>
      {/if}
    </div>
  </Card>
{/if}

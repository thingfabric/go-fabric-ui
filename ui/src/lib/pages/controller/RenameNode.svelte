<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matterjs-server, Copyright 2025-2026 Open Home Foundation, Apache-2.0. -->

<!-- The rename dialog of a controller node (issue #115): the node's
     current label, at most 32 bytes, trimmed, written to the device as
     BasicInformation.NodeLabel through the attribute write — the label
     every controller reads as the node's name. A refused write stays in
     the dialog as an error. The steps follow matterjs-server's node label dialog
     (packages/dashboard/src/components/dialogs/node-label-dialog/node-label-dialog.ts:34-94
     at 8ceddf9a): it opens with the node's label, takes one save at a time and closes after
     the write; a refused write shows there as an alert of its own. -->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { useFabricUI } from "../../context";
  import { sendAwake, wakeSubject } from "./wake-subject";
  import { problemText } from "../problem";
  import type { ControllerNodeSummary } from "../../api/client";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import Input from "../../kit/Input.svelte";
  import { controllerNodeScope } from "../../unsaved.svelte";
  import { nodeName } from "./format";
  import { labelDraft, NODE_LABEL_MAX_BYTES, NodeLabelWriteError, nodeLabelTooLong, writeNodeLabel } from "./node-label";

  type Props = {
    node: Pick<ControllerNodeSummary, "node_id_hex" | "node_label" | "product_name">;
    /** After a successful write, with the label and the node it was written to: the form may be another node's by then. */
    onDone: (label: string, nodeIdHex: string) => void;
    onCancel: () => void;
    /** The page the dialog stands on, for the unsaved label; the node's own by default. */
    scope?: string;
  };
  let { node, onDone, onCancel, scope = controllerNodeScope(node.node_id_hex) }: Props = $props();

  const { t, toast, unsaved, wake } = useFabricUI();

  // svelte-ignore state_referenced_locally
  const typed = labelDraft(unsaved, t, scope, node);
  let saving = $state(false);
  let refusal = $state<string | null>(null);
  let field = $state<HTMLElement | null>(null);

  const tooLong = $derived(nodeLabelTooLong(typed.value.label));

  onMount(() => {
    void tick().then(() => {
      field?.querySelector("input")?.focus();
      field?.scrollIntoView?.({ block: "nearest" });
    });
  });

  function cancel() {
    typed.clear();
    onCancel();
  }

  async function save() {
    if (tooLong || saving) return;
    saving = true;
    refusal = null;
    // The page may show another node by the time it is sent.
    const id = node.node_id_hex;
    try {
      const label = typed.value.label;
      // Another name may have been typed since.
      const settle = () => {
        if (typed.value.label === label) typed.clear();
      };
      const { answer: written, waited } = await sendAwake(wake, { ...wakeSubject(t, "write", node), what: t("controller.rename.action") }, (c, op) => writeNodeLabel(c, id, label, op), settle);
      if (!waited) toast.success(t("controller.rename.saved"));
      onDone(written, id);
    } catch (err) {
      if (!wake.told(err)) refusal = err instanceof NodeLabelWriteError ? t("controller.rename.write_status", { status: err.message }) : problemText(t, err);
    } finally {
      saving = false;
    }
  }
</script>

<Card class="p-4">
  <div role="group" aria-label={t("controller.rename.title", { name: nodeName(node) })} class="space-y-3" data-testid="rename-dialog" bind:this={field}>
    <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.rename.title", { name: nodeName(node) })}</h3>
    <form
      class="space-y-2"
      onsubmit={(ev) => {
        ev.preventDefault();
        void save();
      }}
    >
      <label class="block space-y-1">
        <span class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.rename.label")}</span>
        <Input bind:value={typed.value.label} maxlength={NODE_LABEL_MAX_BYTES} autocomplete="off" disabled={saving} data-testid="rename-label" />
      </label>
      {#if tooLong}
        <p class="text-xs text-[var(--fui-error-text)]" data-testid="rename-too-long">{t("controller.rename.too_long", { max: NODE_LABEL_MAX_BYTES })}</p>
      {:else}
        <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.rename.hint", { max: NODE_LABEL_MAX_BYTES })}</p>
      {/if}
      {#if refusal}
        <p class="text-sm text-[var(--fui-error-text)]" role="alert" data-testid="rename-refusal">{t("controller.rename.failed", { error: refusal })}</p>
      {/if}
      <div class="flex flex-wrap gap-2">
        <Button type="submit" disabled={saving || tooLong} data-testid="rename-save">{saving ? t("common.saving") : t("common.save")}</Button>
        <Button type="button" variant="outline" disabled={saving} onclick={cancel}>{t("common.cancel")}</Button>
      </div>
    </form>
  </div>
</Card>

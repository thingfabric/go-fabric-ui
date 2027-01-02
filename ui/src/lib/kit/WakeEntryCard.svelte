<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- One request of WakeNotice. The button that had the focus goes with the
     state it belongs to; the focus then goes to the next state's. -->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { useFabricUI } from "../context";
  import type { WakeCancel, WakeEntry } from "../wake.svelte";
  import Button from "./Button.svelte";
  import Card from "./Card.svelte";
  import { durationText } from "./dates";
  import Spinner from "./Spinner.svelte";

  /** onDismissed: the card goes; before had the focus when the offer came. */
  let { entry, onDismissed }: { entry: WakeEntry; onDismissed: (before: Element | null) => void } = $props();
  const { t, controller } = useFabricUI();

  let frame = $state<HTMLElement | null>(null);
  let cancelling = $state(false);
  // What the last cancel was answered with.
  let answer = $state<WakeCancel | null>(null);
  // It may have been sent without a word reaching this page.
  const unsure = $derived(answer === "unknown" || controller.live.state === "lost");

  const what = $derived(entry.subject.what.replace(/\s+/g, " ").trim());
  const device = $derived(entry.subject.nodeName?.trim() || `0x${entry.subject.node}`);

  const TYPING = "input:not([disabled]), textarea:not([disabled]), select:not([disabled])";
  let before: Element | null = null;
  onMount(() => {
    // The button that asked may be far below.
    if (!entry.own) return;
    frame?.scrollIntoView?.({ block: "nearest" });
    // The frame, not a button: an Enter still on its way sends nothing.
    if (entry.state !== "offered") return;
    before = document.activeElement;
    // A dialog keeps the focus: it has the keys.
    if (!before?.matches(TYPING) && !document.querySelector('[aria-modal="true"]')) frame?.focus({ preventScroll: true });
  });

  let shown = untrack(() => entry.state);
  $effect.pre(() => {
    if (entry.state === shown) return;
    shown = entry.state;
    const held = untrack(() => frame);
    if (!held?.contains(document.activeElement)) return;
    void tick().then(() => (held.querySelector<HTMLElement>("[data-next]") ?? held).focus());
  });

  function dismiss() {
    onDismissed(before);
    entry.dismiss();
  }

  async function cancel() {
    if (cancelling) return;
    cancelling = true;
    answer = null;
    answer = await entry.cancel();
    cancelling = false;
  }
</script>

<Card class="mb-3 p-3">
  <div bind:this={frame} class="flex flex-wrap items-center gap-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ha-primary-color)]" role="group" aria-label={`${what}, ${device}`} tabindex="-1" data-wake={entry.id} data-testid="wake-entry">
    <div class="min-w-0 flex-1 basis-64">
      <p class="break-words font-medium text-[var(--ha-primary-text-color)]">{what}, {device}</p>
      {#if entry.state === "offered"}
        <p class="text-[var(--ha-primary-text-color)]">{entry.refusal}</p>
        <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("wake.offer")}</p>
      {:else if entry.state === "waiting"}
        <p class="text-[var(--ha-primary-text-color)]"><Spinner size={16} /> {t(unsure ? "wake.waiting_unsure" : "wake.waiting")}</p>
        {#if answer === "unknown"}<p class="text-[var(--fui-error-text)]">{t("wake.cancel_unknown")}</p>{/if}
        {#if entry.left !== null}
          <!-- Not read out every second. -->
          <p class="text-xs text-[var(--ha-secondary-text-color)] tabular-nums" aria-live="off" data-testid="wake-left">{t("wake.left", { time: durationText(t, entry.left) })}</p>
        {/if}
      {:else if entry.state === "sent"}
        <p class="text-[var(--ha-primary-text-color)]"><Spinner size={16} /> {t(answer === "already_sent" ? "wake.already_sent" : "wake.sent")}</p>
      {:else if entry.outcome}
        <p class={entry.outcome.ok ? "text-[var(--ha-primary-text-color)]" : "text-[var(--fui-error-text)]"}>{entry.outcome.text}</p>
      {/if}
    </div>
    {#if entry.state === "offered"}
      <Button size="sm" onclick={() => entry.wait()}>{t("wake.send")}</Button>
      <Button size="sm" variant="outline" onclick={dismiss}>{t("wake.dont_send")}</Button>
    {:else if entry.state === "waiting"}
      <!-- Not disabled while it cancels: that would drop the focus. -->
      <Button size="sm" variant="outline" data-next aria-disabled={cancelling} onclick={() => void cancel()}>{t("common.cancel")}</Button>
    {:else if entry.state === "ended"}
      <Button size="sm" variant="outline" data-next onclick={dismiss}>{t("common.close")}</Button>
    {/if}
  </div>
</Card>

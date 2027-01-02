<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<script lang="ts">
  import { typedMatches, type ConfirmOptions } from "../lib/context";
  import Button from "../lib/kit/Button.svelte";
  import Input from "../lib/kit/Input.svelte";
  import { trapFocus } from "./focus-trap";
  import { GUARD_MS } from "./confirm.svelte";

  let {
    current,
    answer,
    cancelLabel,
    confirmLabel,
  }: { current: ConfirmOptions | null; answer: (ok: boolean | string) => void; cancelLabel: string; confirmLabel: string } = $props();

  // The confirm button is armed GUARD_MS after a question is shown: the
  // second click of a double click does not answer the next step of a
  // two-step confirmation, and an automated click waits.
  let armed = $state(false);
  let typed = $state("");
  $effect(() => {
    if (!current) return;
    armed = false;
    typed = "";
    const timer = setTimeout(() => (armed = true), GUARD_MS);
    return () => clearTimeout(timer);
  });
  const ready = $derived(armed && (!current?.typed || typedMatches(current.typed.text, typed)));
  function confirm() {
    if (ready) answer(current?.typed ? typed : true);
  }
</script>

{#if current}
  {#key current.typed}
  <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="presentation">
    <div
      class="w-full max-w-md rounded-[var(--ha-radius-card)] bg-[var(--ha-card-background-color)] p-6 shadow-[var(--ha-elevation-modal)]"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="fui-confirm-title"
      tabindex="-1"
      {@attach (node) => trapFocus(node, () => answer(false))}
    >
      <h2 id="fui-confirm-title" class="text-base font-semibold text-[var(--ha-primary-text-color)]">{current.title}</h2>
      {#if current.body}
        <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{current.body}</p>
      {/if}
      {#if current.typed}
        <form
          class="mt-4"
          onsubmit={(e) => {
            e.preventDefault();
            confirm();
          }}
        >
          <label class="block text-sm font-medium text-[var(--ha-primary-text-color)]" for="fui-confirm-typed">{current.typed.label}</label>
          <Input id="fui-confirm-typed" class="mt-1" autocomplete="off" autocapitalize="off" spellcheck={false} data-autofocus bind:value={typed} />
        </form>
      {/if}
      <div class="mt-6 flex justify-end gap-2">
        <!-- The focus starts on Cancel, or on the field: Enter on a destructive question does not confirm it. -->
        <Button variant="outline" data-autofocus={current.typed ? undefined : true} onclick={() => answer(false)}>{current.cancelLabel ?? cancelLabel}</Button>
        <Button variant={current.destructive ? "destructive" : "default"} disabled={!ready} onclick={confirm}>
          {current.confirmLabel ?? confirmLabel}
        </Button>
      </div>
    </div>
  </div>
  {/key}
{/if}

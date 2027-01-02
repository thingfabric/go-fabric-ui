<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Sharing the node with another system: a commissioning window on it, the
     codes, the QR code (renderQrSvg) and the time left; closing it. The
     passcode is never stored; codes that came after the page was left are
     on its next visit. The codes leave the
     page when the window's time is up, and Close is offered also when the
     page does not know of an open window (one opened before the tab was
     left, or elsewhere): there is no route that reads the window. -->
<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { useFabricUI } from "../../../context";
  import { sendAwake, wakeSubject } from "../wake-subject";
  import { problemText } from "../../problem";
  import { windowCodesOf } from "./window-codes";
  import { qrSvgOrNull } from "../../../qr";
  import type { NodeWindow } from "../../../api/client";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import Select from "../../../kit/Select.svelte";

  let { nodeId: shown }: { nodeId: string } = $props();
  // What this tab asks for goes to its own node, also once the page shows another.
  const nodeId = untrack(() => shown);
  const { t, toast, controller, wake } = useFabricUI();

  let win = $state<NodeWindow | null>(null);
  let timeout = $state("900");
  let busy = $state(false);
  // Seconds until the open window's timeout, counted on this page.
  let left = $state(0);
  let expired = $state(false);
  let timer: ReturnType<typeof setInterval> | undefined;

  function stopTimer() {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  }
  let gone = false;
  onDestroy(() => {
    gone = true;
    stopTimer();
  });

  function startTimer(until: number) {
    stopTimer();
    const count = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
    left = count();
    timer = setInterval(() => {
      left = count();
      if (left === 0) {
        stopTimer();
        win = null;
        expired = true;
      }
    }, 1000);
  }

  const options = $derived(["180", "300", "600", "900"].map((s) => ({ value: s, label: t("controller.window.minutes", { minutes: Number(s) / 60 }) })));
  const qrSvg = $derived(qrSvgOrNull(win?.qr_code));

  // What opened after an earlier visit.
  const codes = windowCodesOf(controller);
  const late = codes.take(nodeId);
  if (late) {
    win = late.win;
    startTimer(late.until);
  }

  async function open() {
    busy = true;
    try {
      const { answer: opened } = await sendAwake(wake, wakeSubject(t, "window_open", nodeId), (c, op) => c.openNodeWindow(nodeId, Number(timeout), op));
      if (gone) return codes.keep(nodeId, opened);
      win = opened;
      expired = false;
      startTimer(Date.now() + opened.timeout_seconds * 1000);
    } catch (err) {
      if (!wake.told(err)) toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function close() {
    busy = true;
    try {
      const { waited } = await sendAwake(wake, wakeSubject(t, "window_close", nodeId), (c, op) => c.closeNodeWindow(nodeId, op));
      codes.take(nodeId);
      stopTimer();
      win = null;
      if (!waited) toast.success(t("controller.window.closed"));
    } catch (err) {
      if (!wake.told(err)) toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function copy(v: string) {
    try {
      await navigator.clipboard.writeText(v);
      toast.success(t("node.pair.copied"));
    } catch {
      toast.error(t("node.pair.copy_failed"));
    }
  }
</script>

<Card class="p-4">
  <h3 class="font-medium text-[var(--ha-primary-text-color)]">{t("controller.window.title")}</h3>
  <p class="mb-2 text-xs text-[var(--ha-secondary-text-color)]" data-testid="window-subtitle">{t("controller.window.subtitle")}</p>
  <p class="mb-3 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.window.hint")}</p>
  <p class="mb-3 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.window.again")}</p>
  {#if !win}
    {#if expired}
      <p class="mb-3 text-sm text-[var(--ha-secondary-text-color)]" role="status">{t("controller.window.expired")}</p>
    {/if}
    <div class="flex flex-wrap items-center gap-2">
      <Select class="w-auto" ariaLabel={t("controller.window.timeout")} value={timeout} onValueChange={(v) => (timeout = v as typeof timeout)} {options} />
      <Button disabled={busy} onclick={() => void open()}>{t("controller.window.open")}</Button>
      <Button variant="outline-destructive" disabled={busy} onclick={() => void close()}>{t("controller.window.close")}</Button>
    </div>
    <p class="mt-2 text-xs text-[var(--ha-secondary-text-color)]">{t("controller.window.close_hint")}</p>
  {:else}
    <div class="flex flex-wrap gap-6" data-testid="node-window">
      {#if qrSvg}
        <div class="w-48">{@html qrSvg}</div>
      {/if}
      <dl class="grid grid-cols-[auto_1fr] content-start gap-x-4 gap-y-1 text-sm">
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.window.manual_code")}</dt>
        <dd class="font-mono">{win.manual_code} <Button size="sm" variant="ghost" onclick={() => void copy(win!.manual_code)}>{t("common.copy")}</Button></dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.window.qr_code")}</dt>
        <dd class="font-mono text-xs">{win.qr_code}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.window.discriminator")}</dt>
        <dd>{win.discriminator}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.window.left")}</dt>
        <dd data-testid="window-left">{t("controller.window.seconds", { seconds: left })}</dd>
      </dl>
    </div>
    <Button class="mt-4" variant="outline-destructive" disabled={busy} onclick={() => void close()}>{t("controller.window.close")}</Button>
  {/if}
</Card>

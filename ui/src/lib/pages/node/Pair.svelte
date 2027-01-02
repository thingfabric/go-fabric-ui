<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Pairing: open a commissioning window, show its QR code, manual code and
     countdown, close it, and report the controller that paired. Ported from
     openccu-loom assets/ui/src/routes/matter/MatterPair.svelte:1-279 at
     b40b289a; the host-readiness gate becomes the node's own "no endpoint
     exposed yet" hint, and the colours are the theme tokens. Below the
     flow, the ecosystems' pairing hints (EcosystemHints, 0.5.0). Without
     admin rights the page reads no codes (GET /pairing is admin-only),
     shows none an administrator read before (the store drops them) and
     shows the window's state from the status. A window opened elsewhere
     while the pairing answers the configured codes shows them with a
     notice that they may not open it. A node
     the host has not started yet (state pending, contract 0.23.0) offers
     no window, no codes and no hints, only the host's reason; the form
     follows once a status says running. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import { windowSecondsLeft } from "../../countdown";
  import { qrSvgOrNull } from "../../qr";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import Select from "../../kit/Select.svelte";
  import EcosystemHints from "./EcosystemHints.svelte";

  const { t, toast, node } = useFabricUI();

  let hydrateLoading = $state(true);
  let hydrateError = $state<string | null>(null);
  let opening = $state(false);
  let closing = $state(false);
  // The last close left a window open: on a node without a fabric
  // go-fabric reopens the node's own window on its configured codes.
  let ownWindowBack = $state(false);
  let selectedDuration = $state(300);

  // A refresh, a tab switch or a window opened elsewhere shows the codes
  // and the countdown instead of the empty form.
  onMount(async () => {
    try {
      await node.hydrateCommissioning();
    } catch (err) {
      hydrateError = problemText(t, err);
    } finally {
      hydrateLoading = false;
    }
  });

  // $derived, not a const: the labels follow a live locale switch.
  const durationOptions = $derived([
    { label: `5 ${t("node.pair.minutes")}`, value: "300" },
    { label: `10 ${t("node.pair.minutes")}`, value: "600" },
    { label: `15 ${t("node.pair.minutes")}`, value: "900" },
  ]);

  const phase = $derived(node.commissioning.phase);
  const win = $derived(node.commissioning.window);
  const remaining = $derived(node.commissioning.remaining);
  const addedLabel = $derived(node.commissioning.addedFabricLabel);
  const foreignWindow = $derived(node.commissioning.foreignWindow);
  const isAdmin = $derived(node.isAdmin);
  // The codes are an administrator's: without the right the page shows the
  // window from the status, whatever the flow holds.
  const viewer = $derived(node.adminDenied || (phase === "idle" && !isAdmin));
  // Without admin rights: the window the status names, and what is left of it.
  const viewerWindowOpen = $derived(node.status?.enabled === true && node.status.commissioning_window_open);
  // A clock for it: Date.now() alone is not tracked, and the number would
  // stand still between two status reads. It ticks only while such a
  // window is shown.
  let now = $state(Date.now());
  $effect(() => {
    if (!viewerWindowOpen || !viewer) return;
    now = Date.now();
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });
  const viewerLeft = $derived(windowSecondsLeft(node.status, node.statusAt, now));

  // Opening a window on a node controllers already hold adds a controller;
  // the card says which of the two the operator is doing.
  const fabricCount = $derived(node.status?.fabric_count ?? 0);
  const alreadyPaired = $derived(fabricCount > 0);
  // A node the host has not started yet: no window, no codes (0.23.0).
  const pending = $derived(node.status?.state === "pending");
  const noEndpoint = $derived(node.status !== null && node.status.enabled && node.status.endpoint_count === 0);

  // The clipboard API is unavailable on a page served over plain HTTP (an
  // Ingress, a bare LAN address), so a refusal has to surface.
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("node.pair.copied"));
    } catch {
      toast.error(t("node.pair.copy_failed"));
    }
  }

  async function openWindow() {
    opening = true;
    ownWindowBack = false;
    try {
      await node.openWindow(selectedDuration);
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      opening = false;
    }
  }

  // After the close the page shows what the node reports, not a bare
  // "closed": the window that is open again with its codes, or that none
  // is.
  async function closeWindow() {
    closing = true;
    ownWindowBack = false;
    try {
      await node.closeWindow();
    } catch (err) {
      toast.error(problemText(t, err));
      closing = false;
      return;
    }
    try {
      await node.hydrateCommissioning();
    } catch {
      // The status (read first) still says whether a window is open.
    }
    if (node.status?.commissioning_window_open) ownWindowBack = true;
    else toast.info(t("node.commissioning.closed"));
    closing = false;
  }

  const RING_R = 54;
  const RING_C = 2 * Math.PI * RING_R;
  const ringOffset = $derived(!remaining || !win || !win.duration_seconds ? 0 : RING_C * (1 - remaining / win.duration_seconds));
  const qrSvg = $derived(qrSvgOrNull(win?.qr_code));
</script>

<div class="max-w-lg">
  {#if ownWindowBack && phase !== "success" && node.status?.commissioning_window_open}
    <p class="mb-4 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="status" data-testid="pair-own-window">
      {t("node.pair.own_window_back")}
    </p>
  {/if}
  {#if hydrateLoading}
    <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("node.pair.loading")}</p>
  {:else if pending && phase === "idle"}
    <Card class="p-6" data-testid="pair-pending">
      <p class="text-sm font-medium text-[var(--ha-primary-text-color)]">{t("node.pair.pending")}</p>
      {#if node.status?.pending_reason}
        <p class="mt-1 text-sm text-[var(--ha-secondary-text-color)]">{node.status.pending_reason}</p>
      {/if}
    </Card>
  {:else if hydrateError}
    <p class="text-sm text-[var(--fui-error-text)]">{t("node.pair.load_error")}</p>
  {:else if viewer}
    <Card class="p-6" data-testid="pair-viewer">
      {#if viewerWindowOpen}
        <p class="mb-2 text-sm font-medium text-[var(--ha-primary-text-color)]">
          {viewerLeft !== null && viewerLeft > 0 ? t("node.pair.window_open_left", { left: t("common.seconds_short", { n: viewerLeft }) }) : t("node.pair.window_open_now")}
        </p>
      {/if}
      <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("node.pair.admin_required")}</p>
    </Card>
  {:else if phase === "idle"}
    <Card class="p-6">
      <h2 class="text-base font-semibold text-[var(--ha-primary-text-color)]">{alreadyPaired ? t("node.pair.title_share") : t("node.pair.title")}</h2>
      <p class="mb-4 text-xs text-[var(--ha-secondary-text-color)]" data-testid="pair-subtitle">{t("node.pair.subtitle")}</p>
      {#if alreadyPaired}
        <p class="mb-4 text-sm text-[var(--ha-secondary-text-color)]">{t("node.pair.already_paired", { count: fabricCount })}</p>
      {/if}
      {#if noEndpoint}
        <p class="mb-4 text-sm font-medium text-[var(--ha-secondary-text-color)]">{t("node.pair.waiting")}</p>
      {/if}
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <Select
          class="w-auto"
          value={String(selectedDuration)}
          onValueChange={(v) => (selectedDuration = Number(v))}
          ariaLabel={t("node.pair.window_open_duration")}
          options={durationOptions}
        />
        <Button class="w-full sm:w-auto" disabled={opening} onclick={() => void openWindow()}>
          {opening ? t("common.saving") : alreadyPaired ? t("node.pair.add_controller") : t("node.pair.window_open")}
        </Button>
      </div>
      <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("node.pair.qr_caption")}</p>
    </Card>
  {:else if phase === "open" && win}
    <Card class="p-6">
      <h2 class="mb-4 text-base font-semibold text-[var(--ha-primary-text-color)]">{t("node.pair.qr_caption")}</h2>
      {#if foreignWindow}
        <p class="mb-4 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="note" data-testid="pair-foreign">
          {t("node.pair.foreign_window")}
        </p>
      {/if}
      <div class="flex flex-col items-center gap-4">
        {#if remaining !== null}
          <div class="relative flex items-center justify-center">
            <svg width="120" height="120" viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r={RING_R} fill="none" stroke="var(--ha-divider-color)" stroke-width="8" />
              <circle
                cx="60"
                cy="60"
                r={RING_R}
                fill="none"
                stroke="var(--ha-primary-color)"
                stroke-width="8"
                stroke-dasharray={RING_C}
                stroke-dashoffset={ringOffset}
                stroke-linecap="round"
                transform="rotate(-90 60 60)"
                style:transition="stroke-dashoffset 1s linear"
              />
            </svg>
            <span class="absolute text-xl font-semibold text-[var(--ha-primary-text-color)]">{t("common.seconds_short", { n: remaining })}</span>
          </div>
        {/if}
        {#if qrSvg}
          <div class="max-w-full rounded border border-[var(--ha-divider-color)] p-2" aria-label={t("node.pair.qr_caption")} data-testid="pair-qr">
            <!-- The SVG is built locally from the payload; nothing user-supplied is injected. -->
            <div class="h-auto max-w-full">{@html qrSvg}</div>
          </div>
        {/if}
        <div class="text-center">
          <p class="mb-1 text-xs text-[var(--ha-secondary-text-color)]">{t("node.pair.manual_code")}</p>
          <div class="flex items-center justify-center gap-2">
            <p class="overflow-x-auto whitespace-nowrap font-mono text-lg font-semibold tracking-widest text-[var(--ha-primary-text-color)]">
              {win.manual_code}
            </p>
            <Button variant="ghost" size="sm" aria-label={t("node.pair.copy_manual_code")} onclick={() => void copy(win.manual_code)}>
              {t("common.copy")}
            </Button>
          </div>
        </div>
        <details class="w-full">
          <summary class="cursor-pointer text-xs text-[var(--ha-secondary-text-color)]">{t("node.pair.qr_payload")}</summary>
          <div class="mt-1 flex items-start gap-2">
            <p class="break-all font-mono text-xs text-[var(--ha-secondary-text-color)]">{win.qr_code}</p>
            <Button variant="ghost" size="sm" aria-label={t("node.pair.copy_qr_payload")} onclick={() => void copy(win.qr_code)}>
              {t("common.copy")}
            </Button>
          </div>
        </details>
        <Button variant="outline" size="sm" disabled={closing} onclick={() => void closeWindow()}>
          {closing ? t("common.saving") : alreadyPaired && !foreignWindow ? t("node.pair.stop_sharing") : t("node.pair.close_window")}
        </Button>
      </div>
    </Card>
  {:else if phase === "success"}
    <Card class="p-6 text-center">
      <div class="mb-3 text-4xl text-[var(--ha-success-color)]" aria-hidden="true">✓</div>
      <h2 class="mb-2 text-base font-semibold text-[var(--ha-primary-text-color)]">{t("node.pair.success")}</h2>
      {#if addedLabel}
        <p class="mb-4 text-sm text-[var(--ha-secondary-text-color)]">{addedLabel}</p>
      {/if}
      <Button onclick={() => node.resetCommissioning()}>{t("common.close")}</Button>
    </Card>
  {/if}
  {#if !hydrateLoading && !pending}
    <!-- A pending node has no compatibility to read (503 node_pending). -->
    <EcosystemHints />
  {/if}
</div>

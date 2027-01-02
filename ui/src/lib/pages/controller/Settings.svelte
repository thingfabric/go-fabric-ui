<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The controller's settings: its fabric label, the stored Wi-Fi and
     Thread credentials (names only; a secret is entered once and never
     shown again; a Thread dataset with its channel, ids and timestamp, or as
     damaged, and the server's doubt about one just stored, contract 0.28.0) and the controller's identity. -->
<script lang="ts">
  import DeniedState from "../../kit/DeniedState.svelte";
  import { onMount } from "svelte";
  import { useFabricUI } from "../../context";
  import { problemText } from "../problem";
  import { FABRIC_LABEL_MAX_BYTES, utf8Length, type Credential, type CredentialRequest, type ThreadDatasetIdentity } from "../../api/client";
  import type { DataColumn } from "../../kit/data-table";
  import Badge from "../../kit/Badge.svelte";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";
  import DataTable from "../../kit/DataTable.svelte";
  import ErrorState from "../../kit/ErrorState.svelte";
  import Input from "../../kit/Input.svelte";
  import Select from "../../kit/Select.svelte";
  import { withId } from "../../kit/utils";
  import { draft } from "../../unsaved.svelte";
  import { vendorLabel } from "./format";
  import { named } from "../../i18n";

  const { t, toast, confirm, client, controller, unsaved } = useFabricUI();

  // null until it is edited: the field shows the status's label until then.
  const fabric = draft(unsaved, {
    scope: "controller/settings",
    key: "label",
    initial: () => ({ label: null as string | null }),
    changed: (v) => v.label !== null && v.label.trim() !== controller.status?.label,
    name: () => t("unsaved.name.label"),
  });
  const typed = $derived(fabric.value.label);
  const added = draft(unsaved, {
    scope: "controller/settings",
    key: "credential",
    initial: () => ({ kind: "wifi" as Credential["kind"], id: "", ssid: "", secret: "" }),
    changed: (v) => v.id.trim() !== "" || v.ssid.trim() !== "" || v.secret !== "",
    name: () => t("unsaved.name.credential"),
  });
  let busy = $state(false);
  // The server's doubt about the dataset stored last; it stays until the next one.
  let warning = $state<string | null>(null);

  onMount(async () => {
    await controller.loadStatus();
    // Without admin rights the status's members are empty (0.10.0): nothing to read further.
    if (!controller.isAdmin) return;
    if (controller.status?.capabilities.credentials) void controller.loadCredentials();
  });

  const label = $derived(typed ?? controller.status?.label ?? "");
  const labelKnown = $derived(typed !== null || controller.status !== null);

  // The label is at most 32 bytes of UTF-8: a longer one is refused here.
  const labelTooLong = $derived(utf8Length(label.trim()) > FABRIC_LABEL_MAX_BYTES);

  async function saveLabel() {
    if (labelTooLong) {
      toast.error(t("controller.settings.label_too_long", { max: FABRIC_LABEL_MAX_BYTES }));
      return;
    }
    busy = true;
    const sent = label;
    try {
      await client.setFabricLabel(sent.trim());
      toast.success(t("controller.settings.label_saved"));
      await controller.loadStatus();
      if (fabric.value.label === sent && controller.status?.label === sent.trim()) fabric.clear();
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function addCredential() {
    const { kind, id, ssid, secret } = added.value;
    const req: CredentialRequest = { kind, id: id.trim() };
    if (kind === "wifi") {
      req.ssid = ssid.trim();
      req.passphrase = secret;
    } else {
      // An operational dataset is TLV bytes: hex digits, two per byte.
      const hex = secret.replace(/\s+/g, "");
      if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) {
        toast.error(t("controller.settings.dataset_invalid"));
        return;
      }
      req.dataset_hex = hex;
    }
    busy = true;
    warning = null;
    try {
      const stored = await client.setCredential(req);
      if (stored?.warning) warning = stored.warning;
      else toast.success(t("controller.settings.credential_saved"));
      // What was typed for the next one meanwhile stays.
      if (added.value.id === id) added.value.id = "";
      if (added.value.ssid === ssid) added.value.ssid = "";
      if (added.value.secret === secret) added.value.secret = "";
      await controller.loadCredentials();
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  async function removeCredential(c: Credential) {
    const ok = await confirm({ title: t("controller.settings.credential_remove"), body: withId(c.name, c.id), destructive: true, confirmLabel: t("common.remove") });
    if (!ok) return;
    try {
      await client.removeCredential(c.kind, c.id);
      await controller.loadCredentials();
    } catch (err) {
      toast.error(problemText(t, err));
    }
  }

  // The timestamp is the number of seconds the dataset holds, as it stands:
  // of two datasets of one network the higher one is the current one.
  const datasetText = (d: ThreadDatasetIdentity) =>
    [
      d.channel !== undefined ? t("controller.credential.channel", { channel: d.channel }) : "",
      d.pan_id ? t("controller.credential.pan_id", { id: d.pan_id }) : "",
      d.ext_pan_id ? t("controller.credential.ext_pan_id", { id: d.ext_pan_id }) : "",
      d.active_timestamp_seconds !== undefined ? t("controller.credential.timestamp_raw", { value: d.active_timestamp_seconds }) : "",
    ]
      .filter(Boolean)
      .join(" · ");

  const kindOptions = $derived([
    { value: "wifi", label: t("controller.credential.kind_wifi") },
    { value: "thread", label: t("controller.credential.kind_thread") },
  ]);

  const columns: DataColumn<Credential>[] = $derived([
    { key: "name", label: t("controller.settings.col_name"), title: true, sortable: true, get: (c) => c.name },
    { key: "kind", label: t("controller.settings.col_kind"), sortable: true, get: (c) => c.kind },
    { key: "id", label: t("controller.settings.col_id"), sortable: true, get: (c) => c.id },
    { key: "action", label: "", align: "right", cellClass: "reflow-actions" },
  ]);

  const s = $derived(controller.status);
</script>

<!-- Without admin rights the routes of this page are refused (0.10.0): a notice, not an error. -->
{#if controller.adminDenied}
  <DeniedState />
{:else}
<div class="space-y-6">
  {#if controller.statusError}
    <ErrorState message={controller.statusError} onRetry={() => void controller.loadStatus()} />
  {/if}
  <Card class="p-4">
    <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.settings.label")}</h3>
    <form class="flex flex-wrap items-center gap-2" onsubmit={(e) => { e.preventDefault(); void saveLabel(); }}>
      <Input class="max-w-xs" value={label} oninput={(e) => (fabric.value.label = e.currentTarget.value)} maxlength={32} aria-label={t("controller.settings.label")} />
      <Button type="submit" disabled={busy || labelTooLong || !labelKnown}>{t("common.save")}</Button>
    </form>
    {#if labelTooLong}
      <p class="mt-1 text-xs text-[var(--fui-error-text)]" data-testid="label-too-long">{t("controller.settings.label_too_long", { max: FABRIC_LABEL_MAX_BYTES })}</p>
    {/if}
    <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("controller.settings.label_hint", { max: FABRIC_LABEL_MAX_BYTES })}</p>
  </Card>

  <Card class="p-4" data-testid="credentials">
    <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.settings.credentials")}</h3>
    {#if s && !s.capabilities.credentials}
      <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.settings.no_store")}</p>
    {:else}
      {#if controller.credentialsError}
        <ErrorState message={controller.credentialsError} onRetry={() => void controller.loadCredentials()} />
      {:else}
        <DataTable rows={controller.credentials} {columns} rowKey={(c) => `${c.kind}:${c.id}`} emptyMessage={t("controller.settings.credentials_empty")}>
          {#snippet cell(c, col)}
            {#if col.key === "name"}
              <span class="block min-w-0 text-left">
              <span class="break-words">{c.name}</span>
              {#if c.dataset?.damaged}
                <span class="mt-1 flex flex-wrap items-center gap-1 text-xs font-normal text-[var(--ha-secondary-text-color)]" data-testid="dataset-damaged"><Badge variant="danger">{t("controller.credential.damaged")}</Badge> {t("controller.credential.damaged_hint")}</span>
              {:else if c.dataset}
                <span class="mt-1 block text-xs font-normal text-[var(--ha-secondary-text-color)]" data-testid="dataset">{datasetText(c.dataset)}</span>
              {/if}
              </span>
            {:else if col.key === "kind"}
              <Badge variant="muted">{named(t, `controller.credential.kind_${c.kind}`, c.kind)}</Badge>
            {:else if col.key === "id"}
              <span class="font-mono text-xs">{c.id}</span>
            {:else if col.key === "action"}
              <Button size="sm" variant="ghost" class="text-[var(--fui-error-text)]" onclick={() => void removeCredential(c)}>{t("common.remove")}</Button>
            {/if}
          {/snippet}
        </DataTable>
      {/if}
      <form class="mt-4 flex flex-wrap items-center gap-2" onsubmit={(e) => { e.preventDefault(); void addCredential(); }}>
        <Select
          class="w-auto"
          ariaLabel={t("controller.settings.col_kind")}
          value={added.value.kind}
          onValueChange={(v) => {
            // A passphrase is never sent as a dataset, nor the other way.
            if (v !== added.value.kind) Object.assign(added.value, { ssid: "", secret: "" });
            added.value.kind = v as Credential["kind"];
          }}
          options={kindOptions}
        />
        <Input class="w-32" bind:value={added.value.id} placeholder={t("controller.settings.col_id")} aria-label={t("controller.settings.col_id")} />
        {#if added.value.kind === "wifi"}
          <Input class="w-40" bind:value={added.value.ssid} placeholder={t("controller.settings.ssid")} aria-label={t("controller.settings.ssid")} />
          <Input class="w-48" type="password" autocomplete="new-password" bind:value={added.value.secret} placeholder={t("controller.settings.passphrase")} aria-label={t("controller.settings.passphrase")} />
        {:else}
          <Input class="w-72 font-mono" type="password" autocomplete="off" bind:value={added.value.secret} placeholder={t("controller.settings.dataset")} aria-label={t("controller.settings.dataset")} />
        {/if}
        <Button type="submit" disabled={busy || !added.value.id.trim()}>{t("controller.settings.credential_add")}</Button>
      </form>
      {#if warning}
        <p class="mt-3 rounded-md border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="credential-warning">{t("controller.credential.stored_warning", { warning })}</p>
      {/if}
      <p class="mt-1 text-xs text-[var(--ha-secondary-text-color)]">{t("controller.settings.write_only")}</p>
    {/if}
  </Card>

  {#if s}
    <Card class="p-4" data-testid="controller-info">
      <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.settings.info")}</h3>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.settings.fabric_id")}</dt><dd class="font-mono">0x{s.fabric_id_hex}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.settings.compressed_fabric_id")}</dt><dd class="font-mono">{s.compressed_fabric_id_hex}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.settings.node_id")}</dt><dd class="font-mono">0x{s.node_id_hex}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.settings.vendor")}</dt><dd>{vendorLabel(s.vendor_name, s.vendor_id)}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.settings.nodes")}</dt><dd>{s.node_count}</dd>
        <dt class="text-[var(--ha-secondary-text-color)]">{t("controller.settings.capabilities")}</dt>
        <dd class="flex flex-wrap gap-1">
          {#each (["ota", "credentials", "ble", "diagnostics", "onboarding_codes", "update_images", "diagnostic_reports", "links", "commission_operations", "local_removal", "wake_operations", "update_withdrawal"] as const).filter((k) => s.capabilities[k]) as k (k)}<Badge variant="muted">{t(`controller.settings.cap.${k}`)}</Badge>{/each}
        </dd>
      </dl>
    </Card>
  {/if}
</div>
{/if}

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- A bridged device's identity from its endpoint's
     BridgedDeviceBasicInformation (contract 0.22.0): serial number, label,
     product name and unique id, each where the endpoint serves it. Written
     for both families (the controller's endpoints and inventory, the
     node's endpoint page); nothing when none is present. -->
<script lang="ts">
  import { cn } from "./utils";
  import { useT } from "../context";

  const t = useT();

  type Identity = { serial_number?: string; node_label?: string; product_name?: string; unique_id?: string };
  let { identity, class: className }: { identity: Identity; class?: string } = $props();

  const rows = $derived(
    (
      [
        ["kit.bridged.serial_number", identity.serial_number, "serial"],
        ["kit.bridged.node_label", identity.node_label, "label"],
        ["kit.bridged.product_name", identity.product_name, "product"],
        ["kit.bridged.unique_id", identity.unique_id, "unique-id"],
      ] as const
    ).filter(([, v]) => v !== undefined && v !== ""),
  );
</script>

{#if rows.length > 0}
  <dl class={cn("grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs", className)} data-testid="bridged-identity">
    {#each rows as [key, value, id], i (i)}
      <dt class="text-[var(--ha-secondary-text-color)]">{t(key)}</dt>
      <dd class="font-mono break-all text-[var(--ha-primary-text-color)]" data-testid={`bridged-${id}`}>{value}</dd>
    {/each}
  </dl>
{/if}

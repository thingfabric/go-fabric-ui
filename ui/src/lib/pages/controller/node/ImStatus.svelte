<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- A status a node answered with: success, or the refusal by name where
     the Interaction Model has one, with its code. -->
<script lang="ts">
  import { useT } from "../../../context";
  import Badge from "../../../kit/Badge.svelte";
  import { IM_STATUS, imStatusName, statusHex } from "../../../kit/im-status";

  let { status }: { status: number } = $props();
  const t = useT();
</script>

{#if status === 0}
  <Badge variant="success">{t("controller.commands.success")}</Badge>
{:else}
  <Badge variant="danger" title={`${imStatusName(status) ?? ""} (${statusHex(status)})`}>
    {IM_STATUS[status] ? t(`inventory.status.${IM_STATUS[status]}`) : t("controller.commands.refused")}
  </Badge>
  <span class="font-mono text-xs">{statusHex(status)}</span>
{/if}

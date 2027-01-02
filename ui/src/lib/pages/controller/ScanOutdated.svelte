<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- What stands where the scan would be when its code is gone from the server (scan-chunk.ts). -->
<script lang="ts">
  import { useFabricUI } from "../../context";
  import Button from "../../kit/Button.svelte";

  const ui = useFabricUI();
  const { t } = ui;
</script>

<div class="flex w-full flex-wrap items-center gap-2 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="scan-outdated">
  <span class="min-w-0 flex-1">{t("controller.commission.scan_outdated")}</span>
  <Button type="button" variant="outline" size="sm" onclick={() => void ui.reload()}>{t("version.reload")}</Button>
</div>

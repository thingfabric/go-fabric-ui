<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The host's secrets (Status.host_secrets, contract 0.17.0, issue 100):
     values an administrator needs and nobody else may read, such as an API
     token the host created. The server sends them to an admin only; the
     page keeps each value hidden until its toggle reveals it, and copies
     it as is. Nothing when the host reports none. -->
<script lang="ts">
  import { useFabricUI } from "../../context";
  import type { HostSecret } from "../../api/client";
  import Button from "../../kit/Button.svelte";
  import Card from "../../kit/Card.svelte";

  type Props = { secrets: HostSecret[] };
  let { secrets }: Props = $props();

  const { t, toast } = useFabricUI();
  let revealed = $state<Record<number, boolean>>({});

  // The clipboard API is unavailable on a page served over plain HTTP (an
  // Ingress, a bare LAN address), so a refusal has to surface.
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("node.secrets.copied"));
    } catch {
      toast.error(t("node.secrets.copy_failed"));
    }
  }
</script>

{#if secrets.length > 0}
  <Card class="mb-4 p-4" data-testid="host-secrets">
    <h3 class="mb-1 font-medium text-[var(--ha-primary-text-color)]">{t("node.secrets.title")}</h3>
    <p class="mb-3 text-xs text-[var(--ha-secondary-text-color)]">{t("node.secrets.note")}</p>
    <ul class="space-y-3">
      {#each secrets as s, i (i)}
        <li class="text-sm" data-testid="host-secret">
          <div class="font-medium text-[var(--ha-primary-text-color)]">{s.label}</div>
          {#if s.hint}<div class="text-xs text-[var(--ha-secondary-text-color)]">{s.hint}</div>{/if}
          <div class="mt-1 flex flex-wrap items-center gap-2">
            {#if revealed[i]}
              <code class="break-all rounded bg-[var(--ha-secondary-background-color)] px-2 py-1 font-mono text-xs text-[var(--ha-primary-text-color)]" data-testid="host-secret-value">{s.value}</code>
            {:else}
              <span class="font-mono text-xs tracking-widest text-[var(--ha-secondary-text-color)]" aria-label={t("node.secrets.hidden")} data-testid="host-secret-hidden">••••••••••••</span>
            {/if}
            <Button
              variant="ghost"
              size="sm"
              aria-label={t(revealed[i] ? "node.secrets.hide_label" : "node.secrets.show_label", { label: s.label })}
              aria-pressed={revealed[i] ? "true" : "false"}
              onclick={() => (revealed[i] = !revealed[i])}
            >
              {t(revealed[i] ? "node.secrets.hide" : "node.secrets.show")}
            </Button>
            <Button variant="ghost" size="sm" aria-label={t("node.secrets.copy_label", { label: s.label })} onclick={() => void copy(s.value)}>
              {t("common.copy")}
            </Button>
          </div>
        </li>
      {/each}
    </ul>
  </Card>
{/if}

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The shell's login form for the host's admin secret (contract 0.18.0,
     Options.AdminSecret): shown in place of the pages while the server
     takes the secret and the page holds none, or after the server refused
     the one it held. onLogin resolves true when the server accepted the
     entry; false keeps the form with its notice: a wrong secret, or too
     many wrong ones from this address (429, the host's throttle). -->
<script lang="ts">
  import { useFabricUI } from "../lib/context";
  import Button from "../lib/kit/Button.svelte";
  import Card from "../lib/kit/Card.svelte";
  import Input from "../lib/kit/Input.svelte";

  import type { AdminSecretNeed } from "../lib/api/client";

  let { need, onLogin }: { need: AdminSecretNeed; onLogin: (secret: string) => Promise<boolean> } = $props();

  const { t } = useFabricUI();

  let secret = $state("");
  let busy = $state(false);
  const valid = $derived(secret.trim() !== "");

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    busy = true;
    try {
      if (!(await onLogin(secret.trim()))) secret = "";
    } finally {
      busy = false;
    }
  }
</script>

<Card class="mx-auto mt-6 max-w-md p-6" data-testid="admin-login">
  <form onsubmit={submit}>
    <h2 class="text-base font-semibold text-[var(--ha-primary-text-color)]">{t("shell.login.title")}</h2>
    <p class="mt-2 text-sm text-[var(--ha-secondary-text-color)]">{t("shell.login.intro")}</p>
    <label class="mt-4 block text-sm font-medium text-[var(--ha-primary-text-color)]" for="fui-admin-secret">{t("shell.login.label")}</label>
    <Input id="fui-admin-secret" class="mt-1" type="password" autocomplete="current-password" spellcheck={false} bind:value={secret} />
    {#if need === "rejected"}
      <p class="mt-2 text-sm text-[var(--fui-error-text)]" role="alert" data-testid="admin-login-rejected">{t("shell.login.rejected")}</p>
    {:else if need === "throttled"}
      <p class="mt-2 text-sm text-[var(--fui-error-text)]" role="alert" data-testid="admin-login-throttled">{t("shell.login.throttled")}</p>
    {/if}
    <div class="mt-6 flex justify-end">
      <Button type="submit" disabled={!valid || busy}>{t("shell.login.submit")}</Button>
    </div>
  </form>
</Card>

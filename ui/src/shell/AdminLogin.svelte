<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The shell's login form for the host's admin secret (contract 0.18.0,
     Options.AdminSecret): shown in place of the pages while the server
     takes the secret and the page holds none, or after the server refused
     the one it held. onLogin says what came of the entry: accepted;
     refused, which clears the field and keeps the form with its notice (a
     wrong secret, or too many wrong ones from this address: 429, the host's
     throttle); or unanswered, which keeps the entry in the field to be sent
     again. An entry a header cannot carry is refused here, unsent. -->
<script lang="ts" module>
  export type LoginResult = "accepted" | "refused" | "unanswered";
</script>

<script lang="ts">
  import { useFabricUI } from "../lib/context";
  import Button from "../lib/kit/Button.svelte";
  import Card from "../lib/kit/Card.svelte";
  import Input from "../lib/kit/Input.svelte";

  import type { AdminSecretNeed } from "../lib/api/client";

  import { sendable } from "./secret";

  let { need, onLogin }: { need: AdminSecretNeed; onLogin: (secret: string) => Promise<LoginResult> } = $props();

  const { t } = useFabricUI();

  let secret = $state("");
  let busy = $state(false);
  // What the last entry met here, before or instead of a refusal.
  let notice = $state<"invalid" | "unanswered" | null>(null);
  const valid = $derived(secret.trim() !== "");

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    const entry = secret.trim();
    notice = sendable(entry) ? null : "invalid";
    if (notice) return;
    busy = true;
    try {
      const res = await onLogin(entry);
      if (res === "refused") secret = "";
      else if (res === "unanswered") notice = "unanswered";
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
    {#if notice}
      <p class="mt-2 text-sm text-[var(--fui-error-text)]" role="alert" data-testid={`admin-login-${notice}`}>{t(notice === "invalid" ? "shell.login.invalid" : "shell.login.unanswered")}</p>
    {:else if need === "rejected"}
      <p class="mt-2 text-sm text-[var(--fui-error-text)]" role="alert" data-testid="admin-login-rejected">{t("shell.login.rejected")}</p>
    {:else if need === "throttled"}
      <p class="mt-2 text-sm text-[var(--fui-error-text)]" role="alert" data-testid="admin-login-throttled">{t("shell.login.throttled")}</p>
    {/if}
    <div class="mt-6 flex justify-end">
      <Button type="submit" disabled={!valid || busy}>{t("shell.login.submit")}</Button>
    </div>
  </form>
</Card>

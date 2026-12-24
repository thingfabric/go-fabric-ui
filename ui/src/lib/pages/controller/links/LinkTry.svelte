<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The try-out after a set-up: the user presses the switch and the page says
     which device moved. It says "seen", not "works": a report tells that a
     function changed, not who changed it. Optional, and nothing waits for it. -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import type { LinkCheck, LinkTarget } from "../../../api/client";
  import { useFabricUI } from "../../../context";
  import { errorText } from "../../../store.svelte";
  import Button from "../../../kit/Button.svelte";
  import Icon from "../../../kit/Icon.svelte";
  import Spinner from "../../../kit/Spinner.svelte";
  import type { Names } from "./link-text";
  import { fromTargets, keyOf } from "./wizard";

  let { targets, names }: { targets: LinkTarget[]; names: Names } = $props();
  const { t, client } = useFabricUI();

  /** How long one watch lasts without a reaction. */
  const WATCH_SECONDS = 30;

  let watching = $state(false);
  let reacted = $state<string[]>([]);
  let end = $state<Exclude<LinkCheck["state"], "reacted"> | null>(null);
  let error = $state<string | null>(null);
  let gone = false;
  onDestroy(() => (gone = true));

  const devices = $derived(fromTargets(targets));

  // One watch covers every device and ends at the first reaction; it goes on
  // with those that have not reacted yet.
  async function start() {
    watching = true;
    reacted = [];
    end = error = null;
    try {
      while (!gone) {
        const open = targets.filter((x) => !reacted.includes(keyOf(x)));
        if (open.length === 0) break;
        const res = await client.checkLinks({ targets: open, timeout_seconds: WATCH_SECONDS });
        if (res.state !== "reacted") {
          end = res.state;
          break;
        }
        // Without the device the answer cannot be told apart from the next one.
        reacted = res.target && !reacted.includes(keyOf(res.target)) ? [...reacted, keyOf(res.target)] : open.map(keyOf);
      }
    } catch (err) {
      error = errorText(err);
    } finally {
      watching = false;
    }
  }
</script>

<section class="space-y-2 rounded-lg border border-[var(--ha-divider-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" data-testid="link-try">
  {#if watching || reacted.length > 0 || end || error}
    <div role="status" class="space-y-2">
      {#each devices.filter((d) => reacted.includes(keyOf(d))) as d, i (i)}
        <p class="flex items-center gap-2" data-testid="link-reacted">
          <Icon name="mdi:check-circle" size={18} class="shrink-0 text-[var(--fui-success-text)]" aria-label="" />
          <span class="min-w-0">{names.end(d)}: {t("controller.links.check.reacted")}</span>
        </p>
      {/each}
      {#if watching}
        <p>{t("controller.links.check.prompt")}</p>
        <p class="flex items-center gap-2 text-[var(--ha-secondary-text-color)]"><Spinner size={16} />{t("controller.links.check.watching")}</p>
      {:else if end === "silent"}
        <p>{t("controller.links.check.silent")}</p>
        <ul class="list-disc space-y-1 pl-5 text-[var(--ha-secondary-text-color)]">
          <li>{t("controller.links.check.silent_same")}</li>
          <li>{t("controller.links.check.silent_asleep")}</li>
        </ul>
      {:else if end === "not_observable"}
        <p>{t("controller.links.check.not_observable")}</p>
      {/if}
      {#if error}<p class="text-[var(--fui-error-text)]">{t("controller.links.refuse.other", { error })}</p>{/if}
    </div>
  {/if}
  {#if !watching}
    <Button variant="outline" class="min-h-11" onclick={start} data-testid="link-try-start">
      {reacted.length > 0 || end || error ? t("controller.links.check.again") : t("controller.links.check.start")}
    </Button>
  {/if}
</section>

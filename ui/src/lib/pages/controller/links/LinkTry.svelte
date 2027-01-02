<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The try-out after a set-up: the user presses the switch and the page says
     which device moved. It says "seen", not "works": a report tells that a
     function changed, not who changed it. Optional, and nothing waits for it. A
     device whose changes nobody reports is named, and when nothing is seen the
     raw lists of the devices are a link away. -->
<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import type { LinkCheck, LinkEnd, LinkTarget } from "../../../api/client";
  import { useFabricUI } from "../../../context";
  import { problemText } from "../../problem";
  import Button from "../../../kit/Button.svelte";
  import Icon from "../../../kit/Icon.svelte";
  import Spinner from "../../../kit/Spinner.svelte";
  import type { Names } from "./link-text";
  import { focusLost } from "../link-words";
  import { fromTargets, keyOf } from "./wizard";

  let { source, targets, names }: { source: LinkEnd; targets: LinkTarget[]; names: Names } = $props();
  const { t, controller, routes } = useFabricUI();

  /** How long one watch lasts without a reaction. */
  const WATCH_SECONDS = 30;

  let watching = $state(false);
  let reacted = $state<string[]>([]);
  let end = $state<Exclude<LinkCheck["state"], "reacted"> | null>(null);
  let error = $state<string | null>(null);
  // The devices no report comes of.
  let silent = $state<string[]>([]);
  let box = $state<HTMLElement | null>(null);
  let gone = false;
  onDestroy(() => (gone = true));

  const devices = $derived(fromTargets(targets));
  // The pages with the lists themselves, for a link that shows no reaction.
  const raw = $derived([
    { href: `${routes.controllerNode}${source.node_id_hex}?tab=bindings`, name: names.end(source) },
    ...devices.filter((d) => !reacted.includes(keyOf(d))).map((d) => ({ href: `${routes.controllerNode}${d.node_id_hex}?tab=acl`, name: names.end(d) })),
  ]);

  // One watch covers every device and ends at the first reaction; it goes on
  // with those that have not reacted yet.
  async function start() {
    watching = true;
    reacted = [];
    silent = [];
    end = error = null;
    // The button is gone while it watches.
    void tick().then(() => focusLost() && box?.focus({ preventScroll: true }));
    try {
      while (!gone) {
        const open = targets.filter((x) => !reacted.includes(keyOf(x)));
        if (open.length === 0) break;
        const res = await controller.checkLinks({ targets: open, timeout_seconds: WATCH_SECONDS });
        silent = (res.not_observable ?? []).map(keyOf);
        if (res.state !== "reacted") {
          end = res.state;
          break;
        }
        // Without the device the answer cannot be told apart from the next one.
        reacted = res.target && !reacted.includes(keyOf(res.target)) ? [...reacted, keyOf(res.target)] : open.map(keyOf);
      }
    } catch (err) {
      error = problemText(t, err);
    } finally {
      watching = false;
    }
  }
</script>

<section tabindex="-1" bind:this={box} class="space-y-2 rounded-lg border border-[var(--ha-divider-color)] p-3 text-sm text-[var(--ha-primary-text-color)] focus:outline-none" data-testid="link-try">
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
      {/if}
      {#each devices.filter((d) => silent.includes(keyOf(d))) as d, i (i)}
        <p data-testid="link-not-observable">{names.end(d)}: {t("controller.links.check.not_observable")}</p>
      {/each}
      {#if !watching && end}
        <p class="text-[var(--ha-secondary-text-color)]">{t("controller.links.check.raw")}</p>
        <ul class="flex flex-wrap gap-x-4">
          {#each raw as r, i (i)}
            <li><a class="inline-flex min-h-11 items-center font-medium text-[var(--fui-primary-text)] hover:underline" href={r.href}>{r.name}</a></li>
          {/each}
        </ul>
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

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The binding targets of every endpoint with a Binding cluster: add a
     unicast (node and endpoint) or group target, remove one, write the
     endpoint's list back. An endpoint whose read the node refused carries
     the node's status (0.10.0): the page says so and offers no write, as
     a write replaces a list it could not read. Each write names the
     version its endpoint's list was read at (data_version, 0.30.0); when
     somebody else changed the list, nothing is written and the page reads
     it again. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { useFabricUI } from "../../../context";
  import { sendAwake, wakeSubject } from "../wake-subject";
  import { problemText } from "../../problem";
  import { isConflict, type BindingTarget, type ControllerNodeDetail, type EndpointBindings } from "../../../api/client";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import EmptyState from "../../../kit/EmptyState.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import Input from "../../../kit/Input.svelte";
  import LoadingState from "../../../kit/LoadingState.svelte";
  import { imStatusText } from "../../../kit/im-status";
  import { controllerNodeScope, draft } from "../../../unsaved.svelte";
  import { followEpoch } from "../../follow.svelte";
  import { inOrder } from "../../../reads";
  import { hexId, MAX_ENDPOINT, MAX_GROUP, parseHexId, parseUint16 } from "../format";

  let { nodeId: shown, detail, returns = 0 }: { nodeId: string; detail: ControllerNodeDetail; returns?: number } = $props();
  // What this tab asks for goes to its own node, also once the page shows another.
  const nodeId = untrack(() => shown);
  const { t, toast, client, controller, unsaved, wake } = useFabricUI();

  let lists = $state<EndpointBindings[] | null>(null);
  let error = $state<string | null>(null);
  // The new target's fields, by endpoint.
  type Fields = { target: string; endpoint: string; cluster: string };
  const typed = draft(unsaved, {
    scope: controllerNodeScope(nodeId),
    key: "bindings",
    initial: (): Record<number, Fields> => ({}),
    changed: (v) => Object.values(v).some((d) => [d.target, d.endpoint, d.cluster].some((x) => x.trim() !== "")),
    name: () => t("unsaved.name.binding"),
  });

  // The endpoint whose last write was not done, as somebody else changed its list.
  let conflict = $state<number | null>(null);

  const hasBinding = $derived(detail.endpoints.some((e) => e.clusters.some((c) => c.id === 0x001e)));

  const reads = inOrder();

  async function load(quiet = false) {
    if (!quiet) error = null;
    const turn = reads.next();
    try {
      const { endpoints } = await client.nodeBindings(nodeId);
      if (!turn.take()) return;
      lists = endpoints;
      error = null;
    } catch (err) {
      if (!quiet && (turn.newest || !lists)) error = problemText(t, err);
    }
  }
  onMount(() => void load());
  followEpoch(
    () => controller.gapEpoch + returns,
    () => (busy ? undefined : load(true)),
  );

  function describe(b: BindingTarget): string {
    const where = b.group !== undefined ? t("controller.bindings.group", { group: b.group }) : `0x${b.node_id_hex ?? ""} · ${t("controller.endpoints.endpoint", { number: b.endpoint ?? 0 })}`;
    return b.cluster_hex ? `${where} · ${b.cluster_hex}` : where;
  }

  // A write sends the endpoint's whole list: while one runs (until the
  // reload after it), add and remove are disabled, so two quick changes
  // never undo each other.
  let busy = $state(false);

  // What a write's closed schema names; the node sets fabric_index.
  const writable = ({ node_id_hex, group, endpoint, cluster_hex }: BindingTarget): BindingTarget => ({ node_id_hex, group, endpoint, cluster_hex });

  /** Writes the endpoint's list; true once the node took it. */
  async function write(eb: EndpointBindings, bindings: BindingTarget[]): Promise<boolean> {
    if (busy) return false;
    busy = true;
    conflict = null;
    try {
      const { answer: res, waited } = await sendAwake(wake, wakeSubject(t, "bindings", detail.node, { endpoint: eb.endpoint }), (c, op) => c.setNodeBindings(nodeId, eb.endpoint, bindings.map(writable), eb.data_version, op));
      if (!waited) {
        if (res.status === 0) toast.success(t("controller.bindings.saved"));
        else toast.error(t("controller.attributes.write_status", { status: imStatusText(res.status) }));
      }
      await load();
      return res.status === 0;
    } catch (err) {
      if (!isConflict(err) || eb.data_version === undefined || !(await follow(eb.endpoint, eb.data_version))) {
        if (!wake.told(err)) toast.error(problemText(t, err));
      }
      return false;
    } finally {
      busy = false;
    }
  }

  // After a refused write: shows the lists as they are now. False when the
  // endpoint's is still the one the write was made for, or none can be read:
  // then the refusal says why.
  async function follow(endpoint: number, version: number): Promise<boolean> {
    const turn = reads.next();
    try {
      const now = (await client.nodeBindings(nodeId)).endpoints;
      if (!turn.take()) return false;
      if (now.find((x) => x.endpoint === endpoint)?.data_version === version) return false;
      lists = now;
    } catch {
      return false;
    }
    conflict = endpoint;
    return true;
  }

  async function add(eb: EndpointBindings) {
    const d = typed.value[eb.endpoint] ?? { target: "", endpoint: "", cluster: "" };
    const b: BindingTarget = {};
    const target = d.target.trim();
    const group = /^g:/i.test(target) ? parseUint16(target.slice(2), MAX_GROUP) : null;
    const endpoint = parseUint16(d.endpoint, MAX_ENDPOINT);
    if (group !== null) b.group = group;
    else if (/^(0x)?[0-9a-f]{1,16}$/i.test(target) && endpoint !== null) {
      b.node_id_hex = target.replace(/^0x/i, "").toUpperCase().padStart(16, "0");
      b.endpoint = endpoint;
    } else {
      toast.error(t("controller.bindings.invalid"));
      return;
    }
    if (d.cluster.trim()) {
      const c = parseHexId(d.cluster);
      if (c === null) {
        toast.error(t("controller.bindings.invalid"));
        return;
      }
      b.cluster_hex = hexId(c);
    }
    // The fields keep what was typed until the node has it.
    if ((await write(eb, [...eb.bindings, b])) && typed.value[eb.endpoint] === d) delete typed.value[eb.endpoint];
  }

  function type(ep: number, key: keyof Fields, value: string) {
    typed.value[ep] = { ...(typed.value[ep] ?? { target: "", endpoint: "", cluster: "" }), [key]: value };
  }
</script>

{#if !hasBinding}
  <EmptyState message={t("controller.bindings.none")} />
{:else if error}
  <ErrorState message={error} retryLabel={t("controller.links.read_again")} onRetry={() => void load()} />
{:else if !lists}
  <LoadingState message={t("common.loading")} />
{:else}
  <div class="space-y-4">
    {#each lists as eb, n (n)}
      <Card class="p-4" data-testid={`bindings-${eb.endpoint}`}>
        <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.endpoints.endpoint", { number: eb.endpoint })}</h3>
        {#if conflict === eb.endpoint}
          <p class="mb-2 rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid={`bindings-conflict-${eb.endpoint}`}>
            {t("controller.list.conflict")}
            {t("controller.bindings.conflict_edit")}
          </p>
        {/if}
        {#if eb.status !== undefined}
          <p class="text-sm text-[var(--fui-error-text)]" data-testid={`bindings-status-${eb.endpoint}`}>{t("controller.bindings.read_status", { status: hexId(eb.status) })}</p>
        {:else if eb.bindings.length === 0}
          <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.bindings.empty")}</p>
        {:else}
          <ul class="space-y-1">
            {#each eb.bindings as b, i (i)}
              <li class="flex items-center gap-2 text-sm">
                <span class="font-mono text-xs">{describe(b)}</span>
                <Button size="sm" variant="ghost" class="ml-auto text-[var(--fui-error-text)]" disabled={busy} onclick={() => void write(eb, eb.bindings.filter((_, j) => j !== i))}>{t("common.remove")}</Button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if eb.status === undefined}
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <Input class="w-56 font-mono" placeholder={t("controller.bindings.target")} aria-label={t("controller.bindings.target")} value={typed.value[eb.endpoint]?.target ?? ""} oninput={(e) => type(eb.endpoint, "target", (e.currentTarget as HTMLInputElement).value)} />
          <Input class="w-24" placeholder={t("controller.bindings.endpoint")} aria-label={t("controller.bindings.endpoint")} inputmode="numeric" value={typed.value[eb.endpoint]?.endpoint ?? ""} oninput={(e) => type(eb.endpoint, "endpoint", (e.currentTarget as HTMLInputElement).value)} />
          <Input class="w-28 font-mono" placeholder={t("controller.bindings.cluster")} aria-label={t("controller.bindings.cluster")} value={typed.value[eb.endpoint]?.cluster ?? ""} oninput={(e) => type(eb.endpoint, "cluster", (e.currentTarget as HTMLInputElement).value)} />
          <Button variant="outline" disabled={busy} onclick={() => void add(eb)}>{t("controller.bindings.add")}</Button>
        </div>
        {/if}
      </Card>
    {/each}
  </div>
{/if}

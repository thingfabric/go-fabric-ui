<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- A targeted attribute reader: one concrete path at a time (no
     inventory), the attribute by name from the cluster's AttributeList or
     by its id, the value as JSON. A writable one can be written back, in a
     form built from the cluster's model or as JSON; an attribute the model
     does not describe as JSON. The page asks before a write the model wants
     administrator rights or a timed interaction for, and before one it does
     not describe. What was typed stays until the node took it; a secret read
     is not shown, and one written is not kept. -->
<script lang="ts">
  import { useFabricUI } from "../../../context";
  import { errorText } from "../../../store.svelte";
  import { ApiError, type ClusterDetail, type ClusterModel, type ControllerNodeDetail } from "../../../api/client";
  import { jsonText, parseJson, stringifyJson } from "../../../api/json";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import Input from "../../../kit/Input.svelte";
  import Select from "../../../kit/Select.svelte";
  import { imStatusText } from "../../../kit/im-status";
  import { hexId, nodeWithId, parseHexId } from "../format";
  import ValueInput from "./ValueInput.svelte";
  import { asksFirst, clusterModel, FormError, fromValue, holdsSecret, isOpaque, newDraft, redact, TIMED_MS, toValue, type Draft } from "./model";

  let { nodeId, detail }: { nodeId: string; detail: ControllerNodeDetail } = $props();
  const { t, toast, confirm, client } = useFabricUI();

  const OTHER = "other";

  // svelte-ignore state_referenced_locally
  let endpoint = $state(String(detail.endpoints[0]?.endpoint ?? 0));
  let cluster = $state("");
  // The cluster's AttributeList; null where the controller's image lacks it,
  // which leaves the attribute's id.
  let listed = $state.raw<ClusterDetail | null>(null);
  let model = $state.raw<ClusterModel | null>(null);
  let loaded = $state(false);
  let loadError = $state<string | null>(null);
  let attribute = $state("");
  let otherId = $state("0x0000");
  // The last read's answer as it is shown: secrets already replaced.
  let result = $state.raw<{ status?: number; text?: string } | null>(null);
  // Whether the last read answered: a read the node answered with neither
  // value nor status says so instead of showing nothing.
  let answered = $state(false);
  let draft = $state<Draft | null>(null);
  let asJson = $state(false);
  let edit = $state("");
  let timed = $state(false);
  let busy = $state(false);
  // The status the node refused the last write with.
  let refused = $state<number | null>(null);
  // Counts the reads and the path's changes: a read answered after the
  // path changed is dropped.
  let readSeq = 0;

  const structs = $derived(model ?? { structs: [] });
  const id = $derived(parseHexId(attribute === OTHER ? otherId : attribute));
  const known = $derived(id === null ? undefined : model?.attributes.find((a) => a.id === id));
  const secret = $derived(known !== undefined && holdsSecret(known.value, structs));
  const hasValue = $derived(result?.text !== undefined);
  // The global attributes (0xFFF8 to 0xFFFD) are never written.
  const writable = $derived(known ? known.writable : id !== null && (id < 0xfff8 || id > 0xfffd));

  // A value read from one path is never offered for writing to another:
  // a change of the path drops the result.
  function clearResult() {
    readSeq++;
    result = null;
    answered = false;
    refused = null;
    draft = null;
    edit = "";
    asJson = false;
    timed = false;
  }

  function clearCluster() {
    clearResult();
    listed = null;
    model = null;
    loaded = false;
    loadError = null;
    attribute = "";
  }

  function setEndpoint(v: string) {
    endpoint = v;
    // The cluster of one endpoint may not exist on another.
    cluster = "";
    clearCluster();
  }

  async function setCluster(v: string) {
    cluster = v;
    clearCluster();
    const mine = readSeq;
    try {
      const [c, m] = await Promise.all([client.controllerClusterDetail(nodeId, Number(endpoint), v).catch(() => null), clusterModel(client, v, detail.properties.specification_version)]);
      if (mine !== readSeq) return;
      listed = c;
      model = m;
      loaded = true;
      if (!c?.attributes.length) attribute = OTHER;
    } catch (err) {
      // Without the model's answer nothing says what is secret.
      if (mine === readSeq) loadError = errorText(err);
    }
  }

  function setAttribute(v: string) {
    attribute = v;
    clearResult();
  }

  const endpointOptions = $derived(detail.endpoints.map((e) => ({ value: String(e.endpoint), label: t("controller.endpoints.endpoint", { number: e.endpoint }) })));
  const clusterOptions = $derived(
    (detail.endpoints.find((e) => String(e.endpoint) === endpoint)?.clusters ?? []).map((c) => ({ value: c.id_hex, label: `${c.name || c.id_hex} (${c.id_hex})` })),
  );
  const attributeOptions = $derived([
    ...(listed?.attributes ?? []).map((a) => ({ value: a.id_hex, label: a.name ? `${a.name} (${a.id_hex})` : a.id_hex })),
    { value: OTHER, label: t("controller.attributes.other") },
  ]);

  function path() {
    const c = parseHexId(cluster);
    if (c === null || id === null) return null;
    return { endpoint: Number(endpoint), cluster_hex: hexId(c), attribute_hex: hexId(id) };
  }

  // The form as it stands, to tell whether it was changed since.
  const input = () => JSON.stringify([asJson, edit, draft]);

  // keep says, once the answer is there, whether the form stays as it is.
  async function read(keep: () => boolean = () => false) {
    const p = path();
    if (!p) {
      toast.error(t("controller.attributes.invalid_path"));
      return;
    }
    busy = true;
    const seq = ++readSeq;
    try {
      const res = await client.readAttributes(nodeId, [p]);
      if (seq !== readSeq) return;
      const v = res.values[0];
      answered = true;
      const kept = keep();
      if (!kept) {
        refused = null;
        draft = null;
        edit = "";
      }
      if (!v || v.status !== undefined || v.value === undefined) {
        result = v?.status === undefined ? null : { status: v.status };
        return;
      }
      // The value's integers beyond 2^53 are kept exact (a node id in an
      // ACL subject): shown and seeded as the node sent them. A form of a
      // value with a secret starts empty.
      result = { text: stringifyJson(known ? redact(known.value, v.value, structs) : v.value, 2) };
      if (kept) return;
      if (known && !isOpaque(known.value)) draft = (secret ? newDraft(known.value, structs) : fromValue(known.value, v.value, structs)) ?? null;
      if (!secret) edit = stringifyJson(v.value);
      asJson = asJson || draft === null;
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      busy = false;
    }
  }

  // Between the form and JSON what was changed stays, but for a secret.
  function toggleJson() {
    if (!known) return;
    if (!asJson) {
      if (!secret && draft) {
        try {
          edit = stringifyJson(toValue(known.value, draft, structs, known.name));
        } catch {
          // An unfinished form leaves the text at the value read.
        }
      }
      asJson = true;
      return;
    }
    if (edit.trim() !== "") {
      let next: Draft | undefined;
      try {
        next = fromValue(known.value, parseJson(edit, true), structs);
      } catch {
        toast.error(t("controller.attributes.invalid_json"));
        return;
      }
      if (!next) {
        toast.error(t("controller.form.no_form"));
        return;
      }
      draft = next;
    }
    if (secret) edit = "";
    asJson = false;
  }

  async function write() {
    const p = path();
    if (!p) return;
    // The text is sent as typed, once it is JSON: parsing it to a JS
    // value would round an integer beyond 2^53.
    let value: unknown;
    try {
      value = !asJson && known && draft ? toValue(known.value, draft, structs, known.name) : jsonText(edit);
    } catch (err) {
      toast.error(err instanceof FormError ? t(`controller.form.error.${err.key}`, { field: err.field, ...err.vars }) : t("controller.attributes.invalid_json"));
      return;
    }
    const mine = readSeq;
    const hidden = secret;
    const attr = known;
    if (asksFirst(attr && { privilege: attr.write_privilege, timed: attr.timed })) {
      const ok = await confirm({
        title: t("controller.attributes.confirm_title", { attribute: attr?.name ?? p.attribute_hex }),
        body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${t(attr ? "controller.attributes.confirm_body" : "controller.attributes.confirm_unknown", { endpoint, cluster: listed?.name ?? cluster })}`,
        destructive: true,
        confirmLabel: t("controller.attributes.write"),
      });
      if (!ok || mine !== readSeq) return;
    }
    busy = true;
    refused = null;
    const sent = input();
    try {
      const res = await client.writeAttribute(nodeId, { ...p, value, ...(!attr && timed ? { timed_ms: TIMED_MS } : {}) });
      if (res.status === 0) toast.success(t("controller.attributes.written"));
      else toast.error(t("controller.attributes.write_status", { status: imStatusText(res.status) }));
      // The path may have changed while the write was on its way.
      if (mine !== readSeq) return;
      if (res.status !== 0) refused = res.status;
      await read(() => res.status !== 0 || input() !== sent);
    } catch (err) {
      // A refused value is quoted in the server's text.
      toast.error(hidden && err instanceof ApiError && err.status === 400 ? t("controller.commands.refused_secret") : errorText(err));
    } finally {
      busy = false;
    }
  }
</script>

<Card class="p-4">
  <p class="mb-3 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.attributes.hint")}</p>
  <form class="flex flex-wrap items-center gap-2" onsubmit={(e) => { e.preventDefault(); void read(); }}>
    <Select class="w-auto" ariaLabel={t("controller.attributes.endpoint")} value={endpoint} onValueChange={setEndpoint} options={endpointOptions} />
    <Select class="w-auto" ariaLabel={t("controller.attributes.cluster")} value={cluster} onValueChange={(v) => void setCluster(v)} options={clusterOptions} />
    {#if loaded}
      <Select class="w-auto" ariaLabel={t("controller.attributes.name")} value={attribute} onValueChange={setAttribute} options={attributeOptions} />
      {#if attribute === OTHER}
        <Input class="w-32 font-mono" bind:value={otherId} oninput={clearResult} aria-label={t("controller.attributes.attribute")} placeholder="0x0000" />
      {/if}
    {/if}
    <Button type="submit" disabled={busy || !loaded || attribute === ""}>{t("controller.attributes.read")}</Button>
  </form>
  {#if loadError}
    <ErrorState message={loadError} onRetry={() => void setCluster(cluster)} />
  {/if}
  {#if answered}
    <div class="mt-4" data-testid="attribute-result">
      {#if result?.status !== undefined}
        <p class="text-sm text-[var(--fui-error-text)]">{t("controller.attributes.status", { status: hexId(result.status) })}</p>
      {:else if !hasValue}
        <p class="text-sm text-[var(--ha-secondary-text-color)]" data-testid="attribute-no-answer">{t("controller.attributes.no_answer")}</p>
      {:else}
        <pre class="overflow-x-auto rounded bg-[var(--ha-secondary-background-color)] p-2 font-mono text-xs" data-testid="attribute-value">{result?.text}</pre>
        {#if writable}
          <form
            class="mt-4 space-y-3"
            autocomplete="off"
            data-testid="attribute-form"
            onsubmit={(e) => {
              e.preventDefault();
              void write();
            }}
          >
            {#if known && draft && !asJson}
              <ValueInput value={known.value} bind:draft={draft} {structs} label={known.name} />
            {:else}
              <Input class="max-w-md font-mono" type={secret ? "password" : "text"} autocomplete="off" bind:value={edit} aria-label={t("controller.attributes.value")} />
            {/if}
            {#if !known}
              <label class="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" class="size-5 accent-[var(--ha-primary-color)]" bind:checked={timed} />
                {t("controller.form.timed")}
              </label>
            {:else if known.timed}
              <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.form.timed_hint")}</p>
            {/if}
            {#if refused !== null}
              <p class="rounded border border-[var(--ha-error-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="attribute-refused">
                {t("controller.list.refused", { status: imStatusText(refused) })}
              </p>
            {/if}
            <div class="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="outline" disabled={busy}>{t("controller.attributes.write")}</Button>
              {#if known && !isOpaque(known.value)}
                <Button variant="ghost" onclick={toggleJson}>{t(asJson ? "controller.form.as_form" : "controller.form.as_json")}</Button>
              {/if}
            </div>
          </form>
        {:else}
          <p class="mt-2 text-xs text-[var(--ha-secondary-text-color)]">{t("controller.attributes.read_only")}</p>
        {/if}
      {/if}
    </div>
  {/if}
</Card>

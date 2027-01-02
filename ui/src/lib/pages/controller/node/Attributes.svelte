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
<script lang="ts" module>
  // Counts the values forms were filled from, over all visits.
  let turns = 0;
</script>

<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { useFabricUI } from "../../../context";
  import { sendAwake, wakeSubject } from "../wake-subject";
  import { problemText } from "../../problem";
  import { ApiError, isConflict, type ClusterDetail, type ClusterModel, type ControllerNodeDetail } from "../../../api/client";
  import { JsonText, jsonText, parseJson, stringifyJson } from "../../../api/json";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import Input from "../../../kit/Input.svelte";
  import Select from "../../../kit/Select.svelte";
  import { imStatusText } from "../../../kit/im-status";
  import { hexId, nodeWithId, parseHexId } from "../format";
  import ValueInput from "./ValueInput.svelte";
  import { controllerNodeScope, draft } from "../../../unsaved.svelte";
  import { asksFirst, clusterModel, FormError, fromValue, holdsSecret, isOpaque, newDraft, redact, TIMED_MS, toValue, type Draft, type Structs } from "./model";

  let { nodeId: shown, detail }: { nodeId: string; detail: ControllerNodeDetail } = $props();
  // What this tab asks for goes to its own node, also once the page shows another.
  const nodeId = untrack(() => shown);
  const { t, toast, confirm, client, unsaved, wake } = useFabricUI();

  const OTHER = "other";

  // The path and the form for its value. from is the form as the page filled
  // it, from the value base, a list read at version; turn numbers that.
  type Form = { turn: number; endpoint: string; cluster: string; attribute: string; otherId: string; fields: Draft | null; asJson: boolean; edit: string; timed: boolean; from: string; base: string; version: number | null };
  // The form as it stands, to tell whether it was changed since.
  const input = (v: Form) => JSON.stringify([v.edit, v.fields]);
  const form = draft<Form>(unsaved, {
    scope: controllerNodeScope(nodeId),
    key: "attribute",
    initial: () => ({ turn: 0, endpoint: String(detail.endpoints[0]?.endpoint ?? 0), cluster: "", attribute: "", otherId: "0x0000", fields: null, asJson: false, edit: "", timed: false, from: "", base: "", version: null }),
    changed: (v) => v.from !== "" && input(v) !== v.from,
    name: () => t("unsaved.name.attribute"),
  });
  // The cluster's AttributeList; null where the controller's image lacks it,
  // which leaves the attribute's id.
  let listed = $state.raw<ClusterDetail | null>(null);
  let model = $state.raw<ClusterModel | null>(null);
  let loaded = $state(false);
  let loadError = $state<string | null>(null);
  // The last read's answer as it is shown: secrets already replaced.
  let result = $state.raw<{ status?: number; text?: string } | null>(null);
  // Whether the last read answered: a read the node answered with neither
  // value nor status says so instead of showing nothing.
  let answered = $state(false);
  let busy = $state(false);
  // The status the node refused the last write with.
  let refused = $state<number | null>(null);
  // Somebody else changed the list: the last write was not done.
  let conflict = $state(false);
  // The version the last read found a list at (0.31.0), else null. A plain
  // value is written as it is: the version is the whole cluster's, and a
  // value that moves beside it would refuse the write for nothing.
  let listVersion: number | null = null;
  // Counts the reads and the path's changes: a read answered after the
  // path changed is dropped.
  let readSeq = 0;
  let gone = false;
  onDestroy(() => (gone = true));

  const structs = $derived(model ?? { structs: [] });
  const attributeOf = (v: Form) => parseHexId(v.attribute === OTHER ? v.otherId : v.attribute);
  const id = $derived(attributeOf(form.value));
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
    Object.assign(form.value, { turn: ++turns, fields: null, edit: "", asJson: false, timed: false, from: "", base: "", version: null });
    conflict = false;
  }

  function clearCluster() {
    clearResult();
    listed = null;
    model = null;
    loaded = false;
    loadError = null;
    form.value.attribute = "";
  }

  function setEndpoint(v: string) {
    form.value.endpoint = v;
    // The cluster of one endpoint may not exist on another.
    form.value.cluster = "";
    clearCluster();
  }

  async function setCluster(v: string) {
    form.value.cluster = v;
    clearCluster();
    await loadCluster(v);
    if (loaded && !listed?.attributes.length) form.value.attribute = OTHER;
  }

  async function loadCluster(v: string) {
    loadError = null;
    const mine = readSeq;
    try {
      const [c, m] = await Promise.all([client.controllerClusterDetail(nodeId, Number(form.value.endpoint), v).catch(() => null), clusterModel(client, v, detail.properties.specification_version)]);
      if (mine !== readSeq) return;
      listed = c;
      model = m;
      loaded = true;
    } catch (err) {
      // Without the model's answer nothing says what is secret.
      if (mine === readSeq) loadError = problemText(t, err);
    }
  }

  // What was typed on an earlier visit: its path is read again under it.
  async function restore() {
    await loadCluster(form.value.cluster);
    if (!loaded) return;
    // An attribute the lists lack now keeps its id, in the other field.
    const { attribute } = form.value;
    if (attribute !== OTHER && !listed?.attributes.some((a) => a.id_hex === attribute)) Object.assign(form.value, { attribute: OTHER, otherId: attribute });
    await read(() => true);
  }
  onMount(() => {
    if (form.changed) void restore();
  });

  function setAttribute(v: string) {
    form.value.attribute = v;
    clearResult();
  }

  const endpointOptions = $derived(detail.endpoints.map((e) => ({ value: String(e.endpoint), label: t("controller.endpoints.endpoint", { number: e.endpoint }) })));
  const clusterOptions = $derived(
    (detail.endpoints.find((e) => String(e.endpoint) === form.value.endpoint)?.clusters ?? []).map((c) => ({ value: c.id_hex, label: `${c.name || c.id_hex} (${c.id_hex})` })),
  );
  const attributeOptions = $derived([
    ...(listed?.attributes ?? []).map((a) => ({ value: a.id_hex, label: a.name ? `${a.name} (${a.id_hex})` : a.id_hex })),
    { value: OTHER, label: t("controller.attributes.other") },
  ]);

  function pathOf(v: Form) {
    const c = parseHexId(v.cluster);
    const a = attributeOf(v);
    if (c === null || a === null) return null;
    return { endpoint: Number(v.endpoint), cluster_hex: hexId(c), attribute_hex: hexId(a) };
  }
  const path = () => pathOf(form.value);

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
        conflict = false;
        Object.assign(form.value, { turn: ++turns, fields: null, edit: "", from: "", base: "", version: null });
      }
      if (!v || v.status !== undefined || v.value === undefined) {
        result = v?.status === undefined ? null : { status: v.status };
        return;
      }
      // The value's integers beyond 2^53 are kept exact (a node id in an
      // ACL subject): shown and seeded as the node sent them. A form of a
      // value with a secret starts empty.
      result = { text: stringifyJson(known ? redact(known.value, v.value, structs) : v.value, 2) };
      listVersion = Array.isArray(v.value) ? (v.data_version ?? null) : null;
      if (kept) return;
      if (known && !isOpaque(known.value)) form.value.fields = (secret ? newDraft(known.value, structs) : fromValue(known.value, v.value, structs)) ?? null;
      if (!secret) form.value.edit = stringifyJson(v.value);
      form.value.asJson ||= form.value.fields === null;
      Object.assign(form.value, { from: input(form.value), base: result.text, version: listVersion });
    } catch (err) {
      toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  // Between the form and JSON what was changed stays, but for a secret.
  function toggleJson() {
    const typed = form.changed;
    convert();
    // The other way to write the same is no input.
    if (!typed) form.value.from = input(form.value);
  }

  function convert() {
    if (!known) return;
    if (!form.value.asJson) {
      if (!secret && form.value.fields) {
        try {
          form.value.edit = stringifyJson(toValue(known.value, form.value.fields, structs, known.name));
        } catch {
          // An unfinished form leaves the text at the value read.
        }
      }
      form.value.asJson = true;
      return;
    }
    if (form.value.edit.trim() !== "") {
      let next: Draft | undefined;
      try {
        next = fromValue(known.value, parseJson(form.value.edit, true), structs);
      } catch {
        toast.error(t("controller.attributes.invalid_json"));
        return;
      }
      if (!next) {
        toast.error(t("controller.form.no_form"));
        return;
      }
      form.value.fields = next;
    }
    if (secret) form.value.edit = "";
    form.value.asJson = false;
  }

  // What the device took at the path at is no input any more, whatever a read
  // after it answers: a secret goes, and what was typed meanwhile counts
  // against it. Not so a form filled again since (turn), from a value that may
  // be older or newer. attr and m: the attribute's model.
  function settle(turn: number, at: string, sent: string, value: unknown, attr: typeof known, m: Structs) {
    if (form.value.turn !== turn || JSON.stringify(pathOf(form.value)) !== at) return;
    const typed = input(form.value) !== sent;
    if (!typed && attr && holdsSecret(attr.value, m)) Object.assign(form.value, { fields: form.value.fields ? newDraft(attr.value, m) : null, edit: "" });
    form.value.from = typed ? sent : input(form.value);
    const taken = value instanceof JsonText ? parseJson(value.rawJSON, true) : value;
    form.value.base = stringifyJson(attr ? redact(attr.value, taken, m) : taken, 2);
  }

  async function write() {
    const p = path();
    if (!p) return;
    // The text is sent as typed, once it is JSON: parsing it to a JS
    // value would round an integer beyond 2^53.
    let value: unknown;
    try {
      value = !form.value.asJson && known && form.value.fields ? toValue(known.value, form.value.fields, structs, known.name) : jsonText(form.value.edit);
    } catch (err) {
      toast.error(err instanceof FormError ? t(`controller.form.error.${err.key}`, { field: err.field, ...err.vars }) : t("controller.attributes.invalid_json"));
      return;
    }
    let mine = readSeq;
    const hidden = secret;
    const attr = known;
    if (asksFirst(attr && { privilege: attr.write_privilege, timed: attr.timed })) {
      const ok = await confirm({
        title: t("controller.attributes.confirm_title", { attribute: attr?.name ?? p.attribute_hex }),
        body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${t(attr ? "controller.attributes.confirm_body" : "controller.attributes.confirm_unknown", { endpoint: form.value.endpoint, cluster: listed?.name ?? form.value.cluster })}`,
        destructive: true,
        confirmLabel: t("controller.attributes.write"),
      });
      if (!ok || mine !== readSeq) return;
    }
    busy = true;
    refused = null;
    conflict = false;
    const sent = input(form.value);
    const at = JSON.stringify(p);
    const m = structs;
    const { base, turn } = form.value;
    let { version } = form.value;
    const req = { ...p, value, ...(!attr && form.value.timed ? { timed_ms: TIMED_MS } : {}) };
    const subject = wakeSubject(t, "write", detail.node, { endpoint: p.endpoint, cluster: listed?.name ?? p.cluster_hex, member: attr?.name ?? p.attribute_hex });
    try {
      let again = true;
      for (;;) {
        try {
          const { answer: res, waited } = await sendAwake(wake, subject, (c, op) => c.writeAttribute(nodeId, { ...req, ...(version === null ? {} : { data_version: version }) }, op), () => settle(turn, at, sent, value, attr, m));
          if (!waited) {
            if (res.status === 0) toast.success(t("controller.attributes.written"));
            else toast.error(t("controller.attributes.write_status", { status: imStatusText(res.status) }));
          }
          // The path may have changed while the write was on its way.
          if (mine !== readSeq || JSON.stringify(path()) !== at) return;
          if (res.status !== 0) refused = res.status;
          await read(() => res.status !== 0 || form.changed);
          return;
        } catch (err) {
          if (!isConflict(err) || version === null || mine !== readSeq) throw err;
          await read(() => true);
          if (mine + 1 !== readSeq || result?.text === undefined || listVersion === null) throw err;
          busy = true;
          // The form may have been filled again on another visit.
          const ours = form.value.turn === turn;
          // Another value of the cluster moved, not the list. What a secret
          // hides cannot be compared.
          const same = !hidden && result.text === base;
          if (ours && (same || !gone)) form.value.version = listVersion;
          if (same && again) {
            again = false;
            mine = readSeq;
            version = listVersion;
            continue;
          }
          if (same || gone || !ours) throw err;
          form.value.base = result?.text ?? "";
          conflict = true;
          return;
        }
      }
    } catch (err) {
      // A refused value is quoted in the server's text.
      if (!wake.told(err)) toast.error(hidden && err instanceof ApiError && err.status === 400 ? t("controller.commands.refused_secret") : problemText(t, err));
    } finally {
      busy = false;
    }
  }
</script>

<Card class="p-4">
  <p class="mb-3 text-sm text-[var(--ha-secondary-text-color)]">{t("controller.attributes.hint")}</p>
  <form class="flex flex-wrap items-center gap-2" onsubmit={(e) => { e.preventDefault(); void read(() => !answered && form.changed); }}>
    <Select class="w-auto" ariaLabel={t("controller.attributes.endpoint")} value={form.value.endpoint} onValueChange={setEndpoint} options={endpointOptions} />
    <Select class="w-auto" ariaLabel={t("controller.attributes.cluster")} value={form.value.cluster} onValueChange={(v) => void setCluster(v)} options={clusterOptions} />
    {#if loaded}
      <Select class="w-auto" ariaLabel={t("controller.attributes.name")} value={form.value.attribute} onValueChange={setAttribute} options={attributeOptions} />
      {#if form.value.attribute === OTHER}
        <Input class="w-32 font-mono" bind:value={form.value.otherId} oninput={clearResult} aria-label={t("controller.attributes.attribute")} placeholder="0x0000" />
      {/if}
    {/if}
    <Button type="submit" disabled={busy || !loaded || form.value.attribute === ""}>{t("controller.attributes.read")}</Button>
  </form>
  {#if loadError}
    <ErrorState message={loadError} onRetry={() => void (form.changed ? restore() : setCluster(form.value.cluster))} />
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
            {#if known && form.value.fields && !form.value.asJson}
              <ValueInput value={known.value} bind:draft={form.value.fields} {structs} label={known.name} />
            {:else}
              <Input class="max-w-md font-mono" type={secret ? "password" : "text"} autocomplete="off" bind:value={form.value.edit} aria-label={t("controller.attributes.value")} />
            {/if}
            {#if !known}
              <label class="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" class="size-5 accent-[var(--ha-primary-color)]" bind:checked={form.value.timed} />
                {t("controller.form.timed")}
              </label>
            {:else if known.timed}
              <p class="text-xs text-[var(--ha-secondary-text-color)]">{t("controller.form.timed_hint")}</p>
            {/if}
            {#if conflict}
              <p class="rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="attribute-conflict">{t("controller.attributes.conflict")}</p>
            {/if}
            {#if refused !== null}
              <p class="rounded border border-[var(--ha-error-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="attribute-refused">
                {t("controller.list.refused", { status: imStatusText(refused) })}
              </p>
            {/if}
            <div class="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="outline" disabled={busy}>{t("controller.attributes.write")}</Button>
              {#if known && !isOpaque(known.value)}
                <Button variant="ghost" onclick={toggleJson}>{t(form.value.asJson ? "controller.form.as_form" : "controller.form.as_json")}</Button>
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

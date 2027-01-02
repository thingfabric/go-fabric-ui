<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Sends one command to the node: an endpoint, a cluster on it and one of
     the commands its AcceptedCommandList names, the fields in a form built
     from the cluster's model, or as JSON. A command by its id covers what
     the lists or the model do not know. The page asks before a command the
     model wants administrator rights or a timed interaction for, and before
     one it does not describe; the server sends a timed one timed. A secret
     is typed hidden, left out of the response shown and dropped once the
     device answered; everything else stays until another command is chosen. -->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { useFabricUI } from "../../../context";
  import { wakeSubject } from "../wake-subject";
  import { problemText } from "../../problem";
  import { ApiError, type ClusterDetail, type ClusterModel, type ControllerNodeDetail, type ModelField } from "../../../api/client";
  import { jsonText, parseJson, stringifyJson } from "../../../api/json";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import Input from "../../../kit/Input.svelte";
  import Select from "../../../kit/Select.svelte";
  import { hexId, nodeWithId, parseHexId } from "../format";
  import ImStatus from "./ImStatus.svelte";
  import ValueInput from "./ValueInput.svelte";
  import { controllerNodeScope, draft } from "../../../unsaved.svelte";
  import { CommandRun, commandRunsOf, type Outcome } from "./command-run.svelte";
  import { asksFirst, clusterModel, commandOf, draftFields, fieldsHoldSecret, forgetSecrets, formFields, FormError, fromFields, redactFields, TIMED_MS, toFields, withoutSecrets, type Draft, type Structs } from "./model";

  let { nodeId: shown, detail }: { nodeId: string; detail: ControllerNodeDetail } = $props();
  // What this tab asks for goes to its own node, also once the page shows another.
  const nodeId = untrack(() => shown);
  const { t, toast, confirm, client, controller, unsaved, wake } = useFabricUI();
  const OTHER = "other";

  // The path and the command's fields. from is the form as the page filled it, or as it was sent.
  type Form = { endpoint: string; cluster: string; command: string; otherId: string; drafts: Record<string, Draft>; asJson: boolean; json: string; timed: boolean; from: string };
  const input = (v: Form) => JSON.stringify([v.json, v.drafts]);
  const choice = (v: Form) => JSON.stringify([v.endpoint, v.cluster, v.command, v.otherId]);
  const form = draft<Form>(unsaved, {
    scope: controllerNodeScope(nodeId),
    key: "command",
    initial: () => ({ endpoint: String(detail.endpoints[0]?.endpoint ?? 0), cluster: "", command: "", otherId: "", drafts: {}, asJson: false, json: "", timed: false, from: "" }),
    changed: (v) => v.from !== "" && input(v) !== v.from,
    name: () => t("unsaved.name.command"),
  });
  let loaded = $state<ClusterDetail | null>(null);
  let model = $state.raw<ClusterModel | null>(null);
  let loadError = $state<string | null>(null);
  let busy = $state(false);
  let outcome = $state<Outcome | null>(null);
  // The last command, and whether it is this form's: another tab or another
  // command may have been chosen since it was sent.
  const runs = commandRunsOf(controller);
  let own = $state.raw<CommandRun | null>(null);
  const earlier = $derived.by(() => {
    const run = runs.get(nodeId);
    return run && run !== own ? run : null;
  });
  // While it waits, or is offered to, the notice tells of it.
  const asleep = $derived(earlier?.end === null ? wake.entries.find((e) => e.own && e.state !== "ended" && e.subject.kind === "invoke" && e.subject.node === nodeId) : undefined);
  const sending = $derived(busy || (earlier?.end === null && asleep?.state !== "offered"));
  let gone = false;
  onDestroy(() => {
    gone = true;
    if (earlier?.end) runs.delete(nodeId);
  });
  // Counts the choices: an answer that arrives after another one is dropped.
  let seq = 0;

  const structs = $derived(model ?? { structs: [] });
  const id = $derived(parseHexId(form.value.command === OTHER ? form.value.otherId : form.value.command));
  const known = $derived(id === null ? undefined : commandOf(model?.accepted, id));
  const fields = $derived(known ? formFields(known.fields) : []);
  const secret = $derived(known !== undefined && fieldsHoldSecret(known.fields, structs));
  const ready = $derived(loaded !== null && id !== null);

  const endpointOptions = $derived(detail.endpoints.map((e) => ({ value: String(e.endpoint), label: t("controller.endpoints.endpoint", { number: e.endpoint }) })));
  const clusterOptions = $derived(
    (detail.endpoints.find((e) => String(e.endpoint) === form.value.endpoint)?.clusters ?? []).map((c) => ({ value: c.id_hex, label: `${c.name || c.id_hex} (${c.id_hex})` })),
  );
  const commandOptions = $derived([
    ...(loaded?.accepted ?? []).map((c) => ({ value: c.id_hex, label: c.name ? `${c.name} (${c.id_hex})` : c.id_hex })),
    { value: OTHER, label: t("controller.commands.other") },
  ]);

  function resetForm() {
    outcome = null;
    Object.assign(form.value, { json: "", timed: false, asJson: known === undefined, drafts: known ? draftFields(known.fields, structs) : {} });
    form.value.from = input(form.value);
  }

  function setEndpoint(v: string) {
    seq++;
    Object.assign(form.value, { endpoint: v, cluster: "", command: "", otherId: "" });
    loaded = null;
    model = null;
    loadError = null;
    resetForm();
  }

  async function setCluster(v: string) {
    Object.assign(form.value, { cluster: v, command: "", otherId: "" });
    loaded = null;
    model = null;
    resetForm();
    await loadCluster(v);
  }

  async function loadCluster(v: string) {
    const mine = ++seq;
    loadError = null;
    try {
      const [c, m] = await Promise.all([client.controllerClusterDetail(nodeId, Number(form.value.endpoint), v), clusterModel(client, v, detail.properties.specification_version)]);
      if (mine !== seq) return;
      loaded = c;
      model = m;
    } catch (err) {
      if (mine === seq) loadError = problemText(t, err);
    }
  }

  // What was typed on an earlier visit needs its cluster again.
  onMount(() => {
    if (form.changed) void loadCluster(form.value.cluster);
  });

  function setCommand(v: string) {
    seq++;
    form.value.command = v;
    resetForm();
  }

  function setOther(v: string) {
    seq++;
    form.value.otherId = v;
    resetForm();
  }

  const formText = (err: unknown) => (err instanceof FormError ? t(`controller.form.error.${err.key}`, { field: err.field, ...err.vars }) : problemText(t, err));

  // Between the form and JSON what was filled in stays, but for a secret:
  // the JSON text starts without a command's fields that hold one.
  function toggleJson() {
    const typed = form.changed;
    convert();
    // The other way to write the same is no input.
    if (!typed) form.value.from = input(form.value);
  }

  function convert() {
    if (!known) return;
    if (!form.value.asJson) {
      form.value.json = "";
      if (!secret) {
        try {
          form.value.json = stringifyJson(toFields(known.fields, form.value.drafts, structs));
        } catch {
          // An unfinished form has no JSON yet.
        }
      }
      form.value.asJson = true;
      return;
    }
    if (form.value.json.trim() !== "") {
      let next: Record<string, Draft> | undefined;
      try {
        next = fromFields(known.fields, parseJson(form.value.json, true), structs);
      } catch {
        toast.error(t("controller.attributes.invalid_json"));
        return;
      }
      if (!next) {
        toast.error(t("controller.form.no_form"));
        return;
      }
      form.value.drafts = next;
    }
    form.value.json = "";
    form.value.asJson = false;
  }

  function payload(): unknown {
    if (!form.value.asJson && known) return known.fields.length > 0 ? toFields(known.fields, form.value.drafts, structs) : undefined;
    return form.value.json.trim() === "" ? undefined : jsonText(form.value.json);
  }

  // Takes the secrets that were sent out of the form or the JSON text.
  function dropSecrets(fields: readonly ModelField[], m: Structs, sent: { drafts: Record<string, Draft>; json: string }) {
    form.value.drafts = forgetSecrets(fields, $state.snapshot(form.value.drafts), sent.drafts, m);
    const { json } = form.value;
    if (json.trim() === "" || json !== sent.json) return;
    form.value.json = stringifyJson(withoutSecrets(fields, parseJson(json, true), m));
  }

  /** The form no longer stands for run: its end is shown beside the form. */
  function leave(run: CommandRun, end: CommandRun["end"]) {
    run.end = end;
    if (own === run) own = null;
  }

  async function send() {
    if (id === null || !loaded || sending) return;
    let body: unknown;
    try {
      body = payload();
    } catch (err) {
      toast.error(err instanceof SyntaxError ? t("controller.attributes.invalid_json") : formText(err));
      return;
    }
    const mine = seq;
    const cmd = known;
    const at = model;
    const hidden = secret;
    const sent = { drafts: $state.snapshot(form.value.drafts), json: form.value.json };
    const sentAs = input(form.value);
    const chosen = choice(form.value);
    const m = structs;
    const req = {
      endpoint: Number(form.value.endpoint),
      cluster_hex: form.value.cluster,
      command_hex: hexId(id),
      ...(body === undefined ? {} : { payload: body }),
      ...(!cmd && form.value.timed ? { timed_ms: TIMED_MS } : {}),
    };
    if (asksFirst(cmd)) {
      const ok = await confirm({
        title: t("controller.commands.confirm_title", { command: cmd?.name ?? req.command_hex }),
        body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${t(cmd ? "controller.commands.confirm_body" : "controller.commands.confirm_unknown", { endpoint: form.value.endpoint, cluster: loaded.name ?? form.value.cluster })}`,
        destructive: true,
        confirmLabel: t("controller.commands.send"),
      });
      if (!ok || mine !== seq) return;
    }
    busy = true;
    outcome = null;
    const subject = wakeSubject(t, "invoke", detail.node, { endpoint: form.value.endpoint, cluster: loaded.name ?? form.value.cluster, member: cmd?.name ?? req.command_hex });
    // What the device took is no input any more.
    const settle = () => {
      if (choice(form.value) !== chosen) return;
      const as = input(form.value) === sentAs;
      if (cmd && hidden) dropSecrets(cmd.fields, m, sent);
      if (as) form.value.from = input(form.value);
    };
    const run = (own = new CommandRun(cmd?.name ?? req.command_hex));
    runs.set(nodeId, run);
    try {
      const res = await wake.run(subject, (c, op) => c.invokeCommand(nodeId, req, op), settle);
      const answer = res.response_command_hex === undefined ? undefined : commandOf(at?.generated, parseHexId(res.response_command_hex) ?? -1);
      const got: Outcome = {
        status: res.status,
        clusterStatus: res.cluster_status,
        responseId: res.response_command_hex,
        responseName: answer?.name,
        response: res.response === undefined ? undefined : stringifyJson(answer ? redactFields(answer.fields, res.response, at ?? { structs: [] }) : res.response, 2),
      };
      if (gone || mine !== seq) leave(run, { outcome: got });
      if (mine !== seq) return;
      // Refused, it knows the secret as well.
      if (cmd && hidden && res.status !== 0) dropSecrets(cmd.fields, m, sent);
      outcome = got;
    } catch (err) {
      // A refused payload is quoted in the server's text.
      if (wake.released(err)) return leave(run, { note: t("wake.released") });
      if (wake.told(err)) return;
      const error = hidden && err instanceof ApiError && err.status === 400 ? t("controller.commands.refused_secret") : problemText(t, err);
      if (gone || mine !== seq) leave(run, { error });
      else toast.error(error);
    } finally {
      busy = false;
      if (run.end === null && runs.get(nodeId) === run) runs.delete(nodeId);
    }
  }
</script>

{#snippet answerOf(outcome: Outcome)}
  <p class="flex flex-wrap items-center gap-2">
    <span>{t("controller.commands.status")}</span>
    <ImStatus status={outcome.status} />
    {#if outcome.clusterStatus !== undefined}<span>{t("controller.commands.cluster_status", { status: hexId(outcome.clusterStatus) })}</span>{/if}
  </p>
  {#if outcome.responseId !== undefined}
    <p>{t("controller.commands.response", { command: outcome.responseName ? `${outcome.responseName} (${outcome.responseId})` : outcome.responseId })}</p>
    {#if outcome.response !== undefined}
      <pre class="overflow-x-auto rounded bg-[var(--ha-secondary-background-color)] p-2 font-mono text-xs">{outcome.response}</pre>
    {/if}
  {/if}
{/snippet}

{#if earlier && !asleep}
  <Card class="mb-4 space-y-2 p-4 text-sm" data-testid="command-earlier" aria-live="polite">
    <p class="text-[var(--ha-primary-text-color)]">{t(earlier.end ? "controller.commands.earlier" : "controller.commands.earlier_running", { command: earlier.command })}</p>
    {#if earlier.end && "outcome" in earlier.end}
      {@render answerOf(earlier.end.outcome)}
    {:else if earlier.end && "note" in earlier.end}
      <p>{earlier.end.note}</p>
    {:else if earlier.end}
      <p class="text-[var(--fui-error-text)]">{earlier.end.error}</p>
    {/if}
  </Card>
{/if}
<Card class="space-y-4 p-4">
  <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.commands.hint")}</p>
  <div class="flex flex-wrap items-center gap-2">
    <Select class="w-auto" ariaLabel={t("controller.attributes.endpoint")} value={form.value.endpoint} onValueChange={setEndpoint} options={endpointOptions} />
    <Select class="w-auto" ariaLabel={t("controller.attributes.cluster")} value={form.value.cluster} onValueChange={(v) => void setCluster(v)} options={clusterOptions} />
    {#if loaded}
      <Select class="w-auto" ariaLabel={t("controller.commands.command")} value={form.value.command} onValueChange={setCommand} options={commandOptions} />
      {#if form.value.command === OTHER}
        <Input class="w-32 font-mono" value={form.value.otherId} oninput={(e) => setOther(e.currentTarget.value)} aria-label={t("controller.commands.command_id")} placeholder="0x0000" />
      {/if}
    {/if}
  </div>
  {#if loadError}
    <ErrorState message={loadError} onRetry={() => void (form.changed ? loadCluster(form.value.cluster) : setCluster(form.value.cluster))} />
  {:else if ready}
    <form
      class="space-y-4"
      autocomplete="off"
      data-testid="command-form"
      onsubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {#if known && !form.value.asJson}
        {#each fields as f, fi (fi)}
          <ValueInput value={f.value} bind:draft={form.value.drafts[f.name]} {structs} label={f.name} optional={!f.mandatory} />
        {:else}
          <p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.commands.no_fields")}</p>
        {/each}
      {:else}
        {#if !known}<p class="text-sm text-[var(--ha-secondary-text-color)]">{t("controller.commands.unknown")}</p>{/if}
        <Input class="font-mono" type={secret ? "password" : "text"} autocomplete="off" bind:value={form.value.json} aria-label={t("controller.commands.payload")} placeholder={"{}"} />
      {/if}
      {#if !known}
        <label class="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" class="size-5 accent-[var(--ha-primary-color)]" bind:checked={form.value.timed} />
          {t("controller.form.timed")}
        </label>
      {:else if known.timed}
        <p class="text-xs text-[var(--ha-secondary-text-color)]" data-testid="command-timed">{t("controller.form.timed_hint")}</p>
      {/if}
      <div class="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={sending}>{t("controller.commands.send")}</Button>
        {#if known && fields.length > 0}
          <Button variant="ghost" onclick={toggleJson}>{t(form.value.asJson ? "controller.form.as_form" : "controller.form.as_json")}</Button>
        {/if}
      </div>
    </form>
  {/if}
  {#if outcome}
    <div class="space-y-2 text-sm" data-testid="command-result" aria-live="polite">{@render answerOf(outcome)}</div>
  {/if}
</Card>

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The input for one value of the data model, by its type: a checkbox for a
     boolean, a list for an enum, a checkbox per flag of a bitmap, a number
     with its range, a text, an octet string as hex or text, the members of
     a struct and the entries of a list; JSON for a type the model does not
     describe. An optional field has a checkbox that adds it, a nullable
     value one that makes it null. A secret is typed hidden. -->
<script lang="ts">
  import { useT } from "../../../context";
  import type { ModelBitmapMember, ModelValue } from "../../../api/client";
  import Button from "../../../kit/Button.svelte";
  import Input from "../../../kit/Input.svelte";
  import Select from "../../../kit/Select.svelte";
  import { formFields, isOpaque, newDraft, openStruct, structFields, type Draft, type Encoding, type Structs } from "./model";
  import ValueInput from "./ValueInput.svelte";

  type Props = { value: ModelValue; draft: Draft; structs: Structs; label: string; optional?: boolean; path?: string };
  let { value, draft = $bindable(), structs, label, optional = false, path = label }: Props = $props();
  const t = useT();
  const uid = $props.id();

  const range = $derived.by(() => {
    if (value.kind === "uint" || value.kind === "int" || value.kind === "float") {
      if (value.min !== undefined && value.max !== undefined) return t("controller.form.hint_range", { min: value.min, max: value.max });
    } else if (value.max_length !== undefined) {
      const key = value.kind === "list" ? "controller.form.hint_entries" : "controller.form.hint_length";
      return t(key, { min: value.min_length ?? 0, max: value.max_length });
    }
    return value.constraint ?? "";
  });

  // A value the enum does not name (a newer or a vendor's one) stays selectable.
  const enumOptions = $derived.by(() => {
    const known = (value.values ?? []).map((e) => ({ value: String(e.value), label: `${e.name} (${e.value})` }));
    return draft.text === "" || known.some((o) => o.value === draft.text) ? known : [...known, { value: draft.text, label: draft.text }];
  });

  const bits = $derived(/^\d+$/.test(draft.text) ? BigInt(draft.text) : 0n);
  const mask = (m: ModelBitmapMember) => ((1n << BigInt(m.width)) - 1n) << BigInt(m.bit);
  const memberValue = (m: ModelBitmapMember) => (bits & mask(m)) >> BigInt(m.bit);
  function setMember(m: ModelBitmapMember, v: bigint) {
    draft.text = String((bits & ~mask(m)) | ((v << BigInt(m.bit)) & mask(m)));
  }

  function setOn(on: boolean) {
    draft.on = on;
    if (on && !draft.isNull) openStruct(value, draft, structs);
  }
  function setNull(isNull: boolean) {
    draft.isNull = isNull;
    if (!isNull) openStruct(value, draft, structs);
  }

  const CHECK = "size-5 shrink-0 accent-[var(--ha-primary-color)]";
  const MUTED = "text-xs text-[var(--ha-secondary-text-color)]";
  const shown = $derived(draft.on && !draft.isNull);
</script>

<div class="space-y-1" data-testid={`field-${path}`}>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
    {#if optional}
      <label class="flex min-h-9 items-center gap-2">
        <input type="checkbox" class={CHECK} checked={draft.on} onchange={(e) => setOn(e.currentTarget.checked)} aria-label={t("controller.form.include", { field: path })} />
        <span class="font-medium text-[var(--ha-primary-text-color)]">{label}</span>
      </label>
    {:else}
      <span id={`${uid}-label`} class="font-medium text-[var(--ha-primary-text-color)]">{label}</span>
    {/if}
    <span class={MUTED}>{value.type}{range && !value.secret ? ` · ${range}` : ""}</span>
    {#if draft.on && value.nullable}
      <label class="flex min-h-9 items-center gap-2 text-xs">
        <input type="checkbox" class={CHECK} checked={draft.isNull} onchange={(e) => setNull(e.currentTarget.checked)} aria-label={t("controller.form.null", { field: path })} />
        null
      </label>
    {/if}
  </div>
  {#if shown}
    {#if isOpaque(value)}
      <Input class="max-w-md font-mono" type={value.secret ? "password" : "text"} autocomplete="off" bind:value={draft.text} aria-label={path} placeholder={t("controller.form.json_placeholder")} />
    {:else if value.kind === "bool"}
      <input type="checkbox" class={CHECK} bind:checked={draft.flag} aria-label={path} />
    {:else if value.kind === "enum" && enumOptions.length > 0}
      <Select class="max-w-md" ariaLabel={path} value={draft.text} onValueChange={(v) => (draft.text = v)} options={enumOptions} />
    {:else if value.kind === "bitmap" && value.members?.length}
      <div class="flex flex-wrap gap-x-4 gap-y-1">
        {#each value.members as m, mi (mi)}
          <label class="flex min-h-9 items-center gap-2 text-sm">
            {#if m.width === 1}
              <input type="checkbox" class={CHECK} checked={memberValue(m) === 1n} onchange={(e) => setMember(m, e.currentTarget.checked ? 1n : 0n)} aria-label={`${path}.${m.name}`} />
            {:else}
              <Input
                class="w-20"
                inputmode="numeric"
                value={String(memberValue(m))}
                onchange={(e) => {
                  const text = e.currentTarget.value.trim();
                  if (/^\d+$/.test(text) && BigInt(text) < 1n << BigInt(m.width)) setMember(m, BigInt(text));
                  else e.currentTarget.value = String(memberValue(m));
                }}
                aria-label={`${path}.${m.name}`}
              />
            {/if}
            {m.name}
          </label>
        {/each}
      </div>
    {:else if value.kind === "bytes"}
      <div class="flex flex-wrap items-center gap-2">
        <Select
          class="w-auto"
          ariaLabel={t("controller.form.encoding_of", { field: path })}
          placeholder={t("controller.form.encoding_choose")}
          value={draft.encoding}
          onValueChange={(v) => (draft.encoding = v as Encoding)}
          options={[
            { value: "hex", label: t("controller.form.encoding_hex") },
            { value: "text", label: t("controller.form.encoding_text") },
          ]}
        />
        <Input class="max-w-md font-mono" type={value.secret ? "password" : "text"} autocomplete="off" bind:value={draft.text} aria-label={path} />
      </div>
    {:else if value.kind === "list"}
      <div class="space-y-2 border-l-2 border-[var(--ha-divider-color)] pl-3">
        {#each draft.items as _item, i (i)}
          <div class="flex items-start gap-2">
            <div class="min-w-0 flex-1">
              <ValueInput value={value.entry!} bind:draft={draft.items[i]} {structs} label={String(i + 1)} path={`${path}[${i}]`} />
            </div>
            <Button size="sm" variant="ghost" onclick={() => draft.items.splice(i, 1)} aria-label={t("controller.form.remove_entry", { field: `${path}[${i}]` })}>{t("controller.form.remove")}</Button>
          </div>
        {/each}
        <Button size="sm" variant="outline" onclick={() => draft.items.push(newDraft(value.entry!, structs))} aria-label={t("controller.form.add_entry", { field: path })}>{t("controller.form.add")}</Button>
      </div>
    {:else if value.kind === "struct"}
      {#if draft.fields}
        <div class="space-y-3 border-l-2 border-[var(--ha-divider-color)] pl-3">
          {#each formFields(structFields(value, structs)) as f, fi (fi)}
            <ValueInput value={f.value} bind:draft={draft.fields[f.name]} {structs} label={f.name} optional={!f.mandatory} path={`${path}.${f.name}`} />
          {/each}
        </div>
      {/if}
    {:else}
      <Input
        class="max-w-md"
        type={value.secret ? "password" : "text"}
        inputmode={value.kind === "string" ? undefined : value.kind === "uint" ? "numeric" : "text"}
        autocomplete="off"
        bind:value={draft.text}
        aria-label={path}
      />
    {/if}
  {/if}
</div>

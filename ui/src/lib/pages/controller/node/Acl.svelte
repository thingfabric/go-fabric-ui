<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- The node's access control entries of our fabric: read, edit, write
     back as one list. Saving a list without an Administer entry for this
     controller locks it out; the page asks first. An entry is added with
     CASE or Group authentication only; a PASE entry the node
     holds is shown, and an entry the page cannot name (unknown) has to be
     removed before the list is saved (0.10.0). The write holds only while
     the node's list is the one that was read (data_version, 0.30.0): when
     somebody else changed it, the page reads it again and puts the edit on
     it, marked as not saved. A list the node refuses leaves the edit too, with
     the node's status beside it. -->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { useFabricUI } from "../../../context";
  import { sendAwake, wakeSubject } from "../wake-subject";
  import { problemText } from "../../problem";
  import { isConflict, type AclEntry, type AclEntryList, type AclEntryWrite, type ControllerNodeDetail } from "../../../api/client";
  import { imStatusText } from "../../../kit/im-status";
  import { keep, rebase, without, writable } from "./acl-edit";
  import Badge from "../../../kit/Badge.svelte";
  import Button from "../../../kit/Button.svelte";
  import Card from "../../../kit/Card.svelte";
  import EmptyState from "../../../kit/EmptyState.svelte";
  import ErrorState from "../../../kit/ErrorState.svelte";
  import Input from "../../../kit/Input.svelte";
  import LoadingState from "../../../kit/LoadingState.svelte";
  import Select from "../../../kit/Select.svelte";
  import { hexId, MAX_ENDPOINT, nodeWithId, parseHexId, parseUint16 } from "../format";
  import { named } from "../../../i18n";
  import { controllerNodeScope, draft } from "../../../unsaved.svelte";
  import { followEpoch } from "../../follow.svelte";
  import { inOrder } from "../../../reads";

  let { nodeId: shown, detail, returns = 0 }: { nodeId: string; detail: ControllerNodeDetail; returns?: number } = $props();
  // What this tab asks for goes to its own node, also once the page shows another.
  const nodeId = untrack(() => shown);
  const { t, toast, confirm, client, controller, unsaved, wake } = useFabricUI();

  const scope = controllerNodeScope(nodeId);
  // The list as it was read, and as the page shows it with the edit. passed:
  // a write ended that read may be older than.
  type Edit = { read: AclEntryList | null; entries: AclEntry[] | null; passed?: boolean };
  const differ = (a: AclEntry[], b: AclEntry[]) => without(a, b).length > 0 || without(b, a).length > 0;
  const isEdited = ({ read, entries }: Edit) => !!read && !!entries && differ(read.entries, entries);
  const edit = draft<Edit>(unsaved, { scope, key: "acl", initial: () => ({ read: null, entries: null }), changed: isEdited, name: () => t("unsaved.name.acl") });
  const read = $derived(edit.value.read);
  const entries = $derived(edit.value.entries);
  // Somebody else changed the list: the last write was not done.
  let conflict = $state(false);
  // The status the node refused the last write with.
  let refused = $state<number | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);

  const PRIVILEGES = ["view", "proxy_view", "operate", "manage", "administer"] as const;
  // The add form's modes: no PASE.
  const MODES = ["case", "group"] as const;
  const entry = draft(unsaved, {
    scope,
    key: "acl-entry",
    initial: () => ({ privilege: "operate" as AclEntryWrite["privilege"], authMode: "case" as (typeof MODES)[number], subjects: "", targetCluster: "", targetEndpoint: "" }),
    changed: (v) => [v.subjects, v.targetCluster, v.targetEndpoint].some((x) => x.trim() !== ""),
    name: () => t("unsaved.name.acl"),
  });

  const added = $derived(read && entries ? without(entries, read.entries) : []);
  const dirty = $derived(edit.changed);

  let gone = false;
  onDestroy(() => (gone = true));

  const reads = inOrder();

  async function load(quiet = false) {
    if (!quiet) error = null;
    const turn = reads.next();
    try {
      const now = await client.nodeAcl(nodeId);
      // What was edited since a quiet read began is not its to replace.
      if ((quiet && edit.changed) || !turn.take()) return;
      edit.value = { read: now, entries: now.entries };
      conflict = false;
      refused = null;
      error = null;
    } catch (err) {
      if (!quiet && (turn.newest || !entries)) error = problemText(t, err);
    }
  }
  // An edit kept from an earlier visit goes onto the list as it is now.
  onMount(() => void (edit.changed ? follow() : load()));
  followEpoch(
    () => controller.gapEpoch + returns,
    () => (edit.value.passed ? rebaseOnNow() : edit.changed || busy ? undefined : load(true)),
  );
  $effect(() => {
    if (edit.value.passed) untrack(() => void rebaseOnNow());
  });

  function add() {
    const { privilege, authMode, subjects, targetCluster, targetEndpoint } = entry.value;
    const subs = subjects.split(/[\s,]+/).filter(Boolean);
    if (subs.some((s) => !/^(0x)?[0-9a-f]{1,16}$/i.test(s))) {
      toast.error(t("controller.acl.invalid_subject"));
      return;
    }
    const target: AclEntry["targets"][number] = {};
    if (targetCluster.trim()) {
      const c = parseHexId(targetCluster);
      if (c === null) {
        toast.error(t("controller.acl.invalid_target"));
        return;
      }
      target.cluster_hex = hexId(c);
    }
    if (targetEndpoint.trim()) {
      const ep = parseUint16(targetEndpoint, MAX_ENDPOINT);
      if (ep === null) {
        toast.error(t("controller.acl.invalid_target"));
        return;
      }
      target.endpoint = ep;
    }
    const e: AclEntryWrite = {
      privilege,
      auth_mode: authMode,
      subjects_hex: subs.map((s) => s.replace(/^0x/i, "").toUpperCase().padStart(16, "0")),
      targets: Object.keys(target).length ? [target] : [],
    };
    edit.value.entries = [...(entries ?? []), e];
    Object.assign(entry.value, { subjects: "", targetCluster: "", targetEndpoint: "" });
  }

  function remove(i: number) {
    edit.value.entries = (entries ?? []).filter((_, j) => j !== i);
  }

  // Does the list keep this controller's Administer access? An entry for
  // every subject does; one naming subjects only when the own id is known
  // and among them, so an unknown id asks. And the entry has to reach the
  // list itself: the AccessControl cluster on endpoint 0.
  function keepsUs(list: AclEntry[]): boolean {
    const own = controller.status?.node_id_hex;
    return list.some(
      (e) =>
        e.privilege === "administer" &&
        e.auth_mode === "case" &&
        (e.subjects_hex.length === 0 || (!!own && e.subjects_hex.includes(own))) &&
        (e.targets.length === 0 || e.targets.some(coversAcl)),
    );
  }

  const ACCESS_CONTROL = 0x001f;
  // A target by device type does not count: which endpoints it means is the node's to say.
  const coversAcl = (g: AclEntry["targets"][number]) =>
    g.device_type_hex === undefined && (g.endpoint ?? 0) === 0 && (g.cluster_hex === undefined || parseInt(g.cluster_hex, 16) === ACCESS_CONTROL);

  async function save() {
    // Without a version the node cannot tell that the list is an old one.
    if (edit.value.passed && edit.value.read?.data_version === undefined) {
      try {
        await rebaseOnNow(true);
      } catch (err) {
        toast.error(problemText(t, err));
        return;
      }
    }
    const { read: from, entries: sent } = edit.value;
    if (!from || !sent) return;
    // A list the write cannot take is refused before the lock-out
    // question: nothing would be written to confirm.
    const list = writable(sent);
    if (!list) {
      toast.error(t("controller.acl.unknown_entry"));
      return;
    }
    if (!keepsUs(sent)) {
      const ok = await confirm({ title: t("controller.acl.lockout"), body: `${t("controller.node.question", { node: nodeWithId(detail.node) })} ${t("controller.acl.lockout_body")}`, destructive: true, confirmLabel: t("common.save") });
      if (!ok) return;
    }
    await write(from, sent, list, true);
  }

  // Writes sent, edited from the list from and confirmed. again: once more
  // where only the version moved.
  async function write(from: AclEntryList, sent: AclEntry[], list: AclEntryWrite[], again: boolean): Promise<void> {
    const version = from.data_version;
    busy = true;
    try {
      const { answer: res, waited } = await sendAwake(wake, wakeSubject(t, "acl", detail.node), (c, op) => c.setNodeAcl(nodeId, list, version, op), () => settle(from, sent));
      if (res.status === 0) {
        if (!waited) toast.success(t("controller.acl.saved"));
        reads.drop();
        await (edit.changed ? rebaseOnNow() : load());
        return;
      }
      if (!waited) toast.error(t("controller.attributes.write_status", { status: imStatusText(res.status) }));
      refused = res.status;
      await afterRefusal();
    } catch (err) {
      const now = isConflict(err) && version !== undefined ? await follow(version) : null;
      const same = now !== null && !differ(now.entries, from.entries);
      if (same && again) return await write(now, sent, list, false);
      // The list as it is now says it, where the page is still open.
      if ((!now || same || gone) && !wake.told(err)) toast.error(problemText(t, err));
    } finally {
      busy = false;
    }
  }

  // The node took sent, edited from the list from; what was edited since stays.
  // Whether a list read since has it, only another read tells.
  function settle(from: AclEntryList, sent: AclEntry[]) {
    const { read, entries } = edit.value;
    if (read === from) edit.value = { read: { ...from, entries: sent }, entries };
    else if (read) edit.value.passed = true;
  }

  // Reads the list again and puts the edit on it. loud: throws where it cannot be read.
  async function rebaseOnNow(loud = false): Promise<void> {
    const turn = reads.next();
    let now: AclEntryList;
    try {
      now = await client.nodeAcl(nodeId);
    } catch (err) {
      if (loud) throw err;
      return;
    }
    const was = edit.value;
    if (turn.take() && was.read && was.entries) edit.value = { read: now, entries: rebase(was.read.entries, was.entries, now.entries) };
  }

  // After a list the node refused: reads what it holds now and keeps the edit.
  // A list that cannot be read stays as it was.
  async function afterRefusal() {
    const turn = reads.next();
    const now = await client.nodeAcl(nodeId).catch(() => null);
    const was = edit.value;
    if (!now || !turn.take() || !was.read || !was.entries) return;
    edit.value = { read: now, entries: keep(was.read.entries, was.entries, now.entries) };
  }

  // Reads the list again and puts the edit on it, after a write refused as
  // outdated (version: the one the write was made for) or a page that was left.
  // The list as it is held then; null when its version did not move, or it
  // cannot be read: a refusal then has another reason, or the edit stays as it is.
  async function follow(version = edit.value.read?.data_version): Promise<AclEntryList | null> {
    const turn = reads.next();
    let now: AclEntryList;
    try {
      now = await client.nodeAcl(nodeId);
    } catch {
      return null;
    }
    if (!turn.take()) return null;
    const was = edit.value;
    const moved = !was.read || differ(now.entries, was.read.entries);
    if (version === undefined ? !moved : now.data_version === version) return null;
    edit.value = { read: now, entries: was.read && was.entries ? rebase(was.read.entries, was.entries, now.entries) : now.entries };
    refused = null;
    // An edit the list has already was most likely our own write.
    if (moved) conflict = edit.changed;
    return edit.value.read;
  }

  const privilegeOptions = $derived(PRIVILEGES.map((p) => ({ value: p, label: t(`controller.acl.privilege.${p}`) })));
  const modeOptions = $derived(MODES.map((m) => ({ value: m, label: t(`controller.acl.mode.${m}`) })));
</script>

{#if error}
  <ErrorState message={error} retryLabel={t("controller.links.read_again")} onRetry={() => void load()} />
{:else if !entries}
  <LoadingState message={t("common.loading")} />
{:else}
  <div class="space-y-4">
    {#if conflict}
      <p class="rounded border border-[var(--ha-warning-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="acl-conflict">
        {t("controller.list.conflict")}
        {#if dirty}{t("controller.acl.conflict_edit")}{/if}
      </p>
    {/if}
    {#if refused !== null}
      <p class="rounded border border-[var(--ha-error-color)] p-3 text-sm text-[var(--ha-primary-text-color)]" role="alert" data-testid="acl-refused">
        {t("controller.list.refused", { status: imStatusText(refused) })}
      </p>
    {/if}
    <Card class="p-4">
      {#if entries.length === 0}
        <EmptyState message={t("controller.acl.empty")} />
      {:else}
        <ul class="divide-y divide-[var(--ha-divider-color)]" data-testid="acl-entries">
          {#each entries as e, i (i)}
            <li class="flex flex-wrap items-center gap-2 py-2 text-sm">
              <Badge variant={e.privilege === "administer" ? "warning" : "default"}>{named(t, `controller.acl.privilege.${e.privilege}`, e.privilege)}</Badge>
              <Badge variant="muted">{named(t, `controller.acl.mode.${e.auth_mode}`, e.auth_mode)}</Badge>
              <span class="font-mono text-xs">{e.subjects_hex.length ? e.subjects_hex.map((s) => "0x" + s).join(", ") : t("controller.acl.any_subject")}</span>
              <span class="text-xs text-[var(--ha-secondary-text-color)]">
                {e.targets.length
                  ? e.targets.map((x) => [x.endpoint !== undefined ? t("controller.endpoints.endpoint", { number: x.endpoint }) : "", x.cluster_hex ?? "", x.device_type_hex ?? ""].filter(Boolean).join(" ")).join("; ")
                  : t("controller.acl.whole_node")}
              </span>
              {#if added.includes(e)}<Badge variant="warning">{t("controller.list.unsaved")}</Badge>{/if}
              <Button size="sm" variant="ghost" class="ml-auto text-[var(--fui-error-text)]" disabled={busy} onclick={() => remove(i)}>{t("common.remove")}</Button>
            </li>
          {/each}
        </ul>
      {/if}
    </Card>
    <Card class="p-4">
      <h3 class="mb-2 font-medium text-[var(--ha-primary-text-color)]">{t("controller.acl.add")}</h3>
      <div class="flex flex-wrap items-center gap-2">
        <Select class="w-auto" ariaLabel={t("controller.acl.privilege_label")} value={entry.value.privilege} onValueChange={(v) => (entry.value.privilege = v as AclEntryWrite["privilege"])} options={privilegeOptions} />
        <Select class="w-auto" ariaLabel={t("controller.acl.mode_label")} value={entry.value.authMode} onValueChange={(v) => (entry.value.authMode = v as (typeof MODES)[number])} options={modeOptions} />
        <Input class="w-64 font-mono" bind:value={entry.value.subjects} placeholder={t("controller.acl.subjects")} aria-label={t("controller.acl.subjects")} />
        <Input class="w-28 font-mono" bind:value={entry.value.targetCluster} placeholder={t("controller.acl.target_cluster")} aria-label={t("controller.acl.target_cluster")} />
        <Input class="w-24" bind:value={entry.value.targetEndpoint} placeholder={t("controller.acl.target_endpoint")} aria-label={t("controller.acl.target_endpoint")} inputmode="numeric" />
        <Button variant="outline" disabled={busy} onclick={add}>{t("controller.acl.add_entry")}</Button>
      </div>
      <div class="mt-3 flex gap-2">
        <Button disabled={!dirty || busy} onclick={() => void save()}>{t("common.save")}</Button>
        <Button variant="ghost" disabled={!dirty || busy} onclick={() => void load()}>{t("controller.acl.discard")}</Button>
      </div>
    </Card>
  </div>
{/if}

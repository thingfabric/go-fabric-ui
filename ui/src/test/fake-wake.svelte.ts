// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// A context's Wake whose entries a test sets, and which sends every request
// at once as one that waits.
import { vi } from "vitest";
import type { Wake, WakeCancel, WakeEntry, WakeSubject } from "../lib/wake.svelte";
import type { TestUI } from "./support";

export function fakeWake(ui: TestUI) {
  let entries = $state.raw<WakeEntry[]>([]);
  const subjects: WakeSubject[] = [];
  const unmount = vi.fn();
  const mount = vi.fn(() => unmount);
  const wake: Wake = {
    get entries() {
      return entries;
    },
    offers: true,
    async run(subject, request, settle) {
      subjects.push(subject);
      const answer = await request(ui.client, "op-1");
      if (!(answer as { status?: number } | undefined)?.status) settle?.();
      return answer;
    },
    told: () => false,
    released: () => false,
    mount,
  };
  ui.wake = wake;
  return {
    wake,
    subjects,
    mount,
    unmount,
    show: (...now: WakeEntry[]) => (entries = now),
  };
}

export function wakeEntry(more: Partial<WakeEntry> = {}): WakeEntry {
  return {
    id: "op-1",
    subject: { kind: "invoke", node: "0000000000000011", nodeName: "Front door", what: "Unlock" },
    own: true,
    state: "waiting",
    left: 900,
    wait: vi.fn(),
    cancel: vi.fn(async (): Promise<WakeCancel> => "nothing_sent"),
    dismiss: vi.fn(),
    ...more,
  };
}

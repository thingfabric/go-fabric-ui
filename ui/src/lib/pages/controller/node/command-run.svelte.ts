// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The commands whose form was left before the device answered, for another
// tab or another command. That ends no request: the page says what is on its
// way, sends nothing beside it, and shows how it ended.
import { SvelteMap } from "svelte/reactivity";
import type { ControllerStore } from "../../../controller-store.svelte";

/** What the device answered; secrets in the response are replaced. */
export interface Outcome {
  status: number;
  clusterStatus?: number;
  responseId?: string;
  responseName?: string;
  response?: string;
}

export class CommandRun {
  /** The answer, or why there is none; note: no failure, but the answer will not come. Null while it runs. */
  end = $state.raw<{ outcome: Outcome } | { error: string } | { note: string } | null>(null);
  /** The command's name, or its id. */
  readonly command: string;
  constructor(command: string) {
    this.command = command;
  }
}

/** One per node: the last command sent, until its end was shown. */
export type CommandRuns = SvelteMap<string, CommandRun>;

const held = new WeakMap<ControllerStore, CommandRuns>();

/** The commands of a controller's nodes, by node id; a sign-out forgets them. */
export function commandRunsOf(controller: ControllerStore): CommandRuns {
  let runs = held.get(controller);
  if (!runs) {
    const made: CommandRuns = new SvelteMap();
    controller.onReset(() => made.clear());
    held.set(controller, (runs = made));
  }
  return runs;
}

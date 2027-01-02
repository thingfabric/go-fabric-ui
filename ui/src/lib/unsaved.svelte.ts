// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The input that was not sent yet. It belongs to the object it is about, not
// to the component that shows it: a page that is hidden, denied or replaced
// by an error keeps it, and one question covers all of it. In memory only; a
// draft may hold a secret, which names() never says.
import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";

/** The unsaved input of a context (FabricUI.unsaved). */
export interface Unsaved {
  /** Whether there is unsaved input, in scope or anywhere; reactive. */
  any(scope?: string): boolean;
  /** What is unsaved, in the page's language; never a secret. */
  names(scope?: string): string[];
  /**
   * Drops the input; a page that shows it starts from what it read. Without
   * a scope everything held goes, also what does not count as unsaved, such
   * as a code on its way.
   */
  discard(scope?: string): void;
}

export interface DraftSpec<T> {
  /** What the input is about (nodeScope, controllerNodeScope, "controller/settings", …); moving inside a scope asks nothing. */
  scope: string;
  /** The draft within its scope. */
  key: string;
  /** The value without input. */
  initial: () => T;
  /**
   * Whether the value is input that would be lost: a button sends it and it
   * differs from `from`, the initial value it started as. It is asked after
   * the component is gone: it compares its arguments, no state of the
   * component.
   */
  changed: (value: T, from: T) => boolean;
  /** What the question calls it, no secret; as changed, without state of the component. */
  name: (value: T) => string;
}

export interface Draft<T> {
  /** The input, deeply reactive. */
  value: T;
  /** Whether it counts as unsaved. */
  readonly changed: boolean;
  /** Back to the initial value: it was sent, or taken back. */
  clear(): void;
}

/** The scope of a node of the node family; without a key the default node's. */
export const nodeScope = (key?: string) => `node:${key ?? ""}`;
/** The scope of a node the controller commissioned. */
export const controllerNodeScope = (nodeIdHex: string) => `controller/node/${nodeIdHex}`;

class Entry<T> implements Draft<T> {
  value = $state() as T;
  private from = $state.raw() as T;
  spec: DraftSpec<T>;
  constructor(spec: DraftSpec<T>) {
    this.spec = spec;
    this.clear();
  }
  get changed(): boolean {
    return this.spec.changed(this.value, this.from);
  }
  clear(): void {
    this.value = this.from = this.spec.initial();
  }
}

class Register implements Unsaved {
  private readonly entries = new SvelteMap<string, Entry<unknown>>();

  private of(scope?: string): Entry<unknown>[] {
    return [...this.entries.values()].filter((e) => (scope === undefined || e.spec.scope === scope) && e.changed);
  }
  any(scope?: string): boolean {
    return this.of(scope).length > 0;
  }
  names(scope?: string): string[] {
    return this.of(scope).map((e) => e.spec.name(e.value));
  }
  discard(scope?: string): void {
    untrack(() => (scope === undefined ? [...this.entries.values()] : this.of(scope))).forEach((e) => e.clear());
  }
  draft<T>(spec: DraftSpec<T>): Draft<T> {
    return untrack(() => {
      const id = JSON.stringify([spec.scope, spec.key]);
      const held = this.entries.get(id) as Entry<T> | undefined;
      if (held) {
        held.spec = spec;
        // Without input the value follows what is there now.
        if (!held.changed) held.clear();
        return held;
      }
      const e = new Entry(spec);
      this.entries.set(id, e as Entry<unknown>);
      return e;
    });
  }
}

/** A register of its own: one per context. */
export function createUnsaved(): Unsaved {
  return new Register();
}

/**
 * The draft of spec's scope and key in the register, the same one on every
 * visit until it is cleared or discarded. For the pages and the stores of
 * this package; a host reads Unsaved.
 */
export function draft<T>(unsaved: Unsaved, spec: DraftSpec<T>): Draft<T> {
  return (unsaved as Register).draft(spec);
}

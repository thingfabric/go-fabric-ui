// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// happy-dom lays nothing out, so its IntersectionObserver never reports.
import { vi } from "vitest";

/**
 * An IntersectionObserver by the test's word: shows says which elements are
 * in view, and look() reports again after it changed. vi.unstubAllGlobals ends it.
 */
export function stubInView(shows: (el: Element) => boolean = () => true): { look(): void } {
  const watched = new Map<Element, IntersectionObserverCallback>();
  const report = (el: Element, fn: IntersectionObserverCallback) => fn([{ target: el, isIntersecting: shows(el) } as IntersectionObserverEntry], {} as IntersectionObserver);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      private readonly mine: Element[] = [];
      constructor(private readonly fn: IntersectionObserverCallback) {}
      observe(el: Element) {
        this.mine.push(el);
        watched.set(el, this.fn);
        queueMicrotask(() => watched.has(el) && report(el, this.fn));
      }
      disconnect() {
        for (const el of this.mine) watched.delete(el);
      }
    },
  );
  return { look: () => [...watched].forEach(([el, fn]) => report(el, fn)) };
}

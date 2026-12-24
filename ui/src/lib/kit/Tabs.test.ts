// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// Tabs: route tabs are a navigation with aria-current, button tabs follow
// the tab pattern with a roving tabindex and arrow keys.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import Tabs from "./Tabs.svelte";

afterEach(cleanup);

describe("Tabs", () => {
  it("renders route tabs as links in a navigation, the active one aria-current, no tab role", () => {
    render(Tabs, {
      items: [
        { key: "a", label: "A", href: "#/a" },
        { key: "b", label: "B", href: "#/b" },
      ],
      active: "b",
      ariaLabel: "Pages",
    });
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    const nav = screen.getByRole("navigation", { name: "Pages" });
    const links = [...nav.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual([null, "page"]);
  });

  it("gives button tabs a roving tabindex and moves focus with the arrow keys", async () => {
    const onSelect = vi.fn();
    render(Tabs, {
      items: [
        { key: "a", label: "A" },
        { key: "b", label: "B" },
        { key: "c", label: "C" },
      ],
      active: "a",
      onSelect,
    });
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1"]);
    tabs[0].focus();
    await fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[1]);
    await fireEvent.keyDown(tabs[1], { key: "End" });
    expect(document.activeElement).toBe(tabs[2]);
    await fireEvent.keyDown(tabs[2], { key: "ArrowRight" });
    expect(document.activeElement).toBe(tabs[0]);
    await fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tabs[2]);
  });
});

// Five tabs of 100 px in a bar of 250 px: happy-dom has no layout, so the
// boxes are given here, moved by the bar's scroll position.
describe("Tabs: the active tab is in view", () => {
  const own = { scrollTo: HTMLElement.prototype.scrollTo, scrollIntoView: HTMLElement.prototype.scrollIntoView };
  const items = ["a", "b", "c", "d", "e"].map((key) => ({ key, label: key.toUpperCase() }));
  let scrolled = 0;
  let reduced = false;
  const scrollTo = vi.fn((o: ScrollToOptions) => {
    scrolled = Math.min(250, Math.max(0, o.left ?? 0));
  });
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrolled = 0;
    reduced = false;
    scrollTo.mockClear();
    scrollIntoView.mockClear();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const at = items.findIndex((i) => i.label === this.textContent?.trim());
      return at < 0 ? new DOMRect(0, 0, 250, 40) : new DOMRect(at * 100 - scrolled, 0, 100, 40);
    });
    vi.spyOn(HTMLElement.prototype, "scrollLeft", "get").mockImplementation(() => scrolled);
    HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    vi.spyOn(window, "matchMedia").mockImplementation((q) => ({ matches: reduced && q.includes("reduce") }) as MediaQueryList);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(HTMLElement.prototype, own);
  });

  it("scrolls the bar, not the page, to a tab out of view, at once on opening and smoothly on a change", async () => {
    const r = render(Tabs, { items, active: "d" });
    expect(scrollTo.mock.calls).toEqual([[{ left: 225, behavior: "instant" }]]);
    await r.rerender({ items, active: "a" });
    expect(scrollTo).toHaveBeenLastCalledWith({ left: -75, behavior: "smooth" });
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("does the same for a bar of links", () => {
    render(Tabs, { items: items.map((i) => ({ ...i, href: `#/${i.key}` })), active: "e" });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("does not animate when the user asked for reduced motion", async () => {
    reduced = true;
    const r = render(Tabs, { items, active: "a" });
    await r.rerender({ items, active: "e" });
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 325, behavior: "instant" });
  });

  it("leaves the bar alone for a tab in view and for a list built anew with the same tabs", async () => {
    const r = render(Tabs, { items, active: "a" });
    await r.rerender({ items, active: "b" });
    expect(scrollTo).not.toHaveBeenCalled();
    scrolled = 250;
    await r.rerender({ items: items.map((i) => ({ ...i })), active: "b" });
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

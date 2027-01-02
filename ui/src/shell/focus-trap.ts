// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// A modal's keyboard handling for the shell's dialogs: on mount the focus
// moves into the dialog (to the element marked data-autofocus, else the
// first control), Tab and Shift+Tab stay inside, Escape calls onEscape,
// and when the dialog goes the focus returns to where it was.
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function trapFocus(node: HTMLElement, onEscape: () => void): () => void {
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const focusables = () => [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = node.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0];
  first?.focus();

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onEscape();
      return;
    }
    if (e.key !== "Tab") return;
    const list = focusables();
    if (list.length === 0) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : i === list.length - 1 || i < 0 ? 0 : i + 1;
    e.preventDefault();
    list[next].focus();
  }
  node.addEventListener("keydown", onKey);
  return () => {
    node.removeEventListener("keydown", onKey);
    // Not before the frame behind the dialog can take it, and not from a dialog that followed.
    queueMicrotask(() => {
      const at = document.activeElement;
      if (before?.isConnected && (!at || at === document.body || !at.isConnected)) before.focus();
    });
  };
}

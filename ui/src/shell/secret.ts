// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// Where the shell keeps the host's admin secret (contract 0.18.0): in the
// tab's sessionStorage, under the path the page is served at. Two hosts
// behind one proxy share an origin and so a storage; each is sent only the
// secret entered on its own page. A storage that is refused (a sandboxed
// frame) keeps nothing: the page asks once per load.

/** The storage key of this page's host: the path the API's "./api/v1" resolves against. */
export function secretKey(): string {
  return `fabric-ui.admin-secret:${new URL(".", document.baseURI).pathname}`;
}

/**
 * Whether a header can carry the entry and the host can have such a secret:
 * visible ASCII, as Options.AdminSecret requires. fetch throws on anything
 * beyond it before it sends, so no answer would ever refuse it.
 */
export function sendable(secret: string): boolean {
  return /^[\x21-\x7e]+$/.test(secret);
}

/** The secret kept for this host, or null. */
export function storedSecret(): string | null {
  try {
    const s = sessionStorage.getItem(secretKey());
    return s !== null && sendable(s) ? s : null;
  } catch {
    return null;
  }
}

/** Keeps the secret for the tab's life; null drops it. */
export function keepSecret(secret: string | null): void {
  try {
    if (secret) sessionStorage.setItem(secretKey(), secret);
    else sessionStorage.removeItem(secretKey());
  } catch {
    // not kept: asked again on the next load
  }
}

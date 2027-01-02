// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @thingfabric/fabric-ui — the pages, the context they read, the client, the
// translator and the theme. Subpath exports: ./pages, ./kit, ./client,
// ./i18n, ./theme, ./theme/tokens.css.
export * from "./pages";
export * from "./context";
export * from "./api";
export { createNodeStore, errorText, type NodeStore, type LiveState, type Commissioning, type CommissioningPhase } from "./store.svelte";
export { createControllerStore, type ControllerStore, type CommissionProgress, type CommissionPhase } from "./controller-store.svelte";
export { catalogs, createTranslator, defaultT, detectLocale, format, catalogKeys, type Catalog, type Translate, type Vars } from "./i18n";
export * from "./theme";
export { renderQrSvg } from "./qr";
export type { Unsaved } from "./unsaved.svelte";
export type { Wake, WakeCancel, WakeEntry, WakeKind, WakeOutcome, WakeSubject } from "./wake.svelte";
export { UI_VERSION, type VersionRelation, type VersionState } from "./version.svelte";

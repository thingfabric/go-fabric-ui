// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The page families. Each page reads the fabric-ui context
// (provideFabricUI) and renders nothing host-specific.
export { default as NodeStatus } from "./node/Status.svelte";
export { default as NodePair } from "./node/Pair.svelte";
export { default as NodeFabrics } from "./node/Fabrics.svelte";
export { default as NodeSelection } from "./node/Selection.svelte";
export { default as NodeEndpoints } from "./node/Endpoints.svelte";
// NodeEndpointDetail is one endpoint's page; it takes the endpoint number
// as `endpoint`.
export { default as NodeEndpointDetail } from "./node/Endpoint.svelte";
export { default as NodeSurface } from "./node/Surface.svelte";
export { default as NodeDiagnostics } from "./node/Diagnostics.svelte";
export { default as NodeTopology } from "./node/Topology.svelte";
// The controller family. ControllerNode takes the node's 16-digit hex id
// as `nodeId` and, optionally, the first `tab`; ControllerNodes takes
// the `tab` list or network, and ControllerNetwork is the network tab
// alone.
export { default as ControllerNodes } from "./controller/Nodes.svelte";
export { default as ControllerNetwork } from "./controller/Network.svelte";
export { default as ControllerCommission } from "./controller/Commission.svelte";
export { default as ControllerNode } from "./controller/Node.svelte";
// The page that creates, repairs or checks a link (contract 0.28.0). It takes
// what is chosen already as `preset`; the host routes it at
// Routes.controllerLinkNew and reads the address with linkPresetOf.
export { default as ControllerLinkWizard } from "./controller/links/LinkWizard.svelte";
export { default as ControllerSettings } from "./controller/Settings.svelte";
// The controller's diagnostics (contract 0.9.0, exported from 0.11.0):
// "Page" because ControllerDiagnostics is the API type the package root
// re-exports as well.
export { default as ControllerDiagnosticsPage } from "./controller/Diagnostics.svelte";
// The controller's onboarding inventory (contract 0.13.0). Its codes are
// secrets: a host shows it only to an administrator.
export { default as ControllerInventory } from "./controller/OnboardingInventory.svelte";
// The controller's software updates (contract 0.19.0): every node's
// version, update and queue entry, and the stored images.
export { default as ControllerUpdates } from "./controller/Updates.svelte";
// The daemon's operation, beside both families: log level, log view and
// version.
export { default as Operation } from "./operation/Operation.svelte";
// The pairing hints per ecosystem, below NodePair's flow.
export { default as NodeEcosystemHints } from "./node/EcosystemHints.svelte";

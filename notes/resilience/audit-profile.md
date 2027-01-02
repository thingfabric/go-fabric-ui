# Resilience profile

Input for the owner's resilience-audit method. Describes structure and
promises, never open findings. Read at commit e5588d5 (after v0.37.0,
contract 0.30.0, go-fabric v0.52.0).

go-fabric-ui is a Go module (`fabricui`, its adapter `fabricui/gofabric`) with
embedded web pages, and the npm package `@thingfabric/fabric-ui` with the same
pages for a host's own frontend. It has no process and writes no file. "State"
is therefore what it asks the host to keep, what its handler holds while the
host runs, and what the browser holds. "Events" are what it promises the host
and the open page to survive. Hosts: go-fabric-server, go-ha2fabric,
openccu-loom. Topics are the letters of the method's catalogue.

## What a user would lose

1. Pairings: a factory reset, an erase, a node deletion or a decommissioning
   that stops half-way. Every controller or device concerned is paired again.
2. A commissioning or a device link that ends half-way: a device that is
   neither paired nor free, or a grant without its binding.
3. The selection of exposed devices, kept by the host, written through here.
4. Trust in the display: a page that shows an old state as the present one.
5. Input not yet saved: pending selection changes, access and binding drafts,
   a commissioning form.
6. The admin secret or the sort order of one browser: typed or set again.

## State

Kept by the host, through a port of this module:

| State | Where it is kept | Written when | Can it be recreated | Version mark | Code |
| --- | --- | --- | --- | --- | --- |
| Exposure selection | host's provider | Save on the selection page | by hand | the provider's matter | `provider.go` `ExposureProvider`, `handlers_exposure.go` `exposureApply` |
| Further nodes, their keys and labels | host's registry; a key stays the same across restarts | create, rename, delete | the node yes, its pairings no | the host's matter | `registry.go` `NodeRegistry` |
| Node's fabrics, access lists, counters | go-fabric's store in the host | pairing, erase, reset | only by pairing again | go-fabric's | `nodeswitch.go` `NodeSwitch`, `handlers_node.go` |
| Controller's fabric and nodes | go-fabric's store in the host | commission, decommission, label, links | only by pairing again | go-fabric's | `controller.go` `ControllerSource`, `gofabric/gofabric.go` |
| Wi-Fi and Thread credentials | host's store | settings page | by hand | the host's matter | `controller.go` `CredentialStore` |
| Diagnostic reports | host's keeper; `MemoryReports` holds them in memory | a failure or a request | no | none | `reports.go` `DiagnosticReportKeeper`, `memory_reports.go` |

Held by the handler, gone with the process:

| State | Where it is kept | Written when | Can it be recreated | Version mark | Code |
| --- | --- | --- | --- | --- | --- |
| Request token | memory, drawn per process | start | the page reads the new one | none | `handler.go` `newHandler` |
| Codes of a window the page opened | memory | window opened | open a new window | none | `handlers_pairing.go` `ephemeralWindow` |
| Running link operations and their ends | memory | link added or removed | the list shows what the devices hold | none | `handlers_links.go` `linkOperations` |
| Devices of the last discovery | memory, two minutes | discovery | search again | none | `gofabric/gofabric.go` `remember` |
| Log records and log level | host's `Operations` | always | no; the level returns to the configured one | none | `operations.go` |

Held by the browser:

| State | Where it is kept | Written when | Can it be recreated | Version mark | Code |
| --- | --- | --- | --- | --- | --- |
| Admin secret | session storage | typed | typed again | none | `ui/src/shell/secret.ts` |
| Running link operation or removal | session storage, one hour | operation started | asked from the server while it knows it | none; shape checked | `link-run.svelte.ts`, `link-removal.svelte.ts` |
| Sort order of a table | local storage | a click | a click | none; shape checked | `kit/DataTable.svelte` |
| Pending selection changes | memory of the node's store | each change | by hand | none | `store.svelte.ts` `markDirty` |
| Access list, binding and attribute drafts | memory of the page | typing | by hand | the cluster's data version, for access list and bindings | `controller/node/Acl.svelte`, `Bindings.svelte`, `Attributes.svelte` |
| Commissioning and settings forms | memory of the page | typing | by hand | none | `controller/Commission.svelte`, `Settings.svelte` |

## Supported upgrades

| From | To | Way back | Where it is promised |
| --- | --- | --- | --- |
| Contract of a minor version | a later minor: only additions, except breaks listed in `x-accepted-breaks` | not stated | `docs/contract.md`, Versioning |
| Go module of a minor version | a later minor: ports may gain required methods; the host then does not build until it follows | not stated | `CONCEPT.md`; `changelog.md` has the steps |
| npm package before 0.14.0 (`@sukramj/fabric-ui`) | `@thingfabric/fabric-ui` | not stated | `changelog.md` |
| A page opened before the host's update | the updated host | not stated | – |
| Browser storage of any release | the current one | not stated | – |

Releases exist from v0.1.0 (2026-10-25).

## Dependencies

| Needs | If it is gone at start | If it goes while running | Code |
| --- | --- | --- | --- |
| A node (host) | the family is off, or the node is "pending" and the page follows it | pending, 503 `node_pending`; its streams end | `nodeswitch.go`, `problem.go` `writeNodePending` |
| Exposure provider (host) | the page says the selection is not served | 500 with the cause in the log; the stored part takes effect | `handlers_exposure.go` |
| Controller (host) | the family is off | the error of the single request | `handlers_controller.go`, `gofabric/gofabric.go` |
| The device behind a controller request | – | 404 or 502 with the device's error; a link operation waits up to its `wait_seconds` | `handlers_controller.go`, `handlers_links.go` |
| The embedded page bundle | 503 page | – | `spa.go` |
| The server, seen from the page | the page tries again with growing pauses | the stream reconnects after 1, 2, 5, 10, 30 s, then reloads the state; what the page says meanwhile: not stated | `ui/src/shell/App.svelte`, `ui/src/lib/api/stream.ts` |
| Browser storage | works without it | works without it | `secret.ts`, `DataTable.svelte`, `link-run.svelte.ts` |

## Promises

| Event | What the documentation promises | Where |
| --- | --- | --- |
| Host restarts under an open page | the page reloads the token and repeats the call once; the stream reconnects and the state is read again | only in the code: `api/client.ts` `refreshToken`, `api/stream.ts` `openStream` |
| Browser leaves during apply, rebuild, reset, erase, node deletion or decommissioning | the work runs to its end, two minutes at most | `docs/provider.md` (apply), `docs/embedding.md` (erase, node deletion, decommissioning); for reset only the code says it: `handlers_node.go` `factoryReset` |
| A batch of selection changes fails half-way | the stored part takes effect, the error is answered | `docs/provider.md` |
| Browser or proxy leaves during a link operation | it runs on; its end can be asked for 15 minutes, not across a restart | `docs/contract.md`, An answer that did not come |
| Host stops during a link operation | the operation is cancelled and takes back what it wrote | `docs/contract.md`, `docs/embedding.md` |
| A decommissioning was interrupted | the node is marked; the administrator finishes or keeps it | `docs/contract.md` |
| Browser leaves during a commissioning | not stated | – |
| Somebody else changed an access list or a binding | the write is refused; the access list edit is put on the new list, a binding being typed stays in its fields | `docs/contract.md` |
| Two administrators change the selection | not stated | – |
| A page reads the stream too slowly | its stream ends; on reconnect it reads the state again | `docs/contract.md` |
| A node is erased, replaced or deleted | its streams end; the page follows the new node | `docs/contract.md`, `docs/embedding.md` |
| Host stops | with `Options.Done` closed every stream ends; stop order given | `docs/embedding.md`, The order of a stop |
| Page closed or left with unsaved input | not stated | – |

## Growth

| What grows with time or use | Limit | Code |
| --- | --- | --- |
| Open event streams | 64, half of them for requests without admin rights; then 503 with Retry-After | `options.go` `MaxStreams`, `stream.go` |
| Events waiting for one stream | 64, then the stream ends | `stream.go` |
| Link operations | 16 running; 32 ends for 15 minutes | `handlers_links.go` |
| Sources of wrong admin secrets | 1024 | `attempts.go` |
| Handlers of registry nodes | the nodes the registry lists | `registry.go` `registryEntries` |
| Reports in memory | bounded by `MemoryReports` | `memory_reports.go` |
| Log records on the page | 2000 | `pages/operation/log.ts` |
| Events on a node's or an endpoint's page | 500 | `controller/node/Events.svelte`, `node/Endpoint.svelte` |
| Nodes, endpoints, links in lists and graphs | not stated | `kit/DataTable.svelte`, `kit/Graph.svelte` |

## Checks that already run

| Check | Covers | Does not cover |
| --- | --- | --- |
| `go test -race` (Linux, Windows; macOS nightly), 32-bit tests, coverage floors | `TestStream_*`, `TestNodeSwitch_*`, `TestRegistry_Delete*`, `TestExposureApply_*`, `TestLinkOperation_*`, `TestHooks_*`, `TestInterruptedDecommission`: the named cases, in one process | a real host restarted; a count of goroutines after many cycles |
| `contract-check` | the contract against the newest release's | releases further back; behaviour |
| vitest: `stream*`, `store-*`, `App`, `client-errors` | reconnect, resync, a hidden tab, errors, against fakes | an old bundle against a newer server |
| Playwright smoke (Chromium) | the built pages against the example host | other browsers; a page left open for long |
| Nightly fuzzing | decoding of input | – |
| `dist-check`, `generate-check`, `version-check` | the bundle, the generated code and the versions match the source | – |

## Decided by the owner

Set on 2027-01-01. Where the code does less, it follows.

| Event | Decision |
| --- | --- |
| A node is changed, a page is left or reloaded, the host restarts, the admin right is missing for a moment | unsaved input stays in the page's memory; only the user discards it, and is asked before it is left or reloaded. Nothing is kept in browser storage, a closed tab loses it |
| Browser leaves during a commissioning | it goes on; its state can be asked for, and it can be cancelled, as with a link operation |
| Host updated under an open page | the page tells of the new version and offers "Reload". Pages of the previous minor version go on working, older ones are asked to reload |
| Connection gone | after 30 s without a sign of life the page reconnects and says "not connected, as of ..."; values stay readable. A host with its own event channel reports that channel's state |
| Two administrators change the selection | the outdated save is refused with a notice, the edit is kept |
| A device is broken or was reset | a confirmed local removal, which says that the device keeps its fabric until a factory reset |
| A device joined, and its commissioning ended with an error afterwards | it is not shown as failed |

## Accepted by decision

| Limit | Where it is recorded |
| --- | --- |
| The ends of link operations are not kept across a restart | `docs/contract.md` |
| A changed log level holds until the restart | `operations.go` `Operations` |
| Ports gain required methods in a minor version | `CONCEPT.md` |
| A host that rebuilds its endpoints on its own publishes `endpoints_changed`, or the page's notice stays | `docs/embedding.md` |
| Whether a batch of selection changes is atomic is the host's decision | `docs/provider.md` |
| A stream is filtered by the right it was opened with | only in the code: `store.svelte.ts` `reopenOnNewToken` |

## Slices

Paths without a prefix are in `fabricui/`; `pages/`, `kit/`, `api/` and the
stores are in `ui/src/lib/`.

| # | Slice (event, process) | Files | Catalogue topics | Last audit |
| --- | --- | --- | --- | --- |
| 1 | Host and pages are updated, a page stays open | `contract/`, `internal/api`, `internal/`, `strict.go`, `problem.go`, `spa.go`, `options.go`, `ui/vite.config.ts`, `ui/package.json`, `api/client.ts`, `api/json.ts`, `scan/`, `ui/src/shell/secret.ts`, `i18n/`, `Makefile`, `script/`, `.github/workflows/` | A, J, O | none |
| 2 | Host restarts or the network goes, a page stays open | `api/stream.ts`, `api/client.ts`, `store.svelte.ts`, `controller-store.svelte.ts`, `nodes-store.svelte.ts`, `context.ts`, `countdown.ts`, `ui/src/shell/`, `pages/operation/`, `pages/node/Status.svelte`, `operations.go` | E, I, O | none |
| 3 | A page with unsaved input is left, reloaded or overtaken by a second one | `store.svelte.ts` (pending changes), `pages/node/Selection.svelte`, `pages/controller/node/{Acl,Bindings,Attributes,Commands,ValueInput}.svelte`, `pages/controller/Settings.svelte`, `ui/src/shell/NodeScope.svelte` | C, O | none |
| 4 | A write through the host stops half-way: selection, reset, erase, credentials | `provider.go`, `handlers_exposure.go`, `enabled_count.go`, `handlers_node.go`, `controller.go`, `ports.go`, `pages/node/Fabrics.svelte` | C, D, I | none |
| 5 | A node is pending, erased, replaced or deleted | `nodeswitch.go`, `registry.go`, `handler.go`, `node_detail.go`, `handlers_surface.go`, `gofabric/node.go`, `pages/node/Endpoint*.svelte`, `pages/node/Surface.svelte`, `ui/src/shell/App.svelte` | D, E, G, K | none |
| 6 | A commissioning, a window or a decommissioning is cut short | `handlers_controller.go`, `handlers_pairing.go`, `gofabric/gofabric.go`, `gofabric/inventory.go`, `pages/controller/{Commission,Nodes,OnboardingInventory}.svelte`, `pages/node/Pair.svelte` | C, E, K, O | none |
| 7 | A link operation is cut short | `handlers_links.go`, `links.go`, `gofabric/links.go`, `pages/controller/links/`, `pages/controller/Links.svelte` | C, D, E, K | none |
| 8 | The host stops | `handler.go` (`Done`), `stream.go`, `events.go`, `gofabric/hooks.go`, `gofabric/gofabric.go` (`Close`, label push), `docs/embedding.md` | D, G | none |
| 9 | A device goes and comes back | `gofabric/{gofabric,updates,topology,diagnostics,reports,model}.go`, `handlers_topology.go`, `handlers_diagnostics.go`, `handlers_reports.go`, `reports.go`, `cluster_model.go`, `devicetype_names.go`, `pages/controller/{Node,Updates,Network,Diagnostics}.svelte`, `pages/reports/` | E, I, K | none |
| 10 | Many, slow or vanished browsers over months, on the server | `stream.go`, `events.go`, `attempts.go`, `host.go`, `enabled_count.go`, `memory_reports.go`, `handler.go` | F, G, H | none |
| 11 | A page stays open for weeks, in the browser | the three stores, `pages/operation/`, `pages/node/{Diagnostics,Topology}.svelte`, `kit/`, `theme/`, `ui/src/shell/` | F, O | none |

Outside: the `memory_*` doubles other than `memory_reports.go`, the example
host and generated files. What a host does with a port is that host's audit.

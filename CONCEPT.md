# Concept

The design is go-fabric's
[concept of this interface](https://github.com/thingfabric/go-fabric/blob/v0.45.0/docs/history/concept-v9-fabric-ui.md)
(German). In short:

- **Role.** One web interface for the daemons of the go-fabric family,
  maintained here and only embedded by the projects. Two page families:
  *node* (health, pairing, fabrics, exposure, endpoints, diagnostics) and
  *controller* (commission, discovery, nodes, subscriptions, bindings/ACL,
  multi-admin window, OTA, Thread).
- **Shape.** A Go module (`fabricui`: handlers on the `node.Node` facade,
  no seam below it; the contract; the built bundle under `fabricui/dist/`
  embedded with `go:embed`) and an npm package `@thingfabric/fabric-ui` (Svelte 5,
  Vite, Tailwind 4; the pages, the kit, the tokens, the theme bridge, the
  generated client). One version for both, one tag releases both.
- **Host-specific only through `ExposureProvider`** (`Schema`, `List`,
  `Preview`, `Apply`): the selection page renders the host's columns and
  verdicts (`contract.EligibilityVerdict`) and shows where each verdict comes from.
- **Contract first.** `contract/openapi.yaml` with sections `node` and
  `controller`; routes `/api/v1/node/…` and `/api/v1/controller/…`; golden
  fixtures under `contract/fixtures/` read by the Go and the TypeScript
  tests; no removal in a minor version.
- **The bundle is committed**, because a Go module is fetched from the git
  tag and a consumer without Node.js must receive it; a CI job rebuilds it
  and fails when the committed bundle is not byte-identical.
- **Origin.** The node pages and their handlers are extracted from
  openccu-loom (`assets/ui/src/routes/matter/`, `/api/v1/matter/*` at
  `b40b289a`), made host-neutral; loom migrates onto this package in a wave
  of its own.

## Design decisions

What holds beyond the points above, and why. The routes and fields are in
[docs/contract.md](docs/contract.md), the ports in
[docs/embedding.md](docs/embedding.md).

- **REST in the module, not go-fabric-server's WebSocket.** The controller
  pages talk to handlers behind the port `ControllerSource`, so they run in
  every embedding and share one set of admin, problem and identifier rules.
  Only the adapter `fabricui/gofabric` knows go-fabric's controller facade.
- **Handlers generated from the contract** in the controller family, as the
  TypeScript client is in both: contract, handler and client cannot drift
  apart. The node family's handlers are written by hand.
- **Structure from the image, the wire only on request.** The inventory of a
  commissioned node comes from the controller's image and costs the node
  nothing; an attribute read names its paths, without wildcards. Writes stay
  in their own pages; the inventory has none.
- **Events carry ids, not values.** `attribute_changed` names the attributes
  and the page reads them again, so a value has one way to the browser.
- **One type for both families** where they show the same thing:
  `TopologyGraph`, `EndpointDetail`, `ClusterDetail`, `EventRecord`. They are
  built in Go, where a test holds their form, and a new fact about a topology
  node travels in its `details` without a change of the page.
- **Matter knowledge stays in go-fabric**: the matching of Thread neighbours
  to nodes and the link strengths (`controller/topology`), the names of
  attributes, commands and events (`schema`), the event history and the log
  ring (`logring`). The pages and go-fabric-server then read one source.
- **The graph is drawn by the kit** (`Graph.svelte`, `graph-layout.ts`),
  without a graph library: the layout is a pure function with a golden test,
  and the bundle carries no further licence.
- **A further audience is a further node.** A node may have several fabrics,
  but its endpoints are the same for all of them; what one ecosystem sees and
  another does not needs a node of its own. The first node is the host's
  configuration, every further one is registry state created in the page. A
  second, declarative source for the same nodes is left out on purpose.
- **A port grows by required methods** (`NodeSource`, `ControllerNode`), not
  by optional interfaces: a host that misses one does not build, instead of
  behaving differently.
- **Ping is a Matter read**, and the answer names its method: it needs no
  ICMP rights, which a container without them lacks.
- **The QR scanner loads on demand** and uses the browser's detector where
  there is one; the camera needs a secure context, and the page says so
  without one.

## Releases

| Release | Content |
| --- | --- |
| `v0.1.0` | node family: contract v1, Go module with handlers and provider, Svelte library and standalone shell, dist guard, release with npm publish |
| `v0.2.0` | controller family: contract 0.2.0, the `ControllerSource` port and the `gofabric.ControllerOf` adapter, handlers generated from the contract (oapi-codegen), four pages, family detection in the shell |
| `v0.4.0` | the topology view of the node family: contract 0.3.0 (`/node/topology`, session stream events, `/controller/topology` planned), the `Graph` kit component, the Topology page |
| `v0.4.1` | the topology view of the controller family: contract 0.3.1 (`/controller/topology` served, link strength `none`), `ControllerOptions.Topology` over go-fabric's `controller/topology`, the Network tab of the nodes page |
| `v0.5.0` | the controller family's device details: contract 0.4.0 (`GET /controller/nodes/{id}/endpoints/{ep}` and `…/clusters/{cluster_hex}` from the controller's image, `EndpointDetail`, `ClusterDetail`), the Inventory tab and the kit's `ClusterView`, `AttributeTable`, `TagChips` |
| `v0.5.0` | the node family's device details and the event log of both families: contract 0.4.1 (`GET /node/endpoints/{ep}` with values, `GET /node/endpoints/{ep}/events`, `GET /controller/nodes/{id}/events`, `EventRecord`, the stream's `attribute_changed`), the endpoint page, the events tab and the kit's `EventList` |
| `v0.5.0` | operation: live status, the Operation page (log level, log stream, info), ping, QR scan, ecosystem hints when pairing, a node selector for several device nodes, a Playwright smoke per page |
| `v0.6.0`; `v0.6.1` carries go-fabric v0.18.0 | several nodes created in the page: the node registry, per-node selection, the configuration block (issue #47) |
| `v0.7.0` | completeness against go-fabric v0.18.0: re-announce, erase, status and session fields, three node events, commissioning steps and terms (contract 0.7.0) |
| `v0.7.1` | the Commission page's BLE decision stated, `fabricui.NodeSwitch` for a host's erase (issue #49, contract 0.7.1) |
| `v0.8.0` | go-fabric v0.19.1: `terms_required` and the Commission page's retry, the host's counters, the Network page's border routers (issues #55, #56, contract 0.8.0) |
| `v0.8.1` | go-fabric v0.20.0 and `NodeRecord.operational_host` (contract 0.8.1) |
| `v0.9.0` | go-fabric v0.21.0 and the controller family's Diagnostics tab (issue #60, contract 0.9.0); `v0.9.1` and `v0.9.2` carry go-fabric v0.22.1 and v0.22.2 |
| `v0.10.0` | headers and framing, admin rights on the reading routes and streams, the Host and Origin checks, strict request bodies, `NewHandler`, stream limits (contract 0.10.0) |

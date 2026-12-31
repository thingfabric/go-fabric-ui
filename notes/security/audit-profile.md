# Security audit profile

What a security audit of this module starts from. It is the input of the owner's `security-audit` method, which
several repositories share and which is kept outside this one. The page describes structure, assumptions and
decisions. It never names an open finding; a vulnerability is reported as the organisation's
[`SECURITY.md`](https://github.com/thingfabric/.github/blob/main/SECURITY.md) says.

go-fabric-ui is a library: HTTP handlers (`fabricui`), an adapter to go-fabric's controller
(`fabricui/gofabric`), a page embedded in the module (`fabricui/dist`) and the npm package
`@thingfabric/fabric-ui`. It opens no listener, no TLS and no HTTP client of its own. "Entry points" are the
routes a host mounts, and an "attacker" is whoever reaches them through a host (openccu-loom, go-ha2fabric,
go-fabric-server, third-party programs). What the routes promise is in [the contract](../../docs/contract.md),
what a host wires in [Embedding](../../docs/embedding.md); neither is repeated here in full.

## What is worth protecting

1. **Control of the devices.** The controller routes read, write and command every commissioned node, change its
   ACL and bindings and remove it.
2. **Entry into the node's fabrics.** The pairing codes of an open window; whoever reads them can add a
   controller to the host's node.
3. **Kept onboarding codes** of commissioned devices, where a host serves the inventory.
4. **Credentials.** Wi-Fi passphrases and Thread datasets on their way to the host's store; the host's admin
   secret; what a host shows as `HostSecrets`.
5. **The node itself.** Factory reset, erase, removal of fabrics, the selection of exposed items, the node
   registry.
6. **The administrator's browser session**: the page runs with the rights of the person who opened it, in
   openccu-loom inside the host's own application.
7. **What identifies a home**: device names, addresses, topology, log records, the full variant of a diagnostic
   report.
8. **The published module and package**, which three hosts build in.

## Attackers

| Attacker | Has | In scope |
| --- | --- | --- |
| Someone in the network without credentials | requests to the host's listener, where the host lets them through | yes |
| A foreign web page | the browser of a person who can reach the host: cross-site requests, DNS rebinding, framing | yes |
| A user of the host without admin rights | the open routes and the reduced streams | yes |
| A commissioned or discovered device | names, DNS-SD records, attribute and event values, status texts that reach JSON answers and pages | yes |
| Another controller on the host's node | its fabric label and vendor id, events of the node | yes |
| A code or QR image from outside | the text or picture an administrator enters or scans | yes |
| Supply chain | a Go or npm dependency, an action, the build of the bundle | yes |
| An administrator | every route | no, except where an answer shows a secret this module promises to withhold |
| The host process | the options, ports and hooks it passes | no; what it must supply is listed below |

## Entry points

Paths are relative to the API's prefix, `/api/v1` unless `Options.Prefix` says otherwise. "Admin" is the one
admin test described under *Admission*.

| Entry point | Default | Protection | Code |
| --- | --- | --- | --- |
| `Mount` on a host's mux | one pattern `Prefix + "/"`; no page is served | the API chain; fails on invalid options and on a conflict with the mux | `fabricui/handler.go` |
| `NewHandler`, `Handler` | API under `/api/v1` and the page at `/` | the same chain; the Host check covers the page too | `fabricui/handler.go`, `fabricui/spa.go` |
| Open reads: `GET /node/status`, `/nodes`, `/nodes/{node}/status`, `/operation/info`, `/operation/log/level`, `/controller/status` | on | Host check; without admin rights the statuses are reduced | `status` in `fabricui/handlers_node.go`, `fabricui/registry.go`, `fabricui/operations.go`, `GetControllerStatus` in `fabricui/handlers_controller.go` |
| Open streams: `GET /node/stream`, `/nodes/{node}/stream` | on | Host check; without admin rights only `nodes_changed`, `window_opened`, `window_closed` | `fabricui/stream.go`, `fabricui/events.go` |
| Every other node and registry route: pairing, fabrics, exposure, endpoints, maintenance, reports, creating and deleting nodes | 503 or 501 where the host wires no port | Admin | `nodeRoutes`, `registryRoutes` in `fabricui/handler.go` |
| Log and log level: `GET /operation/log`, `/operation/log/stream`, `PUT /operation/log/level` | 503 without `Options.Operations` | Admin | `operationAdmin` in `fabricui/handler.go`, `fabricui/operations.go` |
| Every other controller route: commissioning, discovery, credentials, attributes, commands, ACL, bindings, links, updates, reports | 404 without `Options.Controller` | Admin, tested before parameters and body are read | `controllerAdmin`, `controllerGate` in `fabricui/handlers_controller.go`; generated decoding in `internal/api` |
| Onboarding inventory | 501; needs `Capabilities.OnboardingCodes` of the source and a real gate | Admin, in host mode or with `Options.AdminSecret` only | `onboardingServed` in `fabricui/handlers_controller.go` |
| Controller stream `GET /controller/stream` | with the controller | Admin | `ControllerStream` in `fabricui/handlers_controller.go` |
| The page and its assets | `NewHandler` and `Handler` only | Host check, CSP, `nosniff`; an unknown path is 404 | `fabricui/spa.go`, `fabricui/dist` |
| Device data | with the node or the controller | escaped by JSON on the server and by Svelte's text interpolation in the page | `fabricui/gofabric/`, `ui/src/lib/pages/` |
| Camera image with a QR code | on an administrator's action | decoded in the browser | `ui/src/lib/scan/` |
| Location hash, `sessionStorage`, `localStorage`, the parent frame's theme variables | the page | parsed against patterns; theme values are written as style properties | `ui/src/shell/route.ts`, `ui/src/lib/context.ts`, `ui/src/lib/theme/` |

### Admission

The order for a request is: response headers (`no-store`, `nosniff`, `no-referrer`), Host, throttle of the admin
secret, route, Origin on an admin route, admin test, media type, body.

- **Host** (`nameAllowed`, `admitHost`): `localhost`, names under `.localhost`, an IP address without a zone and
  the names of `Options.AllowedHosts` pass; any other asks `Options.AllowHost`, if set. The default admits no
  DNS name but localhost.
- **Origin** (`originAllowed`): a missing one passes; one that is present must pass the name rules, or equal the
  request's own `Host` where `AllowHost` admitted it.
- **Admin** (`isAdmin`), one of three:
  - *Host mode*, `Options.Admin` set: the header `X-Fabric-UI: 1` and the host's yes.
  - *Token mode with a secret*, `Options.AdminSecret` set: the header `X-Fabric-UI-Token` holds the host's
    secret, compared in constant time. Five wrong ones in a minute close the source address, and no other, for the rest of it.
  - *Token mode with a drawn token*, neither set, **the default**: a random token per process, handed out in the
    open statuses. It keeps foreign pages out; it is no access control. Host secrets and onboarding codes stay
    closed.
- **Bounds**: JSON only, 1 MiB per body, unknown members refused (`fabricui/strict.go`); 64 streams
  (`Options.MaxStreams`), half of them at most without admin rights; 64 events buffered for each, and one that
  falls behind ends.

## Outbound connections

The module opens none. Two kinds follow from its routes:

| To | Trust | Code |
| --- | --- | --- |
| Devices, DNS-SD, the update service | the host's go-fabric controller connects; a request here can only start it | `fabricui/gofabric/`, `CheckUpdates`, `DiscoverDevices` in `fabricui/handlers_controller.go` |
| The host's issue address and fixed help links | opened by the browser on a click, without opener and referrer; the issue text is the public variant of a report | `ui/src/lib/issue/`, `ui/src/lib/pages/reports/` |

## Expected from libraries

The version is the one in `go.mod` and `ui/package-lock.json`.

| Module | Expectation |
| --- | --- |
| go-fabric | `node.NewWindowCredentials` returns fresh random credentials that are valid for Matter |
| go-fabric | opening a window never replaces one an administrator opened over Matter; it answers `ErrAdministratorWindowOpen` |
| go-fabric | errors, health samples, diagnostic events and log lines hold no passcode, key or credential |
| go-fabric | the public variant of a diagnostic report holds no identifier of the home; the full variant holds no secret |
| go-fabric | onboarding codes of the inventory are redacted when printed and readable through `Reveal` only |
| go-fabric | the attestation policy the host sets for commissioning is applied to every commissioning started here |
| go-fabric | `client.DecodeJSON`, `controller.ParsePairingCode` and `thread.DecodeDataset` end malformed input in an error, without a panic |
| go-fabric | `spec.ContainsSecret` names every attribute the model marks as secret |
| go-fabric | what a device answers is bounded before it reaches this module |
| go-fabric | an observer that is unsubscribed is not called again |
| oapi-codegen runtime | binding a malformed parameter ends in an error, without a panic |
| Go standard library | `net/http` cleans paths before routing; `encoding/json` bounds nesting |
| Svelte | text and attribute interpolation escapes HTML |
| qrcode | `create` returns the module matrix; the SVG is built here from its numbers |
| jsqr | a hostile image ends in no result or a text, nothing else |

## Expected by consumers

From the profile of openccu-loom:

| Expectation | Slice |
| --- | --- |
| Admin routes check role, host and origin themselves. The role is the host's: the library asks `Options.Admin` on every admin request and knows no user | 1, 4, 5 |
| No page inserts device or controller names as HTML | 10, 11 |

From the code of the three hosts, how each mounts the library and what it relies on:

| Host | Mounts | Relies on |
| --- | --- | --- |
| openccu-loom | `Mount` of the node family behind its login; `Admin` is its administrator role, `AllowedHosts` the public address and the local host name, `AllowHost` a request with an API token or from the Ingress proxy. Pages come from the npm package in its own application, events over its own WebSocket | `Admin` is asked for every admin route, so a signed-in user without the role gets the open answers only; the pages run in its origin with its client and content policy, and insert foreign text as text; `NewMemoryReports` and `NodeSwitch` are fit for production |
| go-fabric-server | `NewHandler` with node, registry and controller; off unless `--web` is set. Behind a proxy `Admin` is the peer address of that proxy, `AllowHost` likewise; with `--web-admin` and an API token the token is `AdminSecret`; without a token only with `--web-admin-unauthenticated`; else `Admin` refuses everyone | the secret is in no answer, log or error; wrong secrets are throttled; `HostSecrets`, credentials and onboarding codes never reach a request without a real gate; one admin test for node and controller; streams end when `Done` closes |
| go-ha2fabric | `NewHandler` with the node family behind an address filter; `127.0.0.1:8099` by default. As an add-on `Admin` is the Ingress proxy's address and the user's administrator group; stand-alone read-only, with `WEB_ADMIN` token mode with a drawn token | the reduced answers for a reader; `X-Fabric-UI` and Origin on top of `Admin`; pairing codes in admin answers only; relative addresses under the Ingress path; `Options.Events` on admin streams only |

### What the host supplies, what the library checks

| Topic | The host supplies | The library checks |
| --- | --- | --- |
| Network | listener, bind address, TLS, server timeouts, address filter, order of the stop | nothing; it ends its streams on `Options.Done` and drops a client that no longer reads |
| Authentication | the login or the proxy that knows the user, or an `AdminSecret` | the secret, with its throttle; otherwise nothing. Without either there is no authentication |
| Roles | one yes or no per request in `Options.Admin`, from what the requester cannot choose | which routes need it, on every request, and at the opening of a stream; what a request without it may read |
| Cross-site requests | nothing | the request header, the Origin on admin routes, the media type; it sends no CORS grant |
| Host names | the names in `AllowedHosts`, or `AllowHost` answered from what only a trusted proxy produces | the `Host` of every request. With `AllowHost`, or a proxy that replaces `Host`, the proxy has to authenticate or serve only its own names |
| Page policy | `FrameAncestors`; with `Mount` or the npm package the whole policy of its own page | the policy of the page `NewHandler` serves; that no entry of `FrameAncestors` admits every parent, as far as recorded below |
| Secrets | an encrypted credential store; a log, warnings, counters and configuration block without secrets; no logging of bodies | that stored credentials are never answered, that codes stay out of its own logs and events |
| Commissioning | the attestation policy, in the controller options | the form of codes, passcodes, times and ids |
| Exposure and node registry | validation of item keys and settings, limits, persistence | the form of the request, the pattern of node keys and labels |
| Audit trail | recording who did what | nothing; it logs actions without a user |

## Checks that already run

| Check | Covers | Does not cover |
| --- | --- | --- |
| `golangci-lint` with `gosec` | Go code outside tests | generated code in full; TypeScript |
| CodeQL for Go and JavaScript/TypeScript | both halves on push, pull request and weekly | the built bundle |
| `govulncheck`, `make npm-audit` | known vulnerabilities in Go and in bundled npm packages | development npm packages fail nothing; the nightly run reports them |
| `make secrets`, `make licenses`, `make pins-check` | committed secrets, Go licences, actions pinned by commit | |
| `make workflow-lint` | permissions and expressions in workflows | the shared workflows of the organisation |
| `html-sinks.test.ts` | every place of the pages that inserts HTML is on a list | |
| `make dist-check`, `make notices-check` | the committed bundle equals a build of the sources | what a build dependency writes into both |
| `make contract-check`, `make generate-check`, `TestControllerAdminMatchesTheContract`, `TestNodeAndOperationAdminMatchesTheContract`, `TestEveryHandWrittenRouteIsInTheContract` | the contract, the code generated from it, the admin tables | whether a route's `x-admin` mark is the right one |
| `TestAdminSecret_*`, `TestHostCheck_*`, `TestAllowHost_*`, `TestAPI_NoRouteAdmitsAnotherOrigin`, `TestAdminRoutes_HeaderOriginAndMediaType`, `TestNodeStream_NonAdminFilter` | admission over the routes, the reduced stream | the quality of a host's `Admin` and `AllowHost` |
| `TestController_SecretsStayOutOfLogsAndEvents`, `TestOpenWindow_LogsWithoutThePasscode`, `TestSecretTextRedacts`, `TestOnboarding_TokenModeNeverServesACode` | codes and credentials in logs, events and answers | the host's log |
| `TestSPA_IndexCarriesTheCSP`, `TestAPI_EveryRouteAnswersWithTheSecurityHeaders` | response headers | the policy of a host's own page |
| Race detector on pull requests, `make fuzz` nightly (its seeds with every test run) | concurrent tests; admission, bodies, query values, the adapter's code and dataset names | the browser half |
| Vitest, `svelte-check`, Playwright | pages, client, login form, origins | the hosts' own pages |

## Accepted by decision

Not findings. An audit may question a decision, and then says so.

| Decision | Where recorded |
| --- | --- |
| The drawn token is served to every reader of the status: whoever reaches the page is its administrator | [Embedding](../../docs/embedding.md), "The host's admin secret" |
| Any IP address and any name under `.localhost` pass the Host check | [Contract](../../docs/contract.md#admin-rights), "Host" |
| With `AllowHost`, or behind a proxy that replaces `Host`, protection against DNS rebinding is the proxy's | [Embedding](../../docs/embedding.md#behind-an-ingress) |
| A request without `Origin` passes the Origin check | [Contract](../../docs/contract.md#admin-rights), "Origin" |
| One admin right, no finer roles; one test for every node and both families | [Contract](../../docs/contract.md#admin-rights) |
| The admin test of a stream runs once, when it opens | [Contract](../../docs/contract.md#admin-rights) |
| Status, node list, version, log level and counters are readable without admin rights | [Contract](../../docs/contract.md#admin-rights) |
| While a source is throttled the right secret is refused too; behind a proxy all users share one source | [Embedding](../../docs/embedding.md), "The host's admin secret" |
| The page keeps the admin secret in the tab's `sessionStorage` | [Embedding](../../docs/embedding.md), "The host's admin secret" |
| Answers for an administrator hold attribute values the model marks as secret; the pages hide them | [Changelog](../../changelog.md), 0.36.0 |
| A host may serve kept onboarding codes to an administrator; off by default | [Embedding](../../docs/embedding.md), "The onboarding inventory" |
| The full variant of a report holds identifiers; the public one is the default | [Contract](../../docs/contract.md), "Diagnostic reports" |
| `FrameAncestors` does not recognise a wildcard over a public suffix of several labels | [Embedding](../../docs/embedding.md#response-headers-and-framing) |
| In an Ingress frame the page has the origin of Home Assistant's frontend and reads its theme | [Embedding](../../docs/embedding.md#behind-an-ingress) |
| Minor and patch updates of Go and npm packages merge automatically once the checks pass; go-fabric and GitHub Actions are excluded | `.github/workflows/dependabot-auto-merge.yml` |

## Slices

In this order. The topic letters are those of the method's catalogue: A authentication, B authorization, C
sessions and browsers, D network position, E parsers, F injection, G files, H outbound, I secrets, J
concurrency, K supply chain, M Matter. L, MQTT, does not apply.

| # | Slice | Files | Topics | Last audit |
| --- | --- | --- | --- | --- |
| 1 | Admission: Host, Origin, admin test, throttle, bodies | `fabricui/handler.go`, `options.go`, `host.go`, `attempts.go`, `strict.go`, `problem.go` | A, B, C, D, E | 2026-12-31, `1fcd688` |
| 2 | Delivery of the page | `fabricui/spa.go`, `ui/src/shell/`, `ui/src/lib/theme/`, the index of `fabricui/dist/` | C, D, F | 2026-12-31, `1fcd688` |
| 3 | Streams, events and the log | `fabricui/stream.go`, `events.go`, `operations.go`, `fabricui/gofabric/hooks.go` | B, I, J | 2026-12-31, `1fcd688` |
| 4 | Node family: pairing, fabrics, exposure, maintenance, registry | `fabricui/handlers_node.go`, `handlers_pairing.go`, `handlers_exposure.go`, `handlers_surface.go`, `handlers_topology.go`, `node_detail.go`, `nodeswitch.go`, `registry.go`, `ports.go`, `provider.go`, `devicetype_names.go`, `doc.go` | B, E, I, J, M | 2026-12-31, `1fcd688` |
| 5 | Controller family: commissioning, credentials, attributes, commands, ACL, inventory | `fabricui/handlers_controller.go`, `controller.go`, `handlers_diagnostics.go`, `cluster_model.go`; `contract/openapi.yaml` against `internal/api/` | B, E, I, M | 2026-12-31, `1fcd688` |
| 6 | Links between devices | `fabricui/handlers_links.go`, `links.go`, `fabricui/gofabric/links.go` | B, E, J, M | 2026-12-31, `1fcd688` |
| 7 | Diagnostic reports | `fabricui/handlers_reports.go`, `reports.go`, `memory_reports.go`, `fabricui/gofabric/reports.go` | B, E, I | 2026-12-31, `1fcd688` |
| 8 | Adapter to the controller | the other files of `fabricui/gofabric/` | E, H, I, J, M | 2026-12-31, `1fcd688` |
| 9 | Browser client, stores, QR code | `ui/src/lib/api/`, the files directly in `ui/src/lib/` | A, C, E, I | 2026-12-31, `1fcd688` |
| 10 | Controller pages | `ui/src/lib/pages/controller/` | C, F, I | 2026-12-31, `1fcd688` |
| 11 | Node, report and operation pages, kit, scan, issue text | `ui/src/lib/pages/node/`, `pages/reports/`, `pages/operation/`, `ui/src/lib/kit/`, `scan/`, `issue/`, `i18n/` | C, F, H, I | 2026-12-31, `1fcd688` |
| 12 | Build, release, dependencies | `.github/`, `Makefile`, `script/`, `tools/`, `ui/scripts/`, `ui/vite.config.ts`, the package files, `internal/arch`, `internal/statusguard`, `internal/statusobs`, `internal/version` | G, K | 2026-12-31, `1fcd688` |

Slices 10 and 11 follow every text a device, a controller or a host supplies to where the page shows it, and
read every use of `{@html}`.

Outside the slices: the in-memory controller, links and model (`memory_controller.go`, `memory_links.go`,
`memory_model.go`), doubles for tests and demonstrations. Matter itself is audited in go-fabric, and how a host
wires the library in the host's repository.

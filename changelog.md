# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project uses
[Semantic Versioning](https://semver.org/). The Go module and the npm package
`@thingfabric/fabric-ui` (before 0.14.0 `@sukramj/fabric-ui`) share one version.

## [Unreleased]

## [0.38.0] - 2027-01-02

Contract 0.31.0 over 0.30.0, additive. What a user has typed, started or looks
at survives a lost connection, a restart, an update and a second person at
work.

### Added

- Commissioning runs on without its request: the page follows it after a lost connection or a reload and can cancel it. `GET /controller/commission/operations`, one of them by id, and `DELETE`. `GET /controller/links/operations` lists the link set-ups that run or failed, also those begun elsewhere; the Links page shows them.
- A change for a device that sleeps between its check-ins can wait for it. "Send when it wakes" counts down in a notice on every page, 15 minutes at most, and its cancel says for certain whether the request was sent. The wait is an operation of the server (`wake_operation`, `/controller/wake/operations`): one per device, 16 in all, seen by every administrator, its end kept for 15 minutes. Removing the node ends it, and nothing is sent.
- "Remove without the device" for a node whose device is broken or was reset (`POST /controller/nodes/{id}/forget` with `confirm`). It is offered for every node neither connected nor asleep and asks for the device's name to be typed, or its id where the name does not tell.
- Pages: what was typed stays when its page is left and opened again. The shell asks before unsaved input is lost; it is held in memory only.
- Pages: a connection that goes silent is noticed after 30 s, said with the time of the last news, and opened again.
- Pages: a notice offers "Reload" when the server runs a newer version than the page, and asks for it when the page is too old. `ui_version` on both statuses.
- Selection: a save names what the page saw (`seen`). When somebody else changed the same item, nothing is written, the edit stays and the page shows the present state. A change that cannot be applied is listed and taken out alone. `Status.reassemble_failed` says that the stored selection is not in effect.
- Updates: a consent can be withdrawn; an entry says since when it waits, and the last failure of a node stays visible.
- `data_version` on the targeted attribute read and write. The page names it for lists: if the list changed meanwhile, nothing is written and the page says so.
- npm: `ui.node.live`, `ui.controller.live`, `ui.unsaved`, `ui.wake`, `ui.version`, `ui.reload()`, `ui.suspend()`, `UI_VERSION`, `isNoAnswer`, `createClient`'s `limits`, `client.withSignal`, and `onState` for a host's own event channel (`ui/README.md`).
- Kit: `WakeNotice`; a host renders it once in its frame, or no wait is offered. `ErrorState` takes `retryLabel`.
- Contract guard: reports a removed enum value of a response, a removed stream event, a changed response schema or content type, and a route that became an administrator's.
- `make version-check` compares the page's `UI_VERSION` too.

### Changed

- **Breaking (Go):** `ControllerNode` gains `Asleep` and `AwaitAwake`, `ControllerSource.Forget` takes `ForgetOptions`, `SoftwareUpdateSource` gains `Withdraw`. Migration: a host that passes or embeds the `gofabric` adapter changes nothing; for others `docs/embedding.md` says what each has to answer.
- Go hosts: `NodeRegistry.Rename` and `Delete` wrap `ErrNodeNotFound` for a node the host does not have (404); any other error is 500. `ExposureProvider.List` must show what `Apply` stored once it returned. `PairOptions.Search` takes the bound of a source's search for a code's device; a source that names none has to search within `CommissionTimeout`.
- npm: a question of `useFabricUI().confirm` may carry `typed`; the dialog answers with the typed text. A host's dialog that does not know it refuses, so the action cannot be used there until it has the field.
- npm: `ui.reset()` also drops unsaved input. For a pause of the same user there is `ui.suspend()`.
- A change for a device that sleeps is refused at once with 502 `node_asleep`, a read after 15 s. Before, the request was held until the device woke, and a command could run long after the click. Such a device is shown as asleep, not as failed.
- At `Options.MaxStreams` the clients of the streams with the same rights are asked whether they still answer (`stream_check`, `POST /stream/alive`), and only one that does not gives its place to a new stream. A client of its own that does not know the event can lose its stream there and connects again.
- A stream may fall 1024 events behind (was 64).
- A page holds at most two long requests open at once. For one more it closes the oldest that the server goes on with; while there is none, a request to a sleeping device is not offered to wait, and the page says so.
- Topology: a node that is not started shows that in place of its former graph.

### Fixed

- A write runs to its end when the browser leaves, and the host's stop ends it: `Options.Done` covers every write, commissioning and update check. A client that does not read no longer holds the stop.
- Every request of the page ends. Without an answer it fails with `NoAnswerError`, which says whether something may have been changed.
- After a gap in the connection every open page reads again what it shows, until the server answers. A right, a log or a stream refused for a moment comes back without a reload.
- An edit the device refuses, a failed read, a late answer or a save still running no longer deletes what was typed.
- A commissioning whose last answer was lost, or that the store did not take, says so and is not shown as failed. One by code is no longer ended before its own time when the device is found late. Two at once are not mixed.
- "Already on this fabric" no longer tells to reset a device that may be a working node of the list.
- Expose and Hide change every ticked row.
- A value typed for one attribute is not written to another after the tab was left.
- A sign-out also drops a pairing code that is being used.
- An update check ended by a closed tab no longer makes known updates vanish; a second check joins the one that runs.
- Pages keep up with a large installation that reports without a pause; streams survive 200 devices becoming reachable at once.
- A browser that vanished no longer holds its stream's place for a quarter of an hour.
- Registry: deleting or renaming a node that is gone is 404, not 500. A deletion that removed the node and then failed is 500 and logged, and the node's open streams end.
- A provider's hung `List` no longer holds the status; a hung `Apply` is answered and logged.
- Operation: the log no longer mixes the records of two server processes; version, uptime and level are read again after a restart.
- A value the page does not know shows as the server sent it. A page whose files the updated server no longer has says so instead of staying blank.
- The pairing countdown counts the time the page's computer slept; a deleted node leaves the list of every open page.
- A dialog of the shell keeps the keyboard: nothing behind it can be reached.
- Docs: the order of a stop closes the server when `Shutdown` runs out of time; a user timeout on the listener ends the connections of vanished browsers.

## [0.37.0] - 2026-12-31

### Added

- Pages: `FabricUI.reset()` ends a session. A host with its own sign-out calls it: it drops the token, the pairing codes and everything the stores hold, and closes the streams (`docs/embedding.md`). The node, nodes and controller stores have `reset()` and `adminDenied`, the controller store `onRightGone(fn)`.
- Shell: "Sign out" for the host's admin secret.
- Pages: `ConfirmOptions.signal` aborts when the page that asked a question is gone; a host's dialog that listens closes.
- `make workflow-lint` and the CI job "workflow lint": actionlint and zizmor over the workflows. No checkout keeps the job token, and the release reads no cache.
- Contract 0.30.0, additive: `data_version` on the ACL, on each endpoint's bindings and in the two write bodies. A write that names it is done only while the cluster still has that version, else 409 `conflict`.
- Controller node pages: a form is built from the cluster's definition in the Matter version the node states. `GET /controller/model/clusters/{cluster_hex}` takes `specification_version` (contract 0.30.0, additive), `clusterModel` of the client an optional second argument.
- Contract 0.30.0: `version` and `version_state` in the surface report, and the reasons `absent-at-version` and `withheld-at-version`, which the Surface page says in words.

### Changed

- Pages: what only an administrator may read (pairing codes, fabrics, credentials, inventory, reports, log) leaves the stores when the admin right goes. The controller store's `status` is null after a 403.
- Pages: `useFabricUI().confirm` belongs to the component that asked. After a switch to another node a confirmation of the earlier question does nothing.
- Pages: questions name their target by name and id (node, fabric with vendor and index, link ends, stored code, credential); names are set apart and lose control and direction characters.
- Shell: the admin secret is kept only once a status accepted it, and per mount path: the `sessionStorage` key is `fabric-ui.admin-secret:<path>`. A tab that is signed in asks once more after the update.
- Client: calls and streams to the page's own origin use fetch mode `same-origin`, so a redirect to another origin fails instead of being followed. `FetchEventSourceInit` has `mode`.
- Operation: a copied log record is one line; texts with line breaks, control characters, `=` or quotes are written as JSON text.
- Dependabot's updates of GitHub Actions wait for a person; minor and patch updates of Go modules and npm packages merge as before, go-fabric's never. An update whose type or ecosystem is unknown waits too.
- `make web-install` installs without the packages' install scripts.
- **Breaking (Go):** `ControllerNode.Write` takes a `WriteOptions{Timed, DataVersion}` in place of the timeout. Migration: `n.Write(ctx, path, value, timed)` becomes `n.Write(ctx, path, value, fabricui.WriteOptions{Timed: timed})`. A host's own `ControllerNode` passes `DataVersion` on and fills the new `AttributeValue.DataVersion` in `Read`. Hosts that serve `fabricui/gofabric` change nothing.
- Request bodies: a member the contract requires that is absent or `null`, a `null` in a list and a `null` body are 400. An absent list was read as an empty one before.
- A pending node's `pending_reason` and `pending_report` go to requests with admin rights only, in the status and in `GET /nodes`.
- Event streams: requests without admin rights hold at most half of `Options.MaxStreams` (with a limit of 1 there is no share). A client that falls 64 events behind gets the buffered ones and the end of its stream, so that it reads again on reconnecting.
- Status: requests share one `ExposureProvider.List`, whose count serves for a second or until an apply; the status no longer runs the mDNS diagnosis.
- Controller node pages, ACL and Bindings: a write names the `data_version` its list was read at. When the list on the node was changed elsewhere, nothing is written and the page reads it again and says so. The ACL page puts the edit onto the new list, marked "Not saved"; the Bindings page keeps what was typed. `setNodeAcl` and `setNodeBindings` take the version as an optional last argument; `nodeAcl` returns `AclEntryList`.
- Dependencies: `@lucide/svelte` 1.96.0 (was 1.94.0), bundled; the committed bundle is built with Vite 8.4.6 (was 8.4.5).
- go-fabric v0.52.0 (was v0.51.0). A host names the Matter version of its nodes, devices and controllers; go-fabric's `docs/guides/migrating-to-the-facade.md` has the migration.
- **Breaking (Go):** `ControllerSource.ClusterModel` takes the Matter version first. Migration: `ClusterModel(cluster)` becomes `ClusterModel(version, cluster)`, `version` a `*schema.VersionProfile`, for a node `schema.VersionProfileNearest(n.Properties().SpecificationVersion)`. Hosts that serve or embed `fabricui/gofabric` change nothing.
- Names of clusters, attributes, commands, events, features and device types are those of the Matter version of the node they belong to, for a served node and for a commissioned one; a link's cluster has the target's. A `NodeSource` of a host's own sets `Version` in the `node.AttributeValue` and `node.Event` it builds.

### Fixed

- Selection: a preview's answer that a later change overtook is not shown, and nothing can be changed while Apply writes.
- Controller ACL: the lock-out question is asked unless an Administer entry for this controller covers the AccessControl cluster on endpoint 0.
- Onboarding inventory: a photograph read for one node no longer fills the dialog opened for another.
- Reports: "Copy issue text" on a page over plain HTTP says that the copy failed and still saves the file.
- Admin secret: wrong tries count for their source alone. The right secret from another source is never refused because of them, and parallel tries do not pass the limit.
- The mux's redirects carry the common response headers.
- Factory reset closes an open commissioning window that is not the node's own and removes fabrics that join meanwhile. A node that still has one answers 500.
- Selection: when `Apply` fails after storing a part, the endpoints are rebuilt and the change is announced. `Apply` no longer ends with its request.
- Links: a very long client list of a device no longer costs quadratic time.
- After a gap in the controller stream the onboarding inventory reloads too, as the link list does.
- After a gap in the log stream the whole log ring (2000 records, was 500) is read again. A record filled in late no longer clears the records shown when the times have a different number of digits.
- Bindings: a target the node did not take stays in the fields.

## [0.36.0] - 2026-12-29

Contract 0.29.0 over 0.28.0, additive. Carries go-fabric v0.51.0. Commands and
the forms were tried with the in-memory controller only, not with a device.

### Added

- **Commands on a controller's node page (#177).** The new tab "Commands" sends
  one of the commands a cluster accepts, chosen by name, and shows the node's
  status, the cluster status and the response. A command the lists do not name
  is sent by its id.
- **Forms from the data model (#177).** Attributes are chosen by name, and the
  value of an attribute and the fields of a command are filled in by their type:
  a switch, a list, a checkbox per flag, a number with its range, nested groups
  for structs and lists. JSON stays available, and is what remains for a cluster
  the model does not describe. Integers beyond 2^53 stay exact.
- `GET /controller/model/clusters/{cluster_hex}`: a cluster's definition, from
  which the forms are built, with what a host registered for a vendor.
- `ClusterAttribute.secret`.

### Changed

- go-fabric v0.51.0 (was v0.50.0).
- The pages ask before they send a command or write an attribute that needs
  administrator rights or a timed interaction, or that the model does not
  describe.
- Attributes that cannot be written no longer offer a write.
- A command or attribute a host registered for a vendor
  (`spec.RegisterExtension`) is named in the inventory, and sent timed where its
  definition says so.
- More of a node's refusals are shown by name.

### Security

- A key, passcode or credential, as the model marks it, is no longer shown in
  the inventory and the attribute tab. It is typed hidden and dropped once it is
  sent. The API's answers still hold the values.

### Breaking (Go API)

- `fabricui.ControllerSource` gains `ClusterModel`. A host that uses the
  `gofabric` adapter changes nothing; a source of its own returns
  `fabricui.ErrClusterNotFound` where it has no definition.

## [0.35.0] - 2026-12-28

Carries go-fabric v0.50.0. The contract stays 0.28.0.

### Changed

- go-fabric v0.50.0 (was v0.49.0). The first request after a device changed its
  addresses is answered in about a second; it failed after 13 to 15 s. A device
  on a host with many addresses keeps one that works.
- The npm package's components use Svelte's declaration tags and attachments
  in place of `{@const}` and `use:`, which Svelte 5.62 deprecates. The peer
  range stays `^5.57.0`. The bundle is built with Svelte 5.63.0 and Vite 8.4.5.

## [0.34.0] - 2026-12-27

Carries go-fabric v0.49.0. The contract stays 0.28.0.

### Changed

- go-fabric v0.49.0 (was v0.48.0). A device found by its pairing code has the
  search's time to answer, three minutes unless the host sets
  `PairOptions.SearchTimeout` or `PASETimeout`; it was 30 s. For a discovered
  device it stays 30 s.

## [0.33.0] - 2026-12-26

Carries go-fabric v0.48.0. The contract stays 0.28.0.

### Changed

- go-fabric v0.48.0 (was v0.47.0). A battery device that misses its Check-In is
  shown as waiting to be found, no longer as reconnecting. On the node's event
  stream the end of a session is `session_closed` alone; `subscriptions_changed`
  no longer comes for it.
- `@lucide/svelte` 1.94.0 (was 1.88.0), and the committed bundle is built with
  Svelte 5.61.1 (was 5.60.2).

## [0.32.0] - 2026-12-24

Contract 0.28.0 over 0.27.0, additive. Carries go-fabric v0.47.0. Links were
tried with simulated devices only.

### Added

- **Links: a switch controls a light without the controller (#161).** The
  controller family lists every link of the fabric with its state, plans, writes
  and removes the Binding and the grant as one operation, waits for a sleeping
  switch and reports each step, and takes back what a failed creation wrote:
  `GET` and `POST /controller/links`, `GET …/links/endpoints`, `POST
  …/links/plan`, `…/links/remove` and `…/links/check`, `DELETE
  …/links/operations/{operation}` — with GET for a client that lost the answer —,
  the stream event `link_progress`,
  `capabilities.links`. The node list says in `link_source` which node can
  control others, and an endpoint's `client_clusters` what it is a client of.
  When the host stops (`Options.Done`) running operations take back what they
  wrote and new ones are refused; a host stops its pages first and its controller
  after them (`docs/embedding.md`, "The order of a stop").
  A failure's problem names in `link_outcome` what stands on which device and
  the action that follows. `docs/contract.md`, section "Links". The npm client
  has a method per route.
- **The pages for it.** The controller's nodes page has a tab "Links"
  ("Verknüpfungen"): which device controls which, in plain words, with the action
  for every state; what is left over stands under "Clean up", ids and technical
  names under "Details". The node list and a node's page say which device can
  control others and lead to the page that creates a link
  (`#/controller/links/new`). A host that maps the routes has two new ones,
  `controllerLinks` and `controllerLinkNew`; one that mounts the pages itself
  mounts `ControllerLinkWizard` under the second, with the prop `preset` read
  from the address by `linkPresetOf`.
- The settings page shows channel, PAN IDs and timestamp of a stored Thread
  dataset, names a damaged one, and keeps the server's warning about one just
  stored on the page.
- **A stored Thread dataset says which network version it is
  (thingfabric/go-fabric-server#168).** `Credential.dataset` carries channel,
  PAN ID, Extended PAN ID and active timestamp, never a key; `PUT
  /controller/credentials` answers a stored dataset with 200 and an optional
  `warning`, where it answered 204.

### Changed

- **Break** for a host with a controller port of its own: `ControllerSource`
  has `Links`; return nil for none. A host that uses or embeds the `gofabric`
  adapter changes nothing and serves links.
- **Break** for a host with a credential store of its own:
  `CredentialStore.SetThread` returns `(warning string, err error)`; return `""`
  for none. `Credential.Dataset` is optional.
- The source files name the go-fabric-ui authors ([`AUTHORS`](AUTHORS)) in their
  copyright line, and a file with portions of another project names it there.
  [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) lists these works;
  [`docs/provenance.md`](docs/provenance.md) has the rules and the check.
  The npm package carries `THIRD-PARTY-NOTICES.md` with their texts.
- **Sharing a node is called sharing (#163).** The controller's node tab
  "Window" is now "Share" ("Teilen") and sits next to "Fabrics"; the node
  list's link has the same name. Its actions are "Share with another system" and "Stop
  sharing". Its text names Alexa, Google Home and Apple Home as examples and
  says that ending the sharing removes no system already added. "Commissioning
  Window" stays as the subtitle. The tab's address is unchanged
  (`?tab=window`).
- A tab bar wider than the screen scrolls to its active tab when the page opens
  and when the tab changes; before, a link to a tab further right showed no
  marked tab on a phone.
- The node family's pairing and fabrics pages use the same words once a
  controller holds the node. For a first pairing the English pages say "pairing
  window" throughout, and the button that opens it reads "Open pairing window"
  instead of "Pairing window open".

## [0.31.0] - 2026-12-24

Contract 0.27.0 over 0.26.0, additive.

### Added

- **A removal that was interrupted can be settled.** A controller that stopped
  while it told a device to leave lists the node at its next start as
  "Removal interrupted" (`decommission_unfinished`, on the node list, the
  node's page and the onboarding inventory) and does not connect to it. The
  node list offers to remove it again, to forget it without reaching the
  device (`POST /controller/nodes/{id}/forget`) or to keep it
  (`POST /controller/nodes/{id}/keep`); it came back as an ordinary node
  before, whether or not its device had left the fabric.

### Changed

- **Break** for a host with a controller port of its own: `ControllerSource`
  has `Forget`, `ControllerNode` has `DecommissionUnfinished` and
  `KeepCommissioned`. A port without interrupted removals answers false and
  `ErrConflict`. `fabricui/gofabric` implements them.
- go-fabric v0.46.0 (from v0.45.0). A host that fills
  `ControllerOptions.Pair` states its attestation policy as a value:
  `attestation.Policy{On: attestation.Accept}` for `attestation.Accept()`; the
  zero policy rejects, as before.
- The messages of `GET /node/compatibility` and of the mDNS findings are
  go-fabric's and worded anew: what an ecosystem does is said to be reported,
  and an mDNS finding names the cause instead of the products it affects.
  Codes and severities are unchanged; a client that matches on the text goes by
  the code instead.
- `DELETE /controller/nodes/{id}` answers 500 when the controller's store
  refuses the removal, which go-fabric now stores before it tells the device;
  it was answered as the node's failure (502).

## [0.30.0] - 2026-12-20

Contract unchanged (0.26.0). A host's own reports follow the same issue schema (#154).

### Added

- `@thingfabric/fabric-ui/issue` exports the issue schema of a diagnostic
  report for a host's own reports (#154): `issueTitleOf` (kind, code or
  outcome, the context parts, the failed step, the start date, the id)
  and `issueTextOf` (schema, kind, code and id on top, the attach request,
  the public Markdown), with `attachLine`, `issueUrl`, `ISSUE_URL_MAX` and
  `REPORT_SCHEMA`. `issueTitle` and `issueText` build a go-fabric report's
  through them; their output is unchanged.
- `docs/embedding.md`: an issue template for a tracker with an issue
  guard opens the issue form and puts the text in its `report` field
  (`…/issues/new?template=bug_report.yml&title={title}&report={body}`), so
  a generated issue is not closed as composed outside the form.

## [0.29.0] - 2026-12-20

Contract unchanged (0.26.0). The issue title of a diagnostic report tells reports apart (#151).

### Changed

- The issue title of a diagnostic report tells reports apart (#151):
  `Diagnostic report: <kind> (<code, else outcome>) · <role> · <failed
  step> · <start date> · <id>` instead of the kind and the code alone, so
  two start failures no longer open as the same `Diagnostic report:
  startup`. Every part is a field the public variant carries unchanged;
  the error text stays out. Reports of one problem share the part before
  the date. A host adds its product or version by writing it around
  `{title}` in its issue template (`Options.IssueURL`); no new option.

## [0.28.0] - 2026-12-19

Contract unchanged (0.26.0). The report view offers the public JSON report to attach to an issue (#146); go-fabric v0.45.0 (metric attributes, issue 824).

### Added

- The report view downloads a report's public variant as JSON ("Download
  report (JSON)"), the file go-fabric's issue rule asks to attach (#146).
  "Copy issue text" and "Open issue" save that file too, the issue text
  names it and asks the user to attach it, and the too-long notice names
  it. The full variant is never offered for an issue. When the public
  JSON cannot be fetched, copy and issue stay disabled.

### Changed

- go-fabric v0.44.0 → v0.45.0 (go-fabric issue 824): `contract.Metrics` takes `attrs ...slog.Attr`. The module's own code implements no metrics port, so nothing changes for the API; only the e2e test's counting fake follows the new shape.

## [0.27.0] - 2026-12-19

Contract 0.26.0 over 0.25.0, additive. Breaking in Go: every callback
of the Go API takes a context first (go-fabric v0.44.0, issue 811).

### Added

- `ReportSection.ref` (`id`, `path`): the host's own report a section of
  a diagnostic report refers to (go-fabric `diagreport.SectionRef`,
  thingfabric/go-fabric#807). The path is relative to the host's base.
- `fabricui.NodePending.ReportID` and `Status.pending_report`: the
  diagnostic report that explains why a node is pending (a failed start's,
  say). The status page links it on the node's Diagnostics page
  (`#/node/diagnostics?report=<id>`), which opens it (#139).
- The report view renders a report's host sections (#141): title, source,
  the attributes as a key/value list in the order the host gave them, and
  the text, preformatted when it spans lines. A section's `ref` is shown as
  its id and path in text, not as a link: the page is told no host base to
  resolve the relative path against.

### Changed

- go-fabric v0.44.0 (from v0.41.0): host callbacks and host entry points
  take `ctx context.Context` first (go-fabric issue 811), the tracing
  port (issue 812), `fabrictest.TB`.
- **Break (Go API): callbacks take a context** (go-fabric issue 811). The
  context go-fabric hands its callback is passed on, so a host's values
  and a tracer's span reach the host's own work; a host entry that
  changes fabricui state takes the caller's context and hands it to the
  subscribers. Migration: add `ctx context.Context` as the first
  parameter of every callback below and pass a context to every call:
  - `NodeSource` (forced by `*node.Node`): `OnHealthSample(fn
    func(ctx context.Context, s node.HealthSample))`,
    `OnDiagnosticEvent(fn func(ctx context.Context, e
    node.DiagnosticEvent))`, `OnDiagnosticReport(fn func(ctx
    context.Context, s node.DiagnosticReportSummary))`, and so
    `NodeSwitch`'s; `DiagnosticReportKeeper.OnDiagnosticReport(fn
    func(ctx context.Context, s diagreport.Summary))` and
    `MemoryReports`'. A wrapper that forwards them changes its signature
    only.
  - `NodeObservers(push func(ctx context.Context, e Event), open bool)`
    and `ObserveNode(n NodeSource, push func(ctx context.Context, e
    Event))`: push receives the context of the go-fabric callback the
    event came from.
  - `EventSource.Subscribe(fn func(ctx context.Context, e Event))`,
    `Events.Subscribe` likewise, and `Events.Publish(ctx
    context.Context, ev Event)`: a host passes the context of the change
    it publishes (its request's, its rebuild's).
  - `ControllerSource.Observe(fn func(ctx context.Context, e
    ControllerEvent))` and `ControllerSource.OnDiagnosticEvent(fn
    func(ctx context.Context, e DiagnosticEvent))`;
    `DiagnosticReportSource.OnReport(fn func(ctx context.Context, s
    ReportSummary))`; `PairOptions.Progress func(ctx context.Context,
    step PairingStep)` and `PairOptions.Transport func(ctx
    context.Context, d BLEDecision)`. `gofabric.ControllerOf` passes
    go-fabric's contexts on; a coalesced `node_updated` carries the
    values of the change that armed it, without its cancellation.
  - `Operations.SetLogLevel(ctx context.Context, l slog.Level) error`
    (the request's context) and `Operations.ObserveLog(fn func(ctx
    context.Context, r LogRecord))` (the context the record was logged
    with, `slog.Handler.Handle`'s); `MemoryOperations.Record(ctx
    context.Context, t time.Time, l slog.Level, msg string, attrs
    map[string]string)`; `MemoryReports.Keep(ctx context.Context, r
    *diagreport.Report)`.
  - `gofabric.Credentials.WiFi(ctx context.Context, id string) (ssid,
    passphrase string, ok bool)` and `Thread(ctx context.Context, id
    string) (dataset []byte, ok bool)`, and `MemoryCredentials`': a
    port the host may answer with I/O, called with the pairing's context
    (cancellation included).
  The routes publish their own events under the request's context
  without its cancellation. No behaviour change beyond the context.
- A pending node whose host set a report source (`Options.NodeReports`,
  `NodeEntry.Reports`) serves that source on `GET`/`POST
  …/diagnostic-reports` and `GET …/diagnostic-reports/{report}` instead
  of answering 503 `node_pending` (the node stream already carried the
  source's `diagnostic_report` while pending; a test pins it now);
  `POST` is the source's to decide, and its `ErrNodePending` refusal of
  go-fabric's kinds stays 503 `node_pending`. Without a host source a
  pending node answers as before. The Diagnostics page shows the host's
  reports while pending, with the host's own kinds as the only
  diagnoses, and a notice in place of the node's sections (#139).

### Fixed

- `createClient` trims the base URL's trailing slashes without a regex:
  `/\/+$/` took quadratic time on a base with many inner slashes (CodeQL
  `js/polynomial-redos`).

## [0.26.0] - 2026-12-16

Contract 0.25.0 over 0.24.0, additive. Additive in Go: `fabricui.HostDiagnoser`.

### Added

- A node's and the controller's pages cut a host's own report kind on
  demand (go-fabric-server's `server`, say). A report source that
  implements the optional port `fabricui.HostDiagnoser`
  (`DiagnoseKinds() []string`) declares which of its host's kinds its
  `Diagnose` cuts; the report lists name them as `diagnose_kinds`, the
  run-diagnosis selector on both Diagnostics pages offers them after
  go-fabric's (labelled `report.run.<kind>`, else as the kind is), and
  `POST …/diagnostic-reports` passes one to the source instead of
  refusing it. `DiagnoseRequest.kind` is a pattern instead of go-fabric's
  enum; a kind neither go-fabric's nor declared is still 400, and
  go-fabric's kinds keep their rules.
- The contract guard reads an enum that became a pattern every old value
  matches as wider, not narrower.

## [0.25.0] - 2026-12-16

Contract 0.24.0 unchanged. Additive in Go: `gofabric.ControllerReports`, and a host's report source on a node's pages (`NodeEntry.Reports`, `Options.NodeReports`).

### Added

- `gofabric.ControllerReports(ctrl)`: the controller's
  `DiagnosticReportSource`, the one the controller routes serve (the
  adapter's `DiagnosticReports` returns it), the twin of
  `fabricui.NodeReports(n)`: a host that serves the reports on another
  surface, with or without the pages, answers the same kinds with the
  same refusals instead of copying the controller's diagnose mapping.
- `Options.NodeReports` and `NodeEntry.Reports`: a node's diagnostic
  reports as its pages serve them (the three report routes and the
  stream's `diagnostic_report`), in place of `NodeReports(Source)`, so a
  host adds reports of its own kind to a node's Diagnostics page as it
  already could to the controller's. Nil keeps the node's own.
- The report pages name the kind `server` (go-fabric-server's start and
  host report), show any other kind go-fabric does not keep as written,
  and offer a kind in the filter once the list holds a report of it.

## [0.24.1] - 2026-12-15

Contract 0.24.0 unchanged in meaning; its document now validates as OpenAPI 3. Additive in Go.

### Added

- `fabricui.NodeReports(n)`: the node's `DiagnosticReportSource`, the one
  the node routes serve, so a host that offers the reports on another
  surface (an assistant's tools) answers the same kinds with the same
  refusals instead of copying the node's diagnose mapping (#132).
- `make contract-check` validates `contract/openapi.yaml` as an OpenAPI 3
  document (`tools/openapivalidate`, kin-openapi from the tools module).

### Fixed

- `contract/openapi.yaml`: eight descriptions in flow mappings held an
  unquoted comma, which ended the scalar and made the rest an extra
  sibling key, so an OpenAPI validator refused the document
  (`ReportDiagnosis.shared` and seven older ones: `window_deadline`,
  `store`, `source`, `node_id_hex`, a value's `value`, `name`,
  `dataset_hex`). They are quoted; the generated Go and TypeScript
  comments carry the whole text now (#131).

## [0.24.0] - 2026-12-15

Contract 0.24.0 over 0.23.0, additive over HTTP; the Go API breaks (see
Changed). go-fabric is lifted to v0.41.0 (its `diagreport` package with
the report's subject and trigger on `Summary`, and the report facade on
`node.Node` and `controller.Controller`; the release moves it
to go-fabric's tagged release).

### Added

- Diagnostic reports of both families. `GET
  /node/diagnostic-reports`, `/nodes/{node}/diagnostic-reports` and
  `/controller/diagnostic-reports` list the kept reports of every kind,
  newest first, narrowed by kind and by fabric and endpoint (node) or
  node (controller); `GET …/{report}` serves one as JSON or Markdown, in
  the public variant (the default, every identifier replaced) or in full,
  as an attachment; `POST …/diagnostic-reports` runs an on-demand
  diagnosis — `reachability`, `composition`, `command`, `update`,
  `startup` — and
  answers its report. A kept report reaches both streams as
  `diagnostic_report`. Every route is an admin's.
- A failed commissioning names its report: `Problem.report_id` and the
  failed `commissioning_progress`'s `report_id`.
- `Options.IssueURL`, the host's issue template with `{title}` and
  `{body}`; both statuses carry it as `issue_url`.
  `ControllerCapabilities.diagnostic_reports` says whether the controller
  keeps reports.
- The pages: a reports card on both Diagnostics pages (the list, a report
  with its diagnosis, responsibility, guided steps, evidence, probes and
  timeline, the on-demand diagnoses); an error panel in the Commission
  page for a failed commissioning's report; an offline hint on a
  controller node that is not connected and has a reachability report.
  Each report can be downloaded in the public variant (Markdown) or in
  full (JSON); "Copy issue text" and "Open issue" take the public
  variant only, the latter only with an issue URL. A diagnosis is
  translated by its code and each guided step by its id where the
  catalogue has them (the pairing diagnoses in German); in English, and
  for a code the catalogue lacks, the report's own text is shown. An
  issue whose text is too long for a link opens no tab: the page says to
  copy the text instead.
- `fabricui.DiagnosticReportsOf`, the port of a go-fabric report keeper;
  `fabricui.MemoryReports`, an in-memory keeper holding 20 reports per
  kind; the memory controller
  keeps a `startup` report and a pairing report for every code no device
  answers (`MemoryController.NoDiagnosticReports` turns them off).

### Changed

- **Break (Go API).** `fabricui.NodeSource` gains go-fabric's report
  methods (`DiagnosticReports`, `DiagnosticReport`,
  `OnDiagnosticReport`, `DiagnoseReachability`, `DiagnoseComposition`,
  `DiagnoseCommand`, `DiagnoseUpdate`, `DiagnoseOwnUpdate`,
  `DiagnoseStartup`). `*node.Node` has them: a host that passes the node
  changes nothing; a wrapper of its own forwards them.
- **Break (Go API).** `fabricui.ControllerSource` gains
  `DiagnosticReports() DiagnosticReportSource`. `gofabric.ControllerOf`
  implements it; a source of its own returns nil (no reports, 501) or
  `fabricui.DiagnosticReportsOf(keeper, diagnose)`.
- The import guard admits go-fabric's `diagreport`, the type package the
  node facade's report aliases point at.

## [0.23.0] - 2026-12-13

Contract 0.23.0 over 0.22.0, additive. go-fabric is lifted to v0.38.1 (a
SQLite transaction takes the write lock at its begin, go-fabric#778).

### Added

- A pending node (issue #124). `fabricui.NewPendingNodeSwitch(NodePending{Reason, Since})`
  serves a node the host has not started yet; `Set` makes it running,
  `SetPending` pending again (an erase, until the new node started) or
  gives it a new reason, and `Pending` reports the state. While pending
  the switch has no target (`Current` is nil): its methods return
  `fabricui.ErrNodePending` or the zero value instead of panicking.
  `GET /node/status` and `GET /nodes` carry `state` (`disabled`,
  `pending`, `running`), `pending_reason` and `pending_since`; the node
  routes that read the node answer 503 with the new problem code
  `node_pending` and the reason as `detail`. A pending switch is a valid
  `Options.Node` beside `Options.Registry` and a valid `NodeEntry.Source`,
  the same value across every transition, so the node keeps its handler.
- The status page names a pending node, its reason and since when; the
  pairing page offers no window and no codes for it; the node selector
  marks it. Every transition of the switch ends the node stream, so an
  open page reads the node again on the reconnection and turns from
  pending to running without a reload.

## [0.22.0] - 2026-12-12

Contract 0.22.0 over 0.21.0. go-fabric is lifted to v0.38.0,
over v0.37.0. The contract breaks the surface
report's wire form on purpose (five entries in `info.x-accepted-breaks`
against 0.21.0).

### Added

- A node's identity as other controllers show it (issue #120). The node
  id in decimal beside its hex form, on a node's overview and in the
  nodes list, whose search finds a node by it; the page derives it from
  `node_id_hex` with `BigInt`, so no 64-bit id passes through a JS number.
- A bridged device's identity per endpoint (issue #120): `NodeEndpoint`
  and `EndpointDetail` carry `serial_number`, `node_label`, `product_name`
  and `unique_id` from the endpoint's BridgedDeviceBasicInformation
  (`0x0039`), absent where it does not serve the cluster or the value is
  empty. The controller family reads them from its image, the node family
  from the values it serves. The Endpoints and Inventory tabs and the
  node family's endpoint page show them.
- `ControllerNodeSummary` carries `serial_number` (root
  BasicInformation), and in `GET /controller/nodes` `bridged_devices`
  (`BridgedDeviceSummary`: `endpoint`, `serial_number`, `node_label`), one
  per endpoint that serves BridgedDeviceBasicInformation. The nodes list
  searches them: a bridged device's serial number or label finds its
  bridge, and the row names the endpoint and links to it in the Inventory
  tab (`#/controller/node/<id>?tab=inventory&endpoint=<n>`).
- `MemoryController` holds a bridge (node `0x20`): an Aggregator with two
  bridged devices, one with all four fields, one unreachable with a label
  only.

### Changed

- **Breaking (contract):** the surface report is structured, as go-fabric
  v0.38.0 writes it (issue #119, go-fabric review finding #127). In
  `GET /node/surface`, `GET /nodes/{node}/surface`, the decisions of
  `GET /node/endpoints/{ep}` and the status's `surface`: `level_origin` is
  a `SurfaceLevelOrigin` (`{kind, profiles}`, kind `pin`, `explicit` or
  `profile`), a decision's `reason` a `SurfaceReason` (`{code, detail,
  overruled}`, `{}` for a silent keep), an element change's `before` and
  `after` a `SurfaceState` (`{present, revisions, positions, list}`).
  Migration for a client: read `level_origin.kind` instead of the text,
  test a silent keep with an empty `reason` object instead of `""`, and
  render reasons and change sides from their codes; the pages do so
  through the new catalogue keys `node.surface.reason.*` and
  `node.surface.state.*`.
- **Breaking (Go):** `ACLEntry.Privilege` is a `datatype.Privilege` and
  `ACLEntry.AuthMode` a `datatype.AuthMode` (issue #119, go-fabric
  finding #33; `contract.Privilege` is gone). The numbers are the wire's
  as before. Migration: `contract.PrivilegeView` … →
  `datatype.PrivilegeView` …; an `AuthMode` literal `2` →
  `datatype.AuthModeCASE`.
- **Breaking (Go):** `NodeSource.BootReason()` returns
  `gendiagdef.BootReasonEnum` (`thingfabric.dev/go-fabric/cluster/spec/generaldiagnostics`),
  as go-fabric's `node.Node.BootReason` does (issue #122, finding #28);
  `NodeSwitch.BootReason` follows. A host that passes `*node.Node`
  changes nothing; a wrapper forwards the new type. The status's
  `boot_reason` stays a number. The import guard admits that package.
- The go-fabric adapter invokes a command through
  `client.Node.Invoke(ctx, ep, spec.CustomRequest{…}, opts)`
  (issue #122, findings #48, #104; `client.CommandAt` is gone). No
  behaviour change.
- A closed controller answers go-fabric's `controller.ErrClosed`, no
  longer `ErrConfiguration` (go-fabric finding #152); the adapter maps it
  as before, to 500 without a port kind (issue #119).
- The go-fabric adapter reads BridgedDeviceBasicInformation through the
  generated `cluster/spec/bridgeddevicebasicinformation` package, which
  the import rule (`internal/arch`) now allows; the adapter's hand-written
  Reachable ids are gone. The node family keeps hand-written ids for the
  four attributes, since its package imports only go-fabric's facade.

## [0.21.0] - 2026-12-10

Contract 0.21.0, additive over 0.20.0: no route or status change.
go-fabric is lifted to v0.37.0, over v0.36.0; the Go toolchain to 1.27.5.

### Added

- Found updates kept server-side (issue #115, go-fabric#733):
  `GET /controller/updates` answers `available_updates` (`FoundUpdate`),
  the update the controller's checks found per node — its version and
  version string, the version the node ran when it was found,
  `checked_at`, and `check_failed_at` and `check_error` for a later failed
  check of the node's product. go-fabric v0.37.0 keeps the list in the
  controller's database, so it outlives leaving the page, a reload and a
  restart. The go-fabric adapter reads
  `controller.SoftwareUpdates.AvailableUpdates`. The stream's `update`
  event has the kind `withdrawn` (go-fabric's
  `softwareupdate.UpdateWithdrawn`): the node runs the update's version or
  a higher one, or a successful check found none. The Updates page and a
  node's Updates tab show the server's state on open; "Check all" and
  "Check for updates" stay the trigger, and read the state again after
  the check.
- Rename a controller node (issue #115): "Rename" on the node's page and
  in the nodes list opens a dialog with the current label. It writes the
  trimmed label, at most 32 bytes of UTF-8, as BasicInformation.NodeLabel
  (endpoint 0, cluster `0x0028`, attribute `0x0005`) through the attribute
  write. A status other than success stays in the dialog as an error. The
  label is the name every controller reads for the node. The path and
  the trimming follow matterjs-server's dashboard (`util/node-label.ts`,
  `components/dialogs/node-label-dialog/` at `0bd06f2`); its limit there is
  32 characters, the one here 32 bytes.

### Changed

- **Breaking (Go):** `fabricui.SoftwareUpdateSource` has the method
  `Available() []FoundUpdate`, and `fabricui.FoundUpdate` is new. A host
  with its own update source returns what its controller keeps, or `nil`.
  The go-fabric adapter and `MemoryController` implement it.
- **Breaking (UI):** the controller store's `lastCheck` is removed. The
  found updates are `updates.available_updates`, read through
  `foundFor(node)`; `checkErrorFor(node)` gives the failure the controller
  keeps beside a found update, else the failure from this page's last
  check (`checkErrors`). `checkUpdates()` reloads the queue after the
  check.
- go-fabric v0.37.0 (from v0.36.0). The fabric label is set under the
  request's context: `(*commissioner.Fabric).SetLabel(ctx, label)` (issue
  #116). No other break of v0.37.0 reaches this module.
- Go 1.27.5 in `go.mod`, `tools/go.mod` and the workflows.

## [0.20.0] - 2026-12-08

Contract 0.20.0, additive over 0.19.0: no route or status change. go-fabric
is lifted to v0.36.0, over v0.35.0.

### Added

- Live transfer progress (issue #108, option (b); go-fabric#714): the
  controller stream's `update` event has the kind `transfer_progress`
  with `update_transferred` and `update_length` (absent while unknown).
  The go-fabric adapter forwards go-fabric's
  `softwareupdate.UpdateTransferProgress`. It comes at most once a second
  per update, and the transfer's last value always arrives before
  `applying`. `ControllerEvent.UpdateTransferred` and `UpdateLength` carry
  the values. The controller store moves the node's queue entry in place,
  so the Updates page and a node's Updates tab show the percentage as the
  transfer runs, with no reload of the queue per event. A retry counts
  from 0 again.

### Changed

- **Breaking (Go):** every Matter identifier of the Go API is its
  go-fabric `datatype` type (go-fabric v0.36.0, "Typed identifiers"):
  endpoint (`EndpointNumber`), cluster, attribute, command and event id
  (`ClusterID`, `AttributeID`, `CommandID`, `EventID`), fabric index and
  fabric id, node id, vendor id, device type id (now 32 bits), group id,
  event number, data version and session id. It holds for
  `fabricui.NodeSource` and `NodeSwitch` (`RemoveFabric`, `ReadCluster`,
  `ReadAttribute`), the controller port (`ControllerSource.Node`,
  `Decommission`, `SetOnboardingCode`, `ClearOnboardingCode`;
  `ControllerNode.ID`, `EndpointDetail`, `ClusterDetail`, `Events`;
  `SoftwareUpdateSource.Consent`) and its value types (`ControllerFabric`,
  `ControllerSession`, `ControllerPeer`, `NetworkNode`, `OnboardingEntry`,
  `NodeRecord`, `NodeProperties`, `NodeBasic`, `NodeEndpoint`,
  `NodeDeviceType`, `NodeCluster`, `EndpointDetail`, `SemanticTag.MfgCode`,
  `ConformanceViolation`, `ClusterDetail`, `ClusterAttribute`,
  `EventRecord`, `AttributePath`, `CommandPath`, `InvokeResult.Command`,
  `WindowInfo`, `ACLEntry.FabricIndex`, `ACLTarget`, `BindingTarget`,
  `Discovered`, `StoredImage`, `PendingUpdate`, `UpdateCheckFailure`,
  `AvailableUpdate`, `ControllerEvent.Node`), the node family's event
  payloads (`FabricEvent`, `AttributeChangedEvent`, `SessionEvent`) and
  `NodeConfigView.VendorID`. `ACLEntry.Privilege` is a
  `contract.Privilege` (go-fabric #723; the values are unchanged).
  Product ids, discriminators, ACL subjects, the ACL auth mode (the
  wire's numbering, which `contract.AuthMode` does not share), statuses
  and `ClusterElement.ID` (a command, event or
  cluster id) stay plain integers. An untyped constant still fits; a
  variable converts once where it enters (`datatype.NodeID(id)`).
- **Breaking (Go):** `fabricui.Verdict` is an alias of
  `contract.EligibilityVerdict` (go-fabric removed `eligibility.Verdict`).
- **Breaking (Go):** `gofabric.Hooks` registers itself on the
  controller's registry in `ControllerOf` (go-fabric v0.36.0 removed
  `client.Hooks` and `controller.Config.HooksFor`); `Hooks.For` and
  `Hooks.Wrap` are removed. A host drops `cfg.HooksFor =
  hooks.Wrap(cfg.HooksFor)`; its own observers register on
  `ctrl.Registry()` beside the hooks. A host's `topology.Service` is built
  with `topology.New(ctrl, topology.Config{…})` without `Changes`.
- The update manager is go-fabric's `*controller.SoftwareUpdates`.
  go-fabric v0.36.0's update kind `status` is not in the contract's
  `update_kind` and stays off the controller stream: the queue's
  `progress_status` already carries the attempt's status.

## [0.19.0] - 2026-12-07

Contract 0.19.0, additive over 0.18.0. go-fabric stays v0.34.0.

### Added

- The controller family's Updates tab (issues #107, #108): one row per
  node with the version it runs, the version the last check found, its
  queue entry with the transfer's progress, the consent while no entry is
  queued and the node's check error; "Check all" runs
  `POST /controller/updates/check`. The last check lives in the
  controller store, shared with a node's Updates tab, so a tab switch
  keeps it; a finished update reloads the node list.
- `ControllerNodeSummary.software_version`: the node's software version,
  absent when unknown.
- `GET /controller/updates/images` (admin) and
  `capabilities.update_images`: the images the OTA provider has stored,
  by vendor, product, then version descending, read-only; 501 without
  the capability. The page lists them below the nodes while the
  capability is true.
- Go: `fabricui.StoredImage`, the optional port
  `fabricui.UpdateImageSource` (asserted on the `SoftwareUpdateSource`,
  which keeps its methods), `ControllerCapabilities.UpdateImages`,
  `MemoryController.NoUpdateImages`, and
  `gofabric.ControllerOptions.Images` (the store the host passes as
  `controller.OTAConfig.Images`).
- Web: `ControllerUpdates` (page), `Routes.controllerUpdates`,
  `FabricClient.updateImages`, the store's `lastCheck`, `checkUpdates`,
  `consentUpdate` and `progressOf`.

## [0.18.2] - 2026-12-05

No route, field or status change; contract stays 0.18.0.

### Fixed

- The Origin check refuses an `Origin` that carries `?`, `#`, `%` or a
  byte outside printable ASCII: no origin a browser sends has one (RFC
  6454 sections 6.2 and 7.1). Before this a query or fragment after an
  admitted host passed, and a percent-escaped non-ASCII byte was decoded
  before the comparison with the request's `Host`. Found by the nightly
  `FuzzOrigin` (2026-11-30 and 2026-12-05); its oracle now asserts the
  refusal, and the inputs are seeds.

### Security

- The development override of `minimatch` (pulled in by
  `openapi-typescript` through `@redocly/openapi-core`) is 11.0.10 (was
  11.0.1), outside the affected ranges of the repository's two open
  Dependabot alerts on `minimatch`; Dependabot's own update failed on the
  pinned override. Development only; nothing of it lands in the
  bundle.

## [0.18.1] - 2026-12-05

go-fabric v0.34.0. No route, field or status change; contract stays
0.18.0.

### Changed

- `GET /controller/topology` without `refresh` answers through go-fabric's
  `topology.Service.Snapshot` (go-fabric#676): the graph the page is
  handed is the one the service's change gate compares its next rebuild
  against, so a node shown and removed before the debounced rebuild of
  its commissioning ran is told as removed to the service's observers.

### Hosts

- **go-fabric v0.34.0** is the minimum a host builds with. It removes
  every deprecated identifier and moves the server runtime of
  `cluster/spec` to `cluster/specserver`; a host migrates its own uses
  when it lifts its pin to meet this one; see go-fabric's changelog
  (0.33.0, 0.34.0).

## [0.18.0] - 2026-12-04

Contract 0.18.0, additive: `Options.AdminSecret` (#102), token mode with
the host's admin secret.

### Added

- `Options.AdminSecret` (#102): the host's admin credential for token
  mode, typically the API token it already has. Set, the handler draws
  no token: a request has admin rights when its `X-Fabric-UI-Token`
  header carries the secret (compared in constant time, on SHA-256
  digests); every `x-admin` route answers 403 `forbidden` without it.
  `GET /node/status`, `/nodes/{node}/status` and `/controller/status`
  carry no `csrf_token` but `admin_secret: true` and `admin`, whether the
  request carried the secret. The secret is in no log, no answer, no
  fixture and no error text. `Admin` and `AdminSecret` together, a
  secret shorter than 16 bytes, or one with a byte outside visible ASCII
  fail `NewHandler` and `Mount`. A request with the secret is served
  `host_secrets` and the onboarding inventory, as an admin of host mode
  is; without it, or with a wrong one, they stay closed.
- Wrong admin secrets are throttled per source, the request's remote
  address: after 5 within a minute (counted from the first) every request
  of that source that carries `X-Fabric-UI-Token` answers 429
  `too_many_attempts` with `Retry-After` until the minute ends, the right
  secret included, since it is not compared then. A request without the
  header passes. The table holds at most 1024 sources, each expiring with
  its minute; beyond, sources share one entry. New problem code
  `too_many_attempts` and the `TooManyAttempts` response, at handler
  level.
  Fixtures `node-status.200-admin-secret` and
  `controller-status.200-admin-secret`, used on both sides.
- The shell's login form: while a status says `admin_secret` and the page
  holds no accepted secret, the form takes the place of the pages and no
  stream opens; the accepted secret is kept in the tab's
  `sessionStorage` and sent on every request, the streams included; a
  status answering `admin: false`, a 403 `forbidden` or a 429
  `too_many_attempts` drops it and the form asks again (the 429 with its
  own notice). A header, not a cookie, so no CSRF token: a cross-site
  form cannot set it. `FabricClient.onAdminSecret` tells a host's own
  shell the same.

### Hosts

- Opt-in: without `AdminSecret` token mode is unchanged (go-ha2fabric,
  openccu-loom keep working as they are).
- go-fabric-server passes its API token as `AdminSecret` (at least 16
  bytes of visible ASCII) and no longer needs
  `--web-admin-unauthenticated` on loopback for the pages.
- Behind a proxy every request has the proxy's address, so one source's
  wrong secrets throttle all of them: such a host weighs host mode
  (`Admin`) instead.

## [0.17.0] - 2026-12-03

Contract 0.17.0, additive: `Options.ReplaceOwnWindow` (#99) and
`Options.HostSecrets` (#100), on go-fabric v0.32.0.

### Added

- `Options.ReplaceOwnWindow` (#99): `POST /node/pairing/window` and
  `POST /nodes/{node}/pairing/window` replace the node's own window
  instead of answering 409 — the window an uncommissioned node opens at
  start, the one go-fabric reopens after a fresh window closed, and one
  the route opened whose duration has passed. A window the route opened
  that still runs, and an administrator's window, stay 409. The
  replacement is decided after the admission, body, duration and topology
  checks, under the lock that serialises the opens, so a request refused
  there (403, 400, 503) leaves the window open. The route tells its own
  window by go-fabric's `WindowSnapshot.Generation` together with its
  `OpenedAt`: two windows opened at one clock instant are not mistaken for
  each other, nor is a node swapped in through `NodeSwitch`, whose
  generations start again. The window is replaced in place
  (`node.OpenBasicWindow`, `node.OpenOwnWindow`), not closed first:
  `node.CloseWindow` would close an administrator's window opened after
  the check, while the open refuses one with 409. The stream therefore
  reports one `window_opened` and no `window_closed`. Default off:
  without the option nothing changes.
- `Options.HostSecrets` and `HostSecret{Label, Value, Hint}` (#100):
  values of the host an administrator needs and nobody else may read,
  such as an API token the host created. `GET /node/status` (and
  `/nodes/{node}/status`) answers them as `host_secrets` to a request
  with admin rights in host mode (`Options.Admin` set) only, as the
  onboarding codes; in token mode the status hands the token to every
  reader, so there the field is always absent. For any other request it
  is absent and the hook is not asked. Never logged; the answer carries
  `Cache-Control: no-store`. The status page shows each value hidden
  behind a reveal toggle, with a copy button. Fixture
  `node-status.200-secrets`, used on both sides.

### Changed

- go-fabric `v0.30.0` → `v0.32.0`. The stream and the fresh window's
  credentials tell a window by its `Generation` beside its `OpenedAt`.

### Hosts

- **go-fabric v0.32.0** is the minimum a host builds with. Its own
  changes (`WindowSnapshot.Generation`; the OnOff switch of a "with
  On/Off" LevelControl command reaches the OnOff server's listeners as
  `contract.OriginCommand`, a behavioural change for a host that tells
  its own Sets apart by origin) are the host's when it lifts its pin;
  see go-fabric's changelog (0.31.0, 0.32.0).
- openccu-loom sets `ReplaceOwnWindow: true` and drops its wrapper that
  revoked the boot window before the handler's checks
  (SukramJ/openccu-loom#1207).
- go-fabric-server passes its API URL through `HostSecrets`.

## [0.16.1] - 2026-11-29

go-fabric v0.30.0 and the other dependencies brought up to date. No
route, field or status change; contract stays 0.16.0 (three descriptions
reworded, below).

### Hosts

- **go-fabric v0.30.0** is the minimum a host builds with. Its own
  changes across v0.29.0 and v0.30.0 (a cancelled commissioning returns
  the cancel's reason and no longer ends once CommissioningComplete is
  started, `OnSurfaceChanged` runs after the assembly's locks are
  released, `BD-chip-Thermostat-Schedules` retired) are the host's when
  it lifts its own pin to meet this one; see go-fabric's changelog
  (0.29.0, 0.30.0).

### Changed

- go-fabric `v0.28.0` → `v0.30.0`; no source change. `go mod tidy` lifts
  `golang.org/x/net` `v0.63.0`, `golang.org/x/sys` `v0.50.0`,
  `modernc.org/libc` `v1.80.1`, `modernc.org/sqlite` `v1.63.0`.
- `timeout_seconds` (`docs/contract.md`, the contract's description):
  none of the commissioning's bounds ends it once CommissioningComplete
  is started (go-fabric v0.29.0 on).
- `surface_changed` (`docs/contract.md`): go-fabric delivers it after
  the assembly's locks are released, usually but not always before the
  call that assembled returns, so it may reach the stream after the
  route's `endpoints_changed`.
- `extensions` (the contract's two descriptions): the enabled register
  IDs without the retired ones, as go-fabric reports them.
- The fixtures' surface report enables
  `BD-chip-TimeSynchronization-Features` in place of the retired
  `BD-chip-Thermostat-Schedules`; six fixtures re-recorded (`extensions`,
  and `node-surface.200`'s `policies` digest).
- npm, bundled: `@lucide/svelte` `1.82.0` → `1.83.0`;
  `THIRD-PARTY-NOTICES.md` follows; the bundle `fabricui/dist` is rebuilt.
- Pinned tools: golangci-lint `v2.14.0` → `v2.15.0`, govulncheck
  `v1.8.0` → `v1.10.0` (`Makefile`, CI).

## [0.16.0] - 2026-11-27

Contract 0.16.0, additive: `POST /controller/nodes/{id}/ping` declares 409
and 502 — the #85 close-out.

### Added

- `pingNode` declares 409 `conflict` and 502 `node_error`, as every other
  acting route under `/controller/nodes/{id}`; the go-fabric adapter's
  ping answers 502 when the request's deadline ends it, which was
  undeclared before. Fixtures `controller-node-ping.409` and `.502`, used
  on both sides.
- `TestController_SourceKindsOnlyWhereDeclared`: every port kind against
  every fallible controller route, the credential store and the update
  source failing too, judged by the status guard.
- An end-to-end test lets go-fabric's real update manager fail one
  product (an offline image store, one stored image corrupted) and reads
  the route's `errors` and the single `check_finished`.

### Changed

- A source's error answers its kind's status only where the operation
  declares it; anything else is 500 with the cause in the log.
  `getNodeEndpoint`, `getNodeCluster`, `discoverDevices`,
  `setFabricLabel`, `getControllerTopology`, `listCredentials`,
  `setCredential`, `removeCredential` and `consentUpdate` answered an
  undeclared 404, 409 or 502 for such an error before.
- **Status change 400 → 500** on `POST /controller/commission`: go-fabric's
  `controller.ErrConfiguration` — a closed controller on both paths, a
  wrong host `Pair` template on the code path — is the host's state, not
  the request's fault; the progress detail is `failed`, not
  `invalid_argument`. `discoverDevices` answers the same closed
  controller 500 already. A pairing code's own fault stays 400.
- The node page's "not in effect" notice clears on `endpoints_changed`
  only; `surface_changed` refreshes the status and the topology but
  leaves the notice.

### Hosts

- A host that rebuilds the node on its own publishes `endpoints_changed`
  through its `fabricui.Events` once the rebuild returned nil; without it
  an open page keeps the "not in effect" notice until a rebuild through
  the routes.
- A host with its own `ControllerSource`, `CredentialStore` or
  `SoftwareUpdateSource`: a kind an operation does not declare is 500
  now (the port's godoc names the kinds per method).
- A host that sees 400 for a commissioning on a closed controller or a
  `Pair` template the controller refuses sees 500 now, with the cause in
  its log.

## [0.15.0] - 2026-11-27

Contract 0.15.0, additive: `PUT /controller/fabric/label` declares 409
`conflict` (#85).

### Added

- `setFabricLabel` declares 409: a host's `ControllerSource.SetFabricLabel`
  that refuses with an error wrapping `fabricui.ErrConflict` — a label the
  host pins — answers 409 `conflict`, titled "Refused by the host"; before
  it answered the same status undeclared, titled "Refused by the node".
  Fixture `controller-fabric-label.409`, used on both sides.
- `MemoryController.FabricLabelPinned` stands for such a host.

### Hosts

- No change required. A host that pins the fabric label (go-fabric-server,
  `internal/daemon/controllerui.go`) keeps returning `fabricui.ErrConflict`;
  the shipped adapter never does.

## [0.14.2] - 2026-11-27

go-fabric v0.28.0 and the other dependencies brought up to date. No
behaviour, route or contract change; contract stays 0.14.0.

### Hosts

- **go-fabric v0.28.0** is the minimum a host builds with. Its own
  changes across v0.27.0 and v0.28.0 (calls that now refuse input they
  accepted before, five identifiers deprecated and removable in
  `v0.29.0`, `Partition.Batch`'s `*BatchError` and its reassembly
  redone by the next batch) are the host's when it lifts its own pin to
  meet this one; see go-fabric's changelog (0.27.0, 0.28.0).

### Changed

- go-fabric `v0.26.0` → `v0.28.0`; no source change, no deprecated
  identifier in use.
- `github.com/oapi-codegen/runtime` `v1.9.0` → `v1.9.1`.
- npm, bundled: `@lucide/svelte` `1.74.0` → `1.82.0`, `svelte` `5.57.3` →
  `5.59.2`, `tailwind-merge` `3.7.0` → `3.7.1`; `THIRD-PARTY-NOTICES.md`
  and `licenses/npm/svelte.txt` (copyright year) follow; the bundle
  `fabricui/dist` is rebuilt.
- npm, development only: `@sveltejs/vite-plugin-svelte` `7.3.2`,
  `@testing-library/jest-dom` `8.0.0`, `@types/node` `26.6.11`, `vite`
  `8.4.0`, `vitest` `5.1.2`.

## [0.14.1] - 2026-11-24

go-fabric v0.26.0. No behaviour, route or contract change; contract
stays 0.14.0.

### Hosts

- **go-fabric v0.26.0** is the minimum a host builds with. Its own
  changes (servers that now refuse input they accepted before, `node`'s
  `Batch` judged at the commit, the ledger client's move from
  `controller/dcl` to `dcl` with deprecated forwarders) are the host's
  when it lifts its own pin to meet this one; see go-fabric's changelog
  (0.26.0).

### Changed

- go-fabric `v0.25.0` → `v0.26.0`; no source change, no deprecated
  identifier in use.

## [0.14.0] - 2026-11-24

The repository moved to `github.com/thingfabric/go-fabric-ui`
(the old URLs redirect). Contract 0.14.0: no route, field, status or
code changes, but the problem `type` URIs move — a break for a client
that compares `type` as a string. go-fabric v0.25.0
(`thingfabric.dev/go-fabric`) stays the minimum.

### What a consumer must do

- **Go:** `go get thingfabric.dev/go-fabric-ui@v0.14.0`, replace every
  import `github.com/SukramJ/go-fabric-ui/…` by
  `thingfabric.dev/go-fabric-ui/…` (for example
  `grep -rl github.com/SukramJ/go-fabric-ui --include=*.go . | xargs sed -i 's#github.com/SukramJ/go-fabric-ui#thingfabric.dev/go-fabric-ui#g'`),
  then `go mod tidy`. The old path stays at v0.13.0; a type from it is
  a different type.
- **npm:** `npm uninstall @sukramj/fabric-ui && npm i @thingfabric/fabric-ui`,
  and rewrite the imports (`@thingfabric/fabric-ui`,
  `@thingfabric/fabric-ui/client`, `@thingfabric/fabric-ui/theme`,
  `@thingfabric/fabric-ui/theme/tokens.css`) and a Tailwind `@source`
  that names `node_modules/@sukramj/fabric-ui`.
- **Problems:** a client that compares a problem's `type` matches
  `https://thingfabric.dev/go-fabric-ui/problems#problem-<code>`
  instead of
  `https://github.com/SukramJ/go-fabric-ui/blob/main/docs/contract.md#problem-<code>`
  — or, better, matches on `code` (or `X-Problem-Code`), which did not
  change.

### Changed

- **Module path** `github.com/SukramJ/go-fabric-ui` →
  `thingfabric.dev/go-fabric-ui` (`go.mod`, `tools/go.mod`, every import,
  the import guard, the coverage floors, the linter's local prefix).
- **npm scope** `@sukramj/fabric-ui` → `@thingfabric/fabric-ui`
  (`ui/package.json`, its lock file, the release workflow, the docs);
  the page context's `Symbol.for` key follows the package name.
- **Problem `type` URIs** (breaking for a string compare, see above):
  `problemTypeBase` is `https://thingfabric.dev/go-fabric-ui/problems#problem-`;
  the fixtures are re-recorded. `contract/previous/` is release 0.13.0.
- Links to the repository, go-fabric, go-fabric-server and go-ha2fabric
  point at `github.com/thingfabric/…`; go-fabric's glossary at
  `docs.thingfabric.dev`. The release workflow runs for the owner
  `thingfabric`; npm's trusted publisher of `@thingfabric/fabric-ui` is
  set to `thingfabric/go-fabric-ui` and `release-on-tag.yml`.

## [0.13.0] - 2026-11-22

The controller family's Inventory tab — a
commissioned device's onboarding code kept with the node, shown on
request, printed as a label and attached afterwards (typed, scanned, or
read from a photograph in the browser). Contract 0.13.0, additive over
0.12.0 (no accepted break). go-fabric v0.25.0 (`thingfabric.dev/go-fabric`) stays the minimum.

### Hosts

- **`ControllerSource` grows by three methods**: `OnboardingInventory`,
  `SetOnboardingCode` and `ClearOnboardingCode`, with the port's own
  types (`OnboardingEntry`, `SecretText`, `OnboardingSource`,
  `OnboardingChecks`) and refusals (`*OnboardingInvalid`,
  `*OnboardingMismatch`). A host's own source implements them, or reports
  `ControllerCapabilities.OnboardingCodes` false and returns
  `ErrNotImplemented`; any error other than the refusals,
  `ErrNodeNotFound` and (on the attach) `ErrConflict` is 500.
- **`gofabric.ControllerOptions.OnboardingCodes`** serves the inventory;
  off by default, so an upgrade hands out no passcode. Set it only behind
  an access control fit for an export of the fabric's keys, and set
  go-fabric's `controller.Config.KeepOnboardingCodes` to keep the codes of
  newly paired devices (`docs/embedding.md`, "The onboarding inventory").
- **Token mode serves no code**: the three routes answer 501 and
  `capabilities.onboarding_codes` is false without `Options.Admin`,
  whatever the source says.

### Added

- `GET /controller/inventory`, `PUT` and `DELETE
  /controller/nodes/{id}/onboarding-code` (admin; every answer
  `Cache-Control: no-store`), the problem codes `onboarding_code_invalid`
  (400) and `onboarding_code_mismatch` (409, with `field`, `code_value`
  and `node_value`), `capabilities.onboarding_codes` and
  `ControllerNodeSummary.has_onboarding_code`. A `code` longer than 512
  characters (the contract's `maxLength`) is 400 `bad_request`.
- The Inventory tab (`#/controller/inventory`, exported as
  `ControllerInventory`): one row per node with how its code came to be
  stored and the identity checks an attached code passed; the code (QR
  image and manual code, with copy) behind "Show code"; "Print labels",
  one label per node with a code (only the button prints labels; a
  browser-menu print prints the page without codes); "Attach code" by typing, the camera
  scan or a photograph (`decodeImage` in the scan chunk, no new
  dependency); "Remove code". The Nodes page's decommission confirmation
  says that a stored code is deleted with the node.
- `MemoryController` keeps the code a commissioning by code used, serves
  the inventory (`NoOnboardingCodes` turns it off) and answers a set
  `OnboardingMismatch` once.
## [0.12.1] - 2026-11-22

go-fabric v0.25.0: the module moved to `thingfabric.dev/go-fabric`
(repository `github.com/thingfabric/go-fabric`). No behaviour, route or
contract change; contract stays 0.12.0.

### Hosts

- **go-fabric's import path is `thingfabric.dev/go-fabric`.** A host that
  embeds this version imports go-fabric under the new path as well:
  `fabricui/gofabric` takes go-fabric's types (`*controller.Controller`,
  `client.Hooks`, …), and a type from `github.com/SukramJ/go-fabric` is a
  different type. Migrate with the one-liner in go-fabric's changelog
  (0.25.0), then `go get thingfabric.dev/go-fabric@v0.25.0`. The minimum
  go-fabric is v0.25.0.

### Changed

- go-fabric `v0.24.1` → `v0.25.0`, imports rewritten to
  `thingfabric.dev/go-fabric`; no identifier changed. Dependabot's
  go-fabric exclusion, the third-party notices and the links to
  go-fabric's repository follow.

## [0.12.0] - 2026-11-19

The review's last run, with go-fabric
v0.24.1; contract 0.12.0, additive over 0.11.0 (no accepted
break). `docs/contract.md` ("Versioning") lists the contract's changes for
the hosts.

### Hosts

- **go-fabric v0.24.1** is the minimum a host builds with. It is the last
  version under `github.com/SukramJ/go-fabric`: `go get` and
  `go list -m -u` report the module deprecated (moved to
  `thingfabric.dev/go-fabric` from v0.25.0). go-fabric v0.24.0's own
  breaks and migrations (its changelog; among them the store's schema
  `v12`) are the host's when it lifts its own pin to meet this one.
- **`fabricui.PairOptions.CommissionTimeout`** (new): the handler sets it
  to 600 s for a code without `timeout_seconds`. A host's own
  `ControllerSource.Pair` that ignores it leaves the commissioning after
  the search unbounded, as before; the adapter hands it to go-fabric's
  `PairOptions.CommissionTimeout` on both paths, the smaller of it and a
  positive `ControllerOptions.Pair.CommissionTimeout` of the host's, so a
  shorter bound of the host's stays.

- **A proxy that replaces `Host` with a name of its own** needs that name
  in `AllowedHosts`; an unlisted name is refused on every request (403
  `host_not_allowed`). 0.11.0's line below said such a proxy makes the
  check pass every request; that holds for the upstream's address and a
  listed name only (`docs/embedding.md`, "Behind an Ingress").
- **`ErrNotImplemented` and `ErrNotRead`** from a host's own
  `ControllerSource` are 501 and 503 only where the contract declares
  them — `NetworkTopology` and `ControllerNode.ClusterDetail`; from any
  other method they are 500, which every controller
  operation declares.
- **The ICD multi-admin refusal** is its own error,
  `fabricui.ErrICDMultiAdmin`, which wraps `ErrConflict`; a host's own
  `ControllerNode.RegisterICD` returns it for the refusal, and
  `errors.Is(err, ErrConflict)` still holds.

### Added

- Problem code `icd_multi_admin` (409 on
  `POST /controller/nodes/{id}/icd/register`); the client's own refusals
  stay `conflict`.
- `window_kind` `other`: an open window of a kind the contract does not
  name, which a later go-fabric may add; before, such a kind reached the
  wire as go-fabric's own text.
- A 500 response (the shared `Problem`) on every controller operation;
  29 of the 40 declared none, though an error of no kind answered 500
  there.

### Fixed

- A discovered device is commissioned through go-fabric's
  `Controller.PairDiscovered` (go-fabric#553), `Pair`'s own pipeline: its
  pairing is in the trace `GET /controller/events` serves and in
  `pair.failures`, and the adapter no longer restates the attestation
  policy, whose unset value still rejects (#81).
- A commissioning from a code without `timeout_seconds` is bounded at
  600 s once the device is found, after go-fabric's one-minute search
  (go-fabric#554's `PairOptions.CommissionTimeout`), or by the host template's own bound when that is shorter.
- A consent for a node removed meanwhile (go-fabric v0.24.0's
  `softwareupdate.ErrNoNode`) is 404, not 500.
- The update check names the nodes of each failed product from
  go-fabric's per-product errors (go-fabric#555) and no longer checks one
  node per product again: one check, one `check_finished` event.
- A discovery `value` at or above 2^31 (a vendor-specific device type)
  is no longer refused with 400 on a 32-bit host: the query parameter is
  `x-go-type: int64`.
- A factory reset passes over a fabric its controller removed meanwhile,
  as go-fabric's own reset does, instead of stopping as incomplete.
- A cluster whose every read failed lists a manufacturer-specific
  attribute last on a 32-bit host too.
- A status request abandoned by its client no longer logs a fabric
  failure and its recovery.
- A node that leaves the controller's registry without a decommission
  (`Registry.Forget`, `Erase`) raises `node_removed`; a decommission and
  a peer's leave raise exactly one.
- An event epoch timestamp above the int64 range is left out
  (`epoch_ms` absent) instead of reaching the page as a negative time.

- Web: an overtaken status read no longer leaves the page loading or the
  node stream on a stale token.
- Web: the token reload no longer hangs when the status route is refused
  as well.
- Web: a refused event or log stream is now shown; for the event
  stream the status is reloaded and the stream reopens when admin
  rights return (the log stream is only shown as refused);
  `subscribeLog` takes an optional `onDenied`.
- Web: the Operation tab appears only when the daemon answers; an
  undecided probe is retried.
- Web: a QR payload the encoder refuses shows the codes without the
  picture.
- Web: `renameNode` and `deleteNode` check the node key.
- Web: the ICD page asks the LIT question only on `icd_multi_admin`.
- Web: a node row follows the host's route; the controller node page
  follows a new tab for the same node.
- Web: the controller's fabric removal is busy while one is in flight.
- Web: node labels count characters, not UTF-16 units.
- Web: the erase poll stops with its page.
- Web: button labels reach 4.5:1 on their fill in each of the four
  built-in palettes (new `--fui-primary-fill`, `--fui-error-fill`,
  `--fui-on-primary`, `--fui-on-error` tokens, each overridable with a
  `-color` suffix); empty-state descriptions use the secondary text
  colour; the update-check error is text-safe.
- Web: diagnostics name the peers on first open; session peers link only
  to known nodes.
- Web: an event time outside the Date range, or absent, no longer breaks
  the events list.
- Web: the endpoint tree lists orphans and survives cycles.
- Web: a repeated schema column is shown once.
- Web: a failed topology reload keeps the graph.
- Web: the not-in-effect notice clears after a rebuild seen on the
  stream.
- Web: the contract guard also catches new required request fields and
  breaks inside inline objects.

### Changed

- go-fabric v0.24.1 (from v0.23.0). No go-fabric identifier the module or
  its tests use is deprecated there, so nothing was migrated. The consent route keeps answering 204 for a version at or below
  the one the node runs, which go-fabric v0.24.0's update manager no
  longer keeps while it knows the running version; its description says
  so.
- Controller hooks of a node that failed to load raise no event: since
  go-fabric v0.24.0 such a node answers its stored address, but it is not
  commissioned and no route lists it.
- The comma-separated `Fields[key]` form of a `Multi` column stays
  accepted, deprecated, with no removal date; godoc and
  `docs/provider.md` no longer say "until v0.2.0".
- `NetworkNode.Kind`'s godoc names `border_router`.
- Tests: every hand-written route is an operation of the contract, and
  the status guard fails on an answered path no operation names; the node stream route's own admin test; every member of the non-admin controller status; the skipped-entry log exactly once and again on
  return.

## [0.11.0] - 2026-11-19

The review's fourth part; contract 0.11.0, additive
over 0.10.0 (no accepted break). `docs/contract.md` ("Versioning") lists
the contract's changes for the hosts.

### Hosts

- **Behind a proxy, the Host check is the proxy's unless the proxy
  forwards `Host` and the host lists the names**: the check sees the `Host` the proxy sends. A
  proxy that replaces it — with a name of its own or the upstream's
  address — makes the check pass every request whatever name the browser
  used; such a proxy serves only its own names, with no catch-all server,
  and refuses any other `Host`, or it forwards the browser's `Host` and
  the host lists the names, which keeps the check. A host that sets
  `AllowHost` (by the proxy's source address) admits every name the proxy
  forwards, reads and writes: the check is then the proxy's — its
  authentication, its server names (`docs/embedding.md`, "Behind an
  Ingress"; godoc of `Options.AllowedHosts` and `Options.AllowHost`).
- **A node without a fabric reopens its own window** after a window the
  page opened on fresh credentials (the default; not with
  `ConfiguredWindow`, whose closed window stays closed) closes or
  expires, on the configured passcode — go-fabric's
  design, now said in the contract (`closeWindow`), the godoc of
  `Options.ConfiguredWindow` and the page; a host that wants no window it
  did not open sets go-fabric's `Commissioning.WindowOnDemand`.
- **`SoftwareUpdateSource.Check`** may return the updates found with a
  `fabricui.UpdateCheckFailures` naming the nodes whose check failed; the
  route answers 200 with them in `errors`. Any other error of `Check` is
  500. A host's own source keeps compiling; the go-fabric adapter checks
  one node per product again after a failed check and names every node
  of a product whose check fails (go-fabric#555 asks for an error per
  product).
- **Commissioning a discovered device** without `timeout_seconds` is
  bounded at 600 s; a code's commissioning is not, so go-fabric's
  one-minute bound on the search stays.
- **32-bit hosts**: the contract's integers of 32-bit unsigned range or
  wider are `int64` in the generated handlers, so a uint32 at or above
  2^31 is no longer a negative number and a consent to such a version
  decodes; the suite runs under `GOARCH=386` (`make test-386`, CI). The
  wire is unchanged; a Go client generated from the contract gets
  `int64` for those fields where it had `int`.

### Added

- `errors` (`UpdateCheckError`) on `POST /controller/updates/check`'s
  answer; `fabricui.UpdateCheckFailures`, `fabricui.UpdateCheckFailure`.
- `window_kind` `administrator_basic`: an administrator's basic window
  (OpenBasicCommissioningWindow), which go-fabric 0.23.0 tells from an
  enhanced one; 0.10.0 on go-fabric 0.23.0 sent it as
  `administrator-basic`, outside its enum. A new value of a response
  enum is additive: a client tolerates a value it does not know.
- Web: the controller Diagnostics page exported from `./pages` as
  `ControllerDiagnosticsPage`; `NodeStore.reassemble()`; `FabricClient.currentToken()`; i18n keys
  `controller.updates.check_failed`, `node.pair.own_window_back`,
  `node.warnings.viewer`; `controller.settings.label_hint` takes `{max}`.

### Fixed

- An unknown fabric index is 404 on `DELETE /node/fabrics/{index}` also
  when the fabric went meanwhile (go-fabric's `node.ErrFabricNotFound`),
  and on `DELETE /controller/nodes/{id}/fabrics/{index}` when the node
  answers InvalidFabricIndex.
- A request go-fabric refuses before sending it (too large for one
  message, malformed) is 400, not the node's 502.
- The fabric label on a controller without a fabric, and an update
  consent the manager refuses, answer 500 as their routes declare, not
  502.
- `gofabric.Hooks.Wrap` chains the host's `Deleted` hook (go-fabric
  0.23.0), and a test fails on any `client.Hooks` field it does not chain.
- Every node's handler, not only the default node's, carries
  `AllowedHosts` and `AllowHost`.
- The open status and node list log a failed fabric read or a skipped
  registry entry when it starts, not per request.
- Web: the node stream reopens on a token change, and a
  non-default node's stream opens once per mount, not twice; the
  token's same-origin test honours `<base href>`.

### Changed

- The status guard also observes the controller adapter's
  tests (`internal/statusguard`).
- A test holds that a commissioning cancelled before CommissioningComplete
  leaves no fail-safe armed.

## [0.10.0] - 2026-11-19

The review's first parts; contract 0.10.0
over 0.9.0. Three breaks are listed in the contract's
`info.x-accepted-breaks`, and the admin gates are a deliberate break for
a client without admin rights; `docs/contract.md` ("Admin rights",
"Requests", "Versioning") and `docs/embedding.md` say what a host does.

### Breaking for hosts

- **Admin rights on the reading routes**: 43 reading operations and the controller and log streams are
  `x-admin`; a request
  without admin rights answers 403 `forbidden` there. Open stay
  `GET /node/status`, `/nodes/{node}/status`, `/nodes`,
  `/operation/info`, `/operation/log/level`, `/controller/status` and the
  node stream. Without admin rights the node status has no
  `config.store`, every warning its code only (`message` empty, no
  `since`) and `attestation_error` a fixed sentence instead of the
  loader's text; the controller status keeps `enabled`, `capabilities`,
  `admin` and `csrf_token`, every other member empty or 0; the node
  stream carries `nodes_changed`, `window_opened` and `window_closed`
  only.
- **The request header in host mode**: with `Options.Admin` set, a
  request has admin rights only when it carries `X-Fabric-UI: 1`
  (`fabricui.RequestHeader`) and `Admin` admits it. The shipped client
  sends it on every request and reads the streams through `fetch`; a
  host's own client sends it as well. A stream the browser's
  `EventSource` opens carries no header and is a non-admin's.
- **A Host check on every route**, in every mode, the bundle included,
  before routing: admitted are `localhost` and names under `.localhost`,
  an IP address without a zone, a name of the new `Options.AllowedHosts`,
  or a request the new `Options.AllowHost` admits; anything else, an
  empty `Host` included, answers 403 `host_not_allowed`. A daemon reached
  under a DNS name lists that name; behind a proxy that forwards the
  browser's `Host` unchanged it sets `AllowHost`, answered from what only
  the proxy produces. `NewHandler` and `Mount` refuse an entry with a
  scheme, port, path, wildcard or white space, and an empty one.
- **The Origin on admin routes**: an `Origin` whose host the name rules
  do not admit — or, for a request `AllowHost` admitted, other than the
  request's own host and port —, `null` or one that does not parse
  answers 403 `origin_not_allowed`; on an open route it makes the request
  a non-admin's.
- **Strict JSON bodies** on both families: a body needs
  `Content-Type: application/json`, else 415 `unsupported_media_type`;
  one JSON value with nothing after it, no unknown member, member names
  exactly as spelled, nested objects included, else 400. Factory reset
  and erase answer their decode errors.
- **`Handler` takes the default prefix only**: `Handler` and `NewHandler` refuse a `Prefix` other than `""` or
  `/api/v1`, where the page reaches its API; `Mount` keeps any valid
  prefix.
- **`Options.Events` is not the handler's hub**: the
  handler keeps a hub of its own, so a host that reads the
  `*fabricui.Events` it passes no longer sees the handler's events there;
  the host's events reach admin streams only, whatever their type.
- **Contract shapes** (`info.x-accepted-breaks`): `Status.fabric_count`
  is optional, absent when the fabric read failed and without a node; the `NodeID` path parameter is 1 to 16 hex digits; the
  `EndpointNumber` path parameter ends at 65534.

### Added

- `fabricui.NewHandler(o) (http.Handler, error)`:
  `Handler` is the same and panics on the error.
- `Options.MaxStreams` caps the event streams a handler serves at once
  (0 is `DefaultMaxStreams`, 64; negative is an error); one more answers
  503 `too_many_streams` with `Retry-After: 5`. Closing `Options.Done`
  ends every open stream and removes its observers; the
  base-context pattern of `docs/embedding.md` still works.
- `Options.AllowedHosts`, `Options.AllowHost`, the constants
  `fabricui.RequestHeader` and `fabricui.DefaultMaxStreams`, and
  `Discovered.HasLongDiscriminator`: 0 is a valid long discriminator.
- 405 `method_not_allowed` with `Allow` (the path's methods, plus `HEAD`
  where `GET` is) for a served path asked with another method; an unknown
  path under the prefix stays 404. Problem codes `method_not_allowed`,
  `too_many_streams`, `unsupported_media_type`, `host_not_allowed`,
  `origin_not_allowed`.
- Contract fields: `Status.window_remaining_seconds` and
  `Pairing.window_remaining_seconds`, `Pairing.window_match`, `EventRecord.number_str` and the query `since_str`, exact
  beyond 2^53 (`number` deprecated), `Applied.reassembled`, `ControllerStatus.admin`,
  `ControllerNodeSummary.auto_subscribe`, the optional
  `CommissionRequest.commissioning_id`, echoed on every
  `commissioning_progress`, else drawn by the server,
  `EndpointBindings.status` for an endpoint whose read the node refused, the write bodies `AclWriteRequest`, `AclEntryWrite`
  and `EndpointBindingsWrite`, and `unknown` in `AclEntry.privilege` and
  `auth_mode`. The numeric twins of the 64-bit ids are
  deprecated.
- A standing fuzz run: `make fuzz` with `FUZZTIME`, a nightly job at three
  minutes per target, seeds in every `go test`.
- `Options.FrameAncestors`: further origins that may frame
  the page, each a CSP host-source naming the parent's origin; `Handler`
  panics and `NewHandler` and `Mount` fail on anything else, and on an
  entry that admits any parent (`*`, `https:`, `https://*`, a wildcard
  over one label such as `https://*.com`). A wildcard over a public
  suffix of more than one label (`https://*.co.uk`) is not recognised and
  admits every site under it: name the parent's own domain. The default
  admits the page's own origin only, which is the Ingress parent. See `docs/embedding.md`, "Response
  headers and framing".
- The client keeps 64-bit integers in generic values exactly: `value`, `data` and `response` of the controller's
  attribute, event and command answers and of `cluster_event` are parsed
  losslessly, an edited value is sent as typed, and a number outside the
  safe range is refused. New exports of `./client`: `JsonText`,
  `isRawJson`, `jsonText`, `parseJson`, `stringifyJson`.
- A host's `subscribe(onEvent, onResync?)` may take a second argument,
  called after a reconnect so the page reloads what it missed; the stores
  add `disconnect()` and `resync()`.
- Status text tokens `--fui-{primary,error,warning,success,info}-text`,
  at least 4.5:1 on the card and on a badge's tint; under the HA skin
  they mix the host's colour, and `--fui-<status>-text-color` sets one
  exactly.
- Catalogue key `common.locale`: the BCP 47 tag dates are formatted with;
  a host that adds a language sets it.

### Fixed

- A fabric label set twice in quick succession ended at the first one:
  the background push of the first label set the controller's fabric
  label back to it after the second was set. The push now sends the
  last label set through `SetFabricLabel`, and a label set during a push
  asks for another round with it.
- The standalone shell no longer shows the Operation page before its
  status probes answered: on a node page whose status answered after
  `GET /operation/info`, the shell briefly chose the Operation page,
  which read the log without the token the status brings and was
  refused (403).
- Every status a route answers is declared on its operation, guarded by
  a test: 404 for an unknown fabric index on
  `DELETE /node/fabrics/{index}`; 500 on `GET /node/compatibility` when
  the fabric read fails; 409 when the controller's client
  refuses a call itself — an ICD operation, a disabled node, a fabric
  operation in progress — instead of 502; 409 and 502 on
  enable, disable and auto-subscribe, 502 on discovery; 413 and 415 on
  every operation with a body.
- 400 for endpoint 65535, a fabric label over 32 bytes of UTF-8, a setup passcode the specification excludes and a malformed `commissioning_id`.
- A discovered device's commissioning applies the `Pair` template's
  attestation policy; an unset one rejects a failed attestation, as the
  controller facade applies it.
- The node family's endpoint detail names a device type with the
  operator's label, as the list does.
- `docs/`: the Options table is complete, go-fabric's
  `logring` is named as shipped, README and CONCEPT state
  every release, and the comments' citations carry their
  tags.
- `theme/tokens.css` applies inside a shadow root (#72): each selector
  anchored on the document element names its `:host` form beside it
  (`:root, :host`, `html.dark, :host(.dark)`, `html[data-skin="ha"],
  :host([data-skin="ha"])`, the HA dark block, `html, body, :host`). A host
  that adopts the sheet in a shadow root sets `class="dark"` and
  `data-skin="ha"` on its custom element. The document-level values do not
  change.
- A hash with a malformed `%` sequence (`#/node/%`) opens the default
  node's status page instead of throwing `URIError` in the shell.
- A failed `Mount` leaves the host's mux as it was: the API
  is built on a mux of its own and registered as the one pattern
  `Prefix + "/"`, after every route pattern was looked up on the host's
  mux; before, a duplicate pattern failed the mount after part of the
  routes were registered. A route the host registers under the prefix
  afterwards shadows the API's.
- `NodeSwitch.Set` ends every stream a handler serves over the switch,
  so the page reconnects and observes the new node; before, a stream open
  across an erase stayed on the erased node.
- A commissioning window replaced by another without closing (an
  administrator's window over the node's own) raises `window_opened`
  again; a `window_opened` may follow a `window_opened`.
- `GET /node/pairing` keeps serving the handler's fresh window when the
  node could not publish its record; two concurrent
  `POST /node/pairing/window` answer 200 and 409 instead of both 200; the fresh credentials are dropped when the window ends.
- The controller adapter answers the first failed status of a chunked
  list write, not the REPLACE-ALL's success, and a
  commissioning whose node start failed after CommissioningComplete as
  done. A RemoveFabric whose NOCResponse does not decode
  answers 502, not 204.
- The erase, `DELETE /nodes/{node}` and `DELETE /controller/nodes/{id}`
  run detached from the request, bounded by two minutes, and log a
  failure at error.
- A stream whose client stopped reading ends after two heartbeats
  instead of holding its subscriptions for the connection's life.
- The pages no longer go blank when a node repeats an id (an event
  number, a device type, an attribute, command or event id): every keyed
  list keys by position or by a key that cannot repeat, held by a test over
  every keyed list; an endpoint's cluster panels keep their
  open state across a reload.
- The Pair page keeps its own window's codes through that window's
  `window_opened` and a resync, drops them once the flow
  ends, and follows the new node after an erase.

### Changed

- go-fabric `v0.23.0` (breaking upstream, with
  its migration guide): the pages build on it unchanged but for two
  error branches. `POST /node/pairing/window` no longer tests
  `node.ErrCommissioningWindowAlreadyOpen` and
  `node.ErrCommissioningWindowNotConfigured`, which v0.23.0 deprecates
  because no node method returns them; an open window still answers 409
  (the handler's own check and `node.ErrAdministratorWindowOpen`). The
  controller's fabric label is checked in bytes there as here.
- The bundle's handler serves the index for the root (`/`,
  `/index.html`) only; any other path that is no file of the bundle
  answers 404. The page routes by hash and loads its assets
  relatively, so under a deeper path it loaded nothing and stayed blank.
  A host that linked to a path under the prefix (`…/node/status`) links
  to the root with the hash instead (`…/#/node/status`).
- The kit's search takes its text literally; `|` separates alternatives.
  It no longer runs the term as a regular expression.
- The node and controller streams are open only while a page of their
  family is shown, closed while the tab is hidden and reopened with a
  reload; a failed stream reopens with a backoff.
- Tab strips made of links are a `nav` with `aria-current`; button strips
  keep `role="tab"` with arrow keys. A confirmation's
  button is armed 500 ms after its question appears.
- The Pair page says when the open window was opened elsewhere and its
  codes may not apply; admin controls are
  hidden from non-admins on Pair, Fabrics, Selection and Operation.
- Supply chain: every action pinned by commit SHA (`make pins-check`);
  oapi-codegen in a tools module of its own; CodeQL for
  JavaScript/TypeScript beside Go; the release in three jobs (verify,
  release, publish) with their own rights; go-fabric bumps no longer
  merged by Dependabot on their own; `npm audit` of the runtime packages
  in the web job and of the whole tree nightly; coverage floors 93
  (`fabricui`) and 84 (`gofabric`), a package without a line failing;
  `tailwindcss` in the notices, the stale Go rows dropped.
- `make licenses` fails on a Go dependency whose licence go-licenses
  cannot classify (`unknown` is disallowed); the ones read by hand are
  listed in `LICENSES_CHECKED` with their licence and where it was read —
  today `modernc.org/mathutil` (BSD-3-Clause).

### Security

- The page carries a `Content-Security-Policy`: `default-src 'self'`, the inline pre-paint script by its
  hash (derived from the embedded `index.html` when the handler is built),
  `style-src 'self'`, `img-src 'self'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'self'` and `frame-ancestors 'self'`;
  the 503 page while the bundle is not built carries it too. The bundle's
  responses carry `Referrer-Policy: no-referrer` beside `nosniff`. The
  pairing ring's transition moved from a style attribute to
  `style:transition`, so no inline style needs admitting. The Playwright
  smoke fails on any policy violation and opens the pairing window and
  the camera scan under the policy.

- The event streams drop an event whose type is not `[a-z_]+` and log
  `fabricui.stream.invalid_type` without its payload: a type with a line
  break from a host's `Options.Events` could otherwise forge a frame. Every type this module publishes passes.
- Every answer of the API — JSON, problem, stream, the generated
  controller routes — carries `Cache-Control: no-store`: pairing codes, the token and the daemon's state are
  kept by no cache. It also carries `X-Content-Type-Options: nosniff` and
  `Referrer-Policy: no-referrer`, as the bundle does.
- The client's token path (-191, -194): `status()` and
  `controllerStatus()` repeat their request once when the answer's token
  is not the one sent, so the first load is an administrator's; the ACL
  page asks before a write when it does not know its own node id; a
  stream of `FabricClient.openStream` refused with 403 `forbidden` while
  it carried the token reloads the token and reopens once; the token goes
  only to a base or stream URL that resolves to the page's origin.

## [0.9.2] - 2026-11-12

### Changed

- go-fabric `v0.22.2` (patch): the dependency only — its fix is in the
  nested module `ble/esphome` (go-fabric PR 512: a C1 write an ESPHome
  Bluetooth proxy answers with a GATT error is the peripheral's
  disconnect), which these pages do not use; the root module does not
  change.

## [0.9.1] - 2026-11-12

### Changed

- Built with Go 1.27.4: `GO-2026-6859` (`net/http`, fixed in 1.27.4); `go.mod`, the workflows and the Dockerfiles move together.
- go-fabric `v0.22.1` (`v0.22.0`: BLE and Wi-Fi
  commissioning on the device side). Nothing these pages read changes; the end-to-end
  test's BLE site migrates from the removed
  `fabrictest.UseWiFiCommissioning` to `node.Network.WiFi.Driver` and gives
  its device a radio with `fabrictest.Topology.BLE`, which
  `fabrictest.Device.BLE` now requires. No migration for an embedder.
- go-fabric `v0.22.1` (patch): the dependency only — its `client/peer`
  reconnect fix (go-fabric issue 507) reaches the controller a host runs,
  not these pages.

## [0.9.0] - 2026-11-10

go-fabric v0.21.0 and the controller family's Diagnostics tab (issue #60);
contract 0.9.0, additive over 0.8.1.

### Added

- The controller family's **Diagnostics** tab (`#/controller/diagnostics`,
  "Diagnose" in German): the DNS-SD findings, one row per peer (connection
  state, reachability, operational address and host, time offline, ICD
  check-ins, sessions; a commissioned node links to its page), the open
  sessions with transport, establishment time, resumption and a lost peer,
  and the recent events newest first. It reloads on a burst of
  `controller_diagnostic_event`; a source that serves no diagnostics hides
  the tab and the page shows an empty state.
- `GET /controller/diagnostics`, `GET /controller/mdns` and
  `GET /controller/events` (contract 0.9.0), with the schemas
  `ControllerDiagnostics`, `ControllerPeer` and `ControllerMdns`; the
  stream event `controller_diagnostic_event`; the required
  `ControllerCapabilities.diagnostics`; the optional `Session` fields
  `created_at`, `resumed`, `transport` and `peer_lost` (the controller's
  sessions only); the `DiagnosticEvent` kinds `reachability`, `icd`,
  `ota` and `camera`. A source without diagnostics answers the three
  routes with 501 `not_implemented`.
- `fabricui.ControllerSource` gains `Diagnostics`, `DiagnoseMDNS`,
  `DiagnosticEvents` and `OnDiagnosticEvent`, with the port types
  `ControllerDiagnostics`, `ControllerSession`, `SessionOccupancy`,
  `ControllerPeer`, `MDNSFinding` and `DiagnosticEvent`; a source of its
  own implements them, and `fabricui.ControllerCapabilities` gains
  `Diagnostics`, the flag a source serving them sets. The
  `gofabric` adapter sets it and maps go-fabric's controller diagnostics one to one;
  `MemoryController.NoDiagnostics` stands for a source without them.

### Changed

- go-fabric v0.20.0 → v0.21.0. The controller serves diagnostics — the
  sessions and connection state of every peer, a bounded trace with
  reachability, ICD, OTA and camera events, and the browse-side mDNS
  finding `no_operational_names` (issue 483) — which this release's tab
  shows. A peer learns its proven operational host from discovery, not
  only when a session is established, and while another responder's
  cache-flush hides that host a reconnect tries the last operational
  address first (issue 488).

## [0.8.1] - 2026-11-10

go-fabric v0.20.0 and the node record's operational host; contract 0.8.1,
additive over 0.8.0.

### Added

- `NodeRecord.operational_host` on `GET /controller/nodes/{node}` and
  `fabricui.NodeRecord.OperationalHost`: the operational SRV target that
  owned the node's address when it was last reached, which go-fabric
  0.20.0 records as `client.Record.OperationalHost`; absent when unknown
  or stored before go-fabric 0.20.0, and not `hostname`, the
  commissionable advertisement's host. The controller node page's overview
  shows it as "Operational host" when set.

### Changed

- go-fabric v0.19.1 → v0.20.0. v0.19.2: the fabric-leaving flush of a
  node's factory reset or fabric removal sends the Leave event and the
  attributes owed in one report and waits at most 500 ms, so a reset no
  longer waits about 14 s. v0.20.0: the controller reconnects to a node
  through the operational host its last session proved first, so a Thread
  node behind a border router that answers its instance with its own host
  no longer costs every reconnect 45 s.

### Fixed

- `contract/openapi.yaml`: the descriptions of `SessionParameters.supported_transports` and `TopologyGraph.as_of` are quoted — inside a flow mapping their comma split them, so the generated `TopologyGraph.AsOf` comment read "When the graph was read" and a strict parser (OpenCCU-Loom's contract merge) refused the file (#58). No change in substance.

## [0.8.0] - 2026-11-09

go-fabric v0.19.1: the Terms and Conditions retry, the host's counters and
the Thread border routers (issues #55 and #56);
contract 0.8.0, additive over 0.7.1.

### Added

- `POST /controller/commission` answers a device that requires an accepted
  version of its terms and conditions with 409 `terms_required` (#55),
  carrying the device's `version`, `acknowledgements` (null) and
  `deadline` (Matter epoch seconds, or null); the port's error is
  `*fabricui.ErrTermsRequired`, which the go-fabric adapter makes from
  `commissioner.TermsRequiredError`, and the failed
  `commissioning_progress` carries the kind `terms_required`. The
  Commission page opens the acknowledgement block with the version filled
  in, the acknowledgements field focused and the deadline as a date, and
  one click sends the same commissioning again with the acknowledgement.
  The in-memory controller's `Terms` stands for such a device.
- `Options.Counters` and `Counter{Code, Value, Message}`: the host's own
  counters — go-ha2fabric's `discards`, say — as `counters` on
  `GET /node/status` and `/nodes/{node}/status`, absent without the hook;
  the Status page shows them in a small table under the warnings.
- The Network page draws the Thread border routers go-fabric's registry
  knows as `border_router` nodes (#56), labelled by their host name, `ok`
  while seen within the registry's expiry, with host, vendor, model and
  network name and when they were last seen; Thread neighbours carry
  their `network_name` where go-fabric fills it, and a legend under the
  graph names every kind it draws. A node of a kind the adapter does not
  know yet is drawn by its network instead of being dropped.

### Changed

- go-fabric v0.19.1 (was v0.18.0). The go-fabric adapter sets the request's
  Terms and Conditions acknowledgement on `PairOptions.TermsAndConditions`
  (and the commissioner's options for a discovered device) instead of
  through `Edit`; the host's `Edit` runs after it, as go-fabric runs it,
  and the template's acknowledgement applies when the request sends none.

## [0.7.1] - 2026-11-08

The Commission page's Bluetooth LE decision is stated, never silent; contract
0.7.1, additive over 0.7.0.

### Added

- `fabricui.NodeSwitch` (`NewNodeSwitch`, `Set`, `Current`): a
  `NodeSource` whose target the host swaps after an erase, so the pages
  keep one source while the node is remade; a stream open across the swap
  keeps the node it was opened on until the page reconnects.

### Fixed

- The Commission page no longer drops Bluetooth LE silently when no
  network credential is picked (#49): the page preselects the host's
  default or only credential, hints while none is picked on a host with a
  central, and the commissioning's progress says whether BLE was used and
  why not (`ble` on `commissioning_progress`, `fabricui.pair.ble_skipped`
  in the log). `Credential.default` names the host's default entry.

## [0.7.0] - 2026-11-07

Completeness against go-fabric v0.18.0; contract 0.7.0, additive
over 0.6.0.

### Added

- `POST /node/mdns/reannounce` and `/nodes/{node}/mdns/reannounce`
  (admin): the node announces its DNS-SD records now
  (`Node.TriggerReannounce`); a Re-announce button on the diagnostics
  page.
- `POST /node/maintenance/erase` and `/nodes/{node}/maintenance/erase`
  (admin, body `{"confirm":"erase-node"}`): the host's erase of a node,
  `Options.Erase` and `NodeEntry.Erase` — go-fabric's `Node.FactoryReset`
  and the host's way back to a node (`fabrictest.Device.FactoryReset` is
  the pattern); 501 `not_implemented` without one. `Status.erase` says
  whether it is wired; the fabrics page offers it behind two
  confirmations and polls the status until the node answers again. The
  factory-reset route is unchanged: it removes the fabrics and keeps the
  node.
- `Status.attestation_error` (`Node.AttestationError`) and
  `Status.boot_reason` (`Node.BootReason`), shown on the status page.
- `SessionList.parameters` (`Node.SessionParameters`), a collapsed block
  on the diagnostics page.
- Node stream events `fabric_updated`, `commissioning_complete` and
  `cluster_event` (`node.Observers` `OnFabricUpdated`,
  `OnCommissioningComplete`, `OnEvent`); the node store reloads, toasts
  and hands a cluster event to its endpoint's page.
- `CommissionRequest.terms_and_conditions` and `PairOptions.
  TermsAndConditions`: the Terms and Conditions acknowledgement a
  commissioning sends (go-fabric `commissioner.Options.
  TermsAndConditions`, set by the adapter through the commissioner's
  `Edit`); a disclosure on the commission page.
- `PairOptions.Progress` and `ControllerEvent.Step`: each step of a
  commissioning (go-fabric `controller.PairingStep`) is a
  `commissioning_progress` with `phase` `started` and `step`; the
  commission page lists them.
- `ControllerEvent.UpdateKind`, `UpdateVersion`, `UpdateErr` and the
  stream's `update_kind`, `update_version`, `update_error`: the adapter
  observes `softwareupdate.Manager.Observe`; the page toasts a finished or
  failed update.

### Changed

- **Breaking for a host that wraps its node:** `NodeSource` gains
  `AttestationError`, `BootReason`, `SessionParameters` and
  `TriggerReannounce`. `*node.Node` has them; a wrapper forwards them
  (`docs/embedding.md`).
- The controller stream's `update` events come from the
  `ControllerSource`, not the handler: the handler no longer publishes
  one after `POST /controller/updates/check` or `/consent`. A host with a
  `ControllerSource` of its own emits them; the go-fabric adapter and the
  memory controller do.
- The node stream reports a commissioning as `fabric_added`, then
  `commissioning_complete`.

## [0.6.1] - 2026-11-07

### Changed

- go-fabric `v0.18.0` (with the matter.js pin lift
  862ad75f → db021da0). What these pages read moves with it: the node's UTC
  is an offset over its clock (`cluster/core`, `node`; SetUTCTime sets it,
  the host clock never); the projected OccupancySensing's default selection
  is PassiveInfrared with OccupancyEvent, FeatureMap `0x202`
  (`cluster/measurement`); the OTA provider is the controller itself —
  `softwareupdate.Config.ProviderNodeID` is RootNodeID, endpoint
  `controller.OTAProviderEndpoint` — and `controller.OwnNode` and
  `node/controllernode` are removed; the OTA requestor's
  `node.OTAConfig.TransferProtocols` (HTTPS, opt-in);
  `schema.SchemaSnapshotSHA256` moves with the pin lift. No migration: no
  removed symbol is used here.

## [0.6.0] - 2026-11-05

Several nodes per host, created in the page (issue #47);
contract 0.6.0, additive over 0.5.0. The
first node stays the host's configuration; every further node is registry
state the operator creates, renames and deletes. A host without
`Options.Registry` serves 0.5.0's routes as before.

### Added

- The node registry port: `fabricui.NodeRegistry` (`List`, `Create(ctx,
  NodeSpec{Label})`, `Rename`, `Delete`), `Options.Registry` (needs
  `Options.Node`; `Handler` panics and `Mount` fails beside `Options.Nodes`), the
  errors `ErrNodeLimit` and `ErrDefaultNode`, `MaxNodeLabel`.
- `POST /nodes` (admin, 201 `NodeSummary`; 409 `node_limit`), `PUT
  /nodes/{node}/label` (admin, 204) and `DELETE /nodes/{node}` (admin,
  204; 409 `node_is_default`), each 503 without a registry; the problem
  codes `node_limit` and `node_is_default`; the request body
  `NodeLabelRequest` (1 to 64 characters).
- `GET /nodes` lists the registry's nodes after the default, read on every
  request; `NodeSummary.managed` and `NodeSummary.exposure`.
- `Status.node_registry` (with a registry) and `Status.admin` (host mode:
  whether the host's admin check admits the request).
- The stream event `nodes_changed` (`NodesChangedEvent{keys}`) on every
  node's stream after each registry write.
- Per-node selection: `NodeEntry.Exposure`, `Reassemble` and `Events` serve
  the exposure and maintenance routes and the stream under
  `/nodes/{key}/…` (for `Options.Nodes` and the registry's entries alike);
  the Options-level ones stay the default node's.
- The configuration block: `Status.config` (`NodeConfig{source,
  source_note?, label?, listen, discriminator, vendor_id, vendor_name?,
  product_id, product_name?, store?}`), from `Options.NodeConfig` for the
  default node and `NodeEntry.Config` for any other (`NodeConfigView`);
  never the passcode. The status page shows it read-only and says where
  the values come from.
- Shell: "Create node…" in the node selector (with `node_registry` and
  admin rights; the selector shows from one node then), a label dialog,
  the new node's selection page with a hint to the Pair page; a keyed
  route whose node is gone goes to the default node.
- A managed node's status page: rename, delete after two confirmations
  naming its label and fabric count, and the several-nodes ecosystem hint
  (Alexa pairs reliably only on port 5540 and refuses bridges above about
  80–100 devices; home-assistant-matter-hub's bridge configuration page).
- The npm package: the context's `nodes` store (`list`, `loaded`, `find`,
  `load`, `create`, `rename`, `remove`), the client's `createNode`,
  `renameNode` and `deleteNode`, `NodeStoreDeps.onNodesChanged`, the
  `NodeConfig` and `NodesChangedEvent` types.
- The e2e server's registry double and the Playwright smoke: create a node
  from the selector, find it listed, delete it from its status page.

### Changed

- `contract/previous/openapi.yaml` is the released 0.5.0 contract.

## [0.5.0] - 2026-11-05

The controller family's device details; contract 0.4.0, additive
over 0.3.1. The node family's device details and the event log of both
families; contract 0.4.1, additive over 0.4.0.
Operation — the UI half; contract 0.5.0, additive over 0.4.1.

### Added

- The node selector (contract 0.5.0): `GET /nodes` (`NodeSummaryList`,
  the default node first) and every node route also under
  `/nodes/{node}/…` (operation ids suffixed `ForNode`; 404 for an unlisted
  key). `Options.Nodes []NodeEntry{Key, Label, Kind, Source}` beside
  `Options.Node`, which stays the default node under `/node/*` and the
  key `default`. The shell shows a selector in its header when there are
  two nodes and routes a node's pages under `#/node/<key>/…`; the client's
  `forNode(key)` and `nodes()`.
- `Status.exposure_reason` and `Options.ExposureReason`: the selection page
  of a node without a selection says why instead of hiding.
- The **Operation** page and its routes (0.5.0): `GET /operation/info`,
  `GET`/`PUT /operation/log/level`, `GET /operation/log` (`since`,
  `limit` 1..2000, default 200) and `GET /operation/log/stream`
  (`log_record`), 503 without a port. New port `fabricui.Operations`
  (`Options.Operations`) with `LogRecord` and `OperationInfo`,
  `fabricui.MemoryOperations` as its double, `fabricui.GoFabricVersion`.
  The page sets the level (admin) and shows the ring and the stream with
  pause, a level and a text filter and copy; its tab shows when the
  host attaches the port.
- `POST /controller/nodes/{id}/ping` (admin, `PingResult`): a Matter read
  of BasicInformation DataModelRevision through the node's session with
  its round trip, not an ICMP echo, as go-fabric-server's `ping_node`;
  `ControllerNode.Ping`, in the go-fabric adapter and `MemoryController`.
  A Ping button on the controller's node overview with the outcome per
  address and the sentence what was measured.
- Stream events `health_sample` (`HealthSampleEvent`) and
  `diagnostic_event` (the trace entry's shape, `fabricui.TraceEvent`),
  from `Node.OnHealthSample` and `Node.OnDiagnosticEvent`, registered per
  stream; `fabricui.ObserveNode` registers them beside `NodeObservers`
  for a host's own channel. The status page reloads on a burst of health
  samples, the diagnostics page in place on a burst of trace entries.
- Camera QR scan on the commissioning page: the decoder (`jsqr` 1.4.0,
  Apache-2.0, in `THIRD-PARTY-NOTICES.md`) and the scan are a chunk loaded
  on the first scan, the browser's `BarcodeDetector` used when it reads QR
  codes; outside a secure context the page explains why there is no
  button. The payload fills the code field.
- Pairing hints per ecosystem (Apple, Google, Alexa, SmartThings, Home
  Assistant) below the pairing flow, from matter.js `docs/ECOSYSTEMS.md`,
  with the ecosystems already holding a fabric marked and their
  compatibility findings beside them.
- A Playwright smoke per page (`ui/e2e`, Chromium only, `make e2e-web`,
  CI job `e2e-web`) against `TestServeE2EWeb`, a test binary serving the
  bundle on the handler tests' doubles.
- Fixtures `nodes.200`, `nodes-status.200`, `nodes-status.404`,
  `operation-info.200`, `operation-info.503`, `operation-log.200`,
  `operation-log.400`, `operation-log-level.200`,
  `operation-log-level-set.200`, `operation-log-level-set.400`,
  `operation-log-level-set.403`, `controller-node-ping.200`,
  `controller-node-ping.404`.

- `GET /controller/nodes/{id}/endpoints/{ep}` (`EndpointDetail`) and
  `GET /controller/nodes/{id}/endpoints/{ep}/clusters/{cluster_hex}`
  (`ClusterDetail`): a node's inventory read from the controller's image,
  never from the node and without admin. An endpoint carries the Descriptor's DeviceTypeList with each
  revision, its TagList, the FixedLabel and UserLabel entries, its parts,
  BridgedDeviceBasicInformation Reachable, the device type conformance
  verdict and its server clusters without values; a cluster its revision,
  feature map in hex with the features it sets (code, title, bit), data
  version, attributes with names and values (JSON by field name),
  accepted and generated commands and the EventList, named where go-fabric
  has a generated definition. 404 for an endpoint or cluster the image
  lacks, 503 while the ServerList names a cluster the controller has not
  read yet.
- Contract types `EndpointDetail`, `EndpointDeviceType`, `SemanticTag`,
  `EndpointLabel`, `ConformanceVerdict`, `ConformanceViolation`,
  `ClusterDetail`, `ClusterFeature`, `ClusterAttribute`, `ClusterElement`;
  `NodeEndpoint.reachable` where the endpoint serves
  BridgedDeviceBasicInformation.
- The port `fabricui.ControllerNode` gains `EndpointDetail` and
  `ClusterDetail` with their types, and the errors `ErrEndpointNotFound`,
  `ErrClusterNotFound` (404) and `ErrNotRead` (503);
  `gofabric.ControllerOf` serves them from `client.Endpoint` and
  `client.Cluster`, and `MemoryController`'s light carries a tag, a
  conformance verdict and OnOff's inventory.
- The **Inventory** tab of the controller's node page (`tab=inventory`):
  per endpoint its device types, tags, labels, Reachable, conformance and
  clusters; a cluster loads its values when it is opened, and the tab
  reloads on the node's `node_updated`. The endpoints tab shows Reachable
  per bridged endpoint and links each endpoint into the inventory.
- Kit components `ClusterView`, `AttributeTable` and `TagChips`, for both
  families; the client's `controllerEndpointDetail` and
  `controllerClusterDetail`.
- Fixtures `controller-node-endpoint.200`, `controller-node-endpoint.404`,
  `controller-node-cluster.200`, `controller-node-cluster.404`.
- `GET /node/endpoints/{ep}` (`EndpointDetail`, 0.4.1): one endpoint the
  node serves, read through its own read path (go-fabric
  `Node.ReadCluster`) — the Descriptor's DeviceTypeList with each
  revision and its TagList, the FixedLabel and UserLabel entries, every
  server cluster with its values, data version, feature map and the
  names go-fabric's schema gives its attributes, commands and events; a
  bridged endpoint's name, Reachable, `scope`, parent and parts; the
  surface report's `decisions` on the endpoint. The root endpoint and the
  Aggregator answer too. 404 for an endpoint the node does not serve, 503
  before the node started.
- `GET /node/endpoints/{ep}/events` and `GET /controller/nodes/{id}/events`
  (`EventRecordList` of `EventRecord`, 0.4.1, `since` and `limit`): the
  node's event log for one endpoint (`Node.Events`) and the events the
  controller received from a node (`client.Node.EventHistory`), oldest
  first, each with its priority, name and data by field name.
- The stream event `attribute_changed` (`AttributeChangedEvent`:
  endpoint, cluster and the attribute ids, never a value) from go-fabric's
  `node.Observers.OnAttributeChanged`, through `fabricui.NodeObservers`.
- `NodeSource` gains `ReadCluster`, `ReadAttribute` and `Events`, which
  `*node.Node` has; `ControllerNode` gains `Events`, served by
  `gofabric.ControllerOf` and `MemoryController` (two events).
  `EndpointDetail.Scope`, `EventRecord`, `EventPriorityName`.
- The node family's endpoint page `NodeEndpointDetail`
  (`#/node/endpoint/<n>`, routes key `endpoint`): device types with
  revisions, tags (with the reason when there are none), labels, scope,
  parent and parts, the clusters with their values, the surface decisions
  and the endpoint's events; it refetches on the endpoint's
  `attribute_changed` (coalesced per 250 ms in the store's
  `attributeEpoch`) and on `endpoints_changed`/`surface_changed`, the
  events after the last one only. The endpoint list links every endpoint,
  the root endpoint and the Aggregator to it and shows each device type's
  revision; the topology's endpoint refs lead to it.
- The **Events** tab of the controller's node page (`tab=events`): the
  events the controller received, newest first, fetching the newer ones on
  the node's `node_updated`.
- Kit component `EventList`; the client's `nodeEndpointDetail`,
  `nodeEndpointEvents` and `controllerNodeEvents`.
- Fixtures `node-endpoint.200`, `node-endpoint.404`,
  `node-endpoint-events.200`, `controller-node-events.200`.

### Changed

- **Breaking** for a host with its own `NodeSource`: the interface gains
  `OnHealthSample(func(node.HealthSample)) func()` and
  `OnDiagnosticEvent(func(node.DiagnosticEvent)) func()` (a
  required method, not an optional interface). `*node.Node` satisfies both; a wrapper forwards them to its
  node. Likewise `ControllerNode` gains `Ping(ctx) (PingResult, error)`;
  `gofabric.ControllerOf` and `MemoryController` implement it.
- The selection page loads the selection only once the status says the
  host serves one, so a node without a selection is never asked for one.
- An event a node delivers to the controller raises the node's
  `node_updated` (`gofabric.Hooks`), and `Hooks.Wrap` chains the host's
  own `Event` hook instead of replacing ours with it.
- `GET /controller/nodes/{id}/endpoints/{ep}/clusters/{cluster_hex}`
  answers 503, not 404, while the controller has not read the endpoint's
  Descriptor; a value that does not render is absent, not `null`.
  `EndpointDetail.parts` are the direct children (the contract says so),
  in `MemoryController` too. The Inventory tab drops a reload's answer
  that arrives after a newer one's.
- The endpoints of `GET /controller/nodes/{id}` list every device type of
  the Descriptor's DeviceTypeList, each with its revision, not only the
  endpoint's own.
- **Breaking** for a host with its own `NodeSource`: the interface gains
  `Endpoints() []node.EndpointInfo` (issue #43). `*node.Node` satisfies
  it; a wrapper forwards it to its node.
- The node family's endpoint detail takes its parent, direct children,
  device types, name and scope from the endpoint's `node.EndpointInfo`
  (`Node.Endpoints`) — the root and the Aggregator from the same source as
  a bridged endpoint — instead of reading every part's PartsList;
  Reachable stays from the topology. Which endpoints carry
  `parent_endpoint_id` is unchanged: none for the root and the
  Aggregator. `GET /node/endpoints` adds `structural` (`StructuralEndpoint`,
  contract 0.5.0): the root and the Aggregator from that tree, which the
  Endpoints page links instead of inferring the Aggregator from the
  bridged endpoints' parents.
- A status column by name: an attribute `Node.ReadCluster` answers with a
  failure is listed with its IM `status` and no `value` instead of being
  left out, and the attribute table of both families shows a known status
  by name (`inventory.status.*`, en and de) beside its code. The
  cluster's `data_version` is a value's, never a failed attribute's 0.
- The ping is measured per address (go-fabric #398): the go-fabric
  adapter probes every address of the node's record on its own with
  `client.Node.PingAddress` — an empty read over the held session sent to
  that address, at most four at once, nothing migrates — and answers
  `per_address: true`; the result is reachable when one address answered,
  with the fastest round trip. `PingAddress` (contract and port) adds an
  optional `error` per address. A node without a session or without a
  known address keeps the single read through the session
  (`per_address: false`). `MemoryController`'s light lists a second,
  silent address (`192.168.1.11:5540`); the node overview shows each
  address with its badge, round trip and reason.
- go-fabric `v0.17.0` (milestones 8 and 9: the certification harness with
  the Go controller, the test register over every matter.js root, the second
  compositions of the reference daemon, determinism, and the module side of
  these pages — `Node.ReadAttribute`/`ReadCluster`/`Events`/`Endpoints`,
  `Node.PingAddress`, `logring`); replaces the pseudo-version of `8feaa508`;
  no migration.

## [0.4.1] - 2026-11-03

The topology view of the controller family; contract 0.3.1, additive over 0.3.0.

### Added

- `GET /controller/topology` answers 200: the controller's network graph
  from go-fabric's `controller/topology` — the controller with a session
  to each commissioned node (`peer:<node_id_hex>`), the Thread neighbours
  no node matches (`thread_router`, `thread_end_device`), the Wi-Fi access
  points (`wifi_ap`) and a `link` per Thread pair and Wi-Fi station with
  its strength, LQI and RSSI. `gofabric.ControllerOptions.Topology` takes
  the host's `*topology.Service`; its changes reach the controller stream
  as `topology_changed`. Without a service the route still answers 501.
- `TopologyEdge.strength` gains `none` (a link observed dead, LQI 0).
- The **Network** tab of the controller's nodes page (`ControllerNodes`
  prop `tab`, route `#/controller/nodes?tab=network`, routes key
  `controllerNetwork`; `ControllerNetwork` alone): the graph, an admin
  "Read diagnostics again" (`refresh=true`), a reload on the controller
  store's new `graphEpoch`. The kit's `Graph` draws a link's strength
  (width, dotted when dead) with its quality as the title.
- `MemoryController.Topology`: the graph the in-memory controller serves.
- Fixtures `controller-topology.200` and `controller-topology.403`.

### Changed

- Contract 0.3.1: `/controller/topology` is served (no `x-status:
  planned`).
- go-fabric `v0.16.1-0.20261103130909-c91e5b7f4a2f` (main at `c91e5b7f`,
  `controller/topology`), a pseudo-version until go-fabric's next tag.

## [0.4.0] - 2026-11-03

The topology view of the node family; contract 0.3.0, additive over 0.2.0.

### Added

- `GET /node/topology`: the node as a graph (`TopologyGraph`) — the node,
  its Aggregator, the bridged devices and their parts, the fabrics and the
  sessions their controllers hold — built from `Topology`, `FabricInfos`
  and `SessionDiagnostics`; 503 without a node or before it assembled.
- The node stream carries `session_opened` (CASE sessions only, as go-fabric
  reports them), `session_closed` and `subscriptions_changed` with a
  `SessionEvent` (the session as `/node/sessions` lists it);
  `fabricui.NodeObservers` yields them too.
- The **Topology** page (`NodeTopology`, route `#/node/topology`, routes key
  `topology`) and the kit's `Graph` component with its pure layout
  (`layoutGraph`): hand-written SVG, pan and zoom, a details panel that
  links each node to the page that lists it, keyboard access. It reloads
  on the store's new `graphEpoch`.
- Client `topology()` and `controllerTopology(refresh)`; problem code
  `not_implemented` (501); the catalogue test (`catalogs.test.ts`).
- `GET /controller/topology` declared with its final schema (then planned,
  501), `refresh=true` admin-only, and the controller stream's
  `topology_changed`; served from 0.4.1.

### Changed

- **Breaking for a host with its own `ControllerSource`:** the port gains
  `NetworkTopology(ctx, refresh) (NetworkTopology, error)`; returning
  `fabricui.ErrNotImplemented` keeps the route at 501. A source wrapping
  `gofabric.ControllerOf` inherits it.

## [0.3.0] - 2026-11-02

Built on go-fabric v0.16.0, whose facade removed what `NodeSource` and the
device type names rested on. The routes, their bodies and the npm package's
pages are unchanged.

### Changed

- go-fabric `v0.16.0` (was `v0.15.6`), which raises `modernc.org/sqlite` to
  1.61.0, `modernc.org/libc` to 1.79.0, `go-humanize` to 1.1.0 and
  `go-strftime` to 1.1.0 in the build list.
- **Breaking for a host with its own `NodeSource`:**
  `CommissioningWindow() *node.CommissioningWindow` is replaced by
  `OpenOwnWindow(ctx, timeout) error` and `CloseWindow(ctx) error`.
  `*node.Node` satisfies the interface as before.
- `fabricui.NodeObservers`: the hooks return nothing, as go-fabric's
  `node.Observers` now declares them.
- `POST /node/pairing/window/close` closes the window through
  `Node.CloseWindow` (matter.js `endCommissioning`) instead of
  `RevokeWindow`: a PASE session already established and an armed fail-safe
  now stay with their commissioner, where they were evicted and expired
  before. The route's status codes are unchanged. A host that needs the
  eviction wraps its node in a `NodeSource` whose `CloseWindow` revokes.
- `device_type_name` keeps its values: go-fabric removed
  `contract.DeviceTypeName` and its label table, so the 25 operator labels
  ("On/Off Light") move to `fabricui`, and every other device type reads
  `schema.DeviceTypeName`. The import guard allows `schema` beside the facade.

## [0.2.9] - 2026-11-01

Every response schema of the contract is open to unknown fields again, and
a guard keeps it so; the npm package is published through trusted
publishing.

### Fixed

- `contract/openapi.yaml`: the nine schemas of the surface report
  (`SurfaceReport`, `SurfaceEffective`, `SurfaceEndpoint`,
  `SurfaceDeviceType`, `SurfaceCluster`, `SurfaceElement`,
  `SurfaceDecision`, `SurfaceChange`, `SurfaceElementChange`) no longer set
  `additionalProperties: false`. A client generated from a closed schema
  decodes it strictly, so the next field go-fabric adds to
  `surface.Report`'s JSON — additive for the contract guard, a minor for the
  changelog — made every installed client reject the whole
  `GET /node/surface` answer. No other response schema was closed; request
  bodies keep the keyword, where the handler is the decoder. Closes #27.
- The contract guard (`make contract-check`) fails on a schema reachable
  from a response that sets `additionalProperties: false`, and its tests
  check every recorded fixture's response against the route's schema, so a
  field the encoder writes and the contract does not name is caught at test
  time instead of on a client's wire.

### Changed

- go-fabric `v0.15.6` (was `v0.15.4`); oapi-codegen runtime `v1.8.0` and
  generator `v2.8.2` (was `v1.7.0`, `v2.8.0`) — the regenerated handlers
  bind request bodies through `runtime.BindJSONBody`, the same decoding.
  npm: `@lucide/svelte` 1.66.0, `svelte` 5.57.3, `vite` 8.3.5,
  `@types/node` 26.6.6; the bundle is rebuilt. `minimatch`, reached only
  through `openapi-typescript`'s `@redocly/openapi-core` (the type
  generator, not the bundle), is overridden to 11.0.1 for GHSA-g3hv-75wg-m249
  (`overrides` in `ui/package.json`; `gen:types` produces the same file).
  TypeScript stays at 6.x: 7.0 is a major whose toolchain `svelte-check`
  4.7 does not declare. Left as reported: `deepmerge` ≤ 4.3.1 (low,
  GHSA-gcqx-w48m-w2h4) under `@sveltejs/vite-plugin-svelte`, no fixed
  version published.
- The release workflow publishes `@sukramj/fabric-ui` through npm's trusted
  publishing: npmjs accepts the job's GitHub OIDC token (Trusted Publisher on
  the package, set to `SukramJ/go-fabric-ui` and `release-on-tag.yml`) and
  signs the provenance from it. The `NPM_TOKEN` secret, which npm limited to
  a short lifetime, is no longer read; a missing trust configuration fails
  the publish instead of skipping it. The job installs npm 11 first, which
  trusted publishing requires.

## [0.2.8] - 2026-10-30

`surface_changed` comes from the node itself, so every assembly that
changes an endpoint's surface reaches the stream; the Surface page shows the
root endpoint.

### Changed

- `surface_changed` comes from the node's observer
  (`Observers.OnSurfaceChanged`, registered per stream through
  `NodeObservers`): one event per changed endpoint, so a reassembly the
  host runs on its own reaches the stream too. The handler no longer
  compares `Surface().Changed` before and after its own reassemblies.
- The status page's warning count reads "{count} warnings" — any policy's
  `Warn` counts, not only a profile's.
- The Surface page shows the root endpoint (`effective.root`) as the first
  endpoint card, titled "Root endpoint"; its decisions are listed under
  that title.
- go-fabric `v0.15.4` (was `v0.15.3`), which adds `Observers.OnSurfaceChanged`.

## [0.2.7] - 2026-10-30

The node's surface report gets its own page, and a reassembly that changes
an endpoint's surface reaches the stream and the Endpoints page.

### Added

- `GET /node/surface`: go-fabric's `surface.Report` of the node in
  go-fabric's own JSON encoding — the effective surface per endpoint, the
  decision ledger, the withheld elements and the announced surface changes
  (contract schema `SurfaceReport`).
- The Surface page (`NodeSurface`; `#/node/surface` and a tab in the
  standalone shell, `Routes.surface`): the policies' level, profiles,
  extensions and digest; per endpoint its device types and clusters with
  revision, feature map and element counts; the decisions, filterable by
  verdict and endpoint, the silent keeps hidden by default; the withheld
  elements; the announced changes with their element changes.
- The stream event `surface_changed` (`SurfaceChangedEvent`, the endpoint
  keys): published after `endpoints_changed` when a reassembly this
  handler runs announced surface changes.
- The Endpoints page marks an endpoint whose surface changed in this
  process ("surface changed"), and refetches on `endpoints_changed` and
  `surface_changed`.

### Changed

- The status page's `warning_count` counts `Warn` decisions — the verdict,
  not the reason's text (go-fabric v0.15.3's `surface.Warn`).
- The German status text says "Pin" for a level taken from the pin.
- go-fabric `v0.15.3` (PR #345) (was `v0.15.2`), which adds `surface.Warn`.

## [0.2.6] - 2026-10-30

The node status page shows the policies go-fabric v0.15 composes the served
surface under: the specification level, the controller profiles and the
enabled extensions.

### Added

- A "Surface" row on the node status page, below the counts: the
  specification level with its origin (set, the pin, or the profiles that
  imply it), the selected controller profiles, the enabled
  ahead-of-matter.js extensions, and — only when not zero — the withheld
  elements, the profile warnings and the surface changes announced in this
  process.
- `GET /node/status` reports a `surface` object (absent without a node):
  `level`, `level_origin`, `profiles`, `extensions`, `assembled`,
  `withheld_count`, `warning_count`, `changed_count`, read from
  `node.Node.Surface()`.

### Changed

- go-fabric `v0.15.2` (was `v0.15.1`), which adds `surface.Report.Extensions`.
- `NodeSource` gains `Surface() surface.Report`. `*node.Node` satisfies it
  at go-fabric v0.15.2; a host that implements `NodeSource` with its own
  type adds the method.
- The import guard allows `github.com/SukramJ/go-fabric/surface` as a facade
  type package: it is the type of `node.Config.Surface` and of
  `Node.Surface()`'s result.

## [0.2.5] - 2026-10-30

`fabricui/gofabric` builds against go-fabric v0.15.1, and the selection page
hides what the host cannot expose.

### Changed

- The selection page hides items whose verdict is unmappable — nothing the
  host could expose now — by default. A toggle above the list ("Show items
  that cannot be mapped (n)") brings them back, with their reason and the
  disabled checkbox as before; the value filters still offer every item's
  values. The legend keeps all four states.
- go-fabric `v0.15.1` (was `v0.14.0`): the served surface as a value under
  policies (ADR 0030) — the node's spec level, ahead-of-matter.js opt-ins and
  controller profiles sit in `node.Config.Surface`; nothing in this module's
  routes changes.

## [0.2.4] - 2026-10-29

`fabricui/gofabric` builds against go-fabric v0.14.0, and a host gets the
node's transitions over its own channel through an exported route
(issue #19).

### Added

- `NodeObservers(push, open) node.Observers`: the node's fabric and window
  transitions as the node page family's events, with the stream's
  payloads — the conversion the handler registers for each open stream,
  which since v0.2.0 is the transitions' only route. A host that carries
  the events over a channel of its own (a WebSocket hub, an audit log)
  registers it with `node.Observe` instead of rebuilding it, and does not
  publish the transitions into `Events`, which would hand every stream
  each one twice.

### Changed

- go-fabric `v0.13.3` → `v0.14.0`. The controller adapter decodes a Thread
  dataset with `github.com/SukramJ/go-fabric/thread`, where go-fabric
  v0.13.7 moved the codec from `controller/thread` (every identifier
  unchanged); `fabricui/gofabric` did not compile against go-fabric
  v0.13.7 or later before. The import guard allows `thread` in its place.

## [0.2.3] - 2026-10-27

### Changed

- Build tooling: `@lucide/svelte` 1.57.0 → 1.59.0, `svelte-check` and
  `vitest` minor updates (Dependabot #3). The rebuilt bundle is
  byte-identical; `THIRD-PARTY-NOTICES.md` records the new `@lucide/svelte`
  version.

## [0.2.2] - 2026-10-27

The pages take Home Assistant's theme from the first frame: inside an
Ingress panel they wear the live theme (colours and light/dark, a custom
theme included), and standalone they wear Home Assistant's default light
and dark palettes, following `prefers-color-scheme`. Checked in headless
Firefox inside a same-origin fake Home Assistant parent with a light, a
dark and a custom theme, and standalone.

### Fixed

- No flash of the wrong palette on a cold load. The shell's pre-paint
  script sets the Home Assistant skin before the first paint and, inside
  Home Assistant's Ingress frame, copies the parent's theme variables and
  takes its light/dark from the parent's background — before, the first
  frames showed the standalone teal/white palette, and dark followed the
  operating system instead of Home Assistant until the bundle had run.
- The theme bridge drops a variable the parent no longer defines (a custom
  theme switched back to the default), so the token falls back to Home
  Assistant's default instead of keeping the old theme's value.
- The underline tabs no longer show a vertical scrollbar: the active
  marker overlapped the list's border by one pixel, which overflowed the
  scrollable tab list.

### Added

- `--ha-on-primary-color`, the label on a primary fill: white by default,
  Home Assistant's `--text-primary-color` under the HA skin, so a light
  primary in a custom theme keeps a readable button label. The primary
  button uses it.
- Under the HA skin, native controls (checkboxes, radios, scrollbars) take
  `accent-color: var(--ha-primary-color)` and the skin's `color-scheme`.
  A host on another skin (`data-skin` other than `ha`) is unchanged.

### Deprecated

- The comma form of `Item.Fields` for a `Multi` column, announced in
  v0.2.1 for removal in this release, stays accepted; its removal moves to
  the next release that carries breaking changes for go-fabric-server and
  go-ha2fabric.

## [0.2.1] - 2026-10-27

### Fixed

- The module compiles on 32-bit targets again: two range checks in the
  controller handlers compared an `int` with `0xFFFFFFFF`, which overflows
  where `int` is 32 bits (found by go-fabric-server's armv7 add-on image). CI now builds with `GOARCH=386`. The comma form of
  `Item.Fields` for a `Multi` column stays accepted in this release; its
  removal moves to v0.2.2, after go-fabric-server v0.4.0 has bumped.

## [0.2.0] - 2026-10-27

The controller page family: every go-fabric
embedding that runs a controller gets the same pages for its nodes, as
every node embedding gets the node pages. The HTTP contract goes to 0.2.0
with the controller section; the node section is unchanged.

### Added

- **Contract 0.2.0**: the controller routes under `/api/v1/controller/`
  (status, nodes, a node's detail, decommission, interview,
  enable/disable, auto-subscribe, the commissioning window, targeted
  attribute reads, a generic write and invoke, ACL, bindings, ICD, the
  node's fabrics, commissioning, discovery, credentials, the fabric label,
  the update queue, the stream) with request and response schemas, hex
  ids, `x-admin` flags and the problem code `node_error` (502). Fixtures
  for every controller response.
- `fabricui.ControllerSource` and `ControllerNode`, the port with its own
  value types (no go-fabric type in it), and `Options.Controller`; nil
  serves no controller family (`/controller/*` answers 404).
- `fabricui/gofabric.ControllerOf(*controller.Controller,
  ControllerOptions)`, the adapter over go-fabric's controller facade;
  `gofabric.Hooks` deliver the nodes' transitions to the stream
  (`controller.Config.HooksFor`, `Wrap` keeps the host's own hooks;
  `Close` before the controller's stops their timers);
  `gofabric.ThreadDatasetName` names a Thread dataset by go-fabric's
  decoder.
- The controller handlers are generated from the contract with
  oapi-codegen (pinned as a `go.mod` tool; `make generate`,
  `make generate-check` in CI); the handler bodies are hand-written.
- `fabricui.NewMemoryController` and `fabricui.NewMemoryCredentials`,
  in-memory implementations for tests and demonstrations.
- npm: the pages `ControllerNodes`, `ControllerCommission`,
  `ControllerNode` (tabs overview, endpoints, attributes, ACL, bindings,
  window, ICD, fabrics, updates) and `ControllerSettings`;
  `createControllerStore` (`ui.controller`); the client's controller
  methods; `subscribeControllerStream`; the routes `controllerNodes`,
  `controllerCommission`, `controllerSettings`, `controllerNode`; i18n
  keys `controller.*` and `shell.*` in English and German.
- The standalone shell shows the families the host serves, by presence
  (`/node/status`, `/controller/status`; a 404 hides a family, as does a
  disabled node next to a controller), with hash routes
  `#/controller/<page>` and `#/controller/node/<id>`.

### Changed

- go-fabric `v0.12.2` → `v0.13.3`.
- The contract guard lets an operation marked `x-status: planned` drop
  its placeholder responses when it is served; its path and method stay
  guarded.

### Deprecated

- The comma-separated `Item.Fields[key]` for a `Multi` column or filter
  is removed in v0.2.1, after go-fabric-server and go-ha2fabric have
  bumped; fill `Item.Lists` instead.

### Removed

- `Events.Observers` (deprecated since v0.1.2): the stream observes the
  node itself. A host that still calls it drops the call.

## [0.1.3] - 2026-10-26

List-valued item fields travel as JSON arrays, so a value with a comma —
a label named "Living, dining" — stays one chip and one filter option
(issue #10). The HTTP contract only gains an optional field;
hosts that fill `Fields` alone keep working unchanged.

### Added

- `Item.Lists map[string][]string`, answered as `lists` on
  `GET /node/exposure` and `POST /node/exposure/preview` (absent when the
  provider leaves it empty): the values of a list-valued field, one entry
  per value, no separator semantics. A `Multi` column or filter reads
  `Lists[key]`; when the key is in both `Lists` and `Fields`, `Lists`
  wins.
- `Item.ListValues(key)` returns the list as the page reads it.

### Deprecated

- The comma-separated `Item.Fields[key]` for a `Multi` column or filter.
  It stays accepted as the fallback when `Lists` has no such key until
  v0.2.0; `Fields[key]` may keep carrying a display string.

## [0.1.2] - 2026-10-25

The handlers read go-fabric v0.12.2's facade routes instead of the earlier
workarounds. The HTTP contract only
gains optional fields; the config-time observer wiring is deprecated.

### Added

- `GET /node/status` answers `window_kind` (`none`, `own`, `basic`,
  `enhanced`) and `window_deadline` (RFC 3339, the node's clock; absent
  while no window is open). The Status page and the pairing flow count the
  window down from the deadline, so a reload shows what is left.
- `GET /node/endpoints` answers `device_type_revision`, and every
  endpoint's clusters carry `name` and `revision` — parts and a host
  snapshotter's endpoints included, which listed no clusters before. The
  list is the mounted servers in ServerList order, Descriptor and
  BridgedDeviceBasicInformation among them.
- `GET /node/pairing` answers the configured `discriminator` and
  `passcode` (`Node.SetupPayload`), and `POST /node/pairing/window` with
  `Options.ConfiguredWindow` does too; both are admin routes.

### Changed

- Requires go-fabric v0.12.2. `NodeSource` gains `Window`,
  `SetupPayload`, `SessionDiagnostics`, `Clock` and `Observe` and drops
  `PairingCodes`, `Sessions` and `Subscriptions`; `*node.Node` satisfies
  it.
- The stream registers an observer with `Node.Observe` while it is open
  and removes it on close: a handler built after `Node.Start` reports
  commissionings, fabric removals and window transitions, each once
  (routes no longer publish them themselves).
- Fresh window credentials come from `node.NewWindowCredentials`; session
  idle ages from `Node.SessionDiagnostics` on the node's clock (0 for a
  session without traffic yet). The window's duration is
  `WindowSnapshot.Timeout`.
- The credentials of a window this handler opened are served while
  `Node.Window` reports that basic window (its discriminator, before its
  deadline), not on a timer of the handler's own.

### Deprecated

- `Events.Observers` returns its argument unchanged: `Node.Observe`
  replaces it, and a stream reports each transition once whether or not
  the host still wires it into `node.Config.Observers`. Delete that line;
  the method goes in v0.2.0. `Options.Events` stays for the host's own
  events.

## [0.1.1] - 2026-10-25

The first consumer's findings (go-ha2fabric): list-valued
fields and the host's configuration warnings. Additions only;
contract v1 keeps every field.

### Added

- **List-valued fields:** `Column.Multi` and `Filter.Multi` (JSON
  `multi`, optional, default false). A multi column shows its
  comma-separated value as chips; its value filter offers the individual
  values across all items instead of their combinations; a multi filter
  matches an item whose list holds the chosen value (values trimmed, an
  empty value never matches).
- **Host warnings:** `Options.Warnings func(ctx) []Warning` with
  `Warning{Code, Message, Since}`. `GET /node/status` answers them as
  `warnings` (absent without the hook, `[]` when it finds nothing); the
  Status page shows them in a card above the status card, the Selection
  page collapsed above the table. The npm client exports the `Warning`
  type.

## [0.1.0] - 2026-10-25

The node page family, extracted from openccu-loom
at `b40b289a` and made host-neutral.

### Added

- **Contract v1** (`contract/openapi.yaml`): the node routes under
  `/api/v1/node/` — status, fabrics (list, remove), pairing (codes, open
  and close the commissioning window), endpoints, sessions, mDNS,
  compatibility, events, the selection (schema, list, preview, apply),
  maintenance (reassemble, factory reset with a written confirmation) and
  the server-sent event stream; the controller routes listed as planned.
  Golden fixtures under `contract/fixtures/` are read by the Go and the
  TypeScript tests; a guard fails on a removal against
  `contract/previous/`.
- **Go module** `fabricui`: `Mount` and `Handler` on the go-fabric node
  facade (`NodeSource`, which `*node.Node` satisfies), `ExposureProvider`
  for the host's selection, `Events` (wires `node.Observers` into the
  stream), the admin gate (`Options.Admin`, or a per-process token in
  token mode), the embedded bundle with SPA fallback and cache headers,
  an import guard holding the module on the facade, and an end-to-end test
  that commissions a fabrictest controller through a window the handler
  opened.
- **npm package** `@sukramj/fabric-ui`: the six node pages (Status, Pair,
  Fabrics with maintenance, Selection with preview before apply,
  Endpoints, Diagnostics), the UI kit, the design tokens with Home
  Assistant's variable names and the theme bridge, the client generated
  from the contract, the stream helper, English and German catalogues.
- **Standalone shell** built into `fabricui/dist/` and committed; CI
  rebuilds it and fails on any byte of difference.
- **Release**: one tag releases both artefacts; the npm publish runs when
  the `NPM_TOKEN` secret is set.

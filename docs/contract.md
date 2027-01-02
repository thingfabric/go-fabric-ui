# The contract

`contract/openapi.yaml` (OpenAPI 3.1) is the one source of the HTTP API.
The Go handlers (`fabricui`) and the TypeScript client (`ui/src/lib/api`,
generated with `npm run gen:types`) are tested against the same golden
fixtures under `contract/fixtures/`: one request/response pair per route
and status. The Go tests compare the handler's answer byte for byte after
JSON normalisation; the TypeScript tests answer the client from the same
files. A test on each side fails when a fixture is used by no test on that
side.

Paths are relative to the mount prefix (`Options.Prefix`, default
`/api/v1`). The tables list the statuses the contract declares per
operation; "Admin: yes" is an operation marked `x-admin`. A 403 on an
open route is `host_not_allowed`; see [Admin rights](#admin-rights) and
[Requests](#requests-0100) for what every route checks.

## Node routes (v1)

| Route | Method | Admin | Answers | Reads in go-fabric |
| --- | --- | --- | --- | --- |
| `/node/status` | GET | – | 200, 403 | `Health`, `LocalAddr`, `Topology`, `MDNSEnabled`, `Window` (open, duration, `window_kind` — `administrator_basic` from 0.11.0 —, `window_deadline`), `FabricInfos`; the provider's `List` for `enabled_count`; `Options.Warnings` for `warnings`; `Surface` for `surface`; `AttestationError` for `attestation_error`, `BootReason` for `boot_reason`, `Options.Erase`/`NodeEntry.Erase` for `erase` (0.7.0); `Options.HostSecrets` for `host_secrets`, to an admin in host mode (0.17.0) or with the admin secret (0.18.0) only |
| `/node/fabrics` | GET | yes | 200, 403, 500, 503 | `FabricInfos`, `eligibility.VendorName` |
| `/node/fabrics/{index}` | DELETE | yes | 204, 400, 403, 404, 500, 503 | `FabricInfos`, `RemoveFabric`; its `node.ErrFabricNotFound` (a fabric gone meanwhile) is 404 (0.11.0) |
| `/node/pairing` | GET | yes | 200, 403, 503 | `SetupPayload`, or the credentials of the window this handler opened while `Window` still reports it |
| `/node/pairing/window` | POST | yes | 200, 400, 403, 409, 413, 415, 500, 503 | `NewWindowCredentials`, `PairingCodesFor` and `OpenBasicWindow`, or `CommissioningWindow().OpenOwnWindow` and `SetupPayload` with `Options.ConfiguredWindow`; `Window` for the duration; with `Options.ReplaceOwnWindow` (0.17.0) the node's own window is replaced instead of 409, unless it is the route's own running window (`Window().Generation`) |
| `/node/pairing/window/close` | POST | yes | 204, 403, 500, 503 | `Node.CloseWindow`; after a window on fresh credentials a node without a fabric has its own window open again on its configured codes, closed by a second close (0.11.0) |
| `/node/endpoints` | GET | yes | 200, 403, 503 | `Topology` (`Clusters`, `DeviceTypeRevision` of every endpoint, parts included) |
| `/node/endpoints/{ep}` | GET | yes | 200, 400, 403, 404, 500, 503 | `ReadCluster` (the Descriptor, then every cluster of its ServerList), `ReadAttribute` (the parts' PartsList), `Topology`, `Surface`, `schema` names — served from 0.4.1 |
| `/node/endpoints/{ep}/events` | GET | yes | 200, 400, 403, 503 | `Events` with the endpoint's filter, `since` and `limit` — served from 0.4.1 |
| `/node/surface` | GET | yes | 200, 403, 500, 503 | `Surface` — the `surface.Report` in go-fabric's own JSON encoding (`MarshalJSON`) |
| `/node/sessions` | GET | yes | 200, 403, 503 | `SessionDiagnostics` (sessions with subscription counts and idle ages on the node's clock, occupancy); `SessionParameters` for `parameters` (0.7.0: the intervals, revisions, `specification_version_hex` as 8 hex digits, paths per invoke, transports, `tcp` and `max_tcp_message_size` with TCP) |
| `/node/topology` | GET | yes | 200, 403, 500, 503 | `Topology`, `FabricInfos`, `SessionDiagnostics`, `Health`, `LocalAddr` → `TopologyGraph` (v0.4.0); 503 also before the node assembled (`Topology().Aggregator` 0) |
| `/node/mdns` | GET | yes | 200, 403, 503 | `MDNSEnabled`, `MDNSServices`, `DiagnoseMDNS` |
| `/node/mdns/reannounce` | POST | yes | 204, 403, 503 | `TriggerReannounce` (0.7.0; a no-op on an advertiser that cannot) |
| `/node/compatibility` | GET | yes | 200, 403, 500, 503 | `FabricInfos`, `Topology`, `eligibility.Compat` |
| `/node/events` | GET | yes | 200, 403, 503 | `DiagnosticEvents` (newest first) |
| `/node/exposure/schema` | GET | yes | 200, 403, 500, 503 | provider `Schema` |
| `/node/exposure` | GET | yes | 200, 403, 500, 503 | provider `List` |
| `/node/exposure` | PUT | yes | 200, 204, 400, 403, 413, 415, 500, 503 | provider `Apply`, then `Options.Reassemble` |
| `/node/exposure/preview` | POST | yes | 200, 400, 403, 413, 415, 500, 503 | provider `Preview` |
| `/node/maintenance/reassemble` | POST | yes | 204, 403, 500, 503 | `Options.Reassemble` |
| `/node/maintenance/factory-reset` | POST | yes | 204, 400, 403, 413, 415, 500, 503 | `FabricInfos`, `RemoveFabric` for each |
| `/node/maintenance/erase` | POST | yes | 204, 400, 403, 413, 415, 500, 501, 503 | `Options.Erase` (0.7.0), the host's `Node.FactoryReset` and its way back to a node; body `{"confirm":"erase-node"}`; 501 `not_implemented` without one |
| `/node/stream` | GET | – | 200 (`text/event-stream`), 403, 503 | `Observe`, `OnHealthSample`, `OnDiagnosticEvent` (per stream), `Options.Events`, the handler's own events |

`GET /node/status` also reports `exposure_reason` (0.5.0): why the host
serves no selection (`Options.ExposureReason`), absent with a selection;
and from 0.6.0 `node_registry`, `admin` and `config` (see
[Node registry](#node-registry-060)).

From 0.7.0 the status reports `attestation_error` — the text of
`Node.AttestationError`, present when the node's attestation files did
not load under `BlockCommissioningOnError` and it refuses every
commissioning — and `boot_reason`, the GeneralDiagnostics BootReasonEnum
value (0–6) the node was built with; both absent without a node. `erase`
is present and true when the host wires an erase for the node. Two
maintenance routes differ: `POST /node/maintenance/factory-reset` removes
every fabric and the node keeps running; `POST /node/maintenance/erase`
runs the host's `Erase` — go-fabric's `Node.FactoryReset` erases the
store and the endpoint records and ends the node, and the host builds a
new one on the erased store or restarts. After its 204 the handler keeps
reading the `NodeSource` it was given, so a host that builds a new node
hands over a source that follows it (`fabricui.NodeSwitch`, 0.7.1); the
page polls `GET /node/status` until it answers again.

From 0.10.0 `fabric_count` is absent when the fabric read failed and
without a node, and `window_remaining_seconds` is the seconds until the
open window's timer closes it, on the node's clock when the answer was
written (absent while no window is open). `GET /node/pairing` carries
`window_remaining_seconds` too, and `window_match`: true when the open
window admits the codes of the answer, false when a window is open on
other credentials (opened elsewhere); absent while no window is open.
`GET /node/compatibility` answers 500 when the fabric read fails, and
`DELETE /node/fabrics/{index}` 404 for an index the node does not hold.

From 0.11.0 `window_kind` is `administrator_basic` for an administrator's
basic window (OpenBasicCommissioningWindow, on the node's own passcode),
which go-fabric 0.22 reported as `enhanced`; `basic` stays the window this
handler opened on fresh credentials. `DELETE /node/fabrics/{index}`
answers 404 also for a fabric removed between the list and the removal.
After `POST /node/pairing/window/close` of a window on fresh credentials
(`basic`) a node without a fabric has its own window open again on its
configured codes, as when such a window expires; a second close closes
it, the close of the node's own window (`ConfiguredWindow`) leaves none
open, and a host that wants no window it did
not open sets go-fabric's `Commissioning.WindowOnDemand`.

## The node selector (0.5.0)

| Route | Method | Admin | Answers | Reads |
| --- | --- | --- | --- | --- |
| `/nodes` | GET | – | 200, 403 | `Options.Node` (key `default`) and `Options.Nodes`, the default first: `{nodes: [{key, label, kind?, enabled}]}` |
| `/nodes/{node}/…` | as `/node/…` | as `/node/…` | as `/node/…`, and 404 for a key `/nodes` does not list | the node of that key |

Every node route is served twice: under `/node/…` for the **default node**
— `Options.Node`, else the first of `Options.Nodes` — and under
`/nodes/{node}/…` for every node by its key, the default included; the
operation ids of the second set carry the suffix `ForNode`. A key matches
`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` and is no page name of the node family
(`status`, `pair`, …), so the shell's hash route `#/node/<key>/<page>` stays
unambiguous. The selection (`Options.Exposure`), `Options.Reassemble` and
`Options.Events` belong to the default node; another node answers its
exposure routes 503 and reports `exposure: false` with the host's
`exposure_reason` — unless its `NodeEntry` carries a selection of its own
(0.6.0). One admin token covers every node. A node listed
without a source (`NodeEntry.Source` nil) is `enabled: false`, and its
routes answer as the family's without a node. The standalone shell shows a
node selector in its header when the list holds more than one node.

## Node registry (0.6.0)

| Route | Method | Admin | Answers | Reads |
| --- | --- | --- | --- | --- |
| `/nodes` | GET | – | 200, 403 | `Options.Node` (key `default`), then `Options.Registry.List()` on every request: `{nodes: [{key, label, kind?, enabled, managed, exposure}]}` |
| `/nodes` | POST | yes | 201 `NodeSummary`, 400, 403, 409 `node_limit`, 413, 415, 500, 503 | `NodeRegistry.Create(ctx, NodeSpec{Label})` with `{label}` |
| `/nodes/{node}/label` | PUT | yes | 204, 400, 403, 404, 409 `node_is_default`, 413, 415, 500, 503 | `NodeRegistry.Rename(ctx, key, label)` with `{label}` |
| `/nodes/{node}` | DELETE | yes | 204, 400, 403, 404, 409 `node_is_default`, 500, 503 | `NodeRegistry.Delete(ctx, key)` |

The first node is the host's configuration (`Options.Node`, the key
`default`); every further node is registry state in the host's store,
created, renamed and deleted through the page. `Options.Registry` needs
`Options.Node` and excludes `Options.Nodes` — `Handler` panics and
`Mount` fails otherwise. With it `GET /nodes` lists the default and then
the registry's nodes, each `managed: true`; an entry whose key is invalid,
a page name or already listed is logged and left out. A registry node's
routes answer under `/nodes/{node}/…` from the moment `List` names it, and
its handler keeps its state (the window it opened, its stream's
subscribers) while the entry's `Source`, `Exposure` and `Events` stay the
same values. Without a registry the three writing routes answer 503 and
everything else is 0.5.0.

- **Label** (`NodeLabelRequest`): trimmed, 1 to 64 characters, no control
  character; an unknown field is 400. The host allocates the key (a slug
  of the label, unique, of the key pattern above), the port, the
  discriminator, the passcode and the store, and starts the node in
  `Create`.
- **Errors**: a host error wrapping `fabricui.ErrNodeLimit` is 409
  `node_limit` with its text, one wrapping `fabricui.ErrDefaultNode` 409
  `node_is_default`, one of `Rename` or `Delete` wrapping
  `fabricui.ErrNodeNotFound` 404 (0.31.0), any other 500 without its text.
  Renames and deletions of one node run one after another: one that waited for
  30 s is 503 (0.31.0), and one whose node was deleted meanwhile 404. The
  handler answers
  409 `node_is_default` itself for a configured node (the default), and 404
  for a key the registry does not list. A key `Create` returns that the
  pattern refuses is 500.
- **Delete is final**: the host stops the node and removes its fabrics —
  every controller that paired it loses it —, its store and its
  selection. The shell asks twice, naming the label and the fabric count.
- **`nodes_changed`** follows each of the three writes on every node's
  stream, `{keys: []string}`: a page reloads `GET /nodes`.
- **Per-node selection**: `NodeEntry.Exposure`, `Reassemble` and `Events`
  (a registry's entries and `Options.Nodes` alike) are that node's
  selection, rebuild and host events under `/nodes/{node}/…`;
  `NodeSummary.exposure` and the node's `Status.exposure` report it. The
  Options-level ones stay the default node's.
- **Status**: `node_registry: true` with a registry (absent without), so
  the shell offers "Create node…"; `admin` (host mode only) whether this
  request has admin rights — the request header and the host's check, see
  [Admin rights](#admin-rights) — in token mode `csrf_token` says it.

### The configuration block

`GET /node/status` and `GET /nodes/{node}/status` carry `config` when the
host describes the node (`Options.NodeConfig` for the default,
`NodeEntry.Config` for any other; nil omits it, so a 0.5.0 host is
unchanged). One shape for every node, read-only:

| Field | Meaning |
| --- | --- |
| `source` | `configuration` (the host's configuration; nothing editable in the page) or `registry` (allocated by the host; only the label is editable, `PUT /nodes/{node}/label`). Empty in the view takes the node's own. |
| `source_note` | The host's wording of where a configured node's values come from ("add-on options", "the --bridge-* flags"); optional. |
| `label` | The configured name; a registry node's is its entry's label, so a rename shows at once. Optional. |
| `listen` | The address the node listens on, as configured. |
| `discriminator`, `vendor_id`, `product_id` | Numbers; `vendor_name`, `product_name` optional. |
| `store` | Where the node keeps its state (a file name); optional. |

It never carries the passcode — that stays with the admin route `GET
/node/pairing`. A request without admin rights receives the block without
`store` (0.10.0).

## Operation (0.5.0)

| Route | Method | Admin | Answers | Reads |
| --- | --- | --- | --- | --- |
| `/operation/info` | GET | – | 200, 403, 503 | `Operations.Info`: `{version, go_fabric, uptime_s, started_at}` |
| `/operation/log/level` | GET | – | 200, 403, 503 | `Operations.LogLevel`: `{level, levels[]}` |
| `/operation/log/level` | PUT | yes | 200, 400, 403, 413, 415, 500, 503 | `Operations.SetLogLevel` with `{level}` |
| `/operation/log` | GET | yes | 200, 400, 403, 503 | `Operations.Log(since, limit)`: `{records: [{seq, time, level, msg, attrs}]}`, oldest first; `limit` 1..2000, default 200 |
| `/operation/log/stream` | GET | yes | 200 (`text/event-stream`), 403, 503 | `Operations.ObserveLog`: `event: log_record` with a `LogRecord`, a comment line every 15 s, ended for a client 64 records behind (0.30.0), which reads `/operation/log` for what it missed |
| `/stream/alive` | POST | no | 204, 400, 403, 413, 415 | The answer to a stream's `stream_check`, the same document (0.31.0); 204 for an id nobody asked with too. 403: an origin the handler does not admit |

The levels are slog's four, lower-case: `debug`, `info`, `warn`, `error`;
a level between two names reads as the lower one. Every route answers 503
`service_unready` while the host attaches no `Options.Operations`; the
shell then hides the Operation tab. The page belongs to neither family: a
daemon with a controller only has it as well.

A route whose dependency the host did not wire answers
`503 service_unready`: no node (`Options.Node` nil), no selection
(`Options.Exposure` nil), no `Options.Reassemble`. `GET /node/status`
answers 200 with `enabled: false` instead, because the status is what tells
a page the family is off.

From 0.23.0 a node may be pending: the host serves it through a pending
`fabricui.NodeSwitch` and has not started it yet. `Status.state` and
`NodeSummary.state` are `disabled` (no node, `enabled: false`), `pending`
or `running`; a pending node carries `pending_reason`, the host's text,
absent when it names none and, from 0.30.0, without admin rights, and
`pending_since`. Every node route that
reads the node answers `503 node_pending` with the reason as `detail`;
the status, the selection routes, `maintenance/reassemble` and the node
stream are served. From 0.26.0 the three report routes
(`…/diagnostic-reports`) serve the host's report source while the node is
pending when the host set one (`Options.NodeReports`,
`NodeEntry.Reports`) — a failed start's report, say — and the stream
carries its `diagnostic_report`; `POST` is the source's to decide, and its
refusal of go-fabric's kinds answers `503 node_pending`. Without a host
source they answer `503 node_pending` as before. `Status.pending_report`
names the report that explains the state (`NodePending.ReportID`). The stream ends at every transition of the node's
state (pending to running, running to pending, a new reason), and the
page reads the status again on its reconnection. A node may go back from
running to pending (an erase, until the new node started).

Details the fixtures pin:

- **Window duration** 180..900 s; 0 or absent is 900 (Matter Core 11.19.8.1).
  409 when a window is open or commissioning is blocked; 503 with
  `Retry-After: 30` while the node exposes no endpoint (a controller that
  subscribes then caches an empty parts list), unless
  `Options.AllowEmptyTopology`.
- **Factory reset** needs the body `{"confirm":"remove-all-fabrics"}`; a
  generic confirmation or an empty body answers 400 and removes nothing. A
  partial reset answers 500 naming how many fabrics went. From 0.30.0 an
  open commissioning window that is not the node's own (`window_kind`
  `enhanced`, `administrator_basic` or `basic`) is closed first, so its code
  pairs nobody afterwards, and the fabrics are listed again until none is
  left, so one that joins meanwhile goes too; the node then opens its own
  window, unless its host opens it on demand. A commissioning that is
  already past the passcode when the reset ends is not cut off. The reset
  keeps the node running; `maintenance/erase` is the one that ends it.
  `DELETE /node/fabrics/{index}` leaves an open window as it is, as the
  RemoveFabric command does.
- **Selection writes**: an empty batch is 204 for `PUT` and an empty list
  for the preview. A provider error wrapping `fabricui.ErrUnknownItem` or
  `fabricui.ErrInvalidUpdate` is 400 with its text; any other is 500.
  After `Apply` the handler runs `Options.Reassemble`; a failed reassembly
  is logged, and the change stays. An `Apply` that fails after it stored a
  part (0.30.0) is followed by the rebuild and the events too. From 0.31.0
  the 500 then says how many updates are stored (`applied`) and whether they
  are in effect (`reassembled`). A failed rebuild stays in
  `Status.reassemble_failed`, which administrators alone get, until a
  rebuild through the routes succeeds; the maintenance route's count too.
- **Selection writes that compare** (0.31.0): an update's `seen` is the state
  the page showed (`enabled`, `name`). When an item has neither that state nor
  the one the update asks for, the whole batch is 409 `conflict`, `items`
  carries the present state of each such item, and nothing is written. An
  update without `seen` is unconditional. A list with `conditional: true`
  tells that the server compares; an older one answers 400 to `seen`. One
  change of a node's selection runs at a time, its rebuild included. One that
  waits 30 s for its turn is 503 `service_unready` and wrote nothing: try again
  in a minute. If it stays so, a call of the host hangs, and only a restart of
  the host ends it.
- **Work without an end** (0.31.0): a write has two minutes. When the host's
  call has not returned four seconds later, the answer is 500 "Took too long":
  the work may still run, so read again what stands before repeating it.

## Identifiers, secrets, events

- **64-bit ids** (fabric id, node id, session peer and local node id)
  travel exactly as 16-digit uppercase hex in `*_hex`; the numeric twins
  are informational and deprecated from 0.10.0 — a JSON number carries 53
  bits and a browser rounds larger ids. An event number travels as
  `number_str` (decimal, exact) beside the deprecated `number`.
- **Generic values** (`value`, `data` and `response` of the controller's
  attribute, event and command routes and of `cluster_event`) carry 64-bit
  integers as plain JSON numbers. A JavaScript client parses them
  losslessly and sends an edited value as typed; the shipped client does
  both (`ui/src/lib/api/json.ts`) and refuses to send a number outside the
  safe integer range.
- **Secrets**: the passcode appears only in the answers of the admin routes
  `GET /node/pairing` and `POST /node/pairing/window` — the configured one
  (`Node.SetupPayload`) or that of the window this handler opened on fresh
  credentials. No event and no log line carries it; the tests assert both.
- **Stream**: `event:` is `fabric_added`, `fabric_removed`,
  `fabric_updated` (0.7.0), `commissioning_complete` (0.7.0),
  `window_opened`, `window_closed`, `endpoints_changed`,
  `exposure_changed`, `surface_changed`, `session_opened`,
  `session_closed`, `subscriptions_changed`, `attribute_changed`
  (0.4.1), `cluster_event` (0.7.0), `health_sample` or `diagnostic_event`
  (0.5.0); `data:` is JSON
  (`FabricEvent`, `WindowEvent`, `{}`, `ExposureEvent`,
  `SurfaceChangedEvent`, `SessionEvent`, `AttributeChangedEvent`,
  `EventRecord`, `HealthSampleEvent`, `DiagnosticEvent`), and
  `nodes_changed` (0.6.0, `NodesChangedEvent`, see
  [Node registry](#node-registry-060)). A comment line arrives every 15 s.
  The fabric, window and surface events come from
  the node (`Node.Observe`, registered per stream), once per transition,
  whoever caused it. A `window_opened` may follow a `window_opened`
  without a `window_closed` between them: a window replaced by another
  without closing (an administrator's window over the node's own) is
  opened again. A commissioning is `fabric_added` — the AddNOC that
  installs the fabric — then `commissioning_complete`, go-fabric's
  `Observers.OnCommissioningComplete` after a successful
  CommissioningComplete, with `fabric_index` alone. `fabric_updated` is
  `Observers.OnFabricUpdated` (an UpdateNOC, UpdateFabricLabel or
  SetVIDVerificationStatement), its payload as `fabric_added`'s.
  `cluster_event` is `Observers.OnEvent`: every event a cluster server
  emitted and the node's event log recorded, in the shape
  `GET /node/endpoints/{ep}/events` lists it, delivered on the emitter's
  goroutine. `surface_changed` is go-fabric's
  `Observers.OnSurfaceChanged`: one event per endpoint whose served surface
  an assembly changed, after the node recorded the change in
  `Surface().Changed` and after the assembly's locks are released —
  usually before the call that assembled returns, not always (go-fabric
  v0.30.0); `endpoints` names
  that endpoint's key (`""` for the root endpoint). It arrives for a
  reassembly this handler runs (`POST /node/maintenance/reassemble`,
  `PUT /node/exposure`) and for one the host runs on its own; the routes
  publish `endpoints_changed` alone, and only after `reassemble` returned
  nil; a host that rebuilds on its own publishes it through
  `Options.Events`. A `surface_changed` may therefore reach the stream
  after the route's `endpoints_changed`. The node page clears its "not in effect" notice on
  `endpoints_changed` only, never on `surface_changed` (0.16.0). The session events are go-fabric's
  `Observers.OnSessionOpened`, `OnSessionClosed` and
  `OnSubscriptionsChanged`: CASE sessions only (a commissioning's PASE
  session raises none), the payload the session as `/node/sessions` lists
  it with its subscription count after the change. `attribute_changed` is
  `Observers.OnAttributeChanged`: one event per cluster of one endpoint
  whose attributes a controller's write, a command or the host changed,
  `{endpoint, cluster_hex, attributes[]}` with the attribute ids in hex
  and never a value — a page refetches what it shows. A burst of changes
  is a burst of events. A stream that falls 1024 events behind (0.30.0; 64 before 0.31.0; every
  stream of both families and the log's) ends once the buffered events are
  written: what arrived has no hole, and the client reconnects and reads
  again what it shows. `health_sample` (0.5.0) is every verdict of the node's health
  probe (`Node.OnHealthSample`): `{healthy, note, sampled_at}`, the time
  the handler received it on the node's clock — the status page reloads on
  a burst of them. `diagnostic_event` (0.5.0) is every entry the node adds
  to the trace `GET /node/events` serves (`Node.OnDiagnosticEvent`), in its
  shape — the diagnostics page reloads on a burst of them. Both callbacks
  are registered per stream and removed when it closes. A request
  without admin rights (0.10.0) receives `nodes_changed`, `window_opened`
  and `window_closed` only, and no event of `Options.Events`
  ([Admin rights](#admin-rights)). A stream beyond `Options.MaxStreams`,
  or beyond half of it for a request without admin rights (0.30.0), is 503
  `too_many_streams` with `Retry-After: 5`. The clients of the streams with
  the same rights are then asked whether they still answer (0.31.0,
  [A client that no longer answers](#a-client-that-no-longer-answers-v0310)). Closing `Options.Done` ends every open stream.
  `x-events` in the contract names the event types of each stream (0.31.0).

## The endpoint detail and the event log (0.4.1)

`GET /node/endpoints/{ep}` answers the `EndpointDetail` the controller
family's inventory answers (one type for both families), filled from what
the node serves, read through its own read path as a controller's read
reaches it (`Node.ReadCluster`, no access control): the Descriptor's
DeviceTypeList with each revision and its TagList (empty while the node
serves none, which is every bridged endpoint's case today), the FixedLabel
then UserLabel entries, every server cluster of the ServerList in id order
as a `ClusterDetail` **with** its values (JSON by field name, as
`AttributeValue.value`), its data version, its feature map with the
features the schema names for its bits, and the attributes, accepted and
generated commands and events named by go-fabric's schema. A bridged
endpoint adds its name (the NodeLabel it serves), Reachable, its `scope`,
its parent and its parts from `Node.Topology`; the root endpoint and the
Aggregator, which the topology does not list, are named by their first
device type, and their `parts` are the PartsList entries that no other
entry's PartsList names — the direct children, as everywhere in
`EndpointDetail`. `decisions` are the surface report's decisions on the
endpoint: the root's under the key `""`, the Aggregator's under
`aggregator`, a bridged endpoint's under its stable key. A cluster whose
read fails is listed with the schema's name and revision and no values.
404 for an endpoint the node does not serve, 503 before the node started.

`GET /node/endpoints/{ep}/events` and `GET /controller/nodes/{id}/events`
answer an `EventRecordList` of `EventRecord{number, number_str, priority,
endpoint, cluster_hex, event_hex, name?, epoch_ms?, data?}`, oldest first:
`priority` is `debug`, `info` or `critical`, `name` the schema's, `data`
the event's fields by name — absent without data or when they do not
render. `since` is the lowest event number returned (a page passes the
last number it shows plus one), `limit` keeps the newest (default 100,
1 to 1000, else 400). `number_str` (0.10.0) is the number in decimal,
exact beyond 2^53, and `number` is deprecated; the query `since_str`
takes `since` the same way and, when present, wins over it. The node's log (`Node.Events`) is bounded and
volatile, emptied when the node stops; an endpoint it no longer serves
keeps its events there, so an unknown endpoint is an empty list. The
controller's history (`client.Node.EventHistory`) holds the events the
node's default subscription, its bootstrap read and the read after
commissioning delivered — the newest 100 by default, in memory only; a
host's own reads do not reach it, and an unknown node is 404. An event
the node delivers raises the node's `node_updated`, so the events tab
fetches the newer ones on it.

## The topology graph

The node family's page is named Topology and the controller family's tab
Network; go-fabric's [glossary](https://docs.thingfabric.dev/reference/glossary/#the-familys-terms)
says what each one draws.

`GET /node/topology` and `GET /controller/topology` (from U3b) answer a
`TopologyGraph{as_of, family, nodes[], edges[]}`. A node has an `id`, a
`kind`, a `label`, a `state` (`ok`, `unreachable`, `idle`, `unknown`), a
`ref{page, id}` to the page that already lists it and an ordered
`details[]` of `{key, value}` a page shows without knowing the kind; the
typed fields (`endpoint`, `fabric_index`, `session_id`, `node_id_hex`,
`reachable`, `is_pase`, `subscriptions`, `role`, `rloc16`, `ssid`,
`bssid`) are present only for the kinds they belong to. The node family's
graph:

- `node` (state from the health sample) `contains` `ep:<aggregator>`,
  which `contains` each device (`ep:<n>`, kind `device`, state from
  `Reachable`), which `contains` its parts (kind `part`);
- each `fabric:<index>` `contains` the CASE sessions on it
  (`session:<id>`), and every session has a `session` edge to `node`; a
  PASE session (fabric index 0) hangs on `node` alone;
- a session is `idle` when its peer has been quiet longer than the idle
  interval the peer reported in its handshake;
- refs: `status` (the node), `endpoints` (endpoint number), `fabrics`
  (fabric index), `diagnostics` (session id); `controller_node`
  (`node_id_hex`) on the controller's graph.

The controller family's graph (go-fabric's `controller/topology`, through
`fabricui/gofabric`):

- `node` is the controller (labelled by its fabric label, else
  `Controller`; details `nodes`, `collected_at`) with a `session` edge to
  every commissioned node, `peer:<node_id_hex>` (state `ok` or
  `unreachable`; `role` its Thread or Wi-Fi role, else its network — an
  Ethernet node is a `peer` with role `ethernet`, not the `ethernet`
  kind; details `network`, `role`, `rloc16`, `ext_address`,
  `ext_pan_id`, `network_name`, `ssid`, `bssid`, `bridge`, `addresses`,
  each only when known);
- a Thread neighbour no commissioned node matches is
  `unknown_<extended address>`, `thread_router` when a node saw it
  rx-on-when-idle, else `thread_end_device` (details `ext_address`,
  `ext_pan_id`, `role`, and `network_name` when go-fabric fills it — its
  own, or from 0.8.0 the border-router registry's for its extended PAN
  id); an access point is `ap_<BSSID>`, `wifi_ap`, labelled by its SSID;
  both have state `unknown`;
- a Thread neighbour go-fabric's border-router registry knows (0.8.0,
  go-fabric `topology.KindBorderRouter`, issue #56) is
  `br_<extended address>`, `border_router`, labelled by its mDNS host
  name without the trailing dot and `.local` (go-fabric strips them, as
  matterjs-server does), else by its extended address; state `ok` while
  the registry saw it within its 24-hour expiry (`brdiscovery.StaleRetention`)
  before the snapshot, else `unknown`; details `host_name`, `vendor_name`,
  `model_name`, `network_name`, `ext_address`, `ext_pan_id`, `last_seen`
  (RFC 3339, UTC), each only when known. The Network page draws it square
  and dashed and names every kind it draws in a legend under the graph;
- a node of a kind the adapter does not know yet (one go-fabric adds
  later) is never dropped: it is drawn by its network — on Thread as a
  neighbour is, on Wi-Fi as `wifi_ap`, otherwise as `ethernet` — with
  state `unknown` and its go-fabric kind as the first detail, `kind`;
- a `link` per Thread pair and Wi-Fi station carries `strength`
  (`strong`, `medium`, `weak`, `none` — observed dead —, `unknown` —
  no measurement), the `lqi` (Thread) and `rssi` of the direction the
  strength comes from, and a `label` with both directions when they
  differ.

Subscriptions are counts per session; per-session subscription paths,
partitions and tags wait for go-fabric.

## Admin rights

Every operation the contract marks `x-admin` runs only for an admin:
every writing route, `GET /node/pairing`, and from 0.10.0 the reading
routes of both families (the node's fabrics, endpoints, surface,
sessions, topology, mDNS, compatibility, events and selection; the log;
the controller's nodes, credentials, updates, topology, diagnostics,
mDNS and events; from 0.13.0 its onboarding inventory) and the controller
and log streams. A request without
admin rights answers `403 forbidden` before its parameters or body are
read.

Open to a request without admin rights, with this answer:

- `GET /node/status`, `/nodes/{node}/status`: without `config.store`;
  every `warnings[]` entry with its `code`, an empty `message` and no
  `since`; `attestation_error`, when present, the fixed sentence "The
  node's attestation files did not load." instead of the loader's text;
  `counters` unchanged. A pending node carries `state` and
  `pending_since`, neither `pending_reason` nor `pending_report` (0.30.0).
- `GET /nodes`: without a pending node's `pending_reason` (0.30.0).
- `/operation/info`, `/operation/log/level`: unchanged.
- `GET /controller/status`: `enabled`, `capabilities`, `admin`,
  `admin_secret` and `csrf_token` as they are, every other member empty
  (`""`) or 0.
- `GET /node/stream`, `/nodes/{node}/stream`: `nodes_changed`,
  `window_opened` and `window_closed` only (`x-non-admin-events`), and no
  event of `Options.Events`, whatever its type. The admin test runs once,
  when the stream opens.

One admin test decides the routes, the streams and the status fields, in
one of two modes:

- **Host mode** — `Options.Admin` is set. A request has admin rights when
  it carries the header `X-Fabric-UI: 1` (`fabricui.RequestHeader`) and
  `Options.Admin` admits it. A host behind an authenticating proxy (a
  Home Assistant Ingress, where the proxy's source address is the check)
  answers from what the proxy vouches for. `admin` in `GET /node/status`
  and `GET /controller/status` reports the result for the request.
- **Token mode** — `Options.Admin` is nil. The handler draws a random token
  per process and serves it as `csrf_token` in `GET /node/status` and
  `GET /controller/status`; an admin request carries it in the
  `X-Fabric-UI-Token` header. The standalone shell does this on its own.
  With `Options.AdminSecret` (0.18.0) the token is the host's secret
  instead: no answer carries it, both statuses carry `admin_secret: true`
  and `admin`, whether the request's header carried the secret, and the
  shell asks the user for it once (a login form, kept in
  `sessionStorage`); a wrong one is 403 `forbidden` and the form asks
  again. A header needs no CSRF token: a cross-site form cannot set it,
  and a cross-origin request that does is refused by the browser (no
  CORS) and by the Origin check. Wrong secrets are throttled per source
  (429 [`too_many_attempts`](#problem-too_many_attempts)), and a request
  with the secret is served `host_secrets` and the onboarding codes as an
  admin of host mode is.

A client sends its admin headers on every request, the event streams
included. The browser's `EventSource` sends no header, so a stream it
opens is a non-admin's (node) or 403 (controller, log); the shipped
client reads the streams through `fetch`.

**Host.** Every request — every route, in every mode, the bundle that
`NewHandler` and `Handler` serve included — passes a check of its `Host`
header before it is routed. Admitted are `localhost` and the names under
`.localhost`, an IP address without a zone, and a name listed in
`Options.AllowedHosts`; else `Options.AllowHost`, when set, is asked once.
Any other request, one with an empty `Host` included, answers
`403 host_not_allowed`. A daemon reached under a DNS name lists that
name. Behind a proxy that forwards the browser's `Host` unchanged, a host
that lists the names keeps this check; one that sets `AllowHost` (by the
proxy's source address) admits every name the proxy forwards, reads and
writes, and the check is then the proxy's — its authentication, its server
names ([embedding.md](embedding.md#behind-an-ingress)). A proxy that
replaces `Host` — with a name of its own or the upstream's address —
makes this check constant; the check is then the proxy's (no catch-all
server, unknown names refused).

**Origin.** On an `x-admin` route a request that carries an `Origin`
header answers `403 origin_not_allowed` unless the origin's host passes
the name rules above or, for a request `AllowHost` admitted, the origin's
host and port equal the request's `Host`; `null`, an origin that does
not parse and one that carries `?`, `#`, `%` or a byte outside printable
ASCII are refused. On an open route such an origin makes the request
a non-admin's. A request without `Origin` passes this check.

**Order.** Host (403 `host_not_allowed`), then the route (404, 405), the
Origin on an admin route (403 `origin_not_allowed`), the admin test
(403 `forbidden`), the body's media type (415), and the body itself
(413, 400).

## Requests (0.10.0)

- **Bodies** are JSON: a body of at least one byte needs
  `Content-Type: application/json` (parameters allowed), else
  `415 unsupported_media_type`, a body without `Content-Type` included.
  At most 1 MiB, else `413 payload_too_large`. Strict, nested objects
  included: one JSON value with nothing after it, no unknown member,
  member names exactly as the contract spells them (case included), the
  declared types; anything else is `400 bad_request`. From 0.30.0 every
  member the contract lists as `required` has to be there and must not be
  `null`, on every level, and no list holds a `null`: an absent list is
  not an empty one, which clears what the write replaces. The `value` of
  an attribute write may be `null`, the value of a nullable attribute, but
  not absent; an optional member that is `null` counts as absent.
  `POST /node/maintenance/factory-reset` and `/erase` answer a body that
  does not decode with 400 as well. The controller's ACL and binding
  writes take bodies of their own, `AclWriteRequest` of `AclEntryWrite`
  and `EndpointBindingsWrite`, closed like every request-only schema.
- **Paths**: a path under the prefix that the contract does not name
  answers `404 not_found`; a named path asked with a method it does not
  list answers `405 method_not_allowed` with `Allow` naming the path's
  methods, plus `HEAD` where `GET` is listed. Both are path-level and
  listed per operation nowhere.
- **Parameters**: `{id}` (`NodeID`) is 1 to 16 hex digits; `{ep}`
  (`EndpointNumber`) ends at 65534, and 65535 is 400.

Statuses new in 0.10.0, beside 403, 405, 413 and 415 above:

- **400**: endpoint 65535; a fabric label over 32 bytes of UTF-8
  (`PUT /controller/fabric/label`; bytes, not characters); a setup
  passcode the specification excludes (11111111, 22222222, … 88888888,
  12345678, 87654321) or a `commissioning_id` outside
  `^[A-Za-z0-9_-]{1,64}$` on `POST /controller/commission`.
- **404**: an unknown fabric index on `DELETE /node/fabrics/{index}` and
  `/nodes/{node}/fabrics/{index}`. `DELETE
  /controller/nodes/{id}/fabrics/{index}` keeps its behaviour until
  0.11.0, which answers 404 there too.
- **409** `conflict` on the routes under `/controller/nodes/{id}` that
  call the node: the controller's client refuses the call itself (an ICD
  operation it does not allow, the node disabled, a fabric operation in
  progress); declared on enable, disable and auto-subscribe with 502.
- **500** on `GET /node/compatibility` when the fabric read fails.
- **502** on `GET /controller/discovery`.

New in 0.15.0: **409** `conflict` on `PUT /controller/fabric/label` when
the host's `ControllerSource.SetFabricLabel` refuses with an error
wrapping `fabricui.ErrConflict` — a label the host pins. The shipped
adapter never answers it.

New in 0.17.0: with `Options.ReplaceOwnWindow`, **409** on
`POST /node/pairing/window` (and the per-node twin) is no longer answered
over the node's own window: the route replaces it, unless it is the
window the route opened and it still runs. An administrator's window is
409 as before. Without the option nothing changes.
- **503** `too_many_streams` with `Retry-After: 5` on the four streams
  when the handler serves `Options.MaxStreams` streams already, or half of
  them to requests without admin rights and this is one (0.30.0).

## Problems

Errors are RFC 9457 `application/problem+json` with `type`, `title`,
`status`, `detail`, `instance` and `code`; the code also travels in
`X-Problem-Code`. `type` is
`https://thingfabric.dev/go-fabric-ui/problems#problem-<code>` (0.14.0;
the anchors below, and the page at that address, carry the same names);
before 0.14.0 it was
`https://github.com/SukramJ/go-fabric-ui/blob/main/docs/contract.md#problem-<code>`.
A client matches on `code`, never on `type`. A 500 problem carries no detail — the cause, which can
name paths, goes to the log; a 501 or 503 carries a fixed sentence, and a
502 the node's answer.

### problem-bad_request
The request body or a path parameter is invalid; `detail` says what.

### problem-forbidden
The request needs admin rights (see above).

### problem-host_not_allowed
The request's `Host` is not admitted: no loopback name, IP address or
entry of `Options.AllowedHosts`, and `Options.AllowHost` did not admit it
(403, 0.10.0). Every route, the bundle included, answers it before
routing.

### problem-origin_not_allowed
An `x-admin` route got an `Origin` the handler does not admit (403,
0.10.0); see [Admin rights](#admin-rights).

### problem-method_not_allowed
The path is served, the method is not (405, 0.10.0); `Allow` names the
path's methods, plus `HEAD` where `GET` is served.

### problem-unsupported_media_type
The request carries a body that is not `application/json`, or a body
without `Content-Type` (415, 0.10.0).

### problem-too_many_streams
The handler serves `Options.MaxStreams` event streams already, or half of
them to requests without admin rights and this request is one (503,
0.10.0); `Retry-After: 5`. When one of those streams belongs to a client that
no longer answers, a later try gets its place (0.31.0).

### problem-too_many_attempts
With the host's admin secret (0.18.0): the request carries
`X-Fabric-UI-Token` and its source, the remote address, sent 5 wrong
secrets within the minute that began with the first (429,
`TooManyAttempts`); `Retry-After` says the seconds until that minute
ends. The secret is not compared, so the right one waits too. Answered
before any route, not listed per operation.

### problem-conflict
A commissioning window is already open, or commissioning is blocked; on
a route under `/controller/nodes/{id}` (0.10.0), the controller's client
refuses the call itself — an ICD operation it does not allow, the node
disabled, or a fabric operation in progress. Also a value someone else
changed since it was read: a write with `data_version` (0.30.0), or a
selection update with `seen` (0.31.0), whose `items` carry the present state.

### problem-icd_multi_admin
`POST /controller/nodes/{id}/icd/register`: other administrators of the
node may not support LIT and the request did not set `allow_multi_admin`
(409, 0.12.0); a second request with it registers. Before 0.12.0 this
refusal was `conflict`, like the client's own refusals above. The port's
error is `fabricui.ErrICDMultiAdmin`, which wraps `fabricui.ErrConflict`.

### problem-not_found
No such route under the API prefix, or no such resource on the route (a
node key, an endpoint, a fabric index, a commissioned node).

### problem-service_unready
A dependency is not wired, or the node is not ready for the action.

### problem-node_pending
503 on a node route while the node is pending (0.23.0): the host has not
started it yet. `detail` is the host's reason, or "the host has not
started the node yet" when it names none; the routes that answer it are
an administrator's. `GET /node/status` says the same in `state`,
`pending_reason` and `pending_since`. The report routes
answer it only when the host set no report source for the node (0.26.0).

### problem-internal
The node or the provider failed; the log has the cause.

### problem-payload_too_large
The request body exceeds 1 MiB.

### problem-node_error
The interaction with a controller's node failed (502); `detail` is the
node's answer.

### problem-node_limit
`POST /nodes`: the host serves no further node (409, 0.6.0); `detail` is
the host's text.

### problem-node_is_default
`PUT /nodes/{node}/label` or `DELETE /nodes/{node}` on a node that is the
host's configuration rather than registry state (409, 0.6.0).

### problem-terms_required
`POST /controller/commission`: the device requires an accepted version of
its terms and conditions and the request sent no acknowledgement, or one
below that version (409, 0.8.0). go-fabric ends such a commissioning after
its information step, before ArmFailSafe and AddNOC
(`commissioner.TermsRequiredError`), so the device stays commissionable.
Besides the problem's members it carries `version` (the device's
TCMinRequiredVersion), `acknowledgements` (always `null`: no device
attribute names the bits — the terms the user accepts set them) and
`deadline` (the device's TCUpdateDeadline in Matter epoch seconds, from
2000-01-01T00:00:00Z; `null` when the attribute is null). A second request
with `terms_and_conditions` of that version or later commissions the
device. The port's error is `*fabricui.ErrTermsRequired`.

### problem-link_plan_changed
`POST /controller/links`: the plan made now is not the one `plan` names, or
a device's list changed since (409, 0.28.0); plan again and show it. `POST
/controller/links/remove`: a list changed while the removal ran — with
`link_outcome.binding` `written` after the Bindings went; the same request
finishes it.

### problem-link_acl_full
The target `node_id_hex` has no room for the grant (409, 0.28.0): the plan
needs `needed` access-control entries, the node allows the fabric `limit`.

### problem-link_limits_unknown
The target does not report how many access-control entries it allows (409,
0.28.0). No number is assumed.

### problem-link_not_bindable
The source endpoint has no Binding list (409, 0.28.0).

### problem-link_not_read
A node does not report a list the operation rests on, asked for it too (409,
0.28.0).

### problem-link_grant_needed
`POST /controller/links/remove`: a Binding rests on a grant named in
`grants` (409, 0.28.0); remove that link instead.

### problem-link_binding_full
The source has no room for the Bindings (409, 0.28.0). A device does not
report the room, so this is known only from the write.

### problem-node_asleep
The device sleeps between its check-ins and did not wake in the time the
request waits (502, 0.31.0). Nothing was sent to it, unless it woke and fell
asleep again before it had answered: `detail` says so then, and `sent` of an
operation is true. `node_id_hex` names it,
`next_check_in` says when it should report awake, when that is known. See
[A device that sleeps](#a-device-that-sleeps-v0310).

### problem-wake_cancelled
`cancelWakeOperation` ended the request while it waited for a sleeping device;
nothing was sent (409, 0.31.0).

### problem-wake_unattended
The client that asked for a commissioning window had left when the device woke,
so the window's codes would have reached nobody (409, 0.31.0). Nothing was
sent. The one that asked does not read this; the operation has it.

### problem-wake_node_gone
The node was being removed here, or its check-in registration ended, while the
request waited for it (409, 0.31.0). Nothing was sent, also where the removal
then failed.

### problem-wake_node_busy
Another request waits for the device (409, 0.31.0); nothing was started.
`wake_operation` is its id. Wait until it has ended, or cancel it.

### problem-wake_too_many_operations
16 requests wait for devices (409, 0.31.0); nothing was started.

### problem-commissioning_unconfirmed
The device took the last step of its commissioning and its answer did not
arrive (502, 0.31.0): it may be on this controller's fabric without a node
here. Commission it again; a device that refuses has to be reset.

### problem-commissioning_cancelled
`cancelCommissioning` ended the commissioning (409, 0.31.0).

### problem-commissioning_too_many_operations
4 commissionings run already (409, 0.31.0); nothing was started.

### problem-already_commissioned
The device is a node of this controller already (409, 0.31.0).

### problem-already_on_fabric
The device holds this controller's fabric already (409, 0.31.0). It may be a
node of the list; only when it is not, it needs a factory reset. The device
said so itself (FabricConflict, `controller/commissioner/flow.go:730-731` at
v0.52.0), and a listed node that advertises under another instance id is not
recognised before (`controller/client/addresses.go:131-155`).

### problem-link_cancelled
`cancelLinkOperation` ended the operation (409, 0.28.0).

### problem-link_node_asleep
A sleeping node did not wake within `wait_seconds` (502, 0.28.0).

### problem-link_failed
Any other failure of an operation that had begun (502, 0.28.0); `detail` is
the cause. See [Links](#links-v0280) for `link_outcome`.

### problem-link_too_many_operations
16 link operations run already (409, 0.28.0); nothing was started. Wait until
one has ended.

### problem-not_implemented
The host does not serve the route (501): `GET /controller/topology`
from a host without a topology service, and `POST
/node/maintenance/erase` from a host that wires no `Erase` (0.7.0), and
`GET /controller/diagnostics`, `/controller/mdns` and `/controller/events`
from a source that serves no diagnostics (0.9.0), and `GET
/controller/inventory` and `PUT`/`DELETE
/controller/nodes/{id}/onboarding-code` from a host that does not serve
the onboarding inventory or has no admin check (0.13.0), and the
`/controller/links` routes from a source without links (0.28.0). Its detail is a
fixed sentence, never an error's text.

### problem-onboarding_code_invalid
`PUT /controller/nodes/{id}/onboarding-code`: the text is no onboarding
code — neither a QR code (`MT:…`) nor a manual pairing code, or one whose
checksum or passcode is invalid (400, 0.13.0). `detail` is the reason as
go-fabric's decoder words it (English; it names the rule, never the
passcode). A malformed body or an empty `code` is `bad_request`. The
port's error is `*fabricui.OnboardingInvalid`.

### problem-onboarding_code_mismatch
`PUT /controller/nodes/{id}/onboarding-code`: the code is readable and
names another device; nothing was stored (409, 0.13.0). Besides the
problem's members it carries `field` (`vendor`, `product` or
`discriminator`, the first identity field that differs), `code_value`
(the code's value of it) and `node_value` (the node's: its vendor or
product id, or the discriminator it advertised). For the discriminator of
a manual pairing code both values are its 4-bit form, as compared. None
of them is a secret. `detail` is the handler's English sentence from the
three, not go-fabric's text. The port's error is
`*fabricui.OnboardingMismatch` (go-fabric `client.OnboardingMismatchError`).

## Versioning

The Go module and the npm package share one version. A minor version adds
paths, methods, responses, fields and optional request fields, and may add
a value to a response field's enum — a client tolerates a value it does
not know, as the shipped page does (0.11.0 adds `window_kind`
`administrator_basic`); it never removes or renames one and never makes an
optional request field required.
A patch may add the optional field or event field a fix needs to state
its behaviour; it adds no route and no problem code.
`contract/previous/openapi.yaml` is the contract of the newest release
tag, byte for byte, and the contract guard (`make contract-check`, CI job
`contract`) fails on a removal against it, on a response field that stops
being required, on a changed type, and on a request parameter or field
that gets narrower (pattern, maximum, minimum, length, enum). A break a
release makes on purpose is listed, in the guard's own sentence, in the
contract's `info.x-accepted-breaks` and named in this file; an entry the
guard no longer reports fails as well. The guard also fails on a schema a response is decoded
through that sets `additionalProperties: false` — a generated client turns
it into a strict model, and the next added field, a minor here, breaks
every installed client (issue #27); only a request body, which the handler
decodes and whose unknown fields it rejects, may be closed. Its tests check
every fixture's response against the route's schema, so a field an encoder
writes and the contract does not name fails there. An operation marked
`x-status: planned` promises no answer: when it is served its placeholder responses may go, its path and
method may not. The first contract change after a release copies that
release's contract to `contract/previous/` (`git show
<tag>:contract/openapi.yaml`) and empties `info.x-accepted-breaks`; the
guard fails while `previous/` is not the newest tag's contract and the
contract has moved past it.

Contract 0.7.0 is additive over 0.6.0, which
`contract/previous/` holds as release 0.6.1 shipped it: two admin routes
per node (`mdns/reannounce`, `maintenance/erase`), three status fields,
the sessions' `parameters`, three node stream events,
`CommissionRequest.terms_and_conditions` and the controller events'
`step` and `update_*` fields. No problem code is new.

Contract 0.7.1 is additive over 0.7.0, which
`contract/previous/` holds as release 0.7.0 shipped it:
`ControllerEvent.ble`, `Credential.default`, two descriptions
(`ControllerCapabilities.ble`, `CommissionRequest.network_only`). No
problem code is new.

Contract 0.8.0 is additive over 0.7.1, which
`contract/previous/` holds as release 0.7.1 shipped it: the problem code
`terms_required` (409 on `POST /controller/commission`) with its
`version`, `acknowledgements` and `deadline` members on `Problem`, the
`commissioning_progress` failure kind `terms_required`, `Status.counters`
with the `Counter` schema, and the topology node kind `border_router`.

Contract 0.8.1 is additive over 0.8.0, which
`contract/previous/` holds as release 0.8.0 shipped it:
`NodeRecord.operational_host`, the operational SRV target that owned the
node's address when it was last reached (go-fabric 0.20.0's
`client.Record.OperationalHost`), absent when unknown or stored before
go-fabric 0.20.0, and not `hostname`, the commissionable advertisement's
host. No problem code is new.

Contract 0.9.0 (issue #60) is additive over 0.8.1, which
`contract/previous/` holds as release 0.8.1 shipped it: three controller
routes (`/controller/diagnostics`, `/controller/mdns`,
`/controller/events`) with the schemas `ControllerDiagnostics`,
`ControllerPeer` and `ControllerMdns`, the stream event
`controller_diagnostic_event`, the required
`ControllerCapabilities.diagnostics`, the optional `Session` fields
`created_at`, `resumed`, `transport` and `peer_lost`, and the
`DiagnosticEvent` kinds `reachability`, `icd`, `ota` and `camera`. No
problem code is new.

Contract 0.10.0 is over 0.9.0, which
`contract/previous/` holds as release 0.9.2 shipped it. Three breaks
are made on purpose and listed in `info.x-accepted-breaks`:
`Status.fabric_count` is optional (absent when the fabric read
failed), the `NodeID` path parameter takes 1 to 16 hex digits only,
and the `EndpointNumber` path parameter ends at 65534. One more the
guard does not see, a deliberate break for a client without admin
rights: 43 reading operations and the controller and log
streams are `x-admin` now. A client without admin rights keeps
`GET /node/status`, `/nodes/{node}/status`, `/nodes`,
`/operation/info`, `/operation/log/level`, `/controller/status` and
the node stream, which then carries `nodes_changed`, `window_opened`
and `window_closed` only; its status has no `config.store` and every
warning's `message` is empty. An admin request carries the admin
headers on every route, the streams included, so a client reads them
through `fetch`. Every request body is strict and JSON. New: the
statuses 405, 413, 415 and the stream's 503 with `Retry-After`; the
problem codes `method_not_allowed`, `too_many_streams`,
`unsupported_media_type`, `host_not_allowed` and `origin_not_allowed`;
the fields `Status.window_remaining_seconds`,
`Pairing.window_remaining_seconds` and `window_match`,
`EventRecord.number_str` with the query `since_str`,
`Applied.reassembled`, `ControllerStatus.admin`,
`ControllerNodeSummary.auto_subscribe`, `commissioning_id` on
`CommissionRequest` and every `commissioning_progress`,
`EndpointBindings.status`, the write bodies `AclWriteRequest`,
`AclEntryWrite` and `EndpointBindingsWrite`, and the value `unknown` of
`AclEntry.privilege` and `auth_mode`. The numeric twins of the 64-bit
ids and `EventRecord.number` are deprecated.

Contract 0.11.0 is additive over 0.10.0, which
`contract/previous/` holds as release 0.10.0 shipped it; no break is
accepted. `POST /controller/updates/check` answers the updates found when
a node's check fails, with that node in the optional
`AvailableUpdateList.errors` (`UpdateCheckError`), instead of failing the
whole check. `DELETE /controller/nodes/{id}/fabrics/{index}` answers 404
for an index the node does not hold. On the controller routes a request
go-fabric refuses before sending it (too large for one message, malformed)
is 400, and 502 stays the node's failure. `CommissionRequest.timeout_seconds`
states what its absence means on both paths: a discovered device's
commissioning is bounded at 600 s, a code keeps go-fabric's one-minute
search bound. `POST /node/pairing/window/close` says that a node without
a fabric has its own window open again after the close of a window on
fresh credentials. `Status.window_kind`
gains `administrator_basic`: an administrator's basic window
(OpenBasicCommissioningWindow, on the node's own passcode), which
go-fabric 0.22 reported as `enhanced` and 0.10.0 on go-fabric 0.23.0 sent
as `administrator-basic`, outside its own enum. The response integers
that range over 32 bits unsigned or wider are `format: int64` and
`UpdateConsentRequest.target_software_version` is `x-go-type: int64`, so a
generated server holds them in 64 bits on a 32-bit platform; the wire is
unchanged. No problem code is new.

Contract 0.12.0 is additive over 0.11.0, which
`contract/previous/` holds as release 0.11.0 shipped it; no break is
accepted. The problem code `icd_multi_admin` (409 on
`POST /controller/nodes/{id}/icd/register`) tells the multi-admin refusal
from the client's own refusals, which stay `conflict`; a client that asks
the user before resending with `allow_multi_admin` asks on that code only.
`Status.window_kind` gains `other`: an open window of a kind the contract
does not name, which a later go-fabric may add (before, such a kind
reached the wire as go-fabric's own text). The `value` query parameter of
`GET /controller/discovery` is `x-go-type: int64`, so a generated server
on a 32-bit platform takes a device type of 2^31 or more; the wire is
unchanged. `EventRecord.epoch_ms` is absent also for a node's epoch
timestamp above the int64 range. A host's own `ControllerSource` that
returns `fabricui.ErrNotImplemented` or `ErrNotRead` gets 501 or 503 only
where the contract declares them (`NetworkTopology`,
`ControllerNode.ClusterDetail`); from any other method they are 500,
which every controller operation now declares (a shared 500 response;
29 of the 40 declared none before). Without
`CommissionRequest.timeout_seconds`, a `code`'s commissioning of the found
device is now bounded at 600 s, after go-fabric's one-minute search (go-fabric v0.24.0's
`PairOptions.CommissionTimeout`); the description says so,
the shape is unchanged. A discovered device's commissioning now records
its pairing in `GET /controller/events`, as a code's does. The 204 of
`POST /controller/updates/consent` says that go-fabric v0.24.0 keeps no
consent that would not raise the version it knows the node to run; the route still answers 204 for it. A node removed between
the route's lookup and the consent is 404, as an unknown node is.

Contract 0.13.0 (issue #68) is additive over 0.12.0, which
`contract/previous/` holds as release 0.12.0 shipped it; no break is
accepted. Three admin routes serve the onboarding inventory —
`GET /controller/inventory` and `PUT`/`DELETE
/controller/nodes/{id}/onboarding-code` — with the schemas
`OnboardingInventory`, `OnboardingInventoryEntry`, `OnboardingSource`,
`OnboardingChecks` and `OnboardingCodeRequest` (section "Onboarding
inventory"). New: the problem codes `onboarding_code_invalid` (400) and
`onboarding_code_mismatch` (409) with the `Problem` members `field`,
`code_value` and `node_value`, the required
`ControllerCapabilities.onboarding_codes` and the optional
`ControllerNodeSummary.has_onboarding_code`.

Contract 0.14.0 (the move to `thingfabric.dev`) changes no
route, field, status or code; `contract/previous/` holds release 0.13.0.
Every problem's `type` URI moves to the base
`https://thingfabric.dev/go-fabric-ui/problems#problem-`, the anchor
names unchanged. That is a break for a client that compares `type` as
a string (the contract guard does not see it: the schema says
`string`); the shipped page and the generated client match on `code`.
The Go module is `thingfabric.dev/go-fabric-ui` and the npm package
`@thingfabric/fabric-ui` from this version on.

Contract 0.16.0 (issue #85) is additive over
0.15.0, which `contract/previous/` holds as release 0.15.0 shipped it; no
break is accepted. `POST /controller/nodes/{id}/ping` declares 409
`conflict` and 502 `node_error`, as every other acting route under
`/controller/nodes/{id}` does; the go-fabric adapter's ping answers 502
when the request's deadline ends it. Every other controller operation
answers a source's error with its status only where it declares that
status, 500 with the cause in the log elsewhere (below, "A source's
error kinds").

Contract 0.18.0 (issue #102) is additive over 0.17.0, which
`contract/previous/` holds as release 0.17.0 shipped it; no break is
accepted. `Status.admin_secret` and `ControllerStatus.admin_secret`:
true where the host supplies an admin secret (`Options.AdminSecret`),
which `X-Fabric-UI-Token` then carries and no answer does — `csrf_token`
is absent and `admin` reports the request's verdict, as in host mode.
With the secret, `host_secrets` and the onboarding inventory
(`capabilities.onboarding_codes`) are served to the request that carries
it, as in host mode, and a source that sent 5 wrong secrets within a
minute gets 429 `too_many_attempts` with `Retry-After` (the problem code
and the `TooManyAttempts` response are new, at handler level). Without
the option nothing changes. Fixtures `node-status.200-admin-secret` and
`controller-status.200-admin-secret`.

Contract 0.19.0 (issues #107, #108) is additive over 0.18.0, which
`contract/previous/` holds as release 0.18.2 shipped it; no break is
accepted. `ControllerNodeSummary.software_version`: the node's software
version as its Basic Information names it, absent when unknown.
`capabilities.update_images` and the admin route
`GET /controller/updates/images` (`listUpdateImages`): the images the
OTA provider has stored (`StoredImageList`, `StoredImage`), by vendor,
product, then version descending; read-only — no route stores or
removes an image. False: the route answers `501 not_implemented`
without asking the source. Fixtures `controller-updates-images.200`,
`.403` and `.501`.

Contract 0.20.0 (issue #108) is additive over 0.19.0, which
`contract/previous/` holds as release 0.19.0 shipped it; no break is
accepted. The controller stream's `update` event has the kind
`transfer_progress` (go-fabric v0.36.0's
`softwareupdate.UpdateTransferProgress`, go-fabric#714). Its
`update_transferred` is the bytes the node has transferred, and
`update_length` the image's length, absent while unknown. They are the
values the queue entry's `transferred` and `length` carry. The event
comes at most once a second per update, its last value always before
`applying`, and a retry counts from 0 again. A client moves the queue
entry with it and does not reload the queue.

Contract 0.21.0 (issue #115) is additive over 0.20.0, which
`contract/previous/` holds as release 0.20.0 shipped it; no break is
accepted. `GET /controller/updates` answers `available_updates`
(`FoundUpdate`): the update the controller's checks found per node, by
node id — its vendor, product, `software_version` and
`software_version_string`, the `node_software_version` the node ran when
it was found, `checked_at`, and `check_failed_at` and `check_error` for a
later failed check of the node's product (absent while none failed). The
controller keeps the list across a restart (go-fabric v0.37.0's
`SoftwareUpdates.AvailableUpdates`, go-fabric#733); a client shows it on
open and keeps no check answer of its own. `POST /controller/updates/check`
stays the trigger: its answer is unchanged, and a client reads
`GET /controller/updates` after it. The stream's `update` event has the
kind `withdrawn`, with the withdrawn version in `update_version`: the node
runs that version or a higher one, or another vendor or product, or a
successful check found none. A client reloads the queue on it, as on
every kind but `transfer_progress`. The fixture
`controller-updates.200` carries two found updates, one with a failed
later check. The rename of a node needs no route: the pages write
BasicInformation.NodeLabel (endpoint 0, cluster `0x0028`, attribute
`0x0005`) through `PUT /controller/nodes/{id}/attributes`.

Contract 0.22.0 (issue #120) is additive over 0.21.0, which
`contract/previous/` holds as release 0.21.0 shipped it; no break is
accepted. `NodeEndpoint` and `EndpointDetail` carry `serial_number`,
`node_label`, `product_name` and `unique_id`: the endpoint's
BridgedDeviceBasicInformation SerialNumber, NodeLabel, ProductName and
UniqueID, each absent where the endpoint does not serve the cluster or
the value is empty. Both families fill them on `EndpointDetail`.
`ControllerNodeSummary` carries `serial_number`, the root
BasicInformation SerialNumber, wherever it appears, and `bridged_devices`
only in `GET /controller/nodes`: a `BridgedDeviceSummary` (`endpoint`,
`serial_number`, `node_label`) per endpoint that serves
BridgedDeviceBasicInformation, in endpoint order, absent when there is
none; the node detail leaves it out, since its `endpoints` carry the
same. A client searches them to find a bridge by a bridged device's
serial number or label. The node id stays hex only (`node_id_hex`); a
client that shows it in decimal derives that with a 64-bit integer type.
The fixtures `controller-node.200-bridge` and
`controller-node-endpoint.200-bridged` cover a bridge's endpoints with
and without the cluster.

Contract 0.22.0 (issue #119, go-fabric v0.38.0) is over 0.21.0, which
`contract/previous/` held as release 0.21.0 shipped it, and made the five
breaks its `info.x-accepted-breaks` listed, one in substance: go-fabric's surface report no longer has a text form, so the parts that were text are objects.
`level_origin`, in `SurfaceReport` and in the status's `surface`, is a
`SurfaceLevelOrigin` (`kind` `pin`, `explicit` or `profile`, and
`profiles` for the last); a decision's `reason` is a `SurfaceReason`
(`code`, `detail`, `overruled`; `{}` for a silent keep); an element
change's `before` and `after` are a `SurfaceState` (`present`,
`revisions`, `positions`, `list`). A client branches on the codes and
renders the text itself; the pages do so through the catalogues
(`node.surface.reason.*`, `node.surface.state.*`). The enums of
`code`, `overruled`, `kind` and `list` may gain a value in a minor.

The contract after 0.22.0 (issue #124, unreleased) is additive over
0.22.0, which `contract/previous/` holds as release 0.22.0 shipped it: a
pending node. `Status` and `NodeSummary` carry the required `state`
(`NodeState`: `disabled`, `pending`, `running`) and the optional
`pending_reason` and `pending_since`; the problem code `node_pending`
(503 on the node routes while the node is pending) is new. The fixtures
`node-status.200-pending`, `node-fabrics.503-pending` and
`nodes.200-pending` cover a pending default node, a pending registry
node beside a running one, and a node route's answer.

Contract 0.24.0 (go-fabric v0.41.0) is additive
over 0.23.0, which `contract/previous/` holds as release 0.23.0 shipped
it: the diagnostic reports of both families (nine routes, the stream
event `diagnostic_report`), `Problem.report_id`,
`ControllerEvent.report_id`, `issue_url` on both statuses and the
optional `ControllerCapabilities.diagnostic_reports`. No problem code is
new. See [Diagnostic reports](#diagnostic-reports-v0240).

Contract 0.25.0 is additive over 0.24.0, which `contract/previous/`
holds as release 0.25.0 shipped it: `DiagnoseRequest.kind` is the
pattern `^[a-z][a-z0-9-]{0,31}$` instead of go-fabric's enum (every value
of the old enum matches it, so the guard reads it as wider), and
`DiagnosticReportList.diagnose_kinds` names the host's own kinds a report
source cuts on demand. A kind neither go-fabric's nor declared is still
400. No route, fixture shape or problem code is removed; the fixture
`node-diagnostic-reports.200-host-kinds` is new.

Contract 0.26.0 is additive over 0.25.0: `ReportSection.ref`, the host's
own report a section refers to; the optional `Status.pending_report`,
the report that explains a pending node's state; and the three node
report routes serve the host's report source while the node is pending
(issue #139), where 0.25.0 answered `503 node_pending`. No route, fixture shape or problem code is removed; the
fixture `node-diagnostic-reports.200-pending` is new.

Contract 0.27.0 is additive over 0.26.0, which `contract/previous/` held
as release 0.30.0 shipped it: the optional
`ControllerNodeSummary.decommission_unfinished` and
`OnboardingInventoryEntry.decommission_unfinished`, and the routes
`POST /controller/nodes/{id}/forget` and `/keep`. No route, fixture shape
or problem code is removed; the fixtures
`controller-nodes.200-decommission-unfinished`,
`controller-node-forget.204`, `.409`, `controller-node-keep.204` and
`.409` are new.

Contract 0.28.0 is additive over 0.27.0, which `contract/previous/` holds
as release 0.31.0 shipped it: the `/controller/links` routes with the
stream event `link_progress`, eleven `link_*` problem codes and the `Problem`
members `node_id_hex`, `needed`, `limit` and `link_outcome`;
`ControllerCapabilities.links`, `ControllerNodeSummary.link_source`,
`NodeEndpoint.client_clusters`; `Credential.dataset`, and 200 with
`CredentialStored` for a stored Thread dataset. A client that takes any 2xx of
`PUT /controller/credentials` as stored notices nothing; one that compares
with 204 has to take 200 too. See [Links](#links-v0280).

Contract 0.30.0 is additive over 0.29.0, which `contract/previous/` holds as
release 0.36.0 shipped it: the optional `data_version` of `AclEntryList` and
`EndpointBindings`, and of the write bodies `AclWriteRequest` and
`EndpointBindingsWrite`, which makes the write conditional; the optional query
parameter `specification_version` of `GET /controller/model/clusters/{cluster_hex}`;
`version` and `version_state` in `SurfaceReport`, and the reason codes
`absent-at-version` and `withheld-at-version`. No route and no
problem code is new. Four answers change for some requests: a request body
without a required member is 400 ([Requests](#requests-0100)); a pending
node's `pending_reason` and `pending_report` go to requests with admin rights
only ([Admin rights](#admin-rights)); the stream of a client that falls behind
ends ([Identifiers, secrets, events](#identifiers-secrets-events)); and the
factory reset also closes a window that is not the node's own.

Contract 0.31.0 is additive over 0.30.0, which `contract/previous/` holds as
release 0.37.0 shipped it. New are `ui_version` on both statuses;
`Update.seen`, `ItemList.conditional` and the 409 of the selection routes;
`applied`, `reassembled` and `Status.reassemble_failed`; the routes
`/controller/commission/operations…`, `/controller/wake/operations…`,
`GET /controller/links/operations`, `POST /controller/updates/consent/withdraw`
and `POST /stream/alive`; `confirm` of `forgetNode`;
`data_version` of a targeted read and write; `wake_operation`, `asleep` and
`next_check_in`; the events `wake_progress` and `stream_check`; `queued_at` and `failures` of the update queue, and the update
kind `status`; eleven problem codes; and `x-events`. `ui_version` is the version
of this module, not the host's, and comes without admin rights too: a page that
stayed open through an update finds by it that it is old.

Request bodies are strict, so a client sends a member of 0.31.0 only to a
server that showed it knows it. These answers change without a new member in
the request:

- A change for a device that sleeps is refused at once with 502 `node_asleep`,
  and a read after 15 s. Both waited for the next check-in before
  ([A device that sleeps](#a-device-that-sleeps-v0310)).
- A commissioning and an update check run on when their request ends.
- The server's stop answers 503 `service_unready` on every write that did not
  end within four seconds.
- A second deletion, or a rename of a node that is gone, is 404 on the node
  registry instead of 500.
- At the limit of event streams an old one gives way.

## Controller routes (v0.2.0)

Served only when the host passes `Options.Controller`; without it every
`/controller/*` path answers `404 not_found`, which is how the shell hides
the family. `{id}` is the node id as hex (`node_id_hex`; case and leading
zeros free). The handlers' router, path and query binding, request bodies
and response types are generated from the contract (`internal/api`,
`make generate`, guarded by `make generate-check`); the handler bodies are
hand-written.

| Route | Method | Admin | Answers |
| --- | --- | --- | --- |
| `/controller/status` | GET | – | 200, 403, 500 |
| `/controller/nodes` | GET | yes | 200, 403, 500 |
| `/controller/nodes/{id}` | GET | yes | 200, 400, 403, 404, 500 |
| `/controller/nodes/{id}/endpoints/{ep}` | GET | yes | 200, 400, 403, 404, 500 — served from 0.4.0 |
| `/controller/nodes/{id}/endpoints/{ep}/clusters/{cluster_hex}` | GET | yes | 200, 400, 403, 404, 500, 503 — served from 0.4.0 |
| `/controller/model/clusters/{cluster_hex}` | GET | yes | 200, 400, 403, 404, 500 — served from 0.29.0 |
| `/controller/nodes/{id}/events` | GET | yes | 200, 400, 403, 404, 500 — served from 0.4.1 |
| `/controller/nodes/{id}` | DELETE | yes | 204, 400, 403, 404, 409, 500, 502, 503 (0.31.0) |
| `/controller/nodes/{id}/forget`, `/keep` | POST | yes | 204, 400, 403, 404, 409, 413 and 415 (`forget`, 0.31.0), 500, 503 (0.31.0) — served from 0.27.0 |
| `/controller/nodes/{id}/interview` | POST | yes | 204, 400, 403, 404, 409, 500, 502 |
| `/controller/nodes/{id}/ping` | POST | yes | 200, 400, 403, 404, 409 (0.16.0), 500, 502 (0.16.0) — served from 0.5.0 |
| `/controller/nodes/{id}/enable`, `/disable` | POST | yes | 204, 400, 403, 404, 409, 500, 502 |
| `/controller/nodes/{id}/auto-subscribe` | POST | yes | 204, 400, 403, 404, 409, 413, 415, 500, 502 |
| `/controller/nodes/{id}/window` | POST | yes | 200, 400, 403, 404, 409, 413, 415, 500, 502 |
| `/controller/nodes/{id}/window/close` | POST | yes | 204, 400, 403, 404, 409, 500, 502 |
| `/controller/nodes/{id}/attributes` | POST | yes | 200, 400, 403, 404, 409, 413, 415, 500, 502 |
| `/controller/nodes/{id}/attributes` | PUT | yes | 200, 400, 403, 404, 409, 413, 415, 500, 502 |
| `/controller/nodes/{id}/commands` | POST | yes | 200, 400, 403, 404, 409, 413, 415, 500, 502 |
| `/controller/nodes/{id}/acl` | GET / PUT | yes | 200, 400, 403, 404, 409, 413 and 415 (PUT), 500, 502 |
| `/controller/nodes/{id}/bindings` | GET / PUT | yes | 200, 400, 403, 404, 409, 413 and 415 (PUT), 500, 502 |
| `/controller/nodes/{id}/icd` | GET | yes | 200, 400, 403, 404, 500 |
| `/controller/nodes/{id}/icd/register`, `/unregister` | POST | yes | 200, 400, 403, 404, 409, 413, 415, 500, 502 |
| `/controller/nodes/{id}/fabrics` | GET | yes | 200, 400, 403, 404, 409, 500, 502 |
| `/controller/nodes/{id}/fabrics/{index}` | DELETE | yes | 204, 400, 403, 404, 409, 500, 502 |
| `/controller/commission` | POST | yes | 200, 400, 403, 404, 409 (0.8.0), 413, 415, 500, 502, 503 |
| `/controller/commission/operations` | GET | yes | 200, 403, 500 — served from 0.31.0 |
| `/controller/commission/operations/{operation}` | GET / DELETE | yes | 200 / 204, 400, 403, 404, 409 (DELETE), 500 — served from 0.31.0 |
| `/controller/wake/operations` | GET | yes | 200, 403, 500 — served from 0.31.0 |
| `/controller/wake/operations/{operation}` | GET / DELETE | yes | 200 / 204, 400, 403, 404, 409 (DELETE), 500 — served from 0.31.0 |
| `/controller/discovery` | GET | yes | 200, 400, 403, 500, 502 |
| `/controller/credentials` | GET | yes | 200, 403, 500, 503 |
| `/controller/credentials` | PUT / DELETE | yes | 200 (PUT of a Thread dataset, 0.28.0), 204, 400, 403, 404 (DELETE), 413 and 415 (PUT), 500, 503 |
| `/controller/links` | GET | yes | 200, 403, 500, 501 — served from 0.28.0, as the routes below |
| `/controller/links` | POST | yes | 200, 400, 403, 404, 409, 413, 415, 500, 501, 502, 503 |
| `/controller/links/endpoints` | GET | yes | 200, 403, 500, 501 |
| `/controller/links/plan`, `/remove` | POST | yes | 200, 400, 403, 404, 409, 413, 415, 500, 501, 502, 503 |
| `/controller/links/operations` | GET | yes | 200, 403, 500, 501 — served from 0.31.0 |
| `/controller/links/operations/{operation}` | GET / DELETE | yes | 200 / 204, 400, 403, 404, 500, 501 |
| `/controller/links/check` | POST | yes | 200, 400, 403, 404, 413, 415, 500, 501, 503 |
| `/controller/fabric/label` | PUT | yes | 204, 400, 403, 409 (0.15.0), 413, 415, 500, 503 (0.31.0) |
| `/controller/updates` | GET | yes | 200, 403, 500 |
| `/controller/updates/consent`, `/check` | POST | yes | 200/204, 400, 403, 404, 413 and 415 (`consent`), 500, 503; `check` answers 200 with `errors` for the nodes whose check failed (0.11.0) |
| `/controller/updates/consent/withdraw` | POST | yes | 204, 400, 403, 404, 413, 415, 500, 503 — served from 0.31.0 |
| `/controller/updates/images` | GET | yes | 200, 403, 500, 501 — served from 0.19.0; 501 `not_implemented` while `capabilities.update_images` is false |
| `/controller/topology` | GET | yes | 200, 400, 403, 500, 501, 502 — served from 0.3.1; 501 `not_implemented` from a host without a topology service |
| `/controller/diagnostics` | GET | yes | 200, 403, 500, 501 — served from 0.9.0 |
| `/controller/mdns` | GET | yes | 200, 403, 500, 501 — served from 0.9.0 |
| `/controller/events` | GET | yes | 200, 403, 500, 501 — served from 0.9.0 |
| `/controller/stream` | GET | yes | 200 (`text/event-stream`), 403, 500, 503 |

A source's error kinds (0.16.0): a host's
`ControllerSource`, `CredentialStore` or `SoftwareUpdateSource` error
answers the status of its kind (404 for the not-found kinds, 400
`ErrInvalidArgument`/`ErrInvalidCredential`, 409 `ErrConflict` and
`ErrICDMultiAdmin`, 502 `ErrNodeFailed` and `context.DeadlineExceeded`)
only on an operation that declares that status; any other kind is 500
with the cause in the log, as 501 and 503 are since 0.12.0.
Before 0.16.0 `getNodeEndpoint`, `getNodeCluster`, `pingNode`,
`discoverDevices`, `setFabricLabel`, `getControllerTopology`,
`listCredentials`, `setCredential`, `removeCredential` and
`consentUpdate` could answer an undeclared 404, 409 or 502 for such an
error. `TestController_SourceKindsOnlyWhereDeclared` holds it.

Details the fixtures pin:

- **Reads are targeted**: `POST …/attributes` takes
  1 to 32 concrete paths (`endpoint`, `cluster_hex`, `attribute_hex`); no
  wildcard. A path the node refuses answers its status in the entry. A
  generic write and an invoke are admin routes; a refusal by the node is
  the `status` of a 200, not a problem. A read-only inventory from the
  controller's image is served by the endpoint and cluster routes (0.4.0):
  nothing is read from the node for them.
- **The inventory** (0.4.0): `GET …/endpoints/{ep}` answers an
  `EndpointDetail` — the Descriptor's DeviceTypeList in its order with
  each revision, its TagList (empty without one), the FixedLabel then
  UserLabel entries, its parts (the direct children on the image's tree),
  BridgedDeviceBasicInformation Reachable (true on an endpoint that does
  not serve it), the device type `conformance` verdict (`unknown`,
  `incomplete`, `clean`, `violated`, with the violations and the
  clusters not judged inside) and every server cluster as a
  `ClusterDetail` without values. `GET …/clusters/{cluster_hex}` answers
  that cluster with the values the image holds: revision,
  `feature_map_hex` with the features it sets (`code`, `title` where a
  definition names it, `bit`), `data_version`, the AttributeList with
  names and values, the accepted and generated commands and the
  EventList where the peer reports one, each named where the cluster has
  a generated definition. An endpoint or cluster the image lacks is 404;
  a cluster the ServerList names that the controller has not read yet,
  and any cluster while the controller has not read the endpoint's
  Descriptor, is 503 `service_unready`. A value that does not render is
  absent, not `null`. The page reloads both on the node's
  `node_updated`. `NodeEndpoint` carries `reachable` where the endpoint
  serves BridgedDeviceBasicInformation, and its `device_types` are the
  whole DeviceTypeList.
- **Values** are JSON by the generated cluster definitions, a struct
  keyed by field name (`{"fabricIndex": 1}`); cluster, attribute, command
  and device type ids travel as `0x`-prefixed hex.
- **The data model** (0.29.0): `GET /controller/model/clusters/{cluster_hex}`
  answers what the cluster's definition says, with the elements a host
  registered for a vendor: its attributes (`writable`, `write_privilege`,
  `timed`), the commands it accepts and generates (`privilege`, `timed`,
  `fields`) and the structs they name. A `ModelValue` has the `kind` of the
  value, its type's name, `nullable`, `secret`, a number's `min` and `max` in
  decimal, a length's `min_length` and `max_length`, the `constraint` as the
  model writes it, the default, and an enum's values or a bitmap's members.
  It is the same for every node of one Matter version, so a client keeps it by
  version: `specification_version` (0.30.0) is the node's
  `properties.specification_version`, and the definition is that of the nearest
  version go-fabric serves, of the oldest without the parameter. What a node
  serves is the cluster detail's lists. `mandatory` is false for a field that depends on
  a feature. 404 is a cluster no definition describes: ids and JSON are left.
- **Timed interactions** need no `timed_ms`: a write or an invoke the
  definition wants timed is sent timed. `timed_ms` is for an element without a
  definition, or for another time.
- **Secrets** (0.29.0): the model marks keys, passcodes and credentials
  `secret`, and a `ClusterAttribute` that is or holds one carries
  `secret: true`. The values are in the answers as before; the pages show none
  of them, type them hidden and drop them once they are sent.
- **Asking first**: the command and attribute pages ask before they send what
  the model wants administrator rights or a timed interaction for, and what it
  does not describe. The model is the only source; there is no list of ids.
- **Ping** (0.5.0): `POST …/ping` is a Matter read, one of the
  node's BasicInformation DataModelRevision (0x0028/0x0000) or an empty one
  per address, not an ICMP echo;
  go-fabric-server's `ping_node` measures a Matter read too. `{method:
  "matter-read", per_address, reachable, rtt_ms?, error?, addresses[]}`:
  where the node holds a session, go-fabric's `Node.PingAddress` sends an
  empty read to each address the record lists, and `per_address` is true;
  without a session or a known address one read of the attribute stands for
  every address, and `per_address` is false. A failed read is 200 with
  `reachable: false` and the reason, not an error.
- **ACL and bindings** are written as one list. A CASE subject naming the
  node itself is left out of an ACL write, and an entry left without
  subjects dropped; matterjs-server leaves the node's id out whatever the
  entry's auth mode. From 0.10.0 the write bodies are
  `AclWriteRequest` and `EndpointBindingsWrite`; a read answers
  `privilege` or `auth_mode` `unknown` for a value the node sends that
  the contract does not name, and lists an endpoint whose Binding read
  the node refused with its `status` and `bindings: []`. The page warns before a list that
  keeps no Administer entry for this controller that covers the node's
  access list (AccessControl on endpoint 0).
  From 0.30.0 a read carries `data_version`, the version of the list's cluster (per endpoint
  for the bindings), and a write that sends it back is done only while the
  cluster still has it: else 409 `conflict`, and the node's list is as the
  other writer left it. Without it the write replaces the list whatever
  it holds. The version is the whole cluster's, so a change of another
  fabric's entries is a conflict too; read again and write.
  The pages send the version of their own read. On a conflict they read the
  list again and say so: the ACL page puts the edit onto the new list,
  marked as not saved; the bindings page keeps what was typed.
  From 0.31.0 the targeted read (`POST …/attributes`) carries `data_version` on
  each value, and the targeted write (`PUT …/attributes`) takes it the same way.
- **Our fabric** is removed with `DELETE /controller/nodes/{id}`;
  `DELETE …/fabrics/{index}` with our index is 400, and with an index the
  node does not hold (NOCResponse InvalidFabricIndex) 404 (0.11.0).
- **Refused before sending** (0.11.0): a request go-fabric refuses before
  it reaches the node — too large for one message where it must fit (a
  timed write), or malformed — is 400 `bad_request`; 502 `node_error`
  stays the node's or the network's failure.
- **Updates** (0.11.0): `POST /controller/updates/check` answers the
  updates found and, in `errors` (`UpdateCheckError`: `node_id_hex`,
  `error`), every node whose check failed; such a node is not in
  `updates`. A check that fails as a whole is 500. go-fabric (v0.24.0)
  names in its error each product whose check failed, with the product's
  nodes and the cause; the adapter gives that cause to every node of the
  product and asks no node again (0.12.0), so the check ends with one
  `check_finished` event. In 0.11.0 the adapter asked one node per product
  again, each such check with its own `check_finished`.
  From 0.31.0 a check runs to its end whoever leaves, 15 minutes at most (then
  500, and nothing is known of the updates: check again), and
  one at a time: a second request while it runs answers with its outcome.
  `POST …/consent/withdraw` takes the consent to one version back and cancels
  the update, unless the node applies it already; 204 also when no consent
  stood. In `GET /controller/updates` a queued update carries `queued_at`, and
  `failures` lists the last failure of each node. Both are what this process
  saw: a restart forgets them. A withdrawn update is no failure. A later
  consent, a success or the node's removal drops the entry. The update kind
  `status` says only that the queue has something new.
- **Commissioning**: `{code}` or `{discovered, passcode}`, not both; a
  passcode the specification excludes is 400 (0.10.0). The optional
  `commissioning_id` (0.10.0) is echoed on every
  `commissioning_progress` of the commissioning; without it the server
  draws one. A
  code that does not parse is 400, no device answering is 404, a node
  that fails (PASE, attestation) is 502 with the node's error as detail.
  `timeout_seconds` (1–600) bounds the whole commissioning; without it
  (0.11.0) a discovered device's commissioning is bounded at 600 s. For a
  code the search for the device has its own bound, the host's
  `PairOptions.SearchTimeout`, else go-fabric's 3 minutes
  (`controller/controller.go:96-109`, `controller/pair_race.go:47-50` at
  v0.52.0), and the commissioning of a found device is bounded at 600 s after it
  (0.12.0, go-fabric's `PairOptions.CommissionTimeout`; before, this route
  set no bound there). None of these bounds ends a commissioning once
  CommissioningComplete is started: go-fabric (v0.29.0 on) lets a context
  end a commissioning only until CommissioningComplete is started; from
  there each exchange's response timeout bounds it
  (`controller/commissioner/flow.go:393-406`,
  `controller/controller.go:1551-1570` at v0.52.0).
  From 0.31.0 a commissioning is an operation that its request does not end.
  `GET …/commission/operations` lists those that run and the last ends (32,
  each for 15 minutes, not across a restart), and `/{commissioning_id}` one of
  them, each with its last event; `seq` tells an older answer from a newer
  event. `DELETE` cancels one while `cancellable` says so: once
  CommissioningComplete is started the device is or is not on the fabric, and
  the cancel is 409. At most 4 run at once. A node that was commissioned but
  not stored here, for one, is answered 200 with `warnings`.
  `terms_and_conditions` `{version, acknowledgements}` (0.7.0, each
  0–65535, else 400) is the Terms and Conditions acknowledgement the
  commissioning sends with SetTCAcknowledgements, chip-tool's
  `--tc-acknowledgements-version` and `--tc-acknowledgements`; a device
  that requires terms fails the commissioning without it, or with a
  version below its own, with 409 `terms_required` (0.8.0; until 0.7.1 a
  502 at CommissioningComplete). The Commission page then opens the
  acknowledgement block with the device's version filled in, the
  acknowledgements field focused and the deadline as a date when the
  device names one, and its button sends the same commissioning again
  with the acknowledgement; the code or passcode is held for that one
  retry only. Bluetooth LE (0.7.1):
  a commissioning from a code searches over the host's central only when
  the code allows BLE (a manual code, or a QR code with the BLE bit),
  `network_only` is off and the request names a stored credential with
  `wifi_id` or `thread_id` — a device on BLE has no network yet, and no
  credential named means none, never the host's default. Otherwise it runs
  over the IP network and says why: the stream's `ble` reason is the first
  of `no_central`, `network_only`, `code_without_ble`, `no_network` that
  holds, and the go-fabric adapter logs `fabricui.pair.ble_skipped` with
  it when a central is not used. A commissioning of a discovered device
  carries no decision.
- **Credentials**: `GET` answers kind, id and name (SSID or Thread network
  name), never a passphrase or a dataset; `default: true` (0.7.1) marks
  the host's default entry, which the Commission page preselects (else
  the only entry). From 0.28.0 a Thread entry may carry `dataset`, what
  the dataset says about its network without a secret: `channel`, `pan_id`
  and `ext_pan_id` as uppercase hex, `active_timestamp` (the 64-bit value
  in decimal, a string since it exceeds what a JSON number carries) and
  `active_timestamp_seconds`; of two datasets with one `ext_pan_id` the
  higher timestamp is the later. `damaged` stands alone: a field of a
  dataset that is not well formed could hold bytes of its key. `PUT` of a
  dataset answers 200 with an optional `warning`, the host's doubt about
  what it stored; a Wi-Fi credential stays 204.

## A client that no longer answers (v0.31.0)

A browser that vanished without closing its connection keeps its stream's
place until the kernel gives up on it, and nothing on the connection tells it
from a browser on a quiet node. So when a stream finds no place, the server
asks the clients of the streams with the same rights: each gets the event
`stream_check` with an id of its own, `{"id": …}`, and answers it once with the
same document at `POST /stream/alive`. That route needs no right and always
answers 204, so it tells nothing of an id; a body over 64 bytes is 413.

After 4 s the oldest of the streams whose clients did not answer end, as many
as streams were refused meanwhile and never more; of the streams without admin
rights one in a check. A stream whose client
answers stays, whatever its age. The refused stream is served at the time its
`Retry-After` names. The clients of a class are asked at most once in 30 s.

A client that does not know the event ignores it and counts as one that does
not answer: at the limit its stream can end, and it connects again.

## A device that sleeps (v0.31.0)

A device with a long idle time that this controller is registered with reports
awake every so often and hears nothing in between. The device decides
how often; the specification allows up to 18 hours
(`parity/schema.json:50411-50415` at v0.52.0). go-fabric holds a request for it
until then (`controller/client/icd.go:285-314` at v0.52.0), which would run a
command such as unlock long after the click. So a change is refused at once
with 502 `node_asleep`, and a read after 15 s. `asleep` on a node's summary, on
a ping and on its node of the topology (`state` `idle`) says that such a device
sleeps and missed no check-in, so that it does not answer is no failure. The
link operations keep their own `wait_seconds` and code.

A change waits for the device when the request says so, with an id of its own in
the query: `wake_operation`, 1 to 64 of A-Z, a-z, 0-9, `_` and `-`. It is then
an operation, also when the device is awake:

- It waits up to 900 s and is sent when the device reports awake. The device
  then has two minutes to answer, five for an interview. The request
  answers at the end, as it does without the id, and its end does not end the
  operation. A commissioning window is the exception: it is opened only while
  the client that asked is still there, since its codes go to no one else.
- `GET /controller/wake/operations` lists those that run and the last that
  ended (32, each for 15 minutes, not across a restart), `/{operation}` is one
  of them, and `wake_progress` reports the start, the send and the end. They
  name the request by its kind and the ids of its target. What it carries and
  what the device answered go to the request that asked, and are in none of
  them nor in the log. The reason of a 500 or 502 is in the log, on a line with
  the operation's id and its problem's `report_id`. `im_status` says whether the
  device accepted it.
- `DELETE /controller/wake/operations/{operation}` decides. 204: nothing was
  sent and nothing will be. 409: it is past the point where that can be
  promised, and the operation's end tells how it went. One lock has both the
  cancel and the decision to send, so there is no third case, and the answer
  stays the same when it is asked again. `sent` means that the device may have
  been asked, not that it has got the request or answered.
- An unregistration (`icd_unregister`, or the route without the id) that failed
  once it was sent may still happen: go-fabric holds it for the device's next
  check-in when the device fell asleep again, and the end of the request does
  not end that (`controller/client/icd.go:547`, `:567-574` and `:941` at
  v0.52.0).
- One request waits for a device at a time (409 `wake_node_busy` with the id of
  the one that waits), and 16 in all.
- Forgetting the node or its registration for check-ins, and decommissioning
  it, ends a wait for it with 409 `wake_node_gone`; nothing is sent. What was
  sent already is left to end.
- A server that stops ends the wait with 503; nothing is sent then, and nothing
  after the next start.
- `POST …/icd/unregister` with `force` does not reach the device, so there is
  nothing to wait for: with `wake_operation` it is 400.

`capabilities.wake_operations` says that a server takes the id. A 404 for an
operation whose request got no answer means that it is not known whether it was
sent.

## Controller diagnostics (v0.9.0)

The controller family's Diagnostics tab (issue #60) reads three routes
that mirror the node family's `/node/sessions`, `/node/mdns` and
`/node/events`, over go-fabric v0.21.0's controller diagnostics
(`controller/diagnostics.go`: `Controller.SessionDiagnostics` :46,
`DiagnosticEvents` :140, `OnDiagnosticEvent` :154, `DiagnoseMDNS` :547).
The port is `ControllerSource.Diagnostics`, `DiagnoseMDNS`,
`DiagnosticEvents` and `OnDiagnosticEvent` with types of `fabricui`
(`docs/embedding.md`); a source states that it serves them with
`ControllerCapabilities.Diagnostics` in `Capabilities()`.

- **`capabilities.diagnostics`** on `GET /controller/status` is the
  source's flag, read without a snapshot. False: the three routes answer `501
  not_implemented`, the stream carries no `controller_diagnostic_event`,
  and the shell hides the tab (the page, opened by its route, shows an
  empty state and asks no route).
- **`GET /controller/diagnostics`** (`ControllerDiagnostics`): `as_of`,
  `occupancy`, `sessions` and `peers` (`diag.SessionDiagnostics`,
  `diag/diag.go:50`). A session is the node family's `Session` with the
  0.9.0 fields `created_at`, `resumed`, `transport` (`udp`, `tcp`, `ble`;
  absent when unknown) and `peer_lost` (`diag.SessionInfo`, :68), which
  the node family never sends. The controller keeps its subscriptions by
  peer, so a session's `subscriptions` is 0; its exchange sessions export
  no any-direction timestamp, so `last_activity` is the zero time and
  `idle_seconds` 0; it tracks no session-id occupancy, so `occupancy` is
  all zero. A peer (`ControllerPeer`, `diag.PeerInfo` :130) carries
  `node_id_hex`, `fabric_index`, `registered`, `state` (go-fabric's
  connection-state name mapped onto `ConnectionState`; absent without a
  registered node), `load_error`, `time_offline_ms`,
  `operational_address`, `operational_host`, `tcp_unsupported`,
  `reachable`, `discovered_names`, `last_check_in_at`,
  `next_expected_check_in` (both absent when zero),
  `subscription_active` and `session_ids`.
- **`GET /controller/mdns`** (`ControllerMdns`): `findings`, errors first,
  in the node family's `MdnsFinding` shape. Beside the advertisement's
  codes, `no_operational_names` (a warning; `mdns/diagnose_browse.go:14`):
  a commissioned node waits for device discovery while the DNS-SD cache
  holds none of the commissioned nodes' operational records. The
  controller has no interface allow-list, so the node's interface findings
  do not occur. The handler calls `DiagnoseMDNS` from the request only:
  go-fabric's call waits for the DNS-SD cache and must not run from a
  callback the cache runs.
- **`GET /controller/events`** (`DiagnosticEventList`): the bounded trace,
  newest first, as `GET /node/events`; the kinds are the node's
  `pairing`, `session` and `discovery` plus `reachability`, `icd`, `ota`
  and `camera` (`diagevent/ring.go:49-58`).
- **`controller_diagnostic_event`** on `GET /controller/stream` carries
  one `DiagnosticEvent` in the node family's `diagnostic_event` shape; the
  page reloads once per burst (the controller store's `diagnosticEpoch`).

## Diagnostic reports (v0.24.0)

go-fabric keeps a diagnostic report of an operation that failed or that
someone asked to explain (package `diagreport`, schema
`go-fabric.diagreport/v1`). Both families serve the reports
in one shape: the node family under `/node/diagnostic-reports` and
`/nodes/{node}/diagnostic-reports`, the controller under
`/controller/diagnostic-reports`. Every route is an admin's.

- **`GET …/diagnostic-reports`** (`DiagnosticReportList`): the kept
  reports' heads (`DiagnosticReportSummary`), newest first, of every kind
  — `pairing`, `reachability`, `composition`, `command`, `ota`, `camera`,
  `startup`. A head carries the id, kind, role, start and end, outcome,
  the diagnosis's `code`, `responsibility` and `summary`, the `trigger`,
  and what the report concerns: `node_id_hex` (the controller's peer, an
  update's requestor), `fabric_index` and `endpoint` (a command report).
  `kind` narrows the list on both families; the node family also by
  `fabric_index` and `endpoint`, the controller by `node` (hex). The
  enum of `kind` is go-fabric's and may grow, and a host may add a kind
  of its own (`server`, go-fabric-server's start and host report) through
  the report source it hands the handler (`Options.NodeReports`,
  `NodeEntry.Reports`, `ControllerSource.DiagnosticReports`); the
  parameter is a pattern.
- **`GET …/diagnostic-reports/{report}`**: one report, `format=json` (the
  default, `DiagnosticReport` in go-fabric's own encoding) or
  `format=markdown` (`text/markdown`), `variant=public` (the default:
  every identifier replaced by a salted hash, fit for a public issue) or
  `variant=full` (as recorded: identifiers but no secret). Every answer is
  an attachment named `go-fabric-<kind>-<id>-<variant>.json|.md`. 404 for
  a report the keeper does not hold.
- **`POST …/diagnostic-reports`** (`DiagnoseRequest`): an on-demand
  diagnosis; the answer is the new report in full, and the keeper keeps
  it. The controller takes `kind` `startup`, or `reachability` and
  `update` with `node_id_hex`; the node family `startup`, `composition`,
  `reachability` with `fabric_index`, `command` with `endpoint` and
  optionally `since`, and `update` — the node's own update without
  members, a requestor's with `node_id_hex` and `fabric_index`. A member
  the kind does not take is 400; a node, fabric or endpoint the side does
  not know is 404; an update with nothing recorded is 404.
- **A host's own kinds on demand (0.25.0).** `DiagnoseRequest.kind` is a
  pattern: beside go-fabric's kinds it takes a kind of the host's own
  that the family's report source declares (`fabricui.HostDiagnoser`,
  `docs/embedding.md`). Both lists name the declared kinds as
  `diagnose_kinds` (absent when there are none; go-fabric's kinds are
  never listed), and the run-diagnosis selector on both Diagnostics pages
  offers them after go-fabric's, labelled `report.run.<kind>` (`server`
  has one) or else as the report kind is. A declared kind reaches the
  source with its members range-checked: on the node family every
  member, on the controller `node_id_hex` alone (a node it has not
  commissioned is 404; `fabric_index`, `endpoint` and `since` stay 400);
  which members the host's kind takes is the source's to refuse (400 for
  `ErrInvalidArgument`). The pages send `{kind}` alone. A kind neither
  go-fabric's nor declared is refused with 400 before the source sees
  it, as in 0.24.0.
- **`diagnostic_report`** on both streams carries the head of every kept
  report (admin streams only).
- A failed **`POST /controller/commission`** names its report:
  `Problem.report_id` and the failed `commissioning_progress`'s
  `report_id`.
- **`issue_url`** on `GET /node/status` and `GET /controller/status` is
  the host's issue template (`Options.IssueURL`), `{title}` and `{body}`
  as placeholders; the pages open an issue only when it is set and only
  with the public variant's Markdown, and save the public variant's JSON
  with it, which the issue text asks the user to attach (#146).
- **`capabilities.diagnostic_reports`** says whether the controller keeps
  reports; false, its three routes answer `501 not_implemented`. A node
  without a recorder answers 501 on `POST` and an empty list on `GET`.

## Onboarding inventory (v0.13.0)

The controller family's Inventory tab (issue #68) keeps a commissioned
device's onboarding code — its QR code or manual pairing code — with the
node, so that it survives the paper it came on, over go-fabric v0.23.0's
`controller.Controller.Inventory` and `client.Node.SetOnboardingCode` /
`ClearOnboardingCode`. A code is a secret: with it and a factory reset
anyone can commission the device. The port is
`ControllerSource.OnboardingInventory`, `SetOnboardingCode` and
`ClearOnboardingCode` with types of `fabricui` (`docs/embedding.md`).

- **`capabilities.update_images`** (0.19.0) on `GET /controller/status`
  is true when the source states it (`ControllerCapabilities.UpdateImages`),
  runs an OTA provider (`SoftwareUpdates()` non-nil) and that provider
  implements the optional port `fabricui.UpdateImageSource`; the go-fabric
  adapter only with `ControllerOptions.Images`. False: `GET
  /controller/updates/images` answers 501 without calling the port and
  the Updates page hides its "Stored images" section. A port error is 500
  with the cause in the log.
- **`capabilities.onboarding_codes`** on `GET /controller/status` is true
  when the source serves the inventory (`ControllerCapabilities.
  OnboardingCodes`; the go-fabric adapter only with
  `ControllerOptions.OnboardingCodes`, off by default) **and** the host
  decides admin rights (`Options.Admin`) or (0.18.0) takes its admin
  secret (`Options.AdminSecret`). Token mode with a drawn token never
  serves a code: its token is handed to whoever reaches
  `GET /controller/status`. False:
  the three routes answer `501 not_implemented`, `has_onboarding_code` is
  absent, and the shell hides the tab. The page, opened by its route,
  shows an empty state without asking the inventory once the status it
  reads says false; before a status is loaded (a host page that loads
  none) it asks, and shows the same state on the 501. The boolean itself is no
  secret and readable without admin rights.
- **`GET /controller/inventory`** (`OnboardingInventory`): one entry per
  commissioned node, by node id as `GET /controller/nodes` — `node_id_hex`,
  `node_label`, `vendor_id`, `vendor_name`, `product_id`, `product_name`,
  `serial_number`, `has_code`, and with a code `qr_code` (absent for a
  stored manual code, from which no QR code is made up), `manual_code` (11
  or 21 digits), `source` (`paired`: the device accepted the passcode at
  commissioning; `attached`: added afterwards, its passcode unproven),
  `checks` (the identity checks an attached code passed — vendor, product,
  discriminator; all false for a paired code; no check proves the passcode
  or the unit) and `stored_at`.
- **`PUT /controller/nodes/{id}/onboarding-code`** (`OnboardingCodeRequest`
  `{code}`, strict): attaches the code printed on the device and replaces a
  stored one; 200 with the node's entry. Refusals: 400
  `onboarding_code_invalid`, 409 `onboarding_code_mismatch` (with `field`,
  `code_value`, `node_value`), 409 `conflict` when the node is no longer
  commissioned, 404 for an unknown node, 400 `bad_request` for a malformed
  body or an empty code.
- **`DELETE /controller/nodes/{id}/onboarding-code`**: removes the stored
  code; 204 also when the node had none.
- **The three map errors themselves, closed**: any other error of a
  source — also `ErrNodeFailed`, or `ErrConflict` on the `DELETE` — is 500,
  logged; no 502 and no undeclared status.
- **An interrupted decommissioning (0.27.0).** A controller that stopped
  while a device was told to leave lists the node at its next start with
  `decommission_unfinished` and does not connect to it, because the device
  may have left the fabric. Three calls settle it: `DELETE
  /controller/nodes/{id}` decommissions it again and answers 502 when the
  device does not answer; `POST …/forget` drops it here without reaching the
  device (from 0.31.0 any node, with `{"confirm":"forget-without-device"}`), and a device that was only switched off then still holds the fabric
  and needs a factory reset; `POST …/keep` takes the decommissioning back and
  connects to the node. The last two answer 409 `conflict` for any other
  node, `forget` only without `confirm`. go-fabric-server's `remove_node` is the first two in one: it forgets
  such a node itself when the device is not reached.
- **`ControllerNodeSummary.has_onboarding_code`**: whether a code is
  stored, existence only; absent while the inventory is not served.
  Decommissioning a node deletes its code (the page's confirmation says
  so).
- **Kept codes.** go-fabric keeps a code only with
  `controller.Config.KeepOnboardingCodes` (off by default), for a device
  commissioned by its code in Basic commissioning mode — not for an
  Enhanced Commissioning Window, not for a pairing by address
  (`PairOptions.Address`), and not when `PairOptions.Edit` replaced the
  passcode. A device commissioned from the discovery list by its passcode
  has none. Such a row shows "No code" and offers "Attach code".
- **Printing.** Only the page's "Print labels" button prints labels
  (owner, 2026-11-22): one label per node with a code — name, QR image
  when there is one, manual code. A print from the browser's own menu
  prints the page as it is, without codes.
- **No file export.** Printing the labels and the per-row copy are the
  export of this version; a file would put every passcode outside the
  database's protection.

## Links (v0.28.0)

A link lets a source — a switch — control a target — a light — without the
controller. It has two halves on two devices: a Binding on the source's
endpoint that names the target, and a grant in the target node's access
control that lets the source in. The routes read, write and remove both as one
operation, go-fabric's `controller/link`; the raw routes
(`…/nodes/{id}/bindings`, `/acl`) stay as they are.

- **Nothing is stored for a link.** `GET /controller/links` derives the list
  from the controller's images of its nodes, so a link made elsewhere is listed
  and removable alike, and a list with sleeping switches answers at once. Its
  identity is its two ends. What an image lacks is in `unread`, with the node's
  `interview` as the action; Bindings that are no links (to a group, or without
  a node and an endpoint) are counted in `other_bindings` and never touched.
- **Every state has its action.**

  | State | Meaning | Action |
  | --- | --- | --- |
  | `ok` | granted, or a target on the source's own node, which needs none | remove |
  | `grant_missing` | the target refuses the source | plan and create the same link: the grant alone is added; or remove |
  | `target_unknown` | the controller holds no node with the target's id: it left the fabric, or another controller of the fabric has it | remove, once the user was told; `unknown_nodes` names the node whose grants could not be looked at |
  | `not_read` | the target's access control is not in the image | plan the same link, which reads it; or remove |
  | grant `orphan` | no Binding of its subject needs it | remove |
  | grant `subject_unknown` | the controller holds no node with the subject's id; another controller's node may still need it | remove, once the user was told |
  | grant `subject_unread` | not all of the subject's Bindings are known | remove: they are read first, and a needed grant is refused with `link_grant_needed` |

- **What can be linked.** `GET /controller/links/endpoints` lists every
  endpoint with `client_clusters` and `server_clusters`; the clusters of a link
  are those in the source's first and the target's second list, and `propose`
  marks the ones to select. `ControllerNodeSummary.link_source` is the badge of
  the node list, `source_reason` why an endpoint cannot be a source.
- **Plan, then write.** `planLinks` answers `changes`, what would be written on
  which device, and `plan`, a digest of them. `createLinks` plans again and
  writes only when the digest is the same, and go-fabric writes a list only
  when its fresh read of it still leads to the planned change: a grant the
  user did not see is never written. A removal needs no plan: it takes off what
  the request names, any number of links of one source and grants of any
  source, judged once against the Bindings that stay.
- **Long operations.** `createLinks` and `removeLinks` answer when they end. A
  request to a sleeping node waits at most `wait_seconds` (10 to 900, 120 when
  absent). The operation does not end with its request; `DELETE
  /controller/links/operations/{operation}` ends it. One for a
  source that another works on waits for that one and says so with the step
  `queued`; operations of different sources run side by side. `link_progress` on the controller stream carries
  the start, every step and the end, and the end repeats the answer (`result`,
  or `code` and `link_outcome`). At most 16 run at once.
- **The server stops** (`Options.Done`). Running operations are cancelled and
  take back what they wrote: `link_cancelled` with `link_outcome`. One that is
  not through with that after four seconds answers 503 `service_unready` without
  a word on the devices, and a new operation, a plan that reads a node and a
  check answer 503 too.
- **An answer that did not come.** A lost connection, or a proxy that gives up
  with an error page of its own, says nothing about the operation: it runs on.
  `GET /controller/links/operations/{operation}` tells where it stands — its
  last event, and the wait it is in — or how it ended; the server keeps the last
  32 ends, each for 15 minutes, not across a restart. 404 says that the end is
  not known. Ask after a lost answer, after a gap in the stream and after a 404
  on the cancel; `GET /controller/links/operations` (0.31.0) lists all of them
  for a page that lost the id. `seq` numbers the events, so an older answer is told from a
  newer event. An id is used once: 409 `conflict` for one that is known.
- **Waiting for a node.** The order is: the wait (`await_wake` or
  `sleepy_node`), at once the step it announces on the same node, and only then
  the request goes out and waits. The wait so holds through that one step, until
  the event after it; a page that takes the announced step for the end of the
  wait hides the very hint the user needs. `queued` holds until the next event.
  The step `await_wake` waits for a node that will
  report awake — press a button on it; `check_in` is when it is expected.
  `sleepy_node` sends at once to a node that gives no such sign; its `deadline`
  is the end of the attempt, not the time it wakes. `remaining_seconds` is the
  time left when the event was written, so a countdown does not rest on the
  client's clock.
- **What stands after a failure.** A creation takes back what it wrote; a
  removal keeps what it got done. `link_outcome` says it device by device:
  `binding` for the source's list, `grants` for each grant (`stands`, `gone`,
  `unconfirmed` when a write got no answer and the node could not be looked at,
  `needed` when it stays for a Binding someone else wrote meanwhile). `changed`
  false is "nothing was changed". `recovery` is the action: `retry` the request
  (a creation after a new plan; a removal then finishes), or `undo` with
  `removeLinks` of the same source and targets. It is absent when the
  operation was refused before a device was asked.
- **The check.** `checkLinks` watches the targets' own reports while the user
  presses the switch. `reacted` says that a linked cluster changed, not who
  changed it.

## Identifiers, secrets and events of the controller family

- **Secrets**: a commissioning's code and passcode, a window's passcode,
  a credential's passphrase or dataset, and the onboarding codes (0.13.0)
  appear only in admin requests and in the answers of the window, of
  `GET /controller/inventory` and the 200 of `PUT
  /controller/nodes/{id}/onboarding-code`, which carries the node's entry
  with its code; no event and no
  log line carries them (the tests assert it), and every answer of the
  API is `Cache-Control: no-store`.
- **Stream** (`GET /controller/stream`): `event:` is `node_added`,
  `node_updated`, `node_removed`, `connection`, `subscription`,
  `commissioning_progress` or `update`; `data:` is a `ControllerEvent`
  (`node_id_hex`, and `connection`, `active`, `phase`/`detail` by type).
  A commissioning's progress carries the failure's kind
  (`invalid_argument`, `no_device`, `timeout`, `node_failed`, and from
  0.8.0 `terms_required`), not its text. From 0.7.0 every step the controller reports
  (`PairOptions.Progress`, go-fabric `controller.PairingStep`: matter.js's
  step names plus Discovery 2.1, PASE 2.2 and Subscribe 21.1) is a
  `commissioning_progress` with `phase` `started` and `step`
  `{number, sub, name, phase}`, the step's phase `started`, `succeeded`,
  `failed` or `skipped` and no error text; a client that reads `phase`
  alone sees `started`. From 0.7.1 a commissioning from a code reports,
  once and before the first step, a `commissioning_progress` with `phase`
  `started` and `ble` `{used, reason}` — the reason word only, present
  when `used` is false. `update` comes from the source, not the handler
  (0.7.0): the go-fabric adapter observes the controller's update manager
  (`softwareupdate.Manager.Observe`) and emits each event with
  `update_kind` (`available`, `consent_changed`, `check_finished`,
  `applying`, `done`, `failed`, `queued`, `transfer_started`, from
  0.20.0 `transfer_progress` and from 0.21.0 `withdrawn`),
  `update_version` for the kinds that carry a target, `update_error` for `check_finished` and `failed`, and
  `update_transferred` and `update_length` for `transfer_progress`; a controller without an update
  manager emits none. `topology_changed` (`{}`) tells a page to reload
  `/controller/topology`. `controller_diagnostic_event` (0.9.0) carries a
  `DiagnosticEvent`, not a `ControllerEvent` (section "Controller
  diagnostics"). `link_progress` (0.28.0) carries a `LinkProgress` (section
  "Links"). A comment line arrives every 15 s.
- **`node_error`** (502): the interaction with the node failed (a
  request go-fabric refuses before sending is 400 from 0.11.0). Unlike
  the other 5xx problems it carries a detail — the node's answer, which
  names no host path.

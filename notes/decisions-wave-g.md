# Wave G (diagnostic reports, concept v14 §I.6): decisions taken

The decisions the implementing agent took without the owner, in the form
of the family's "Angenommene Entscheidungen": the question, the options,
the choice, the reason, what reversing it costs. Contract 0.24.0,
go-fabric at 053c97092 (v0.40.0 at the merge).

## G-1 go-fabric's `diagreport` in the import guard

- **Question.** The node facade's report methods take and return
  `diagreport` types (`node.DiagnosticReport` is an alias of
  `diagreport.Report`). May `fabricui` import the package?
- **Options.** (a) Admit `diagreport` as a facade package; (b) reach it
  only through the `node` aliases and keep the guard as it is.
- **Choice.** (a), with a test case in `internal/arch`.
- **Reason.** The aliases make (b) a fiction: the sentinels
  (`ErrNoRecorder`, `ErrNoRecord`), `ReportID` and the kind constants live
  only in `diagreport`, a standard-library-only leaf that is the
  facade's own type package. `CLAUDE.md`'s list of facade packages does
  not name it yet (left to the owner).
- **Reversal cost.** Low: three files import it (`reports.go`,
  `handlers_reports.go`, `memory_reports.go`) plus the `gofabric`
  adapter, which may import anything.

## G-2 The controller port carries no go-fabric type

- **Question.** `ControllerSource` is go-fabric-free by design. How does
  it hand over a report?
- **Options.** (a) `DiagnosticReportSource` with `ReportSummary` (a
  `fabricui` struct) and `ReportDocument` (an interface: head, JSON and
  Markdown per variant), built from go-fabric's keeper by
  `fabricui.DiagnosticReportsOf`; (b) put `*diagreport.Report` into the
  port.
- **Choice.** (a); the node family, whose port is go-fabric's `node`
  facade anyway, goes through the same `DiagnosticReportsOf`.
- **Reason.** The port's rule stays, and one adapter serves both families,
  so both serve the same shape. The handler never encodes a report itself:
  go-fabric's own `JSON` and `Markdown` are the wire, so the public
  variant's redaction stays go-fabric's alone.
- **Reversal cost.** Medium: a port method's type changes, a break.

## G-3 The routes per family, one shape

- **Question.** One `/diagnostic-reports` route with a role parameter, or
  a route set per family?
- **Options.** (a) Under each family's prefix (`/node`, `/nodes/{node}`,
  `/controller`), identical in shape; (b) one top-level route.
- **Choice.** (a).
- **Reason.** Every route of the contract sits under its family; the
  admin gate, the node selector and the 501 of a missing source are the
  family's. The schemas are shared, so a client reads both alike.
- **Reversal cost.** High after a release (routes are never removed in a
  minor).

## G-4 The variant defaults to public; POST answers in full

- **Question.** Which variant does a `GET` serve without `variant`, and
  which does the on-demand diagnosis answer?
- **Options.** GET: public or full. POST: public, full, or only the id.
- **Choice.** GET defaults to `public`; POST answers the full JSON, not
  as an attachment.
- **Reason.** Privacy by default (concept §I.6 item 4): a link or a
  careless client gets the redacted report. The POST is the admin's own
  request to see what is wrong now, and the page shows it at once; it
  never leaves the page without a further explicit action.
- **Reversal cost.** Low for POST (a field of the answer), a break for
  GET's default.

## G-5 The report id travels in the problem and on the progress event

- **Question.** How does the pairing dialog learn which report a failed
  commissioning left?
- **Options.** (a) `Problem.report_id` and `ControllerEvent.report_id` on
  the failed `commissioning_progress`; (b) the page lists the newest
  pairing report after a failure.
- **Choice.** (a). `controllerError` reads the id with
  `diagreport.ReportID` and puts it into the request's context, from
  which every problem of that request takes it; `gofabric`'s
  `commissionError` keeps the id while mapping the error to the port's
  kinds.
- **Reason.** (b) races with a second commissioning and with the keeper's
  bound; the id is exact.
- **Reversal cost.** Low (two optional fields).

## G-6 The peer of a summary is read from the report body, cached

- **Question.** go-fabric's `diagreport.Summary` carries no peer (node,
  fabric, endpoint) and no trigger; the list's filters and the offline
  hint need them.
- **Options.** (a) Read each listed report once and cache its peer, by
  keeper and id; (b) ask go-fabric to add the peer to `Summary` (a facade
  gap); (c) drop the filters.
- **Choice.** (a) now, (b) proposed as a question.
- **Reason.** A kept report does not change, so the cache is exact; it is
  bounded (1024 entries) and keyed by the keeper too, since two keepers
  may hold the same id. Peers come only from the body's fields: a
  controller's reachability node, an OTA record's peer and fabric, a
  camera's node, a command record's endpoint.
- **Reversal cost.** Low: `peerOf` and the cache go when `Summary`
  carries the peer.

## G-7 The issue URL is a template of the host

- **Question.** Where does "Open issue" go?
- **Options.** (a) `Options.IssueURL`, a template with `{title}` and
  `{body}`, served as `issue_url` on both statuses; (b) a fixed tracker.
- **Choice.** (a); http and https only; a body that makes the URL longer
  than 7000 characters goes to the clipboard and the issue opens with a
  short body. The tab opens in the click, before the report is fetched,
  so a popup blocker does not refuse it.
- **Reason.** The module names no tracker (concept §I.6 item 3); a host
  knows its own.
- **Reversal cost.** Low.

## G-8 No new route in the page shell

- **Question.** A page of its own for the reports, or a card on the
  existing Diagnostics pages?
- **Options.** (a) A card on both Diagnostics pages, a report opened
  inline; (b) new shell routes (`Routes` would gain members, a break of
  the npm package's `Routes`).
- **Choice.** (a); the pairing dialog's panel and the node's offline
  hint reuse the same `ReportView` and `ReportActions`.
- **Reason.** The reports are diagnostics; one card, one shape for both
  families, and no break of a host's route table.
- **Reversal cost.** Low: the components are standalone.

## G-9 The diagnosis texts in the catalogues

- **Question.** How is a diagnosis translated when go-fabric's catalogue
  of codes grows?
- **Options.** (a) `report.code.<code>` and `report.step.<id>` keys,
  with go-fabric's English text when the key is missing; (b) translate
  every code now; (c) English only.
- **Choice.** (a), with the 39 pairing codes and their 45 guided steps
  in English and German (the error panel's texts); the other kinds fall
  back to English. The English catalogue repeats go-fabric's sentence at
  053c97092.
- **Reason.** The page must not break on a code go-fabric adds; the
  pairing dialog is where a user without English meets a report first.
- **Reversal cost.** Low; translating the remaining 125 codes is
  additive.

## G-10 The in-memory controller leaves reports

- **Question.** Should `MemoryController` keep reports?
- **Options.** (a) A start report and a pairing report for an unknown
  code, deterministic ids and times, with `NoDiagnosticReports` to turn
  them off; (b) none.
- **Choice.** (a).
- **Reason.** The fixtures and the e2e page need a controller with
  reports; the default handler of a demonstration shows the feature.
- **Reversal cost.** Low; `controller-commission.404` loses its
  `report_id`.

## G-11 `capabilities.diagnostic_reports` is optional

- **Question.** Required or optional in `ControllerCapabilities`?
- **Options.** Required (stricter) or optional (additive for an older
  server).
- **Choice.** Optional; the server always sends it, the page treats a
  missing flag as "try the route".
- **Reason.** A required response field would be a break for a client
  reading an older server, against the minor's rules.
- **Reversal cost.** Low.

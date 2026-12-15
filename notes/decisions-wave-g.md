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
- **Choice.** (a), with a test case in `internal/arch`; `CLAUDE.md`'s
  list of facade packages names it (review Q2).
- **Reason.** The aliases make (b) a fiction: the sentinels
  (`ErrNoRecorder`, `ErrNoRecord`), `ReportID` and the kind constants live
  only in `diagreport`, a standard-library-only leaf that is the
  facade's own type package.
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

## G-6 The peer of a summary is read from the report body, cached (interim)

- **Question.** go-fabric's `diagreport.Summary` carries no peer (node,
  fabric, endpoint) and no trigger; the list's filters and the offline
  hint need them.
- **Options.** (a) Read each listed report once and cache its peer, by
  keeper and id; (b) go-fabric adds the peer to `Summary` (a facade
  gap); (c) drop the filters.
- **Choice.** (b), the coordinator's decision after the review of #130: a
  separate go-fabric pull request adds the peer (and the trigger, where
  recorded) to `Summary`; when it lands, this module moves to its
  pseudo-version and reads them from the head. Until then (a), marked
  with a TODO at `peerKey` in `fabricui/reports.go`.
- **Reason.** The facade gap belongs in the facade. The interim cache is
  exact (a kept report does not change), bounded (1024 entries) and keyed
  by the keeper's pointer identity — `reflect.Value.Pointer` of a pointer
  keeper, which cannot panic as a map key; a keeper that is not a pointer
  is not cached and its peers are read for every listing (the first cut
  keyed by the interface value and guarded with `reflect.Type.Comparable`,
  which a review found fragile). Peers come only from the body's fields: a
  controller's reachability node, an OTA record's peer and fabric, a
  camera's node, a command record's endpoint.
- **Reversal cost.** Low: `peerOf`, `peerKey` and the cache go when
  `Summary` carries the peer.

## G-7 The issue URL is a template of the host

- **Question.** Where does "Open issue" go, and what happens to a text
  too long for a URL?
- **Options.** (a) `Options.IssueURL`, a template with `{title}` and
  `{body}`, served as `issue_url` on both statuses; (b) a fixed tracker.
  For a long text: (i) copy it after opening the tab, (ii) copy it before
  opening the tab, (iii) open no tab and say to use "Copy issue text".
- **Choice.** (a); http and https only. (iii): an issue URL longer than
  7000 characters opens no tab, and a toast says to copy the text. The
  public Markdown is fetched when the report is shown, so both buttons act
  in the click, without an await before the clipboard or `window.open`.
- **Reason.** The module names no tracker (concept §I.6 item 3); a host
  knows its own. (i) fails in Chromium — the clipboard is refused once the
  new tab has the focus ("Document is not focused") — and (ii) still loses
  the user's activation when the clipboard write is awaited before the
  tab opens; (iii) has no such dependence and the copy button is one
  click away (review M1).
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
  with the report's own English text when the key is missing; (b)
  translate every code now; (c) English only.
- **Choice.** (a), with the 39 pairing codes and their 45 guided steps in
  German (the error panel's texts); the other kinds fall back to English.
  The English catalogue holds none of them: the report's own sentence is
  the English (review L3; the first cut froze copies of go-fabric's
  sentences, which would drift). The two families are named in
  `ENGLISH_FROM_SOURCE` (`ui/src/lib/i18n/index.ts`), and the key-parity
  tests (`catalogs.test.ts`, `coverage.test.ts`) exempt them.
- **Reason.** The page must not break on a code go-fabric adds, nor show
  an outdated English sentence; the pairing dialog is where a user
  without English meets a report first.
- **Reversal cost.** Low; translating the remaining 125 codes is
  additive.

## G-10 The in-memory controller leaves reports

- **Question.** Should `MemoryController` keep reports?
- **Options.** (a) A start report and a pairing report for an unknown
  code, deterministic ids and times, with `NoDiagnosticReports` to turn
  them off; (b) none.
- **Choice.** (a); the keeper holds 20 reports per kind, the oldest
  dropped first, as go-fabric's keeper bounds each kind (review L1).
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

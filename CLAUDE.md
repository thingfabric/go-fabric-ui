# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

One web interface for every daemon built on
[go-fabric](https://github.com/thingfabric/go-fabric), maintained here and
embedded by the projects (go-ha2fabric, go-fabric-server, openccu-loom).
`CONCEPT.md` is the short design; the full one is go-fabric's
`docs/concept-v9-fabric-ui.md`. **State:** wave U1 (the node page family)
is `v0.1.0`, patched in `v0.1.1` (brief U1a) and `v0.1.2` (brief U1b, go-fabric v0.12.2's facade routes) and `v0.1.3` (brief F2, list-valued fields); wave U2 (brief U2) adds the controller family in `v0.2.0`; wave U3a (brief U3a) adds the node family's topology view in `v0.4.0`; wave U3b (brief U3b) the controller family's network graph in `v0.4.1`; wave U4b (brief U4b) the controller family's inventory and wave U4a (brief U4a) the node family's endpoint page and the event log of both families, and wave U5a (brief U5a) operation — node selector, Operation page, ping, QR scan, pairing hints, live status, Playwright smoke — in `v0.5.0`; wave U6a (issue #47, concept `docs/concept-u6-nodes.md`) the node registry — nodes created, renamed and deleted in the page, per-node selection, the configuration block — in `v0.6.0`; `v0.6.1` carries go-fabric v0.18.0; wave U7 (brief U7, issue-free: the inventory `notes/reads/read-u7-gofabric-coverage.md`) completeness against go-fabric v0.18.0 — reannounce, erase, status and session fields, three node events, pairing step and terms — in `v0.7.0` (contract 0.7.0); wave U8 (brief U8, issue #49) the Commission page's BLE decision stated — `ble_skipped` log, `BLEDecision` on the progress event, `Credential.default`, the preselection — and `fabricui.NodeSwitch` for a host's erase, in `v0.7.1` (contract 0.7.1); wave U9 (brief U9, issues #55, #56) go-fabric v0.19.1 — `terms_required` and the Commission page's retry, the host counters on the Status page, the Network page's `border_router` — in `v0.8.0` (contract 0.8.0); wave U10 (brief U10) go-fabric v0.20.0 and `NodeRecord.operational_host` in `v0.8.1` (contract 0.8.1); wave U11 (brief U11, issue #60) go-fabric v0.21.0 and the controller family's Diagnostics tab — three routes, `controller_diagnostic_event`, `capabilities.diagnostics` — in `v0.9.0` (contract 0.9.0); `v0.9.1` carries go-fabric v0.22.1, `v0.9.2` go-fabric v0.22.2; the whole-codebase review (`notes/review/2026-11-17/`, phases 0–3) lands its phase 3 in `v0.10.0` with go-fabric v0.23.0 (contract 0.10.0: the admin gates of decisions 19–41, strict bodies and declared statuses, the stream cap, the additive fields and string twins, `NewHandler`, `Options.Done`, the host and request checks); phase 4's convergence run 1 in `v0.11.0` (contract 0.11.0, additive: the update check's errors per node, the fabric 404 on both routes, refused requests 400, `administrator_basic`, 64-bit fields as `int64`, `make test-386`); run 2 in `v0.12.0` with go-fabric v0.24.1 (contract 0.12.0, additive; decision 80: `PairDiscovered` for a discovered device, issue #81, the code path's `CommissionTimeout`, the update check's per-product errors); `v0.12.1` carries go-fabric v0.25.0 under its new module path `thingfabric.dev/go-fabric`; wave U12 (brief U12, issue #68) the controller family's Inventory tab — onboarding codes kept, shown, printed, attached; three admin routes, `capabilities.onboarding_codes`, served only with `Options.Admin` — in `v0.13.0` (contract 0.13.0); brief M1 the move to `thingfabric.dev/go-fabric-ui` (repository `github.com/thingfabric/go-fabric-ui`), the npm scope `@thingfabric/fabric-ui` and the problem `type` URIs on `https://thingfabric.dev/go-fabric-ui/problems` in `v0.14.0` (contract 0.14.0); `v0.14.1` carries go-fabric v0.26.0, `v0.14.2` go-fabric v0.28.0; `v0.15.0` declares 409 on `setFabricLabel` for a label the host pins (issue #85, contract 0.15.0); the #85 close-out (brief 85-closeout) in `v0.16.0` (contract 0.16.0: `pingNode` declares 409 and 502, undeclared source errors 500, `ErrConfiguration` 500 on commissioning, the not-in-effect notice clears on `endpoints_changed` only); `v0.16.1` carries go-fabric v0.30.0; `v0.17.0` carries go-fabric v0.32.0 and adds `Options.ReplaceOwnWindow` (issue #99) and `Options.HostSecrets` (issue #100) (contract 0.17.0); `v0.18.0` adds `Options.AdminSecret`, token mode with the host's secret and the page's login form (issue #102, contract 0.18.0); `v0.18.1` carries go-fabric v0.34.0, `v0.18.2` the stricter Origin check (#105); wave U13 (brief U13, issues #107, #108) the controller family's Updates tab — `software_version`, `GET /controller/updates/images`, `capabilities.update_images`, `ControllerOptions.Images` — in `v0.19.0` (contract 0.19.0); `v0.20.0` carries go-fabric v0.36.0 (typed identifiers in the Go API) and the transfer's live progress, `transfer_progress` with `update_transferred` and `update_length` (issue #108, contract 0.20.0); `v0.21.0` carries go-fabric v0.37.0, the found updates kept server-side (`UpdateQueue.available_updates`, `SoftwareUpdateSource.Available`, the `withdrawn` update kind) and the controller node's rename through BasicInformation.NodeLabel (issues #115, #116; contract 0.21.0); `v0.22.0` the node id in decimal and the bridged devices' identity per endpoint, `bridged_devices` on the node list (issue #120, contract 0.22.0).

## Commands

```sh
make ci              # build vet test lint web-check dist-check — what the pipeline runs
make race            # go test -race (CGO_ENABLED=1 for this run only)
make e2e             # the end-to-end test: a fabrictest controller commissions through the handler
make e2e-web         # the Playwright smoke per page (Chromium) against fabricui's TestServeE2EWeb
make fmt             # gofumpt -w .
make web-install     # npm ci in ui/
make web             # rebuild the committed bundle fabricui/dist
make dist-check      # rebuild into a temp dir, fail on any byte of difference
make contract-check  # no removal against contract/previous, every fixture used on both sides
make notices-check   # every bundled npm package is in THIRD-PARTY-NOTICES.md
make version-check   # internal/version == ui/package.json == changelog section
make generate        # the controller handlers (internal/api) from the contract, pinned oapi-codegen
make generate-check  # fail when internal/api is stale
```

The web half lives under `ui/` (npm scripts: `dev`, `build`, `check`,
`test`, `gen:types`). A change under `ui/src/lib` or `ui/src/shell` is
followed by `make web` in the same commit, or `dist-check` fails. A change
to `contract/openapi.yaml` is followed by `make gen-types`; the fixtures'
responses are recorded from the handlers with
`go test ./fabricui -run <Test> -update` and reviewed before committing.

## Rules

- **Two halves, one contract.** `contract/openapi.yaml` is the single
  source; Go handlers and the TypeScript client are tested against the
  same fixtures under `contract/fixtures/`. A route is never removed in a
  minor version.
- **Go imports only go-fabric's facade** (`node`, `eligibility`,
  `contract`, `clock`, `surface`, `schema`, `datatype`,
  `cluster/spec/generaldiagnostics` for the type of `Node.BootReason`, and
  `diagreport`, the type package of the node facade's report aliases), never a package below it
  (`bridge`, `secure`, `im`, …). A
  facade gap is reported to go-fabric (wave CK), not worked around through
  a seam. The one wider place is `fabricui/gofabric`, the controller
  adapter: go-fabric's controller facade (`controller`, `controller/client`,
  `controller/commissioner`, `controller/softwareupdate`,
  `controller/topology`), `diag`, `client/discovery`, the Thread dataset
  codec (`thread`) and the generated cluster definitions it encodes ACL and
  Binding with (`cluster/spec` and its `accesscontrol`,
  `basicinformation`, `binding`, `bridgeddevicebasicinformation`,
  `icdmanagement`, `operationalcredentials`).
  An import guard (`internal/arch/arch_test.go`) holds both.
- **Controller handlers are generated.** `internal/api` is oapi-codegen's
  strict server for the contract's `controller` tag; regenerate with
  `make generate` after a contract change, never hand-edit it. The handler
  bodies (`fabricui/handlers_controller.go`) call the port and map errors
  to problems; the node family stays hand-written.
- **No host knowledge.** What is exposable, how it is named and grouped,
  comes through `ExposureProvider`; the pages render schema and items.
  Home Assistant, CCU and MQTT terms do not appear in this repository.
  Two exceptions, decided 2026-10-25 (brief U1): the design tokens keep
  Home Assistant's CSS variable names and the theme bridge detects an
  Ingress panel, because that is how the pages adopt a host theme; and the
  ecosystem labels on the compatibility page name the controller vendors
  (Apple Home, Google Home, Amazon Alexa, Home Assistant) as go-fabric's
  vendor table names them; the pairing hints (brief U5a) add SmartThings
  and quote matter.js `docs/ECOSYSTEMS.md`; the several-nodes hint on a
  managed node's status page (U6a) quotes home-assistant-matter-hub's
  bridge configuration page and links it; the sharing hints
  name Alexa, Google Home and Apple Home as examples of another system.
- **The bundle is committed** (`fabricui/dist/`) and guarded: pinned
  versions, `npm ci`, byte-identical rebuild in CI. Sourcemaps are not
  committed.
- **Dependencies are decisions.** Go: go-fabric, the standard library and
  oapi-codegen's runtime (the generated handlers; decided in brief U2);
  the generator is a pinned `tool`.
  npm: MIT/Apache-2.0/BSD/ISC only (ISC accepted 2026-10-25 for
  `@lucide/svelte`, as the family accepted it for coder/websocket); every
  package that lands in the bundle is
  listed in `THIRD-PARTY-NOTICES.md`.
- **Security.** Writing routes only with `Options.Admin`; the standalone
  shell sends a header token on writes; secrets (passcodes, onboarding codes)
  appear only in admin routes and never in logs.
- **64-bit identifiers** travel as hex strings in JSON; a JS number never
  carries a node or fabric id.
- **Trademark.** "Matter" is a trademark of the Connectivity Standards
  Alliance and is not part of this project's name, its packages or its
  routes; it appears only descriptively. See the README.
- **Language.** Everything in the repository is English. No attribution
  lines in commits or pull requests.
- **Every new `.go` file** opens with the Apache-2.0 SPDX header; `make
  lint` and the licence-header test fail otherwise.

## The reference for the pages

openccu-loom at `b40b289a` (`assets/ui/src/routes/matter/*.svelte`,
`assets/ui/src/lib/stores/matter.svelte.ts`, `internal/north/rest/handlers/matter*.go`,
`assets/ui/src/app.css`, `assets/ui/src/lib/theme/ha-bridge.ts`) is where
the node pages come from; cite `file:line` at that commit when porting.
It is not a gold standard for Matter behaviour — that stays matter.js,
reached only through go-fabric.

## Which model does which work

As go-fabric's `CLAUDE.md` (owner, 2026-10-10; the review split 2026-11-08,
go-fabric #456; re-cut by the owner on 2026-11-15, mirrored from go-fabric
#529 and openccu-loom #1108, in the owner's words: "Wichtig ist, dass die
Qualität hoch ist, aber Fable gezielt für die Dinge eingesetzt wird, die es
wirklich besser kann"), adapted. The bar is unchanged: a statement about
go-fabric's facade, the reference pages (the section above) or the contract
that lands in the repo (`docs/contract.md`, `docs/embedding.md`,
`docs/provider.md`, a concept page, a report's decisions) is cited later as
fact by the hosts, so it comes from the strongest model. But the strongest
model does only the part that needs it: reading the reference and judging.
The writing, the mechanics and the code review are Opus.

| Work | Model |
| --- | --- |
| **Coordination** of a wave: starting agents, integrating, guards, pull requests, status | **Opus**, in a fresh session per wave (the state is in the notes and the memory, never in a long context) |
| **Planning and decisions:** the wave plan and its brief; the contract's design (a route, a problem code, an event's payload, a port on `fabricui.Options`); *which* guard gets built and its bite line; a question or hand-over issue to go-fabric; the verdict where go-fabric, matter.js, the reference pages and the hosts contradict each other | **Fable**, as a targeted agent |
| **Reading the reference and judging:** what go-fabric's facade (at its tag), matter.js and the reference pages ([The reference for the pages](#the-reference-for-the-pages), at their pins) do, and whether a difference is a deliberate divergence or a gap — for `docs/`, `CONCEPT.md`, a report's decisions and every comment that cites a go-fabric, matter.js or reference-page line | **Fable** gives the verdict with the lines as a short fact note; **Opus** writes the entry or the comment in the file's form; **Fable** reads the finished text once against its note. Every reference statement comes from Fable |
| **Implementation**, also on the handler's admin and token paths; handlers and the `gofabric` adapter, Svelte pages and stores, fixtures used on both contract sides, `make generate` and `make web`; test ports; a dependency bump; a `changelog.md` entry, the wave report and docs; rebases and merge conflicts | **Opus** (also what fast mode runs on) — with the Fable read of the next row before it merges where it touches the admin and token paths or mirrors go-fabric or a reference page |
| **Review** of a wave's pull request | **Opus** does the code review — correctness, concurrency, error paths, tests, the fixed report shape. **Fable** reads on top, bounded: behaviour against go-fabric at its tag, matter.js and the reference pages at their pins and the hosts, the admin and token paths of the row above, and every finding of high or medium severity for confirmation before it reaches an implementer |
| **Citations** | **Opus** checks every range (the file, the lines, the construct the sentence names). **Fable** reads every citation that is the reason for behaviour ("as go-fabric does", "ported from openccu-loom"), every doubtful one and a sample of the rest |
| Work a test or generator checks immediately: `make generate`, `make web`, `gofumpt`, regenerating the coverage floors, a Playwright smoke or handler test in an existing pattern; search and first reading of a source tree (go-fabric, the reference pages, the hosts, this repo) whose result a stronger model or the owner reads again | **Sonnet**, including as the model of a delegated search subagent |

Sonnet never writes a fact about go-fabric or the reference pages into the
repo. Opus does not either: it writes what Fable's fact note states. When in
doubt whether a statement is a reference fact, it is one.

## Token use

As go-fabric's `CLAUDE.md` (owner, 2026-10-14: "Wichtig ist mir eine
effiziente Nutzung der Token"). A wave costs on the order of half a million
to a million tokens per implementing agent before the owner's review; the
rules below are what keeps that from doubling.

- **Read slices, not files.** `sed -n a,bp`, `grep -n` with a tight
  pattern and `head`; a whole file only when the task is the file. Never
  re-read what is already in context; cite the earlier read.
- **Delegate first reads.** A source tree's inventory (go-fabric's facade
  at its tag, the reference pages at their pins, a host, this repo) is a
  Sonnet read written to `notes/reads/read-*.md` with `file:line` for
  every fact and no judgement; the owner spot-checks the load-bearing
  lines and verifies every fact before it enters a brief or `docs/` —
  Sonnet's result is a map, never a citation.
- **Logs by their summary.** Guards (`make ci`, `make race`, `make e2e`,
  `make e2e-web`, `make contract-check`, `make generate-check`,
  `make cover-check`, `make version-check` — `gmake` where BSD make 3.81
  misreads `#` in `$(shell …)`) run in the background with a summary log
  (HEAD before and after, one `exit` line per guard); read the summary,
  and open a guard's log only on failure, with `grep` for `FAIL`,
  `DATA RACE`, `_test.go:`, the Playwright failure lines and the error
  strings — never `cat`. The same for CI: the job log is fetched once to
  a file and grepped.
- **One turn, every independent call.** Reads, checks and background
  starts that do not depend on each other go out together; a wait is a
  `Monitor` or an `until` loop in the background, not polling by hand.
- **Short artefacts.** A brief (`notes/briefs/<date>-<wave>-<topic>.md`)
  names decisions and sections, not prose; a report
  (`docs/reports/<wave>.md`) follows the fixed shape — per section with
  the commits, guards with HEAD, differences from the brief, decisions,
  left out, questions, the hosts' obligations; status messages to the
  owner are short, outcome first, in German.
- **Skip what cannot have changed.** No `make web` or `make e2e-web` when
  no file under `ui/` moved; no `make generate` when the contract did not
  move; no second guard run for a notes-only commit — say what was
  skipped and why.
- **Edit by script.** Several replacements in several files are one
  scripted call with asserted anchors, not a chain of interactive edits;
  a generated file (`internal/api`, the bundle `fabricui/dist`) is
  regenerated, never patched.
- **The strongest model for the part that needs it.** Set by the owner on
  2026-11-15. Fable reads references, judges and plans (the table above);
  it does not coordinate, format, write prose or run mechanics. A Fable
  agent's brief is bounded: the lines to read, the question to answer, a
  fact note back.
- **Few turns in a long session.** A coordinator waits for several agents
  at once and integrates them together; a status message carries new
  information or is not sent; a wave starts in a fresh session.
- **The assistant says when to clear the context.** Set by the owner on
  2026-11-15. It does not wait to be asked: it proposes a fresh session
  when a wave or a pull request is merged; when the context has been
  summarised once and the work that remains is of another kind; or when
  what it still needs fits in a short hand-over and the turns are mostly
  waiting for agents or pipelines. It does NOT propose one while agents of
  the session are running or a decision of the owner is open. The proposal
  comes with the hand-over already written — the state, the open points
  with where each goes, the next step, the lessons — into the memory file
  and the notes (never only into the chat), and with the exact way to go
  on: `/clear`, the model to switch to (`/model`), and the first message
  to send, which names the files to read.
- **The pipeline's guards before the pull request, not after.** The local
  guard set is what the jobs of `.github/workflows/ci.yml` run: `make ci`,
  `make race`, `make cover-check`, `make vuln licenses secrets`,
  `GOARCH=386 make build`, `make test-386`, and after `make web-install` the web jobs'
  `make notices-check`, `make version-check`, `make contract-check` and
  `make e2e-web`. A red pipeline costs a round of coordinator turns.
- **Agents read what the brief names.** An implementing agent gets the
  file list and the pinned sources in the brief, reads those, and reports
  in the fixed shape; it does not survey the tree. The brief is copied to
  `notes/briefs/` in the wave's first commit. One agent per brief; two
  agents only on disjoint paths.
- **Push, pull request and tag are the session's own calls.** An
  implementing agent works locally — branch, commits, guards — and
  reports; the owner's session reads the diff, pushes, opens the pull
  request with auto-merge and tags after CI. A delegated push, pull
  request or tag is refused by the auto-mode classifier ("Create Public
  Surface", 2026-11-07), and the review above sits between the agent's
  report and the push anyway.

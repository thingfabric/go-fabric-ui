# Read: go-fabric v0.28.0 → v0.30.0, impact on go-fabric-ui

Fable impact read, 2026-11-29. go-fabric-ui at main `e249f74` (go-fabric
v0.28.0, `go.mod:7`). Sources: the module cache
`~/go/pkg/mod/thingfabric.dev/go-fabric@v0.30.0` (`gf:`) and `@v0.28.0`
(`gf28:`); `changelog.md` sections `[0.30.0]` (`gf:changelog.md:13`) and
`[0.29.0]` (`gf:changelog.md:51`). v0.29.0's tree is not in the module
cache: every source line below is v0.30.0's, the v0.29.0/v0.30.0 split comes
from the changelog alone.

**Nothing was compiled or run against v0.30.0** (the brief excluded it).
Every "holds" on a test below is a reading of the code, marked
**unverified** where it rests on run-time behaviour.

## Verdicts

| # | Item | Verdict |
| --- | --- | --- |
| 1 | commissioning cancel (v0.29.0, decision 736) | no code change; one comment and one doc sentence are now imprecise (**doc**); three e2e tests to watch (**unverified**) |
| 2 | `OnSurfaceChanged` after the locks (v0.30.0, decision 768) | no code change; two comments and `docs/contract.md:260-263` state "on the assembly's goroutine" (**doc**) |
| 3 | retired `BD-chip-Thermostat-Schedules` | **change needed**: the fixtures' source names it; six fixtures and one web test move |
| 4 | value encoder FAILURE, camera, `AssemblePending`/`Commit`, subscription panic log | no impact |
| 5 | other Break/Behaviour lines | no impact (`SchemaSnapshotSHA256` not pinned; dependency lift only) |
| 6 | API breaks | none claimed by go-fabric's apidiff; **unverified** (not compiled) |

## 1. Commissioning cancel

go-fabric facts (v0.30.0):

- A flow whose context ended returns the cancel's reason, not the step's
  error: `cancelError`, `gf:controller/commissioner/flow.go:405-418`
  (`context.Cause(ctx)`; a reason that does not match `ctx.Err()` is joined
  with it, `canceledError` `:426-431`, so `errors.Is(err, ctx.Err())` always
  holds). Used before each step (`:320-322`) and after a failure's cleanup
  (`:359-363`).
- v0.28.0 returned the step's error as it was (`callerAborted`,
  `gf28:controller/commissioner/flow.go:363-381`; Reconnect's
  `ErrOperativeConnectionFailed` named at `:371`).
- The fail-safe expiry after a cancel waits 2 s: `canceledExpiryWait`,
  `gf:controller/commissioner/flow.go:58` (v0.28.0: `abortDisarmTimeout =
  FailSafeMaxSendTime`, `gf28:…/flow.go:48-55`).
- Once CommissioningComplete is started the caller's context no longer ends
  the call: `requestContext`, `gf:…/flow.go:384-389`; the package doc,
  `gf:controller/commissioner/commissioner.go:339-347` ("the device's answer
  and each exchange's response timeout bound steps 20.1 and 98.1").
- `PairOptions.CommissionTimeout` still ends with an error that is
  `context.DeadlineExceeded`, and is cut off the same way after
  CommissioningComplete: `gf:controller/controller.go:1136-1150`;
  `commissionContext` `:1361-1371`. On a non-system clock the bounded
  context's `Err` is `DeadlineExceeded` (`gf:clock/context.go:68-80`).

This repo:

- `fabricui/gofabric/gofabric.go:451-469` (`commissionError`) matches
  `*commissioner.TermsRequiredError`, `controller.ErrPairingCode`,
  `ErrConfiguration`, `ErrNoDevice`, `context.Canceled`; everything else is
  `ErrNodeFailed`. It matches neither `*CommissioningError` nor
  `ErrOperativeConnectionFailed` (grep: no hit in the repo). **No reliance
  on the old shape.**
- Outcome per case under v0.30.0, read from the code:
  - `timeout_seconds` or the handler's 600 s deadline
    (`fabricui/handlers_controller.go:1497-1514`) ends: the error is
    `context.DeadlineExceeded` → `ErrNodeFailed` wrapping it
    (`gofabric.go:468`) → 502 (`handlers_controller.go:248`), progress
    detail `timeout` (`:1575`, checked before `ErrNodeFailed`). Same status
    as before; the detail is now `timeout` on every deadline, where v0.28.0
    could answer the step's error (then `node_failed`).
  - client left (request context cancelled): the error is
    `context.Canceled` → returned bare (`gofabric.go:465-466`) → `declared`
    passes it (`handlers_controller.go:2236`) → `serverError` logs
    `fabricui.request.abandoned` (`fabricui/problem.go:156-162`). v0.28.0
    could return a step error that was not `Canceled`, logged as
    `node_failed`. An improvement, no test asserts the old log
    (**unverified**: not run).
- Tests to watch when the bump runs (all read as holding, **unverified**):
  - `fabricui/gofabric/failsafe_e2e_test.go:20-55` — cancel at Reconnect
    18.1; asserts an error, no fabric left, the second attempt succeeds.
    Under v0.30.0 the expiry is sent on a context of its own with the 2 s
    bound. Its comment `:13-19` says "go-fabric v0.23.0 disarms … on the
    cancelled context": a pinned statement, stays.
  - `fabricui/gofabric/e2e_test.go:1203-1230` — cancel at Subscribe 21.1;
    asserts nil error and the node. Holds either way (go-fabric returns
    nil, or `commissionedDespite`, `gofabric.go:821-827`).
  - `fabricui/gofabric/commission_timeout_e2e_test.go:30-75` — asserts
    `errors.Is(perr, context.DeadlineExceeded)` and no node.
- **Doc / comment (optional, Fable fact needed):**
  - `fabricui/handlers_controller.go:1505-1511`: "go-fabric bounds it by ctx
    and the device's own budgets only". Since v0.29.0 ctx bounds it only
    until CommissioningComplete is started.
  - `docs/contract.md:966` and `contract/openapi.yaml:3730`:
    "`timeout_seconds` … bounds the whole commissioning". Since v0.29.0 a
    commissioning whose CommissioningComplete was sent is no longer ended
    by the bound; the answer can come after it, as a success.
  - `fabricui/controller.go:865-873` cites `controller/controller.go:
    1135-1149 at v0.24.1`: pinned, stays true as a citation; if re-pinned,
    the range at v0.30.0 is `:1136-1150`.
  - Fact line for any of these: "go-fabric (v0.29.0 on) lets a context end
    a commissioning only until CommissioningComplete is started; from there
    each exchange's response timeout bounds it
    (`controller/commissioner/commissioner.go:339-347`,
    `controller/controller.go:1143-1146` at v0.30.0)."

## 2. `OnSurfaceChanged`

go-fabric facts (v0.30.0): `gf:node/observers.go:99-118` — the observer runs
after the node recorded the change and "after the assembly's locks are
released"; changes are delivered one at a time in announcement order by one
goroutine at a time; a change announced while another goroutine delivers is
delivered by that goroutine, so it "may … run after the call that caused it
returned; with no delivery running, they run before it returns". Delivery:
`gf:node/surface_stability.go:300-334`.

This repo:

- The only observer is `fabricui/events.go:343-345`: it pushes one stream
  event and calls nothing on the node. It does not call the Aggregator, so
  the old deadlock never applied and no cascade exists. **No code change.**
- No test drives a real node's assembly and asserts `surface_changed`
  right after: `fabricui/handlers_surface_test.go:43-73` and
  `fabricui/misc_test.go:226-233` call the fake's `notify` themselves.
  The asserted order (`handlers_surface_test.go:61-65`,
  `surface_changed` before `endpoints_changed`) is the fake's.
- With a real node the order `surface_changed` → `endpoints_changed` now
  holds only while no other delivery runs. The page does not rely on it:
  both events reload the status and move `topologyEpoch` on their own
  (`ui/src/lib/store.svelte.ts:480-500`), and the notice clears on
  `endpoints_changed` alone.
- **Doc / comment (change recommended, Fable fact needed) — three places say
  "on the assembly's goroutine":**
  - `docs/contract.md:260-263` ("after the node recorded the change in
    `Surface().Changed` and on the assembly's goroutine").
  - `fabricui/handlers_surface_test.go:46-47` ("The node reports the change
    on the assembly's goroutine, after it recorded it (go-fabric
    node/observers.go:75-84)") — unpinned citation; the range is not
    `OnSurfaceChanged` at v0.30.0 (`:99-118`).
  - `fabricui/events.go:278-279` cites `node/observers.go:75-84` unpinned
    for "whichever assembly made it" — the statement holds, the range moved
    to `:99-118` at v0.30.0.
  - Fact line: "go-fabric (v0.30.0 on) delivers `OnSurfaceChanged` after
    the assembly's locks are released, one change at a time in announcement
    order; with no delivery running it runs before the call that caused it
    returns, otherwise the delivering goroutine runs it and it may come
    after that call returned (`node/observers.go:99-118` at v0.30.0)."
    For `docs/contract.md`: replace "and on the assembly's goroutine" by
    "after the assembly's locks are released — usually before the call
    that assembled returns, not always (go-fabric v0.30.0)"; add that
    `surface_changed` may therefore reach the stream after the route's
    `endpoints_changed`.

## 3. `BD-chip-Thermostat-Schedules`

go-fabric facts (v0.30.0): retired in `gf:surface/ahead.go:81-85`;
`Policies.Report()` lists `effectiveIDs()` (`gf:surface/profile.go:309-314`,
`gf:surface/ahead.go:118-122`), `Policies.Digest()` hashes them
(`gf:surface/policy.go:124-127`). `Report.Extensions` doc:
`gf:surface/policy.go:305-307`.

This repo — every reference:

| Where | What |
| --- | --- |
| `fabricui/support_test.go:629` | `sampleSurface()` builds the report with `surface.Policies{… Extensions: surface.NewExtensions("BD-chip-Thermostat-Schedules", "BD-chip-Thermostat-Events")}.Report()` — the fixtures' source |
| `contract/fixtures/node-status.200.json:39`, `node-status.200-attestation.json:32`, `node-status.200-config.json:40`, `nodes-status.200.json:26`, `nodes-status.200-registry.json:37`, `node-surface.200.json:206` | the recorded `extensions` |
| `contract/fixtures/node-surface.200.json:210` | `"policies": "4865d61a…"` — the digest, moves |
| `ui/src/lib/pages/node/Status.test.ts:114` | expects `"BD-chip-Thermostat-Events, BD-chip-Thermostat-Schedules"` |

No handler, page, doc or generated file names it (grep over `*.go`, `*.md`,
`*.yaml`, `*.ts`, `*.svelte`, `*.json` outside `notes/`, the bundle and
`internal/api`). `fabricui/handlers_node.go:130` copies `r.Extensions` as
it is.

**Change for the implementer:**

1. `fabricui/support_test.go:629`: replace `"BD-chip-Thermostat-Schedules"`
   by `"BD-chip-TimeSynchronization-Features"` (a live row at v0.30.0,
   `gf:cluster/core/ahead.go:21`), so the fixtures keep two extensions and
   the page's list join stays covered. Not: keep the retired ID — it would
   leave one extension now and move the fixtures again when go-fabric
   removes the ID (v0.31.0 at the earliest, `gf:changelog.md:70`).
2. Re-record the six fixtures (`go test ./fabricui -run <Test> -update`),
   review: only `extensions` and `policies` move.
3. `ui/src/lib/pages/node/Status.test.ts:114`: the new pair, sorted
   (`BD-chip-Thermostat-Events, BD-chip-TimeSynchronization-Features`).
4. `make contract-check`, `make web` only if a file under `ui/src/lib`
   moved (the test file alone does not land in the bundle — **unverified**).

Optional **doc**: `contract/openapi.yaml:2412` and `:3012` describe
`extensions` as "The enabled ahead-of-matter.js register IDs, sorted." Since
v0.29.0 the report leaves a retired ID out. Fact line: "go-fabric's surface
report lists the enabled register IDs except the retired ones
(`surface/policy.go:305-307` at v0.30.0)."

The pages offer no extension for selection (no `AheadRows` use, grep), so
`surface.ExtensionRetired` has no place here.

## 4. Encoder FAILURE, camera, `AssemblePending`, subscription panic log

No impact. The repo implements no `EncodeTLV` and imports neither `bridge`,
`endpoint`, `cluster/camera` nor `im` (import list of the non-test files:
`node`, `surface`, `schema`, `eligibility`, `contract`, `clock`, `device`,
`diag`, `thread`, `client/discovery`, `controller` and its `client`,
`commissioner`, `softwareupdate`, `topology`, `attestation`, `cluster/spec…`).
No test counts a log record named in the two sections (grep for
`report_panic`, `report_status_unacknowledged`, `cancel_to_winner`,
`step_failed`, `commissioning.aborted`: no hit).

## 5. Other Break/Behaviour lines

- `schema.SchemaSnapshotSHA256` moved (`gf:changelog.md:64`): not pinned
  here (grep: only `notes/reads/read-u7-gofabric-coverage.md:355`).
- Dependencies: go-fabric's `go.mod` lifts `golang.org/x/net` v0.63.0,
  `x/tools` v0.53.0, `modernc.org/sqlite` v1.63.0, `x/sys` v0.50.0,
  `x/sync` v0.25.0, `x/mod` v0.43.0, `modernc.org/libc` v1.80.1 (diff of
  the two `go.mod`). `go mod tidy` moves this repo's indirect requires;
  `make vuln licenses` to run.
- `client/discovery`: the adapter uses `Discover` and the identifier
  constructors only (`fabricui/gofabric/gofabric.go:471-497`), no
  `CommissioningRace`/`PASERace`/`Session.Cancel`. The Pair search's own
  behaviour when the caller's context ends after a candidate won PASE
  (`gf:changelog.md:67`) was not traced: **unverified**, no assertion here
  depends on it that I found.
- Request flags, Busy hold, chunk-missing subscriptions, the event order in
  `controller/client` (`gf:changelog.md:77`): no identifier of these is
  used; the controller event order fix can change the order of
  `controller` stream events inside one report — no test asserts an order
  across a report's events that I found (**unverified**).

## 6. API

go-fabric states: `make apidiff` reports one incompatible change v0.28.0 →
v0.29.0, the value of `schema.SchemaSnapshotSHA256`, and none v0.29.0 →
v0.30.0 (`gf:changelog.md:53`, `:15`). Not re-run, not compiled:
**unverified**. Identifiers this repo uses whose *behaviour* changed with an
unchanged signature: `controller.Controller.Pair`/`PairDiscovered` and
`PairOptions.CommissionTimeout` (item 1), `node.Observers.OnSurfaceChanged`
(item 2), `surface.Policies.Report` (item 3).

## Owner questions

1. The two description sentences (`timeout_seconds`, `extensions`) and
   `docs/contract.md:260-263`, `:966`: update with the bump? Recommendation:
   yes, in the same patch release (v0.16.1), text only, contract shape and
   version unchanged — the hosts cite these sentences.
2. Order: this repo first (go-fabric v0.30.0, v0.16.1), then go-ha2fabric
   and go-fabric-server take both; the server already runs this adapter on
   go-fabric v0.29.0 (its `origin/main` `8c76dbe`).

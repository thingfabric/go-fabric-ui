# Brief U13 — the Updates page (issues #107, #108)

Owner decisions 2026-12-07 (wizard; comments on #107 and #108):

- **D1** one page for both issues: a controller tab "Updates" — the fleet
  table of #108 on top, a "Stored images" section of #107 below.
- **D2** stored images are read-only (`Images.Find`); upload and delete stay
  in go-fabric-server. No writing route.
- **D3** per-node actions only; no "update all". "Check all" is the existing
  `POST /controller/updates/check`.
- **D4** live progress (option b) waits for go-fabric#714 and its release;
  not in this wave. Until then the page shows the queue's
  `transferred / length` as the node tab does
  (`ui/src/lib/pages/controller/node/Updates.svelte:77`). Keep the per-node
  progress in one place in the store so a later `transfer_progress` event
  can feed it.

Pin stays go-fabric v0.34.0 (no lift in this wave). Release 0.19.0,
contract 0.19.0, additive only (0 accepted breaks). `contract/previous/`
already equals v0.18.2's contract.

## Contract 0.19.0

1. `ControllerNodeSummary.software_version` — string, optional: the node's
   `NodeBasic.SoftwareVersion` (`fabricui/controller.go:530`), absent when
   empty. Filled in `nodeSummary` (`fabricui/handlers_controller.go`).
2. `ControllerCapabilities.update_images` (schema field next to
   `onboarding_codes`, same pattern) and Go `ControllerCapabilities.UpdateImages`.
3. `GET /controller/updates/images`, `operationId: listUpdateImages`,
   `tags: [controller]`, `x-admin: true`; 200 `StoredImageList`, 403, 500,
   501 (capability false, or `SoftwareUpdates()` nil, or the source does not
   implement the port below — answered without calling it, as the
   diagnostics routes do).
4. `StoredImageList { images: StoredImage[] }` (required). `StoredImage`:
   `filename` string, `vendor_id` / `product_id` 0..65535,
   `software_version` integer format int64 0..4294967295,
   `software_version_string` string, `min_applicable` / `max_applicable`
   optional int64 (absent when the header states none), `mode` enum
   `[prod, test, local]`, `size` int64, `specification_version` optional
   int64 (absent when 0). Required: all non-optional ones. Order: vendor,
   product, version descending (the handler sorts).

## Go port

- `fabricui.StoredImage` (fields as above, Go types: uint16/uint32/*uint32,
  `Mode string`, `Size int64`, `SpecificationVersion uint32`).
- Optional interface `fabricui.UpdateImageSource { Images(ctx) ([]StoredImage, error) }`,
  asserted on the `SoftwareUpdateSource` — **no method added to
  `SoftwareUpdateSource`** (Go API stays compatible). Error → 500 with the
  cause in the log, as other undeclared source errors.
- `fabricui/gofabric`: `ControllerOptions.Images *softwareupdate.Images`
  (doc: the same store the host passes as `controller.OTAConfig.Images`;
  nil: no image list, `update_images` false). `updates` implements
  `Images` via `Images.Find(ctx, softwareupdate.FindOptions{})`
  (`controller/softwareupdate/images.go:688` at v0.34.0; `StoredImage`
  `:60-76`; `Mode` `:37-43`). Capability true iff manager and Images are
  non-nil.
- Memory controller (`fabricui/memory_controller.go`): an image list for
  the fixtures, the e2e and the Playwright smoke.

## Pages

- New controller tab `updates` (`#/controller/updates`), between `nodes`
  and `inventory` in `ui/src/shell/App.svelte` `controllerTabs`; page
  `ui/src/lib/pages/controller/Updates.svelte`, exported from
  `ui/src/lib/pages/index.ts` (name without clash, see the comment at
  `index.ts:24`). Non-admin handling as the Nodes page.
- Fleet table, one row per node of `controller.nodes`: label / product,
  node id, current `software_version`, available version (last check),
  queue status badge + percentage, consent button per row (not while the
  node has a queue entry), the node's check error. "Check all" button;
  info toast when nothing is available. The last check result lives in the
  controller store, so a tab switch keeps it. "No OTA provider"
  (`updates.available` false) as the node tab's EmptyState.
- On `update` events with kind `done`, also reload the node list (the
  version changed).
- "Stored images" card only while `capabilities.update_images`: vendor /
  product (hex `0x%04X`), version string (number when empty), mode badge,
  size (human readable), applicable range; loaded on mount, a refresh
  button. Read-only.
- i18n keys in every locale (the coverage test reads all).

## Guards, docs, release files

- `make generate`, `make gen-types`, fixtures recorded with `-update` and
  reviewed; `make web` in the same commit as any `ui/src/lib` change.
- Tests: handler (admin gate, 501 paths, fixtures both sides), adapter
  (`Images` from a real `softwareupdate.Images` with stored images, sort),
  vitest for the page (rows, consent, check errors, images hidden without
  capability), Playwright smoke for the new page in the existing pattern.
- `docs/contract.md` (route table, capability, 0.19.0 line),
  `docs/embedding.md` (`ControllerOptions.Images`), `changelog.md`
  `[0.19.0]` (Added), `internal/version` + `ui/package.json` 0.19.0,
  `docs/reports/U13.md` in the fixed shape (hosts' obligations:
  go-fabric-server passes its `Images` store to `ControllerOptions.Images`).
- Local guard set of CLAUDE.md before reporting (`make ci`, `make race`,
  `make cover-check`, `make vuln licenses secrets`, `GOARCH=386 make build`,
  `make test-386`, `make notices-check version-check contract-check
  generate-check`, `make e2e-web`), background with a summary log.

## Out

Live progress (go-fabric#714), image upload/delete, "update all", the
node tab's own changes beyond sharing the store.

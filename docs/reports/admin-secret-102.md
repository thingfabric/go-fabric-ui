# Report admin-secret-102 — the host's admin secret (go-fabric-ui v0.18.0, contract 0.18.0)

Brief: `notes/briefs/2026-12-04-admin-secret-102.md` (issue #102). Branch
`feat/admin-secret`, cut from main `0eb60f8` (v0.17.0); the first commit
`c020f73` carries the brief. Local only: no push, no pull request, no tag.

## Per section

### 1. Shape — `c020f73`

`Options.AdminSecret string` (`fabricui/options.go`), one field beside
`Admin`, no helper. Set, `newHandler` keeps it as the token of token mode
(`handler.token`, `handler.secret = true`) and draws none. `isAdmin` is
unchanged in its modes; its comparison now runs `subtle.ConstantTimeCompare`
on the SHA-256 digests of both sides, so neither bytes nor length leak
(token mode included, behaviour the same). One decision point for the
status fields, `handler.statusAuth(admin)`: token mode `csrf_token`; host
mode `admin`; with the secret `admin` (the request's verdict, the Origin
check included) and `admin_secret: true`, no `csrf_token`. The node status
and the controller status (`controllerServer.statusAuth`) both use it.

Header, not cookie: a cross-site form or link cannot set a header, and a
cross-origin `fetch` that sets one needs a CORS preflight the handler
never grants, so the header needs no CSRF token; the Origin check of the
admin routes stays on top. A cookie travels with every cross-site request
and would need a CSRF token and SameSite rules. The secret reuses
`X-Fabric-UI-Token` (no second header): the client, the streams and a
host's own client already send it.

`Admin` and `AdminSecret` together: a start error (`NewHandler`, `Mount`),
not a precedence — two admin tests of which neither would be the one. A
secret with a byte outside visible ASCII (0x21–0x7e) is a start error as
well: a browser cannot send it as a header value. The error texts name an
offset, never the secret.

### 2. Secrets — `c020f73`

The secret is in no answer (walked, below), no log line (the walk's
`slog` buffer at debug level is searched), no fixture (the two fixtures
are the answers to a request without it) and no error text
(`TestAdminSecret_StartErrors`). `HostSecrets` and the onboarding codes:
see section 5a (the owner's decision opens them to the secret).

### 3. Contract — `c020f73`

`contract/openapi.yaml` 0.18.0: `Status.admin_secret`,
`ControllerStatus.admin_secret`, the descriptions of `csrf_token`, `admin`,
the admin paragraph of `info.description` and `getControllerStatus`.
`contract/previous/openapi.yaml` is release 0.17.0's
(`git show v0.17.0:contract/openapi.yaml`). `make generate`,
`make gen-types`. Fixtures `node-status.200-admin-secret` and
`controller-status.200-admin-secret`, recorded with `-update`
(`TestAdminSecret_Statuses`) and read: `admin: false`,
`admin_secret: true`, no `csrf_token`, the controller's identity empty.
Used on the TS side in `ui/src/lib/admin-secret.test.ts` and
`ui/src/shell/App.test.ts`. Docs: `docs/contract.md` (admin rights, the
open answers, the 0.18.0 entry), `docs/embedding.md` (the option row and
"The host's admin secret").

### 4. Web — `2b7f67e`

`ui/src/lib/api/client.ts`: a status with `admin_secret` puts the client
in secret mode; `admin !== true` there, or a 403 `forbidden` to a request
or a stream, drops the token sent (unless a newer one replaced it
meanwhile) and calls the listeners of the new optional
`FabricClient.onAdminSecret` with `required` (none sent) or `rejected`.
No status reload repairs a refusal in that mode (token mode's
`refreshToken` path is untouched). `ui/src/shell/AdminLogin.svelte` (new):
a password field and a submit; `App.svelte`: the stored secret
(`sessionStorage["fabric-ui.admin-secret"]`, try/catch) is set before the
probes; while a secret is needed the form takes the place of the pages
and the families' stream effects stay off; `login()` sets the entry,
reloads the served families' statuses and keeps the secret only when no
refusal came. Strings `shell.login.*` in `en` and `de`. `make web`.

### 5. Tests — `c020f73`, `2b7f67e`

Go (`fabricui/admin_secret_test.go`): `TestAdminSecret_EveryRoute` walks
every operation of the contract (`contractOps`, x-admin from
`contractAdminRoutes`), streams cut at 100 ms: without the secret (no
header, the request header alone, wrong, a prefix, one byte longer) every
x-admin route is 403 `forbidden` and no answer (body or header) carries
the secret or a `csrf_token`; with it no x-admin route is 403 and still no
answer carries it; the log carries it nowhere. `TestAdminSecret_Statuses`
(both fixtures; `/node/status`, `/nodes/second/status`,
`/controller/status` with none, wrong, right, right under a foreign
Origin), `TestAdminSecret_TokenModeUnchanged` (a drawn 32-digit token,
`csrf_token`, no `admin`/`admin_secret`; host mode untouched),
`TestAdminSecret_StartErrors`,
`TestAdminSecret_HostSecretsAndOnboardingStayHostMode`. TS:
`admin-secret.test.ts` (8 cases: required, sent, rejected by status, by a
403 without a reload, a newer entry kept, a stream's 403, unsubscribe),
`App.test.ts` (asks, refuses, keeps for the tab, header on the stream; a
stored secret; a stored stale secret dropped). Playwright: a second e2e
server with `FABRIC_UI_E2E_ADMIN_SECRET` (`playwright.config.ts`,
`TestServeE2EWeb`), `ui/e2e/login.spec.ts` (the status without a token,
the wrong and right entry, the header on the requests, the reload).

Bites: `statusAuth` returning the token with the secret —
`admin_secret_test.go:101: … GET /node/status: the answer carries a
credential` (and the per-node and controller statuses); `isAdmin`
admitting any token with the secret — `admin_secret_test.go:98: wrong
secret: GET /node/fabrics: 200 , want 403 forbidden`.

### 5a. Owner decisions on the two questions (2026-12-04) — `0a693bd`

- **The secret opens `HostSecrets` and the onboarding codes.**
  `handler.gated()` (`h.admin != nil || h.secret`) replaces the host-mode
  test in the status's `host_secrets` and in `onboardingServed`. A request
  carrying the secret gets `host_secrets` (the hook asked) and
  `capabilities.onboarding_codes` true with the inventory routes; without
  it or with a wrong one, `host_secrets` is absent, the hook is not
  asked and the inventory is 403. Token mode with a drawn token keeps
  both closed. The fixture `controller-status.200-admin-secret` was
  re-recorded (`onboarding_codes: true`). Test:
  `TestAdminSecret_OpensHostSecretsAndOnboarding` (also: neither the
  secret nor a host secret in the log).
- **At least 16 bytes**, a start error otherwise (`minAdminSecret`; the
  text names the bound, not the secret). Test: the `15 bytes` case and
  exactly 16 accepted.
- **Throttle per source** (`fabricui/attempts.go`): `secretGate` sits
  between the host check and the routes, active only with the secret. A
  request with `X-Fabric-UI-Token` from a source (`RemoteAddr` without
  its port) that sent `attemptLimit` (5) wrong secrets within
  `attemptWindow` (1 min from the first) answers 429
  `too_many_attempts` with `Retry-After` (seconds rounded up) before the
  secret is compared, so the right one waits too and the timing says
  nothing. A wrong secret is counted once per request (in the gate, not in
  `isAdmin`, which a request may run several times). A request without
  the header passes. The table is bounded at `attemptSources` (1024): a
  full table is swept of expired entries, and a source that still finds
  no room is counted in one shared overflow entry, which then throttles
  every such source together. The clock is `attemptLimiter.now`. The 429
  is answered at handler level (`statusWriter.pathLevel`, as 404/405), so
  the contract declares it once: problem code `too_many_attempts`
  (`Problem.code` enum, additive) and the `TooManyAttempts` response;
  `docs/contract.md` gains `problem-too_many_attempts`. The client drops
  a secret answered 429 and tells the listeners `throttled`
  (`AdminSecretNeed`); the form shows its own notice
  (`shell.login.throttled`, en and de). Tests: `TestAdminSecret_Throttle`
  (5 wrong, then the right secret from another port of the address: 429,
  `Retry-After: 55`; no header passes; another source passes; the
  window's end lifts it; 4 wrong stay below the limit),
  `TestAdminSecret_ThrottleTableBounded`; the route walk empties the
  table before each request. vitest: the 429 on a request and a stream,
  the shell's throttled notice. Docs: `docs/embedding.md`, the changelog.

Bites: the gate letting the right secret through while throttled —
`admin_secret_test.go:322: the right secret, throttled: 200  Retry-After
""`; `gated()` back to host mode only — `admin_secret_test.go:254: with
the secret: host_secrets null, hook asked 0 times`.

### 6. Release — `58f9cce`

`internal/version`, `ui/package.json` (and the lock's two lines),
`changelog.md` `[0.18.0]` (Added: the option, the login form; Hosts:
opt-in, token mode unchanged; the throttle and the 16 bytes added in the
rebase), `README.md` status, `CLAUDE.md` state
paragraph. Contract 0.18.0 is in `c020f73`, as the tree does it.

## Guards

The first run was at the earlier release commit `c740e27` (all exit 0).
After the owner's decisions, `0a693bd` was inserted before the release
(`c740e27` cherry-picked as `58f9cce`, changelog amended) and the full
set ran again, at HEAD `58f9cce` (before and after the run), on Linux, one run in the
background with a summary log:

- `make ci` — exit 0
- `make race` — exit 0
- `make e2e` — exit 0
- `make cover-check` — exit 0 (floors unchanged)
- `make vuln licenses secrets` — exit 0
- `GOARCH=386 make build` — exit 0
- `make test-386` — exit 0
- `make notices-check` — exit 0
- `make version-check` — exit 0 (0.18.0)
- `make contract-check` — exit 0 (no break; previous/ is v0.17.0's)
- `make generate-check` — exit 0
- `make dist-check` — exit 0
- `make e2e-web` — exit 0 (47 passed, the two login smokes among them)

`make web-install` ran before. Skipped: nothing of the pipeline's set.
The second run first failed `make secrets`: gitleaks took a test's wrong
secret literal for an API key; the literal is now "wrong" (folded into
`0a693bd`), and the whole set ran again from the start.
The report commit after it touches this file only: no second run.

## Differences from the brief

- The report is its own commit after the release commit (notes only, as
  in 85-closeout): the guards' HEAD is the release commit, which the
  report names.
- The secret travels in the existing `X-Fabric-UI-Token` header, not a
  new one.

## Decisions

- One field, `Options.AdminSecret string`; no `Admin` helper.
- Header over cookie, no CSRF token (above).
- `Admin` beside `AdminSecret`: a start error, not a precedence.
- Visible ASCII only and at least 16 bytes, start errors otherwise
  (owner, 2026-12-04).
- The statuses report `admin` per request with the secret, so the page
  checks an entry without touching an admin route.
- Digest comparison for both token modes.
- The secret opens `HostSecrets` and the onboarding codes (owner,
  2026-12-04); a drawn token does not.
- The throttle: 5 wrong per source per minute, 429 before the compare,
  the bounded table with a shared overflow entry (owner, 2026-12-04; the
  numbers mine). The source is the remote address only; no
  `X-Forwarded-For` (a client can set it).
- The login form replaces the pages (every page but the status needs the
  rights since 0.10.0); no stream opens while it shows.
- A refused entry is cleared from the field.

## Left out

- No throttle in token mode with a drawn token (128 random bits).
- No `Options` knob for the throttle's numbers.
- No log-out control: closing the tab ends the session.
- No secret-mode run of `FuzzMux` (its modes stay token and host mode).

## Questions

- Behind a proxy every request has the proxy's address, so one wrong
  user throttles all users of that proxy for a minute. Accept it (the
  docs tell such a host to weigh host mode), or add an option for a
  trusted forwarded address?

## Hosts' obligations

- go-fabric-server (#97): `fabricui.Options{…, AdminSecret: apiToken}`
  with `Admin` nil; drop the need for `--web-admin-unauthenticated` on
  loopback for the pages; the token must be visible ASCII and at least
  16 bytes. The status page then shows its `HostSecrets` to the secret's
  bearer.
- go-ha2fabric, openccu-loom: nothing (opt-in).

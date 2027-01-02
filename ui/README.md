# @thingfabric/fabric-ui

The web interface of [go-fabric](https://github.com/thingfabric/go-fabric)
nodes as a Svelte 5 library: the node pages, the UI kit they are built
from, design tokens named after Home Assistant's CSS variables with a theme
bridge for an Ingress panel, the API client generated from the contract,
and English and German catalogues. The Go module `fabricui` of the same
repository serves the API; its standalone shell is built from `src/shell/`.

```sh
npm install @thingfabric/fabric-ui
```

The package ships sources (`.svelte`, `.ts`), compiled by the host's Vite
build with `@sveltejs/vite-plugin-svelte`; `svelte` is a peer dependency.

## Embedding the pages

Provide the context once, above the pages, with the host's translator,
toast and confirm:

```svelte
<script lang="ts">
  import { createClient, createFabricUI, createTranslator, provideFabricUI, NodePair, NodeFabrics } from "@thingfabric/fabric-ui";

  const ui = provideFabricUI(
    createFabricUI({
      client: createClient("/api/v1", hostFetch), // the host's fetch: its auth, its base path
      t: createTranslator(() => prefs.locale, { en: hostEn, de: hostDe }), // or the host's own t
      toast: { info: toastStore.info, success: toastStore.success, error: toastStore.error },
      confirm: (o) => confirmStore.ask(o),
      routes: { pair: "#/node/pair" }, // where the pages link each other
    }),
  );
  ui.node.connect(); // the event stream; ui.node.close() and ui.nodes.close() on teardown
</script>

<NodePair />
```

A question belongs to the page that asked it: when that page goes (the user
opens another node), the options' `signal` aborts, and a dialog that
listens closes. A dialog that does not is answered into nothing: the page
takes the answer for no.

A question may want a text typed before it is confirmed: "Remove without the
device" asks for the device's name, or its id where the name does not say
which (`typed` of `ConfirmOptions`, v0.38.0).
The host's dialog then shows a field with the label `typed.label`, offers its
confirm button while `typedMatches(typed.text, input)` holds, and answers
with the input itself; for no it answers `false`, as always. The package
compares the text again. A dialog that does not know `typed` and answers
`true` confirms nothing: the page does nothing and says so in a toast. So
add the field before you take this version, or the action cannot be used:

```ts
confirm: (o) => (o.typed ? confirmStore.askTyped(o) : confirmStore.ask(o)), // string | false, or boolean
```

Without `confirm` the pages use the browser's own `confirm` and `prompt`.

Pages: `NodeStatus`, `NodePair`, `NodeFabrics` (with maintenance),
`NodeSelection`, `NodeEndpoints`, `NodeSurface` (the node's surface
report), `NodeDiagnostics`, `NodeTopology` (the node as a graph, v0.4.0;
routes key `topology`, the kit's `Graph`), `NodeEndpointDetail` (one
endpoint with its values, surface decisions and events, prop `endpoint`,
v0.5.0; routes key `endpoint`, the prefix the page appends the number to,
which the topology's endpoint refs and the endpoint list link to; the
kit's `EventList`). Each reads only the
context; none names a host concept. The selection page is driven by the
provider's schema (see the repository's `docs/provider.md`).

Controller pages (v0.2.0): `ControllerNodes` (with the tabs `list` and
`network`, prop `tab`, v0.4.1), `ControllerNetwork` (the network graph
alone, v0.4.1), `ControllerCommission`,
`ControllerSettings`, `ControllerDiagnosticsPage` (the controller's
diagnostics, contract 0.9.0, exported from v0.11.0; the name avoids the API
type `ControllerDiagnostics`), and `ControllerNode` with the props `nodeId` (the
16-digit hex `node_id_hex`) and an optional first `tab` (`overview`,
`endpoints`, `inventory` and `events` (v0.5.0), `attributes`, `acl`, `bindings`,
`window`, `icd`, `fabrics`, `updates`). They read `ui.controller` (`createControllerStore`); the
routes `controllerNodes`, `controllerCommission`, `controllerSettings`,
`controllerDiagnostics` and
the prefix `controllerNode` link them. `ui.controller.loadStatus()` sets
`present` to false on a 404: the host serves no controller.

`Operation` (v0.5.0): the daemon's version, log level and log, beside both
families (routes key `operation`); it answers its empty state when the host
serves no operations port (503). It reads the log stream through the
context's `subscribeLog(onRecord, onDenied, onState, onRing)` (default
`subscribeLogStream` on `client.logStreamUrl()`): `onDenied(code)` says that
the stream was refused, which the default opens again after a while;
`onState` is the connection's state, and `onRing` takes the ring's records
after a gap as one list (v0.38.0). A host's own `subscribeLog` hands the
ring's records on after a gap in its stream, as the default does; the page
drops the ones it has. `NodeEcosystemHints` is the pairing hints card
`NodePair` renders below its flow.

Several device nodes (v0.5.0): `client.nodes()` lists them, the default
first; `client.forNode(key)` is the client of one node's routes
(`/nodes/{key}/…`, the token shared), and `routesForNode(routes, key)` the
node family's routes under `#/node/<key>/…`. A host gives each node's
pages a context of their own: `createFabricUI` (or the shell's
`NodeScope`) with that client and a `createNodeStore` on it.

The node registry (v0.6.0): the context's `nodes` store holds the list
(`list`, `loaded`, `find(key)`, `load()`) and the registry's writes
(`create(label)`, `rename(key, label)`, `remove(key)`, each reloading the
list; the client's `createNode`, `renameNode`, `deleteNode`). A node
context's stream reloads it on `nodes_changed` (pass `onNodesChanged` to a
`createNodeStore` of your own, and the context's `unsaved`). A list that
could not be read keeps what it held, sets `error` and is asked for again
(v0.38.0). `NodeStatus` shows the node's
configuration block (`Status.config`) and, for a managed node, the rename
and delete card with the ecosystem hint for several nodes.

### Translator

`t(key, vars)` is the host's. `createTranslator(locale, extra)` builds one
over the package's catalogues (`catalogs.en`, `catalogs.de`, keys
`node.*`, `controller.*`, `graph.*`, `events.*`, `inventory.*`, `operation.*`, `shell.*`, `common.*`) plus the host's own; a `locale` getter that reads
reactive state re-renders the pages on a language switch.

### Stylesheet

The pages use Tailwind CSS 4 utilities on the `--ha-*` tokens. In the
host's stylesheet, after Tailwind:

```css
@import "tailwindcss";
@import "@thingfabric/fabric-ui/theme/tokens.css";
@source "../node_modules/@thingfabric/fabric-ui/src/lib";
@custom-variant dark (&:where(.dark, .dark *));
```

`.dark` on `<html>` switches the dark tokens; `data-skin="ha"` on `<html>`
resolves the tokens from Home Assistant's variables. `applySkin("ha")` and
`startHaBridge()` (from `@thingfabric/fabric-ui/theme`) do both inside an
Ingress frame and are inert elsewhere. A host on a skin of its own (any
other `data-skin`, or none) keeps the standalone tokens; the HA skin's
extras (`accent-color` and `color-scheme` on native controls,
`--ha-on-primary-color` from Home Assistant's `--text-primary-color`) apply
only under `data-skin="ha"`. Status text reads `--fui-<status>-text` and a
filled button `--fui-primary-fill`, `--fui-error-fill` (and their
`-hover`) under `--fui-on-primary`, `--fui-on-error` (v0.12.0): each
reaches 4.5:1 in every palette, and a host sets an exact value through the
same name with `-color` appended (`--fui-primary-fill-color`, …). The standalone shell sets the HA skin and the
mode in a pre-paint script (`src/shell/index.html`) so the first frame
already wears them; a host that wants the same does it in its own
`index.html`.

The same stylesheet works adopted in a shadow root: every block also names
its `:host` form. There the custom element is the anchor, because it cannot
see `<html>` — the host sets `class="dark"` and `data-skin="ha"` on the
element itself and mirrors them from the page. Tailwind's `dark:` variant
(the `@custom-variant` above) does not cross the shadow boundary; a host in
a shadow root adapts that selector itself.

### Event stream

`ui.node.connect()` opens `GET /node/stream` through `fetch`, with the
client's request headers (`client.openStream`, contract 0.10.0). A host
with a hub of its own feeds it instead:

```ts
import { subscribeStream } from "@thingfabric/fabric-ui/client";

createFabricUI({ client, subscribe: (onEvent) => hub.on("fabric-ui", onEvent) });
// or bridge the stream into the hub:
const close = subscribeStream(client.streamUrl(), (ev) => hub.publish(ev.type, ev.data), client.openStream, {
  onCheck: (id) => void client.streamAlive(id),
});
```

`ui.controller.connect()` opens `GET /controller/stream` the same way;
`subscribeControllerStream` and the `subscribeController` option of
`createFabricUI` are its twins, and the log (`subscribeLogStream`) the
third.

The third argument of the `subscribe*` functions is an
`EventSourceFactory`. Left out, it is the browser's `EventSource`, which
sends no request header: the node stream then carries what a request
without admin rights receives (`nodes_changed`, `window_opened`,
`window_closed`), and the controller and log streams answer 403. Pass
`client.openStream`, or `fetchEventSource({ headers, fetch })` for a
client of the host's own; either sends `X-Fabric-UI: 1`
(`REQUEST_HEADER`) and, to a base of the page's own origin, the admin
token. A host's own client or factory sends the same header on every
request. A 503 `too_many_streams` is opened again after its `Retry-After`.
A subscription the server refuses with 403 (`onDenied`) or answers with 404
(`onGone`, v0.38.0) has ended. The stores then ask for the status after 5
and 10 seconds, every 30 seconds for some minutes and every 5 minutes after
that, and at once when the page is shown or the network is back. They open
the stream again once the right, or the node, is back; where the server
takes an admin secret the user is asked instead.

When the server runs out of places for streams it asks the open ones who is
still there, with the event `stream_check` (contract 0.31.0), and ends the
oldest that do not answer within 4 seconds. The stores and the default
`subscribeLog` answer. A host that reads a stream itself answers too:

```ts
subscribeStream(url, onEvent, client.openStream, { onCheck: (id) => void client.streamAlive(id) });
```

### Connection state

From v0.38.0 a stream read through `fetch` that says nothing for 30 seconds,
heartbeats included, counts as dead and is opened again (`silenceMs` of the
`subscribe*` options; 0 turns it off). One that has said nothing since it
was opened, because a proxy holds the bytes back, is opened again after
pauses that grow to 5 minutes. The browser's `EventSource` hides the
heartbeats and is not watched.

`ui.node.live` and `ui.controller.live` say what that means for what is
shown, as `{ state, asOf }`:

| `state` | What is shown |
| --- | --- |
| `unknown` | nothing is known of the connection: no stream is open, or the host's channel does not say |
| `connecting` | the stream is being opened, or what was missed is being read |
| `open` | current: what was missed has been read |
| `lost` | as of `asOf` (ms since the epoch, or null); reads are repeated until the server answers |

A host with a channel of its own reports its state through the third
argument of `subscribe` and `subscribeController`, and calls the second when
it is open again after a gap:

```ts
createFabricUI({
  client,
  subscribe(onEvent, onResync, onState) {
    return hub.on("fabric-ui", {
      event: onEvent,
      open: () => {
        onState?.({ state: "open", lastAlive: Date.now() });
        onResync?.(); // what was missed is read again
      },
      lost: (lastMessageAt) => onState?.({ state: "lost", lastAlive: lastMessageAt }),
    });
  },
});
```

A channel that never calls `onState` stays `unknown`, and no notice is
shown. One that reports it has to notice a silent connection itself.

### Requests

The client sends `X-Fabric-UI: 1` on every request, and the admin token
(`X-Fabric-UI-Token`, token mode) on every request to a base of the page's
own origin; a base on another origin never receives the token. A request
to the page's own origin has `mode: "same-origin"`, so a redirect to
another origin fails instead of taking the token along; a host whose fetch
sends the API's requests elsewhere names that origin in the base. Without
admin rights most routes answer 403 `forbidden` (contract 0.10.0): the
shell shows the node family's status and pairing only, and a page whose
routes are refused shows a notice (`DeniedState`) instead of an error.

Every request ends (v0.38.0). Without an answer it rejects with a
`NoAnswerError` (`isNoAnswer(err)`), whose `reason` is `limit`, `network` or
`aborted`. Its `write` says that the request may have changed something: read
again, and never repeat it unasked.

| Kind | Limit |
| --- | --- |
| `status`, `ping` | 15 s |
| `list`, `short_write`, `diagnosis`, `update_check` | 30 s |
| `link_plan`, `topology` | 45 s |
| `link_check` | 75 s |
| `device_read`, `device_write` | 120 s |
| `long_write`, `commission`, `link_operation` | 150 s |
| `interview` | 300 s |
| `discovery` | 15 s |
| `wake`, a request that waits for a sleeping device | 1050 s, an interview 1230 s |

A wait the request asks of the server comes on top: a link's `wait_seconds`, the
search's `timeout`, and a commissioning's search and steps (780 s where the
request names none). An `update_check` at its limit is no failure: the page
stops waiting, the request stays open so that the check runs on, and
`ui.controller.checking` stays true until it has ended.
`createClient(base, fetch, { limits: { list: 10_000 } })` sets limits
(`Infinity`: none), `{ limits: false }` none at all.
`client.withSignal(signal)` is the same client with requests that end with
the signal, and with those it had.

### Long requests

Over HTTP/1.1 a browser has few connections to one origin (six in Chromium),
and an open request or event stream keeps one. A context therefore means to
keep at most two long requests open. One more closes the oldest whose work the
server is known to go on with; its end is then reported all the same.

| Counted | Closed |
| --- | --- |
| a request that waits for a sleeping device | once the server has shown its operation; never one that opens a commissioning window, as its codes go to nobody else |
| a commissioning | once the server has shown its operation (contract 0.31.0) |
| the set-up and the removal of links | once the server has shown its operation |
| an update check | after the 30 s the page waits for it, from contract 0.31.0 on; before, never, as it ends with its request |
| the watch of a link's try | never: nothing else tells its end; it takes a minute at most |

Where none can be closed, no wait for a sleeping device is offered, and the
notice says why. The others are sent all the same. After a closed request only
the values of its answer are missing (`ui.wake.released(err)`). A request a
host sends through the client itself is not counted. All tabs share the
browser's connections, which a context cannot see; a host that serves its page
over HTTP/2 is free of the limit.

### Requests to a sleeping device

The server refuses a request to a battery device between two check-ins
(`node_asleep`, contract 0.31.0). The pages send through `ui.wake`, which
offers to send it when the device wakes: the server then holds it for up to
15 minutes, also when the page is left, and shows its end for 15 minutes more.
The host renders the notice for it once, in the frame around the pages, so
that the time left and the cancel stay in sight on every page:

```svelte
<script>
  import { WakeNotice } from "@thingfabric/fabric-ui/kit";
</script>
<WakeNotice />
```

It sticks to the top of the element it stands in (`z-index` 30), so that
element spans the pages, and a dialog of the host goes above it.

Without the notice, or on a server without `capabilities.wake_operations`,
nothing is offered and the pages show the refusal. A host's own
`subscribeController` passes `wake_progress` on as every event; without it the
end is found by reading the list every 15 seconds.

A page or a host sends one of its own so:

```ts
try {
  await ui.wake.run({ kind: "invoke", node, what: "Unlock" }, (client, op) => client.invokeCommand(node, req, op));
} catch (err) {
  if (!ui.wake.told(err)) show(err); // told: the notice reports it
}
```

A third argument, `settle`, is called once the device has done it, also when the
page was left or the answer was lost: what was typed for the request is dropped
there, not after the `await`.

`what` is shown as it is and names the request, never a value or a secret. An
end that the server does not know any more is reported as not known, not as
"nothing was sent".

### Unsaved input

What the user typed and no request has sent yet is in `ui.unsaved`
(v0.38.0), not in the page: a page that is hidden, refused or replaced by an
error loses none of it. `any(scope?)` says whether there is some (reactive),
`names(scope?)` what, in the page's language and never a secret, and
`discard(scope?)` drops it. Without a scope `discard()` drops everything
held, also what does not count as unsaved, such as a pairing code on its way
to a device. It is in memory only.

The pages own no `beforeunload` and no router. The standalone shell asks
before a change of the page and before the window goes; a host with a router
of its own asks in its guard:

```ts
router.beforeEach(async (to) => {
  if (!leavesFabricPages(to) || !ui.unsaved.any()) return true;
  if (!(await confirmStore.ask({ title: "Leave?", body: ui.unsaved.names().join(", ") }))) return false;
  ui.unsaved.discard();
  return true;
});
window.addEventListener("beforeunload", (e) => {
  if (ui.unsaved.any()) e.preventDefault();
});
```

A host with a `createNodeStore` of its own per node passes it
`unsaved: ui.unsaved`; the store holds the pending selection there.

### Version notice

An open page outlives an update of its server. `ui.version` compares the
package's version (`UI_VERSION`) with the `ui_version` of each status
(contract 0.31.0): `{ page, server, relation }`, where `relation` is
`unknown` (a server before 0.31.0), `current`, `behind` (the server is newer
by at most one minor version), `stale` (by more, or by a major version) or
`ahead` (the server is older). `ui.reload()` asks once if there is unsaved
input and then calls the option `reload`, by default `location.reload()`. A
host whose page is more than these pages passes its own.

### Sign-out

What an administrator's requests put into the stores (pairing codes,
fabrics, selection, nodes, credential names, updates, the log) goes as
soon as a status no longer grants the right (`adminDenied` of `ui.node`
and `ui.controller`), and the pages show their notice. Unsaved input and
the operations begun here (a commissioning, links, requests that wait) are kept and not shown,
as the right may be missing for a moment only. The page learns of
another user only with the next status, so a host that keeps one context
across users — a module-level `createFabricUI` in an application with its
own login — calls `ui.reset()` at every sign-out:

```ts
function onLogout() {
  ui.reset(); // empties the stores, forgets the token and the unsaved input, closes the streams
}
```

A session that ended by itself, for a user who will sign in again, is
`ui.suspend()` (v0.38.0): as `reset()`, but it keeps the unsaved input and
the ids of running operations. For another user call `reset()`.

At the teardown a host calls `close()` on `ui.node`, `ui.controller` and
`ui.nodes`: reads under way end, and nothing is sent any more.

After the next sign-in `ui.node.loadStatus()` (and
`ui.controller.loadStatus()`), or `connect()`, starts again. A host with a
`createNodeStore` of its own per node calls that store's `reset()` or
`suspend()` too. A
context built per login needs only those `close()` calls.

## Licence

Apache-2.0 (`LICENSE`). A file with a portion of another project names it in
its head; `THIRD-PARTY-NOTICES.md` lists the projects with their notices.

## Developing

```sh
npm ci
npm run dev       # the shell on :5174, /api proxied to FABRIC_UI_API (default http://localhost:8080)
npm run check     # svelte-check
npm test          # vitest: pages, kit, client against the contract fixtures, the contract guard
npm run gen:types # regenerate src/lib/api/schema.gen.ts from ../contract/openapi.yaml
npm run build     # the shell into ../fabricui/dist (committed; make dist-check guards it)
```

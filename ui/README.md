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
  ui.node.connect(); // the event stream; ui.node.close() on teardown
</script>

<NodePair />
```

A question belongs to the page that asked it: when that page goes (the user
opens another node), the options' `signal` aborts, and a dialog that
listens closes. A dialog that does not is answered into nothing: the page
takes the answer for no.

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
context's `subscribeLog` (default `subscribeLogStream` on
`client.logStreamUrl()`); its optional second argument, `onDenied(code)`,
tells the page a refused stream ended (v0.12.0). A host's own `subscribeLog`
delivers the ring's records again after a gap in its stream, as the default
does; the page drops the ones it has. `NodeEcosystemHints` is the pairing hints card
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
`createNodeStore` of your own). `NodeStatus` shows the node's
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
const close = subscribeStream(client.streamUrl(), (ev) => hub.publish(ev.type, ev.data), client.openStream);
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
request. A stream refused with 403 is not reopened (`onDenied` says
why); a 503 `too_many_streams` is reopened after its `Retry-After`.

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

### Sign-out

What an administrator's requests put into the stores (pairing codes,
fabrics, selection, nodes, credential names, updates, the log) goes as
soon as a status no longer grants the right (`adminDenied` of `ui.node`
and `ui.controller`), and the pages show their notice. The page learns of
another user only with the next status, so a host that keeps one context
across users — a module-level `createFabricUI` in an application with its
own login — calls `ui.reset()` at every sign-out:

```ts
function onLogout() {
  ui.reset(); // empties the stores, forgets the token, closes the streams
}
```

After the next sign-in `ui.node.loadStatus()` (and
`ui.controller.loadStatus()`), or `connect()`, starts again. A host with a
`createNodeStore` of its own per node calls that store's `reset()` too. A
context built per login needs only `close()`.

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

// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from matter.js, Copyright 2022-2026 Matter.js Authors, Apache-2.0. Portions derived from matterjs-server, Copyright 2025-2026 Open Home Foundation, Apache-2.0.

// Generated from contract/openapi.yaml by `npm run gen:types`. Do not edit;
// src/lib/api/schema.test.ts fails when this file is stale.

export interface paths {
    "/node/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Health, counts and the commissioning window. */
        get: operations["getNodeStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/fabrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The commissioned fabrics. */
        get: operations["listFabrics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/fabrics/{index}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove one fabric. */
        delete: operations["removeFabric"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/pairing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The pairing codes — of the window this handler opened while it is open, else the configured ones. */
        get: operations["getPairing"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/pairing/window": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Open a commissioning window.
         * @description Opens a commissioning window and answers with its codes. While a
         *     window is open it answers 409, with one exception (0.17.0): where
         *     the host sets `Options.ReplaceOwnWindow`, the node's own window —
         *     the one an uncommissioned node opens at start, the one go-fabric
         *     reopens after a fresh window closed, or one this route opened
         *     whose duration has passed — is replaced by the requested one. A
         *     window this route opened that still runs, and an administrator's
         *     window, are still answered 409. The replacement is decided after
         *     the request's admission, body, duration and topology checks, so a
         *     request refused there (403, 400, 503) leaves the window open; it replaces the window in
         *     place, so the stream reports one `window_opened` and no
         *     `window_closed`.
         */
        post: operations["openWindow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/pairing/window/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Close the open commissioning window.
         * @description Closes the open window. When it is a window on fresh credentials
         *     (`window_kind` `basic`) on a node without a fabric, go-fabric then
         *     reopens the node's own window on its configured codes, as when such
         *     a window expires (stated from 0.11.0, not new): `GET /node/status`
         *     reports `window_kind` `own` and `GET /node/pairing` the configured
         *     codes. A second close closes that window too; the close of the
         *     node's own window (`ConfiguredWindow`, or that second close) leaves
         *     no window open. A host that wants no window it did not open sets
         *     go-fabric's `Commissioning.WindowOnDemand`.
         */
        post: operations["closeWindow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/endpoints": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The bridged endpoints a controller sees.
         * @description `endpoints` are the bridged endpoints of the node's topology
         *     (go-fabric `Node.Topology`), each device followed by its parts.
         *     `structural` (0.5.0) are the endpoints no bridged device declares —
         *     the root and the Aggregator — from the node's endpoint tree
         *     (go-fabric `Node.Endpoints`), root first, then by number.
         */
        get: operations["listEndpoints"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/endpoints/{ep}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        /**
         * One endpoint the node serves, with its attribute values (0.4.1).
         * @description Read through the node's own read path (go-fabric `Node.ReadCluster`),
         *     as a controller's read reaches it, without access control: the
         *     Descriptor's DeviceTypeList, TagList and PartsList, the FixedLabel
         *     and UserLabel entries, and every server cluster of its ServerList
         *     with its revision, feature map, attribute values (JSON by field
         *     name), data version and the names go-fabric's schema gives its
         *     attributes, commands and events. An attribute whose read failed
         *     carries the IM `status` it was answered with and no `value` (0.5.0,
         *     go-fabric `AttributeValue.Status`). The endpoint's parent, parts,
         *     device types, name and scope come from the node's endpoint tree
         *     (go-fabric `Node.Endpoints`, 0.5.0). `decisions` are the surface
         *     report's decisions on this endpoint. The root endpoint and the
         *     Aggregator answer too. 404 for an endpoint the node does not serve,
         *     503 before the node started.
         */
        get: operations["getEndpointDetail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/endpoints/{ep}/events": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        /**
         * The events the node's event log holds for one endpoint (0.4.1).
         * @description The records a controller's event read is answered from (go-fabric
         *     `Node.Events` with the endpoint's filter), oldest first: the log is
         *     bounded and volatile, emptied when the node stops. An endpoint no
         *     longer served keeps the events it emitted while the log holds them,
         *     so an unknown endpoint is an empty list, not 404. Not the
         *     diagnostic trace of `GET /node/events`.
         */
        get: operations["listEndpointEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/surface": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The node's surface report.
         * @description go-fabric's `surface.Report` of the node in go-fabric's own JSON
         *     encoding (`surface.Report.MarshalJSON`): the effective surface per
         *     endpoint, the decision ledger, the withheld elements and the
         *     surface changes announced in this process. Element and cluster ids
         *     are lowercase `0x` hex strings, as wide as their kind (a device
         *     type four digits, everything else eight).
         */
        get: operations["getNodeSurface"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The open secure sessions and the session-id occupancy. */
        get: operations["listSessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/topology": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The node as a graph — its bridge, its fabrics and the sessions on them.
         * @description Built from go-fabric's `Topology`, `FabricInfos` and
         *     `SessionDiagnostics`: the node, its Aggregator, the bridged devices
         *     and their parts (`contains`), each fabric with the sessions on it
         *     (`contains`) and every session to the node (`session`). A PASE
         *     session (fabric index 0) hangs on the node without a fabric. Node
         *     ids are `node`, `ep:<n>`, `fabric:<index>`, `session:<id>`.
         *     Subscriptions are counts per session. 503 while the host serves no
         *     node or the node has not assembled its endpoints.
         */
        get: operations["getNodeTopology"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/mdns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The live DNS-SD advertisement and its diagnosis. */
        get: operations["getMdns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/mdns/reannounce": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Announce the node's DNS-SD records now.
         * @description Publishes every advertised service once per interface, with the
         *     goodbyes of the addresses that left (go-fabric
         *     `Node.TriggerReannounce`, 0.7.0) — for an operator who changed the
         *     network and does not want to wait for the advertiser's schedule. A
         *     no-op on an advertiser that cannot reannounce; 204 either way.
         */
        post: operations["reannounce"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/compatibility": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The commissioned ecosystems and known incompatibilities. */
        get: operations["getCompatibility"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The pairing, session and discovery trace, newest first. */
        get: operations["listDiagnosticEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/diagnostic-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The node's kept diagnostic reports, newest first (0.24.0).
         * @description The heads of the reports go-fabric keeps for the node
         *     (`Node.DiagnosticReports`, go-fabric v0.40.0): its pairings as a
         *     commissionee, its fabrics' reachability, its composition changes,
         *     the commands an endpoint answered, its software updates and its
         *     starts, the newest of each kind (go-fabric keeps 20 per kind, across
         *     restarts). `kind` narrows the list to one kind, `fabric_index` to
         *     the reports of one fabric, `endpoint` to the command reports of one
         *     endpoint. An unknown kind lists nothing. `diagnose_kinds` (0.25.0)
         *     names the host's own kinds the node's report source cuts on
         *     demand beside go-fabric's (`POST`); absent when it cuts none.
         *     (0.26.0) While the node is pending, the host's report source
         *     (`Options.NodeReports`, `NodeEntry.Reports`) is listed when the
         *     host set one — a failed start's report, say; without one, 503
         *     `node_pending` as every node route.
         */
        get: operations["listDiagnosticReports"];
        put?: never;
        /**
         * Cut a diagnostic report now (0.24.0).
         * @description Runs one of the node's on-demand diagnoses and answers the report
         *     it kept, in the full variant: `reachability` of the fabric
         *     `fabric_index` (go-fabric `Node.DiagnoseReachability`, with its
         *     probes), `composition` (`DiagnoseComposition`), `command` of the
         *     endpoint `endpoint` since `since` (`DiagnoseCommand`), `update` —
         *     the node's own update as a requestor (`DiagnoseOwnUpdate`), or with
         *     `node_id_hex` and `fabric_index` that requestor's update from the
         *     node's own OTA provider (`DiagnoseUpdate`) — and `startup`, a
         *     self-test (`DiagnoseStartup`) — and (0.25.0) a kind of the host's
         *     own that the node's report source declares (the list's
         *     `diagnose_kinds`), with the members the host's kind takes. The
         *     stream reports the new report as `diagnostic_report`. 400 for a
         *     kind the node does not cut or a member its kind does not take; 404 for a fabric, endpoint or
         *     requestor the node neither serves nor recorded; 501 when the node
         *     keeps no recorder for the kind. (0.26.0) While the node is
         *     pending, the host's report source decides when the host set one:
         *     it may cut a kind of its own, and its refusal of go-fabric's kinds
         *     (the pending node's) answers 503 `node_pending`; without one, 503
         *     `node_pending`.
         */
        post: operations["diagnoseNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/diagnostic-reports/{report}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A diagnostic report's id as the report list names it (0.24.0). */
                report: components["parameters"]["ReportID"];
            };
            cookie?: never;
        };
        /**
         * One diagnostic report, as JSON or Markdown, in the full or the public variant (0.24.0).
         * @description The report in go-fabric's renderings (`diagreport.Report.JSON` and
         *     `Markdown`): `format=json` (the default) is the report of schema
         *     `go-fabric.diagreport/v1`, `format=markdown` its issue text — the
         *     diagnosis, the steps to try and the evidence first, then the
         *     attempt with the schema version and the code. `variant=public` (the
         *     default) replaces every identifier by a hash stable within the
         *     report and is fit for a public issue; `variant=full` is the report
         *     as recorded: no secret, but every identifier, for the operator and
         *     an assistant they trust. The answer carries `Content-Disposition:
         *     attachment` with a file name of the kind, the id and the variant.
         *     404 for an id the node does not keep. (0.26.0) While the node is
         *     pending, read from the host's report source when the host set one;
         *     without one, 503 `node_pending`.
         */
        get: operations["getDiagnosticReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/exposure/schema": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** How the selection page shows the host's items. */
        get: operations["getExposureSchema"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/exposure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Every item the host could expose. */
        get: operations["listExposure"];
        /**
         * Apply a batch of item changes and reassemble the endpoints.
         * @description An entry with `seen` (0.31.0) is written only while the item is as
         *     the page showed it: when another one changed it meanwhile the whole
         *     batch is refused with 409 `conflict`, nothing is written and `items`
         *     carries the present state of the outdated entries. An entry is
         *     outdated when the stored `enabled` is neither the seen nor the
         *     wanted one, or when it renames and the stored name is neither the
         *     seen nor the wanted one; so a batch sent again after a lost answer
         *     passes. 500 with `applied`: the host failed part of the way, the
         *     first `applied` updates are stored and `reassembled` says whether
         *     they are in effect.
         */
        put: operations["applyExposure"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/exposure/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The items as a batch of changes would leave them; nothing is written.
         * @description 409 `conflict` as `applyExposure` answers it (0.31.0).
         */
        post: operations["previewExposure"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/maintenance/reassemble": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Rebuild the endpoints from the host's current selection; pairings are untouched. */
        post: operations["reassemble"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/maintenance/factory-reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Remove every fabric. The body must name the action.
         * @description An open commissioning window other than the node's own, one an
         *     administrator or the pairing page opened, is closed with the
         *     fabrics (0.30.0): its code no longer pairs the node. A fabric that
         *     joins meanwhile is removed too. 500 when one stays.
         */
        post: operations["factoryReset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/maintenance/erase": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Erase the node — its store and endpoint records — and end it. The body must name the action.
         * @description The host's erase (0.7.0, `Options.Erase`): go-fabric
         *     `Node.FactoryReset` removes every fabric, stops the node and erases
         *     what it persisted; the node is single-use, so the host builds a new
         *     one on the erased store or restarts. `Status.erase` says whether the
         *     host wires it. Unlike `POST /node/maintenance/factory-reset`, which
         *     removes the fabrics and keeps the node running, this ends the node:
         *     until the host brings one back, the node routes may answer with the
         *     old node's state or fail. 501 `not_implemented` when the host wires
         *     no erase.
         */
        post: operations["erase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/node/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Server-sent events.
         * @description `event:` is one of fabric_added, fabric_removed, fabric_updated,
         *     commissioning_complete, window_opened, window_closed,
         *     endpoints_changed, exposure_changed, surface_changed,
         *     session_opened, session_closed, subscriptions_changed,
         *     attribute_changed, cluster_event, health_sample, diagnostic_event,
         *     nodes_changed, diagnostic_report; `data:` is the JSON payload
         *     (`FabricEvent`, `WindowEvent`, `{}`, `ExposureEvent`,
         *     `SurfaceChangedEvent`, `SessionEvent`, `AttributeChangedEvent`,
         *     `EventRecord`, `HealthSampleEvent`, `DiagnosticEvent`,
         *     `NodesChangedEvent`, `DiagnosticReportSummary`).
         *     diagnostic_report (0.24.0) is every report the node keeps from now
         *     on (go-fabric `Node.OnDiagnosticReport`): its head, as `GET
         *     /node/diagnostic-reports` lists it.
         *     fabric_added (an AddNOC installed the fabric), fabric_updated (an
         *     UpdateNOC, UpdateFabricLabel or SetVIDVerificationStatement changed
         *     it; `FabricEvent` as fabric_added) and commissioning_complete (a
         *     CommissioningComplete succeeded; `FabricEvent` with `fabric_index`
         *     alone) are go-fabric's node.Observers OnFabricAdded,
         *     OnFabricUpdated and OnCommissioningComplete (0.7.0): a
         *     commissioning reports fabric_added, then commissioning_complete.
         *     cluster_event (0.7.0) is every event a cluster server emitted and
         *     the node's event log recorded (node.Observers.OnEvent), in the
         *     shape of `GET /node/endpoints/{ep}/events`.
         *     nodes_changed (0.6.0) follows `POST /nodes`, `PUT
         *     /nodes/{node}/label` and `DELETE /nodes/{node}` on every node's
         *     stream, with the keys of the nodes created, renamed or deleted: a
         *     page reloads `GET /nodes`.
         *     attribute_changed (0.4.1) names the attributes that changed, never
         *     their values: a page refetches what it shows.
         *     health_sample (0.5.0) is every verdict of the node's health probe
         *     (go-fabric `Node.OnHealthSample`); diagnostic_event (0.5.0) is every
         *     entry the node adds to the trace `GET /node/events` serves (go-fabric
         *     `Node.OnDiagnosticEvent`), in the same shape.
         *     session_opened reports CASE sessions only (go-fabric
         *     node.Observers.OnSessionOpened); a PASE session is not reported, and
         *     session_closed and subscriptions_changed follow only a session
         *     session_opened reported.
         *     A comment line arrives every 15 s. No payload carries a passcode.
         *     A request without admin rights receives `nodes_changed`,
         *     `window_opened` and `window_closed` (`x-non-admin-events`, 0.10.0) and
         *     `stream_check` only;
         *     a host's own events reach admin requests only.
         *     The stream is served while the node is pending (0.23.0) and ends
         *     when the node's state moves (pending to running, running to
         *     pending, a new pending reason) or the host swaps the node: a page
         *     reconnects and reads the status again. While pending it carries
         *     `diagnostic_report` from the host's report source when the host
         *     set one (0.26.0).
         *     The stream of a client that falls 1024 events behind ends too
         *     (0.30.0), so no event is lost unnoticed: the client reconnects and
         *     reads again what it shows. `stream_check` (0.31.0, `StreamCheck`)
         *     comes only while every place of the request's class is taken and
         *     another stream wants one: the client answers it once, with
         *     `POST /stream/alive`, and keeps its place. Of the clients that do
         *     not answer within 4 s the oldest give theirs away: their streams end.
         *     A 404 `not_found` of `/nodes/{node}/stream` is final: the node is
         *     gone, and the page reads `GET /nodes`. `nodes_changed` also follows
         *     a creation or deletion that failed after the host wrote (0.31.0).
         */
        get: operations["stream"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The device nodes the host serves, the default node first (0.5.0).
         * @description Every node of the node family, in the host's order; the first is the
         *     default node, the one the `/node/*` routes serve. Each is reached under
         *     `/nodes/{node}/…` by its key as well, with the operations of `/node/*`.
         *     Empty when the host serves no node. A page shows a node selector when
         *     the list holds more than one. With a node registry (0.6.0) the
         *     registry's nodes follow the default, read on every request, each
         *     `managed`.
         */
        get: operations["listNodes"];
        put?: never;
        /**
         * Create a node in the host's node registry (0.6.0).
         * @description The host allocates the key (a slug of the label), the port, the
         *     discriminator, the passcode and the store, and starts the node; its
         *     routes answer under `/nodes/{node}/…` at once. 409 `node_limit` when
         *     the host serves no further node; 503 without a registry
         *     (`Status.node_registry` absent). Every node's stream carries
         *     `nodes_changed`.
         */
        post: operations["createNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete a node of the host's node registry (0.6.0).
         * @description Final: the host stops the node and removes its fabrics (its
         *     controllers lose the node), its store and its selection. 409
         *     `node_is_default` for the default node, which is the host's
         *     configuration; 404 for a key `GET /nodes` does not list; 503
         *     without a registry, or when another rename or deletion of the node
         *     still runs after 30 s (0.31.0). Every node's stream carries
         *     `nodes_changed`.
         */
        delete: operations["deleteNode"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/label": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Rename a node of the host's node registry (0.6.0).
         * @description 409 `node_is_default` for the default node, which is the host's
         *     configuration; 404 for a key `GET /nodes` does not list; 503
         *     without a registry, or when another rename or deletion of the node
         *     still runs after 30 s (0.31.0). Every node's stream carries
         *     `nodes_changed`.
         */
        put: operations["renameNode"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/status": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * Health, counts and the commissioning window.
         * @description As `GET /node/status` (`getNodeStatus`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getNodeStatusForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/fabrics": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The commissioned fabrics.
         * @description As `GET /node/fabrics` (`listFabrics`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["listFabricsForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/fabrics/{index}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove one fabric.
         * @description As `DELETE /node/fabrics/{index}` (`removeFabric`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        delete: operations["removeFabricForNode"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/pairing": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The pairing codes — of the window this handler opened while it is open, else the configured ones.
         * @description As `GET /node/pairing` (`getPairing`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getPairingForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/pairing/window": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Open a commissioning window.
         * @description As `POST /node/pairing/window` (`openWindow`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        post: operations["openWindowForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/pairing/window/close": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Close the open commissioning window.
         * @description As `POST /node/pairing/window/close` (`closeWindow`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        post: operations["closeWindowForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/endpoints": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The bridged endpoints a controller sees.
         * @description As `GET /node/endpoints` (`listEndpoints`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["listEndpointsForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/endpoints/{ep}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        /**
         * One endpoint the node serves, with its attribute values (0.4.1).
         * @description As `GET /node/endpoints/{ep}` (`getEndpointDetail`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getEndpointDetailForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/endpoints/{ep}/events": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        /**
         * The events the node's event log holds for one endpoint (0.4.1).
         * @description As `GET /node/endpoints/{ep}/events` (`listEndpointEvents`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["listEndpointEventsForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/surface": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The node's surface report.
         * @description As `GET /node/surface` (`getNodeSurface`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getNodeSurfaceForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The open secure sessions and the session-id occupancy.
         * @description As `GET /node/sessions` (`listSessions`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["listSessionsForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/topology": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The node as a graph — its bridge, its fabrics and the sessions on them.
         * @description As `GET /node/topology` (`getNodeTopology`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getNodeTopologyForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/mdns": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The live DNS-SD advertisement and its diagnosis.
         * @description As `GET /node/mdns` (`getMdns`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getMdnsForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/mdns/reannounce": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Announce the node's DNS-SD records now.
         * @description As `POST /node/mdns/reannounce` (`reannounce`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.7.0).
         */
        post: operations["reannounceForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/compatibility": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The commissioned ecosystems and known incompatibilities.
         * @description As `GET /node/compatibility` (`getCompatibility`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getCompatibilityForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/events": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The pairing, session and discovery trace, newest first.
         * @description As `GET /node/events` (`listDiagnosticEvents`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["listDiagnosticEventsForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/diagnostic-reports": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * The node's kept diagnostic reports, newest first (0.24.0).
         * @description As `GET /node/diagnostic-reports` (`listDiagnosticReports`), for the node `{node}`; 404 for a key `GET /nodes` does not list.
         */
        get: operations["listDiagnosticReportsForNode"];
        put?: never;
        /**
         * Cut a diagnostic report now (0.24.0).
         * @description As `POST /node/diagnostic-reports` (`diagnoseNode`), for the node `{node}`; 404 for a key `GET /nodes` does not list.
         */
        post: operations["diagnoseNodeForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/diagnostic-reports/{report}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                /** @description A diagnostic report's id as the report list names it (0.24.0). */
                report: components["parameters"]["ReportID"];
            };
            cookie?: never;
        };
        /**
         * One diagnostic report, as JSON or Markdown, in the full or the public variant (0.24.0).
         * @description As `GET /node/diagnostic-reports/{report}` (`getDiagnosticReport`), for the node `{node}`; 404 for a key `GET /nodes` does not list.
         */
        get: operations["getDiagnosticReportForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/exposure/schema": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * How the selection page shows the host's items.
         * @description As `GET /node/exposure/schema` (`getExposureSchema`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["getExposureSchemaForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/exposure": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * Every item the host could expose.
         * @description As `GET /node/exposure` (`listExposure`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["listExposureForNode"];
        /**
         * Apply a batch of item changes and reassemble the endpoints.
         * @description As `PUT /node/exposure` (`applyExposure`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        put: operations["applyExposureForNode"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/exposure/preview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The items as a batch of changes would leave them; nothing is written.
         * @description As `POST /node/exposure/preview` (`previewExposure`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        post: operations["previewExposureForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/maintenance/reassemble": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Rebuild the endpoints from the host's current selection; pairings are untouched.
         * @description As `POST /node/maintenance/reassemble` (`reassemble`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        post: operations["reassembleForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/maintenance/factory-reset": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Remove every fabric. The body must name the action.
         * @description As `POST /node/maintenance/factory-reset` (`factoryReset`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        post: operations["factoryResetForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/maintenance/erase": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Erase the node — its store and endpoint records — and end it. The body must name the action.
         * @description As `POST /node/maintenance/erase` (`erase`), for the node `{node}` with its entry's `NodeEntry.Erase`; 404 for a key `GET /nodes` does not list (0.7.0).
         */
        post: operations["eraseForNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/nodes/{node}/stream": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        /**
         * Server-sent events.
         * @description As `GET /node/stream` (`stream`), for the node `{node}`; 404 for a key `GET /nodes` does not list (0.5.0).
         */
        get: operations["streamForNode"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/operation/info": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The daemon's version, the go-fabric version it is built with and its uptime (0.5.0). */
        get: operations["getOperationInfo"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/operation/log/level": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The level the daemon logs at and the levels it accepts (0.5.0). */
        get: operations["getLogLevel"];
        /** Set the level the daemon logs at, until it restarts (0.5.0). */
        put: operations["setLogLevel"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/operation/log": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The records the daemon's log ring holds, oldest first (0.5.0).
         * @description The ring is bounded and in memory: a record falls out when it is
         *     full and every record is gone after a restart. A record below the
         *     level in force when it was logged never reaches it. Nothing the
         *     daemon logs carries a passcode.
         */
        get: operations["listLogRecords"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/operation/log/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Server-sent log records (0.5.0).
         * @description `event:` is log_record; `data:` is the `LogRecord`, one per record
         *     the ring takes from the moment the stream opens. A page reads
         *     `GET /operation/log` first and appends from here; the stream of a
         *     client that falls 64 records behind ends, as the other streams do
         *     (0.30.0), and `seq` says which records to read. A
         *     comment line arrives every 15 s. `stream_check` (0.31.0) is as on
         *     `GET /node/stream`.
         */
        get: operations["logStream"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/stream/alive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A client's answer to `stream_check` (0.31.0).
         * @description At `Options.MaxStreams` the server asks the open streams of the
         *     newcomer's class with a `stream_check` event, each with an id of its
         *     own. A stream whose client answers within 4 s keeps its place; of the
         *     others the oldest give theirs to newcomers. Open: every reader has a
         *     stream. Always 204, whether or not the id was known. The body is at
         *     most 64 bytes.
         */
        post: operations["answerStreamCheck"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The controller's fabric, its node count and capabilities.
         * @description Answered only when the host serves the controller family
         *     (`Options.Controller`); without it every `/controller/*` path is
         *     404, which is how a page tells the family is absent. Open (0.10.0):
         *     a request without admin rights gets `enabled`, `capabilities`,
         *     `admin`, `admin_secret` and `csrf_token` as they are and every other
         *     required member empty or 0.
         */
        get: operations["getControllerStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The commissioned nodes. */
        get: operations["listControllerNodes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/inventory": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every commissioned node with the onboarding code kept for it (0.13.0). The codes are secrets.
         * @description go-fabric `controller.Controller.Inventory`: one entry per
         *     commissioned node, by node id as `GET /controller/nodes`, with the
         *     onboarding code kept for it. A code is a secret: with it and a
         *     factory reset anyone can commission the device. 501
         *     `not_implemented` when the source serves no inventory or the host
         *     has no admin check (`capabilities.onboarding_codes` false).
         */
        get: operations["getOnboardingInventory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        /** One node — record, properties, endpoints with clusters and device types. */
        get: operations["getControllerNode"];
        put?: never;
        post?: never;
        /** Decommission the node — remove our fabric from it and forget it. */
        delete: operations["decommissionNode"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/forget": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Drop a node here without reaching the device — one whose decommissioning was interrupted (0.27.0), or with `confirm` any (0.31.0).
         * @description Without a body only for a node with `decommission_unfinished`; 409
         *     `conflict` for any other, which `DELETE /controller/nodes/{id}`
         *     decommissions. With `confirm` (0.31.0, `capabilities.local_removal`)
         *     for any node: the removal of a device that is gone. For a device
         *     that does not answer because it left the fabric already. A device
         *     that was only switched off still holds the fabric and needs a
         *     factory reset.
         */
        post: operations["forgetNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/keep": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Keep a node whose decommissioning was interrupted (0.27.0) — an ordinary node again, connected and subscribed.
         * @description Only for a node with `decommission_unfinished`; 409 `conflict` for any
         *     other. The device is not asked: one that left the fabric already
         *     stays unreachable.
         */
        post: operations["keepNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/onboarding-code": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * Attach the code printed on the device to a commissioned node (0.13.0); it replaces a stored one. The code is validated and compared with what the node is known to be; its passcode stays unproven.
         * @description 400 `onboarding_code_invalid` when the text is no onboarding code
         *     (`detail` says why and never holds the code); 409
         *     `onboarding_code_mismatch` when the code names another device
         *     (`field`, `code_value`, `node_value`; nothing was stored); 409
         *     `conflict` when the node is no longer commissioned. 501
         *     `not_implemented` as `GET /controller/inventory`.
         */
        put: operations["setNodeOnboardingCode"];
        post?: never;
        /** Remove the node's stored onboarding code (0.13.0); 204 also when it had none. */
        delete: operations["clearNodeOnboardingCode"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/endpoints/{ep}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        /**
         * One endpoint of the node from the controller's image — its structure, no attribute values.
         * @description Read from the controller's image of the node, never from the node
         *     (no interaction, no admin): the device types of the Descriptor's
         *     DeviceTypeList, its TagList, the FixedLabel and UserLabel entries,
         *     the parts, BridgedDeviceBasicInformation Reachable, the device type
         *     conformance verdict and every server cluster with its revision,
         *     feature map, attribute, command and event ids — without values
         *     (`GET …/clusters/{cluster_hex}` has them). 404 when the image holds
         *     no such endpoint.
         */
        get: operations["getNodeEndpoint"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/endpoints/{ep}/clusters/{cluster_hex}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
                /** @description The cluster id in hex, `0x` optional ("0x0006"). */
                cluster_hex: string;
            };
            cookie?: never;
        };
        /**
         * One server cluster of an endpoint with its attribute values from the controller's image.
         * @description The values are the controller's cache of the node — what its
         *     subscription and its last read delivered — rendered as JSON by the
         *     cluster definitions, a struct keyed by field name, as a targeted
         *     read renders them; nothing is read from the node (no admin). 404
         *     when the image holds no such endpoint or the endpoint no such
         *     cluster; 503 while the Descriptor's ServerList names the cluster
         *     but the controller has not read it yet.
         */
        get: operations["getNodeCluster"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/model/clusters/{cluster_hex}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The cluster id in hex, `0x` optional ("0x0006"). */
                cluster_hex: string;
            };
            cookie?: never;
        };
        /**
         * What the data model says about a cluster — its attributes and commands with their types (0.29.0).
         * @description The cluster's definition, from which a page builds its forms: the
         *     same for every node of one Matter version, so a client can keep it.
         *     `specification_version` names the version, as the node states it.
         *     It says what the
         *     model allows, not what a node serves; that is the cluster detail's
         *     AttributeList and AcceptedCommandList. Elements a host registered
         *     for a vendor are in it. 404 for a cluster no definition describes;
         *     its values are read and written by ids then.
         */
        get: operations["getClusterModel"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/events": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        /**
         * The events the controller received from the node (0.4.1).
         * @description The node's event history in the controller (go-fabric
         *     `client.Node.EventHistory`): the events its default subscription,
         *     the subscription's bootstrap read and the read after commissioning
         *     delivered, oldest first, bounded (the newest 100 by default) and in
         *     memory only. A host's own reads and subscriptions do not reach it.
         *     No interaction with the node, no admin. 404 for an unknown node.
         */
        get: operations["listNodeEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/interview": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Read the whole node again, without data version filters. */
        post: operations["interviewNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/ping": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Whether the node answers a Matter read, and how fast (0.5.0).
         * @description Not an ICMP echo. Where the node holds a session, the controller
         *     probes every address it knows for the node on its own — an empty read
         *     over that session sent to the address (go-fabric's `Node.PingAddress`;
         *     nothing migrates) — and answers `per_address: true` with one entry per
         *     address: `reachable`, `rtt_ms` and `error` each. The top-level
         *     `reachable` is then whether one address answered, `rtt_ms` the fastest
         *     round trip. A node without a session or without a known address keeps
         *     the single outcome: the controller reads its BasicInformation
         *     DataModelRevision (0x0028/0x0000) through the session, as
         *     go-fabric-server's `ping_node` does, and the one read stands for every
         *     address (`per_address: false`). A silent address or a failed read is
         *     `reachable: false`, not an error. 404 for an unknown node. Since
         *     0.16.0, as on every other acting route under `/controller/nodes/{id}`:
         *     409 when the host's controller refuses the interaction, 502 when it
         *     failed — the go-fabric adapter's ping answers 502 when the request's
         *     deadline ends it.
         */
        post: operations["pingNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/enable": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Enable a disabled node — connect and subscribe again. */
        post: operations["enableNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/disable": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Disable the node — no connection, no subscription, kept on the fabric. */
        post: operations["disableNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/auto-subscribe": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Turn the node's default subscription on or off. */
        post: operations["setNodeAutoSubscribe"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/window": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Open an enhanced commissioning window on the node for another administrator.
         * @description The answer carries the window's passcode and codes; no event and no log line does.
         */
        post: operations["openNodeWindow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/window/close": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Revoke the node's commissioning window. */
        post: operations["closeNodeWindow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/attributes": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        /** Write one attribute. */
        put: operations["writeNodeAttribute"];
        /**
         * Read concrete attribute paths from the node.
         * @description A targeted read: every path names its endpoint, cluster and
         *     attribute (no wildcard, at most 32 paths). The value is the JSON
         *     rendering of the attribute by the cluster definitions, a struct
         *     keyed by field name; a path the node refused carries its status
         *     instead.
         */
        post: operations["readNodeAttributes"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/commands": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Invoke one command. */
        post: operations["invokeNodeCommand"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/acl": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        /** The node's access control entries of our fabric. */
        get: operations["getNodeAcl"];
        /**
         * Replace our fabric's access control entries on the node.
         * @description The whole list is written in one write of the AccessControl `ACL`
         *     attribute. A list without an Administer entry for this controller
         *     locks it out of the node; the page warns before it sends one.
         *     With `data_version` (0.30.0) the node writes only while its
         *     AccessControl cluster still has that version, else 409 `conflict`
         *     and the list stands as it is: read it again.
         */
        put: operations["setNodeAcl"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/bindings": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        /** The binding targets of every endpoint with a Binding cluster. */
        get: operations["getNodeBindings"];
        /**
         * Replace our fabric's binding targets on one endpoint.
         * @description With `data_version` (0.30.0) the node writes only while the
         *     endpoint's Binding cluster still has that version, else 409
         *     `conflict` and the list stands as it is: read it again.
         */
        put: operations["setNodeBindings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/icd": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        /** The node's intermittently-connected-device state. */
        get: operations["getNodeIcd"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/icd/register": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Register this controller as the node's check-in client. */
        post: operations["registerNodeIcd"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/icd/unregister": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Unregister this controller; with force, forget the registration without the node.
         * @description With `force` the device is not asked, so `wake_operation` beside it is
         *     400 (0.31.0).
         */
        post: operations["unregisterNodeIcd"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/fabrics": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        /** Every fabric on the node, ours marked. */
        get: operations["listNodeFabrics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/nodes/{id}/fabrics/{index}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
                index: number;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove another administrator's fabric from the node (RemoveFabric).
         * @description Our own fabric is removed with `DELETE /controller/nodes/{id}`; naming it here is 400. An index the node does not hold is 404 `not_found` (0.11.0), like an unknown node.
         */
        delete: operations["removeNodeFabric"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/commission": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Commission a device from a code or QR payload, or a discovered device and its passcode.
         * @description The answer arrives when the commissioning ends; the stream reports
         *     `commissioning_progress` meanwhile. The passcode and the code are
         *     never logged and never in an event. A commissioning that failed
         *     after its first step leaves a diagnostic report (go-fabric
         *     v0.40.0): its problem and the failed `commissioning_progress`
         *     carry the report's `report_id` (0.24.0), which `GET
         *     /controller/diagnostic-reports/{report}` serves.
         *
         *     From 0.31.0 the commissioning runs on without its request, under
         *     its `commissioning_id`: `getCommissioningOperation` says where it
         *     stands or how it ended, and `cancelCommissioningOperation` ends it.
         *     At most 4 run at once. When the server stops, a commissioning that
         *     can still be cancelled is, and 503 says that the node list shows
         *     what stands.
         */
        post: operations["commissionNode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/commission/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The commissionings that run and the last ones that ended (0.31.0). */
        get: operations["listCommissioningOperations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/commission/operations/{operation}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The request's `commissioning_id`, or the one the server drew (0.31.0). */
                operation: string;
            };
            cookie?: never;
        };
        /**
         * Where a commissioning stands, or how it ended (0.31.0).
         * @description For a client that lost the answer or missed events. Kept as link
         *     operations are: the last 32 that ended, 15 minutes each, not across
         *     a restart. 404 says that it never reached the server or that its end
         *     is not known any more; the node list shows what stands.
         */
        get: operations["getCommissioningOperation"];
        put?: never;
        post?: never;
        /**
         * Cancel a running commissioning (0.31.0).
         * @description 204 once it is told to end; its request and last
         *     `commissioning_progress` then answer `commissioning_cancelled`. The
         *     cancel and CommissioningComplete can cross: the operation's end
         *     decides, not the 204. 409 `conflict` while it runs and `cancellable`
         *     is false. 404 when none with the id runs.
         */
        delete: operations["cancelCommissioningOperation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/discovery": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Commissionable devices on the network. */
        get: operations["discoverDevices"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every link of the controller's nodes, and the grants no link needs.
         * @description A link (0.28.0) is the Bindings of one source endpoint onto one
         *     target endpoint together with the grants on the target's node that
         *     let the source control it. Nothing is stored for one and no node is
         *     asked: the list is what the controller's images of its nodes hold,
         *     so it answers at once while switches sleep, and also shows links
         *     made elsewhere. What an image does not hold is named in `unread`,
         *     never taken for empty.
         */
        get: operations["listLinks"];
        put?: never;
        /**
         * Write the links a plan names; answers when the operation ends.
         * @description Writes the grants on every target first, then the source's Bindings
         *     (0.28.0). `plan` is the value `planLinks` answered for the same
         *     source and targets: when the plan made now differs from it, or a
         *     device's lists changed since, nothing the user did not see is
         *     written and the answer is 409 `link_plan_changed`. Asking for a
         *     link that stands without its grant writes the grant alone, which is
         *     its repair. An operation that fails takes back what it wrote; the
         *     problem's `link_outcome` says what stands.
         *
         *     The operation runs on when the client leaves, so a phone that locks
         *     while the user walks to the switch does not end it;
         *     `cancelLinkOperation` ends it. So does the server's stop: a
         *     running operation takes back what it wrote and answers
         *     `link_cancelled`, one that is not through with that in time answers
         *     503 `service_unready` without a word on the devices, and a new one is
         *     refused with that code. One for a source that a running
         *     operation works on waits until that has ended (step `queued`), at
         *     most 17 minutes, then 409 `conflict` and nothing is written
         *     (0.31.0). From there the operation has `wait_seconds` and two
         *     minutes; when that time ends while it waits for a sleeping node the
         *     answer is `link_node_asleep`. The stream reports `link_progress`
         *     meanwhile, whose last event repeats this answer.
         */
        post: operations["createLinks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/wake/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The requests that wait for a sleeping device, and the last ones that ended (0.31.0). */
        get: operations["listWakeOperations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/wake/operations/{operation}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The request's `wake_operation`. */
                operation: string;
            };
            cookie?: never;
        };
        /**
         * Where a waiting request stands, or how it ended (0.31.0).
         * @description Kept as link operations are: the last 32 that ended, 15 minutes each,
         *     not across a restart. 404: it never reached the server, or its end is
         *     not known any more; whether it was sent is then not known.
         */
        get: operations["getWakeOperation"];
        put?: never;
        post?: never;
        /**
         * Cancel a waiting request (0.31.0).
         * @description 204: nothing was sent and nothing will be. The cancel came before the
         *     device was asked, and the request answers `wake_cancelled`, or the
         *     operation had ended unsent. 409 `conflict`: it may have been sent
         *     already; the operation's end tells the result. The answer is the same however often
         *     it is asked while the operation is kept. 404: not known.
         */
        delete: operations["cancelWakeOperation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links/endpoints": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Every endpoint of every node, as a possible source or target of a link.
         * @description From the images (0.28.0); no node is asked. A link from a source to
         *     a target can name the clusters that stand in the source's
         *     `client_clusters` and in the target's `server_clusters`; `propose`
         *     marks those to select unless the user says otherwise.
         */
        get: operations["listLinkEndpoints"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links/plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * What creating links would write; writes nothing.
         * @description Planned on the images (0.28.0). A list an image does not hold, or
         *     that refuses the plan, is read from its node first, for at most
         *     30 s; otherwise no node is asked.
         */
        post: operations["planLinks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links/remove": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Remove links of one source endpoint, and grants no link needs; answers when the operation ends.
         * @description One operation for any number of them (0.28.0): the Bindings go off
         *     the source first, then the grants nothing needs any more, judged
         *     once against every Binding that stays. What does not stand is no
         *     error, so the same request finishes a removal that failed half-way,
         *     and takes back what a failed `createLinks` left. A target the
         *     controller holds no node of loses the Binding only;
         *     `unknown_nodes` names it, since its grants could not be looked at.
         *     A grant a Binding rests on is refused with 409
         *     `link_grant_needed`: remove the link instead. When a list changes
         *     while the removal runs, it ends with 409 `link_plan_changed`, which
         *     may be after the Bindings went; asked for again it finishes. Runs on
         *     and reports as `createLinks` does.
         */
        post: operations["removeLinks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The link operations that run and the last ones that ended (0.31.0). */
        get: operations["listLinkOperations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links/operations/{operation}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Where a createLinks or removeLinks stands, or how it ended.
         * @description For a client that lost the answer or missed events (0.28.0). The
         *     server keeps the last 32 operations that ended, each for 15
         *     minutes and not across a restart; 404 says that the operation never
         *     reached the server or that its end is not known any more.
         */
        get: operations["getLinkOperation"];
        put?: never;
        post?: never;
        /**
         * Cancel a running createLinks or removeLinks.
         * @description 204 once the operation is told to end (0.28.0); a creation then
         *     takes back what it wrote, and its request and last `link_progress`
         *     answer `link_cancelled` with what stands. An operation that was
         *     past its last write ends as it would have, and one that had failed
         *     already ends with that failure (0.31.0). 404 when none with the
         *     id runs.
         */
        delete: operations["cancelLinkOperation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/links/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Watch targets for a reaction while the user tries a link.
         * @description Answers at the first change of a linked cluster on one of the
         *     targets, or after `timeout_seconds` (0.28.0). The nodes' own
         *     reports are watched, nothing is sent. A change does not say who
         *     caused it.
         */
        post: operations["checkLinks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/credentials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The stored Wi-Fi and Thread credentials, by name; never a secret. */
        get: operations["listCredentials"];
        /** Store a Wi-Fi credential or a Thread dataset (write-only). */
        put: operations["setCredential"];
        post?: never;
        /** Remove a stored credential. */
        delete: operations["removeCredential"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/fabric/label": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * The controller's fabric label, pushed to every node.
         * @description 409 `conflict` when the host refuses to change the label, a label
         *     it pins (0.15.0).
         */
        put: operations["setFabricLabel"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/updates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The software update queue and the updates the controller found.
         * @description The queue, and from 0.21.0 `available_updates`: the update the
         *     controller's checks found per node, kept by the controller across a
         *     restart (go-fabric v0.37.0 `SoftwareUpdates.AvailableUpdates`). An
         *     update leaves the list when the node runs its version or a higher
         *     one, when a later successful check finds none, when the node's
         *     queued update completes and when the node is removed; the stream's
         *     `update` event with `update_kind` `withdrawn` reports the first two.
         */
        get: operations["listUpdates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/updates/consent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Consent to one node's update to a version. */
        post: operations["consentUpdate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/updates/consent/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Withdraw the consent to a node's update and cancel its transfer (0.31.0). */
        post: operations["withdrawUpdateConsent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/updates/check": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ask every node for an available update.
         * @description A node whose update check failed does not fail the others (0.11.0):
         *     the answer lists the updates found and, in `errors`, each node
         *     whose check failed with the reason. The check runs on when the
         *     request ends (0.31.0), at most 15 minutes; a second request while it
         *     runs answers with its outcome, and the stream's `update` event with
         *     `update_kind` `check_finished` tells its end.
         */
        post: operations["checkUpdates"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/updates/images": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The update images the controller's OTA provider has stored (0.19.0). Read-only.
         * @description Every image the controller's image store holds, by vendor, product
         *     and version descending. Upload and removal are the host's; no route
         *     writes the store. 501 `not_implemented` when the source serves no
         *     image list (`capabilities.update_images` false).
         */
        get: operations["listUpdateImages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/topology": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The controller's network as a graph — its nodes and the links between them.
         * @description `family` is `controller`. Nodes are the controller (`node`), its
         *     commissioned nodes (`peer:<node_id_hex>`, `role` their Thread role
         *     or network — an Ethernet node is a `peer` with role `ethernet`, not
         *     the `ethernet` kind), the Thread neighbours no
         *     commissioned node matches (`unknown_<extended address>`,
         *     `thread_router` or `thread_end_device`, with `network_name` where
         *     go-fabric fills it), the Thread border routers go-fabric's
         *     border-router registry knows (`br_<extended address>`,
         *     `border_router`, 0.8.0: labelled by the mDNS host name, `ok` while
         *     the registry saw it within its 24-hour expiry, details
         *     `host_name`, `vendor_name`, `model_name`, `network_name`,
         *     `ext_address`, `ext_pan_id`, `last_seen`) and the Wi-Fi access
         *     points (`ap_<BSSID>`, `wifi_ap`). A node of a kind the go-fabric
         *     adapter does not know yet is drawn by its network, with its kind
         *     as the detail `kind`, never dropped — an `ethernet` node is such a
         *     node off Thread and Wi-Fi. Edges are a `session` from the
         *     controller to every commissioned node and a `link` per Thread pair
         *     and Wi-Fi station with its strength, LQI and RSSI.
         *     `refresh=true` re-reads the nodes' network diagnostics first; a
         *     value other than `true` or `false` is 400. 501 `not_implemented` is
         *     a host whose controller serves no network graph.
         */
        get: operations["getControllerTopology"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/diagnostics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The controller's open sessions and one entry per peer (0.9.0).
         * @description A snapshot of every peer's secure sessions and its connection state
         *     (go-fabric `Controller.SessionDiagnostics`, v0.21.0). `sessions` are
         *     ordered by peer, then session; each peer in `peers` names its
         *     sessions by `session_ids`. The controller keeps its subscriptions by
         *     peer, not by session, so a session's `subscriptions` is 0; its
         *     exchange sessions export no any-direction timestamp, so
         *     `last_activity` is the zero time and `idle_seconds` 0. `occupancy.capacity` 0 means the controller does
         *     not track the session-id space. 501 `not_implemented` when the
         *     source serves no diagnostics (`capabilities.diagnostics` false).
         */
        get: operations["getControllerDiagnostics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/mdns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What keeps the controller's DNS-SD from working (0.9.0).
         * @description The findings of go-fabric `Controller.DiagnoseMDNS` (v0.21.0), errors
         *     first: the diagnosis of the records the controller advertises, and
         *     `no_operational_names` when a commissioned node waits for device
         *     discovery while the DNS-SD cache holds none of the commissioned
         *     nodes' operational records. The controller has no interface
         *     allow-list, so the node's interface findings do not occur. 501
         *     `not_implemented` when the source serves no diagnostics.
         */
        get: operations["getControllerMdns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The controller's diagnostic trace, newest first (0.9.0).
         * @description The bounded trace of go-fabric `Controller.DiagnosticEvents`
         *     (v0.21.0): pairing, session, discovery, reachability, icd, ota and
         *     camera events, newest first, in the shape of `GET /node/events`.
         *     The stream's `controller_diagnostic_event` carries every new entry.
         *     501 `not_implemented` when the source serves no diagnostics.
         */
        get: operations["listControllerDiagnosticEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/diagnostic-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The controller's kept diagnostic reports, newest first (0.24.0).
         * @description The heads of the reports go-fabric keeps for the controller
         *     (`Controller.DiagnosticReports`, go-fabric v0.40.0): its pairings,
         *     its nodes' reachability, its OTA provider's updates, its camera
         *     sessions and its starts. `kind` narrows the list to one kind,
         *     `node` to the reports about one commissioned node. An unknown kind
         *     lists nothing. `diagnose_kinds` (0.25.0) names the host's own
         *     kinds the controller's report source cuts on demand beside
         *     go-fabric's (`POST`); absent when it cuts none. 501
         *     `not_implemented` when the source keeps no reports
         *     (`capabilities.diagnostic_reports` false).
         */
        get: operations["listControllerDiagnosticReports"];
        put?: never;
        /**
         * Cut a diagnostic report now (0.24.0).
         * @description Runs one of the controller's on-demand diagnoses and answers the
         *     report it kept, in the full variant: `reachability` of the
         *     commissioned node `node_id_hex` (go-fabric
         *     `Controller.DiagnoseReachability`, with its probes: the operational
         *     resolve and an empty read on each address — never on a Long Idle
         *     Time ICD), `update` of that node from the controller's OTA provider
         *     (`DiagnoseUpdate`) and `startup`, a self-test (`DiagnoseStartup`) —
         *     and (0.25.0) a kind of the host's own that the controller's report
         *     source declares (the list's `diagnose_kinds`), with or without
         *     `node_id_hex` as the host's kind takes it. `fabric_index`,
         *     `endpoint` and `since` are the node family's and answer 400 here. The stream reports the new report as
         *     `diagnostic_report`. 404 for a node the controller has not
         *     commissioned or an update it holds no record of; 501 when the
         *     source keeps no reports, or no recorder for the kind (no OTA
         *     provider).
         */
        post: operations["diagnoseController"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/diagnostic-reports/{report}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A diagnostic report's id as the report list names it (0.24.0). */
                report: components["parameters"]["ReportID"];
            };
            cookie?: never;
        };
        /**
         * One diagnostic report, as JSON or Markdown, in the full or the public variant (0.24.0).
         * @description As `GET /node/diagnostic-reports/{report}` (`getDiagnosticReport`), for a report the controller keeps; 501 `not_implemented` when the source keeps no reports.
         */
        get: operations["getControllerDiagnosticReport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/controller/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Server-sent events of the controller.
         * @description `event:` is one of node_added, node_updated, node_removed,
         *     connection, subscription, commissioning_progress, update,
         *     topology_changed, controller_diagnostic_event, diagnostic_report,
         *     link_progress, wake_progress, stream_check; link_progress (0.28.0) carries a `LinkProgress`: the
         *     start, the steps and the end of every createLinks and removeLinks;
         *     wake_progress (0.31.0) is a request that waits for a sleeping device:
         *     its start, the moment the device is asked, absent when it ends
         *     before, and its end;
         *     diagnostic_report (0.24.0) carries a `DiagnosticReportSummary`:
         *     every report the controller keeps from now on (go-fabric
         *     `Controller.OnDiagnosticReport`), absent when the source keeps no
         *     reports. Otherwise `data:` is a
         *     `ControllerEvent` (`{}` for topology_changed, which tells a page to
         *     reload `/controller/topology`), and for controller_diagnostic_event
         *     (0.9.0) a `DiagnosticEvent`: every entry the controller adds to the
         *     trace `GET /controller/events` serves (go-fabric
         *     `Controller.OnDiagnosticEvent`), absent when the source serves no
         *     diagnostics. A comment line arrives every 15 s. No payload carries a
         *     passcode or a credential. The stream of a client that falls 64
         *     events behind ends (0.30.0): it reconnects and reads again what it
         *     shows.
         */
        get: operations["controllerStream"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        Problem: {
            /** @description The problem type URI: `https://thingfabric.dev/go-fabric-ui/problems#problem-` followed by `code` (0.14.0). */
            type: string;
            title: string;
            status: number;
            detail?: string;
            instance?: string;
            /** @enum {string} */
            code: "bad_request" | "forbidden" | "conflict" | "not_found" | "service_unready" | "internal" | "payload_too_large" | "node_error" | "not_implemented" | "node_limit" | "node_is_default" | "terms_required" | "method_not_allowed" | "too_many_streams" | "unsupported_media_type" | "host_not_allowed" | "origin_not_allowed" | "icd_multi_admin" | "onboarding_code_invalid" | "onboarding_code_mismatch" | "too_many_attempts" | "node_pending" | "link_plan_changed" | "link_acl_full" | "link_limits_unknown" | "link_not_bindable" | "link_not_read" | "link_grant_needed" | "link_binding_full" | "link_cancelled" | "link_node_asleep" | "link_failed" | "link_too_many_operations" | "commissioning_unconfirmed" | "commissioning_cancelled" | "commissioning_too_many_operations" | "already_commissioned" | "already_on_fabric" | "node_asleep" | "wake_cancelled" | "wake_unattended" | "wake_node_gone" | "wake_node_busy" | "wake_too_many_operations";
            /** @description terms_required (0.8.0): the device's TCMinRequiredVersion, the lowest version an acknowledgement has to name (go-fabric commissioner.TermsRequiredError.Version). */
            version?: number;
            /** @description terms_required (0.8.0): the acknowledgement bits the device requires; null, since no device attribute names them — the terms the user accepts set them. */
            acknowledgements?: number | null;
            /**
             * Format: int64
             * @description terms_required (0.8.0): the device's TCUpdateDeadline in Matter epoch seconds (from 2000-01-01T00:00:00Z), by which a commissioned device expects an updated acceptance; null when the attribute is null.
             */
            deadline?: number | null;
            /**
             * @description onboarding_code_mismatch (0.13.0): the identity field in which the code differs from the node (go-fabric client.OnboardingMismatchError.Field).
             * @enum {string}
             */
            field?: "vendor" | "product" | "discriminator";
            /** @description onboarding_code_mismatch (0.13.0): the code's value of the field. For the discriminator of a manual pairing code, its 4 bits. */
            code_value?: number;
            /** @description A failed commissioning (0.24.0): the id of the diagnostic report go-fabric kept of it, which `GET /controller/diagnostic-reports/{report}` serves; absent when the attempt left none (refused before its first step). */
            report_id?: string;
            /** @description onboarding_code_mismatch (0.13.0): the node's value — its vendor or product id, or the discriminator it advertised, cut to its upper 4 bits when the code is a manual one. */
            node_value?: number;
            /** @description A `link_*` problem (0.28.0) and node_asleep (0.31.0): the node it is about; absent when none is named. */
            node_id_hex?: string;
            /** @description link_acl_full (0.28.0): the access-control entries the plan needs on the node. */
            needed?: number;
            /** @description link_acl_full (0.28.0): the access-control entries the node allows the fabric. */
            limit?: number;
            link_outcome?: components["schemas"]["LinkOutcome"];
            /** @description 409 `conflict` of applyExposure and previewExposure (0.31.0): the present state of the outdated entries. Nothing of the batch was written. */
            items?: components["schemas"]["Item"][];
            /** @description 500 of applyExposure (0.31.0): how many updates the host stored before it failed; absent when none. */
            applied?: number;
            /** @description With `applied` (0.31.0): false, the stored part is not in effect; true, it is. */
            reassembled?: boolean;
            /** @description wake_node_busy (0.31.0): the operation that waits for the node. */
            wake_operation?: string;
            /**
             * Format: date-time
             * @description node_asleep (0.31.0): when the device is expected to report awake, as `IcdState.next_check_in`; absent when nothing tells.
             */
            next_check_in?: string;
        };
        Status: {
            /** @description Whether the node family is served for the node: false without a node (`state` disabled), true while it is pending or running. */
            enabled: boolean;
            state: components["schemas"]["NodeState"];
            /** @description Why the node is pending, in the host's language (0.23.0, the pending `NodeSwitch`'s reason); absent unless `state` is pending, when the host names no reason, and for a request without admin rights (0.30.0). */
            pending_reason?: string;
            /**
             * Format: date-time
             * @description Since when the node is pending, as the host counts it (0.23.0); present exactly when `state` is pending.
             */
            pending_since?: string;
            /** @description (0.26.0) The diagnostic report that explains why the node is pending (a failed start's, say; the pending `NodeSwitch`'s `NodePending.ReportID`), one `GET /node/diagnostic-reports/{report}` serves from the host's report source while the node is pending; absent unless `state` is pending and the host names one, and for a request without admin rights, which the report routes refuse (0.30.0). */
            pending_report?: string;
            /** @description The go-fabric-ui module version that serves this answer (0.31.0), not the host's (`OperationInfo.version`); also without admin rights. A page compares it with its own. */
            ui_version?: string;
            /** @description True (0.31.0): a stored selection is not in effect because the last rebuild failed (`Applied.reassembled` false). Cleared by a rebuild that succeeds. Absent otherwise and for a request without admin rights. */
            reassemble_failed?: boolean;
            listening: boolean;
            listen_addr?: string;
            /** @description Absent when the node runs no health probe. */
            healthy?: boolean;
            health_note?: string;
            endpoint_count: number;
            /** @description Absent when the fabric read failed (optional since 0.10.0). */
            fabric_count?: number;
            /** @description Enabled selection items; absent without a selection. */
            enabled_count?: number;
            advertising: boolean;
            commissioning_window_open: boolean;
            commissioning_window_duration_seconds?: number;
            /**
             * @description Which window is open — the node's own on its configured credentials, a basic one on fresh credentials, an administrator's enhanced one, (0.11.0) an administrator's basic one (OpenBasicCommissioningWindow, on the node's own passcode), or (0.12.0) `other`, an open window of a kind this contract does not name (one a later go-fabric adds); absent without a node.
             * @enum {string}
             */
            window_kind?: "none" | "own" | "basic" | "enhanced" | "administrator_basic" | "other";
            /**
             * Format: date-time
             * @description When the open window's timer closes it, on the node's clock; absent while no window is open.
             */
            window_deadline?: string;
            /** @description Seconds until the open window's timer closes it, on the node's clock when the answer was written (0.10.0); absent while no window is open. */
            window_remaining_seconds?: number;
            /** @description Whether the host serves a selection. */
            exposure: boolean;
            /** @description Why the host serves no selection, in the host's language; absent when it serves one or gives no reason (0.5.0). */
            exposure_reason?: string;
            /** @description The admin token of token mode; absent when the host decides admin rights, and with the host's admin secret (0.18.0), which no answer carries. */
            csrf_token?: string;
            /** @description Whether the host's admin check admits this request (0.6.0); present when the host decides admin rights, and (0.18.0) with the host's admin secret, where it says whether the request's `X-Fabric-UI-Token` carried it; absent in token mode, where `csrf_token` says it. */
            admin?: boolean;
            /** @description True when admin rights take the host's admin secret (0.18.0, Options.AdminSecret): the page asks the user for it and sends it in `X-Fabric-UI-Token`; `admin` says whether this request carried it. Absent otherwise. */
            admin_secret?: boolean;
            /** @description Where the host files an issue about a diagnostic report (0.24.0, Options.IssueURL): a URL in which `{title}` and `{body}` stand for the URL-encoded title and text; the page offers "Open issue" only with it. Absent when the host names none. */
            issue_url?: string;
            /** @description Whether the host keeps a node registry (0.6.0): `POST /nodes` creates a node and a `managed` node can be renamed and deleted. Absent without one. */
            node_registry?: boolean;
            config?: components["schemas"]["NodeConfig"];
            /** @description Why the node's attestation files did not load (0.7.0, go-fabric `Node.AttestationError`): the node runs on the test chain and refuses every commissioning until the files are fixed and a new node is built. Absent when the files loaded, named nothing, or without a node. Without admin rights (0.10.0) a fixed sentence, "The node's attestation files did not load.", not the loader's text. */
            attestation_error?: string;
            /** @description The GeneralDiagnostics BootReason the node was built with (0.7.0, go-fabric `Node.BootReason`; BootReasonEnum: 0 Unspecified, 1 PowerOnReboot, 2 BrownOutReset, 3 SoftwareWatchdogReset, 4 HardwareWatchdogReset, 5 SoftwareUpdateCompleted, 6 SoftwareReset). Absent without a node. */
            boot_reason?: number;
            /** @description Whether the host wires an erase of this node (0.7.0, `Options.Erase` or `NodeEntry.Erase`): `POST /node/maintenance/erase` is served. Absent without one. */
            erase?: boolean;
            /** @description The host's findings about its own configuration; absent when the host reports none (no Options.Warnings), empty when it finds nothing. A request without admin rights gets every entry with its `code`, an empty `message` and no `since` (0.10.0). */
            warnings?: components["schemas"]["Warning"][];
            /** @description Values of the host an administrator needs and nobody else may read (0.17.0, Options.HostSecrets), e.g. an API token the host created or a URL that carries it. Only in the answer to a request with admin rights in host mode (`Options.Admin` set) or (0.18.0) with the host's admin secret, as the onboarding codes; absent in token mode with a drawn token, where this route hands the token to every reader, and for any other request and when the host reports none (no Options.HostSecrets), empty when it has none to show. Never logged. Host-wide: every node's status carries the same list. */
            host_secrets?: components["schemas"]["HostSecret"][];
            /** @description The host's own counters a scraper reads beside the health (0.8.0), e.g. `discards`, commands the host answered with success and acted on nothing; absent when the host reports none (no Options.Counters), empty when it has none to report. Host-wide: every node's status carries the same list. */
            counters?: components["schemas"]["Counter"][];
            /** @description The policies the node's served surface is composed under (go-fabric node.Node.Surface) and the counts that tell whether to look further; absent without a node. */
            surface?: {
                /** @description The specification level the surface is composed at (go-fabric surface.Report.Level), e.g. "1.6.1". */
                level: string;
                level_origin: components["schemas"]["SurfaceLevelOrigin"];
                /** @description The selected controller profiles, sorted. */
                profiles: string[];
                /** @description The enabled ahead-of-matter.js register IDs without the retired ones, sorted. */
                extensions: string[];
                /** @description The report reads the assembled topology (after the first assembly). */
                assembled: boolean;
                /** @description Elements the level policy withheld an endpoint for. */
                withheld_count: number;
                /** @description Warn decisions: elements a policy keeps and flags (surface.Warn). */
                warning_count: number;
                /** @description Surface changes announced in this process (ConfigurationVersion raised). */
                changed_count: number;
            };
        };
        Warning: {
            /** @description The kind of finding, stable across host releases. */
            code: string;
            /** @description What is wrong, in the host's language; empty for a request without admin rights (0.10.0). */
            message: string;
            /**
             * Format: date-time
             * @description When the host first saw it; absent when unknown or for a request without admin rights.
             */
            since?: string;
        };
        /** @description One of the host's secrets (0.17.0, Options.HostSecrets); the page shows the value only on request and copies it as is. */
        HostSecret: {
            /** @description What the value is, in the host's language, e.g. API URL. */
            label: string;
            /** @description The secret itself. */
            value: string;
            /** @description Where the value goes, in one line in the host's language; absent when the host gives none. */
            hint?: string;
        };
        /** @description One of the host's counters (0.8.0, Options.Counters). */
        Counter: {
            /** @description The counter's stable machine name, e.g. discards. */
            code: string;
            /** @description The count since the host started. */
            value: number;
            /** @description What the counter counts, in one line in the host's language. */
            message: string;
        };
        Fabric: {
            fabric_index: number;
            /**
             * @deprecated
             * @description Informational; use fabric_id_hex.
             */
            fabric_id: number;
            fabric_id_hex: string;
            /**
             * @deprecated
             * @description Informational; use node_id_hex.
             */
            node_id: number;
            node_id_hex: string;
            vendor_id: number;
            vendor_name: string;
            label?: string;
            compressed_id: string;
            root_public_key: string;
        };
        FabricList: {
            fabrics: components["schemas"]["Fabric"][];
        };
        Pairing: {
            /** @description The discriminator the codes encode: of the window this handler opened on fresh credentials, else the configured one. Absent from servers before 0.1.2 for the configured source. */
            discriminator?: number;
            /** @description The passcode the codes encode: of the window this handler opened on fresh credentials, else the configured one. Absent from servers before 0.1.2 for the configured source. */
            passcode?: number;
            qr_code: string;
            manual_code: string;
            /** @enum {string} */
            source: "configured" | "window";
            window_open: boolean;
            duration_seconds?: number;
            /** @description As on `Status` (0.10.0): seconds until the open window's timer closes it; absent while no window is open. */
            window_remaining_seconds?: number;
            /** @description True: the open window admits the codes of this answer; false: a window is open on other credentials (0.10.0). Absent while no window is open. */
            window_match?: boolean;
        };
        WindowRequest: {
            /** @description 180..900; 0 or absent is 900. */
            duration_seconds?: number;
        };
        Window: {
            /** @description The window's discriminator; absent from servers before 0.1.2 for a window on the configured credentials. */
            discriminator?: number;
            /** @description The window's passcode; absent from servers before 0.1.2 for a window on the configured credentials. */
            passcode?: number;
            duration_seconds: number;
            qr_code: string;
            manual_code: string;
        };
        /** @description One cluster server mounted on the endpoint, in its Descriptor's ServerList order. */
        Cluster: {
            /** Format: int64 */
            id: number;
            /** @description The schema's cluster name; absent for a cluster the schema does not know. */
            name?: string;
            /** @description The schema's ClusterRevision; absent for a cluster the schema does not know. */
            revision?: number;
        };
        Endpoint: {
            endpoint_id: number;
            parent_endpoint_id: number;
            device_type: number;
            device_type_name: string;
            /** @description The revision the endpoint's Descriptor serves for its device type; absent for a type the schema does not know. */
            device_type_revision?: number;
            reachable: boolean;
            name: string;
            /** @description Opaque identity of the host's source; `key` is the endpoint's stable key. */
            source: {
                [key: string]: string;
            };
            clusters: components["schemas"]["Cluster"][];
        };
        EndpointList: {
            endpoints: components["schemas"]["Endpoint"][];
            /** @description The root and the Aggregator — the endpoints `endpoints` does not list — root first, then by number (0.5.0). */
            structural?: components["schemas"]["StructuralEndpoint"][];
        };
        /** @description An endpoint of the node's endpoint tree no bridged device declares (go-fabric `Node.Endpoints`, 0.5.0). */
        StructuralEndpoint: {
            endpoint_id: number;
            /** @description The endpoint whose parts list names this one; absent for the root and top-level endpoints. */
            parent_endpoint_id?: number;
            /** @description The endpoint's node label; its first device type's name without one. */
            name: string;
            /** @description The Descriptor's DeviceTypeList in its order. */
            device_types: components["schemas"]["EndpointDeviceType"][];
            /** @description The endpoint numbers of its direct children — the endpoints whose parent it is, not every descendant its PartsList names. */
            parts: number[];
        };
        Session: {
            session_id: number;
            fabric_index: number;
            /**
             * Format: uint64
             * @deprecated
             * @description Informational; use peer_node_id_hex.
             */
            peer_node_id: number;
            peer_node_id_hex: string;
            /**
             * Format: uint64
             * @deprecated
             * @description Informational; use local_node_id_hex.
             */
            local_node_id: number;
            local_node_id_hex: string;
            is_pase: boolean;
            subscriptions: number;
            /** Format: date-time */
            last_activity: string;
            /** Format: date-time */
            last_peer_activity: string;
            idle_seconds: number;
            peer_idle_seconds: number;
            /**
             * Format: date-time
             * @description When the session was established (0.9.0); the controller's sessions only, absent on the node.
             */
            created_at?: string;
            /** @description The session came from a CASE resumption (0.9.0); the controller's sessions only. */
            resumed?: boolean;
            /**
             * @description The session's carrier (0.9.0); the controller's sessions only, absent when unknown.
             * @enum {string}
             */
            transport?: "udp" | "tcp" | "ble";
            /** @description The session was given up because the peer is gone or closed it, still listed while it closes (0.9.0); the controller's sessions only. */
            peer_lost?: boolean;
        };
        Occupancy: {
            live: number;
            reserved: number;
            capacity: number;
            free: number;
        };
        SessionList: {
            sessions: components["schemas"]["Session"][];
            occupancy: components["schemas"]["Occupancy"];
            parameters?: components["schemas"]["SessionParameters"];
        };
        /** @description The session parameters the node reports to every PASE and CASE peer (0.7.0, go-fabric `Node.SessionParameters`, the SessionParameters structure of PBKDFParamResponse and Sigma2). A zero value is not stated: the peer falls back to the specification's default. */
        SessionParameters: {
            /** @description SESSION_IDLE_INTERVAL. */
            idle_interval_ms: number;
            /** @description SESSION_ACTIVE_INTERVAL. */
            active_interval_ms: number;
            /** @description SESSION_ACTIVE_THRESHOLD. */
            active_threshold_ms: number;
            data_model_revision: number;
            interaction_model_revision: number;
            /** @description SPECIFICATION_VERSION as 8 uppercase hex digits, e.g. "01050000". */
            specification_version_hex: string;
            max_paths_per_invoke: number;
            /** @description The SUPPORTED_TRANSPORTS bitmap, the transports beside MRP over UDP. */
            supported_transports: number;
            /** @description The bitmap names TCP in either role. */
            tcp: boolean;
            /** @description MAX_TCP_MESSAGE_SIZE in bytes; present with tcp. */
            max_tcp_message_size?: number;
        };
        /** @description A family's topology as nodes and edges; the renderer needs no knowledge per kind. */
        TopologyGraph: {
            /**
             * Format: date-time
             * @description When the graph was read, on the node's or the controller's clock.
             */
            as_of: string;
            /** @enum {string} */
            family: "node" | "controller";
            nodes: components["schemas"]["TopologyNode"][];
            edges: components["schemas"]["TopologyEdge"][];
        };
        /**
         * @description One node of the graph. `details` is the ordered list a page shows
         *     for it; the typed fields are the ones a page links or colours by,
         *     each present only for the kinds it belongs to.
         */
        TopologyNode: {
            /** @description Unique in the graph: `node`, `ep:<n>`, `fabric:<index>`, `session:<id>`, `peer:<node_id_hex>`. */
            id: string;
            /** @enum {string} */
            kind: "node" | "aggregator" | "device" | "part" | "fabric" | "session" | "peer" | "thread_router" | "thread_end_device" | "wifi_ap" | "ethernet" | "border_router";
            label: string;
            /** @enum {string} */
            state: "ok" | "unreachable" | "idle" | "unknown";
            ref?: components["schemas"]["TopologyRef"];
            details: components["schemas"]["TopologyDetail"][];
            /** @description aggregator, device, part: the endpoint number. */
            endpoint?: number;
            /** @description fabric, session: the fabric index; 0 for a PASE session. */
            fabric_index?: number;
            /** @description session: the local session id. */
            session_id?: number;
            /** @description fabric: our node id on it; session: the peer's; peer: the node's. */
            node_id_hex?: string;
            /** @description device, part: Reachable as a controller reads it. */
            reachable?: boolean;
            /** @description session: a commissioning (PASE) session. */
            is_pase?: boolean;
            /** @description session: the subscriptions riding on it. */
            subscriptions?: number;
            /** @description peer: its Thread routing role or network kind. */
            role?: string;
            /** @description peer: its Thread RLOC16. */
            rloc16?: number;
            /** @description wifi_ap, peer: the Wi-Fi network. */
            ssid?: string;
            /** @description wifi_ap, peer: the access point's BSSID. */
            bssid?: string;
            /** @description peer (0.31.0): the node is `asleep` as in `ControllerNodeSummary`; its `state` is then idle. Absent otherwise. */
            asleep?: boolean;
        };
        TopologyEdge: {
            /** @description A node id. */
            source: string;
            /** @description A node id. */
            target: string;
            /** @enum {string} */
            kind: "contains" | "session" | "link";
            /**
             * @description link: the link's quality class; `none` is a link observed dead (LQI 0), `unknown` one without a measurement.
             * @enum {string}
             */
            strength?: "strong" | "medium" | "weak" | "none" | "unknown";
            /** @description link: Thread link quality indicator. */
            lqi?: number;
            /** @description link: received signal strength, dBm. */
            rssi?: number;
            label?: string;
        };
        /**
         * @description The page that already lists the node and the id it lists it by:
         *     `endpoints` (endpoint number), `fabrics` (fabric index),
         *     `diagnostics` (session id), `controller_node` (`node_id_hex`).
         */
        TopologyRef: {
            page: string;
            id: string;
        };
        TopologyDetail: {
            /** @description A stable key a page translates (`device_type`, `clusters`, …). */
            key: string;
            value: string;
        };
        MdnsService: {
            service_type: string;
            instance_name: string;
            host_name: string;
            port: number;
            addresses: string[];
            subtypes: string[];
            txt: {
                [key: string]: string;
            };
        };
        MdnsFinding: {
            /** @enum {string} */
            severity: "error" | "warning";
            code: string;
            message: string;
            service?: string;
        };
        Mdns: {
            advertising: boolean;
            services: components["schemas"]["MdnsService"][];
            findings: components["schemas"]["MdnsFinding"][];
        };
        Ecosystem: {
            ecosystem: string;
            vendor_id: number;
            fabric_index: number;
            label?: string;
        };
        CompatFinding: {
            ecosystem: string;
            code: string;
            message: string;
            device_type?: number;
        };
        Compatibility: {
            ecosystems: components["schemas"]["Ecosystem"][];
            endpoint_count: number;
            findings: components["schemas"]["CompatFinding"][];
        };
        DiagnosticEvent: {
            /** Format: date-time */
            at: string;
            /**
             * @description pairing, session and discovery on both families; reachability, icd, ota and camera on the controller's trace (0.9.0).
             * @enum {string}
             */
            kind: "pairing" | "session" | "discovery" | "reachability" | "icd" | "ota" | "camera";
            /** @enum {string} */
            severity: "info" | "warning" | "error";
            message: string;
            detail?: {
                [key: string]: string;
            };
        };
        /** @description The payload of health_sample (0.5.0) — one verdict of the node's health probe. */
        HealthSampleEvent: {
            healthy: boolean;
            /** @description The probe's stable English note. */
            note: string;
            /**
             * Format: date-time
             * @description When the handler received the verdict, on the node's clock.
             */
            sampled_at: string;
        };
        NodeSummary: {
            /** @description The node's stable key, the `{node}` of `/nodes/{node}/…`. */
            key: string;
            /** @description The host's name for the node; the key when the host names none. */
            label: string;
            /** @description What the host says the node is ("bridge", "device"); absent when it says nothing. */
            kind?: string;
            /** @description Whether the node family is served for the node, as the node's `Status.enabled`. */
            enabled: boolean;
            state: components["schemas"]["NodeState"];
            /** @description As the node's `Status.pending_reason` (0.23.0), and absent as there for a request without admin rights (0.30.0). */
            pending_reason?: string;
            /**
             * Format: date-time
             * @description As the node's `Status.pending_since` (0.23.0).
             */
            pending_since?: string;
            /** @description Whether the node belongs to the host's node registry (0.6.0): `PUT /nodes/{node}/label` and `DELETE /nodes/{node}` apply to it. The default node is the host's configuration and never managed. */
            managed: boolean;
            /** @description Whether the node serves a selection (0.6.0), as its `Status.exposure`. */
            exposure: boolean;
        };
        /**
         * @description The node's state (0.23.0). `disabled`: the host serves no node for
         *     it (`enabled` false). `pending`: the host has not started the node
         *     yet (a pending `NodeSwitch`), for `pending_reason` since
         *     `pending_since`; the node routes that read the node answer 503
         *     `node_pending` with the reason, the selection routes and the node
         *     stream are served, and (0.26.0) the three report routes serve the
         *     host's report source when it set one (`pending_report` names the
         *     report that explains the state), and the stream ends when the node starts, so a
         *     page reads the status again on its reconnection. `running`: the
         *     node is served. A node may go from running back to pending (an
         *     erase, until the new node started).
         * @enum {string}
         */
        NodeState: "disabled" | "pending" | "running";
        /**
         * @description The node's configuration as the host shows it, read-only (0.6.0);
         *     absent when the host supplies none. One shape for every node. It
         *     never carries the passcode, which stays with the admin route
         *     `GET /node/pairing`. Of a `registry` node only the label is
         *     editable (`PUT /nodes/{node}/label`); the host allocated the rest.
         *     A `configuration` node is set in the host's configuration and
         *     nothing of it is editable in the page.
         */
        NodeConfig: {
            /**
             * @description Where the values come from: the host's configuration, or its node registry.
             * @enum {string}
             */
            source: "configuration" | "registry";
            /** @description The host's wording of where a configured node's values come from ("add-on options", "the --bridge-* flags"); absent when it gives none. */
            source_note?: string;
            /** @description The node's configured name; absent when it has none. */
            label?: string;
            /** @description The address the node listens on, as configured ("[::]:5540"). */
            listen: string;
            discriminator: number;
            vendor_id: number;
            vendor_name?: string;
            product_id: number;
            product_name?: string;
            /** @description Where the node keeps its state (a file name); absent when the host does not say, and for a request without admin rights (0.10.0). */
            store?: string;
        };
        /** @description The body of `POST /nodes` and `PUT /nodes/{node}/label` (0.6.0); an unknown field is refused. */
        NodeLabelRequest: {
            /** @description The operator's name for the node, trimmed: 1 to 64 characters, no control character. */
            label: string;
        };
        /** @description The payload of nodes_changed (0.6.0) — the keys of the nodes created, renamed or deleted. */
        NodesChangedEvent: {
            keys: string[];
        };
        NodeSummaryList: {
            /** @description The default node first. */
            nodes: components["schemas"]["NodeSummary"][];
        };
        LogLevel: {
            /**
             * @description The level in force; a level between two names is the lower one.
             * @enum {string}
             */
            level: "debug" | "info" | "warn" | "error";
            /** @description The levels the daemon accepts, lowest first. */
            levels: ("debug" | "info" | "warn" | "error")[];
        };
        LogLevelRequest: {
            /** @enum {string} */
            level: "debug" | "info" | "warn" | "error";
        };
        LogRecord: {
            /** @description The record's sequence number, increasing by one per record the ring takes. */
            seq: number;
            /** Format: date-time */
            time: string;
            /** @enum {string} */
            level: "debug" | "info" | "warn" | "error";
            msg: string;
            /** @description The record's attributes as text, a group's by dotted key. */
            attrs: {
                [key: string]: string;
            };
        };
        LogRecordList: {
            records: components["schemas"]["LogRecord"][];
        };
        OperationInfo: {
            /** @description The daemon's version, as its host names it. */
            version: string;
            /** @description The go-fabric module version the daemon is built with; empty when the build does not say. */
            go_fabric: string;
            /** @description Seconds since started_at. */
            uptime_s: number;
            /** Format: date-time */
            started_at: string;
        };
        PingResult: {
            /**
             * @description What was measured: a Matter read — an empty read per address, or BasicInformation DataModelRevision through the session — not an ICMP echo.
             * @enum {string}
             */
            method: "matter-read";
            /** @description Whether each address was probed on its own; false when one read through the node's session stands for every address. */
            per_address: boolean;
            /** @description Whether the read answered; with per_address, whether one address answered. */
            reachable: boolean;
            /** @description The read's round trip in milliseconds, with per_address the fastest address's; absent when it failed. */
            rtt_ms?: number;
            /** @description Why the read failed, with per_address why no address answered; absent when it answered. */
            error?: string;
            /** @description The addresses the controller knows for the node, each with the outcome that applies to it. */
            addresses: components["schemas"]["PingAddress"][];
            /** @description True (0.31.0): the node is `asleep` as in `ControllerNodeSummary`; that it does not answer is then no failure. Absent otherwise. */
            asleep?: boolean;
        };
        PingAddress: {
            /** @description The address with its port, as `ControllerNodeDetail.record.addresses` lists it. */
            ip: string;
            reachable: boolean;
            /** @description This address's round trip in milliseconds; absent when it did not answer. */
            rtt_ms?: number;
            /** @description Why this address did not answer; absent when it answered (0.5.0). */
            error?: string;
        };
        DiagnosticEventList: {
            events: components["schemas"]["DiagnosticEvent"][];
        };
        Column: {
            key: string;
            label: string;
            /** @description Offer a value filter built from the listed values. */
            filter: boolean;
            /** @description Default false. The field is list-valued: its values are the item's lists entry for the key (or, deprecated and still accepted, the comma split of its fields entry when lists has no such key); shown as chips, filtered by membership, the filter's options built from the individual values. */
            multi?: boolean;
        };
        FilterOption: {
            value: string;
            label: string;
        };
        Filter: {
            field: string;
            label: string;
            options: components["schemas"]["FilterOption"][];
            /** @description Default false. Match by membership in the item's list for the field (its lists entry, or, deprecated and still accepted, the comma split of its fields entry, values trimmed; an empty value never matches) instead of equality. */
            multi?: boolean;
        };
        ExposureSchema: {
            columns: components["schemas"]["Column"][];
            groups: boolean;
            filters: components["schemas"]["Filter"][];
        };
        Verdict: {
            /** @enum {string} */
            state: "mappable" | "partially_mappable" | "unmappable";
            device_type: number;
            device_type_name: string;
            clusters: number[];
            reason: string;
        };
        Item: {
            key: string;
            name: string;
            group: string;
            fields: {
                [key: string]: string;
            };
            /** @description Optional. The values of list-valued (multi) fields, by field key: one entry per value, no separator semantics, so a value may contain a comma. Wins over the comma-separated fields entry of the same key. */
            lists?: {
                [key: string]: string[];
            };
            verdict: components["schemas"]["Verdict"];
            enabled: boolean;
            /** @description Where the verdict comes from, in the host's words. */
            source: string;
        };
        ItemList: {
            items: components["schemas"]["Item"][];
            /** @description True (0.31.0): this server compares `Update.seen`. A page sends `seen` only then. */
            conditional?: boolean;
        };
        Update: {
            key: string;
            enabled: boolean;
            /** @description Renames the item; absent leaves the name. */
            name?: string;
            /** @description What the page showed for the item when the user first changed it (0.31.0). Absent: written unconditionally. */
            seen?: {
                enabled: boolean;
                name: string;
            };
        };
        UpdateList: {
            items: components["schemas"]["Update"][];
        };
        Applied: {
            applied: number;
            /** @description False: the selection is stored, the rebuild failed and it is not in effect (0.10.0). */
            reassembled?: boolean;
        };
        FactoryResetRequest: {
            /** @constant */
            confirm: "remove-all-fabrics";
        };
        EraseRequest: {
            /** @constant */
            confirm: "erase-node";
        };
        FabricEvent: {
            fabric_index: number;
            vendor_id?: number;
            vendor_name?: string;
            label?: string;
        };
        WindowEvent: {
            discriminator?: number;
            duration_seconds?: number;
        };
        /** @description The payload of session_opened, session_closed and subscriptions_changed — the session as `/node/sessions` lists it, with its new subscription count. */
        SessionEvent: {
            session_id: number;
            fabric_index: number;
            /**
             * Format: uint64
             * @deprecated
             * @description Informational; use peer_node_id_hex.
             */
            peer_node_id: number;
            peer_node_id_hex: string;
            /**
             * Format: uint64
             * @deprecated
             * @description Informational; use local_node_id_hex.
             */
            local_node_id: number;
            local_node_id_hex: string;
            is_pase: boolean;
            subscriptions: number;
            /** Format: date-time */
            last_activity: string;
            /** Format: date-time */
            last_peer_activity: string;
            idle_seconds: number;
            peer_idle_seconds: number;
        };
        ExposureEvent: {
            keys: string[];
        };
        SurfaceChangedEvent: {
            /** @description The key of the endpoint whose served surface an assembly changed (go-fabric node.Observers.OnSurfaceChanged, one endpoint per event); "" is the root endpoint. */
            endpoints: string[];
        };
        /** @description The payload of attribute_changed (0.4.1) — go-fabric node.Observers.OnAttributeChanged, one cluster of one endpoint per event, ids only. */
        AttributeChangedEvent: {
            endpoint: number;
            /** @description The cluster id as `id_hex` elsewhere: "0x" and at least four uppercase hex digits. */
            cluster_hex: string;
            /** @description The ids of the attributes that changed, ascending, in hex. */
            attributes: string[];
        };
        /** @description go-fabric surface.Report (surface/policy.go wireReport). */
        SurfaceReport: {
            /** @description The report reads the assembled topology. */
            assembled: boolean;
            /** @description The surface changes announced in this process, oldest first (the node keeps the last hundred). */
            changed: components["schemas"]["SurfaceChange"][];
            /** @description Every decision of the policy chain, in its order. */
            decisions: components["schemas"]["SurfaceDecision"][];
            effective: components["schemas"]["SurfaceEffective"];
            /** @description The enabled ahead-of-matter.js register IDs without the retired ones, sorted. */
            extensions: string[];
            /** @description The specification level the surface is composed at. */
            level: string;
            level_origin: components["schemas"]["SurfaceLevelOrigin"];
            /** @description The digest of the policies, 64 hex digits. */
            policies: string;
            /** @description The selected controller profiles, sorted. */
            profiles: string[];
            /** @description The Matter version the node is built at, "1.6"; empty when its policies name none (0.30.0). */
            version: string;
            /**
             * @description Whether go-fabric serves that version completely or as a preview; null without a version (0.30.0).
             * @enum {string|null}
             */
            version_state: "complete" | "preview" | null;
            /** @description The elements the level policy withheld an endpoint for. */
            withheld: components["schemas"]["SurfaceElement"][];
        };
        /** @description Where the report's level comes from (go-fabric surface.LevelOrigin, surface/profile.go wireLevelOrigin). */
        SurfaceLevelOrigin: {
            /**
             * @description "pin": neither an explicit level nor a selected profile sets it; "explicit": the policies' level; "profile": the selected profiles in `profiles`.
             * @enum {string}
             */
            kind: "pin" | "explicit" | "profile";
            /** @description The selected profiles that set the level, sorted; present only for the kind "profile". */
            profiles?: string[];
        };
        /** @description Why a policy judged an element as it did (go-fabric surface.Reason, surface/reason.go wireReason); {} for a silent keep. A reader branches on `code`; the page renders the text. */
        SurfaceReason: {
            /**
             * @description Absent for no reason.
             * @enum {string}
             */
            code?: "custom" | "extension-not-enabled" | "absent-at-level" | "withheld" | "feature-set-invalid" | "surface-change-signal" | "server-internal" | "profile-remove" | "profile-warn" | "mandatory-at-pin" | "absent-at-version" | "withheld-at-version";
            /** @description What the code names: a host policy's own text ("custom"), the register row ("extension-not-enabled"), the level ("absent-at-level", "withheld"), the Matter version ("absent-at-version"), why the module does not serve the feature ("withheld-at-version"), "<profile>: <reason> (<source>)" ("profile-remove"), the matching rules ("profile-warn"), the overruled reason's detail ("mandatory-at-pin"). */
            detail?: string;
            /**
             * @description For "mandatory-at-pin" only: the code of the removing policy's reason, whose detail is `detail`.
             * @enum {string}
             */
            overruled?: "custom" | "extension-not-enabled" | "absent-at-level" | "withheld" | "feature-set-invalid" | "surface-change-signal" | "server-internal" | "profile-remove" | "profile-warn";
        };
        /** @description How one side of an element change has the element (go-fabric surface.State, surface/change.go wireState). */
        SurfaceState: {
            /** @description The element is there; false on the side where it is new or gone. */
            present: boolean;
            /** @description A device type's entries' revisions in DeviceTypeList order, or a cluster's ClusterRevision; absent otherwise. */
            revisions?: number[];
            /** @description The positions in DeviceTypeList of a device type's entries when only their order moved; absent otherwise. */
            positions?: number[];
            /**
             * @description The command list a command change is about; absent for another kind.
             * @enum {string}
             */
            list?: "accepted" | "generated";
        };
        /** @description go-fabric surface.Surface (surface/surface.go wireSurface). */
        SurfaceEffective: {
            /** @description The endpoints other than the root, by key. */
            endpoints: components["schemas"]["SurfaceEndpoint"][];
            root: components["schemas"]["SurfaceEndpoint"];
        };
        SurfaceEndpoint: {
            /** @description The server clusters, by id. */
            clusters: components["schemas"]["SurfaceCluster"][];
            /** @description The device types in the Descriptor's order. */
            deviceTypes: components["schemas"]["SurfaceDeviceType"][];
            /** @description The endpoint's rendered stable key; "" for the root, "aggregator" for the Aggregator, "@<number>" for an endpoint without a key. */
            key: string;
            /** @description The endpoint number; absent until the endpoint is assembled, and for the root. */
            number?: number;
        };
        SurfaceDeviceType: {
            /** @description Device type id, "0x" and four hex digits. */
            id: string;
            revision: number;
        };
        SurfaceCluster: {
            /** @description AcceptedCommandList, sorted. */
            accepted: string[];
            /** @description AttributeList, sorted. */
            attributes: string[];
            /** @description The events served, sorted. */
            events: string[];
            featureMap: string;
            /** @description GeneratedCommandList, sorted. */
            generated: string[];
            id: string;
            /** @description ClusterRevision. */
            revision: number;
        };
        /** @description One candidate element of an endpoint's surface (surface.Element). */
        SurfaceElement: {
            /** @description The cluster id; "0x00000000" for a device type. */
            cluster: string;
            /** @description The endpoint's key; "" for the root. */
            endpoint: string;
            /** @description The device type id, the cluster id, the feature's one-bit mask, or the attribute, command or event id. */
            id: string;
            /** @enum {string} */
            kind: "device-type" | "cluster" | "feature" | "attribute" | "command" | "event";
            /** @description Removing the element would make the composition invalid at the pin. */
            mandatory: boolean;
            /** @enum {string} */
            origin: "cluster-mandatory" | "device-type" | "host-declared" | "kit-default";
            /** @description The ahead-of-matter.js register ID it is served against; "" for the matter.js baseline. */
            reference: string;
        };
        /** @description One policy's judgement of one element (surface.Decision). */
        SurfaceDecision: {
            cluster: string;
            endpoint: string;
            id: string;
            /** @enum {string} */
            kind: "device-type" | "cluster" | "feature" | "attribute" | "command" | "event";
            mandatory: boolean;
            /** @enum {string} */
            origin: "cluster-mandatory" | "device-type" | "host-declared" | "kit-default";
            /** @description The policy's name: "level", "reference", "profile:<name>" or a host's own. */
            policy: string;
            reason: components["schemas"]["SurfaceReason"];
            reference: string;
            /** @enum {string} */
            verdict: "keep" | "warn" | "remove" | "refuse";
        };
        /** @description One announced change of an endpoint's served surface (surface.SurfaceChange). */
        SurfaceChange: {
            /** @description The new surface's digest, 64 hex digits. */
            after: string;
            /**
             * Format: date-time
             * @description When the node raised the ConfigurationVersion.
             */
            at: string;
            /** @description The digest last persisted for the endpoint. */
            before: string;
            /** @description The differences; empty when only the earlier digest was available. */
            changes: components["schemas"]["SurfaceElementChange"][];
            /** @description The endpoint's key. */
            endpoint: string;
        };
        /** @description One element-level difference (surface.Change). */
        SurfaceElementChange: {
            after: components["schemas"]["SurfaceState"];
            before: components["schemas"]["SurfaceState"];
            cluster: string;
            endpoint: string;
            id: string;
            /** @enum {string} */
            kind: "device-type" | "cluster" | "feature" | "attribute" | "command" | "event";
        };
        ControllerStatus: {
            /** @description Always true; the route is absent without a controller. */
            enabled: boolean;
            fabric_id_hex: string;
            compressed_fabric_id_hex: string;
            fabric_index: number;
            /** @description The controller's own operational node id. */
            node_id_hex: string;
            vendor_id: number;
            vendor_name: string;
            label: string;
            node_count: number;
            capabilities: components["schemas"]["ControllerCapabilities"];
            /** @description The admin token of token mode, as on GET /node/status; absent when the host decides admin rights, and with the host's admin secret (0.18.0). */
            csrf_token?: string;
            /** @description Whether this request has admin rights (0.10.0), as `Status.admin`: present when the host decides admin rights and (0.18.0) with the host's admin secret, absent in token mode. */
            admin?: boolean;
            /** @description As `Status.admin_secret` (0.18.0): true when admin rights take the host's admin secret; absent otherwise. */
            admin_secret?: boolean;
            /** @description As `Status.issue_url` (0.24.0). */
            issue_url?: string;
            /** @description The go-fabric-ui module version that serves this answer (0.31.0), not the host's (`OperationInfo.version`); also without admin rights. A page compares it with its own. */
            ui_version?: string;
        };
        ControllerCapabilities: {
            /** @description The source serves links (0.28.0): the `/controller/links` routes answer. False or absent: they answer 501. */
            links?: boolean;
            /** @description The source keeps diagnostic reports (0.24.0): `…/controller/diagnostic-reports` answer and the stream carries diagnostic_report. False or absent: the three routes answer 501. */
            diagnostic_reports?: boolean;
            /** @description The source serves the OTA provider's stored images (0.19.0): `GET /controller/updates/images` answers. False: the route answers 501. */
            update_images: boolean;
            /** @description The source serves the onboarding inventory and the host has an admin check (0.13.0) or (0.18.0) an admin secret; false: `GET /controller/inventory` and `PUT`/`DELETE /controller/nodes/{id}/onboarding-code` answer 501. */
            onboarding_codes: boolean;
            /** @description The source serves the controller's diagnostics (0.9.0): `GET /controller/diagnostics`, `/controller/mdns` and `/controller/events` answer, the stream carries controller_diagnostic_event. False: the three routes answer 501. */
            diagnostics: boolean;
            /** @description The controller runs an OTA provider; the update routes answer. */
            ota: boolean;
            /** @description The host stores Wi-Fi and Thread credentials; the credential routes answer. */
            credentials: boolean;
            /** @description The host has a Bluetooth LE central. A commissioning searches over it when the code allows BLE, `network_only` is off and the request names a credential; the `commissioning_progress` event's `ble` says what was decided (0.7.1). */
            ble: boolean;
            /** @description The commissioning runs on without its request and the `/controller/commission/operations` routes answer (0.31.0). */
            commission_operations?: boolean;
            /** @description `forgetNode` takes `confirm` (0.31.0). */
            local_removal?: boolean;
            /** @description `wake_operation` is taken and the `/controller/wake/operations` routes answer (0.31.0). */
            wake_operations?: boolean;
            /** @description `withdrawUpdateConsent` answers (0.31.0). */
            update_withdrawal?: boolean;
        };
        /** @enum {string} */
        ConnectionState: "connected" | "disconnected" | "reconnecting" | "waiting_for_discovery";
        /** @description The controller's sessions and peers (0.9.0, go-fabric `diag.SessionDiagnostics`). */
        ControllerDiagnostics: {
            /**
             * Format: date-time
             * @description When the snapshot was taken, on the controller's clock; every age is measured against it.
             */
            as_of: string;
            occupancy: components["schemas"]["Occupancy"];
            /** @description The open sessions, by peer, then session. */
            sessions: components["schemas"]["Session"][];
            /** @description One entry per peer, in the order the peers joined. */
            peers: components["schemas"]["ControllerPeer"][];
        };
        /** @description One of the controller's peers (0.9.0, go-fabric `diag.PeerInfo`): a node on our fabric the controller keeps a connection to. */
        ControllerPeer: {
            node_id_hex: string;
            fabric_index: number;
            /** @description A commissioned node of the controller's registry has this address; a peer the host added itself has none. */
            registered: boolean;
            state?: components["schemas"]["ConnectionState"];
            /** @description Why the node's stored state did not load; absent when it did or without a registered node. */
            load_error?: string;
            /**
             * Format: int64
             * @description How long the peer's connection process has been trying; 0 when none runs.
             */
            time_offline_ms: number;
            /** @description The address the peer's sessions use; absent when none is known. */
            operational_address?: string;
            /** @description The discovered SRV target that owns the operational address; absent when none does. */
            operational_host?: string;
            /** @description The peer refused TCP. */
            tcp_unsupported: boolean;
            /** @description The peer's operational service is believed reachable. */
            reachable: boolean;
            /** @description The peer's operational instance names the DNS-SD cache holds records for. */
            discovered_names: string[];
            /**
             * Format: date-time
             * @description The last ICD Check-In the peer sent; absent when none arrived.
             */
            last_check_in_at?: string;
            /**
             * Format: date-time
             * @description When the next Check-In is due; absent when the peer is no registered LIT ICD.
             */
            next_expected_check_in?: string;
            /** @description The node's default subscription is established. */
            subscription_active: boolean;
            /** @description The ids of the peer's sessions, each listed in `sessions`. */
            session_ids: number[];
        };
        /** @description The controller's DNS-SD findings (0.9.0, go-fabric `Controller.DiagnoseMDNS`), errors first. Beside the codes of `GET /node/mdns`, `no_operational_names` (a warning): a commissioned node waits for device discovery and the DNS-SD cache holds none of the commissioned nodes' operational records. */
        ControllerMdns: {
            findings: components["schemas"]["MdnsFinding"][];
        };
        ControllerNodeSummary: {
            node_id_hex: string;
            vendor_id?: number;
            vendor_name?: string;
            product_id?: number;
            product_name?: string;
            node_label?: string;
            connection: components["schemas"]["ConnectionState"];
            subscription_active: boolean;
            disabled: boolean;
            /** @description The node has ICD Management. */
            icd: boolean;
            addresses: string[];
            /** Format: date-time */
            commissioned_at?: string;
            /** @description The auto-subscribe setting, not the live subscription (`subscription_active`) (0.10.0). */
            auto_subscribe?: boolean;
            /** @description An onboarding code is stored for the node (0.13.0); absent when the inventory is not served. Decommissioning the node deletes it. */
            has_onboarding_code?: boolean;
            /** @description The node's decommissioning was interrupted — the controller stopped before the device's answer was stored (0.27.0, go-fabric `client.Node.DecommissionUnfinished`): the device may have left the fabric, and the controller does not connect to it. `DELETE /controller/nodes/{id}` decommissions it again, `…/forget` drops it, `…/keep` takes the decommissioning back. Absent when false. */
            decommission_unfinished?: boolean;
            /** @description The node's software version as its Basic Information names it (0.19.0); absent when unknown. */
            software_version?: string;
            /**
             * @description Whether the node can control others by a link (0.28.0). capable: an endpoint serves Binding and is a client of a cluster. events_only: none does, and an endpoint serves Switch, whose presses arrive as events only. Absent otherwise, and while the node's clusters are not known.
             * @enum {string}
             */
            link_source?: "capable" | "events_only";
            /** @description The node's serial number as its Basic Information names it (0.22.0); absent when unknown. */
            serial_number?: string;
            /** @description The endpoints that serve BridgedDeviceBasicInformation, in endpoint order, for the node list's search (0.22.0); absent when the node has none and on the node detail, whose `endpoints` carry the same. */
            bridged_devices?: components["schemas"]["BridgedDeviceSummary"][];
            /** @description True (0.31.0): the node sleeps between check-ins, this controller is its check-in client and it missed none, so that it is not connected is no failure. Absent otherwise. */
            asleep?: boolean;
            /**
             * Format: date-time
             * @description With `asleep` (0.31.0): as `IcdState.next_check_in`; absent when nothing tells.
             */
            next_check_in?: string;
        };
        /** @description A bridged device of a node, as the node list carries it (0.22.0). */
        BridgedDeviceSummary: {
            endpoint: number;
            /** @description BridgedDeviceBasicInformation SerialNumber of the endpoint; absent when empty. */
            serial_number?: string;
            /** @description BridgedDeviceBasicInformation NodeLabel of the endpoint; absent when empty. */
            node_label?: string;
        };
        ControllerNodeList: {
            nodes: components["schemas"]["ControllerNodeSummary"][];
        };
        ForgetRequest: {
            /**
             * @description The user confirmed a removal the device is not told of (0.31.0): any node is then dropped here. Absent: only a node with `decommission_unfinished`, else 409.
             * @constant
             */
            confirm?: "forget-without-device";
        };
        /** @description The commissioned nodes with their kept onboarding codes (0.13.0, go-fabric `controller.Controller.Inventory`). */
        OnboardingInventory: {
            /** @description By node id, as `GET /controller/nodes`. */
            entries: components["schemas"]["OnboardingInventoryEntry"][];
        };
        OnboardingInventoryEntry: {
            /** @description The node id, 16 uppercase hex digits. */
            node_id_hex: string;
            /** @description The node's NodeLabel; absent when unset or not read yet. */
            node_label?: string;
            /** @description Absent when unknown. */
            vendor_id?: number;
            vendor_name?: string;
            /** @description Absent when unknown. */
            product_id?: number;
            product_name?: string;
            serial_number?: string;
            /** @description As the node's `ControllerNodeSummary.decommission_unfinished` (0.27.0); absent when false. */
            decommission_unfinished?: boolean;
            /** @description A code is stored; the fields below are absent without one. */
            has_code: boolean;
            /** @description Secret. The QR code's text (`MT:…`), drawn by the page; absent when the stored code is a manual pairing code, from which no QR code is made up. */
            qr_code?: string;
            /** @description Secret. The manual pairing code, 11 or 21 digits without separators. */
            manual_code?: string;
            source?: components["schemas"]["OnboardingSource"];
            checks?: components["schemas"]["OnboardingChecks"];
            /** Format: date-time */
            stored_at?: string;
        };
        /**
         * @description `paired`: the device accepted the code's passcode at commissioning. `attached`: added afterwards, its passcode unproven.
         * @enum {string}
         */
        OnboardingSource: "paired" | "attached";
        /** @description The identity checks an attached code passed; a check runs only when the node's side of it is known. All false for a paired code. No check proves the passcode or the unit. */
        OnboardingChecks: {
            /** @description The code's vendor id equals the node's. */
            vendor: boolean;
            /** @description The code's product id equals the node's; compared only together with the vendor id. */
            product: boolean;
            /** @description The code's discriminator equals the one the node advertised while commissionable. */
            discriminator: boolean;
        };
        OnboardingCodeRequest: {
            /** @description Secret. A QR code's text (`MT:…`) or a manual pairing code; separators in a manual code are ignored. */
            code: string;
        };
        NodeRecord: {
            /** @description Our fabric index. */
            fabric_index: number;
            /** @description The index the node gave our fabric; absent when unknown. */
            fabric_index_on_peer?: number;
            addresses: string[];
            /** @description The host the commissionable advertisement's SRV record named. */
            hostname?: string;
            /** @description The operational SRV target that owned the node's address (the first of addresses) when it was last reached; absent when unknown or stored before go-fabric 0.20.0. Not hostname, the commissionable advertisement's host. */
            operational_host?: string;
            /** Format: date-time */
            discovered_at?: string;
            /** Format: date-time */
            commissioned_at?: string;
            discriminator?: number;
            announced_vendor_id?: number;
            announced_product_id?: number;
            /** Format: int64 */
            announced_device_type?: number;
            device_name?: string;
        };
        NodeProperties: {
            supports_thread: boolean;
            supports_wifi: boolean;
            supports_ethernet: boolean;
            mains_powered: boolean;
            battery_powered: boolean;
            intermittently_connected: boolean;
            long_idle_time_operating?: boolean;
            thread_sleepy_end_device?: boolean;
            idle_mode_duration_seconds?: number;
            /** Format: int64 */
            specification_version?: number;
            serial_number?: string;
            software_version?: string;
            device_types: number[];
        };
        NodeDeviceType: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            /** @description The device type's name; empty for one the schema does not know. */
            name: string;
            revision?: number;
        };
        NodeCluster: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            /** @description The cluster's name; empty for one the schema does not know. */
            name: string;
            revision: number;
            features: string[];
        };
        NodeEndpoint: {
            endpoint: number;
            /** @description The endpoint whose parts list names this one; absent for the root and top-level endpoints. */
            parent?: number;
            name?: string;
            /** @description BridgedDeviceBasicInformation Reachable, where the endpoint serves it (0.4.0). */
            reachable?: boolean;
            /** @description BridgedDeviceBasicInformation SerialNumber, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            serial_number?: string;
            /** @description BridgedDeviceBasicInformation NodeLabel, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            node_label?: string;
            /** @description BridgedDeviceBasicInformation ProductName, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            product_name?: string;
            /** @description BridgedDeviceBasicInformation UniqueID, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            unique_id?: string;
            device_types: components["schemas"]["NodeDeviceType"][];
            clusters: components["schemas"]["NodeCluster"][];
            /** @description The clusters the endpoint is a client of, its Descriptor's ClientList, by id (0.28.0); empty when it is one of none, absent while the controller has not read the list. */
            client_clusters?: components["schemas"]["ClientCluster"][];
        };
        /**
         * @description One endpoint with its inventory (contract 0.4.0), one shape for both
         *     families. The controller family fills it from its image of the node:
         *     `conformance`, never `scope` or `decisions`; its `clusters` carry no
         *     attribute values. The node family (0.4.1) fills it from what the node
         *     serves: `scope` for a bridged endpoint, `decisions`, never
         *     `conformance`; its `clusters` carry the values.
         */
        EndpointDetail: {
            endpoint_id: number;
            /** @description The endpoint whose parts list names this one; absent for the root and top-level endpoints. */
            parent_endpoint_id?: number;
            /** @description The device type's name as the controller names the endpoint. */
            name: string;
            /** @description BridgedDeviceBasicInformation Reachable where the endpoint serves it; true elsewhere. */
            reachable: boolean;
            /** @description BridgedDeviceBasicInformation SerialNumber, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            serial_number?: string;
            /** @description BridgedDeviceBasicInformation NodeLabel, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            node_label?: string;
            /** @description BridgedDeviceBasicInformation ProductName, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            product_name?: string;
            /** @description BridgedDeviceBasicInformation UniqueID, where the endpoint serves it (0.22.0); absent when it does not or the value is empty. */
            unique_id?: string;
            /** @description The Descriptor's DeviceTypeList in its order. */
            device_types: components["schemas"]["EndpointDeviceType"][];
            /** @description The snapshot scope a node-side endpoint was assembled from; absent on the controller side. */
            scope?: string;
            /** @description The Descriptor's TagList; empty when the endpoint serves none. */
            tags: components["schemas"]["SemanticTag"][];
            /** @description The FixedLabel LabelList, then the UserLabel LabelList. */
            labels: components["schemas"]["EndpointLabel"][];
            /** @description The endpoint numbers of its direct children — the endpoints whose parent it is, not every descendant its PartsList names. */
            parts: number[];
            /** @description The server clusters in id order. */
            clusters: components["schemas"]["ClusterDetail"][];
            conformance?: components["schemas"]["ConformanceVerdict"];
            /** @description The node's surface decisions on this endpoint (0.4.1, node family only), as `GET /node/surface` lists them. */
            decisions?: components["schemas"]["SurfaceDecision"][];
        };
        EndpointDeviceType: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            /** @description The device type's name; absent for one the schema does not know. */
            name?: string;
            revision: number;
        };
        SemanticTag: {
            namespace: number;
            tag: number;
            /** @description The manufacturer code of a manufacturer-specific namespace; absent when null. */
            mfg_code?: number;
            label?: string;
        };
        EndpointLabel: {
            label: string;
            value: string;
            /** @description An entry of UserLabel; FixedLabel's otherwise. */
            user: boolean;
        };
        /** @description The device type conformance of the endpoint as the controller judges its image. */
        ConformanceVerdict: {
            /** @enum {string} */
            status: "unknown" | "incomplete" | "clean" | "violated";
            violations: components["schemas"]["ConformanceViolation"][];
            /** @description The server clusters the ServerList names whose inside was not judged. */
            unjudged: components["schemas"]["ClusterElement"][];
        };
        ConformanceViolation: {
            device_type: string;
            /**
             * Format: int64
             * @description Absent for Base and where the violation names no device type.
             */
            device_type_id?: number;
            requirement: string;
            kind: string;
            detail: string;
        };
        /** @description One server cluster with its inventory (contract 0.4.0). */
        ClusterDetail: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            /** @description The cluster's name; absent for one no definition names. */
            name?: string;
            revision: number;
            feature_map_hex: string;
            /** @description The features the feature map sets, in bit order. */
            features: components["schemas"]["ClusterFeature"][];
            /**
             * Format: int64
             * @description The cluster's DataVersion; absent while unknown.
             */
            data_version?: number;
            /** @description The AttributeList in id order. */
            attributes: components["schemas"]["ClusterAttribute"][];
            /** @description The AcceptedCommandList. */
            accepted: components["schemas"]["ClusterElement"][];
            /** @description The GeneratedCommandList. */
            generated: components["schemas"]["ClusterElement"][];
            /** @description The EventList where the peer reports one. */
            events: components["schemas"]["ClusterElement"][];
        };
        ClusterFeature: {
            /** @description The short name ("LT"). */
            code: string;
            /** @description The long name ("Lighting"); absent where no definition names it. */
            title?: string;
            bit: number;
        };
        ClusterAttribute: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            name?: string;
            /** @description The attribute's value as JSON by field name; absent in a structure-only answer or while unknown. */
            value?: unknown;
            /** @description The IM status the attribute was answered with; absent on success. The node family sets it, without a `value`, for an attribute its read path failed (0.5.0). */
            status?: number;
            /** @description The value is or holds a key, passcode or credential by the model: not to be shown (0.29.0). Absent otherwise. The controller family sets it. */
            secret?: boolean;
        };
        /** @description The data model's definition of one cluster (0.29.0). */
        ClusterModel: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            name: string;
            /** @description The definition's revision, 0 where its source states none; the node's own is in the cluster detail. */
            revision: number;
            attributes: components["schemas"]["ModelAttribute"][];
            /** @description The commands a client sends. */
            accepted: components["schemas"]["ModelCommand"][];
            /** @description The commands the cluster answers with. */
            generated: components["schemas"]["ModelCommand"][];
            /** @description The structs the values name, each once; a struct can hold itself. */
            structs: components["schemas"]["ModelStruct"][];
        };
        ModelAttribute: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            name: string;
            writable: boolean;
            write_privilege: components["schemas"]["ModelPrivilege"];
            /** @description The write must be timed; the server sends it so without `timed_ms`. */
            timed: boolean;
            value: components["schemas"]["ModelValue"];
        };
        ModelCommand: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            name: string;
            privilege: components["schemas"]["ModelPrivilege"];
            /** @description The invoke must be timed; the server sends it so without `timed_ms`. */
            timed: boolean;
            fields: components["schemas"]["ModelField"][];
        };
        /**
         * @description The privilege the write or the invoke needs.
         * @enum {string}
         */
        ModelPrivilege: "view" | "operate" | "manage" | "administer";
        ModelStruct: {
            name: string;
            fields: components["schemas"]["ModelField"][];
        };
        ModelField: {
            id: number;
            /** @description The member's key in the JSON values and payloads ("identifyTime"). */
            name: string;
            /** @description Mandatory whatever the features; a field that depends on one is false. */
            mandatory: boolean;
            value: components["schemas"]["ModelValue"];
        };
        /** @description The type of a value. The JSON of a `bytes` value is base64, of an `enum` or `bitmap` its number. */
        ModelValue: {
            /** @enum {string} */
            kind: "bool" | "uint" | "int" | "float" | "string" | "bytes" | "enum" | "bitmap" | "struct" | "list" | "any";
            /** @description The name the model gives the type ("percent", "MoveModeEnum"). */
            type: string;
            nullable: boolean;
            /** @description A key, passcode or credential: not to be shown. */
            secret: boolean;
            /** @description The least number, in decimal, by the constraint or the type's width; absent for a kind without one. */
            min?: string;
            /** @description The greatest number, in decimal. */
            max?: string;
            /**
             * Format: int64
             * @description The least length: a string's UTF-8 bytes, an octet string's bytes, a list's entries.
             */
            min_length?: number;
            /** Format: int64 */
            max_length?: number;
            /** @description The constraint as the model writes it ("0 to 254"), also where it depends on another value and `min` and `max` do not hold it. */
            constraint?: string;
            /** @description The model's default as JSON; absent where it states none or one that depends on another value. */
            default?: unknown;
            /** @description An enum's values. */
            values?: components["schemas"]["ModelEnumValue"][];
            /** @description A bitmap's members. */
            members?: components["schemas"]["ModelBitmapMember"][];
            /** @description The name in `structs`; absent for a struct the model does not describe. */
            struct?: string;
            entry?: components["schemas"]["ModelValue"];
        };
        ModelEnumValue: {
            /** Format: int64 */
            value: number;
            name: string;
        };
        ModelBitmapMember: {
            name: string;
            /** @description The first bit. */
            bit: number;
            /** @description The number of bits, 1 for a flag. */
            width: number;
        };
        ClusterElement: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            name?: string;
        };
        /** @description One Matter event (0.4.1), one shape for both families — an event the node served, or one the controller received from a node. */
        EventRecord: {
            /**
             * Format: int64
             * @deprecated
             * @description The node-wide event number (Matter Core 7.14.1.1); use `number_str`.
             */
            number: number;
            /** @description The event number in decimal, exact (0.10.0). */
            number_str?: string;
            /** @enum {string} */
            priority: "debug" | "info" | "critical";
            endpoint: number;
            cluster_hex: string;
            event_hex: string;
            /** @description The event's name in go-fabric's schema; absent for one it does not name. */
            name?: string;
            /**
             * Format: int64
             * @description The event's epoch timestamp in milliseconds; absent when the event carries a system timestamp only, or (0.12.0) a value above the int64 range.
             */
            epoch_ms?: number;
            /** @description The event's data as JSON by field name; absent without data or when it cannot be rendered. */
            data?: unknown;
        };
        EventRecordList: {
            /** @description Oldest first. */
            events: components["schemas"]["EventRecord"][];
        };
        ControllerNodeDetail: {
            node: components["schemas"]["ControllerNodeSummary"];
            record: components["schemas"]["NodeRecord"];
            properties: components["schemas"]["NodeProperties"];
            endpoints: components["schemas"]["NodeEndpoint"][];
        };
        AutoSubscribeRequest: {
            enabled: boolean;
        };
        NodeWindowRequest: {
            /** @description How long the window stays open; 0 or absent is the node's default (900 s). */
            timeout_seconds?: number;
        };
        NodeWindow: {
            manual_code: string;
            qr_code: string;
            passcode: number;
            discriminator: number;
            vendor_id: number;
            product_id: number;
            timeout_seconds: number;
        };
        AttributePath: {
            endpoint: number;
            /** @description The cluster id in hex, `0x` optional ("0x0006"). */
            cluster_hex: string;
            /** @description The attribute id in hex, `0x` optional. */
            attribute_hex: string;
        };
        ReadRequest: {
            paths: components["schemas"]["AttributePath"][];
            /** @description Read fabric-scoped lists filtered to our fabric; absent is true. */
            fabric_filtered?: boolean;
        };
        AttributeValue: {
            endpoint: number;
            cluster_hex: string;
            attribute_hex: string;
            /** @description The attribute's value as JSON; absent when the node answered a status. */
            value?: unknown;
            /** @description The node's status for the path; absent on success. */
            status?: number;
            /**
             * Format: int64
             * @description The DataVersion of the path's cluster the value was read at (0.31.0), for a conditional write; absent with a status and when the node reported none.
             */
            data_version?: number;
        };
        AttributeValueList: {
            values: components["schemas"]["AttributeValue"][];
        };
        WriteRequest: {
            endpoint: number;
            cluster_hex: string;
            attribute_hex: string;
            /** @description The value as JSON, in the shape a read answers. */
            value: unknown;
            /** @description A timed write with this timeout; absent writes untimed unless the attribute needs it. */
            timed_ms?: number;
            /** @description The `data_version` the value was read at (0.31.0): 409 `conflict` when the cluster changed since, and nothing is written. Absent writes unconditionally. */
            data_version?: number;
        };
        WriteResult: {
            /** @description The node's status; 0 is success. */
            status: number;
            cluster_status?: number;
        };
        InvokeRequest: {
            endpoint: number;
            cluster_hex: string;
            command_hex: string;
            /** @description The command's fields by name; absent or null is the empty payload. */
            payload?: unknown;
            timed_ms?: number;
        };
        InvokeResult: {
            /** @description The node's status; 0 is success. */
            status: number;
            cluster_status?: number;
            /** @description The response command's id; absent without a response command. */
            response_command_hex?: string;
            /** @description The response command's fields by name; absent without one. */
            response?: unknown;
        };
        AclTarget: {
            /** @description Absent is any cluster. */
            cluster_hex?: string;
            /** @description Absent is any endpoint. */
            endpoint?: number;
            /** @description Absent is any device type. */
            device_type_hex?: string;
        };
        AclEntry: {
            /**
             * @description `unknown` (0.10.0): a value the node sent that this list does not name.
             * @enum {string}
             */
            privilege: "view" | "proxy_view" | "operate" | "manage" | "administer" | "unknown";
            /**
             * @description `unknown` (0.10.0): a value the node sent that this list does not name.
             * @enum {string}
             */
            auth_mode: "pase" | "case" | "group" | "unknown";
            /** @description Node ids (CASE), group ids (Group) or CATs in hex; empty is every subject of the auth mode. */
            subjects_hex: string[];
            /** @description Empty is the whole node. */
            targets: components["schemas"]["AclTarget"][];
            /** @description Set by the node; ignored in a write. */
            fabric_index?: number;
        };
        AclEntryList: {
            entries: components["schemas"]["AclEntry"][];
            /**
             * Format: int64
             * @description The AccessControl cluster's DataVersion the entries were read at (0.30.0), for a conditional write; absent when the node reported none.
             */
            data_version?: number;
        };
        /** @description One entry of `PUT /controller/nodes/{id}/acl` (0.10.0); `AclEntry` without `unknown`. */
        AclEntryWrite: {
            /** @enum {string} */
            privilege: "view" | "proxy_view" | "operate" | "manage" | "administer";
            /** @enum {string} */
            auth_mode: "pase" | "case" | "group";
            /** @description Node ids (CASE), group ids (Group) or CATs in hex; empty is every subject of the auth mode. */
            subjects_hex: string[];
            /** @description Empty is the whole node. */
            targets: components["schemas"]["AclTarget"][];
            /** @description Set by the node; ignored. */
            fabric_index?: number;
        };
        /** @description The body of `PUT /controller/nodes/{id}/acl` (0.10.0). */
        AclWriteRequest: {
            entries: components["schemas"]["AclEntryWrite"][];
            /** @description The `data_version` the entries were read at (0.30.0): 409 `conflict` when the cluster changed since. Absent writes unconditionally. */
            data_version?: number;
        };
        BindingTarget: {
            /** @description A unicast target's node; with `endpoint`. */
            node_id_hex?: string;
            /** @description A groupcast target's group id. */
            group?: number;
            endpoint?: number;
            /** @description Absent is every client cluster of the endpoint. */
            cluster_hex?: string;
            /** @description Set by the node; ignored in a write. */
            fabric_index?: number;
        };
        EndpointBindings: {
            endpoint: number;
            bindings: components["schemas"]["BindingTarget"][];
            /**
             * Format: int64
             * @description The endpoint's Binding cluster's DataVersion the bindings were read at (0.30.0), for a conditional write; absent when the node reported none.
             */
            data_version?: number;
            /** @description The node's status for this endpoint's read (0.10.0), as `AttributeValue.status`; absent on success, `bindings` then `[]`. */
            status?: number;
        };
        /** @description The body of `PUT /controller/nodes/{id}/bindings` (0.10.0). */
        EndpointBindingsWrite: {
            endpoint: number;
            bindings: components["schemas"]["BindingTarget"][];
            /** @description The `data_version` the bindings were read at (0.30.0): 409 `conflict` when the cluster changed since. Absent writes unconditionally. */
            data_version?: number;
        };
        BindingList: {
            endpoints: components["schemas"]["EndpointBindings"][];
        };
        IcdState: {
            supported: boolean;
            lit_supported: boolean;
            registered: boolean;
            /** @enum {string} */
            operating_mode?: "sit" | "lit";
            awake?: boolean;
            available?: boolean;
            /** Format: date-time */
            next_check_in?: string;
            /** Format: date-time */
            last_check_in?: string;
        };
        IcdRegisterRequest: {
            /** @description Register although other administrators' vendors may not support LIT. */
            allow_multi_admin?: boolean;
        };
        IcdUnregisterRequest: {
            /** @description Forget the registration without asking the node. */
            force?: boolean;
        };
        NodeFabric: {
            fabric_index: number;
            fabric_id_hex: string;
            node_id_hex: string;
            vendor_id: number;
            vendor_name: string;
            label: string;
            /** @description This controller's fabric. */
            own: boolean;
        };
        NodeFabricList: {
            fabrics: components["schemas"]["NodeFabric"][];
        };
        DiscoveredRef: {
            instance_name: string;
            /** @description Searched for again when the controller no longer holds the discovery. */
            long_discriminator?: number;
        };
        /** @description Either `code`, or `discovered` with `passcode`. */
        CommissionRequest: {
            /** @description A QR payload ("MT:…") or a manual pairing code. */
            code?: string;
            discovered?: components["schemas"]["DiscoveredRef"];
            /** @description Not 11111111, 22222222, … 88888888, 12345678 or 87654321 (400, 0.10.0). */
            passcode?: number;
            /** @description The stored Wi-Fi credential to put the device on. */
            wifi_id?: string;
            /** @description The stored Thread dataset to put the device on. */
            thread_id?: string;
            /** @description Never commission over Bluetooth LE, and the `commissioning_progress` event's `ble` reason is `network_only` (0.7.1). */
            network_only?: boolean;
            /** @description The whole commissioning's bound, a device search included. Absent (0.11.0): a `discovered` device's commissioning is bounded at 600 s; for a `code` the search for the device keeps its own bound (the host's, else go-fabric's 3 minutes), and the commissioning of a found device is bounded at 600 s after it (0.12.0; before, it had no bound of this route's). None of these bounds ends a commissioning once CommissioningComplete is started (go-fabric v0.29.0 on: from there each exchange's response timeout bounds it). */
            timeout_seconds?: number;
            terms_and_conditions?: components["schemas"]["TermsAcknowledgement"];
            /** @description The client's id for this commissioning, echoed as `commissioning_id` on its `commissioning_progress` events (0.10.0); absent: the server draws one. */
            commissioning_id?: string;
        };
        /** @description A request that waits for a sleeping device, or ended (0.31.0). Never the request's payload (a command's fields, a written value, entries), never the answer's body (a response, a window's codes), never a problem's `detail`. */
        WakeOperation: {
            wake_operation: string;
            /** @description The number of its last wake_progress event. */
            seq: number;
            /** @enum {string} */
            kind: "invoke" | "write" | "acl" | "bindings" | "decommission" | "interview" | "window_open" | "window_close" | "fabric_remove" | "icd_unregister";
            node_id_hex: string;
            /** @description invoke, write, bindings. */
            endpoint?: number;
            /** @description invoke, write. */
            cluster_hex?: string;
            /** @description invoke: the command; write: the attribute. */
            member_hex?: string;
            /** Format: date-time */
            started_at: string;
            /** @description While it waits: the seconds until it gives up, at the time of this answer. Absent once sent or ended. */
            left_seconds?: number;
            /**
             * Format: date-time
             * @description Absent while it runs.
             */
            ended_at?: string;
            /** @enum {string} */
            phase: "started" | "succeeded" | "failed";
            /** @description True while it waits; false from the moment the device may have been asked, and after the end. */
            cancellable: boolean;
            /** @description False: nothing was sent, and once ended nothing will be. True: the device may have been asked; `phase` tells the rest. An icd_unregister that failed then may still happen when the device next wakes. */
            sent: boolean;
            /** @description Ended: the HTTP status its request answered, or would have. */
            status?: number;
            /** @description Ended, invoke, write, acl and bindings: the interaction status of the answer. Not 0: the node refused, also when `phase` is succeeded. */
            im_status?: number;
            /** @description Ended: as the answer's, where it has one. */
            cluster_status?: number;
            /** @description failed: `type`, `code`, `title`, `status`, `report_id`, `node_id_hex` and `next_check_in` of the problem the request answered. */
            problem?: components["schemas"]["Problem"];
        };
        WakeOperationList: {
            operations: components["schemas"]["WakeOperation"][];
        };
        /** @description A commissioning that runs or ended (0.31.0). Never the code, a passcode or a credential. */
        CommissioningOperation: {
            commissioning_id: string;
            /** @description The number of its last commissioning_progress event. */
            seq: number;
            /** Format: date-time */
            started_at: string;
            /**
             * Format: date-time
             * @description Absent while it runs.
             */
            ended_at?: string;
            /** @enum {string} */
            phase: "started" | "succeeded" | "failed";
            /** @description False from the start of CommissioningComplete on, and after the end. */
            cancellable: boolean;
            /** @description Every step reported so far, in order, each in its last phase. */
            steps: components["schemas"]["PairingStep"][];
            ble?: components["schemas"]["BLEDecision"];
            /** @description succeeded: the node. */
            node_id_hex?: string;
            /** @description succeeded. not_saved: the node works and its record could not be stored; it is gone after a restart unless the store works again. */
            warnings?: "not_saved"[];
            /** @description failed: the problem the request answered, as `type`, `code`, `title`, `status`, `report_id` and terms_required's members. Without `detail`, which only the request's own answer carries. */
            problem?: components["schemas"]["Problem"];
        };
        CommissioningOperationList: {
            operations: components["schemas"]["CommissioningOperation"][];
        };
        /** @description The payload of the event `stream_check` and its answer (0.31.0). */
        StreamCheck: {
            /** @description Drawn for one stream and one check. */
            id: string;
        };
        /** @description The Terms and Conditions acknowledgement the commissioning sends with GeneralCommissioning's SetTCAcknowledgements (0.7.0; go-fabric commissioner.Options.TermsAndConditions, chip-tool's --tc-acknowledgements-version and --tc-acknowledgements). A device that requires terms fails the commissioning without one, or with one below its version, with 409 terms_required (0.8.0; before 0.8.0 a 502 at CommissioningComplete); absent sends none. */
        TermsAcknowledgement: {
            /** @description The version of the terms the user accepted. */
            version: number;
            /** @description The bitmap of the terms the user accepted. */
            acknowledgements: number;
        };
        Discovered: {
            instance_name: string;
            hostname?: string;
            addresses: string[];
            port?: number;
            long_discriminator: number;
            vendor_id?: number;
            vendor_name?: string;
            product_id?: number;
            /** Format: int64 */
            device_type?: number;
            device_name?: string;
            commissioning_mode: number;
            /** Format: int64 */
            pairing_hint?: number;
            pairing_instruction?: string;
        };
        DiscoveredList: {
            devices: components["schemas"]["Discovered"][];
        };
        ClientCluster: {
            /** Format: int64 */
            id: number;
            id_hex: string;
            /** @description The cluster's name; empty for one the schema does not know. */
            name: string;
            /** @description A link to an endpoint that serves the cluster names it unless the user says otherwise (0.28.0): an application cluster whose clients take their peers from Bindings (go-fabric link.MatchClusters), so neither Identify nor Groups. */
            propose: boolean;
        };
        LinkEnd: {
            node_id_hex: string;
            endpoint: number;
        };
        LinkEndRef: {
            node_id_hex: string;
            endpoint: number;
        };
        LinkCluster: {
            /** @description Absent for the Binding without a cluster, which is for the whole endpoint. */
            cluster_hex?: string;
            /** @description The cluster's name; absent for the whole endpoint and for one the schema does not know. */
            name?: string;
            state: components["schemas"]["LinkState"];
        };
        /**
         * @description How a Binding stands (0.28.0). Every state can be removed.
         *     ok: a grant on the target covers it, or it needs none (a target on
         *     the source's own node). grant_missing: the target refuses the
         *     source; `planLinks` and `createLinks` with the same source, target
         *     and cluster add the grant. target_unknown: the controller holds no
         *     node with the target's id — it left the fabric, or another
         *     controller of the fabric has it, which the page says before it
         *     removes the link. not_read: the controller does not know the
         *     target's access control; `planLinks` with the same source, target
         *     and cluster reads it.
         * @enum {string}
         */
        LinkState: "ok" | "grant_missing" | "target_unknown" | "not_read";
        Link: {
            source: components["schemas"]["LinkEnd"];
            target: components["schemas"]["LinkEnd"];
            /** @description One entry per Binding, the one for the whole endpoint first, then by cluster id. */
            clusters: components["schemas"]["LinkCluster"][];
            /** @description The worst of its clusters: grant_missing, target_unknown, not_read, ok. */
            state: components["schemas"]["LinkState"];
        };
        /** @description Grants for one source node on one target endpoint that no known Binding needs (0.28.0); `removeLinks` with `grants` removes them. */
        LinkGrant: {
            /** @description The node that is granted control. */
            subject_hex: string;
            target: components["schemas"]["LinkEnd"];
            clusters: components["schemas"]["LinkGrantCluster"][];
            /**
             * @description orphan: the subject's Bindings are all known and none needs
             *     them. subject_unknown: the controller holds no node with the
             *     subject's id; it may have left the fabric, or be a node of
             *     another controller of the fabric that still needs them, which
             *     the page says before it removes them. subject_unread: not all
             *     of the subject's Bindings are known; `removeLinks` reads them
             *     first and refuses with `link_grant_needed` when one needs them.
             * @enum {string}
             */
            state: "orphan" | "subject_unknown" | "subject_unread";
        };
        LinkGrantCluster: {
            /** @description Absent for the whole endpoint. */
            cluster_hex?: string;
            name?: string;
        };
        /** @description A list the controller's image of a node does not hold (0.28.0), so the links may be more than those shown. `POST /controller/nodes/{id}/interview` reads the node again. */
        LinkUnread: {
            node_id_hex: string;
            /** @enum {string} */
            list: "binding" | "access_control";
            /** @description binding: the endpoint whose Bindings are not known; absent when no endpoint of the node is known. */
            endpoint?: number;
        };
        OtherBindings: {
            node_id_hex: string;
            endpoint: number;
            count: number;
        };
        LinkList: {
            /** @description By source, then target. */
            links: components["schemas"]["Link"][];
            /** @description The grants no known Binding needs, by target, then subject. */
            grants: components["schemas"]["LinkGrant"][];
            unread: components["schemas"]["LinkUnread"][];
            /** @description How many Bindings of an endpoint are no links: to a group, or without a node and an endpoint. They are left as they are. */
            other_bindings: components["schemas"]["OtherBindings"][];
        };
        LinkEndpoint: {
            node_id_hex: string;
            endpoint: number;
            name?: string;
            /** @description A bridged device's own label; absent otherwise. */
            node_label?: string;
            device_types: components["schemas"]["NodeDeviceType"][];
            client_clusters: components["schemas"]["ClientCluster"][];
            server_clusters: components["schemas"]["NodeCluster"][];
            /** @description The endpoint can be the source of a link: it serves Binding and is a client of a cluster. */
            source: boolean;
            /**
             * @description Why it cannot, present when `source` is false. not_read: its Descriptor's lists are not known. events_only: it serves Switch and reports presses as events only. no_binding_cluster: it has no place for a Binding. no_client_clusters: it sends no commands.
             * @enum {string}
             */
            source_reason?: "not_read" | "events_only" | "no_binding_cluster" | "no_client_clusters";
            delivery: components["schemas"]["LinkDelivery"];
            connection: components["schemas"]["ConnectionState"];
        };
        /**
         * @description What becomes of a request to the node now (0.28.0). now: it goes out to a node that is awake as far as the controller knows. await_wake: the node sleeps, and the request waits until it reports awake. sleepy: the node sleeps between messages and gives no sign when it is awake, so the answer may come late.
         * @enum {string}
         */
        LinkDelivery: "now" | "await_wake" | "sleepy";
        LinkEndpointList: {
            endpoints: components["schemas"]["LinkEndpoint"][];
        };
        /** @description A target endpoint with what the link names on it: `clusters_hex` or `all_clusters`, exactly one of them (else 400). To name both Bindings of one endpoint, list the endpoint twice. */
        LinkTarget: {
            node_id_hex: string;
            endpoint: number;
            /** @description The clusters, each as hex; not with `all_clusters`. */
            clusters_hex?: string[];
            /** @description The whole endpoint: one Binding without a cluster, granted for every cluster of the endpoint. Instead of `clusters_hex`. */
            all_clusters?: boolean;
        };
        /** @description Grants for one source node on one target endpoint, as a `LinkGrant` lists them: `clusters_hex` or `all_clusters`, exactly one of them (else 400). */
        LinkGrantTarget: {
            subject_hex: string;
            /** @description The target node. */
            node_id_hex: string;
            endpoint: number;
            /** @description The clusters, each as hex; not with `all_clusters`. */
            clusters_hex?: string[];
            /** @description The whole endpoint: one Binding without a cluster, granted for every cluster of the endpoint. Instead of `clusters_hex`. */
            all_clusters?: boolean;
        };
        LinkPlanRequest: {
            source: components["schemas"]["LinkEndRef"];
            targets: components["schemas"]["LinkTarget"][];
        };
        LinkRequest: {
            source: components["schemas"]["LinkEndRef"];
            targets: components["schemas"]["LinkTarget"][];
            /** @description `LinkPlan.plan` of the plan the user approved. */
            plan: string;
            /** @description The client's id for the operation: on its `link_progress` events and for `cancelLinkOperation`. 409 `conflict` when an operation with it runs or ran a short while ago: `getLinkOperation` says how it stands. At most 16 operations run at once, then 409 `link_too_many_operations`. */
            operation: string;
            /** @description How long a request to a sleeping node waits for it to wake; absent is 120. */
            wait_seconds?: number;
        };
        /** @description `targets` with their one `source`, `grants`, or both. */
        LinkRemovalRequest: {
            source?: components["schemas"]["LinkEndRef"];
            targets?: components["schemas"]["LinkTarget"][];
            grants?: components["schemas"]["LinkGrantTarget"][];
            /** @description As in `LinkRequest`. */
            operation: string;
            /** @description As in `LinkRequest`. */
            wait_seconds?: number;
        };
        LinkChange: {
            /** @enum {string} */
            kind: "grant" | "binding";
            /** @enum {string} */
            action: "add" | "remove";
            /** @description The node that is written: a grant's target node, a Binding's source node. */
            node_id_hex: string;
            /** @description grant: the source node it lets in. */
            subject_hex?: string;
            /** @description binding: the endpoint that holds it. */
            source_endpoint?: number;
            target: components["schemas"]["LinkEnd"];
            /** @description Absent for the whole endpoint. */
            cluster_hex?: string;
            /** @description The cluster's name; absent when unknown. */
            name?: string;
        };
        LinkWarning: {
            /**
             * @description await_wake and sleepy as in `LinkDelivery`; offline: the node is not connected, and sleeps in neither way.
             * @enum {string}
             */
            code: "await_wake" | "sleepy" | "offline";
            node_id_hex: string;
        };
        LinkPlan: {
            /** @description A digest of `changes`, which `createLinks` takes back. */
            plan: string;
            /** @description Nothing is missing: every link asked for stands with its grant. */
            empty: boolean;
            /** @description What would be written, in order. */
            changes: components["schemas"]["LinkChange"][];
            /** @description The nodes of the request that will be slow to answer, or may not. */
            warnings: components["schemas"]["LinkWarning"][];
        };
        /** @description What was written (0.28.0). The link list follows when the nodes report their change (`node_updated`). */
        LinkResult: {
            changes: components["schemas"]["LinkChange"][];
            /** @description How many writes were repeated because the list changed in between. */
            retries: number;
            /** @description removeLinks: the target nodes the controller does not hold. Their Bindings went; whether a grant stands on them could not be looked at. */
            unknown_nodes: string[];
        };
        /** @description What stands after an operation that failed once it had begun (0.28.0): on a `link_*` problem and on the failed `link_progress`. Absent when the operation was refused before it asked a device. */
        LinkOutcome: {
            /**
             * @description Where it failed: check — looking at the devices' lists before the first write; acl — a target's grants; binding — the source's Bindings.
             * @enum {string}
             */
            stage: "check" | "acl" | "binding";
            /** @description The node it failed on; absent when that is not known. */
            node_id_hex?: string;
            /**
             * @description The source's Bindings: unchanged; written — as asked: a removal took them off before it failed, and its grants still have to go; restored — changed and written back; partial — changed, and writing them back failed; unknown — they could not be read after the failure.
             * @enum {string}
             */
            binding: "unchanged" | "written" | "restored" | "partial" | "unknown";
            /** @description createLinks: the grants it had written. removeLinks: the grants it was to remove. */
            grants: components["schemas"]["LinkGrantOutcome"][];
            /** @description Something is, or may be, other than before the operation. False: nothing was changed, or all of it was taken back. */
            changed: boolean;
            /**
             * @description The action that follows. retry: the same request again — createLinks after a new plan; for removeLinks it finishes the removal. undo: `removeLinks` with the same source and targets takes off what a failed createLinks left; a retry is possible as well.
             * @enum {string}
             */
            recovery: "retry" | "undo";
        };
        LinkGrantOutcome: {
            subject_hex: string;
            target: components["schemas"]["LinkEnd"];
            /** @description Absent for the whole endpoint. */
            cluster_hex?: string;
            name?: string;
            /**
             * @description Whether the target holds the grant now. unconfirmed: the write that takes it off was sent, no answer came and the node could not be looked at again, so it may or may not. needed: it stands and stays, since a Binding someone else wrote meanwhile needs it.
             * @enum {string}
             */
            state: "stands" | "gone" | "unconfirmed" | "needed";
            /** @description Why it could not be written or taken back, when that is known. */
            detail?: string;
        };
        LinkCheckRequest: {
            targets: components["schemas"]["LinkTarget"][];
            /** @description How long to watch; absent is 30. */
            timeout_seconds?: number;
        };
        LinkCheck: {
            /**
             * @description reacted: a linked cluster of a target changed. silent: none did in the time. not_observable: the controller gets no reports of the clusters, so nothing can be said.
             * @enum {string}
             */
            state: "reacted" | "silent" | "not_observable";
            target?: components["schemas"]["LinkEnd"];
            /** @description reacted: the cluster that changed. */
            cluster_hex?: string;
            name?: string;
            /** @description The targets the controller gets no reports of, whatever the state: nothing can be said about them. Absent when there is none. */
            not_observable?: components["schemas"]["LinkEnd"][];
        };
        LinkOperation: {
            /** @description The operation's last event: started or step while it runs, else its end with `result`, or `code` and `link_outcome`. */
            progress: components["schemas"]["LinkProgress"];
            /** @description The wait the operation is in: the event of a queued, await_wake or sleepy_node step that still holds, `remaining_seconds` as of this answer. `progress` is then this event or the step it announced. Absent when it waits for nothing. */
            wait?: components["schemas"]["LinkProgress"];
            /** @description The operation's id (0.31.0). */
            operation?: string;
            /**
             * @description (0.31.0)
             * @enum {string}
             */
            kind?: "create" | "remove";
            /**
             * Format: date-time
             * @description (0.31.0)
             */
            started_at?: string;
            /**
             * Format: date-time
             * @description (0.31.0) Absent while it runs.
             */
            ended_at?: string;
            /** @description (0.31.0) The request's source, without clusters; absent for a removal of grants only. */
            source?: components["schemas"]["LinkOperationEnd"];
            /** @description (0.31.0) The targets as the request named them; absent for a removal of grants only. */
            targets?: components["schemas"]["LinkOperationEnd"][];
        };
        /** @description The source or a target of a link operation, as its request named it (0.31.0). */
        LinkOperationEnd: {
            node_id_hex: string;
            endpoint: number;
            clusters_hex?: string[];
            all_clusters?: boolean;
        };
        LinkOperationList: {
            operations: components["schemas"]["LinkOperation"][];
        };
        /**
         * @description The payload of link_progress (0.28.0). A wait for a node is told
         *     before the step that waits: await_wake or sleepy_node, then at once
         *     the step on the same node (read, write_acl, write_binding,
         *     restore_binding, withdraw), and only then the request waits. So the
         *     wait holds through that one step, until the next event after it. A
         *     queued step holds until the next event.
         */
        LinkProgress: {
            operation: string;
            /** @description The event's number within the operation, from 1 without a gap: an answer of `getLinkOperation` with a lower one than an event seen is older than it. */
            seq: number;
            /** @enum {string} */
            phase: "started" | "step" | "succeeded" | "failed";
            /**
             * @description step: what begins on the node. queued: another operation works on it, and this one goes on when that has ended. read: its lists are read. await_wake: the next request waits for the sleeping node; a press of a button on it helps. sleepy_node: the next request goes out at once to a node that sleeps between messages and may answer late. write_acl, write_binding: the grants, the Bindings. retry: the write is repeated because the list changed in between. restore_binding, withdraw: after a failure the Bindings are written back, the grants taken off.
             * @enum {string}
             */
            step?: "queued" | "read" | "await_wake" | "sleepy_node" | "write_acl" | "write_binding" | "retry" | "restore_binding" | "withdraw";
            /** @description step: the node. failed: as the problem's. */
            node_id_hex?: string;
            /**
             * Format: date-time
             * @description await_wake: when the node is expected to report awake; absent when nothing tells.
             */
            check_in?: string;
            /**
             * Format: date-time
             * @description queued: when this operation gives up waiting. await_wake: when the wait ends without the node. sleepy_node: about when the attempt is given up without an answer, not when the node wakes. Absent when nothing bounds it.
             */
            deadline?: string;
            /** @description The seconds until `deadline` when the event was written, for a countdown that does not rest on the client's clock. */
            remaining_seconds?: number;
            result?: components["schemas"]["LinkResult"];
            /** @description failed: the problem's `code`. */
            code?: string;
            /** @description failed: as the problem's. */
            needed?: number;
            /** @description failed: as the problem's. */
            limit?: number;
            link_outcome?: components["schemas"]["LinkOutcome"];
        };
        Credential: {
            /** @enum {string} */
            kind: "wifi" | "thread";
            id: string;
            /** @description The SSID of a Wi-Fi credential, the network name of a Thread dataset. */
            name: string;
            /** @description The host's default entry (0.7.1): the one a commissioning started without a choice would use on the host's own interfaces; the pages preselect it. Absent is false. */
            default?: boolean;
            dataset?: components["schemas"]["ThreadDatasetIdentity"];
        };
        CredentialList: {
            credentials: components["schemas"]["Credential"][];
        };
        /** @description What a stored Thread dataset says about its network, beside the name (0.28.0): enough to tell a stale dataset from the current one, and no secret — neither the network key nor the PSKc nor the dataset. Absent for a Wi-Fi credential and from a host that does not say it. A member the dataset does not carry is absent. */
        ThreadDatasetIdentity: {
            channel?: number;
            /** @description The PAN ID as four uppercase hex digits. */
            pan_id?: string;
            /** @description The Extended PAN ID as uppercase hex: two datasets with the same one are of one network. */
            ext_pan_id?: string;
            /** @description The active timestamp's 64-bit value in decimal, exact; of two datasets of one network the higher is the later. Absent without a valid one. */
            active_timestamp?: string;
            /**
             * Format: int64
             * @description The seconds of the active timestamp, its upper 48 bits, the number OpenThread's command line prints.
             */
            active_timestamp_seconds?: number;
            /** @description The stored bytes are no well-formed dataset; every other member is absent then, since a field could hold bytes of another one. Absent is false. */
            damaged?: boolean;
        };
        CredentialStored: {
            /** @description The dataset is stored, and the host doubts it (0.28.0), for example since it knows a newer one of the same network: one English sentence for the user, without a secret. Absent without a doubt. */
            warning?: string;
        };
        CredentialRequest: {
            /** @enum {string} */
            kind: "wifi" | "thread";
            id: string;
            /** @description Wi-Fi; required for it. */
            ssid?: string;
            /** @description Wi-Fi; write-only. */
            passphrase?: string;
            /** @description Thread; the operational dataset as hex MeshCoP TLVs, write-only. */
            dataset_hex?: string;
        };
        FabricLabelRequest: {
            /** @description At most 32 bytes of UTF-8; a longer label is 400 (0.10.0). */
            label: string;
        };
        PendingUpdate: {
            node_id_hex: string;
            vendor_id: number;
            product_id: number;
            /** Format: int64 */
            target_software_version: number;
            /** @enum {string} */
            status: "queued" | "in_progress" | "stalled";
            /** @description The last status the node reported; absent before one. */
            progress_status?: string;
            /** Format: date-time */
            progress_at?: string;
            /** Format: int64 */
            transferred?: number;
            /** Format: int64 */
            length?: number;
            /**
             * Format: date-time
             * @description Since when this process holds the entry (0.31.0); absent when unknown.
             */
            queued_at?: string;
        };
        UpdateQueue: {
            available: boolean;
            queue: components["schemas"]["PendingUpdate"][];
            /** @description The update the controller's checks found per node (0.21.0), by node id; empty without an OTA provider. */
            available_updates: components["schemas"]["FoundUpdate"][];
            /** @description The last failed update per node since this process started (0.31.0), by node id; dropped by a later consent or success of the node, and with the node. */
            failures?: components["schemas"]["UpdateFailure"][];
        };
        UpdateConsentRequest: {
            node_id_hex: string;
            vendor_id: number;
            product_id: number;
            /** @description 0 to 4294967295; a generated server holds it in 64 bits (0.11.0). */
            target_software_version: number;
        };
        UpdateConsentWithdrawal: {
            node_id_hex: string;
            /** @description The version the consent names (0.31.0). */
            target_software_version: number;
        };
        UpdateFailure: {
            node_id_hex: string;
            /** Format: int64 */
            target_software_version?: number;
            /** Format: date-time */
            failed_at: string;
            /** @description As the failed event's `update_error` (no secret). */
            error: string;
        };
        AvailableUpdate: {
            node_id_hex: string;
            vendor_id: number;
            product_id: number;
            /** Format: int64 */
            software_version: number;
            software_version_string: string;
        };
        /** @description An update a check found for a node, as the controller keeps it (0.21.0, go-fabric `softwareupdate.AvailableUpdate`). */
        FoundUpdate: {
            node_id_hex: string;
            vendor_id: number;
            product_id: number;
            /**
             * Format: int64
             * @description The found update's version.
             */
            software_version: number;
            software_version_string: string;
            /**
             * Format: int64
             * @description The version the node ran when a check last found the update.
             */
            node_software_version: number;
            /**
             * Format: date-time
             * @description When a check last found the update.
             */
            checked_at: string;
            /**
             * Format: date-time
             * @description When a later check of the node's product failed; absent while none did.
             */
            check_failed_at?: string;
            /** @description Why that check failed, as go-fabric names it (no secret); absent while none did. */
            check_error?: string;
        };
        AvailableUpdateList: {
            updates: components["schemas"]["AvailableUpdate"][];
            /** @description The nodes whose update check failed (0.11.0); absent when every check succeeded. Such a node is not in `updates`. */
            errors?: components["schemas"]["UpdateCheckError"][];
        };
        /** @description One node whose update check failed (0.11.0). */
        UpdateCheckError: {
            node_id_hex: string;
            /** @description Why the check failed, as go-fabric names it (no secret). */
            error: string;
        };
        /** @description The OTA provider's stored images (0.19.0). */
        StoredImageList: {
            /** @description By vendor, product, then version descending. */
            images: components["schemas"]["StoredImage"][];
        };
        /** @description One stored update image (0.19.0, go-fabric `softwareupdate.StoredImage`). */
        StoredImage: {
            /** @description The image's name in the store. */
            filename: string;
            vendor_id: number;
            product_id: number;
            /** Format: int64 */
            software_version: number;
            software_version_string: string;
            /**
             * Format: int64
             * @description The lowest software version the image applies to; absent when the image's header states none.
             */
            min_applicable?: number;
            /**
             * Format: int64
             * @description The highest software version the image applies to; absent when the image's header states none.
             */
            max_applicable?: number;
            /**
             * @description Where the image came from: the production or test ledger, or the host.
             * @enum {string}
             */
            mode: "prod" | "test" | "local";
            /**
             * Format: int64
             * @description The image's size in bytes.
             */
            size: number;
            /**
             * Format: int64
             * @description The specification version the store keeps with the image; absent when it has none.
             */
            specification_version?: number;
        };
        /** @description The payload of every controller stream event. */
        ControllerEvent: {
            /** @description The node the event is about; absent for a controller-wide one. */
            node_id_hex?: string;
            connection?: components["schemas"]["ConnectionState"];
            /** @description subscription: whether the default subscription is up. */
            active?: boolean;
            /**
             * @description commissioning_progress: the commissioning's phase; wake_progress: the operation's.
             * @enum {string}
             */
            phase?: "started" | "succeeded" | "failed";
            /** @description commissioning_progress failed: the failure's kind, never its text — invalid_argument, no_device, timeout, node_failed, failed, terms_required (0.8.0) for a device that requires an accepted version of its terms and conditions, and (0.31.0) cancelled, unconfirmed, already_commissioned, already_on_fabric, conflict, too_many and stopping. wake_progress failed (0.31.0): cancelled, asleep, unattended (the client that asked for the window's codes had left), node_gone (the node was removed here, or is no longer one to wait for), stopping, conflict, invalid_argument, timeout, node_failed or failed. */
            detail?: string;
            step?: components["schemas"]["PairingStep"];
            ble?: components["schemas"]["BLEDecision"];
            /** @description commissioning_progress (0.10.0): the commissioning's id, the request's `commissioning_id` or one the server drew; on every such event. */
            commissioning_id?: string;
            /** @description commissioning_progress failed (0.24.0): the id of the diagnostic report the attempt left, as the problem's `report_id`; absent when it left none. */
            report_id?: string;
            /**
             * @description update (0.7.0): what the controller's update manager reported (go-fabric softwareupdate.UpdateEventKind). transfer_progress (0.20.0): the node's image transfer moved, at most once a second per update, its last value always before applying. withdrawn (0.21.0): an update `available_updates` listed for the node is no longer available — the node runs its version or a higher one, or another vendor or product, or a successful check found none; update_version is the withdrawn version. status (0.31.0): the state of the node's attempt changed, a transfer that broke off included; read the queue again.
             * @enum {string}
             */
            update_kind?: "available" | "consent_changed" | "check_finished" | "applying" | "done" | "failed" | "queued" | "transfer_started" | "transfer_progress" | "withdrawn" | "status";
            /**
             * Format: int64
             * @description update: the target software version, for the kinds that carry one; for withdrawn (0.21.0) the withdrawn update's version.
             */
            update_version?: number;
            /** @description update: the error of check_finished and failed (no secret). */
            update_error?: string;
            /**
             * Format: int64
             * @description update transfer_progress (0.20.0): the bytes the node has transferred, as the queue entry's transferred; a retry counts from 0 again.
             */
            update_transferred?: number;
            /**
             * Format: int64
             * @description update transfer_progress (0.20.0): the image's length in bytes, as the queue entry's length; absent while unknown.
             */
            update_length?: number;
            /** @description commissioning_progress (0.31.0): and wake_progress: the event's number within the operation, from 1 without a gap. */
            seq?: number;
            /** @description commissioning_progress (0.31.0): whether the commissioning can still be cancelled. A started event with false tells that CommissioningComplete begins; every later one carries false too. wake_progress: as `WakeOperation.cancellable`. */
            cancellable?: boolean;
            /** @description wake_progress (0.31.0): the operation's id. */
            wake_operation?: string;
            /** @description wake_progress: as `WakeOperation.kind`. */
            kind?: string;
            /** @description wake_progress: as `WakeOperation.sent`. */
            sent?: boolean;
            /** @description wake_progress, the first event: as `WakeOperation.left_seconds`. */
            left_seconds?: number;
            /** @description commissioning_progress succeeded (0.31.0): as `CommissioningOperation.warnings`. */
            warnings?: "not_saved"[];
        };
        /** @description The head of a kept diagnostic report (0.24.0): go-fabric's diagreport.Summary with what the report says of its peer. */
        DiagnosticReportSummary: {
            id: string;
            /** @description The operation: pairing, reachability, composition, command, ota, camera, startup; a later go-fabric may add one. */
            kind: string;
            /** @description controller, or device for a node's own report. */
            role: string;
            /** Format: date-time */
            start: string;
            /** Format: date-time */
            end: string;
            /** @description succeeded, failed or cancelled. */
            outcome: string;
            /** @description The diagnosis's stable code (go-fabric diagreport.Code); absent when nothing needs explaining. */
            code?: string;
            /** @description Who acts first: user, environment, device, vendor, module, host, open, none. */
            responsibility?: string;
            /** @description The diagnosis's sentence in English, go-fabric's default text; a page translates by `code`. */
            summary?: string;
            /** @description Why the report was cut (on-demand, offline, fabric-removed, start, self-test, update-ended, host-failure, session-ended, start-failed); absent for a pairing. */
            trigger?: string;
            vendor_id?: number;
            product_id?: number;
            /** @description The peer node: on the controller the commissioned node a reachability, update or camera report is about; on a node the requestor of its own OTA provider. Absent for none. */
            node_id_hex?: string;
            /** @description The fabric the report concerns; absent for none. */
            fabric_index?: number;
            /** @description A command report's endpoint. */
            endpoint?: number;
        };
        DiagnosticReportList: {
            /** @description Newest first. */
            reports: components["schemas"]["DiagnosticReportSummary"][];
            /** @description The host's own kinds the report source cuts on demand beside go-fabric's (0.25.0), in the host's order: a `DiagnoseRequest.kind` the family's `POST` accepts. go-fabric's own kinds are never listed; absent when the source declares none. */
            diagnose_kinds?: string[];
        };
        /** @description An on-demand diagnosis (0.24.0). The controller takes `kind` and `node_id_hex`; the node family `fabric_index`, `endpoint`, `since` and, for a requestor of its OTA provider, `node_id_hex`. */
        DiagnoseRequest: {
            /** @description The diagnosis to cut: go-fabric's `reachability`, `composition`, `command`, `update` or `startup` (the controller cuts `reachability`, `update` and `startup`), or (0.25.0) a host's own kind its report source declares (`DiagnosticReportList.diagnose_kinds`). Any other kind is 400. */
            kind: string;
            /** @description The controller's commissioned node (reachability, update; required there); on a node, with fabric_index, the requestor of its own OTA provider (update). */
            node_id_hex?: string;
            /** @description A node's reachability report's fabric (required there), and the fabric of an update's requestor. */
            fabric_index?: number;
            /** @description A node's command report's endpoint (required there). */
            endpoint?: number;
            /**
             * Format: date-time
             * @description A node's command report: only the requests since then (the time the user acted); absent is the whole record.
             */
            since?: string;
        };
        /**
         * @description A diagnostic report of schema `go-fabric.diagreport/v1` in
         *     go-fabric's own JSON encoding (diagreport.Report.JSON), passed
         *     through as go-fabric renders it (0.24.0). The members below are
         *     what the pages read; a report carries more — the environment, the
         *     kind's body (`pairing`, `commissionee`, `reachability`,
         *     `composition`, `command`, `ota`, `camera`, `startup`), the
         *     messages and the log — and a reader keeps what it does not know.
         *     go-fabric's diagnostic-reports guide describes every member.
         */
        DiagnosticReport: {
            /** @description go-fabric.diagreport/v1; a reader that finds another value does not read the report as this one. */
            schema: string;
            kind: string;
            /** @enum {string} */
            variant: "full" | "public";
            id: string;
            role: string;
            /** Format: date-time */
            start: string;
            /** Format: date-time */
            end: string;
            outcome: string;
            error?: string;
            diagnosis: components["schemas"]["ReportDiagnosis"];
            steps: components["schemas"]["ReportStep"][] | null;
            findings?: components["schemas"]["ReportFinding"][];
            fabrics?: components["schemas"]["ReportFabric"][];
            sections?: components["schemas"]["ReportSection"][];
            /** @description The messages and the log were dropped: a successful attempt is kept so. */
            compact?: boolean;
            truncated?: {
                section: string;
                dropped: number;
            }[];
        } & {
            [key: string]: unknown;
        };
        /** @description What go-fabric's classifier read from the report: a stable code, who acts on it, its English default sentence, the guided steps with stable ids, the evidence; empty when nothing needs explaining. */
        ReportDiagnosis: {
            code?: string;
            responsibility?: string;
            /** @description Who shares the responsibility, when someone does. */
            shared?: string;
            summary?: string;
            steps?: components["schemas"]["ReportHint"][];
            evidence?: string[];
            /** @description The verdict rests on a correlation the signal does not prove: likely, never certain. */
            likely?: boolean;
        } & {
            [key: string]: unknown;
        };
        ReportHint: {
            /** @description A guided step's stable id; a page translates by it. */
            id: string;
            /** @description The step in English. */
            text: string;
        };
        /** @description One step of the operation's timeline. */
        ReportStep: {
            number: number;
            sub: number;
            name: string;
            /** Format: date-time */
            start: string;
            /** Format: int64 */
            duration_ms: number;
            /** @description running, succeeded, failed or skipped. */
            result: string;
            error?: {
                text?: string;
                kinds?: string[];
            } & {
                [key: string]: unknown;
            };
        } & {
            [key: string]: unknown;
        };
        /** @description The result of an active probe beside the diagnosis. */
        ReportFinding: {
            probe: string;
            ok: boolean;
            diagnosis?: components["schemas"]["ReportDiagnosis"];
        } & {
            [key: string]: unknown;
        };
        /** @description A fabric the report concerns, mapped to its ecosystem. */
        ReportFabric: {
            index?: number;
            fabric_id?: string;
            admin_vendor_id?: number;
            root_vendor_id?: number;
            ecosystem?: string;
            own?: boolean;
        } & {
            [key: string]: unknown;
        };
        /** @description A section the host added to the report. */
        ReportSection: {
            source: string;
            title: string;
            attrs?: {
                key: string;
                value: string;
            }[];
            text?: string;
            /** @description (0.26.0) The host's own report about the same operation (go-fabric diagreport.SectionRef). path is relative to the host's base: no scheme, no leading slash, no dot segment, no query; segments of letters, digits and ._~- (go-fabric drops any other path). In the public variant an id shaped like a random report id stays and any other is hashed, and the path keeps the segments that are the id or carry no digit. */
            ref?: {
                id: string;
                path?: string;
            };
        };
        /** @description commissioning_progress (0.7.1): whether a commissioning from a code searches over Bluetooth LE and, if not, why — once, before the first step, while the event's phase stays started. no_central: the host has no central; network_only: the request ruled BLE out; code_without_ble: the QR code's discovery capabilities do not name BLE; no_network: the request names no credential, and a device on BLE has no network yet. A commissioning of a discovered device carries none. */
        BLEDecision: {
            used: boolean;
            /**
             * @description Present when used is false.
             * @enum {string}
             */
            reason?: "no_central" | "network_only" | "code_without_ble" | "no_network";
        };
        /** @description commissioning_progress (0.7.0): one step of the commissioning as it starts and ends, while the event's phase stays started. Names are matter.js's commissioning steps verbatim, plus go-fabric's Discovery 2.1, PASE 2.2 and Subscribe 21.1 (go-fabric controller.PairingStep). */
        PairingStep: {
            number: number;
            sub: number;
            name: string;
            /** @enum {string} */
            phase: "started" | "succeeded" | "failed" | "skipped";
        };
    };
    responses: {
        /** @description An RFC 9457 problem. */
        Problem: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 405 `method_not_allowed` (0.10.0): the path is served, the method is not. Answered at path level, not listed per operation. */
        MethodNotAllowed: {
            headers: {
                /** @description The path's methods in this contract, plus `HEAD` where `GET` is listed. */
                Allow: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 429 `too_many_attempts` (0.18.0): with the host's admin secret, the request carries `X-Fabric-UI-Token` and its source (the remote address) sent 5 wrong secrets within the minute that began with the first; the secret is not compared, the right one waits too. Answered before any route, not listed per operation. */
        TooManyAttempts: {
            headers: {
                /** @description Seconds until the source's minute ends. */
                "Retry-After": number;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 503 (0.10.0): `too_many_streams` while the handler serves its limit of open event streams, or half of it to requests without admin rights and the request is one (0.30.0), with `Retry-After`. The server then asks those streams whether their clients still answer (`stream_check`, 0.31.0), at most once in 30 s, and a later try takes the place of one that does not; else the problem the operation names. */
        StreamUnavailable: {
            headers: {
                /** @description Seconds after which to try again; present with `too_many_streams`. */
                "Retry-After"?: number;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: {
        /** @description A diagnostic report's id as the report list names it (0.24.0). */
        ReportID: string;
        /** @description Only the reports of this kind (0.24.0): pairing, reachability, composition, command, ota, camera, startup, or a kind a later go-fabric adds. */
        ReportKind: string;
        /** @description Only the reports about this fabric (0.24.0). */
        ReportFabric: number;
        /** @description Only the command reports of this endpoint (0.24.0). */
        ReportEndpoint: number;
        /** @description public (the default): every identifier replaced, fit for a public issue; full: as recorded, no secret but every identifier (0.24.0). */
        ReportVariant: "public" | "full";
        /** @description json (the default): the report of schema go-fabric.diagreport/v1; markdown: its issue text (0.24.0). */
        ReportFormat: "json" | "markdown";
        /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
        NodeKey: string;
        /** @description The lowest record sequence number returned (inclusive); absent is every record the ring holds. A page passes the last number it has plus one. */
        LogSince: number;
        /** @description Only the newest `limit` of the matching records; absent is 200. */
        LogLimit: number;
        /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
        NodeID: string;
        /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
        EndpointNumber: number;
        /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
        WakeOperation: string;
        /** @description The lowest event number returned (inclusive); absent is every event the log holds. A page passes the last number it has plus one to fetch only the newer ones. */
        EventSince: number;
        /** @description `since` in decimal as a string, exact beyond 2^53 (0.10.0); when present it is used and `since` ignored. */
        EventSinceStr: string;
        /** @description Only the newest `limit` of the matching events; absent is 100. */
        EventLimit: number;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getNodeStatus: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The status; `enabled` is false when the host serves no node. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Status"];
                };
            };
            403: components["responses"]["Problem"];
        };
    };
    listFabrics: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The fabrics. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FabricList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    removeFabric: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                index: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getPairing: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The codes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Pairing"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    openWindow: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WindowRequest"];
            };
        };
        responses: {
            /** @description The window is open; the codes commission through it. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Window"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    closeWindow: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The window is closed; after a window on fresh credentials a node without a fabric has its own window open again (see the description). */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listEndpoints: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The endpoints. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EndpointList"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getEndpointDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The endpoint. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EndpointDetail"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listEndpointEvents: {
        parameters: {
            query?: {
                /** @description The lowest event number returned (inclusive); absent is every event the log holds. A page passes the last number it has plus one to fetch only the newer ones. */
                since?: components["parameters"]["EventSince"];
                /** @description `since` in decimal as a string, exact beyond 2^53 (0.10.0); when present it is used and `since` ignored. */
                since_str?: components["parameters"]["EventSinceStr"];
                /** @description Only the newest `limit` of the matching events; absent is 100. */
                limit?: components["parameters"]["EventLimit"];
            };
            header?: never;
            path: {
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The events, oldest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EventRecordList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeSurface: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SurfaceReport"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The sessions. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionList"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeTopology: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The graph. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TopologyGraph"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getMdns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The advertisement. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mdns"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    reannounce: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Announced. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getCompatibility: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Compatibility"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listDiagnosticEvents: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The trace. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticEventList"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listDiagnosticReports: {
        parameters: {
            query?: {
                /** @description Only the reports of this kind (0.24.0): pairing, reachability, composition, command, ota, camera, startup, or a kind a later go-fabric adds. */
                kind?: components["parameters"]["ReportKind"];
                /** @description Only the reports about this fabric (0.24.0). */
                fabric_index?: components["parameters"]["ReportFabric"];
                /** @description Only the command reports of this endpoint (0.24.0). */
                endpoint?: components["parameters"]["ReportEndpoint"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The reports. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReportList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    diagnoseNode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DiagnoseRequest"];
            };
        };
        responses: {
            /** @description The report, full variant. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReport"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getDiagnosticReport: {
        parameters: {
            query?: {
                /** @description public (the default): every identifier replaced, fit for a public issue; full: as recorded, no secret but every identifier (0.24.0). */
                variant?: components["parameters"]["ReportVariant"];
                /** @description json (the default): the report of schema go-fabric.diagreport/v1; markdown: its issue text (0.24.0). */
                format?: components["parameters"]["ReportFormat"];
            };
            header?: never;
            path: {
                /** @description A diagnostic report's id as the report list names it (0.24.0). */
                report: components["parameters"]["ReportID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    /** @description `attachment; filename="go-fabric-<kind>-<id>-<variant>.json"` (`.md` for Markdown). */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReport"];
                    "text/markdown": string;
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getExposureSchema: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The schema. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExposureSchema"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listExposure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The items. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    applyExposure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateList"];
            };
        };
        responses: {
            /** @description Applied. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Applied"];
                };
            };
            /** @description The batch was empty. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    previewExposure: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateList"];
            };
        };
        responses: {
            /** @description The touched items after the changes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    reassemble: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Reassembled. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    factoryReset: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FactoryResetRequest"];
            };
        };
        responses: {
            /** @description Every fabric is removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    erase: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EraseRequest"];
            };
        };
        responses: {
            /** @description Erased; the host brings the node back or restarts. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    stream: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The event stream. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["StreamUnavailable"];
        };
    };
    listNodes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The nodes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NodeSummaryList"];
                };
            };
            403: components["responses"]["Problem"];
        };
    };
    createNode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NodeLabelRequest"];
            };
        };
        responses: {
            /** @description The node, as `GET /nodes` lists it. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NodeSummary"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    deleteNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    renameNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NodeLabelRequest"];
            };
        };
        responses: {
            /** @description Renamed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeStatusForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The status; `enabled` is false when the host serves no node. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Status"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
        };
    };
    listFabricsForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The fabrics. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FabricList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    removeFabricForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                index: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getPairingForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The codes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Pairing"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    openWindowForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WindowRequest"];
            };
        };
        responses: {
            /** @description The window is open; the codes commission through it. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Window"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    closeWindowForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Closed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listEndpointsForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The endpoints. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EndpointList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getEndpointDetailForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The endpoint. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EndpointDetail"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listEndpointEventsForNode: {
        parameters: {
            query?: {
                /** @description The lowest event number returned (inclusive); absent is every event the log holds. A page passes the last number it has plus one to fetch only the newer ones. */
                since?: components["parameters"]["EventSince"];
                /** @description `since` in decimal as a string, exact beyond 2^53 (0.10.0); when present it is used and `since` ignored. */
                since_str?: components["parameters"]["EventSinceStr"];
                /** @description Only the newest `limit` of the matching events; absent is 100. */
                limit?: components["parameters"]["EventLimit"];
            };
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The events, oldest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EventRecordList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeSurfaceForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SurfaceReport"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listSessionsForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The sessions. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeTopologyForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The graph. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TopologyGraph"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getMdnsForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The advertisement. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mdns"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    reannounceForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Announced. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getCompatibilityForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Compatibility"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listDiagnosticEventsForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The trace. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticEventList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listDiagnosticReportsForNode: {
        parameters: {
            query?: {
                /** @description Only the reports of this kind (0.24.0): pairing, reachability, composition, command, ota, camera, startup, or a kind a later go-fabric adds. */
                kind?: components["parameters"]["ReportKind"];
                /** @description Only the reports about this fabric (0.24.0). */
                fabric_index?: components["parameters"]["ReportFabric"];
                /** @description Only the command reports of this endpoint (0.24.0). */
                endpoint?: components["parameters"]["ReportEndpoint"];
            };
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The reports. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReportList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    diagnoseNodeForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DiagnoseRequest"];
            };
        };
        responses: {
            /** @description The report, full variant. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReport"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getDiagnosticReportForNode: {
        parameters: {
            query?: {
                /** @description public (the default): every identifier replaced, fit for a public issue; full: as recorded, no secret but every identifier (0.24.0). */
                variant?: components["parameters"]["ReportVariant"];
                /** @description json (the default): the report of schema go-fabric.diagreport/v1; markdown: its issue text (0.24.0). */
                format?: components["parameters"]["ReportFormat"];
            };
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
                /** @description A diagnostic report's id as the report list names it (0.24.0). */
                report: components["parameters"]["ReportID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    /** @description `attachment; filename="go-fabric-<kind>-<id>-<variant>.json"` (`.md` for Markdown). */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReport"];
                    "text/markdown": string;
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getExposureSchemaForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The schema. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExposureSchema"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listExposureForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The items. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    applyExposureForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateList"];
            };
        };
        responses: {
            /** @description Applied. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Applied"];
                };
            };
            /** @description The batch was empty. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    previewExposureForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateList"];
            };
        };
        responses: {
            /** @description The touched items after the changes. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ItemList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    reassembleForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Reassembled. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    factoryResetForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FactoryResetRequest"];
            };
        };
        responses: {
            /** @description Every fabric is removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    eraseForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EraseRequest"];
            };
        };
        responses: {
            /** @description Erased; the host brings the node back or restarts. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    streamForNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The key of a device node as `GET /nodes` lists it (0.5.0). */
                node: components["parameters"]["NodeKey"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The event stream. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            503: components["responses"]["StreamUnavailable"];
        };
    };
    getOperationInfo: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The information. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OperationInfo"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getLogLevel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The level. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LogLevel"];
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    setLogLevel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LogLevelRequest"];
            };
        };
        responses: {
            /** @description The level now in force. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LogLevel"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listLogRecords: {
        parameters: {
            query?: {
                /** @description The lowest record sequence number returned (inclusive); absent is every record the ring holds. A page passes the last number it has plus one. */
                since?: components["parameters"]["LogSince"];
                /** @description Only the newest `limit` of the matching records; absent is 200. */
                limit?: components["parameters"]["LogLimit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The records, oldest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LogRecordList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    logStream: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The record stream. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            403: components["responses"]["Problem"];
            503: components["responses"]["StreamUnavailable"];
        };
    };
    answerStreamCheck: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StreamCheck"];
            };
        };
        responses: {
            /** @description Taken. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
        };
    };
    getControllerStatus: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The status. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ControllerStatus"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    listControllerNodes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The nodes, by node id. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ControllerNodeList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    getOnboardingInventory: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The inventory, by node id as `GET /controller/nodes`. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OnboardingInventory"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    getControllerNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The node. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ControllerNodeDetail"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    decommissionNode: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The node is decommissioned. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    forgetNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["ForgetRequest"];
            };
        };
        responses: {
            /** @description Done. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    keepNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Done. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    setNodeOnboardingCode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OnboardingCodeRequest"];
            };
        };
        responses: {
            /** @description The node's entry with the stored code. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OnboardingInventoryEntry"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    clearNodeOnboardingCode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The node has no stored code. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    getNodeEndpoint: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The endpoint. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EndpointDetail"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    getNodeCluster: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
                /** @description The endpoint number; 65535 is no endpoint (0.10.0). */
                ep: components["parameters"]["EndpointNumber"];
                /** @description The cluster id in hex, `0x` optional ("0x0006"). */
                cluster_hex: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The cluster. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClusterDetail"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getClusterModel: {
        parameters: {
            query?: {
                /** @description The node's `properties.specification_version` (0.30.0): the definition is that of the nearest Matter version go-fabric serves. Absent, that of the oldest, as for a node that states none. */
                specification_version?: number;
            };
            header?: never;
            path: {
                /** @description The cluster id in hex, `0x` optional ("0x0006"). */
                cluster_hex: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The definition. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClusterModel"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    listNodeEvents: {
        parameters: {
            query?: {
                /** @description The lowest event number returned (inclusive); absent is every event the log holds. A page passes the last number it has plus one to fetch only the newer ones. */
                since?: components["parameters"]["EventSince"];
                /** @description `since` in decimal as a string, exact beyond 2^53 (0.10.0); when present it is used and `since` ignored. */
                since_str?: components["parameters"]["EventSinceStr"];
                /** @description Only the newest `limit` of the matching events; absent is 100. */
                limit?: components["parameters"]["EventLimit"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The events, oldest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["EventRecordList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    interviewNode: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The node was read. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    pingNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The outcome. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PingResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    enableNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The node is enabled. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    disableNode: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The node is disabled. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    setNodeAutoSubscribe: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AutoSubscribeRequest"];
            };
        };
        responses: {
            /** @description The setting is applied. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    openNodeWindow: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["NodeWindowRequest"];
            };
        };
        responses: {
            /** @description The window is open. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NodeWindow"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    closeNodeWindow: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description No window is open any more. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    writeNodeAttribute: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WriteRequest"];
            };
        };
        responses: {
            /** @description The node's status for the write; a refusal is a status, not a problem. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WriteResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    readNodeAttributes: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReadRequest"];
            };
        };
        responses: {
            /** @description One entry per path the node answered. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AttributeValueList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    invokeNodeCommand: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InvokeRequest"];
            };
        };
        responses: {
            /** @description The node's status and, when it answered with one, its response's fields. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InvokeResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeAcl: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The entries. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AclEntryList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    setNodeAcl: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AclWriteRequest"];
            };
        };
        responses: {
            /** @description The node's status for the write. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WriteResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeBindings: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The bindings by endpoint. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BindingList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    setNodeBindings: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EndpointBindingsWrite"];
            };
        };
        responses: {
            /** @description The node's status for the write. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WriteResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    getNodeIcd: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The state; `supported` is false for a node without ICD Management. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IcdState"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    registerNodeIcd: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["IcdRegisterRequest"];
            };
        };
        responses: {
            /** @description The state after the registration. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IcdState"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            /** @description icd_multi_admin (0.12.0): other administrators' vendors may not support LIT and the request did not set `allow_multi_admin`; a second request with it registers. `conflict`: the controller's client refuses the call itself (an ICD operation its state does not allow, the node disabled, a fabric operation in progress). */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    unregisterNodeIcd: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["IcdUnregisterRequest"];
            };
        };
        responses: {
            /** @description The state after the unregistration. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IcdState"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listNodeFabrics: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The fabrics. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["NodeFabricList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    removeNodeFabric: {
        parameters: {
            query?: {
                /** @description 0.31.0. With it the request waits up to 900 s for a sleeping device to report awake and is sent then, as an operation under this id that runs on without the request (`/controller/wake/operations`). The request still answers at the end, as without it. Absent: a request to a sleeping device is refused at once with `node_asleep`; nothing is sent. */
                wake_operation?: components["parameters"]["WakeOperation"];
            };
            header?: never;
            path: {
                /** @description The node id as 16-digit hex (`node_id_hex`); case and leading zeros are free, 1 to 16 digits. */
                id: components["parameters"]["NodeID"];
                index: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The fabric is removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    commissionNode: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CommissionRequest"];
            };
        };
        responses: {
            /** @description The commissioned node. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ControllerNodeDetail"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            /** @description `conflict` (0.31.0): a commissioning with this `commissioning_id` runs or ended within the last 15 minutes, or the controller is busy with the same device. commissioning_too_many_operations, already_commissioned (the node is in the list), already_on_fabric (the device holds this controller's fabric already; it may be a node of the list, and only when it is not, it needs a factory reset), commissioning_cancelled (0.31.0). terms_required (0.8.0): the device requires an accepted version of its terms and conditions; the problem carries `version`, `acknowledgements` and `deadline`, and a second request with `terms_and_conditions` commissions it. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            /** @description node_error, or commissioning_unconfirmed (0.31.0): the last message, CommissioningComplete, was sent and not answered; the device may have joined. If its code no longer works, it needs a factory reset. */
            502: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            503: components["responses"]["Problem"];
        };
    };
    listCommissioningOperations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Running ones first, then ended ones, newest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CommissioningOperationList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    getCommissioningOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The request's `commissioning_id`, or the one the server drew (0.31.0). */
                operation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The operation. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CommissioningOperation"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    cancelCommissioningOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The request's `commissioning_id`, or the one the server drew (0.31.0). */
                operation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The operation is ending. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    discoverDevices: {
        parameters: {
            query?: {
                /** @description What `value` selects by; absent is `any`. */
                filter?: "any" | "long_discriminator" | "short_discriminator" | "vendor" | "device_type";
                /** @description The discriminator, vendor id or device type; required with every filter but `any`. A device type ranges over 32 bits unsigned; a generated server holds the value in 64 bits (0.12.0). */
                value?: number;
                /** @description How long to listen, in seconds; absent is 3. */
                timeout?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Every device that answered, each once. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiscoveredList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    listLinks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The links, the grants no link needs, and what could not be looked at. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    createLinks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkRequest"];
            };
        };
        responses: {
            /** @description The links stand; `changes` is what was written, empty when nothing was missing. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listWakeOperations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Running ones first, then ended ones, newest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WakeOperationList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    getWakeOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The request's `wake_operation`. */
                operation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The operation. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WakeOperation"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    cancelWakeOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The request's `wake_operation`. */
                operation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Nothing was sent. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    listLinkEndpoints: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The endpoints, by node id and endpoint number. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkEndpointList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    planLinks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkPlanRequest"];
            };
        };
        responses: {
            /** @description The plan. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkPlan"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    removeLinks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkRemovalRequest"];
            };
        };
        responses: {
            /** @description None of them stands; `changes` is what was taken off, empty when nothing stood. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkResult"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listLinkOperations: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Running ones first, then ended ones, newest first. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkOperationList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    getLinkOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The operation's id, as its request named it (0.28.0). */
                operation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The operation's last event, and the wait it is in. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkOperation"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    cancelLinkOperation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description The operation's id, as its request named it (0.28.0). */
                operation: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The operation is ending. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    checkLinks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LinkCheckRequest"];
            };
        };
        responses: {
            /** @description What was seen. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LinkCheck"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listCredentials: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The credentials. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CredentialList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    setCredential: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CredentialRequest"];
            };
        };
        responses: {
            /** @description A Thread dataset is stored (0.28.0; before, 204). */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CredentialStored"];
                };
            };
            /** @description Stored; from 0.28.0 a Wi-Fi credential only. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    removeCredential: {
        parameters: {
            query: {
                kind: "wifi" | "thread";
                id: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Removed. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    setFabricLabel: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FabricLabelRequest"];
            };
        };
        responses: {
            /** @description The label is set; the nodes get it in the background. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listUpdates: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The queue and the found updates; `available` is false when the controller runs no OTA provider. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateQueue"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
        };
    };
    consentUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateConsentRequest"];
            };
        };
        responses: {
            /** @description The consent is handed to the controller's update manager. While the manager knows the version the node runs, a version at or below it is not kept there (go-fabric v0.24.0): no update follows from it. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    withdrawUpdateConsent: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateConsentWithdrawal"];
            };
        };
        responses: {
            /** @description No consent of the node to the version stands; also when none stood. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    checkUpdates: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The updates the nodes can take, and the nodes whose check failed. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AvailableUpdateList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    listUpdateImages: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The stored images. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StoredImageList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    getControllerTopology: {
        parameters: {
            query?: {
                /** @description Re-read the nodes' network diagnostics before answering. */
                refresh?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The graph. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TopologyGraph"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
            502: components["responses"]["Problem"];
        };
    };
    getControllerDiagnostics: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The snapshot. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ControllerDiagnostics"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    getControllerMdns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The findings. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ControllerMdns"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    listControllerDiagnosticEvents: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The trace. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticEventList"];
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    listControllerDiagnosticReports: {
        parameters: {
            query?: {
                /** @description Only the reports of this kind (0.24.0): pairing, reachability, composition, command, ota, camera, startup, or a kind a later go-fabric adds. */
                kind?: components["parameters"]["ReportKind"];
                /** @description Only the reports about this node, as 16-digit hex (`node_id_hex`); 1 to 16 digits. */
                node?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The reports. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReportList"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    diagnoseController: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DiagnoseRequest"];
            };
        };
        responses: {
            /** @description The report, full variant. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReport"];
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            415: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    getControllerDiagnosticReport: {
        parameters: {
            query?: {
                /** @description public (the default): every identifier replaced, fit for a public issue; full: as recorded, no secret but every identifier (0.24.0). */
                variant?: components["parameters"]["ReportVariant"];
                /** @description json (the default): the report of schema go-fabric.diagreport/v1; markdown: its issue text (0.24.0). */
                format?: components["parameters"]["ReportFormat"];
            };
            header?: never;
            path: {
                /** @description A diagnostic report's id as the report list names it (0.24.0). */
                report: components["parameters"]["ReportID"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The report. */
            200: {
                headers: {
                    /** @description `attachment; filename="go-fabric-<kind>-<id>-<variant>.json"` (`.md` for Markdown). */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DiagnosticReport"];
                    "text/markdown": string;
                };
            };
            400: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            501: components["responses"]["Problem"];
        };
    };
    controllerStream: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description The event stream. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            403: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["StreamUnavailable"];
        };
    };
}

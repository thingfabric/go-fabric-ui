// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"thingfabric.dev/go-fabric/node"

	"thingfabric.dev/go-fabric-ui/internal/statusobs"
)

// TokenHeader carries the admin token in token mode (a nil
// [Options].Admin): the token the handler draws and serves as csrf_token,
// or the host's [Options].AdminSecret, which no answer carries.
const TokenHeader = "X-Fabric-UI-Token" //nolint:gosec // a header name, not a credential

// RequestHeader is the header that, with the value "1", marks a request of
// the web interface's client: in host mode (a non-nil [Options].Admin) a request
// has admin rights only with it and Admin's yes. The shipped client sends
// it on every request.
const RequestHeader = "X-Fabric-UI"

// handler holds what every route reads.
type handler struct {
	node     nodePort
	exposure ExposureProvider
	// enabled is the status's shared count of exposure's enabled items.
	enabled enabledCount
	// ctrl is the controller family's source; nil serves no controller
	// routes. ctrlHub carries the handler's own controller events
	// (commissioning progress).
	ctrl    ControllerSource
	ctrlHub *Events
	// linkOps are the link operations (contract 0.28.0).
	linkOps operations[linkRun]
	// commissionings are the commissionings (contract 0.31.0).
	commissionings operations[commissioning]
	// updateLog and updateChecks are beside the source's update queue
	// (contract 0.31.0).
	updateLog    updateLog
	updateChecks updateChecks
	admin        func(*http.Request) bool
	// token is the admin token of token mode; empty when Options.Admin is
	// set. With Options.AdminSecret it is that secret.
	token string
	// secret is whether token is the host's Options.AdminSecret (0.18.0):
	// no answer carries it, and the statuses report admin per request.
	secret bool
	// attempts throttles wrong secrets per source (secretGate); nil
	// without Options.AdminSecret.
	attempts *attemptLimiter
	// hooks are the host's rebuild and erase of this node (Options.Reassemble
	// and Erase, NodeEntry's); a registry node's are replaced on every lookup,
	// as config is.
	hooks    atomic.Pointer[nodeHooks]
	warnings func(context.Context) []Warning
	counters func(context.Context) []Counter
	// hostSecrets is Options.HostSecrets: served to an admin only.
	hostSecrets func(context.Context) []HostSecret
	// issueURL is Options.IssueURL (contract 0.24.0).
	issueURL string
	// hub carries the handler's own events; extra is the host's source
	// when it is not an *Events. The node's transitions come from
	// node.Observe, per stream (subscribe).
	hub        *Events
	extra      EventSource
	prefix     string
	log        *slog.Logger
	configured bool
	allowEmpty bool
	replaceOwn bool
	heartbeat  time.Duration
	// selecting is held by the one change of the node's selection or rebuild
	// of its endpoints that runs ([alone]); reassembleFailed says that the
	// stored selection is not in effect.
	selecting        chan struct{}
	reassembleFailed atomic.Bool
	// fresh draws the credentials of a window on fresh credentials:
	// node.NewWindowCredentials.
	fresh func(time.Duration) (node.WindowCredentials, error)
	// ops is the daemon's operation (Options.Operations); nil answers 503
	// on the /operation/* routes.
	ops            Operations
	exposureReason string
	// nodes are the node family's nodes as the options list them, the
	// default first; served is that list as register mounted it, keyed
	// the handler of each by key (the default's is h).
	nodes  []nodeEntry
	served []nodeEntry
	keyed  map[string]*handler
	// registry is the host's node registry (Options.Registry), shared by
	// every node's handler; nil without one. nodesHub carries
	// nodes_changed to every node's stream; nil without a registry.
	registry NodeRegistry
	nodesHub *Events
	// config is this node's configuration view (Status.config); nil
	// omits it. A registry node's is replaced on every lookup, so a
	// rename shows at once (managedHandler).
	config atomic.Pointer[NodeConfigView]
	// regMu guards regCache: the handler of each registry node by key,
	// with the entry it was built on (the default node's handler only).
	regMu    sync.Mutex
	regCache map[string]managedNode
	// regGen counts the registry deletions (under regMu): a lookup that a
	// deletion overtook caches nothing.
	regGen uint64
	// done is closed by stop when the registry deletes this node: its open
	// streams end. Nil, never closed, on every other handler.
	done chan struct{}
	stop func()

	// mu guards ephemeral: the credentials of the window this handler
	// opened, served by GET /node/pairing while that window is open.
	mu        sync.Mutex
	ephemeral *ephemeralWindow
	// openMu serialises POST /node/pairing/window from its check of the
	// node's window to the stored credentials, and guards opened: the
	// Generation of the window that route last opened (replaces).
	openMu sync.Mutex
	opened openedWindow

	// streams counts the open event streams of every kind and node,
	// shared by the siblings (Options.MaxStreams); hostDone is
	// Options.Done.
	streams  *streamCount
	hostDone <-chan struct{}
	// grace is stopGrace; a test shortens it.
	grace time.Duration

	// allowedHosts and allowHost are Options.AllowedHosts and AllowHost:
	// the Host check (hostCheck).
	allowedHosts map[string]bool
	allowHost    func(*http.Request) bool

	// logMu guards fabricsErr and skipped, the states the status and the
	// registry log on a change only: the last fabric read's error text, the
	// registry entries' errors left out.
	logMu      sync.Mutex
	fabricsErr string
	skipped    map[string]bool
}

// streamCount is the open streams and their bound. Requests without admin
// rights hold a share of it at most, so they never take every place from
// the administrators.
type streamCount struct {
	open    atomic.Int64
	readers atomic.Int64
	max     int64
}

// share is the places requests without admin rights may hold: half, and at
// least one, since a single place cannot be shared.
func (c *streamCount) share() int64 { return max(c.max/2, 1) }

// acquire takes a place for one stream if one is free for it.
func (c *streamCount) acquire(admin bool) bool {
	if !admin && c.readers.Add(1) > c.share() {
		c.readers.Add(-1)
		return false
	}
	if c.open.Add(1) > c.max {
		c.release(admin)
		return false
	}
	return true
}

func (c *streamCount) release(admin bool) {
	c.open.Add(-1)
	if !admin {
		c.readers.Add(-1)
	}
}

// nodeEntry is one node of the family in the handler's terms.
type nodeEntry struct {
	key, label, kind string
	// port is nil for a node listed without a source.
	port nodePort
	// exposure, reassemble and events are the node's own (NodeEntry,
	// contract 0.6.0).
	exposure   ExposureProvider
	reassemble func(context.Context) error
	events     EventSource
	// erase is the node's erase (NodeEntry.Erase, contract 0.7.0).
	erase func(context.Context) error
	// config is the node's configuration view (Status.config).
	config *NodeConfigView
	// reports is the host's report source for the node
	// (NodeEntry.Reports); nil serves the port's own.
	reports DiagnosticReportSource
	// managed is a node of the registry: the page may rename and delete
	// it.
	managed bool
}

// entryOf is e in the handler's terms.
func entryOf(e *NodeEntry, managed bool) nodeEntry {
	ne := nodeEntry{key: e.Key, label: e.Label, kind: e.Kind, exposure: e.Exposure, reassemble: e.Reassemble, events: e.Events, erase: e.Erase, reports: e.Reports, managed: managed}
	if e.Config != nil {
		c := *e.Config
		if c.Source == "" {
			c.Source = NodeConfigSourceConfiguration
			if managed {
				c.Source = NodeConfigSourceRegistry
			}
		}
		if c.Label == "" && managed {
			c.Label = e.Label
		}
		ne.config = &c
	}
	switch p := e.Source.(type) {
	case nil:
	case nodePort:
		// A double of this package's tests that is a nodePort already;
		// no type outside the package can implement the unexported
		// methods.
		ne.port = p
	default:
		ne.port = nodeAdapter{n: p}
	}
	return ne
}

// checkNodeKey refuses a key outside the contract's pattern, one that is a
// page name of the node family or is in seen.
func checkNodeKey(key string, seen map[string]bool) error {
	switch {
	case !nodeKeyPattern.MatchString(key):
		return fmt.Errorf("fabricui: node key %q does not match %s", key, nodeKeyPattern)
	case slices.Contains(reservedNodeKeys, key):
		return fmt.Errorf("fabricui: node key %q is a page name of the node family", key)
	case seen[key]:
		return fmt.Errorf("fabricui: node key %q is listed twice", key)
	}
	return nil
}

// nodeKeyPattern is the contract's NodeKey pattern.
var nodeKeyPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

// reservedNodeKeys are the node family's page names: the shell's hash
// route #/node/<key>/<page> cannot tell a key from one of them.
var reservedNodeKeys = []string{"status", "pair", "fabrics", "selection", "endpoints", "endpoint", "surface", "diagnostics", "topology"}

// nodeEntries are o's configured nodes, the default first, validated;
// the registry's are listed per request (registryEntries).
func nodeEntries(o *Options) ([]nodeEntry, error) {
	if o.Registry != nil {
		switch {
		case len(o.Nodes) > 0:
			return nil, errors.New("fabricui: Options.Registry and Options.Nodes are both set; the registry lists the nodes beside Options.Node")
		case o.Node == nil:
			return nil, errors.New("fabricui: Options.Registry needs Options.Node, the default node the host configures")
		}
	}
	in := o.Nodes
	if o.Node != nil {
		in = append([]NodeEntry{{Key: DefaultNodeKey, Source: o.Node, Reports: o.NodeReports}}, in...)
	}
	out := make([]nodeEntry, 0, len(in))
	seen := map[string]bool{}
	for i := range in {
		if err := checkNodeKey(in[i].Key, seen); err != nil {
			return nil, err
		}
		seen[in[i].Key] = true
		out = append(out, entryOf(&in[i], false))
	}
	return out, nil
}

// hubOf is the hub a node's handler publishes into, always its own, and the
// host's source beside it, which reaches admin requests only: a host's *Events
// no longer carries the handler's events.
func hubOf(src EventSource) (hub *Events, extra EventSource) {
	if ev, ok := src.(*Events); ok && ev == nil {
		// A typed-nil *Events is no source: as extra it would pass an
		// interface nil check and panic on Subscribe.
		return NewEvents(), nil
	}
	return NewEvents(), src
}

func newHandler(o Options) (*handler, error) {
	prefix := o.Prefix
	if prefix == "" {
		prefix = DefaultPrefix
	}
	if err := validPrefix(prefix); err != nil {
		return nil, err
	}
	if err := validFrameAncestors(o.FrameAncestors); err != nil {
		return nil, err
	}
	allowed, err := allowedHostSet(o.AllowedHosts)
	if err != nil {
		return nil, err
	}
	maxStreams := o.MaxStreams
	switch {
	case maxStreams < 0:
		return nil, errors.New("fabricui: Options.MaxStreams is negative")
	case maxStreams == 0:
		maxStreams = DefaultMaxStreams
	}
	if err := validAdminSecret(&o); err != nil {
		return nil, err
	}
	nodes, err := nodeEntries(&o)
	if err != nil {
		return nil, err
	}
	// The default node out of Options.Nodes serves its entry's
	// selection, rebuild and events where the Options-level ones are nil.
	if o.Node == nil && len(nodes) > 0 {
		d := nodes[0]
		if o.Exposure == nil {
			o.Exposure = d.exposure
		}
		if o.Reassemble == nil {
			o.Reassemble = d.reassemble
		}
		if o.Events == nil {
			o.Events = d.events
		}
		if o.Erase == nil {
			o.Erase = d.erase
		}
		if o.NodeConfig == nil {
			o.NodeConfig = d.config
		}
		if o.NodeReports == nil {
			o.NodeReports = d.reports
		}
	}
	if c := o.NodeConfig; c != nil && c.Source == "" {
		cc := *c
		cc.Source = NodeConfigSourceConfiguration
		o.NodeConfig = &cc
	}
	h := &handler{
		registry:       o.Registry,
		ops:            o.Operations,
		exposureReason: o.ExposureReason,
		nodes:          nodes,
		exposure:       o.Exposure,
		ctrl:           o.Controller,
		ctrlHub:        NewEvents(),
		linkOps:        operations[linkRun]{limit: maxLinkOperations, full: errLinkOperationsFull},
		commissionings: operations[commissioning]{limit: maxCommissionings, full: errCommissioningsFull},
		admin:          o.Admin,
		warnings:       o.Warnings,
		counters:       o.Counters,
		hostSecrets:    o.HostSecrets,
		issueURL:       o.IssueURL,
		prefix:         prefix,
		log:            o.Logger,
		configured:     o.ConfiguredWindow,
		allowEmpty:     o.AllowEmptyTopology,
		replaceOwn:     o.ReplaceOwnWindow,
		heartbeat:      15 * time.Second,
		fresh:          node.NewWindowCredentials,
		streams:        &streamCount{max: int64(maxStreams)},
		hostDone:       o.Done,
		grace:          stopGrace,
		selecting:      make(chan struct{}, 1),
		allowedHosts:   allowed,
		allowHost:      o.AllowHost,
	}
	if h.ctrl != nil {
		unobserve := h.ctrl.Observe(h.updateLog.note)
		if h.hostDone != nil && unobserve != nil {
			go func() { <-h.hostDone; unobserve() }()
		}
	}
	h.hooks.Store(&nodeHooks{reassemble: o.Reassemble, erase: o.Erase, reports: o.NodeReports})
	if h.log == nil {
		h.log = slog.Default()
	}
	if len(nodes) > 0 {
		h.node = nodes[0].port
	}
	h.hub, h.extra = hubOf(o.Events)
	h.config.Store(o.NodeConfig)
	if h.registry != nil {
		h.nodesHub = NewEvents()
		h.regCache = map[string]managedNode{}
	}
	switch {
	case o.AdminSecret != "":
		h.token, h.secret = o.AdminSecret, true
		h.attempts = newAttemptLimiter(time.Now)
	case h.admin == nil:
		b := make([]byte, 16)
		_, _ = rand.Read(b)
		h.token = hex.EncodeToString(b)
	}
	return h, nil
}

// minAdminSecret is the shortest Options.AdminSecret (issue 102): 16 visible
// ASCII bytes drawn at random leave guessing hopeless at any rate the
// handler answers, which matters because the attempts are throttled per
// source only (attemptLimiter).
const minAdminSecret = 16

// validAdminSecret refuses an Options.AdminSecret beside Options.Admin —
// two admin tests, neither of which would be the one — and one a browser
// cannot send as a header value: anything but visible ASCII. The error
// never names the secret.
func validAdminSecret(o *Options) error {
	if o.AdminSecret == "" {
		return nil
	}
	if o.Admin != nil {
		return errors.New("fabricui: Options.AdminSecret and Options.Admin are both set; the secret is token mode's admin test, Admin host mode's")
	}
	if len(o.AdminSecret) < minAdminSecret {
		return fmt.Errorf("fabricui: Options.AdminSecret is shorter than %d bytes", minAdminSecret)
	}
	for i := range len(o.AdminSecret) {
		if c := o.AdminSecret[i]; c < 0x21 || c > 0x7e {
			return fmt.Errorf("fabricui: Options.AdminSecret has a byte outside visible ASCII at offset %d; a header cannot carry it", i)
		}
	}
	return nil
}

// nodeRoute is one route of the node family: served under /node for the
// default node and under /nodes/{node} for every node by its key.
type nodeRoute struct {
	method, path string
	// admin is the contract's x-admin: the route answers 403 to a request
	// without admin rights.
	admin bool
	serve func(*handler, http.ResponseWriter, *http.Request)
}

// nodeRoutes is the node family's route table: docs/contract.md and
// contract/openapi.yaml; loom's block it replaces is
// internal/north/rest/router.go:1328-1359 at b40b289a.
var nodeRoutes = []nodeRoute{
	{"GET", "/status", false, (*handler).status},
	{"GET", "/fabrics", true, (*handler).fabrics},
	{"DELETE", "/fabrics/{index}", true, (*handler).removeFabric},
	{"GET", "/pairing", true, (*handler).pairing},
	{"POST", "/pairing/window", true, (*handler).openWindow},
	{"POST", "/pairing/window/close", true, (*handler).closeWindow},
	{"GET", "/endpoints", true, (*handler).endpoints},
	{"GET", "/endpoints/{ep}", true, (*handler).nodeEndpoint},
	{"GET", "/endpoints/{ep}/events", true, (*handler).nodeEndpointEvents},
	{"GET", "/surface", true, (*handler).surfaceReport},
	{"GET", "/sessions", true, (*handler).sessions},
	{"GET", "/topology", true, (*handler).topology},
	{"GET", "/mdns", true, (*handler).mdns},
	{"POST", "/mdns/reannounce", true, (*handler).reannounce},
	{"GET", "/compatibility", true, (*handler).compatibility},
	{"GET", "/events", true, (*handler).diagnosticEvents},
	{"GET", "/diagnostic-reports", true, (*handler).diagnosticReports},
	{"POST", "/diagnostic-reports", true, (*handler).diagnose},
	{"GET", "/diagnostic-reports/{report}", true, (*handler).diagnosticReport},
	{"GET", "/exposure/schema", true, (*handler).exposureSchema},
	{"GET", "/exposure", true, (*handler).exposureList},
	{"PUT", "/exposure", true, (*handler).exposureApply},
	{"POST", "/exposure/preview", true, (*handler).exposurePreview},
	{"POST", "/maintenance/reassemble", true, (*handler).maintenanceReassemble},
	{"POST", "/maintenance/factory-reset", true, (*handler).factoryReset},
	{"POST", "/maintenance/erase", true, (*handler).eraseNode},
	{"GET", "/stream", false, (*handler).stream},
}

// registryRoutes are the node registry's routes under /nodes (contract
// 0.6.0), every one an admin route.
var registryRoutes = []nodeRoute{
	{"POST", "", true, (*handler).createNode},
	{"PUT", "/{node}/label", true, (*handler).renameNode},
	{"DELETE", "/{node}", true, (*handler).deleteNode},
}

// operationAdmin are the /operation routes the contract marks x-admin.
var operationAdmin = map[string]bool{
	"PUT /operation/log/level":  true,
	"GET /operation/log":        true,
	"GET /operation/log/stream": true,
}

// register puts the API on mux (see mount) and panics where mount fails.
func (h *handler) register(mux *http.ServeMux) {
	if err := h.mount(mux); err != nil {
		panic(err)
	}
}

// mount puts the API on mux under the one pattern prefix + "/", which
// serves a mux of the API's own (routes). One registration on the host's
// mux either succeeds or leaves it as it was: first every route pattern
// is looked up on mux, and one the host already serves under the prefix
// fails the mount before anything is registered; then the single
// registration's panic (a conflicting host pattern) is recovered into the
// error. A pattern the host registers under the prefix after the mount is
// more specific than prefix + "/" and shadows the API's route.
func (h *handler) mount(mux *http.ServeMux) (err error) {
	// The API's own mux is built inside the recovered section too: a pattern
	// it refuses is an error of Mount, not a panic.
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("fabricui: mount: %v; nothing was registered", r)
		}
	}()
	api, patterns := h.routes()
	for _, p := range patterns {
		if q := servedPattern(mux, p); q != "" && h.underPrefix(q) {
			return fmt.Errorf("fabricui: mount: the mux already serves %q for the API route %q; nothing was registered", q, p)
		}
	}
	mux.Handle(h.prefix+"/", apiHeaders(h.hostCheck(h.secretGate(api))))
	return nil
}

// apiHeaders sets the headers every answer of the API carries before the route
// writes: no-store, because answers carry pairing codes, a token or the
// daemon's state, which no cache keeps; nosniff and no-referrer as on the
// bundle.
func apiHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hdr := w.Header()
		hdr.Set("Cache-Control", "no-store")
		setCommonHeaders(hdr)
		observe := statusobs.Observe
		if observe == nil {
			next.ServeHTTP(w, r)
			return
		}
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		if !sw.pathLevel {
			observe(r.Method, r.URL.Path, sw.status)
		}
	})
}

// statusWriter records the status written through it.
type statusWriter struct {
	http.ResponseWriter
	status int
	wrote  bool
	// pathLevel marks an answer no operation gives: noRoute's 404 and
	// 405, and the 404 of an absent family.
	pathLevel bool
}

func (s *statusWriter) WriteHeader(code int) {
	if !s.wrote {
		s.status, s.wrote = code, true
	}
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusWriter) Write(b []byte) (int, error) {
	s.wrote = true
	return s.ResponseWriter.Write(b)
}

// Unwrap lets http.ResponseController reach the writer's flush and
// deadlines.
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// setCommonHeaders sets what every response of the handler carries, the API's
// and the bundle's: nosniff and no-referrer.
func setCommonHeaders(hdr http.Header) {
	hdr.Set("X-Content-Type-Options", "nosniff")
	hdr.Set("Referrer-Policy", "no-referrer")
}

// servedPattern is the pattern mux serves a request for p with — p's
// method, or GET, and its path with every wildcard a plain segment — or
// "" when mux has none.
func servedPattern(mux *http.ServeMux, p string) string {
	method, path, ok := strings.Cut(p, " ")
	if !ok {
		method, path = http.MethodGet, p
	}
	path = wildcard.ReplaceAllString(path, "x")
	req, err := http.NewRequestWithContext(context.Background(), method, path, http.NoBody)
	if err != nil {
		return ""
	}
	_, q := mux.Handler(req)
	return q
}

// wildcard is a pattern's {name} or {name...} segment.
var wildcard = regexp.MustCompile(`\{[^}]*\}`)

// underPrefix reports whether the pattern q (method and host optional)
// matches paths under the API's prefix.
func (h *handler) underPrefix(q string) bool {
	if _, rest, ok := strings.Cut(q, " "); ok {
		q = rest
	}
	if i := strings.IndexByte(q, '/'); i >= 0 {
		q = q[i:]
	}
	return q == h.prefix || strings.HasPrefix(q, h.prefix+"/")
}

// routes builds every route on a mux of the API's own and returns it with
// the patterns it holds: the node family under /node for the default node
// and under /nodes/{node} for each node, GET /nodes, the operation routes
// and the controller family.
func (h *handler) routes() (api http.Handler, patterns []string) {
	h.mountNodes()
	mux := http.NewServeMux()
	handle := func(pattern string, fn http.Handler) {
		mux.Handle(pattern, fn)
		patterns = append(patterns, pattern)
	}
	read := func(pattern string, fn http.HandlerFunc) { handle(pattern, h.openRoute(fn)) }
	write := func(pattern string, fn http.HandlerFunc) { handle(pattern, h.adminOnly(fn)) }

	for _, rt := range nodeRoutes {
		gate := read
		if rt.admin {
			gate = write
		}
		gate(rt.method+" "+h.prefix+"/node"+rt.path, func(w http.ResponseWriter, r *http.Request) { rt.serve(h, w, r) })
		gate(rt.method+" "+h.prefix+"/nodes/{node}"+rt.path, func(w http.ResponseWriter, r *http.Request) {
			n, ok := h.nodeHandler(r.PathValue("node"))
			if !ok {
				writeProblem(w, r, http.StatusNotFound, codeNotFound, "No such node", "GET /nodes lists no node "+r.PathValue("node"))
				return
			}
			rt.serve(n, w, r)
		})
	}
	read("GET "+h.prefix+"/nodes", h.listNodes)
	for _, rt := range registryRoutes {
		handle(rt.method+" "+h.prefix+"/nodes"+rt.path, h.adminOnlyBecause(func(w http.ResponseWriter, r *http.Request) { rt.serve(h, w, r) },
			"this route creates, renames or deletes a node"))
	}
	read("GET "+h.prefix+"/operation/info", h.operationInfo)
	read("GET "+h.prefix+"/operation/log/level", h.logLevel)
	handle("PUT "+h.prefix+"/operation/log/level", h.adminOnlyBecause(h.setLogLevel, "this route changes the daemon's log level"))
	write("GET "+h.prefix+"/operation/log", h.logRecords)
	write("GET "+h.prefix+"/operation/log/stream", h.logStream)
	if h.ctrl != nil {
		handle(h.prefix+"/controller/", h.controllerRoutes())
	}
	// Anything else under the prefix is an API 405 or 404, not the web
	// interface's index.
	catchAll := h.prefix + "/"
	handle(catchAll, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		noRoute(w, r, mux, catchAll)
	}))
	return mux, patterns
}

// mountNodes builds the handler of each configured node: h itself for the
// default — h.node, which a test may have set after newHandler — and a
// sibling for every other, which shares h's admin check, token and options
// and has a hub, a pairing state and the selection of its entry. A
// registry node's handler is built on its first request (managedHandler).
func (h *handler) mountNodes() {
	served := slices.Clone(h.nodes)
	switch {
	case len(served) > 0:
		served[0].port = h.node
	case h.node != nil:
		served = []nodeEntry{{key: DefaultNodeKey, port: h.node}}
	}
	h.served = served
	h.keyed = make(map[string]*handler, len(served))
	for i := range served {
		if i == 0 {
			h.keyed[served[i].key] = h
			continue
		}
		h.keyed[served[i].key] = h.sibling(served[i])
	}
}

// sibling is the handler of another node: h's admin check, token, host
// warnings, counters and secrets, logger, window options and registry on the node of e, with
// e's selection, rebuild and events.
func (h *handler) sibling(e nodeEntry) *handler {
	s := &handler{
		node:           e.port,
		exposure:       e.exposure,
		registry:       h.registry,
		nodesHub:       h.nodesHub,
		admin:          h.admin,
		token:          h.token,
		secret:         h.secret,
		attempts:       h.attempts,
		warnings:       h.warnings,
		counters:       h.counters,
		hostSecrets:    h.hostSecrets,
		issueURL:       h.issueURL,
		ctrlHub:        h.ctrlHub,
		prefix:         h.prefix,
		log:            h.log,
		configured:     h.configured,
		allowEmpty:     h.allowEmpty,
		replaceOwn:     h.replaceOwn,
		heartbeat:      h.heartbeat,
		fresh:          h.fresh,
		ops:            h.ops,
		exposureReason: h.exposureReason,
		streams:        h.streams,
		hostDone:       h.hostDone,
		grace:          h.grace,
		selecting:      make(chan struct{}, 1),
		allowedHosts:   h.allowedHosts,
		allowHost:      h.allowHost,
	}
	s.hub, s.extra = hubOf(e.events)
	s.config.Store(e.config)
	s.hooks.Store(&nodeHooks{reassemble: e.reassemble, erase: e.erase, reports: e.reports})
	if e.managed {
		s.done = make(chan struct{})
		s.stop = sync.OnceFunc(func() { close(s.done) })
	}
	return s
}

// nodeHooks are what the host hands the handler for its node: the
// rebuild, the erase and the report source; any may be nil.
type nodeHooks struct {
	reassemble func(context.Context) error
	// erase is the host's erase of this node; nil answers 501.
	erase func(context.Context) error
	// reports is the host's report source for the node (NodeEntry.Reports,
	// Options.NodeReports); nil serves NodeReports over the node.
	reports DiagnosticReportSource
}

// nodeReports is the node's report source as its routes and its stream
// serve it: the host's, or NodeReports over the node.
func (h *handler) nodeReports() DiagnosticReportSource {
	if k := h.hooks.Load(); k != nil && k.reports != nil {
		return k.reports
	}
	return h.node.reports()
}

// reassembleFn is the node's rebuild; nil without one.
func (h *handler) reassembleFn() func(context.Context) error {
	if k := h.hooks.Load(); k != nil {
		return k.reassemble
	}
	return nil
}

// eraseFn is the node's erase; nil without one.
func (h *handler) eraseFn() func(context.Context) error {
	if k := h.hooks.Load(); k != nil {
		return k.erase
	}
	return nil
}

// deviceNodeSummary is one entry of GET /nodes and the answer of POST
// /nodes.
type deviceNodeSummary struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Kind    string `json:"kind,omitempty"`
	Enabled bool   `json:"enabled"`
	// State, PendingReason and PendingSince are as the node's Status says
	// them (0.23.0), the reason to an admin only.
	State         runState `json:"state"`
	PendingReason string   `json:"pending_reason,omitempty"`
	PendingSince  string   `json:"pending_since,omitempty"`
	// Managed is a node of the registry, which the page may rename and
	// delete (0.6.0).
	Managed bool `json:"managed"`
	// Exposure is whether the node serves a selection (0.6.0), as its
	// Status.exposure.
	Exposure bool `json:"exposure"`
}

// summaryOf is e as GET /nodes lists it; the label is the key when the
// host names none. admin is whether the request has admin rights.
func summaryOf(e nodeEntry, admin bool) deviceNodeSummary {
	label := e.label
	if label == "" {
		label = e.key
	}
	out := deviceNodeSummary{Key: e.key, Label: label, Kind: e.kind, Enabled: e.port != nil, Managed: e.managed, Exposure: e.exposure != nil}
	var pending NodePending
	out.State, pending = runStateOf(e.port)
	if out.State == runStatePending {
		out.PendingSince = pendingSince(pending)
		if admin {
			out.PendingReason = pending.Reason
		}
	}
	return out
}

type deviceNodeList struct {
	Nodes []deviceNodeSummary `json:"nodes"`
}

// listNodes serves GET /nodes: the configured nodes in the options' order,
// the default first, then the registry's; empty when the host serves
// none.
func (h *handler) listNodes(w http.ResponseWriter, r *http.Request) {
	admin := h.requestAdmin(r)
	reg := h.registryEntries()
	out := deviceNodeList{Nodes: make([]deviceNodeSummary, 0, len(h.served)+len(reg))}
	for i := range h.served {
		e := h.served[i]
		if i == 0 {
			// The default node serves Options.Exposure (h.exposure).
			e.exposure = h.exposure
		}
		out.Nodes = append(out.Nodes, summaryOf(e, admin))
	}
	for i := range reg {
		out.Nodes = append(out.Nodes, summaryOf(entryOf(&reg[i], true), admin))
	}
	writeJSON(w, out)
}

// adminOnly refuses a request the host's Admin does not admit, or, in
// token mode, one without the token. Mirrors loom's admin-gated route
// group (router.go:1336-1353 at b40b289a, `pr.With(admin)`).
func (h *handler) adminOnly(next http.HandlerFunc) http.HandlerFunc {
	return h.adminOnlyBecause(next, "this route needs admin rights")
}

// adminOnlyBecause is adminOnly with the refusal's detail: the Origin,
// then the admin test, then the body's media type, as every admin route
// checks them (admitAdmin).
func (h *handler) adminOnlyBecause(next http.HandlerFunc, detail string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !h.admitAdmin(w, r, detail) || !jsonBody(w, r) {
			return
		}
		next(w, r)
	}
}

// openRoute checks an open route's body media type (jsonBody).
func (h *handler) openRoute(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if jsonBody(w, r) {
			next(w, r)
		}
	}
}

// admitAdmin answers 403 origin_not_allowed for an Origin the handler
// does not admit and 403 forbidden for a request without admin rights,
// and reports whether the request may go on.
func (h *handler) admitAdmin(w http.ResponseWriter, r *http.Request, detail string) bool {
	if !h.originAllowed(r) {
		writeProblem(w, r, http.StatusForbidden, codeOriginNotAllowed, "Origin not allowed", "the handler does not admit this origin")
		return false
	}
	if !h.isAdmin(r) {
		writeProblem(w, r, http.StatusForbidden, codeForbidden, "Admin rights required", detail)
		return false
	}
	return true
}

// requestAdmin is the one admin test of a request on an open route: the
// status's admin field, its reduced answer and the node stream's filter.
// An Origin the handler does not admit makes the request a non-admin's.
func (h *handler) requestAdmin(r *http.Request) bool { return h.originAllowed(r) && h.isAdmin(r) }

// originAllowed reports whether r's Origin, when it carries one, names a
// host the name rules admit, or, for a request Options.AllowHost
// admitted, the request's own Host and port; "null", an unparsable
// Origin and one that is not a plain ASCII serialisation are not: no
// origin a browser sends carries "?", "#", "%" or a byte outside
// printable ASCII (RFC 6454 sections 6.2 and 7.1), and url.Parse would
// drop a fragment or decode an escape the host checks then compare.
func (h *handler) originAllowed(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	if !plainOrigin(origin) {
		return false
	}
	u, err := url.Parse(origin)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.Path != "" || u.User != nil {
		return false
	}
	if h.nameAllowed(hostName(u.Host)) {
		return true
	}
	a, _ := admissionOf(r)
	return a.byPredicate && strings.EqualFold(u.Host, r.Host)
}

// plainOrigin reports whether origin holds only printable ASCII and
// none of "?", "#" and "%".
func plainOrigin(origin string) bool {
	for i := range len(origin) {
		c := origin[i]
		if c <= ' ' || c > '~' || c == '?' || c == '#' || c == '%' {
			return false
		}
	}
	return true
}

// isAdmin is the admin test: in host mode RequestHeader set to "1" and
// the host's Admin; in token mode the token, the drawn one or the host's
// AdminSecret. The comparison runs on SHA-256 digests, so its time tells
// neither the token's bytes nor its length.
func (h *handler) isAdmin(r *http.Request) bool {
	if h.admin != nil {
		return r.Header.Get(RequestHeader) == "1" && h.admin(r)
	}
	return h.tokenMatches(r.Header.Get(TokenHeader))
}

// tokenMatches compares got with the token on SHA-256 digests.
func (h *handler) tokenMatches(got string) bool {
	if got == "" || h.token == "" {
		return false
	}
	a, b := sha256.Sum256([]byte(got)), sha256.Sum256([]byte(h.token))
	return subtle.ConstantTimeCompare(a[:], b[:]) == 1
}

// gated reports whether admin rights are a real gate: host mode, or the
// host's AdminSecret — not a drawn token every status reader gets. The
// host secrets and the onboarding codes are served only then.
func (h *handler) gated() bool { return h.admin != nil || h.secret }

// statusAuth is what a status answer says of the admin test: csrf_token in
// token mode with the drawn token; admin, the request's verdict, in host
// mode and with the host's AdminSecret, which then also sets adminSecret.
// admin is the request's verdict (requestAdmin).
func (h *handler) statusAuth(admin bool) (csrfToken string, adminField *bool, adminSecret bool) {
	if h.admin == nil && !h.secret {
		return h.token, nil, false
	}
	return "", &admin, h.secret
}

// publish hands ev to the stream's subscribers under the request's
// context without its cancellation: the change is made when ev is
// published.
func (h *handler) publish(ctx context.Context, ev Event) {
	h.hub.Publish(context.WithoutCancel(ctx), ev)
}

// subscribe registers fn for every event from now on as an admin request
// receives them (subscribeAs).
func (h *handler) subscribe(fn func(context.Context, Event)) (unsubscribe func()) {
	return h.subscribeAs(true, fn)
}

// subscribeAs registers fn for every event from now on — the handler's own,
// the host's source and the node's transitions (node.Observe, the health
// probe and the diagnostic trace: observeNode) — and
// returns the function that unregisters it from all three. A route that
// removes a fabric or opens a window does not publish the transition
// itself: the node reports it through the observer, once. Without admin
// rights fn receives the types nodeStreamEvents allows and nothing of the
// host's source.
func (h *handler) subscribeAs(admin bool, fn func(context.Context, Event)) (unsubscribe func()) {
	if !admin {
		all := fn
		fn = func(ctx context.Context, ev Event) {
			if nodeStreamEvents[ev.Type] {
				all(ctx, ev)
			}
		}
	}
	unsubs := []func(){h.hub.Subscribe(fn)}
	if h.nodesHub != nil {
		unsubs = append(unsubs, h.nodesHub.Subscribe(fn))
	}
	if h.extra != nil && admin {
		unsubs = append(unsubs, h.extra.Subscribe(fn))
	}
	if h.node != nil {
		unsubs = append(unsubs, observeNode(h.node, h.nodeReports(), fn))
	}
	return func() {
		for _, u := range unsubs {
			u()
		}
	}
}

// nodeUnready answers a node route while the host wired no node.
func nodeUnready(w http.ResponseWriter, r *http.Request) {
	unready(w, r, "Node not available", "the host serves no node (Options.Node is nil)")
}

// nodeServes reports whether a node route may go on, and answers it when
// it may not: 503 service_unready without a node, 503 node_pending while
// the node is a pending [NodeSwitch] (contract 0.23.0). The verdict is
// read per request: a switch moves between pending and running under a
// built handler.
func (h *handler) nodeServes(w http.ResponseWriter, r *http.Request) bool {
	if h.node == nil {
		nodeUnready(w, r)
		return false
	}
	if p, ok := pendingOf(h.node); ok {
		writeNodePending(w, r, p)
		return false
	}
	return true
}

// nodeReportsServe is nodeServes for the three report routes, and the
// source the route serves, read once per request: while the node is a
// pending [NodeSwitch] and the host set a report source
// ([Options].NodeReports, [NodeEntry].Reports), that source (issue 139:
// a node that failed to start keeps the start's report there); without
// one, 503 node_pending as every node route.
func (h *handler) nodeReportsServe(w http.ResponseWriter, r *http.Request) (DiagnosticReportSource, bool) {
	if h.node == nil {
		nodeUnready(w, r)
		return nil, false
	}
	if p, ok := pendingOf(h.node); ok {
		if k := h.hooks.Load(); k != nil && k.reports != nil {
			return k.reports, true
		}
		writeNodePending(w, r, p)
		return nil, false
	}
	return h.nodeReports(), true
}

// pendingOf reports whether p is a pending [NodeSwitch], and why.
func pendingOf(p nodePort) (NodePending, bool) {
	if a, ok := p.(nodeAdapter); ok {
		if sw, ok := a.n.(*NodeSwitch); ok {
			return sw.Pending()
		}
	}
	return NodePending{}, false
}

// nodePendingDetail is node_pending's detail when the host names no
// reason.
const nodePendingDetail = "the host has not started the node yet"

// writeNodePending answers 503 node_pending with the host's reason as the
// detail.
func writeNodePending(w http.ResponseWriter, r *http.Request, p NodePending) {
	detail := p.Reason
	if detail == "" {
		detail = nodePendingDetail
	}
	writeProblem(w, r, http.StatusServiceUnavailable, codeNodePending, "Node pending", detail)
}

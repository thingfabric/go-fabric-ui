// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

package fabricui

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"path"
	"strings"
	"time"
	"unicode"

	"thingfabric.dev/go-fabric/clock"
	gendiagdef "thingfabric.dev/go-fabric/cluster/spec/generaldiagnostics"
	"thingfabric.dev/go-fabric/datatype"
	"thingfabric.dev/go-fabric/node"
	"thingfabric.dev/go-fabric/surface"
)

// DefaultPrefix is the path the API is mounted under when
// [Options].Prefix is empty.
const DefaultPrefix = "/api/v1"

// NodeSource is what the node page family reads and drives: the subset of
// *node.Node's methods the handlers call. *node.Node satisfies it; a test
// or a host wrapping its node may supply another implementation.
type NodeSource interface {
	Health() (node.HealthSample, bool)
	LocalAddr() string
	FabricInfos(ctx context.Context) ([]node.FabricInfo, error)
	RemoveFabric(ctx context.Context, fabricIndex datatype.FabricIndex) error
	OpenOwnWindow(ctx context.Context, timeout time.Duration) error
	CloseWindow(ctx context.Context) error
	Window() node.WindowSnapshot
	OpenBasicWindow(ctx context.Context, creds node.WindowCredentials) error
	SetupPayload() (node.SetupPayload, error)
	PairingCodesFor(creds node.WindowCredentials) (qr, manual string, err error)
	Topology() node.BridgeTopology
	SessionDiagnostics() node.SessionDiagnostics
	Clock() clock.Clock
	Observe(o node.Observers) (unsubscribe func())
	MDNSEnabled() bool
	MDNSServices() []node.MDNSService
	DiagnoseMDNS() []node.MDNSFinding
	DiagnosticEvents() []node.DiagnosticEvent
	// Surface is the node's surface report: the specification level and
	// its origin, the controller profiles and the extensions its served
	// surface is composed under, with the decisions, the withheld elements
	// and the announced changes (go-fabric node/surface.go:372, v0.15.2).
	Surface() surface.Report
	// ReadCluster and ReadAttribute read the values the node serves through
	// its own read path, as a controller's read reaches them; Events lists
	// the events its event log holds (go-fabric node/served.go:53-94 and
	// :164-184 at 894adbcd). The endpoint detail and its events read them.
	ReadCluster(ctx context.Context, endpoint datatype.EndpointNumber, cluster datatype.ClusterID) ([]node.AttributeValue, error)
	ReadAttribute(ctx context.Context, endpoint datatype.EndpointNumber, cluster datatype.ClusterID, attribute datatype.AttributeID) (node.AttributeValue, error)
	Events(q node.EventQuery) []node.Event
	// Endpoints lists every endpoint the node serves, the root first, with
	// its parent, its PartsList and DeviceTypeList, its name and scope
	// (go-fabric node/endpoints.go:14-66 at 82591648): the endpoint tree
	// of the endpoint detail and the root and Aggregator of the endpoint
	// list.
	Endpoints() []node.EndpointInfo
	// OnHealthSample and OnDiagnosticEvent register a callback for every
	// verdict of the node's health probe and every entry of its diagnostic
	// trace, and return the function that unregisters it (go-fabric
	// node/health.go:93 and node/diagnostics.go:40 at 19588e9b); the
	// stream carries them as health_sample and diagnostic_event (contract
	// 0.5.0). Both run on the goroutine that produced the value and must
	// not block.
	OnHealthSample(fn func(ctx context.Context, s node.HealthSample)) (unsubscribe func())
	OnDiagnosticEvent(fn func(ctx context.Context, e node.DiagnosticEvent)) (unsubscribe func())
	// AttestationError is why the node's attestation files did not load
	// under Attestation.BlockCommissioningOnError — the node runs on the
	// test chain and refuses every commissioning — nil when they loaded
	// (go-fabric node/attestation.go:55-58 at v0.18.0); the status page
	// shows it (contract 0.7.0, Status.attestation_error).
	AttestationError() error
	// BootReason is the GeneralDiagnostics BootReason the node was built
	// with, the generated BootReasonEnum (go-fabric node.Node.BootReason;
	// node/config.go:108-119 at the v0.38.0 state); Status.boot_reason.
	BootReason() gendiagdef.BootReasonEnum
	// SessionParameters are the session parameters the node reports to
	// every PASE and CASE peer (node/sessions.go:105-112 at v0.22.2); GET
	// /node/sessions serves them as parameters.
	SessionParameters() node.SessionParameters
	// TriggerReannounce announces the node's DNS-SD records now, a no-op
	// on an advertiser that cannot (go-fabric node/reannounce.go:12-26 at
	// v0.18.0); POST /node/mdns/reannounce.
	TriggerReannounce(ctx context.Context)
	// DiagnosticReports, DiagnosticReport and OnDiagnosticReport are the
	// reports the node keeps and a callback for each new one; the
	// Diagnose… methods cut one on demand (go-fabric node/diagreport.go,
	// diagreport_reach_report.go, diagreport_comp.go, diagreport_cmd.go,
	// diagreport_ota.go and diagreport_startup.go at v0.40.0). The routes
	// …/diagnostic-reports serve them and the stream carries
	// diagnostic_report (contract 0.24.0).
	DiagnosticReports(kind node.DiagnosticReportKind) []node.DiagnosticReportSummary
	DiagnosticReport(id string) (*node.DiagnosticReport, bool)
	OnDiagnosticReport(fn func(ctx context.Context, s node.DiagnosticReportSummary)) (unsubscribe func())
	DiagnoseReachability(ctx context.Context, fabricIndex datatype.FabricIndex) (*node.DiagnosticReport, error)
	DiagnoseComposition(ctx context.Context) (*node.DiagnosticReport, error)
	DiagnoseCommand(ctx context.Context, ep datatype.EndpointNumber, since time.Time) (*node.DiagnosticReport, error)
	DiagnoseUpdate(ctx context.Context, peer node.OTAPeer) (*node.DiagnosticReport, error)
	DiagnoseOwnUpdate(ctx context.Context) (*node.DiagnosticReport, error)
	DiagnoseStartup(ctx context.Context) (*node.DiagnosticReport, error)
}

// DefaultNodeKey is the key GET /nodes lists [Options].Node under.
const DefaultNodeKey = "default"

// NodeEntry is one device node of the node family: a key the routes
// /nodes/{key}/… carry, what the selector shows, and the node.
type NodeEntry struct {
	// Key identifies the node in the routes and the shell's hash routes;
	// stable across restarts. It matches ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$
	// and is not a page name of the node family (status, pair, fabrics,
	// selection, endpoints, endpoint, surface, diagnostics, topology).
	Key string
	// Label is the host's name for the node; empty shows the key.
	Label string
	// Kind is what the host says the node is ("bridge", "device"); empty
	// says nothing.
	Kind string
	// Source is the node; nil lists it as not enabled, and its routes
	// answer as the family's routes without a node. A [NodeSwitch] —
	// pending or running — is listed as the same value across its
	// transitions, so the node keeps its handler and its open pages: a
	// host lists the switch as Source in every state in which the node
	// exists, and nil only for a node it does not serve at all. A pending
	// switch lists the node as enabled with state pending (contract
	// 0.23.0).
	Source NodeSource
	// Exposure, Reassemble and Events are the node's own selection, its
	// rebuild and its host events, as [Options].Exposure, Reassemble and
	// Events are the default node's (contract 0.6.0): the exposure and
	// maintenance routes and the stream under /nodes/{key}/… use them, and
	// GET /nodes reports exposure true with a selection. Nil answers as
	// the Options-level field nil does: 503 on the exposure routes and
	// exposure false. For the default node the Options-level fields win;
	// an entry's own serve only when they are nil.
	Exposure   ExposureProvider
	Reassemble func(ctx context.Context) error
	Events     EventSource
	// Erase erases the node and ends it, as [Options].Erase does the
	// default node's (contract 0.7.0): POST /nodes/{key}/maintenance/erase.
	// Nil answers 501 there and reports Status.erase false. For the
	// default node the Options-level field wins.
	Erase func(ctx context.Context) error
	// Config is the node's configuration as the status page shows it,
	// read-only (contract 0.6.0, Status.config); nil omits the block.
	// A registry node's Source defaults to [NodeConfigSourceRegistry],
	// a configured node's to [NodeConfigSourceConfiguration].
	Config *NodeConfigView
	// Reports is the node's diagnostic reports as its pages serve them —
	// the …/diagnostic-reports routes and the stream's diagnostic_report —
	// in place of [NodeReports] over Source: the host's way to add
	// reports of its own (a kind go-fabric does not keep, such as a
	// daemon's start report) to the node's. A host that adds builds it
	// over NodeReports(Source), so the node's own kinds keep their cuts
	// and refusals, and serves the same source on its other surfaces.
	// Nil serves NodeReports(Source); without a Source it is not read. A
	// registry node reads it on every lookup, as Config. For the default
	// node the Options-level field wins. While Source is a pending
	// [NodeSwitch] the routes and the stream serve it in place of 503
	// node_pending (contract 0.26.0): a failed start's report, kept here,
	// reaches the Diagnostics page, and [NodePending].ReportID names it.
	Reports DiagnosticReportSource
}

// The sources of a node's configuration (NodeConfigView.Source).
const (
	// NodeConfigSourceConfiguration is a node the host configures (its
	// flags, its add-on options): nothing of it is editable in the page.
	NodeConfigSourceConfiguration = "configuration"
	// NodeConfigSourceRegistry is a node of the host's registry: the host
	// allocated its values, and only its label is editable.
	NodeConfigSourceRegistry = "registry"
)

// NodeConfigView is what the host shows of a node's configuration on its
// status page (contract 0.6.0): one shape for every node, read-only. It
// carries no passcode — that stays on the pairing page behind admin
// rights.
type NodeConfigView struct {
	// Source is [NodeConfigSourceConfiguration] or
	// [NodeConfigSourceRegistry]; empty takes the node's own.
	Source string
	// SourceNote is the host's wording of where a configured node's
	// values come from ("add-on options", "the --bridge-* flags"); empty
	// says nothing.
	SourceNote string
	// Label is the node's configured name; empty omits it (a registry
	// node's is its entry's label).
	Label string
	// Listen is the address the node listens on, as configured
	// ("[::]:5540").
	Listen        string
	Discriminator uint16
	VendorID      datatype.VendorID
	// VendorName and ProductName are the configured names; empty omits
	// them.
	VendorName  string
	ProductID   uint16
	ProductName string
	// Store is where the node keeps its state (a file name, not a
	// secret); empty omits it.
	Store string
}

// Options configures the handlers.
type Options struct {
	// Node is the node the node family reads and drives; nil serves the
	// family as disabled (status reports enabled false, every other node
	// route answers 503 service_unready). It is the default node: the
	// /node/* routes serve it, and GET /nodes lists it first under
	// [DefaultNodeKey]. A pending [NodeSwitch] serves the family as
	// pending (contract 0.23.0): status reports enabled true, state
	// pending and the switch's reason, the node stream stays open until
	// the switch moves, and every node route that reads the node answers
	// 503 node_pending with the reason.
	Node NodeSource
	// Nodes are the device nodes beside Node, in the selector's order,
	// each served under /nodes/{key}/… (contract 0.5.0). With Node nil
	// the first of them is the default node and the /node/* routes serve
	// it. Options.Exposure, Reassemble and Events belong to the default
	// node; another node serves the selection its entry carries (0.6.0).
	// Keys are unique. Nodes and Registry are exclusive.
	Nodes []NodeEntry
	// Registry is the host's node registry (contract 0.6.0): the nodes
	// beside Node that the operator creates, renames and deletes in the
	// page (POST /nodes, PUT /nodes/{key}/label, DELETE /nodes/{key}).
	// Set, GET /nodes lists Node under [DefaultNodeKey] and then
	// Registry.List on every request, and GET /node/status reports
	// node_registry. It needs Node — the first node is the host's
	// configuration, every further one registry state; a pending
	// [NodeSwitch] is a Node — and refuses Nodes beside it: one source for the list. Nil answers 503 on the
	// three writing routes and lists Node and Nodes as in 0.5.0.
	Registry NodeRegistry
	// Operations is the daemon's log level, log ring and version, the
	// Operation page's /operation/* routes; nil answers 503 there.
	Operations Operations
	// ExposureReason says why the host serves no selection (Exposure is
	// nil), in the host's language; GET /node/status reports it and the
	// selection page shows it. Empty gives no reason.
	ExposureReason string
	// Exposure is the host's selection; nil answers 503 on the exposure
	// routes and hides the selection page.
	Exposure ExposureProvider
	// NodeConfig is the default node's configuration as its status page
	// shows it, read-only (contract 0.6.0, Status.config); nil omits the
	// block. Its Source defaults to [NodeConfigSourceConfiguration].
	NodeConfig *NodeConfigView
	// NodeReports is the default node's diagnostic reports as its pages
	// serve them, as [NodeEntry].Reports is another node's: nil serves
	// [NodeReports](Node). It is served while Node is a pending
	// [NodeSwitch] as well (contract 0.26.0).
	NodeReports DiagnosticReportSource
	// Controller is the controller the controller family reads and
	// drives (gofabric.ControllerOf over a *controller.Controller); nil
	// serves no controller family, and every /controller/* path answers
	// 404 like an unknown path.
	Controller ControllerSource
	// Admin decides whether a request may use a route the contract marks
	// x-admin — every writing route, the pairing codes and, from contract
	// 0.10.0, the reading routes of both families and the controller and
	// log streams — and whether an open route answers it in full: the
	// node status's store and warning messages, the controller status's
	// identity, every event type of the node stream. A host behind a proxy
	// that authenticates (an Ingress) answers from what the proxy vouches
	// for. Nil selects the token mode: the handler issues a per-process
	// random token in GET /node/status (csrf_token) and requires it in the
	// X-Fabric-UI-Token header of every such request — or, with
	// AdminSecret, the host's secret instead of a drawn token.
	Admin func(*http.Request) bool
	// AdminSecret is the host's admin credential for token mode (issue
	// 102, contract 0.18.0), typically the API token the host already
	// has, so one secret opens every surface. Set, the handler draws no
	// token: a request has admin rights when its X-Fabric-UI-Token header
	// carries this secret (compared in constant time), the statuses carry
	// no csrf_token but admin_secret true and admin, the request's
	// verdict, and the page asks for the secret once, keeps it in the
	// tab's sessionStorage and sends it on every request; a 403 drops it
	// and asks again. The header needs no CSRF token: a cross-site form
	// cannot set it, and a cross-origin fetch that does is refused before
	// it is sent (no CORS) and by the Origin check. Empty keeps token mode
	// as it is. At least 16 bytes, visible ASCII only (0x21 to 0x7e); set
	// beside Admin, NewHandler and Mount fail. Wrong secrets are
	// throttled per source (the remote address, so behind a proxy the
	// proxy's): after 5 within a minute every request of that source that
	// carries the header answers 429 too_many_attempts with Retry-After
	// until the minute ends, the right secret included. The table of
	// sources is bounded (1024; in a full one the oldest gives way) and
	// expires per minute. The sum over all sources has no bound, so the
	// secret is one drawn at random. The secret is in no log, no answer and no error text. A
	// request with the secret also gets HostSecrets and the onboarding
	// codes, as an admin of host mode does.
	AdminSecret string
	// Reassemble rebuilds the node's endpoints from the host's current
	// selection: POST /node/maintenance/reassemble, and after an exposure
	// change. Nil answers 503 on the maintenance route and skips the
	// rebuild after an exposure change.
	Reassemble func(ctx context.Context) error
	// Erase erases the default node — its fabrics, its store and its
	// endpoint records — and ends it: POST /node/maintenance/erase
	// (contract 0.7.0). go-fabric's Node.FactoryReset does the erase and
	// stops the node, which is single-use (node/factory_reset.go:20-45 at
	// v0.18.0), so the host's Erase also brings a node back — a new node
	// on the erased store, started, as fabrictest.Device.FactoryReset
	// does (fabrictest/device.go:396-416 at v0.18.0) — or exits for its
	// supervisor to restart it. The handler keeps reading the NodeSource it
	// was given: a host that builds a new node hands over a source that
	// follows it — a [NodeSwitch] over its first node, Set after the new node
	// started. The handler runs it detached from the request, bounded by two
	// minutes: a client that leaves does not stop it. Nil answers 501
	// not_implemented and reports Status.erase false, so the page offers no
	// erase. POST /node/maintenance/factory-reset is a different action: it
	// removes every fabric and leaves the node running.
	Erase func(ctx context.Context) error
	// Events is a source of events beside the handler's own and the
	// node's: what the host publishes (an exposure change it made outside
	// the page). Its events reach admin streams only, whatever their type,
	// and it no longer carries the handler's own events (contract 0.10.0):
	// the handler keeps a hub of its own. The node's fabric and window
	// transitions reach the stream through Node.Observe, registered for
	// each stream while it is open, so a handler mounted after the node
	// started sees them too.
	Events EventSource
	// Prefix is the path [Mount] mounts the API under; empty is
	// [DefaultPrefix]. It starts with "/" and does not end with one.
	// [NewHandler] and [Handler] serve the web interface, which reaches
	// its API under [DefaultPrefix] only, and refuse any other.
	Prefix string
	// Logger receives the handlers' logs; nil is slog.Default(). Nothing
	// a handler logs carries a passcode.
	Logger *slog.Logger
	// ConfiguredWindow makes POST /node/pairing/window open the node's own
	// window with its configured passcode and discriminator
	// (Node.OpenOwnWindow). The default opens it with
	// fresh random credentials (node.OpenBasicWindow), which no earlier
	// reader of the configured codes can use while it is open. On a node
	// without a fabric go-fabric reopens the node's own window on the
	// configured codes when that fresh window closes or expires, so after
	// POST /node/pairing/window/close of it such a node has its own window
	// open again (a second close closes it). With ConfiguredWindow the
	// page opens the own window, and its close leaves none open. A host
	// that wants no window it did not open sets go-fabric's
	// Commissioning.WindowOnDemand.
	ConfiguredWindow bool
	// AllowEmptyTopology lets POST /node/pairing/window open a window
	// while the node exposes no endpoint yet. By default that is refused
	// with 503 and Retry-After: a controller that subscribes before the
	// first endpoint appears caches an empty parts list.
	AllowEmptyTopology bool
	// ReplaceOwnWindow makes POST /node/pairing/window (and
	// /nodes/{node}/pairing/window) replace the node's own window instead
	// of answering 409 (issue 99): the window an uncommissioned node opens
	// at Start, the one go-fabric reopens after a fresh window closed, and
	// one this handler opened once its duration has passed. A window this
	// handler opened that still runs, and an administrator's window, are
	// still answered 409. The replacement is decided after the request's
	// admission, body, duration and topology checks, under the lock that
	// serialises the opens, so a request refused there (403, 400, 503)
	// leaves the window open;
	// the open replaces the window in place (node.OpenBasicWindow,
	// node.OpenOwnWindow), so the stream reports one window_opened, no
	// window_closed. The default answers 409 while any window is open.
	ReplaceOwnWindow bool
	// FrameAncestors are the origins besides the page's own that may frame
	// the web interface [Handler] serves: its Content-Security-Policy says
	// frame-ancestors 'self' and these. Each is a CSP host-source
	// ("https://dash.example:8123", "https://*.example.com"); [NewHandler],
	// [Handler] and [Mount] refuse anything else, a quoted keyword
	// included, and an entry that admits any parent ("*", "https:",
	// "https://*", a wildcard over one label such as "https://*.com"),
	// which is what the default prevents: a page that frames the interface
	// acts with the operator's admin rights. A wildcard over a public
	// suffix of more than one label ("https://*.co.uk") is not recognised
	// and admits every site under it: name the parent's own domain. An
	// Ingress parent is the same origin and needs no entry. [Mount] serves
	// no page and only checks the field.
	FrameAncestors []string
	// Warnings reports what the host found half-valid in its own
	// configuration — a label that resolves to nothing, a rule that
	// matches no item — so the status and selection pages show it rather
	// than only the host's log. It is called on every GET /node/status;
	// nil omits the status response's warnings.
	Warnings func(ctx context.Context) []Warning
	// AllowedHosts are the DNS names besides loopback names and IP
	// addresses under which requests reach the handler. Every other Host
	// is answered 403 host_not_allowed, on every route and in every mode,
	// the web interface included. The check sees the Host a request
	// arrives with: behind a proxy that forwards the browser's Host, list
	// the names the browser uses; a proxy that replaces Host — with a name
	// of its own or the upstream's address — makes the check constant, and
	// the check is then the proxy's: it serves only its own names and
	// refuses any other Host (docs/embedding.md, Behind an Ingress). Entries are host names only — no scheme,
	// port, path, wildcard or white space — compared case-insensitively;
	// [NewHandler] and [Mount] refuse anything else.
	AllowedHosts []string
	// AllowHost admits a request whose Host is neither a loopback name, an
	// IP address nor in AllowedHosts. A host behind a proxy that forwards
	// the browser's Host unchanged cannot list the names; it answers here
	// from what only its proxy can produce, such as the proxy's source
	// address. It is asked once per request, on every route and in every
	// mode, and must not answer from the Host header or anything else the
	// browser chooses. Every name it admits passes, reads and writes (an
	// Origin equal to the request's Host passes): the Host check is then
	// the proxy's — its authentication of the user, its server names
	// (docs/embedding.md, Behind an Ingress). Nil admits by name only.
	AllowHost func(r *http.Request) bool
	// MaxStreams caps the event streams this handler serves at once, every
	// kind and node together; one more answers 503 with Retry-After, and the
	// clients of the streams with the same rights are asked whether they still
	// answer (the event stream_check), at most once in 30 s. The oldest of
	// those that do not give their places away, of the streams without admin
	// rights one each time.
	// Requests without admin rights get at most half of them (at least
	// one), so an administrator's streams open beside theirs. Zero is
	// [DefaultMaxStreams]; a negative value is an error.
	MaxStreams int
	// Done, when closed, ends every open stream and removes its
	// observers; a host closes it from its server's shutdown hook. It also
	// ends the work that runs without its request, and refuses new work (503):
	// link operations, commissionings and an update check are cancelled, and
	// take back what they wrote within four seconds; any other write has four
	// seconds to end by itself. A request that waits for a sleeping device ends
	// at once and is not sent. The host gives its server's Shutdown five
	// seconds or more, and closes the node and the controller, with what serves
	// them, only after that. Without it a stream ends with its request only, no
	// running work hears of a stop, and a handler stays registered with its
	// Controller for the process's life: such a host builds one handler per
	// controller.
	Done <-chan struct{}
	// Counters reports the host's own counters a scraper reads beside the
	// health — commands a host answered with success and acted on
	// nothing, say (contract 0.8.0). It is called on every GET
	// /node/status (and /nodes/{node}/status); nil omits the status
	// response's counters.
	Counters func(ctx context.Context) []Counter
	// HostSecrets reports values of the host an administrator needs to
	// read and nobody else may: an API token the host created for itself,
	// a URL that carries it (issue 100, contract 0.17.0). It is called on
	// GET /node/status (and /nodes/{node}/status) for a request with admin
	// rights in host mode ([Options].Admin set) or with
	// [Options].AdminSecret only; a request without them gets no
	// host_secrets and the hook is not asked. In token mode with a drawn
	// token it is never asked: the status hands that token to every
	// reader, so it gates no long-lived secret, as for the onboarding
	// codes. The status page shows each value hidden behind a
	// reveal toggle, with a copy button. Nothing of it is logged, and the
	// answer carries Cache-Control: no-store, as every answer of the API.
	// Nil omits the status response's host_secrets.
	HostSecrets func(ctx context.Context) []HostSecret
	// IssueURL is where the host files an issue about a diagnostic report
	// (contract 0.24.0, Status.issue_url): an http or https URL in which
	// {title} and {body} stand for the URL-encoded issue title and text —
	// for a GitHub repository
	// "https://github.com/<owner>/<repo>/issues/new?title={title}&body={body}".
	// The pages offer "Open issue" beside "Copy issue text" only with it;
	// the text is the report's public variant. Empty offers none.
	IssueURL string
}

// HostSecret is one value [Options].HostSecrets reports (contract 0.17.0,
// HostSecret).
type HostSecret struct {
	// Label names the value in the host's language ("API URL"); the page
	// shows it verbatim.
	Label string `json:"label"`
	// Value is the secret itself, shown only on request and copied as is.
	Value string `json:"value"`
	// Hint says where the value goes, in one line in the host's language
	// ("Paste it into the Matter integration"); empty omits it.
	Hint string `json:"hint,omitempty"`
}

// Warning is one finding of the host about its own configuration.
type Warning struct {
	// Code identifies the kind of finding, stable across releases of the
	// host ("label_unresolved"); the page shows it as a chip.
	Code string `json:"code"`
	// Message says what is wrong, already in the host's language.
	Message string `json:"message"`
	// Since is when the host first saw the finding; zero omits it.
	Since time.Time `json:"since,omitzero"`
}

// Counter is one of the host's counters (contract 0.8.0, Counter).
type Counter struct {
	// Code is the counter's stable machine name ("discards"); the page
	// shows it verbatim.
	Code string `json:"code"`
	// Value is the count since the host started.
	Value uint64 `json:"value"`
	// Message says what the counter counts, in one line in the host's
	// language; the page shows it verbatim.
	Message string `json:"message"`
}

// Mount registers the API on mux under o.Prefix, as the one pattern
// o.Prefix + "/". It fails on invalid options, when mux already serves one
// of the API's routes under the prefix, and when the pattern conflicts
// with one of mux's; a failed Mount leaves mux as it was. A route the host
// registers under the prefix afterwards shadows the API's.
func Mount(mux *http.ServeMux, o Options) error {
	h, err := newHandler(o)
	if err != nil {
		return err
	}
	return h.mount(mux)
}

// DefaultMaxStreams is the event streams a handler serves at once when
// [Options].MaxStreams is zero.
const DefaultMaxStreams = 64

// NewHandler returns the API routes and the embedded web interface: the
// API under [DefaultPrefix], an API path no route serves answered with a
// 404 or 405 problem, and the bundle at "/" with its index for every other
// path. It fails on invalid options, a Prefix other than "" or
// [DefaultPrefix] included: the bundle reaches its API there, and a host
// that mounts the API elsewhere uses [Mount].
func NewHandler(o Options) (http.Handler, error) {
	if o.Prefix != "" && o.Prefix != DefaultPrefix {
		return nil, fmt.Errorf("fabricui: Options.Prefix %q: the web interface reaches its API under %s only; use Mount for another prefix", o.Prefix, DefaultPrefix)
	}
	h, err := newHandler(o)
	if err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	if err := h.mount(mux); err != nil {
		return nil, err
	}
	mux.Handle("/", spaHandler(o.FrameAncestors))
	// The Host check covers the bundle too, and every redirect the mux
	// answers; the API's own check sees the admission and does not repeat
	// it.
	return h.hostCheck(mux), nil
}

// Handler is [NewHandler] for options known to be valid: any invalid
// option, a Prefix other than "" or [DefaultPrefix] included, panics.
func Handler(o Options) http.Handler {
	h, err := NewHandler(o)
	if err != nil {
		panic(err)
	}
	return h
}

// validPrefix accepts a clean absolute path without a trailing slash, pattern
// characters, escapes, white space or control characters: what the mux
// registers as given and a request can reach.
func validPrefix(p string) error {
	if !strings.HasPrefix(p, "/") || strings.HasSuffix(p, "/") || path.Clean(p) != p ||
		strings.ContainsFunc(p, func(r rune) bool {
			return r == '{' || r == '}' || r == '%' || unicode.IsSpace(r) || unicode.IsControl(r)
		}) {
		return errors.New("fabricui: Options.Prefix must be a clean path that starts with \"/\", does not end with one, and holds no pattern characters, escapes or white space")
	}
	return nil
}

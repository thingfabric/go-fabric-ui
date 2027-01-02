// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The client of the node and controller routes, typed from contract/openapi.yaml
// (schema.gen.ts). It is the TypeScript half of the contract: the tests in
// client.test.ts read the same golden fixtures as the Go handler tests.
// Mirrors the matter* functions of openccu-loom
// assets/ui/src/lib/api/client.ts:1806-1875 at b40b289a, on the node routes.
import type { components } from "./schema.gen";
import { parseJson, stringifyJson } from "./json";
import { fetchEventSource, type EventSourceFactory, type EventSourceLike } from "./stream";

type S = components["schemas"];
export type Problem = S["Problem"];
export type Status = S["Status"];
export type Warning = S["Warning"];
export type Counter = S["Counter"];
export type HostSecret = S["HostSecret"];
export type Fabric = S["Fabric"];
export type FabricList = S["FabricList"];
export type Pairing = S["Pairing"];
export type Window = S["Window"];
export type Endpoint = S["Endpoint"];
export type EndpointList = S["EndpointList"];
export type Cluster = S["Cluster"];
export type Session = S["Session"];
export type Occupancy = S["Occupancy"];
export type SessionList = S["SessionList"];
export type TopologyGraph = S["TopologyGraph"];
export type TopologyNode = S["TopologyNode"];
export type TopologyEdge = S["TopologyEdge"];
export type TopologyRef = S["TopologyRef"];
export type TopologyDetail = S["TopologyDetail"];
export type Mdns = S["Mdns"];
export type MdnsService = S["MdnsService"];
export type MdnsFinding = S["MdnsFinding"];
export type Compatibility = S["Compatibility"];
export type Ecosystem = S["Ecosystem"];
export type CompatFinding = S["CompatFinding"];
export type DiagnosticEvent = S["DiagnosticEvent"];
export type DiagnosticEventList = S["DiagnosticEventList"];
export type ExposureSchema = S["ExposureSchema"];
export type Column = S["Column"];
export type Filter = S["Filter"];
export type Item = S["Item"];
export type ItemList = S["ItemList"];
export type Verdict = S["Verdict"];
export type VerdictState = Verdict["state"];
export type Update = S["Update"];
export type Applied = S["Applied"];
export type FabricEvent = S["FabricEvent"];
export type WindowEvent = S["WindowEvent"];
export type ExposureEvent = S["ExposureEvent"];
export type SurfaceChangedEvent = S["SurfaceChangedEvent"];
export type SessionEvent = S["SessionEvent"];
export type SurfaceReport = S["SurfaceReport"];
export type SurfaceEndpoint = S["SurfaceEndpoint"];
export type SurfaceCluster = S["SurfaceCluster"];
export type SurfaceDecision = S["SurfaceDecision"];
export type SurfaceElement = S["SurfaceElement"];
export type SurfaceChange = S["SurfaceChange"];
export type SurfaceElementChange = S["SurfaceElementChange"];
export type SurfaceLevelOrigin = S["SurfaceLevelOrigin"];
export type SurfaceReason = S["SurfaceReason"];
export type SurfaceState = S["SurfaceState"];

// The controller family (contract 0.2.0).
export type ControllerStatus = S["ControllerStatus"];
export type ControllerCapabilities = S["ControllerCapabilities"];
export type ConnectionState = S["ConnectionState"];
export type ControllerNodeSummary = S["ControllerNodeSummary"];
export type ControllerNodeList = S["ControllerNodeList"];
export type ControllerNodeDetail = S["ControllerNodeDetail"];
export type NodeRecord = S["NodeRecord"];
export type NodeProperties = S["NodeProperties"];
export type NodeEndpoint = S["NodeEndpoint"];
export type NodeCluster = S["NodeCluster"];
export type NodeDeviceType = S["NodeDeviceType"];
// The inventory (contract 0.4.0).
export type EndpointDetail = S["EndpointDetail"];
export type EndpointDeviceType = S["EndpointDeviceType"];
export type SemanticTag = S["SemanticTag"];
export type EndpointLabel = S["EndpointLabel"];
export type ConformanceVerdict = S["ConformanceVerdict"];
export type ConformanceViolation = S["ConformanceViolation"];
export type ClusterDetail = S["ClusterDetail"];
export type ClusterFeature = S["ClusterFeature"];
export type ClusterAttribute = S["ClusterAttribute"];
export type ClusterElement = S["ClusterElement"];
// The events of both families and the node's endpoint detail (contract 0.4.1).
export type EventRecord = S["EventRecord"];
export type EventRecordList = S["EventRecordList"];
export type AttributeChangedEvent = S["AttributeChangedEvent"];
/**
 * What an event route selects: the lowest event number (inclusive) and how
 * many of the newest. A string since (an EventRecord's number_str) is sent
 * as since_str, exact beyond 2^53 (0.10.0).
 */
export type EventWindow = { since?: number | string; limit?: number };
export type NodeWindow = S["NodeWindow"];
export type AttributePath = S["AttributePath"];
export type AttributeValue = S["AttributeValue"];
export type AttributeValueList = S["AttributeValueList"];
export type WriteRequest = S["WriteRequest"];
export type WriteResult = S["WriteResult"];
export type InvokeRequest = S["InvokeRequest"];
export type InvokeResult = S["InvokeResult"];
// The data model of a cluster (contract 0.29.0).
export type ClusterModel = S["ClusterModel"];
export type ModelAttribute = S["ModelAttribute"];
export type ModelCommand = S["ModelCommand"];
export type ModelField = S["ModelField"];
export type ModelValue = S["ModelValue"];
export type ModelStruct = S["ModelStruct"];
export type ModelPrivilege = S["ModelPrivilege"];
export type ModelEnumValue = S["ModelEnumValue"];
export type ModelBitmapMember = S["ModelBitmapMember"];
export type AclEntry = S["AclEntry"];
/** An entry as PUT /controller/nodes/{id}/acl takes it (0.10.0): no `unknown`. */
export type AclEntryList = S["AclEntryList"];
export type AclEntryWrite = S["AclEntryWrite"];
export type AclTarget = S["AclTarget"];
export type BindingTarget = S["BindingTarget"];
export type EndpointBindings = S["EndpointBindings"];
export type BindingList = S["BindingList"];
export type IcdState = S["IcdState"];
export type NodeFabric = S["NodeFabric"];
export type NodeFabricList = S["NodeFabricList"];
export type CommissionRequest = S["CommissionRequest"];
export type Discovered = S["Discovered"];
export type DiscoveredList = S["DiscoveredList"];
export type Credential = S["Credential"];
export type CredentialList = S["CredentialList"];
export type CredentialRequest = S["CredentialRequest"];
// What a Thread dataset says about its network, and the answer to storing one (contract 0.28.0).
export type ThreadDatasetIdentity = S["ThreadDatasetIdentity"];
export type CredentialStored = S["CredentialStored"];
// The links (contract 0.28.0).
export type ClientCluster = S["ClientCluster"];
export type Link = S["Link"];
export type LinkCluster = S["LinkCluster"];
export type LinkState = S["LinkState"];
export type LinkGrant = S["LinkGrant"];
export type LinkEnd = S["LinkEnd"];
export type LinkUnread = S["LinkUnread"];
export type LinkList = S["LinkList"];
export type LinkEndpoint = S["LinkEndpoint"];
export type LinkEndpointList = S["LinkEndpointList"];
export type LinkDelivery = S["LinkDelivery"];
export type LinkTarget = S["LinkTarget"];
export type LinkGrantTarget = S["LinkGrantTarget"];
export type LinkPlanRequest = S["LinkPlanRequest"];
export type LinkRequest = S["LinkRequest"];
export type LinkRemovalRequest = S["LinkRemovalRequest"];
export type LinkChange = S["LinkChange"];
export type LinkWarning = S["LinkWarning"];
export type LinkPlan = S["LinkPlan"];
export type LinkResult = S["LinkResult"];
export type LinkOutcome = S["LinkOutcome"];
export type LinkGrantOutcome = S["LinkGrantOutcome"];
export type LinkCheckRequest = S["LinkCheckRequest"];
export type LinkCheck = S["LinkCheck"];
export type LinkProgress = S["LinkProgress"];
export type LinkOperation = S["LinkOperation"];
export type LinkOperationEnd = S["LinkOperationEnd"];
export type LinkOperationList = S["LinkOperationList"];
// The commissionings the server runs apart from their request (contract 0.31.0).
export type CommissioningOperation = S["CommissioningOperation"];
export type CommissioningOperationList = S["CommissioningOperationList"];
// The requests the server holds for a sleeping device (contract 0.31.0).
export type WakeOperation = components["schemas"]["WakeOperation"];
export type WakeOperationList = components["schemas"]["WakeOperationList"];
export type UpdateFailure = S["UpdateFailure"];
export type PendingUpdate = S["PendingUpdate"];
export type UpdateQueue = S["UpdateQueue"];
export type UpdateConsentRequest = S["UpdateConsentRequest"];
export type AvailableUpdate = S["AvailableUpdate"];
export type AvailableUpdateList = S["AvailableUpdateList"];
export type UpdateCheckError = S["UpdateCheckError"];
// An update the controller found and keeps per node (contract 0.21.0).
export type FoundUpdate = S["FoundUpdate"];
// The OTA provider's stored images (contract 0.19.0).
export type StoredImage = S["StoredImage"];
export type StoredImageList = S["StoredImageList"];
export type ControllerEvent = S["ControllerEvent"];
// The controller's diagnostics (contract 0.9.0).
export type ControllerDiagnostics = S["ControllerDiagnostics"];
export type ControllerPeer = S["ControllerPeer"];
export type ControllerMdns = S["ControllerMdns"];
// The onboarding inventory (contract 0.13.0). Its codes are secrets.
export type OnboardingInventory = S["OnboardingInventory"];
export type OnboardingInventoryEntry = S["OnboardingInventoryEntry"];
export type OnboardingSource = S["OnboardingSource"];
export type OnboardingChecks = S["OnboardingChecks"];
// Operation, the node selector, ping and the stream's health and trace events (contract 0.5.0).
export type NodeSummary = S["NodeSummary"];
export type NodeSummaryList = S["NodeSummaryList"];
export type LogLevelName = S["LogLevel"]["level"];
export type LogLevel = S["LogLevel"];
export type LogRecord = S["LogRecord"];
export type LogRecordList = S["LogRecordList"];
export type OperationInfo = S["OperationInfo"];
export type PingResult = S["PingResult"];
export type PingAddress = S["PingAddress"];
export type HealthSampleEvent = S["HealthSampleEvent"];
// The node registry (contract 0.6.0).
export type NodesChangedEvent = S["NodesChangedEvent"];
export type NodeConfig = S["NodeConfig"];
// Completeness against go-fabric v0.18.0 (contract 0.7.0).
export type SessionParameters = S["SessionParameters"];
export type TermsAcknowledgement = S["TermsAcknowledgement"];
export type PairingStep = S["PairingStep"];
// The commissioning's BLE decision (contract 0.7.1).
export type BLEDecision = S["BLEDecision"];
// The diagnostic reports of both families (contract 0.24.0).
export type DiagnosticReportSummary = S["DiagnosticReportSummary"];
export type DiagnosticReportList = S["DiagnosticReportList"];
export type DiagnoseRequest = S["DiagnoseRequest"];
export type DiagnoseKind = DiagnoseRequest["kind"];
export type DiagnosticReport = S["DiagnosticReport"];
export type ReportDiagnosis = S["ReportDiagnosis"];
export type ReportHint = S["ReportHint"];
export type ReportStep = S["ReportStep"];
export type ReportFinding = S["ReportFinding"];
export type ReportFabric = S["ReportFabric"];
export type ReportSection = S["ReportSection"];
/** public (the default) replaces every identifier; full keeps them, for the user's own download. */
export type ReportVariant = "public" | "full";
export type ReportFormat = "json" | "markdown";
/** What GET /node/diagnostic-reports narrows by. */
export type NodeReportFilter = { kind?: string; fabric_index?: number; endpoint?: number };
/** What GET /controller/diagnostic-reports narrows by: node is a node id in hex. */
export type ControllerReportFilter = { kind?: string; node?: string };
/** A report as a file: its text, its media type and the file name the server gave it. */
export type ReportFile = { text: string; type: string; filename: string };
/** What GET /operation/log selects: the lowest sequence number (inclusive) and how many of the newest. */
export type LogWindow = { since?: number; limit?: number };
/** What GET /controller/discovery selects by. */
export type DiscoverFilter = { filter?: "any" | "long_discriminator" | "short_discriminator" | "vendor" | "device_type"; value?: number; timeout?: number };

/** The header the admin token travels in (token mode, the host's admin secret too); sent on every request to a same-origin base. */
export const TOKEN_HEADER = "X-Fabric-UI-Token";

/**
 * Why the page must ask for the host's admin secret (0.18.0): "required"
 * when no secret was sent, "rejected" when the one sent was refused,
 * "throttled" when the server answered 429 too_many_attempts to it (too
 * many wrong ones from this address). The client has dropped a secret
 * it sent.
 */
export type AdminSecretNeed = "required" | "rejected" | "throttled";

/** The header the client sends on every request, the streams included, with REQUEST_HEADER_VALUE (0.10.0). */
export const REQUEST_HEADER = "X-Fabric-UI";

/** The value of REQUEST_HEADER. */
export const REQUEST_HEADER_VALUE = "1";

/** The 403 problem codes: the request lacks admin rights, or the server refuses its host or origin (0.10.0). */
export const DENIED_CODES = ["forbidden", "host_not_allowed", "origin_not_allowed"] as const;
export type DeniedCode = (typeof DENIED_CODES)[number];

/**
 * The 403 problem code of e, when e is a refusal (a 403 ApiError);
 * "forbidden" for a 403 without a known code. Undefined for anything else.
 */
export function deniedCode(e: unknown): DeniedCode | undefined {
  if (!(e instanceof ApiError) || e.status !== 403) return undefined;
  const c = e.problem?.code;
  return (DENIED_CODES as readonly string[]).includes(c ?? "") ? (c as DeniedCode) : "forbidden";
}

/** The confirmation POST /node/maintenance/factory-reset requires. */
export const FACTORY_RESET_CONFIRMATION = "remove-all-fabrics";

/** The confirmation POST /node/maintenance/erase requires (0.7.0). */
export const ERASE_CONFIRMATION = "erase-node";

/** The confirmation POST /controller/nodes/{id}/forget takes for a device that is not told (0.31.0). */
export const FORGET_CONFIRMATION = "forget-without-device";

/** The contract's NodeKey pattern (a node of GET /nodes). */
export const NODE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** The passcodes a device may not use (CommissionRequest.passcode, 0.10.0): the server answers them 400. */
export const INVALID_PASSCODES: readonly number[] = [
  11111111, 22222222, 33333333, 44444444, 55555555, 66666666, 77777777, 88888888, 12345678, 87654321,
];

/** Whether pin is a passcode the commissioning takes: 1 to 99999998 and none of INVALID_PASSCODES. */
export function isValidPasscode(pin: number): boolean {
  return Number.isInteger(pin) && pin >= 1 && pin <= 99999998 && !INVALID_PASSCODES.includes(pin);
}

/** The longest fabric label in bytes of UTF-8 (FabricLabelRequest.label, 0.10.0). */
export const FABRIC_LABEL_MAX_BYTES = 32;

/** The length of s in bytes of UTF-8. */
export function utf8Length(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** A controller node id as the routes take it (the contract's NodeID): 1 to 16 hex digits, case and leading zeros free. */
export const NODE_ID_PATTERN = /^[0-9A-Fa-f]{1,16}$/;

/** A report id as the routes take it (the contract's ReportID). */
export const REPORT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The highest endpoint number a path takes (the contract's EndpointNumber); 65535 is no endpoint. */
export const ENDPOINT_MAX = 65534;

/** A failed call: the status and, when the server sent one, its problem. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem?: Problem;
  constructor(status: number, message: string, problem?: Problem) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }
}

/** What a request asks for, which decides how long the client waits for its answer. */
export type RequestKind =
  | "status"
  | "list"
  | "device_read"
  | "interview"
  | "short_write"
  | "device_write"
  | "long_write"
  | "discovery"
  | "commission"
  | "link_operation"
  | "link_plan"
  | "link_check"
  | "topology"
  | "diagnosis"
  | "ping"
  | "update_check"
  | "wake";

/** How long the client waits for an answer, in ms. The wait a request itself asks of the server comes on top (Call.extra). */
const LIMITS: Record<RequestKind, number> = {
  status: 15_000,
  list: 30_000,
  device_read: 120_000,
  interview: 300_000,
  short_write: 30_000,
  device_write: 120_000,
  long_write: 150_000,
  discovery: 15_000,
  commission: 150_000,
  link_operation: 150_000,
  link_plan: 45_000,
  link_check: 75_000,
  topology: 45_000,
  diagnosis: 30_000,
  ping: 15_000,
  update_check: 30_000,
  // 900 s for the device's check-in, 120 s for the request then, and the way.
  wake: 1_050_000,
};

/**
 * The kinds the server works on for longer than the page waits: at the limit
 * the waiting ends, and the request here, past the server's own bound, in ms.
 * A server before 0.31.0 ends the work with the request.
 */
const HELD: Partial<Record<RequestKind, number>> = { update_check: 930_000 };

/** The longest a timer runs; it ends anything longer at once. */
const TIMER_MAX_MS = 2 ** 31 - 1;

/** The kinds whose request may have changed something. */
const WRITES: readonly RequestKind[] = ["short_write", "device_write", "long_write", "commission", "link_operation", "wake"];

// What the server waits where the request names no time, in seconds: the
// longest search (DiscoverFilter.timeout), a commissioning's search and
// steps, a link operation's sleeping node (LinkRequest.wait_seconds).
const DISCOVERY_SECONDS = 60;
const COMMISSION_SECONDS = 780;
const LINK_WAIT_SECONDS = 120;
/** What an interview takes beyond any other request once its device is awake: 300 s in place of 120 s (docs/contract.md). */
const WAKE_INTERVIEW_SECONDS = 180;

export interface ClientOptions {
  /**
   * How long the client waits for an answer, in ms by kind, in place of its
   * own limits (ui/README.md); the time a request itself gives the server
   * (wait_seconds, timeout) comes on top. false waits for ever.
   */
  limits?: Partial<Record<RequestKind, number>> | false;
}

/**
 * A request without an answer: its limit ran out, the network failed, or the
 * caller's signal ended it. Whether a write was done is not known then: read
 * again, never repeat it unasked.
 */
export class NoAnswerError extends Error {
  readonly reason: "limit" | "network" | "aborted";
  readonly kind: RequestKind;
  readonly method: string;
  readonly path: string;
  /** Whether the request may have changed something. */
  readonly write: boolean;
  /** limit, where the request stays open so that the server's work goes on (update_check): settles when it is over. The caller's signal still ends it. */
  readonly rest?: Promise<void>;
  constructor(
    reason: NoAnswerError["reason"],
    req: { kind: RequestKind; method: string; path: string; write: boolean },
    options?: ErrorOptions & { rest?: Promise<void> },
  ) {
    super(`${req.method} ${req.path}: no answer (${reason})`, options);
    this.name = "NoAnswerError";
    this.reason = reason;
    this.kind = req.kind;
    this.method = req.method;
    this.path = req.path;
    this.write = req.write;
    this.rest = options?.rest;
  }
}

/** Whether err says that a request got no answer. */
export function isNoAnswer(err: unknown): err is NoAnswerError {
  return err instanceof NoAnswerError;
}

/** Whether err is a 409 `conflict`: the server or the node refused what the state there does not allow. */
export function isConflict(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.problem?.code === "conflict";
}

export interface FabricClient {
  /** The base URL the routes are relative to (the mount prefix). */
  readonly baseUrl: string;
  /**
   * Sets the admin token sent on every request to a same-origin base;
   * status() and controllerStatus() set it from csrf_token, and repeat
   * their request once when the answer's token is not the one they sent.
   */
  setToken(token: string | undefined): void;
  /**
   * The admin token the client sends now, shared by every node's client
   * (0.11.0); undefined without one. A store compares a status's token
   * with it to tell whether a stream was opened with that token.
   */
  currentToken?(): string | undefined;
  /**
   * Calls fn whenever the server takes the host's admin secret (a status
   * with admin_secret, 0.18.0) and the request lacked it or carried a
   * wrong one: a status answering admin false, or a 403 forbidden to a
   * request or stream. A refused secret is dropped first, so setToken
   * with the user's next entry is what the client sends next. Returns the
   * unsubscribe.
   */
  onAdminSecret?(fn: (need: AdminSecretNeed) => void): () => void;
  /**
   * The event source the client's streams open with (0.10.0): fetch with
   * the client's request headers, as every other request (fetchEventSource);
   * the token only to a URL of the page's origin. A 403 forbidden to an
   * open that carried the token reloads the token and reopens once; a
   * second refusal ends the source as any other. Pass it to
   * subscribeStream, subscribeControllerStream and subscribeLogStream.
   */
  readonly openStream: EventSourceFactory;
  /** Answers a stream_check (0.31.0; StreamOptions.onCheck). Never rejects and never repeats: the next check asks again. */
  streamAlive(id: string): Promise<void>;
  /** The same client (token, limits, node); its requests end with the signal, as NoAnswerError "aborted", and with those it had. */
  withSignal(signal: AbortSignal): FabricClient;
  /** Calls fn with the go-fabric-ui version every status names (ui_version, 0.31.0), null when it names none. Returns the unsubscribe. */
  onServerVersion?(fn: (version: string | null) => void): () => void;
  status(): Promise<Status>;
  fabrics(): Promise<FabricList>;
  removeFabric(fabricIndex: number): Promise<void>;
  pairing(): Promise<Pairing>;
  openWindow(durationSeconds: number): Promise<Window>;
  closeWindow(): Promise<void>;
  endpoints(): Promise<EndpointList>;
  /** One endpoint the node serves, with its attribute values, names and surface decisions (the root and the Aggregator too). */
  nodeEndpointDetail(endpoint: number): Promise<EndpointDetail>;
  /** The events the node's event log holds for one endpoint, oldest first. */
  nodeEndpointEvents(endpoint: number, window?: EventWindow): Promise<EventRecordList>;
  /** The node's surface report, in go-fabric's encoding of surface.Report. */
  surface(): Promise<SurfaceReport>;
  sessions(): Promise<SessionList>;
  /** The node as a graph: its bridge, its fabrics and the sessions on them. */
  topology(): Promise<TopologyGraph>;
  mdns(): Promise<Mdns>;
  /** Asks the node to announce its DNS-SD records now (admin; 0.7.0). */
  reannounce(): Promise<void>;
  compatibility(): Promise<Compatibility>;
  events(): Promise<DiagnosticEventList>;
  exposureSchema(): Promise<ExposureSchema>;
  exposure(): Promise<ItemList>;
  /** Applies the updates; 0 for an empty batch (204). */
  applyExposure(items: Update[]): Promise<number>;
  /** Applies the updates and answers what the server did: reassembled false is stored but not in effect (0.10.0); { applied: 0 } for an empty batch. */
  applyExposureResult(items: Update[]): Promise<Applied>;
  previewExposure(items: Update[]): Promise<ItemList>;
  reassemble(): Promise<void>;
  factoryReset(): Promise<void>;
  /** Erases the node — its fabrics, store and endpoint records — and ends it (admin; 0.7.0): 501 when the host wires no erase. */
  erase(): Promise<void>;
  /** The node's kept diagnostic reports, newest first (admin; 0.24.0); 501 when the node keeps none. */
  diagnosticReports(filter?: NodeReportFilter): Promise<DiagnosticReportList>;
  /** One report as JSON; the public variant unless full is asked for. */
  diagnosticReport(id: string, variant?: ReportVariant): Promise<DiagnosticReport>;
  /** One report as the file the server names: Markdown or JSON, public or full. */
  diagnosticReportFile(id: string, variant: ReportVariant, format: ReportFormat): Promise<ReportFile>;
  /** Runs a diagnosis now and answers its report in full (admin; 0.24.0). */
  diagnose(req: DiagnoseRequest): Promise<DiagnosticReport>;
  /** The URL of the event stream. */
  streamUrl(): string;
  /**
   * The same client with the node routes on the node `key` lists
   * (/nodes/{key}/…); without a key, on the default node (/node/…). The
   * admin token is shared.
   */
  forNode(key?: string): FabricClient;
  /** The key of the node the node routes address; undefined for the default node. */
  readonly nodeKey: string | undefined;
  /** The device nodes the host serves, the default first (0.5.0). */
  nodes(): Promise<NodeSummaryList>;
  /** Creates a node in the host's node registry (admin; 0.6.0): 409 node_limit when the host serves no further node. */
  createNode(label: string): Promise<NodeSummary>;
  /** Renames a managed node (admin; 0.6.0): 409 node_is_default for the default node. */
  renameNode(key: string, label: string): Promise<void>;
  /** Deletes a managed node with its fabrics, store and selection (admin; 0.6.0): 409 node_is_default for the default node. */
  deleteNode(key: string): Promise<void>;

  // Operation (0.5.0): 503 when the host attached no operations port.
  operationInfo(): Promise<OperationInfo>;
  logLevel(): Promise<LogLevel>;
  setLogLevel(level: LogLevelName): Promise<LogLevel>;
  /** The log ring's records, oldest first. */
  logRecords(window?: LogWindow): Promise<LogRecordList>;
  /** The URL of the log stream (log_record events). */
  logStreamUrl(): string;

  // The controller family. Every node id is the 16-digit hex of node_id_hex.
  /** The controller's status; it sets the admin token from csrf_token, as status() does. 404 when the host serves no controller. */
  controllerStatus(): Promise<ControllerStatus>;
  controllerNodes(): Promise<ControllerNodeList>;
  controllerNode(id: string): Promise<ControllerNodeDetail>;
  /** One endpoint of the node from the controller's image: its structure, no values; nothing is read from the node. */
  controllerEndpointDetail(id: string, endpoint: number): Promise<EndpointDetail>;
  /** One cluster of an endpoint with the values the controller's image holds; nothing is read from the node. */
  controllerClusterDetail(id: string, endpoint: number, clusterHex: string): Promise<ClusterDetail>;
  /**
   * What the data model says about a cluster in the Matter version a node states (its `properties.specification_version`,
   * 0.30.0; the oldest without one); 404 for one no definition describes (0.29.0).
   */
  clusterModel(clusterHex: string, specificationVersion?: number): Promise<ClusterModel>;
  /** The events the controller received from the node, oldest first; nothing is read from the node. */
  controllerNodeEvents(id: string, window?: EventWindow): Promise<EventRecordList>;
  // wakeOperation, here and below (capabilities.wake_operations, 0.31.0): an
  // id the caller draws. The server then waits up to 15 minutes for a
  // sleeping device, as an operation that goes on without the request, and
  // answers at its end. Without it a request to a sleeping device is refused
  // at once (`node_asleep`). FabricUI.wake does all of it for a page.
  decommissionNode(id: string, wakeOperation?: string): Promise<void>;
  /**
   * Drops a node whose decommissioning was interrupted, without reaching its
   * device; 409 for any other (0.27.0). withoutDevice: the user confirmed it
   * for any node (capabilities.local_removal, 0.31.0).
   */
  forgetNode(id: string, opts?: { withoutDevice?: boolean }): Promise<void>;
  /** Take an interrupted decommissioning back; 409 without one (0.27.0). */
  keepNode(id: string): Promise<void>;
  interviewNode(id: string, wakeOperation?: string): Promise<void>;
  /** Whether the node answers a Matter read of DataModelRevision, and how fast (admin; 0.5.0). */
  pingNode(id: string): Promise<PingResult>;
  enableNode(id: string): Promise<void>;
  disableNode(id: string): Promise<void>;
  setNodeAutoSubscribe(id: string, enabled: boolean): Promise<void>;
  openNodeWindow(id: string, timeoutSeconds?: number, wakeOperation?: string): Promise<NodeWindow>;
  closeNodeWindow(id: string, wakeOperation?: string): Promise<void>;
  /** The values as JSON; an integer beyond 2^53 in them is kept as its source text (json.ts), not rounded. */
  readAttributes(id: string, paths: AttributePath[], fabricFiltered?: boolean): Promise<AttributeValueList>;
  /** The value is written as given: a kept integer or a jsonText verbatim; a JS number beyond 2^53 is refused (RangeError). */
  writeAttribute(id: string, req: WriteRequest, wakeOperation?: string): Promise<WriteResult>;
  /** The payload as writeAttribute's value; the response's integers as readAttributes'. */
  invokeCommand(id: string, req: InvokeRequest, wakeOperation?: string): Promise<InvokeResult>;
  nodeAcl(id: string): Promise<AclEntryList>;
  /**
   * Replaces the list. With dataVersion, the data_version entries were read
   * at, only while the node still has it (0.30.0): else 409 `conflict`.
   */
  setNodeAcl(id: string, entries: AclEntryWrite[], dataVersion?: number, wakeOperation?: string): Promise<WriteResult>;
  nodeBindings(id: string): Promise<BindingList>;
  /** Replaces the endpoint's list; dataVersion as in setNodeAcl, the endpoint's own. */
  setNodeBindings(id: string, endpoint: number, bindings: BindingTarget[], dataVersion?: number, wakeOperation?: string): Promise<WriteResult>;
  nodeIcd(id: string): Promise<IcdState>;
  registerNodeIcd(id: string, allowMultiAdmin?: boolean): Promise<IcdState>;
  unregisterNodeIcd(id: string, force?: boolean, wakeOperation?: string): Promise<IcdState>;
  nodeFabrics(id: string): Promise<NodeFabricList>;
  removeNodeFabric(id: string, fabricIndex: number, wakeOperation?: string): Promise<void>;
  /**
   * Answers when the commissioning ends. On a server with
   * capabilities.commission_operations (0.31.0) it runs on without the
   * request: commissioningOperation then says where it stands.
   */
  commission(req: CommissionRequest): Promise<ControllerNodeDetail>;
  /** The commissionings that run and the last ones that ended, running ones first (0.31.0). */
  commissioningOperations(): Promise<CommissioningOperationList>;
  /** Where a commissioning stands, or how it ended, by its commissioning_id (0.31.0); 404 when that is not known. */
  commissioningOperation(commissioningId: string): Promise<CommissioningOperation>;
  /** Tells a running commissioning to end (0.31.0); 409 `conflict` once it cannot be taken back, 404 when none runs. */
  cancelCommissioning(commissioningId: string): Promise<void>;
  /** The requests that wait for a sleeping device and the last ones that ended, running ones first (admin; 0.31.0). */
  listWakeOperations(): Promise<WakeOperationList>;
  /** Where one stands, or how it ended; 404: it never came, or its end is not known any more — whether it was sent is then not known. */
  getWakeOperation(operation: string): Promise<WakeOperation>;
  /** Takes one back: answered, nothing was sent and nothing will be; 409 `conflict`: it was sent already. Asked again it answers the same. */
  cancelWakeOperation(operation: string): Promise<void>;
  discover(filter?: DiscoverFilter): Promise<DiscoveredList>;
  credentials(): Promise<CredentialList>;
  /** Stores a credential; for a Thread dataset the answer may carry the host's warning about it (0.28.0). */
  setCredential(req: CredentialRequest): Promise<CredentialStored | undefined>;
  removeCredential(kind: Credential["kind"], id: string): Promise<void>;
  /** Every link, the grants no link needs, and what could not be looked at (admin; 0.28.0); 501 when capabilities.links is not true. */
  links(): Promise<LinkList>;
  /** Every endpoint of every node, as a possible source or target of a link (0.28.0). */
  linkEndpoints(): Promise<LinkEndpointList>;
  /** What creating the links would write; writes nothing (0.28.0). */
  planLinks(req: LinkPlanRequest): Promise<LinkPlan>;
  /**
   * Writes the links of a plan the user saw (0.28.0). Answers when the
   * operation ends, which may be after the press of a button on a sleeping
   * switch; it runs on when the request is lost, and the stream's last
   * link_progress carries the same answer. A failure's problem says in
   * link_outcome what stands and which action follows.
   */
  createLinks(req: LinkRequest): Promise<LinkResult>;
  /** Removes links of one source and grants in one operation (0.28.0); answers as createLinks. */
  removeLinks(req: LinkRemovalRequest): Promise<LinkResult>;
  /** The link operations that run and the last ones that ended, running ones first (0.31.0); 404 on a server before. */
  linkOperations(): Promise<LinkOperationList>;
  /** Ends a running createLinks or removeLinks by its operation id (0.28.0); 404 when none runs. */
  cancelLinkOperation(operation: string): Promise<void>;
  /** Where a createLinks or removeLinks stands, or how it ended, by its operation id (0.28.0); 404 when that is not known. */
  linkOperation(operation: string): Promise<LinkOperation>;
  /** Watches targets for a reaction while the user tries a link (0.28.0). */
  checkLinks(req: LinkCheckRequest): Promise<LinkCheck>;
  setFabricLabel(label: string): Promise<void>;
  updates(): Promise<UpdateQueue>;
  consentUpdate(req: UpdateConsentRequest): Promise<void>;
  /** Withdraws the consent to a node's update and cancels its transfer (capabilities.update_withdrawal, 0.31.0). */
  withdrawUpdateConsent(nodeIdHex: string, targetSoftwareVersion: number): Promise<void>;
  /** Searches updates for every node. NoAnswerError "limit" says that the check still runs; the stream's check_finished ends it. */
  checkUpdates(): Promise<AvailableUpdateList>;
  /** The OTA provider's stored images, read-only (admin, 0.19.0). 501 when the host serves none (capabilities.update_images false). */
  updateImages(): Promise<StoredImageList>;
  /** The controller's network as a graph; refresh re-reads the nodes' diagnostics first (admin). 501 when the host serves no graph. */
  controllerTopology(refresh?: boolean): Promise<TopologyGraph>;
  /** The controller's sessions and peers (0.9.0); 501 when the source serves no diagnostics. */
  controllerDiagnostics(): Promise<ControllerDiagnostics>;
  /** What keeps the controller's DNS-SD from working, errors first (0.9.0); 501 as above. */
  controllerMdns(): Promise<ControllerMdns>;
  /** The controller's diagnostic trace, newest first (0.9.0); 501 as above. */
  controllerEvents(): Promise<DiagnosticEventList>;
  /**
   * Every commissioned node with its kept onboarding code (admin; 0.13.0). The
   * codes are secrets: the answer is fetched with `cache: "no-store"` and
   * kept by the caller only while it shows it. 501 when the host does not
   * serve the inventory.
   */
  onboardingInventory(): Promise<OnboardingInventory>;
  /** Attaches the code printed on the device to the node (admin; 0.13.0); the node's entry back. */
  setOnboardingCode(id: string, code: string): Promise<OnboardingInventoryEntry>;
  /** Removes the node's stored code (admin; 0.13.0). */
  clearOnboardingCode(id: string): Promise<void>;
  /** The controller's kept diagnostic reports, newest first (admin; 0.24.0); 501 when it keeps none. */
  controllerDiagnosticReports(filter?: ControllerReportFilter): Promise<DiagnosticReportList>;
  /** One report as JSON; the public variant unless full is asked for. */
  controllerDiagnosticReport(id: string, variant?: ReportVariant): Promise<DiagnosticReport>;
  /** One report as the file the server names: Markdown or JSON, public or full. */
  controllerDiagnosticReportFile(id: string, variant: ReportVariant, format: ReportFormat): Promise<ReportFile>;
  /** Runs a diagnosis of the controller now and answers its report in full (admin; 0.24.0). */
  diagnoseController(req: DiagnoseRequest): Promise<DiagnosticReport>;
  /** The URL of the controller's event stream. */
  controllerStreamUrl(): string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * A client of the node routes under `baseUrl` (the mount prefix, e.g.
 * "./api/v1" for the bundle the Go module serves). `fetchImpl` is the
 * host's fetch — its authentication, its base path.
 */
export function createClient(baseUrl: string, fetchImpl: Fetch = (i, init) => fetch(i, init), opts: ClientOptions = {}): FabricClient {
  // Trailing slashes off without a regex: /\/+$/ is quadratic on many inner
  // slashes (CodeQL js/polynomial-redos).
  let end = baseUrl.length;
  while (end > 0 && baseUrl[end - 1] === "/") end--;
  const base = baseUrl.slice(0, end);
  // One token for every node's client: the handler issues one per process.
  // secret: the server takes the host's admin secret (a status said
  // admin_secret, 0.18.0); the token is then the user's entry, never one
  // a status hands out, and a refusal is not repaired by a reload.
  // gen moves with every setToken: an answer to a request from before it
  // says nothing about the token.
  const auth: { token?: string; secret?: boolean; gen: number } = { gen: 0 };
  const limitOf = (kind: RequestKind, extra = 0): number | null => {
    if (opts.limits === false) return null;
    const ms = (opts.limits?.[kind] ?? LIMITS[kind]) + extra * 1000;
    return ms <= TIMER_MAX_MS ? ms : null;
  };
  const secretListeners = new Set<(need: AdminSecretNeed) => void>();
  const versionListeners = new Set<(version: string | null) => void>();
  // The secret sent (or none) was refused: drop it unless a newer one is
  // already in place, and tell the listeners.
  function secretRefused(sent: string | undefined, throttled = false) {
    if (sent !== undefined && auth.token !== sent) return;
    auth.token = undefined;
    const need: AdminSecretNeed = throttled ? "throttled" : sent === undefined ? "required" : "rejected";
    for (const fn of [...secretListeners]) fn(need);
  }
  // The token goes only to a base of the page's own origin.
  const sameOrigin = isSameOrigin(base);
  // A browser that follows a redirect to another origin takes the token's
  // header and a 307's body along. In mode same-origin it fails such a
  // redirect instead.
  const modeOf = (own: boolean): { mode?: RequestMode } => (own ? { mode: "same-origin" } : {});

  // The headers of every request, the streams included; a stream's URL
  // is tested on its own.
  function requestHeaders(url?: string): Record<string, string> {
    const h: Record<string, string> = { [REQUEST_HEADER]: REQUEST_HEADER_VALUE };
    if (auth.token && (url === undefined ? sameOrigin : isSameOrigin(url))) h[TOKEN_HEADER] = auth.token;
    return h;
  }

  // A stream over fetch whose open is refused with 403 forbidden while it
  // carried the token: the token is reloaded once and the stream reopened
  // once. Any other end reaches the listeners as it is.
  const openStream: EventSourceFactory = (url) => {
    const listeners = new Map<string, ((ev: MessageEvent) => void)[]>();
    let closed = false;
    let retried = false;
    let src: EventSourceLike;
    const dispatch = (type: string, ev: MessageEvent) => {
      for (const fn of listeners.get(type) ?? []) fn(ev);
    };
    const forward = (s: EventSourceLike, type: string) => s.addEventListener(type, (ev) => src === s && dispatch(type, ev));
    const attach = () => {
      const headers = requestHeaders(url);
      const token = headers[TOKEN_HEADER];
      const s = fetchEventSource({ headers: () => headers, fetch: fetchImpl, ...modeOf(isSameOrigin(url)) })(url);
      src = s;
      s.addEventListener("error", (ev) => {
        if (src !== s || closed) return;
        if (auth.secret && ((s.status === 403 && s.problemCode === "forbidden") || (s.status === 429 && s.problemCode === "too_many_attempts"))) {
          secretRefused(token, s.status === 429);
          dispatch("error", ev);
          return;
        }
        if (s.status === 403 && s.problemCode === "forbidden" && token && !retried) {
          retried = true;
          void refreshToken(token).then((changed) => {
            if (closed || src !== s) return;
            if (changed) attach();
            else dispatch("error", ev);
          });
          return;
        }
        dispatch("error", ev);
      });
      for (const type of listeners.keys()) if (type !== "error") forward(s, type);
    };
    attach();
    return {
      heartbeats: true,
      addEventListener(type, fn) {
        const l = listeners.get(type);
        if (l) {
          l.push(fn);
          return;
        }
        listeners.set(type, [fn]);
        if (type !== "error") forward(src, type);
      },
      close() {
        closed = true;
        src.close();
      },
      get readyState() {
        return src.readyState;
      },
      get status() {
        return src.status;
      },
      get retryAfter() {
        return src.retryAfter;
      },
      get problemCode() {
        return src.problemCode;
      },
    };
  };

  // A status route: it carries the token, and the request that fetched it
  // without (or with a stale one) was answered as one without admin
  // rights; it is repeated once with the token. With the host's admin
  // secret (0.18.0) the status hands out no token: its admin says whether
  // the secret sent was right.
  async function statusWithToken<T extends { csrf_token?: string; admin?: boolean; admin_secret?: boolean; ui_version?: string }>(path: string, signals?: readonly AbortSignal[]): Promise<T> {
    const sent = requestHeaders()[TOKEN_HEADER];
    const { gen } = auth;
    const s = await request<T>("GET", path, { kind: "status", signals });
    for (const fn of [...versionListeners]) fn(s.ui_version ?? null);
    if (gen !== auth.gen) return s;
    auth.secret = s.admin_secret === true;
    if (auth.secret) {
      if (s.admin !== true) secretRefused(sent);
      return s;
    }
    if (!s.csrf_token || s.csrf_token === sent) return s;
    auth.token = s.csrf_token;
    return sameOrigin ? request<T>("GET", path, { kind: "status", signals }) : s;
  }

  // keep names the members whose integers beyond 2^53 are kept exact
  // (json.ts): the generic values of attributes, events and commands.
  // cache is the fetch's cache mode: "no-store" for an answer with secrets.
  // file asks for the answer as text with its media type and file name (a report's download, 0.24.0).
  // kind is a list for a GET and a short write for the rest, if not given; extra is the
  // time in seconds the request gives the server beside what its kind takes.
  type CallOpts = {
    body?: unknown;
    keep?: readonly string[];
    retried?: boolean;
    cache?: RequestCache;
    file?: boolean;
    kind?: RequestKind;
    extra?: number;
    signals?: readonly AbortSignal[];
  };

  // Sends a request and reads its answer, all of it: within the limit, until
  // one of the caller's signals, and also where a host's fetch ignores the signal it
  // is given.
  function exchange(method: string, path: string, init: RequestInit, opts: CallOpts): Promise<{ res: Response; text: string }> {
    const kind = opts.kind ?? (method === "GET" ? "list" : "short_write");
    const signals = opts.signals ?? [];
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort = () => {};
    let held: ReturnType<typeof setTimeout> | undefined;
    let over = () => {};
    const unbind = () => {
      for (const s of signals) s.removeEventListener("abort", onAbort);
    };
    return new Promise<{ res: Response; text: string }>((resolve, reject) => {
      const noAnswer = (reason: NoAnswerError["reason"], cause?: unknown, rest?: Promise<void>) =>
        reject(new NoAnswerError(reason, { kind, method, path, write: WRITES.includes(kind) }, { cause, rest }));
      const giveUp = (reason: NoAnswerError["reason"], cause?: unknown) => {
        noAnswer(reason, cause);
        ctrl.abort();
      };
      onAbort = () => giveUp("aborted");
      if (signals.some((s) => s.aborted)) return onAbort();
      for (const s of signals) s.addEventListener("abort", onAbort);
      const limit = limitOf(kind, opts.extra);
      const atLimit = () => {
        const more = (HELD[kind] ?? 0) - (limit ?? 0);
        if (more <= 0) return giveUp("limit");
        held = setTimeout(() => ctrl.abort(), more);
        noAnswer("limit", undefined, new Promise((resolve) => (over = resolve)));
      };
      if (limit !== null) timer = setTimeout(atLimit, limit);
      void (async () => {
        try {
          const res = await fetchImpl(base + path, { ...init, signal: ctrl.signal });
          resolve({ res, text: res.status === 204 ? "" : await res.text() });
        } catch (err) {
          giveUp("network", err);
        } finally {
          clearTimeout(held);
          unbind();
          over();
        }
      })();
    }).finally(() => {
      clearTimeout(timer);
      if (held === undefined) unbind();
    });
  }
  async function request<T>(method: string, path: string, opts: CallOpts = {}): Promise<T> {
    // A controller node id outside the contract's NodeID pattern (a dot
    // segment the browser resolves to another route among them) is
    // refused before anything is sent.
    const id = /^\/controller\/nodes\/([^/?]*)/.exec(path)?.[1];
    if (id !== undefined && !NODE_ID_PATTERN.test(id)) throw new RangeError(`not a controller node id: "${id}"`);
    // A node key in a path matches the contract's pattern, as forNode
    // checks it: renameNode and deleteNode take theirs directly, and a dot
    // segment would resolve to another route.
    const key = /^\/nodes\/([^/?]*)/.exec(path)?.[1];
    if (key !== undefined && !NODE_KEY_PATTERN.test(key)) throw new RangeError(`not a node key: "${key}"`);
    // An endpoint in a path is 0 to ENDPOINT_MAX, as the contract's EndpointNumber.
    const ep = /\/endpoints\/([^/?]*)/.exec(path)?.[1];
    if (ep !== undefined && !(/^\d{1,5}$/.test(ep) && Number(ep) <= ENDPOINT_MAX)) throw new RangeError(`not an endpoint number: "${ep}"`);
    const headers: Record<string, string> = { Accept: opts.file ? "text/markdown, application/json" : "application/json", ...requestHeaders() };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const token = headers[TOKEN_HEADER];
    // Serialised before the request: a rounded integer is refused unsent.
    const body = opts.body === undefined ? undefined : stringifyJson(opts.body);
    const { res, text } = await exchange(
      method,
      path,
      { method, headers, body, credentials: "same-origin", ...modeOf(sameOrigin), ...(opts.cache ? { cache: opts.cache } : {}) },
      opts,
    );
    if (res.status === 204) return undefined as T;
    if (opts.file && res.ok) {
      const type = res.headers.get("Content-Type") ?? "application/octet-stream";
      const filename = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "report";
      return { text, type, filename } as T;
    }
    // An answer that is not JSON (a proxy's error page) or is empty where
    // a body is due keeps its status: the callers test it (404, 503).
    let data: unknown;
    let parsed = text !== "";
    if (parsed) {
      try {
        data = parseJson(text, opts.keep);
      } catch {
        parsed = false;
      }
    }
    if (!res.ok) {
      const p = parsed && isProblem(data) ? data : undefined;
      // The handler draws a new token per process: after a restart the
      // page holds a stale one. Reload it once and repeat the call once.
      // The host's admin secret is the user's: a refusal asks for it again.
      if (auth.secret && res.status === 403 && p?.code === "forbidden") secretRefused(token);
      else if (auth.secret && res.status === 429 && p?.code === "too_many_attempts") secretRefused(token, true);
      else if (res.status === 403 && token && !opts.retried && p?.code === "forbidden" && (await refreshToken(token))) {
        return request<T>(method, path, { ...opts, retried: true });
      }
      throw new ApiError(res.status, p ? p.detail || p.title : `${method} ${path}: ${res.status}`, p);
    }
    if (!parsed) throw new ApiError(res.status, `${method} ${path}: ${res.status}, ${text ? "not JSON" : "no body"}`);
    return data as T;
  }

  // One reload of the token at a time, shared by the calls a restart
  // refused together. It answers whether the token changed.
  let refreshing: Promise<boolean> | null = null;
  function refreshToken(stale: string): Promise<boolean> {
    refreshing ??= (async () => {
      const { gen } = auth;
      // The token is the process's: the default node's status carries it,
      // or the controller's on a host without the node family. Its reads
      // are not repeated themselves: refused 403 forbidden as well, they
      // would wait on this very reload.
      for (const p of ["/node/status", "/controller/status"]) {
        try {
          const s = await request<{ csrf_token?: string }>("GET", p, { retried: true, kind: "status" });
          if (s.csrf_token && gen === auth.gen) auth.token = s.csrf_token;
          break;
        } catch {
          // the next source
        }
      }
      refreshing = null;
      return auth.token !== undefined && auth.token !== stale;
    })();
    return refreshing;
  }

  const clients = new Map<string, FabricClient>();
  const forNode = (key?: string): FabricClient => {
    const k = key || "";
    if (k && !NODE_KEY_PATTERN.test(k)) throw new RangeError(`not a node key: ${k}`);
    let c = clients.get(k);
    if (!c) {
      c = build(k || undefined);
      clients.set(k, c);
    }
    return c;
  };

  function build(nodeKey: string | undefined, signals: readonly AbortSignal[] = []): FabricClient {
    const call = <T>(method: string, path: string, opts: CallOpts = {}): Promise<T> => request<T>(method, path, { ...opts, signals });
    // np is the node routes' prefix: the default node's or the keyed node's.
    const np = nodeKey === undefined ? "/node" : `/nodes/${encodeURIComponent(nodeKey)}`;
    const applyExposureResult = async (items: Update[]): Promise<Applied> =>
      (await call<Applied | undefined>("PUT", np + "/exposure", { body: { items }, kind: "long_write" })) ?? { applied: 0 };
    const own: FabricClient = {
      baseUrl: base,
      nodeKey,
      forNode: signals.length > 0 ? (key) => signals.reduce((c, s) => c.withSignal(s), forNode(key)) : forNode,
      openStream,
      setToken(t) {
        auth.token = t || undefined;
        auth.gen++;
      },
      currentToken: () => auth.token,
      onAdminSecret(fn) {
        secretListeners.add(fn);
        return () => secretListeners.delete(fn);
      },
      onServerVersion(fn) {
        versionListeners.add(fn);
        return () => versionListeners.delete(fn);
      },
      // What a host put in a method's place stays.
      withSignal(s) {
        const view = build(nodeKey, [...signals, s]);
        for (const k of Object.keys(made) as (keyof FabricClient)[]) if (this[k] !== made[k]) Object.assign(view, { [k]: this[k] });
        return view;
      },
      // retried: no reload of the token, no second request.
      streamAlive: (id) => call<void>("POST", "/stream/alive", { body: { id } satisfies S["StreamCheck"], kind: "status", retried: true }).catch(() => undefined),
      status: () => statusWithToken<Status>(np + "/status", signals),
      fabrics: () => call("GET", np + "/fabrics"),
      removeFabric: (i) => call("DELETE", `${np}/fabrics/${encodeURIComponent(String(i))}`, { kind: "long_write" }),
      pairing: () => call("GET", np + "/pairing"),
      openWindow: (d) => call("POST", np + "/pairing/window", { body: { duration_seconds: d } }),
      closeWindow: () => call("POST", np + "/pairing/window/close"),
      endpoints: () => call("GET", np + "/endpoints"),
      nodeEndpointDetail: (endpoint) => call("GET", `${np}/endpoints/${endpoint}`, { keep: VALUE_KEYS }),
      nodeEndpointEvents: (endpoint, w) => call("GET", `${np}/endpoints/${endpoint}/events${eventQuery(w)}`, { keep: VALUE_KEYS }),
      surface: () => call("GET", np + "/surface"),
      sessions: () => call("GET", np + "/sessions"),
      topology: () => call("GET", np + "/topology"),
      mdns: () => call("GET", np + "/mdns"),
      reannounce: () => call("POST", np + "/mdns/reannounce"),
      compatibility: () => call("GET", np + "/compatibility"),
      events: () => call("GET", np + "/events"),
      exposureSchema: () => call("GET", np + "/exposure/schema"),
      exposure: () => call("GET", np + "/exposure"),
      applyExposureResult,
      async applyExposure(items) {
        return (await applyExposureResult(items)).applied;
      },
      previewExposure: (items) => call("POST", np + "/exposure/preview", { body: { items }, kind: "list" }),
      reassemble: () => call("POST", np + "/maintenance/reassemble", { kind: "long_write" }),
      factoryReset: () =>
        call("POST", np + "/maintenance/factory-reset", { body: { confirm: FACTORY_RESET_CONFIRMATION }, kind: "long_write" }),
      erase: () => call("POST", np + "/maintenance/erase", { body: { confirm: ERASE_CONFIRMATION }, kind: "long_write" }),
      diagnosticReports: (f = {}) => call("GET", np + "/diagnostic-reports" + reportQuery(f)),
      diagnosticReport: (id, variant) => call("GET", reportPath(np, id) + reportQuery({ variant })),
      diagnosticReportFile: (id, variant, format) => call("GET", reportPath(np, id) + reportQuery({ variant, format }), { file: true }),
      diagnose: (req) => call("POST", np + "/diagnostic-reports", { body: req, kind: "diagnosis" }),
      streamUrl: () => base + np + "/stream",
      nodes: () => call("GET", "/nodes"),
      createNode: (label) => call("POST", "/nodes", { body: { label }, kind: "long_write" }),
      renameNode: (key, label) => call("PUT", `/nodes/${encodeURIComponent(key)}/label`, { body: { label }, kind: "long_write" }),
      deleteNode: (key) => call("DELETE", `/nodes/${encodeURIComponent(key)}`, { kind: "long_write" }),
      operationInfo: () => call("GET", "/operation/info"),
      logLevel: () => call("GET", "/operation/log/level"),
      setLogLevel: (level) => call("PUT", "/operation/log/level", { body: { level } }),
      logRecords: (w) => call("GET", `/operation/log${eventQuery(w)}`),
      logStreamUrl: () => base + "/operation/log/stream",

      controllerStatus: () => statusWithToken<ControllerStatus>("/controller/status", signals),
      controllerNodes: () => call("GET", "/controller/nodes"),
      controllerNode: (id) => call("GET", node(id)),
      controllerEndpointDetail: (id, endpoint) => call("GET", `${node(id)}/endpoints/${endpoint}`, { keep: VALUE_KEYS }),
      clusterModel: (clusterHex, version) =>
        call("GET", `/controller/model/clusters/${encodeURIComponent(clusterHex)}${version === undefined ? "" : `?specification_version=${version}`}`),
      controllerClusterDetail: (id, endpoint, clusterHex) =>
        call("GET", `${node(id)}/endpoints/${endpoint}/clusters/${encodeURIComponent(clusterHex)}`, { keep: VALUE_KEYS }),
      controllerNodeEvents: (id, w) => call("GET", `${node(id)}/events${eventQuery(w)}`, { keep: VALUE_KEYS }),
      decommissionNode: (id, op) => call("DELETE", node(id) + wakeQuery(op), { kind: op ? "wake" : "long_write" }),
      forgetNode: (id, opts) =>
        call("POST", node(id) + "/forget", { body: opts?.withoutDevice ? ({ confirm: FORGET_CONFIRMATION } satisfies S["ForgetRequest"]) : undefined, kind: "long_write" }),
      keepNode: (id) => call("POST", node(id) + "/keep", { kind: "long_write" }),
      interviewNode: (id, op) => call("POST", node(id) + "/interview" + wakeQuery(op), op ? { kind: "wake", extra: WAKE_INTERVIEW_SECONDS } : { kind: "interview" }),
      pingNode: (id) => call("POST", node(id) + "/ping", { kind: "ping" }),
      enableNode: (id) => call("POST", node(id) + "/enable"),
      disableNode: (id) => call("POST", node(id) + "/disable"),
      setNodeAutoSubscribe: (id, enabled) => call("POST", node(id) + "/auto-subscribe", { body: { enabled } }),
      // A member that is undefined is not sent (stringifyJson).
      openNodeWindow: (id, timeoutSeconds, op) =>
        call("POST", node(id) + "/window" + wakeQuery(op), { body: { timeout_seconds: timeoutSeconds } satisfies S["NodeWindowRequest"], kind: op ? "wake" : "device_write" }),
      closeNodeWindow: (id, op) => call("POST", node(id) + "/window/close" + wakeQuery(op), { kind: op ? "wake" : "device_write" }),
      readAttributes: (id, paths, fabricFiltered) =>
        call("POST", node(id) + "/attributes", { body: { paths, fabric_filtered: fabricFiltered } satisfies S["ReadRequest"], keep: VALUE_KEYS, kind: "device_read" }),
      writeAttribute: (id, req, op) => call("PUT", node(id) + "/attributes" + wakeQuery(op), { body: req, kind: op ? "wake" : "device_write" }),
      invokeCommand: (id, req, op) => call("POST", node(id) + "/commands" + wakeQuery(op), { body: req, keep: VALUE_KEYS, kind: op ? "wake" : "device_write" }),
      nodeAcl: (id) => call("GET", node(id) + "/acl", { kind: "device_read" }),
      setNodeAcl: (id, entries, dataVersion, op) =>
        call("PUT", node(id) + "/acl" + wakeQuery(op), { body: { entries, data_version: dataVersion } satisfies S["AclWriteRequest"], kind: op ? "wake" : "device_write" }),
      nodeBindings: (id) => call("GET", node(id) + "/bindings", { kind: "device_read" }),
      setNodeBindings: (id, endpoint, bindings, dataVersion, op) =>
        call("PUT", node(id) + "/bindings" + wakeQuery(op), {
          body: { endpoint, bindings, data_version: dataVersion } satisfies S["EndpointBindingsWrite"],
          kind: op ? "wake" : "device_write",
        }),
      nodeIcd: (id) => call("GET", node(id) + "/icd", { kind: "device_read" }),
      registerNodeIcd: (id, allowMultiAdmin) =>
        call("POST", node(id) + "/icd/register", { body: { allow_multi_admin: allowMultiAdmin }, kind: "device_write" }),
      unregisterNodeIcd: (id, force, op) =>
        call("POST", node(id) + "/icd/unregister" + wakeQuery(op), { body: { force } satisfies S["IcdUnregisterRequest"], kind: op ? "wake" : "device_write" }),
      nodeFabrics: (id) => call("GET", node(id) + "/fabrics", { kind: "device_read" }),
      removeNodeFabric: (id, i, op) => call("DELETE", `${node(id)}/fabrics/${encodeURIComponent(String(i))}${wakeQuery(op)}`, { kind: op ? "wake" : "device_write" }),
      listWakeOperations: () => call("GET", "/controller/wake/operations", { kind: "status" }),
      getWakeOperation: (id) => call("GET", `/controller/wake/operations/${encodeURIComponent(id)}`, { kind: "status" }),
      cancelWakeOperation: (id) => call("DELETE", `/controller/wake/operations/${encodeURIComponent(id)}`, { kind: "status" }),
      commission: (req) => call("POST", "/controller/commission", { body: req, kind: "commission", extra: req.timeout_seconds ?? COMMISSION_SECONDS }),
      commissioningOperations: () => call("GET", "/controller/commission/operations"),
      commissioningOperation: (id) => call("GET", `/controller/commission/operations/${encodeURIComponent(id)}`),
      cancelCommissioning: (id) => call("DELETE", `/controller/commission/operations/${encodeURIComponent(id)}`),
      discover(f = {}) {
        const q = new URLSearchParams();
        if (f.filter) q.set("filter", f.filter);
        if (f.value !== undefined) q.set("value", String(f.value));
        if (f.timeout !== undefined) q.set("timeout", String(f.timeout));
        const qs = q.toString();
        return call("GET", "/controller/discovery" + (qs ? "?" + qs : ""), { kind: "discovery", extra: f.timeout ?? DISCOVERY_SECONDS });
      },
      credentials: () => call("GET", "/controller/credentials"),
      setCredential: (req) => call("PUT", "/controller/credentials", { body: req }),
      removeCredential: (kind, id) =>
        call("DELETE", `/controller/credentials?${new URLSearchParams({ kind, id }).toString()}`),
      links: () => call("GET", "/controller/links"),
      linkEndpoints: () => call("GET", "/controller/links/endpoints"),
      planLinks: (req) => call("POST", "/controller/links/plan", { body: req, kind: "link_plan" }),
      createLinks: (req) => call("POST", "/controller/links", { body: req, kind: "link_operation", extra: req.wait_seconds ?? LINK_WAIT_SECONDS }),
      removeLinks: (req) => call("POST", "/controller/links/remove", { body: req, kind: "link_operation", extra: req.wait_seconds ?? LINK_WAIT_SECONDS }),
      linkOperations: () => call("GET", "/controller/links/operations"),
      cancelLinkOperation: (operation) => call("DELETE", `/controller/links/operations/${encodeURIComponent(operation)}`),
      linkOperation: (operation) => call("GET", `/controller/links/operations/${encodeURIComponent(operation)}`),
      checkLinks: (req) => call("POST", "/controller/links/check", { body: req, kind: "link_check" }),
      setFabricLabel: (label) => call("PUT", "/controller/fabric/label", { body: { label } }),
      updates: () => call("GET", "/controller/updates"),
      consentUpdate: (req) => call("POST", "/controller/updates/consent", { body: req }),
      withdrawUpdateConsent: (id, version) =>
        call("POST", "/controller/updates/consent/withdraw", { body: { node_id_hex: id, target_software_version: version } satisfies S["UpdateConsentWithdrawal"] }),
      checkUpdates: () => call("POST", "/controller/updates/check", { kind: "update_check" }),
      updateImages: () => call("GET", "/controller/updates/images"),
      controllerTopology: (refresh) =>
        call("GET", "/controller/topology" + (refresh ? "?refresh=true" : ""), { kind: "topology" }),
      controllerDiagnostics: () => call("GET", "/controller/diagnostics"),
      controllerMdns: () => call("GET", "/controller/mdns"),
      controllerEvents: () => call("GET", "/controller/events"),
      onboardingInventory: () => call("GET", "/controller/inventory", { cache: "no-store" }),
      setOnboardingCode: (id, code) => call("PUT", node(id) + "/onboarding-code", { body: { code }, cache: "no-store" }),
      clearOnboardingCode: (id) => call("DELETE", node(id) + "/onboarding-code", { cache: "no-store" }),
      controllerDiagnosticReports: (f = {}) => call("GET", "/controller/diagnostic-reports" + reportQuery(f)),
      controllerDiagnosticReport: (id, variant) => call("GET", reportPath("/controller", id) + reportQuery({ variant })),
      controllerDiagnosticReportFile: (id, variant, format) =>
        call("GET", reportPath("/controller", id) + reportQuery({ variant, format }), { file: true }),
      diagnoseController: (req) => call("POST", "/controller/diagnostic-reports", { body: req, kind: "diagnosis" }),
      controllerStreamUrl: () => base + "/controller/stream",
    };
    const made = { ...own };
    return own;
  }

  return forNode();
}

/**
 * The members of the contract's generic values (AttributeValue.value,
 * ClusterAttribute.value, EventRecord.data, InvokeResult.response): their
 * integers beyond 2^53 are kept as source text, so a node or fabric id in
 * them stays exact (json.ts).
 */
const VALUE_KEYS = ["value", "data", "response"] as const;

/** The query of an event route; empty without since and limit. */
function eventQuery(w: EventWindow | LogWindow = {}): string {
  const q = new URLSearchParams();
  if (typeof w.since === "string") q.set("since_str", w.since);
  else if (w.since !== undefined) q.set("since", String(w.since));
  if (w.limit !== undefined) q.set("limit", String(w.limit));
  const qs = q.toString();
  return qs ? "?" + qs : "";
}

/**
 * Whether base addresses the page's own origin, decided as fetch resolves
 * it: against the document's base (a host page's <base href> may name
 * another origin), else the page's URL, the result's origin compared with
 * the page's. Without a page (no location) against a placeholder origin,
 * so only a base that stays on it — a path — does.
 */
function isSameOrigin(base: string): boolean {
  let here = typeof location !== "undefined" ? location.href : undefined;
  if (!here || here === "about:blank") here = "http://fabric-ui.invalid/";
  let resolveAt = here;
  if (typeof document !== "undefined" && document.querySelector?.("base[href]") && document.baseURI) resolveAt = document.baseURI;
  try {
    return new URL(base, resolveAt).origin === new URL(here).origin;
  } catch {
    return false;
  }
}

/** The path of a report under prefix; an id outside the contract's pattern is refused unsent. */
function reportPath(prefix: string, id: string): string {
  if (!REPORT_ID_PATTERN.test(id)) throw new RangeError(`not a report id: "${id}"`);
  return `${prefix}/diagnostic-reports/${id}`;
}

/** The query of a report route: its set members in the order given; empty without any. */
function reportQuery(q: Record<string, string | number | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
  const qs = p.toString();
  return qs ? "?" + qs : "";
}

/** The query that has a request wait for a sleeping device as an operation (0.31.0); empty without one. */
const wakeQuery = (operation?: string) => (operation ? `?wake_operation=${encodeURIComponent(operation)}` : "");

/** The path of a controller node. */
function node(id: string): string {
  return `/controller/nodes/${encodeURIComponent(id)}`;
}

/** A problem as the contract has it: code and title strings, detail a string when present. */
function isProblem(v: unknown): v is Problem {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return typeof p.code === "string" && typeof p.title === "string" && (p.detail === undefined || typeof p.detail === "string");
}

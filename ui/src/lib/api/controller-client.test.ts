// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// The controller family's half of the contract: every controller route of
// the client against the golden fixtures the Go handler tests check the
// server with.
import { describe, expect, it } from "vitest";
import { ApiError, createClient, REQUEST_HEADER, TOKEN_HEADER, type FabricClient } from "./client";
import { fixture, fixtureFetch } from "../../test/support";

type Call = (c: FabricClient, body: unknown) => Promise<unknown>;

const L = "0000000000000011";
const S = "0000000000000012";
// The bridge (contract 0.22.0).
const B = "0000000000000020";
const b = (x: unknown) => x as any;

const cases: [string, Call][] = [
  ["controller-status.200", (c) => c.controllerStatus()],
  // A host with a central (0.7.1).
  ["controller-status.200-ble", (c) => c.controllerStatus()],
  ["controller-nodes.200", (c) => c.controllerNodes()],
  ["controller-nodes.200-decommission-unfinished", (c) => c.controllerNodes()],
  ["controller-node.200", (c) => c.controllerNode(L)],
  ["controller-node.200-icd", (c) => c.controllerNode(S)],
  ["controller-node.200-bridge", (c) => c.controllerNode(B)],
  ["controller-node.400", (c) => c.controllerNode("xyz")],
  ["controller-node.404", (c) => c.controllerNode("00000000000000AA")],
  ["controller-node-endpoint.200", (c) => c.controllerEndpointDetail(L, 1)],
  ["controller-node-endpoint.200-bridged", (c) => c.controllerEndpointDetail(B, 2)],
  ["controller-node-endpoint.404", (c) => c.controllerEndpointDetail(L, 9)],
  ["controller-node-cluster.200", (c) => c.controllerClusterDetail(L, 1, "0x0006")],
  ["controller-node-cluster.404", (c) => c.controllerClusterDetail(L, 1, "0x0008")],
  ["controller-model-cluster.200", (c) => c.clusterModel("0x0003")],
  ["controller-model-cluster.404", (c) => c.clusterModel("0xFFF1FC00")],
  ["controller-node-events.200", (c) => c.controllerNodeEvents(L)],
  ["controller-node-ping.200", (c) => c.pingNode(L)],
  ["controller-node-ping.404", (c) => c.pingNode("00000000000000AA")],
  ["controller-node-ping.409", (c) => c.pingNode(L)],
  ["controller-node-ping.502", (c) => c.pingNode(L)],
  ["controller-node-decommission.204", (c) => c.decommissionNode(S)],
  ["controller-node-decommission.403", (c) => c.decommissionNode(S)],
  ["controller-node-forget.204", (c) => c.forgetNode(S)],
  ["controller-node-forget.409", (c) => c.forgetNode(S)],
  ["controller-node-keep.204", (c) => c.keepNode(S)],
  ["controller-node-keep.409", (c) => c.keepNode(S)],
  ["controller-node-interview.204", (c) => c.interviewNode(L)],
  ["controller-node-enable.204", (c) => c.enableNode(L)],
  ["controller-node-disable.204", (c) => c.disableNode(L)],
  ["controller-node-auto-subscribe.204", (c, x) => c.setNodeAutoSubscribe(L, b(x).enabled)],
  ["controller-node-window.200", (c, x) => c.openNodeWindow(L, b(x).timeout_seconds)],
  ["controller-node-window.400", (c, x) => c.openNodeWindow(L, b(x).timeout_seconds)],
  ["controller-node-window-close.204", (c) => c.closeNodeWindow(L)],
  ["controller-node-attributes.200", (c, x) => c.readAttributes(L, b(x).paths)],
  ["controller-node-attributes.400", (c, x) => c.readAttributes(L, b(x).paths)],
  ["controller-node-attribute-write.200", (c, x) => c.writeAttribute(L, b(x))],
  ["controller-node-attribute-write.403", (c, x) => c.writeAttribute(L, b(x))],
  ["controller-node-command.200", (c, x) => c.invokeCommand(L, b(x))],
  ["controller-node-command.200-fields", (c, x) => c.invokeCommand(L, b(x))],
  ["controller-node-command.200-refused", (c, x) => c.invokeCommand(L, b(x))],
  ["controller-node-acl.200", (c) => c.nodeAcl(L)],
  ["controller-node-acl-set.200", (c, x) => c.setNodeAcl(L, b(x).entries)],
  ["controller-node-acl-set.400", (c, x) => c.setNodeAcl(L, b(x).entries)],
  ["controller-node-bindings.200", (c) => c.nodeBindings(L)],
  ["controller-node-bindings-set.200", (c, x) => c.setNodeBindings(L, b(x).endpoint, b(x).bindings)],
  ["controller-node-icd.200", (c) => c.nodeIcd(S)],
  ["controller-node-icd-register.200", (c, x) => c.registerNodeIcd(S, b(x).allow_multi_admin)],
  ["controller-node-icd-register.409", (c) => c.registerNodeIcd(S)],
  ["controller-node-icd-unregister.200", (c, x) => c.unregisterNodeIcd(S, b(x).force)],
  ["controller-node-fabrics.200", (c) => c.nodeFabrics(L)],
  ["controller-node-fabric-remove.204", (c) => c.removeNodeFabric(L, 2)],
  ["controller-node-fabric-remove.400", (c) => c.removeNodeFabric(L, 1)],
  ["controller-commission.200", (c, x) => c.commission(b(x))],
  ["controller-commission.200-discovered", (c, x) => c.commission(b(x))],
  ["controller-commission.400", (c, x) => c.commission(b(x))],
  ["controller-commission.404", (c, x) => c.commission(b(x))],
  ["controller-commission.502", (c, x) => c.commission(b(x))],
  // A device that requires terms (0.8.0).
  ["controller-commission.409-terms-required", (c, x) => c.commission(b(x))],
  ["controller-discovery.200", (c) => c.discover({ filter: "long_discriminator", value: 3840 })],
  ["controller-discovery.400", (c) => c.discover({ filter: "vendor" })],
  ["controller-credentials.200", (c) => c.credentials()],
  ["controller-credentials-set.204", (c, x) => c.setCredential(b(x))],
  ["controller-credentials-set.200", (c, x) => c.setCredential(b(x))],
  // A dataset the host doubts (0.28.0).
  ["controller-credentials-set.200-warning", (c, x) => c.setCredential(b(x))],
  ["controller-credentials-set.400", (c, x) => c.setCredential(b(x))],
  ["controller-credentials-remove.204", (c) => c.removeCredential("thread", "mesh")],
  ["controller-credentials-remove.404", (c) => c.removeCredential("wifi", "none")],
  ["controller-fabric-label.204", (c, x) => c.setFabricLabel(b(x).label)],
  ["controller-fabric-label.400", (c, x) => c.setFabricLabel(b(x).label)],
  ["controller-fabric-label.409", (c, x) => c.setFabricLabel(b(x).label)],
  ["controller-updates.200", (c) => c.updates()],
  ["controller-updates-consent.204", (c, x) => c.consentUpdate(b(x))],
  ["controller-updates-check.200", (c) => c.checkUpdates()],
  // The stored images (0.19.0).
  ["controller-updates-images.200", (c) => c.updateImages()],
  ["controller-updates-images.403", (c) => c.updateImages()],
  ["controller-updates-images.501", (c) => c.updateImages()],
  ["controller-topology.200", (c) => c.controllerTopology()],
  ["controller-topology.403", (c) => c.controllerTopology(true)],
  ["controller-topology.501", (c) => c.controllerTopology()],
  // The links (0.28.0).
  ["controller-links.200", (c) => c.links()],
  ["controller-links.501", (c) => c.links()],
  ["controller-links-endpoints.200", (c) => c.linkEndpoints()],
  ["controller-links-plan.200", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.200-empty", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.400", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.404", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.409-acl-full", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.409-limits-unknown", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.409-not-bindable", (c, x) => c.planLinks(b(x))],
  ["controller-links-plan.409-not-read", (c, x) => c.planLinks(b(x))],
  ["controller-links-create.200", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.409-plan-changed", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.409-binding-full", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.409-cancelled", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.409-conflict", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.502-asleep", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.502-failed", (c, x) => c.createLinks(b(x))],
  ["controller-links-create.502-stands", (c, x) => c.createLinks(b(x))],
  ["controller-links-remove.200", (c, x) => c.removeLinks(b(x))],
  ["controller-links-remove.409-grant-needed", (c, x) => c.removeLinks(b(x))],
  ["controller-links-remove.409-changed", (c, x) => c.removeLinks(b(x))],
  ["controller-links-remove.502-unconfirmed", (c, x) => c.removeLinks(b(x))],
  ["controller-links-create.409-too-many", (c, x) => c.createLinks(b(x))],
  ["controller-links-operation.200-running", (c) => c.linkOperation("page-0001")],
  ["controller-links-operation.200-succeeded", (c) => c.linkOperation("page-0001")],
  ["controller-links-operation.200-failed", (c) => c.linkOperation("page-0001")],
  ["controller-links-operation.404", (c) => c.linkOperation("page-0001")],
  ["controller-links-cancel.204", (c) => c.cancelLinkOperation("page-0001")],
  ["controller-links-cancel.404", (c) => c.cancelLinkOperation("page-0001")],
  ["controller-links-check.200", (c, x) => c.checkLinks(b(x))],
  ["controller-links-check.200-silent", (c, x) => c.checkLinks(b(x))],
  ["controller-links-check.200-not-observable", (c, x) => c.checkLinks(b(x))],
  // The controller's diagnostics (0.9.0).
  ["controller-diagnostics.200", (c) => c.controllerDiagnostics()],
  ["controller-diagnostics.501", (c) => c.controllerDiagnostics()],
  ["controller-mdns.200", (c) => c.controllerMdns()],
  ["controller-events.200", (c) => c.controllerEvents()],
  // The diagnostic reports (0.24.0).
  ["controller-diagnostic-reports.200", (c) => c.controllerDiagnosticReports()],
  ["controller-diagnostic-reports.200-node", (c) => c.controllerDiagnosticReports({ node: "12" })],
  ["controller-diagnostic-reports.501", (c) => c.controllerDiagnosticReports()],
  ["controller-diagnostic-report.200", (c) => c.controllerDiagnosticReport("0000000000000001")],
  ["controller-diagnostic-report.200-pairing", (c) => c.controllerDiagnosticReport("0000000000000002", "public")],
  ["controller-diagnostic-report.404", (c) => c.controllerDiagnosticReport("00000000000000ff")],
  ["controller-diagnose.200", (c, x) => c.diagnoseController(b(x))],
  ["controller-diagnose.400", (c, x) => c.diagnoseController(b(x))],
  ["controller-diagnose.404", (c, x) => c.diagnoseController(b(x))],
  // The onboarding inventory (0.13.0), in host mode.
  ["controller-status.200-onboarding", (c) => c.controllerStatus()],
  ["controller-nodes.200-onboarding", (c) => c.controllerNodes()],
  ["controller-inventory.200", (c) => c.onboardingInventory()],
  ["controller-inventory.403", (c) => c.onboardingInventory()],
  ["controller-inventory.501", (c) => c.onboardingInventory()],
  ["controller-node-onboarding-code-set.200", (c, x) => c.setOnboardingCode(S, b(x).code)],
  ["controller-node-onboarding-code-set.400-invalid", (c, x) => c.setOnboardingCode(S, b(x).code)],
  ["controller-node-onboarding-code-set.409-mismatch", (c, x) => c.setOnboardingCode(L, b(x).code)],
  ["controller-node-onboarding-code-set.404", (c, x) => c.setOnboardingCode("00000000000000AA", b(x).code)],
  ["controller-node-onboarding-code-clear.204", (c) => c.clearOnboardingCode(S)],
];

/** The fixtures whose request the client refuses unsent (RangeError). */
const REFUSED_UNSENT = new Set(["controller-node.400"]);

describe("controller client against the contract fixtures", () => {
  it.each(cases)("%s", async (name, call) => {
    const f = fixture(name);
    const ff = fixtureFetch([name]);
    const client = createClient("/api/v1", ff.fetch);
    const token = f.request.headers?.[TOKEN_HEADER];
    client.setToken(token);
    const result = call(client, f.request.body);
    // An id outside the contract's NodeID pattern is refused before it is
    // sent (0.10.0); the fixture is the server's answer to it.
    if (REFUSED_UNSENT.has(name)) {
      await expect(result).rejects.toThrow(RangeError);
      expect(ff.sent).toHaveLength(0);
      expect(f.response.status).toBe(400);
      return;
    }
    if (f.response.status >= 400) {
      const err = await result.then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(f.response.status);
      expect((err as ApiError).problem?.code).toBe((f.response.body as { code: string }).code);
    } else if (f.response.status === 204) {
      expect(await result).toBeUndefined();
    } else {
      expect(await result).toEqual(f.response.body);
    }
    expect(ff.sent).toHaveLength(1);
    const sent = ff.sent[0];
    expect(`${sent.method} ${sent.path}`).toBe(`${f.request.method} /api/v1${f.request.path}`);
    expect(sent.headers[TOKEN_HEADER]).toBe(token);
    expect(sent.headers[REQUEST_HEADER]).toBe("1");
    expect(sent.body).toEqual(f.request.body);
  });

  it("takes the admin token from the controller status of token mode", async () => {
    const ff = fixtureFetch(["controller-status.200", "controller-node-interview.204"]);
    const client = createClient("/api/v1", ff.fetch);
    await client.controllerStatus();
    await client.interviewNode(L);
    expect(ff.sent[1].headers[TOKEN_HEADER]).toBe("test-token");
    expect(client.controllerStreamUrl()).toBe("/api/v1/controller/stream");
  });

  it("carries what stands after a failed link operation on the error's problem", async () => {
    const outcome = async (name: string, call: (c: FabricClient) => Promise<unknown>) => {
      const err = await call(createClient("/api/v1", fixtureFetch([name]).fetch)).catch((e: unknown) => e);
      return (err as ApiError).problem?.link_outcome;
    };
    const create = (name: string) => outcome(name, (c) => c.createLinks(b(fixture(name).request.body)));
    expect(await create("controller-links-create.502-failed")).toMatchObject({ changed: false, recovery: "retry" });
    expect(await create("controller-links-create.502-stands")).toMatchObject({ changed: true, recovery: "undo", grants: [{ state: "stands" }] });
    const name = "controller-links-remove.502-unconfirmed";
    expect(await outcome(name, (c) => c.removeLinks(b(fixture(name).request.body)))).toMatchObject({ changed: true, recovery: "retry", binding: "written" });
  });

  it("asks for a refreshed topology and a plain one, each with the headers of every request", async () => {
    const ff = fixtureFetch(["controller-topology.501"]);
    ff.routes.set("GET /api/v1/controller/topology?refresh=true", fixture("controller-topology.501"));
    const client = createClient("/api/v1", ff.fetch);
    client.setToken("t");
    await client.controllerTopology(true).catch(() => null);
    await client.controllerTopology().catch(() => null);
    expect(ff.sent.map((s) => [s.path, s.headers[TOKEN_HEADER]])).toEqual([
      ["/api/v1/controller/topology?refresh=true", "t"],
      ["/api/v1/controller/topology", "t"],
    ]);
  });

  it("answers a path the server does not serve with the not_found problem", async () => {
    const f = fixture("controller-unknown.404");
    const ff = fixtureFetch([]);
    ff.routes.set("GET /api/v1/controller/status", { ...f, request: { method: "GET", path: "/controller/status" } });
    const err = await createClient("/api/v1", ff.fetch)
      .controllerStatus()
      .catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(404);
    expect((err as ApiError).problem?.code).toBe("not_found");
  });
});

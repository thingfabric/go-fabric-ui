// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The attribute reader and writer.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import Harness from "../../../../test/Harness.svelte";
import { body, testUI } from "../../../../test/support";
import { createClient, type ControllerNodeDetail } from "../../../api/client";
import Attributes from "./Attributes.svelte";

afterEach(cleanup);

const L = "0000000000000011";
const SUBJECT = "18364758544493064721";

/** A cluster detail and a model no route of this client has: the id is typed, the value is JSON. */
const NOT_FOUND = () => new Response('{"code":"not_found","title":"none","status":404,"type":"x"}', { status: 404 });

/** A client whose read answers `answer` as raw text; it records every request body as sent. */
function rawClient(answer: (path: { endpoint: number; cluster_hex: string; attribute_hex: string }) => string) {
  const sent: { method: string; body: string }[] = [];
  const client = createClient("/api/v1", async (_url, init) => {
    if ((init?.method ?? "GET") === "GET") return NOT_FOUND();
    const text = String(init?.body ?? "");
    sent.push({ method: init?.method ?? "GET", body: text });
    if (init?.method === "PUT") return new Response('{"status":0}', { status: 200 });
    const p = (JSON.parse(text) as { paths: { endpoint: number; cluster_hex: string; attribute_hex: string }[] }).paths[0];
    return new Response(answer(p), { status: 200 });
  });
  return { client, sent };
}

function renderAttributes(client: ReturnType<typeof createClient>) {
  const ui = testUI({ client });
  render(Harness, { ui, page: Attributes, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
  return ui;
}

async function readPath(cluster: string, attribute: string) {
  await fireEvent.change(screen.getByLabelText("controller.attributes.cluster"), { target: { value: cluster } });
  await fireEvent.input(await screen.findByLabelText("controller.attributes.attribute"), { target: { value: attribute } });
  await fireEvent.click(screen.getByText("controller.attributes.read"));
}

describe("a 64-bit value read and written back", () => {
  it("shows, seeds and writes the ACL subject exactly", async () => {
    const { client, sent } = rawClient(
      () => `{"values":[{"endpoint":0,"cluster_hex":"0x001F","attribute_hex":"0x0000","value":[{"1":5,"2":2,"3":[${SUBJECT}],"4":null,"254":1}]}]}`,
    );
    const ui = renderAttributes(client);
    await readPath("0x001F", "0");
    expect(await screen.findByTestId("attribute-result")).toHaveTextContent(SUBJECT);
    expect((screen.getByLabelText("controller.attributes.value") as HTMLInputElement).value).toContain(SUBJECT);
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.attributes.written"));
    const put = sent.find((s) => s.method === "PUT");
    expect(put?.body).toContain(`"3":[${SUBJECT}]`);
  });

  it("sends a hand-typed id beyond 2^53 as typed", async () => {
    const { client, sent } = rawClient(() => `{"values":[{"endpoint":0,"cluster_hex":"0x0028","attribute_hex":"0x0005","value":"Kitchen"}]}`);
    const ui = renderAttributes(client);
    await readPath("0x0028", "5");
    await screen.findByTestId("attribute-result");
    await fireEvent.input(screen.getByLabelText("controller.attributes.value"), { target: { value: `[${SUBJECT}]` } });
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    expect(sent.find((s) => s.method === "PUT")?.body).toContain(`"value":[${SUBJECT}]`);
  });
});

describe("a value read from one path is not written to another", () => {
  const kitchen = () => `{"values":[{"endpoint":0,"cluster_hex":"0x0028","attribute_hex":"0x0005","value":"Kitchen"}]}`;

  it("drops the result when the attribute id changes", async () => {
    const { client, sent } = rawClient(kitchen);
    renderAttributes(client);
    await readPath("0x0028", "5");
    await screen.findByTestId("attribute-result");
    await fireEvent.input(screen.getByLabelText("controller.attributes.attribute"), { target: { value: "0" } });
    expect(screen.queryByTestId("attribute-result")).toBeNull();
    expect(screen.queryByText("controller.attributes.write")).toBeNull();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });

  it("drops the result and the cluster when the endpoint changes", async () => {
    const { client } = rawClient(kitchen);
    renderAttributes(client);
    await readPath("0x0028", "5");
    await screen.findByTestId("attribute-result");
    await fireEvent.change(screen.getByLabelText("controller.attributes.endpoint"), { target: { value: "1" } });
    expect(screen.queryByTestId("attribute-result")).toBeNull();
    expect((screen.getByLabelText("controller.attributes.cluster") as HTMLSelectElement).value).not.toBe("0x0028");
    expect(screen.getByText("controller.attributes.read")).toBeDisabled();
  });
});

describe("a read the node answers with neither value nor status", () => {
  it("says so instead of showing nothing", async () => {
    const { client } = rawClient(() => `{"values":[{"endpoint":0,"cluster_hex":"0x0028","attribute_hex":"0x0005"}]}`);
    renderAttributes(client);
    await readPath("0x0028", "5");
    expect(await screen.findByTestId("attribute-no-answer")).toHaveTextContent("controller.attributes.no_answer");
    expect(screen.queryByText("controller.attributes.write")).toBeNull();
  });
});

describe("a value being written", () => {
  const value = () => screen.getByLabelText<HTMLInputElement>("controller.attributes.value");
  /** The attribute reads 5; a write answers status once hold ends. */
  async function typed(status: number, text: string, hold?: Promise<void>) {
    const client = createClient("/api/v1", async (_url, init) => {
      if ((init?.method ?? "GET") === "GET") return NOT_FOUND();
      if (init?.method === "PUT") {
        await hold;
        return new Response(JSON.stringify({ status }), { status: 200 });
      }
      return new Response('{"values":[{"endpoint":0,"cluster_hex":"0x0028","attribute_hex":"0x4001","value":5}]}', { status: 200 });
    });
    const ui = renderAttributes(client);
    await readPath("0x0028", "0x4001");
    await screen.findByTestId("attribute-form");
    await fireEvent.input(value(), { target: { value: text } });
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    return ui;
  }
  const done = () => waitFor(() => expect(screen.getByText("controller.attributes.write").closest("button")).toBeEnabled());

  it("stays when the node refuses it, and the page says why", async () => {
    await typed(0x87, "70000");
    expect(await screen.findByTestId("attribute-refused")).toHaveTextContent('controller.list.refused:{"status":"CONSTRAINT_ERROR (0x87)"}');
    await done();
    expect(value().value).toBe("70000");
    expect(screen.getByTestId("attribute-value")).toHaveTextContent("5");
  });

  it("gives way to the value read once the node took it", async () => {
    const ui = await typed(0, "6");
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    await done();
    expect(value().value).toBe("5");
  });

  it("leaves what was typed after it was sent", async () => {
    let go = () => {};
    const ui = await typed(0, "6", new Promise<void>((r) => (go = r)));
    await fireEvent.input(value(), { target: { value: "7" } });
    go();
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    await done();
    expect(value().value).toBe("7");
  });
});

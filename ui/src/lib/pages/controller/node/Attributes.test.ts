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

describe("a list being written", () => {
  /** An attribute of one node: the value, its version, and the writes it took or refused. */
  async function list(change: { value: unknown; version: number } | null, start: unknown = [1], slow?: Promise<void>) {
    const now = { value: start, version: 7 };
    const writes: { value: unknown; data_version?: number }[] = [];
    const client = createClient("/api/v1", async (_url, init) => {
      if ((init?.method ?? "GET") === "GET") return NOT_FOUND();
      const body = JSON.parse(String(init?.body)) as { value: unknown; data_version?: number };
      if (init?.method === "PUT") {
        if (writes.length === 0) await slow;
        writes.push({ value: body.value, ...(body.data_version === undefined ? {} : { data_version: body.data_version }) });
        if (body.data_version !== undefined && body.data_version !== now.version)
          return new Response(JSON.stringify({ code: "conflict", title: "changed", status: 409, type: "x" }), { status: 409 });
        now.value = body.value;
        now.version++;
        return new Response('{"status":0}', { status: 200 });
      }
      return new Response(JSON.stringify({ values: [{ endpoint: 0, cluster_hex: "0x0028", attribute_hex: "0x4001", value: now.value, data_version: now.version }] }), { status: 200 });
    });
    const ui = renderAttributes(client);
    await readPath("0x0028", "0x4001");
    await screen.findByTestId("attribute-form");
    if (change) Object.assign(now, change);
    const field = screen.getByLabelText<HTMLInputElement>("controller.attributes.value");
    await fireEvent.input(field, { target: { value: Array.isArray(start) ? "[1,2]" : "6" } });
    const write = () => fireEvent.click(screen.getByText("controller.attributes.write"));
    await write();
    return { ui, writes, field, write, now };
  }

  it("does not replace what somebody else changed: it shows that, keeps the input, and writes on the next click", async () => {
    const { writes, field, write, now } = await list({ value: [1, 9], version: 8 });
    await new Promise((r) => setTimeout(r, 50));
    expect(now.value).toEqual([1, 9]);
    expect(await screen.findByTestId("attribute-conflict")).toBeInTheDocument();
    expect(screen.getByTestId("attribute-value")).toHaveTextContent("9");
    expect(field.value).toBe("[1,2]");
    expect(writes).toHaveLength(1);
    await waitFor(() => expect(screen.getByText("controller.attributes.write").closest("button")).toBeEnabled());
    await write();
    await waitFor(() => expect(now.value).toEqual([1, 2]));
    expect(writes[1].data_version).toBe(8);
    await waitFor(() => expect(screen.queryByTestId("attribute-conflict")).toBeNull());
  });

  it("writes again by itself where only another value of the cluster moved", async () => {
    const { ui, writes } = await list({ value: [1], version: 8 });
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.attributes.written"));
    expect(writes.map((w) => w.data_version)).toEqual([7, 8]);
    expect(screen.queryByTestId("attribute-conflict")).toBeNull();
  });

  it("does not take the own write for somebody else's when more is typed while it runs", async () => {
    let go = () => {};
    const { ui, field, write, now } = await list(null, [1], new Promise((r) => (go = r)));
    await fireEvent.input(field, { target: { value: "[1,2,3]" } });
    go();
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText("controller.attributes.write").closest("button")).toBeEnabled());
    await write();
    await waitFor(() => expect(now.value).toEqual([1, 2, 3]));
    expect(screen.queryByTestId("attribute-conflict")).toBeNull();
  });

  /** Opens the tab anew with the value as it is read then. */
  async function again(ui: ReturnType<typeof renderAttributes>, typed?: string) {
    cleanup();
    ui.unsaved.discard();
    render(Harness, { ui, page: Attributes, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
    await readPath("0x0028", "0x4001");
    await screen.findByTestId("attribute-form");
    if (typed) await fireEvent.input(screen.getByLabelText("controller.attributes.value"), { target: { value: typed } });
  }

  it("is not written again over a value another visit read since", async () => {
    let go = () => {};
    const { ui, writes, now } = await list(null, [1], new Promise((r) => (go = r)));
    Object.assign(now, { value: [1, 9], version: 9 });
    await again(ui);
    go();
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(writes).toHaveLength(1);
    expect(now.value).toEqual([1, 9]);
  });

  it("does not raise the version under what another visit read and typed", async () => {
    let go = () => {};
    const { ui, write, now } = await list(null, [1], new Promise((r) => (go = r)));
    await again(ui, "[1,3]");
    Object.assign(now, { value: [1, 9], version: 9 });
    go();
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledTimes(1));
    await write();
    expect(await screen.findByTestId("attribute-conflict")).toBeInTheDocument();
    expect(now.value).toEqual([1, 9]);
  });

  it("its late end is no base for a value read before it and edited", async () => {
    const at = await list({ value: [1, 9], version: 8 });
    await screen.findByTestId("attribute-conflict");
    Object.assign(at.now, { value: [1], version: 10 });
    await again(at.ui);
    const { wake } = at.ui;
    const run = wake.run;
    let end = () => {};
    wake.run = (_, request, settle) => {
      void request(at.ui.client, "op-1");
      end = () => settle?.();
      return new Promise<never>(() => {});
    };
    await fireEvent.input(screen.getByLabelText("controller.attributes.value"), { target: { value: "[1,2]" } });
    await at.write();
    await waitFor(() => expect(at.now.value).toEqual([1, 2]));
    // Read before the device took it.
    Object.assign(at.now, { value: [1], version: 10 });
    await again(at.ui, "[1,3]");
    Object.assign(at.now, { value: [1, 2], version: 11 });
    end();
    wake.run = run;
    await at.write();
    expect(await screen.findByTestId("attribute-conflict")).toBeInTheDocument();
    expect(at.now.value).toEqual([1, 2]);
  });

  it("names no version for a plain value", async () => {
    const { ui, writes } = await list({ value: 5, version: 8 }, 5);
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalled());
    expect(writes).toEqual([{ value: 6 }]);
  });
});

describe("the form of a cluster the model describes", () => {
  const el = (id: number, name: string) => ({ id, id_hex: `0x000${id}`, name });
  const value = (type: string, secret = false) => ({ kind: type, type, nullable: false, secret });
  const attribute = (id: number, name: string, v: object) => ({ ...el(id, name), writable: true, write_privilege: "operate", timed: false, value: v });
  const MODEL = { ...el(6, "Lock"), revision: 1, structs: [], generated: [], accepted: [], attributes: [attribute(0, "Mode", value("uint")), attribute(1, "Level", value("uint")), attribute(2, "Key", value("bytes", true))] };
  const LISTS = { ...el(6, "Lock"), revision: 1, feature_map_hex: "0x0", features: [], events: [], generated: [], accepted: [], attributes: [el(0, "Mode"), el(1, "Level"), el(2, "Key")] };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

  /** The page's server: `h` says whether it has the cluster's lists and how a read is answered. */
  function lock() {
    const h = { lists: true, puts: [] as { attribute_hex: string; value: unknown }[], read: (id: string): Response => json({ values: [{ endpoint: 1, cluster_hex: "0x0006", attribute_hex: id, value: id === "0x0002" ? "AAAA" : 5 }] }) };
    const client = createClient("/api/v1", async (url, init) => {
      if (url.includes("/controller/model/")) return json(MODEL);
      if ((init?.method ?? "GET") === "GET") return h.lists ? json(LISTS) : json({ code: "internal", title: "x", status: 500, type: "x" }, 500);
      const b = JSON.parse(String(init?.body));
      if (init?.method !== "PUT") return h.read(b.paths[0].attribute_hex);
      h.puts.push(b);
      return json({ status: 0 });
    });
    return { h, client };
  }
  async function open(id: string) {
    await fireEvent.change(screen.getByLabelText("controller.attributes.endpoint"), { target: { value: "1" } });
    await fireEvent.change(screen.getByLabelText("controller.attributes.cluster"), { target: { value: "0x0006" } });
    await fireEvent.change(await screen.findByLabelText("controller.attributes.name"), { target: { value: id } });
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    await screen.findByTestId("attribute-form");
  }

  it("is written to the attribute it was typed for, also where a later visit lacks the cluster's lists", async () => {
    const { h, client } = lock();
    const ui = renderAttributes(client);
    await open("0x0001");
    await fireEvent.input(screen.getByLabelText("Level"), { target: { value: "77" } });
    cleanup();
    h.lists = false;
    render(Harness, { ui, page: Attributes, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
    await waitFor(() => expect(screen.getByText("controller.attributes.write").closest("button")).toBeEnabled());
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(h.puts).toHaveLength(1));
    expect([h.puts[0].attribute_hex, h.puts[0].value]).toEqual(["0x0001", 77]);
  });

  it("holds no secret the device took, also where the read after the write fails", async () => {
    const { h, client } = lock();
    const ui = renderAttributes(client);
    await open("0x0002");
    await fireEvent.change(screen.getByLabelText(`controller.form.encoding_of:{"field":"Key"}`), { target: { value: "hex" } });
    await fireEvent.input(screen.getByLabelText("Key"), { target: { value: "31323334" } });
    h.read = () => json({ code: "node_asleep", title: "asleep", status: 502, type: "x", node_id_hex: L }, 502);
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.attributes.written"));
    await waitFor(() => expect(screen.getByLabelText("Key")).toHaveValue(""));
    expect(ui.unsaved.any()).toBe(false);
  });

  it("is no unsaved input once the device took it, also where the read after the write fails", async () => {
    const { h, client } = lock();
    const ui = renderAttributes(client);
    await open("0x0001");
    await fireEvent.input(screen.getByLabelText("Level"), { target: { value: "77" } });
    expect(ui.unsaved.any()).toBe(true);
    h.read = () => json({ code: "internal", title: "x", status: 500, type: "x" }, 500);
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.attributes.written"));
    await waitFor(() => expect(ui.unsaved.any()).toBe(false));
    expect(screen.getByLabelText("Level")).toHaveValue("77");
  });
});

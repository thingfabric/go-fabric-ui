// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The command tab, and the attribute tab's form, on a lock's model.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import type { Component } from "svelte";
import Harness from "../../../../test/Harness.svelte";
import { fakeWake, wakeEntry } from "../../../../test/fake-wake.svelte";
import { body, testUI } from "../../../../test/support";
import { createClient, type ClusterDetail, type ClusterModel, type ControllerNodeDetail, type ModelValue } from "../../../api/client";
import Attributes from "./Attributes.svelte";
import Commands from "./Commands.svelte";

afterEach(cleanup);

const L = "0000000000000011";
const NODE_ID = "18364758544493064721";
const val = (kind: ModelValue["kind"], more: Partial<ModelValue> = {}): ModelValue => ({ kind, type: kind, nullable: false, secret: false, ...more });
const el = (id: number, name?: string) => ({ id, id_hex: "0x" + id.toString(16).toUpperCase().padStart(4, "0"), ...(name ? { name } : {}) });

const MODEL: ClusterModel = {
  ...el(6, "Lock"),
  name: "Lock",
  revision: 1,
  attributes: [
    { ...el(0, "Mode"), name: "Mode", writable: true, write_privilege: "manage", timed: false, value: val("enum", { values: [{ value: 0, name: "Normal" }, { value: 1, name: "Vacation" }] }) },
    { ...el(1, "State"), name: "State", writable: false, write_privilege: "operate", timed: false, value: val("uint") },
    { ...el(2, "Key"), name: "Key", writable: true, write_privilege: "administer", timed: false, value: val("bytes", { secret: true }) },
  ],
  accepted: [
    { ...el(0, "Ping"), name: "Ping", privilege: "operate", timed: false, fields: [] },
    { ...el(1, "Unlock"), name: "Unlock", privilege: "operate", timed: true, fields: [{ id: 0, name: "pinCode", mandatory: false, value: val("bytes", { secret: true }) }] },
    {
      ...el(2, "Move"),
      name: "Move",
      privilege: "operate",
      timed: false,
      fields: [
        { id: 0, name: "node", mandatory: true, value: val("uint", { min: "0", max: "18446744073709551615" }) },
        { id: 1, name: "fast", mandatory: true, value: val("bool") },
        { id: 2, name: "options", mandatory: true, value: val("bitmap", { members: [{ name: "Quiet", bit: 0, width: 1 }, { name: "Level", bit: 1, width: 2 }] }) },
        { id: 3, name: "rate", mandatory: true, value: val("uint", { nullable: true, min: "0", max: "254" }) },
        { id: 4, name: "steps", mandatory: false, value: val("list", { entry: val("struct", { struct: "Step" }) }) },
      ],
    },
    { ...el(3, "GetKey"), name: "GetKey", privilege: "administer", timed: false, fields: [] },
  ],
  generated: [{ ...el(4, "KeyResponse"), name: "KeyResponse", privilege: "operate", timed: false, fields: [{ id: 0, name: "key", mandatory: true, value: val("bytes", { secret: true }) }, { id: 1, name: "count", mandatory: true, value: val("uint") }] }],
  structs: [{ name: "Step", fields: [{ id: 0, name: "size", mandatory: true, value: val("uint", { min: "0", max: "9" }) }] }],
};
const CLUSTER: ClusterDetail = {
  ...el(6, "Lock"),
  revision: 1,
  feature_map_hex: "0x00000000",
  features: [],
  attributes: [el(0, "Mode"), el(1, "State"), el(2, "Key"), el(0xfffd, "ClusterRevision")],
  accepted: [el(0, "Ping"), el(1, "Unlock"), el(2, "Move"), el(3, "GetKey"), el(0x77)],
  generated: [el(4, "KeyResponse")],
  events: [],
};

type Answer = { status?: number; body: string };
function show(page: Component<any>, opts: { model?: Answer; cluster?: Answer; invoke?: Answer; read?: string; confirm?: boolean } = {}) {
  const sent: { method: string; url: string; body: string }[] = [];
  const reply = (a: Answer) => new Response(a.body, { status: a.status ?? 200 });
  const client = createClient("/api/v1", async (url, init) => {
    const method = init?.method ?? "GET";
    if (String(url).includes("/controller/model/")) return reply(opts.model ?? { body: JSON.stringify(MODEL) });
    if (method === "GET") return reply(opts.cluster ?? { body: JSON.stringify(CLUSTER) });
    sent.push({ method, url: String(url), body: String(init?.body ?? "") });
    if (method === "PUT") return reply({ body: '{"status":0}' });
    if (String(url).endsWith("/attributes")) return reply({ body: `{"values":[{"endpoint":1,"cluster_hex":"0x0006","attribute_hex":"0x0000","value":${opts.read}}]}` });
    return reply(opts.invoke ?? { body: '{"status":0}' });
  });
  const ui = testUI({ client, confirm: opts.confirm });
  const pageProps = { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") };
  render(Harness, { ui, page, pageProps });
  return { ui, sent, pageProps };
}

const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
// An optional field's name is its checkbox's label as well.
const box = (label: string) => screen.getByLabelText<HTMLInputElement>(label, { selector: 'input:not([type="checkbox"])' });
const type = (label: string, value: string) => fireEvent.input(box(label), { target: { value } });
async function pick(kind: "commands.command" | "attributes.name", value: string) {
  await choose("controller.attributes.endpoint", "1");
  await choose("controller.attributes.cluster", "0x0006");
  await screen.findByLabelText(`controller.${kind}`);
  await choose(`controller.${kind}`, value);
}
const sendIt = () => fireEvent.click(screen.getByText("controller.commands.send"));

describe("a command", () => {
  it("without fields is sent without a payload, and not asked about", async () => {
    const { ui, sent } = show(Commands);
    await pick("commands.command", "0x0000");
    await sendIt();
    expect(await screen.findByTestId("command-result")).toHaveTextContent("controller.commands.success");
    expect(sent.map((s) => s.body)).toEqual(['{"endpoint":1,"cluster_hex":"0x0006","command_hex":"0x0000"}']);
    expect(ui.confirmSpy).not.toHaveBeenCalled();
  });

  it("with fields sends what the form holds, an integer beyond 2^53 exact", async () => {
    const { sent } = show(Commands);
    await pick("commands.command", "0x0002");
    await type("node", NODE_ID);
    await fireEvent.click(screen.getByLabelText("fast"));
    await fireEvent.click(screen.getByLabelText("options.Quiet"));
    await fireEvent.change(screen.getByLabelText("options.Level"), { target: { value: "2" } });
    await fireEvent.click(screen.getByLabelText('controller.form.include:{"field":"steps"}'));
    await fireEvent.click(screen.getByLabelText('controller.form.add_entry:{"field":"steps"}'));
    await type("steps[0].size", "3");
    await sendIt();
    await screen.findByTestId("command-result");
    expect(sent[0].body).toContain(`"payload":{"node":${NODE_ID},"fast":true,"options":5,"rate":null,"steps":[{"size":3}]}`);
  });

  it("is not sent while a field does not fit, and says which", async () => {
    const { ui, sent } = show(Commands);
    await pick("commands.command", "0x0002");
    await sendIt();
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledWith('controller.form.error.required:{"field":"node"}'));
    expect(sent).toEqual([]);
  });

  it("goes between the form and JSON with what was filled in", async () => {
    const { sent } = show(Commands);
    await pick("commands.command", "0x0002");
    await type("node", NODE_ID);
    await fireEvent.click(screen.getByText("controller.form.as_json"));
    const json = screen.getByLabelText("controller.commands.payload") as HTMLInputElement;
    expect(json.value).toBe(`{"node":${NODE_ID},"fast":false,"options":0,"rate":null}`);
    await fireEvent.input(json, { target: { value: json.value.replace('"rate":null', '"rate":7') } });
    await fireEvent.click(screen.getByText("controller.form.as_form"));
    expect((screen.getByLabelText("rate") as HTMLInputElement).value).toBe("7");
    await sendIt();
    await screen.findByTestId("command-result");
    expect(sent[0].body).toContain(`"node":${NODE_ID},"fast":false,"options":0,"rate":7`);
  });

  it("the node refuses shows its status and cluster status", async () => {
    show(Commands, { invoke: { body: '{"status":203,"cluster_status":2}' } });
    await pick("commands.command", "0x0000");
    await sendIt();
    const r = await screen.findByTestId("command-result");
    expect(r).toHaveTextContent("inventory.status.invalid_in_state");
    expect(r).toHaveTextContent("0xCB");
    expect(r).toHaveTextContent('controller.commands.cluster_status:{"status":"0x0002"}');
  });

  it("the model wants administrator rights or a timed interaction for is asked about first", async () => {
    const { ui, sent } = show(Commands, { confirm: false });
    await pick("commands.command", "0x0001");
    expect(screen.getByTestId("command-timed")).toBeInTheDocument();
    await sendIt();
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(1));
    await choose("controller.commands.command", "0x0003");
    await sendIt();
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(2));
    expect(sent).toEqual([]);
  });

  it("the model does not describe takes ids and JSON, timed on request, and is asked about", async () => {
    const { ui, sent } = show(Commands);
    await pick("commands.command", "0x0077");
    await type("controller.commands.payload", `{"0":${NODE_ID}}`);
    await fireEvent.click(screen.getByLabelText("controller.form.timed"));
    await sendIt();
    await screen.findByTestId("command-result");
    expect(ui.confirmSpy).toHaveBeenCalledTimes(1);
    expect(sent[0].body).toContain(`"command_hex":"0x0077","payload":{"0":${NODE_ID}},"timed_ms":10000`);
  });

  it("of a cluster without a model is given by its id", async () => {
    const { sent } = show(Commands, { model: { status: 404, body: '{"code":"not_found","title":"none","status":404,"type":"x"}' } });
    await pick("commands.command", "other");
    await type("controller.commands.command_id", "1A");
    await sendIt();
    await screen.findByTestId("command-result");
    expect(sent[0].body).toContain('"command_hex":"0x001A"');
  });

  it("is not offered while it is open what is secret: the model's failure is an error", async () => {
    show(Commands, { model: { status: 500, body: '{"code":"internal","title":"boom","status":500,"type":"x"}' } });
    await choose("controller.attributes.endpoint", "1");
    await choose("controller.attributes.cluster", "0x0006");
    expect(await screen.findByText(/boom/)).toBeInTheDocument();
    expect(screen.queryByLabelText("controller.commands.command")).toBeNull();
  });
});

describe("a command on its way when the tab is left", () => {
  const settled = () => new Promise((r) => setTimeout(r, 20));
  /** Sends Ping, leaves the tab before the answer, and opens it again on the same command. */
  async function left(invoke: Answer = { body: '{"status":1}' }) {
    const x = show(Commands, { invoke });
    let go = () => {};
    const real = x.ui.client.invokeCommand;
    x.ui.client.invokeCommand = async (...a) => {
      await new Promise<void>((r) => (go = r));
      return real(...a);
    };
    await pick("commands.command", "0x0000");
    await sendIt();
    cleanup();
    const again = async () => {
      render(Harness, { ui: x.ui, page: Commands, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
      await pick("commands.command", "0x0000");
    };
    return { ...x, again, go: () => go() };
  }

  it("is not sent a second time beside it, and its answer is shown", async () => {
    const { again, go, sent } = await left();
    await again();
    expect(screen.getByText("controller.commands.send").closest("button")).toBeDisabled();
    expect(screen.getByTestId("command-earlier")).toHaveTextContent('controller.commands.earlier_running:{"command":"Ping"}');
    go();
    expect(await screen.findByTitle("FAILURE (0x01)")).toBeInTheDocument();
    expect(screen.getByTestId("command-earlier")).toHaveTextContent('controller.commands.earlier:{"command":"Ping"}');
    expect(screen.getByText("controller.commands.send").closest("button")).toBeEnabled();
    expect(sent).toHaveLength(1);
  });

  it("is said to have failed on the next visit, once", async () => {
    const { again, go } = await left({ status: 500, body: '{"code":"internal","title":"broken","status":500,"type":"x"}' });
    go();
    await settled();
    await again();
    expect(screen.getByTestId("command-earlier")).toHaveTextContent("broken");
    cleanup();
    await again();
    expect(screen.queryByTestId("command-earlier")).toBeNull();
  });

  it("keeps its answer when another command was chosen meanwhile", async () => {
    const { ui, sent } = show(Commands, { invoke: { body: '{"status":1}' } });
    let go = () => {};
    const real = ui.client.invokeCommand;
    ui.client.invokeCommand = async (...a) => {
      await new Promise<void>((r) => (go = r));
      return real(...a);
    };
    await pick("commands.command", "0x0000");
    await sendIt();
    await choose("controller.commands.command", "0x0002");
    await type("node", "5");
    go();
    expect(await screen.findByTestId("command-earlier")).toHaveTextContent('controller.commands.earlier:{"command":"Ping"}');
    expect(screen.getByTitle("FAILURE (0x01)")).toBeInTheDocument();
    expect(screen.queryByTestId("command-result")).toBeNull();
    expect(box("node").value).toBe("5");
    expect(sent).toHaveLength(1);
  });

  it("is the notice's to tell of while the device sleeps", async () => {
    const { ui, again, go } = await left();
    const fake = fakeWake(ui);
    fake.show(wakeEntry({ state: "offered", left: null }));
    await again();
    expect(screen.queryByTestId("command-earlier")).toBeNull();
    expect(screen.getByText("controller.commands.send").closest("button")).toBeEnabled();
    fake.show(wakeEntry());
    await waitFor(() => expect(screen.getByText("controller.commands.send").closest("button")).toBeDisabled());
    expect(screen.queryByTestId("command-earlier")).toBeNull();
    fake.show();
    go();
    expect(await screen.findByTitle("FAILURE (0x01)")).toBeInTheDocument();
  });

  it("says that its answer will not come when its request was closed to free a connection", async () => {
    const { ui } = show(Commands);
    const { wake } = fakeWake(ui);
    cleanup();
    const closed = new Error("released");
    wake.run = () => Promise.reject(closed);
    wake.told = wake.released = (e) => e === closed;
    render(Harness, { ui, page: Commands, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
    await pick("commands.command", "0x0000");
    await sendIt();
    expect(await screen.findByTestId("command-earlier")).toHaveTextContent("wake.released");
    expect(ui.toastSpy.error).not.toHaveBeenCalled();
    expect(screen.getByText("controller.commands.send").closest("button")).toBeEnabled();
  });

  it("is named to the context's wake without its fields", async () => {
    const { ui, sent } = show(Commands);
    const { subjects } = fakeWake(ui);
    cleanup();
    render(Harness, { ui, page: Commands, pageProps: { nodeId: L, detail: body<ControllerNodeDetail>("controller-node.200") } });
    await pick("commands.command", "0x0000");
    await sendIt();
    await screen.findByTestId("command-result");
    expect(subjects).toEqual([{ kind: "invoke", node: L, nodeName: "Kitchen", what: 'wake.kind.invoke:{"endpoint":"1","cluster":"Lock","member":"Ping"}' }]);
    expect(sent[0].url).toContain("wake_operation=op-1");
  });

  it("says nothing to the next user", async () => {
    const { ui, again, go } = await left();
    ui.reset();
    go();
    await settled();
    await again();
    expect(screen.queryByTestId("command-earlier")).toBeNull();
    expect(screen.getByText("controller.commands.send").closest("button")).toBeEnabled();
  });
});

describe("a secret", () => {
  async function pin(value: string) {
    await pick("commands.command", "0x0001");
    await fireEvent.click(screen.getByLabelText('controller.form.include:{"field":"pinCode"}'));
    await choose('controller.form.encoding_of:{"field":"pinCode"}', "text");
    await type("pinCode", value);
  }

  it("in a field is typed hidden, sent, and gone afterwards", async () => {
    const { sent } = show(Commands);
    await pin("4711");
    expect(box("pinCode")).toHaveAttribute("type", "password");
    await sendIt();
    await screen.findByTestId("command-result");
    expect(sent[0].body).toContain(`"pinCode":"${btoa("4711")}"`);
    await waitFor(() => expect(screen.queryByLabelText('controller.form.encoding_of:{"field":"pinCode"}')).toBeNull());
  });

  describe("beside other fields", () => {
    const LOGIN: ClusterModel = {
      ...MODEL,
      accepted: [
        {
          ...el(1, "Unlock"),
          name: "Unlock",
          privilege: "operate",
          timed: false,
          fields: [
            { id: 0, name: "user", mandatory: true, value: val("string") },
            { id: 1, name: "pin", mandatory: true, value: val("string", { secret: true }) },
            { id: 2, name: "login", mandatory: true, value: val("struct", { struct: "Login" }) },
          ],
        },
      ],
      structs: [{ name: "Login", fields: [{ id: 0, name: "slot", mandatory: true, value: val("uint") }, { id: 1, name: "code", mandatory: true, value: val("string", { secret: true }) }] }],
    };
    async function login(invoke?: Answer) {
      const shown = show(Commands, { model: { body: JSON.stringify(LOGIN) }, invoke });
      await pick("commands.command", "0x0001");
      await type("user", "Anna");
      await type("pin", "4711");
      await type("login.slot", "3");
      await type("login.code", "0815");
      return shown;
    }
    const held = () => ["user", "pin", "login.slot", "login.code"].map((l) => box(l).value);

    it("stays with them when the command did not reach the device", async () => {
      const { ui } = await login({ status: 502, body: '{"code":"node_unreachable","title":"unreachable","status":502,"type":"x"}' });
      await sendIt();
      await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledWith("unreachable"));
      expect(held()).toEqual(["Anna", "4711", "3", "0815"]);
    });

    it("is the only thing that goes once the device answered", async () => {
      await login();
      await sendIt();
      await screen.findByTestId("command-result");
      expect(held()).toEqual(["Anna", "", "3", ""]);
    });

    it("typed for the next command while one runs stays", async () => {
      const { ui } = await login();
      let go = () => {};
      const real = ui.client.invokeCommand;
      ui.client.invokeCommand = async (...a) => {
        await new Promise<void>((r) => (go = r));
        return real(...a);
      };
      await sendIt();
      await type("pin", "1234");
      go();
      await screen.findByTestId("command-result");
      expect(held()).toEqual(["Anna", "1234", "3", ""]);
    });

    it("leaves the JSON text, the other members stay", async () => {
      await login();
      await fireEvent.click(screen.getByText("controller.form.as_json"));
      await type("controller.commands.payload", '{"user":"Anna","pin":"4711","login":{"slot":3,"code":"0815"}}');
      await sendIt();
      await screen.findByTestId("command-result");
      expect(box("controller.commands.payload").value).toBe('{"user":"Anna","login":{"slot":3}}');
    });
  });

  it("does not follow into the JSON text, which is typed hidden", async () => {
    show(Commands);
    await pin("4711");
    await fireEvent.click(screen.getByText("controller.form.as_json"));
    const json = screen.getByLabelText("controller.commands.payload") as HTMLInputElement;
    expect(json).toHaveAttribute("type", "password");
    expect(json.value).toBe("");
  });

  it("in a refused payload is not quoted", async () => {
    const { ui } = show(Commands, { invoke: { status: 400, body: '{"code":"bad_request","title":"x","detail":"pinCode: got 4711","status":400,"type":"x"}' } });
    await pin("4711");
    await sendIt();
    await waitFor(() => expect(ui.toastSpy.error).toHaveBeenCalledWith("controller.commands.refused_secret"));
    expect(JSON.stringify(ui.toastSpy.error.mock.calls)).not.toContain("4711");
  });

  it("in a response is replaced, the rest is shown", async () => {
    show(Commands, { invoke: { body: '{"status":0,"response_command_hex":"0x0004","response":{"key":"c2VjcmV0","count":3}}' } });
    await pick("commands.command", "0x0003");
    await sendIt();
    const r = await screen.findByTestId("command-result");
    expect(r).toHaveTextContent("KeyResponse (0x0004)");
    expect(r).toHaveTextContent('"count": 3');
    expect(r).not.toHaveTextContent("c2VjcmV0");
  });

  it("in an attribute is neither shown nor put into the form", async () => {
    show(Attributes, { read: '"c2VjcmV0"' });
    await pick("attributes.name", "0x0002");
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    expect(await screen.findByTestId("attribute-value")).not.toHaveTextContent("c2VjcmV0");
    expect((screen.getByLabelText("Key") as HTMLInputElement).value).toBe("");
    await fireEvent.click(screen.getByText("controller.form.as_json"));
    const json = screen.getByLabelText("controller.attributes.value") as HTMLInputElement;
    expect(json).toHaveAttribute("type", "password");
    expect(json.value).toBe("");
  });
});

describe("an attribute", () => {
  it("is chosen by name and written from the form", async () => {
    const { ui, sent } = show(Attributes, { read: "0" });
    await pick("attributes.name", "0x0000");
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    await screen.findByTestId("attribute-form");
    await choose("Mode", "1");
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ui.toastSpy.success).toHaveBeenCalledWith("controller.attributes.written"));
    expect(sent.find((s) => s.method === "PUT")?.body).toBe('{"endpoint":1,"cluster_hex":"0x0006","attribute_hex":"0x0000","value":1}');
    expect(ui.confirmSpy).not.toHaveBeenCalled();
  });

  it.each([["0x0001"], ["0xFFFD"]])("that is not writable (%s) offers no write", async (id) => {
    show(Attributes, { read: "3" });
    await pick("attributes.name", id);
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    expect(await screen.findByText("controller.attributes.read_only")).toBeInTheDocument();
    expect(screen.queryByTestId("attribute-form")).toBeNull();
  });

  it("whose value does not fit the model is edited as JSON", async () => {
    show(Attributes, { read: '"odd"' });
    await pick("attributes.name", "0x0000");
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    expect(((await screen.findByLabelText("controller.attributes.value")) as HTMLInputElement).value).toBe('"odd"');
  });

  it("that needs administrator rights is asked about before it is written", async () => {
    const { ui, sent } = show(Attributes, { read: '"AAAA"', confirm: false });
    await pick("attributes.name", "0x0002");
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    await screen.findByTestId("attribute-form");
    await choose('controller.form.encoding_of:{"field":"Key"}', "hex");
    await type("Key", "00ff");
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ui.confirmSpy).toHaveBeenCalledTimes(1));
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
  });
});

describe("a request that ended in success without an answer", () => {
  async function typePin() {
    await fireEvent.click(screen.getByLabelText('controller.form.include:{"field":"pinCode"}'));
    await choose('controller.form.encoding_of:{"field":"pinCode"}', "text");
    await type("pinCode", "4711");
  }
  async function unanswered(page: Component<any>, read?: string) {
    const at = show(page, { read });
    const ends: (() => void)[] = [];
    fakeWake(at.ui).wake.run = (_, request, settle) => {
      void request(at.ui.client, "op-1").catch(() => {});
      ends.push(() => settle?.());
      return new Promise<never>(() => {});
    };
    cleanup();
    const open = () => render(Harness, { ui: at.ui, page, pageProps: at.pageProps });
    open();
    return { ...at, ends, open };
  }

  it.each([false, true])("is no unsaved command any more, and its secret is gone: left %s", async (left) => {
    const { ui, ends, open } = await unanswered(Commands);
    await pick("commands.command", "0x0001");
    await typePin();
    await sendIt();
    await waitFor(() => expect(ends).toHaveLength(1));
    if (left) cleanup();
    expect(ui.unsaved.any()).toBe(true);
    ends[0]();
    expect(ui.unsaved.any()).toBe(false);
    if (left) open();
    await waitFor(() => expect(screen.queryByDisplayValue("4711")).toBeNull());
  });

  it("leaves the form of another command alone", async () => {
    const { ui, ends } = await unanswered(Commands);
    await pick("commands.command", "0x0001");
    await typePin();
    await sendIt();
    await waitFor(() => expect(ends).toHaveLength(1));
    await choose("controller.commands.command", "0x0002");
    await type("node", "7");
    ends[0]();
    expect(ui.unsaved.any()).toBe(true);
    expect(box("node")).toHaveValue("7");
  });

  it.each([false, true])("is no unsaved value any more: left %s", async (left) => {
    const { ui, ends } = await unanswered(Attributes, "0");
    await pick("attributes.name", "0x0000");
    await fireEvent.click(screen.getByText("controller.attributes.read"));
    await waitFor(() => expect(screen.getByLabelText("Mode")).toBeInTheDocument());
    await choose("Mode", "1");
    await fireEvent.click(screen.getByText("controller.attributes.write"));
    await waitFor(() => expect(ends).toHaveLength(1));
    if (left) cleanup();
    expect(ui.unsaved.any()).toBe(true);
    ends[0]();
    expect(ui.unsaved.any()).toBe(false);
  });
});

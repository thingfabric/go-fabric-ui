// SPDX-License-Identifier: Apache-2.0
// Copyright (C) 2026 The go-fabric-ui Authors.

// @vitest-environment happy-dom
// The link operations while the admin right is missing for a moment, after a
// sign-out, and of two controllers behind one proxy.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { body, testUI } from "../../../../test/support";
import { NoAnswerError, type ControllerStatus, type LinkPlan } from "../../../api/client";
import { linkRemovalKey, linkRunKey } from "../../../controller-store.svelte";
import { linkRemovalOf } from "./link-removal.svelte";
import { linkRunOf } from "./link-run.svelte";

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  document.querySelector("base")?.remove();
});

const SOURCE = { node_id_hex: "0000000000000011", endpoint: 1 };
const TARGET = { node_id_hex: "0000000000000012", endpoint: 1, clusters_hex: ["0x0006"] };
const PLAN = { plan: "p", changes: [] } as unknown as LinkPlan;
const succeeded = { unknown_nodes: [], changes: [] } as never;

async function host() {
  const ui = testUI();
  const session = { admin: true };
  ui.client.controllerStatus = async () => ({ ...body<ControllerStatus>("controller-status.200"), csrf_token: undefined, admin: session.admin });
  ui.client.controllerNodes = async () => ({ nodes: [] });
  const asked = vi.fn();
  ui.client.linkOperation = async (operation) => {
    asked(operation);
    return { progress: { operation, phase: "started", seq: 1 } } as never;
  };
  await ui.controller.loadStatus();
  const right = async (admin: boolean) => {
    session.admin = admin;
    await ui.controller.loadStatus();
  };
  return { ui, asked, right, run: linkRunOf(ui.client, ui.controller), removal: linkRemovalOf(ui.client, ui.controller) };
}

describe("a link operation", () => {
  it("is not shown without the admin right, is not asked for, and is followed on with it", async () => {
    const { ui, run, asked, right } = await host();
    ui.client.createLinks = () => Promise.reject(new NoAnswerError("network", { kind: "link_operation", method: "POST", path: "/controller/links", write: true }));
    await run.create(SOURCE, [TARGET], PLAN);
    const { operation } = run.record!;
    await right(false);
    expect([run.record, run.rows, run.failure]).toEqual([null, [], null]);
    expect(sessionStorage.getItem(linkRunKey(ui.client.baseUrl))).toContain(operation);
    asked.mockClear();
    await vi.advanceTimersByTimeAsync(4000);
    expect(asked).not.toHaveBeenCalled();
    await right(true);
    await vi.advanceTimersByTimeAsync(11_000);
    expect([run.record?.operation, run.phase]).toEqual([operation, "running"]);
    expect(asked).toHaveBeenCalledWith(operation);
    ui.reset();
    expect([run.record, sessionStorage.length]).toEqual([null, 0]);
  });

  it("offers the rest of a removal that went on without the right, and sends none of it", async () => {
    const { ui, removal, right } = await host();
    const answers: ((r: never) => void)[] = [];
    ui.client.removeLinks = () => new Promise((ok) => answers.push(ok as never));
    removal.start([{ source: SOURCE }, { source: TARGET }] as never, () => {});
    await right(false);
    answers[0](succeeded);
    await vi.advanceTimersByTimeAsync(0);
    expect([answers.length, removal.active, removal.offered]).toEqual([1, false, false]);
    await right(true);
    expect([removal.active, removal.offered]).toEqual([true, true]);
    removal.again();
    expect(answers).toHaveLength(2);
    removal.close();
  });
});

describe("the records of two controllers on one origin", () => {
  it("are kept apart by the address the API resolves to", () => {
    const at = (href: string) => {
      const base = document.querySelector("base") ?? document.head.appendChild(document.createElement("base"));
      base.href = href;
      return [linkRunKey("./api/v1"), linkRemovalKey("./api/v1")];
    };
    const one = at("http://ha.local/ingress/one/");
    const two = at("http://ha.local/ingress/two/");
    expect(one[0]).not.toBe(two[0]);
    expect(one[1]).not.toBe(two[1]);
    expect(at("http://ha.local/ingress/one/index.html")).toEqual(one);
  });
});

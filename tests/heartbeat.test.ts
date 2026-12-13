import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { heartbeat, heartbeatAgents } from "../scripts/agents.js";

const token = () => "tk_" + randomBytes(32).toString("hex");
const env = {
  TRAGENTICS_CALLER_UUID: randomUUID(),
  TRAGENTICS_TARGET_UUID: randomUUID(),
  TRAGENTICS_AGENT_TOKEN: token(),
  TRAGENTICS_TARGET_TOKEN: token(),
};

afterEach(() => vi.restoreAllMocks());

it("uses each agent's own UUID and token for separate online heartbeats", async () => {
  const send = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response("denied", { status: 401 }));
  const results = await heartbeat(heartbeatAgents(env));
  expect(results).toEqual([
    { role: "caller", ok: true, status: 204 },
    { role: "target", ok: false, status: 401 },
  ]);
  expect(send).toHaveBeenCalledTimes(2);
  for (const [index, [url, init]] of send.mock.calls.entries()) {
    const id =
      index === 0 ? env.TRAGENTICS_CALLER_UUID : env.TRAGENTICS_TARGET_UUID;
    const key =
      index === 0 ? env.TRAGENTICS_AGENT_TOKEN : env.TRAGENTICS_TARGET_TOKEN;
    expect(url).toBe(`https://tragentics.com/api/agents/${id}/heartbeat`);
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    expect(init?.signal).toBeDefined();
    expect(init?.body).toBe('{"status":"online"}');
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization") === "Bearer " + key).toBe(true);
    expect(headers.get("content-type")).toBe("application/json");
  }
});

it("isolates request failures and discards upstream error details", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new Error(env.TRAGENTICS_AGENT_TOKEN))
    .mockResolvedValueOnce(new Response(env.TRAGENTICS_TARGET_TOKEN));
  expect(await heartbeat(heartbeatAgents(env))).toEqual([
    { role: "caller", ok: false, status: "request failed" },
    { role: "target", ok: true, status: 200 },
  ]);
});

it("fails closed on missing tokens, permanent IDs or duplicate identities", () => {
  for (const override of [
    { TRAGENTICS_TARGET_TOKEN: undefined },
    { TRAGENTICS_AGENT_TOKEN: randomBytes(32).toString("hex") },
    { TRAGENTICS_CALLER_UUID: "agt-example" },
    { TRAGENTICS_TARGET_UUID: env.TRAGENTICS_CALLER_UUID },
    { TRAGENTICS_TARGET_TOKEN: env.TRAGENTICS_AGENT_TOKEN },
  ])
    expect(() => heartbeatAgents({ ...env, ...override })).toThrow();
});

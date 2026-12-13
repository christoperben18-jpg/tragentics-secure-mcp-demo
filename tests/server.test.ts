import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { settings } from "../src/config.js";
import { connect, relay, verify } from "../scripts/client.js";

const secret = () => randomBytes(32).toString("hex");
const token = secret();
const logs: string[] = [];
const cleanup: Array<() => Promise<void>> = [];
it("keeps the health probe independent of authentication and MCP quotas", async () => {
  const { url } = await start(1);
  for (const expected of [401, 429]) {
    const health = await fetch(new URL("/health", url));
    expect(health.status).toBe(200);
    expect(health.headers.get("cache-control")).toBe("no-store");
    expect(await health.json()).toEqual({ status: "ok" });
    expect((await fetch(url, { method: "POST" })).status).toBe(expected);
  }
});
it("rejects ambiguous duplicate Authorization headers", async () => {
  const target = await start();
  const req = request(target.url, {
    method: "POST",
    headers: {
      Authorization: [target.headers.Authorization, "Bearer " + secret()],
    },
  });
  const response = once(req, "response");
  req.end();
  const [res] = await response;
  res.resume();
  expect(res.statusCode).toBe(401);
});

it("refuses redirects before a bearer can reach another path", async () => {
  const paths: string[] = [];
  const redirect = createServer((req, res) => {
    paths.push(req.url ?? "");
    res.writeHead(307, { Location: "/unexpected" }).end();
  }).listen(0, "127.0.0.1");
  await once(redirect, "listening");
  try {
    const address = redirect.address();
    if (!address || typeof address === "string") throw Error();
    const target = {
      url: new URL("http://127.0.0.1:" + address.port + "/mcp"),
      headers: { Authorization: "Bearer " + token },
    };
    await expect(connect(target)).rejects.toThrow();
    expect(paths).toEqual(["/mcp"]);
  } finally {
    redirect.close();
    redirect.closeAllConnections();
  }
});
it("exercises the private SDK flow with a simulated credential-injecting proxy", async () => {
  const backend = await start();
  const agent = "tk_" + secret();
  const target = relay({
    TRAGENTICS_CONNECTION_ID: "connection",
    TRAGENTICS_AGENT_TOKEN: agent,
  });
  const direct = globalThis.fetch;
  const methods: string[] = [];
  const proxy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (url, init) => {
      expect(String(url)).toBe(target.url.href);
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe("Bearer " + agent);
      expect(headers.get("x-tragentics-protocol")).toBe("mcp");
      expect(headers.get("accept")).toContain("text/event-stream");
      headers.set("authorization", backend.headers.Authorization);
      methods.push(JSON.parse(String(init?.body)).method);
      return direct(backend.url, { ...init, headers });
    });
  try {
    await verify(target);
  } finally {
    proxy.mockRestore();
  }
  expect(methods).toEqual([
    "initialize",
    "notifications/initialized",
    "tools/list",
    "tools/call",
    "tools/call",
    "tools/call",
  ]);
  expect(logs.join("")).not.toContain(agent);
});
async function start(limit = 60, origin?: string) {
  const app = createApp(
    settings.parse({
      ENDPOINT_TOKEN: token,
      RATE_LIMIT: limit,
      ALLOWED_ORIGIN: origin,
    }),
    (line) => logs.push(line),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  return {
    url: new URL("http://127.0.0.1:" + address.port + "/mcp"),
    headers: { Authorization: "Bearer " + token },
  };
}
afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn();
  expect(logs.join("")).not.toContain(token);
  logs.length = 0;
});
it("negotiates MCP, lists tools and verifies all three results", async () => {
  await verify(await start());
  expect(logs.filter((line) => JSON.parse(line).outcome === "ok")).toHaveLength(
    3,
  );
});
it("rejects malformed arguments and handles missing records", async () => {
  const client = await connect(await start());
  try {
    for (const [name, args] of [
      ["get_invoice", { id: "x" }],
      ["list_invoices", { status: "void" }],
      ["get_invoice_summary", { extra: true }],
    ] as const) {
      await expect(
        client.callTool({ name, arguments: args }),
      ).resolves.toMatchObject({ isError: true });
    }
    expect(
      await client.callTool({
        name: "get_invoice",
        arguments: { id: "INV-9999" },
      }),
    ).toMatchObject({
      isError: true,
      content: [{ text: '{"error":"Invoice not found"}' }],
    });
  } finally {
    await client.close();
  }
});
it("limits even unauthenticated traffic and never logs caller data", async () => {
  const { url } = await start(2);
  const wrong = secret();
  for (const [credential, status] of [
    ["", 401],
    [wrong, 401],
    [token, 429],
  ] as const) {
    const res = await fetch(url + "?key=" + wrong, {
      method: "POST",
      headers: credential ? { Authorization: "Bearer " + credential } : {},
    });
    expect(res.status).toBe(status);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(await res.text()).not.toContain(wrong);
  }
  expect(logs.join("")).not.toContain(wrong);
  expect(new Set(logs.map((l) => JSON.parse(l).requestId)).size).toBe(3);
});
it("blocks origins, malformed JSON, oversized requests and unsupported streams", async () => {
  const { url, headers } = await start();
  expect((await fetch(url, { headers })).status).toBe(405);
  for (const [body, status] of [
    ["{}", 403],
    ["{" + token, 400],
    [" ".repeat(17000), 413],
  ] as const) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        ...(status === 403 ? { Origin: "https://example.org" } : {}),
      },
      body,
    });
    expect(res.status).toBe(status);
    expect(await res.text()).not.toContain(token);
  }
});
it("separates private proxy authentication from public protocol invocation", () => {
  const agent = "tk_" + secret();
  const env = {
    TRAGENTICS_AGENT_TOKEN: agent,
    TRAGENTICS_CONNECTION_ID: "conn-test",
    TRAGENTICS_TARGET_ID: "agt-test",
    ENDPOINT_TOKEN: token,
  };
  const target = relay(env);
  expect(target.url.href).toBe("https://tragentics.com/api/proxy/conn-test");
  expect(target.headers).toEqual({
    Authorization: "Bearer " + agent,
    "X-Tragentics-Protocol": "mcp",
  });
  expect(relay(env, true).url.href).toBe(
    "https://tragentics.com/api/mcp/agents/agt-test/call",
  );
  expect(relay(env, true).headers).toEqual({});
  expect(settings.safeParse({ ENDPOINT_TOKEN: agent }).success).toBe(false);
  expect(() =>
    relay({ ...env, TRAGENTICS_CONNECTION_ID: "../other" }),
  ).toThrow();
  expect(() => relay({})).toThrow();
});

const protocol = "2025-11-25";
const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
async function post(
  target: Awaited<ReturnType<typeof start>>,
  message: unknown,
  extra: Record<string, string> = {},
) {
  return fetch(target.url, {
    method: "POST",
    headers: {
      ...target.headers,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": protocol,
      ...extra,
    },
    body: JSON.stringify(message),
  });
}

it("negotiates the requested revision and acknowledges notifications without a body", async () => {
  const target = await start();
  const init = await post(target, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: protocol,
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    },
  });
  expect(init.status).toBe(200);
  expect(init.headers.has("mcp-session-id")).toBe(false);
  expect(await init.json()).toMatchObject({
    id: 1,
    result: { protocolVersion: protocol, capabilities: { tools: {} } },
  });
  const ack = await post(target, {
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  expect(ack.status).toBe(202);
  expect(await ack.text()).toBe("");
});

it("rejects invalid negotiation, unsupported bodies and batched calls", async () => {
  const target = await start();
  expect(
    (await post(target, list, { Accept: "application/json" })).status,
  ).toBe(406);
  expect(
    (await post(target, list, { "Content-Type": "text/plain" })).status,
  ).toBe(415);
  const bad = await post(target, list, { "MCP-Protocol-Version": token });
  expect(bad.status).toBe(400);
  expect(await bad.text()).not.toContain(token);
  const batch = await post(target, [list, { ...list, id: 2 }]);
  expect(batch.status).toBe(400);
  expect(await batch.json()).toMatchObject({ error: { code: -32600 } });
});

it("advertises only the three strict read-only tools", async () => {
  const client = await connect(await start());
  try {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_invoice",
      "get_invoice_summary",
      "list_invoices",
    ]);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: true,
        openWorldHint: false,
      });
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  } finally {
    await client.close();
  }
});

it("returns every invoice once and reconciles status totals in cents", async () => {
  const target = await start();
  async function read(name: string, args: Record<string, string> = {}) {
    const res = await post(target, {
      ...list,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const body = await res.json();
    expect(body.result.isError).toBe(false);
    return JSON.parse(body.result.content[0].text);
  }
  const all = await read("list_invoices");
  expect(all).toHaveLength(4);
  expect(new Set(all.map((item: { id: string }) => item.id)).size).toBe(4);
  const summary = await read("get_invoice_summary");
  expect(summary).toEqual({
    count: 4,
    currency: "USD",
    totalCents: 30000,
    byStatusCents: { paid: 17500, pending: 8000, overdue: 4500 },
  });
  for (const status of ["paid", "pending", "overdue"]) {
    const rows = await read("list_invoices", { status });
    expect(rows).toEqual(
      all.filter((item: { status: string }) => item.status === status),
    );
    expect(
      rows.reduce(
        (n: number, item: { amountCents: number }) => n + item.amountCents,
        0,
      ),
    ).toBe(summary.byStatusCents[status]);
  }
});

it("keeps unknown tool names and rejected arguments out of audit and error details", async () => {
  const target = await start();
  const marker = secret();
  for (const name of [marker, "get_invoice"]) {
    const response = await post(target, {
      ...list,
      method: "tools/call",
      params: { name, arguments: { id: marker } },
    });
    const body = await response.text();
    expect(body).not.toContain(marker);
    if (name === marker) expect(JSON.parse(body).error.code).toBe(-32602);
    else expect(JSON.parse(body).result.isError).toBe(true);
    expect(logs.map((line) => JSON.parse(line).requestId)).toContain(
      response.headers.get("x-request-id"),
    );
  }
  expect(logs.join("")).not.toContain(marker);
});

it("allows only the configured browser origin and ignores spoofed forwarding headers", async () => {
  const origin = "https://inspector.example";
  const target = await start(2, origin);
  expect(
    (
      await post(target, list, {
        Origin: origin,
        "X-Forwarded-For": "192.0.2.1",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await post(target, list, {
        Origin: origin + ".invalid",
        "X-Forwarded-For": "192.0.2.2",
      })
    ).status,
  ).toBe(403);
  const limited = await post(target, list, { "X-Forwarded-For": "192.0.2.3" });
  expect(limited.status).toBe(429);
  expect(limited.headers.has("retry-after")).toBe(true);
});

it("rejects unsafe environment settings and defaults to loopback", () => {
  expect(settings.parse({ ENDPOINT_TOKEN: token }).HOST).toBe("127.0.0.1");
  for (const invalid of [
    { ENDPOINT_TOKEN: undefined },
    { ENDPOINT_TOKEN: "short" },
    { HOST: "example.org" },
    { PORT: 65536 },
    { RATE_LIMIT: 0 },
    { ALLOWED_ORIGIN: "*" },
    { ALLOWED_ORIGIN: "https://example.org/path" },
  ]) {
    expect(
      settings.safeParse({ ENDPOINT_TOKEN: token, ...invalid }).success,
    ).toBe(false);
  }
});

it("fails closed when the proxy does not replace the agent token", async () => {
  const backend = await start();
  const agent = "tk_" + secret();
  const response = await post(backend, list, {
    Authorization: "Bearer " + agent,
  });
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe("Bearer");
  expect(logs.join("")).not.toContain(agent);
});

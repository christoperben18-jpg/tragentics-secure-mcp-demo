import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import { endpointToken } from "../src/config.js";
import { agentToken } from "./agents.js";

export type Target = { url: URL; headers: Record<string, string> };
export function local(env: NodeJS.ProcessEnv): Target {
  const port = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(3000)
    .parse(env.PORT);
  return {
    url: new URL("http://127.0.0.1:" + port + "/mcp"),
    headers: {
      Authorization: "Bearer " + endpointToken.parse(env.ENDPOINT_TOKEN),
    },
  };
}
export function relay(env: NodeJS.ProcessEnv, external = false): Target {
  const base = "https://tragentics.com/api/";
  if (external) {
    const id = z
      .string()
      .regex(/^agt-[a-zA-Z0-9-]+$/)
      .parse(env.TRAGENTICS_TARGET_ID);
    return { url: new URL(base + "mcp/agents/" + id + "/call"), headers: {} };
  }
  const id = z
    .string()
    .regex(/^[a-zA-Z0-9_-]+$/)
    .parse(env.TRAGENTICS_CONNECTION_ID);
  const token = agentToken.parse(env.TRAGENTICS_AGENT_TOKEN);
  return {
    url: new URL(base + "proxy/" + id),
    headers: {
      Authorization: "Bearer " + token,
      "X-Tragentics-Protocol": "mcp",
    },
  };
}
export async function connect(target: Target) {
  const client = new Client({ name: "invoice-probe", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(target.url, {
    requestInit: { headers: target.headers, redirect: "error" },
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.any([
          AbortSignal.timeout(10000),
          ...(init?.signal ? [init.signal] : []),
        ]),
      }),
  });
  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}
export async function verify(
  target: Target,
  stage: (name: string) => void = () => {},
) {
  stage("MCP initialization");
  const client = await connect(target);
  try {
    stage("tool discovery");
    const { tools } = await client.listTools();
    const cases = [
      [
        "get_invoice",
        { id: "INV-1001" },
        z.object({ id: z.literal("INV-1001"), amountCents: z.literal(12500) }),
      ],
      [
        "list_invoices",
        { status: "pending" },
        z.array(z.object({ status: z.literal("pending") })).length(1),
      ],
      [
        "get_invoice_summary",
        {},
        z.object({
          currency: z.literal("USD"),
          count: z.literal(4),
          totalCents: z.literal(30000),
          byStatusCents: z.object({
            paid: z.literal(17500),
            pending: z.literal(8000),
            overdue: z.literal(4500),
          }),
        }),
      ],
    ] as const;
    if (tools.length !== cases.length) throw Error("Unexpected tool count");
    for (const [name, args, schema] of cases) {
      if (
        !tools.some(
          (t) => t.name === name && t.annotations?.readOnlyHint === true,
        )
      )
        throw Error("Missing read-only tool");
      stage(name);
      const result = await client.callTool({ name, arguments: args });
      if (result.isError || !Array.isArray(result.content))
        throw Error("Tool failed");
      schema.parse(JSON.parse(result.content[0].text));
    }
  } finally {
    await client.close();
  }
}
export async function run(resolve: () => Target) {
  let stage = "configuration";
  try {
    await verify(resolve(), (name) => {
      stage = name;
      console.log(`Checking ${stage}...`);
    });
    console.log(
      "Initialization, discovery and all three fixture checks passed.",
    );
  } catch {
    console.error(
      `Probe failed during ${stage}. Check configuration, endpoint availability, MCP headers and audit events.`,
    );
    process.exitCode = 1;
  }
}

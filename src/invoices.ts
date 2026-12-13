import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ErrorCode,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

const invoices = [
  {
    id: "INV-1001",
    customer: "Juniper Labs",
    status: "paid",
    amountCents: 12500,
  },
  {
    id: "INV-1002",
    customer: "Orchid Works",
    status: "pending",
    amountCents: 8000,
  },
  {
    id: "INV-1003",
    customer: "Cedar Studio",
    status: "overdue",
    amountCents: 4500,
  },
  {
    id: "INV-1004",
    customer: "Cedar Studio",
    status: "paid",
    amountCents: 5000,
  },
] as const;
const statusSchema = z.enum(["paid", "pending", "overdue"]);

function result(value: unknown, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    isError,
  };
}

type Audit = (
  tool: string,
  outcome: "ok" | "invalid" | "missing" | "rejected",
) => void;

function tool<T>(
  name: string,
  description: string,
  schema: z.ZodType<T>,
  read: (input: T) => unknown,
) {
  return {
    definition: {
      name,
      description,
      inputSchema: { ...z.toJSONSchema(schema), type: "object" as const },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    call(args: unknown, audit: Audit) {
      const parsed = schema.safeParse(args);
      if (!parsed.success) {
        audit(name, "invalid");
        return result(
          { error: "Invalid tool arguments. Check the input schema." },
          true,
        );
      }
      const value = read(parsed.data);
      if (value === undefined) {
        audit(name, "missing");
        return result({ error: "Invoice not found" }, true);
      }
      audit(name, "ok");
      return result(value);
    },
  };
}

const tools = [
  tool(
    "get_invoice",
    "Look up one synthetic USD invoice by ID",
    z.strictObject({ id: z.string().regex(/^INV-[0-9]{4}$/) }),
    ({ id }) => invoices.find((invoice) => invoice.id === id),
  ),
  tool(
    "list_invoices",
    "List synthetic USD invoices, optionally by payment status",
    z.strictObject({ status: statusSchema.optional() }),
    ({ status }) =>
      invoices.filter((invoice) => !status || status === invoice.status),
  ),
  tool(
    "get_invoice_summary",
    "Total USD cents across all invoices and by status",
    z.strictObject({}),
    () => {
      const byStatusCents = { paid: 0, pending: 0, overdue: 0 };
      let totalCents = 0;
      for (const invoice of invoices) {
        byStatusCents[invoice.status] += invoice.amountCents;
        totalCents += invoice.amountCents;
      }
      return {
        currency: "USD",
        count: invoices.length,
        totalCents,
        byStatusCents,
      };
    },
  ),
];

export function invoiceServer(audit: Audit) {
  const server = new Server(
    { name: "invoice-reader", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => tool.definition),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const selected = tools.find((tool) => tool.definition.name === params.name);
    if (!selected) {
      audit("unknown", "rejected");
      throw new McpError(ErrorCode.InvalidParams, "Unknown tool");
    }
    return selected.call(params.arguments ?? {}, audit);
  });
  return server;
}

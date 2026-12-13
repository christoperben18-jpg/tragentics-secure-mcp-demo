# Local development and MCP examples

Start with the [local setup](../README.md#run-locally). For a compiled run, use `npm run build` then `node --env-file=.env dist/main.js`. The production command `npm start` expects runtime environment variables.

## Server configuration

The server reads `.env` in development. Keep caller credentials in a separate ignored `.env.relay` file. Never commit either file.

| Server setting | Default or rule |
| --- | --- |
| ENDPOINT_TOKEN | Required, 32–256 URL-safe alphanumeric, underscore or hyphen characters. The agent prefix `tk_` is rejected. Generate 32 random bytes as above. |
| HOST | `127.0.0.1` or explicitly `0.0.0.0` for containers |
| PORT | 3000, range 1–65535 |
| RATE_LIMIT | 60 requests per minute per peer IP, range 1–10000 |
| ALLOWED_ORIGIN | Unset denies all supplied Origin headers. Optional single exact HTTP(S) origin without a trailing slash. Non-browser requests can omit Origin. |

## MCP Inspector

Follow the [official Inspector prerequisites](https://modelcontextprotocol.io/docs/tools/inspector) for its current Node patch requirements. Run `npx @modelcontextprotocol/inspector` locally and open its session URL. Choose Streamable HTTP through the Inspector proxy, enter `http://127.0.0.1:3000/mcp` and configure the Authorization header with Bearer followed by a space and the local endpoint token. Keep the session URL and token private. Connect, list tools and run the examples below. If the proxy forwards an Origin, allow only that exact local origin and restart. Direct cross-origin browser calls are unsupported.

## Tool examples

After initialization, send JSON-RPC over POST with JSON content type and `Accept: application/json, text/event-stream`. These are complete request bodies paired with the decoded JSON inside `result.content[0].text`. All money is in USD cents.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_invoice","arguments":{"id":"INV-1001"}}}
```
```json
{"id":"INV-1001","customer":"Juniper Labs","status":"paid","amountCents":12500}
```

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_invoices","arguments":{"status":"pending"}}}
```
```json
[{"id":"INV-1002","customer":"Orchid Works","status":"pending","amountCents":8000}]
```

Omit status for all records. Valid statuses are paid, pending and overdue.

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_invoice_summary","arguments":{}}}
```
```json
{"currency":"USD","count":4,"totalCents":30000,"byStatusCents":{"paid":17500,"pending":8000,"overdue":4500}}
```

IDs follow `INV-` plus four digits. A missing invoice, invalid ID format, unsupported status or extra argument produces a tool result with `isError: true`. Unknown tool names produce JSON-RPC error -32602. See [MCP tool error handling](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).

The tested [Streamable HTTP contract](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) uses revision `2025-11-25`. The SDK handles version negotiation. Send the negotiated `MCP-Protocol-Version` on subsequent requests. An unsupported version header or batch receives 400. The initialized notification receives 202 with an empty body. GET and DELETE receive 405 after authentication. No session ID is required.

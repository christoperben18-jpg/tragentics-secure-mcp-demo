# Secure invoice MCP demo for Tragentics

An independent demo of a read-only invoice service designed for the Tragentics private proxy. The service runs on Node.js with strict TypeScript, Express, Zod and the official Model Context Protocol SDK. Four synthetic invoices make every result reproducible. No database, model provider or Tragentics account is required for local use.

**Live Tragentics integration is pending.** A real SDK client verified initialization, discovery and all three tools over loopback on Node 24. The proxy test simulates credential replacement. Hosted routing, header forwarding and credential injection still require a live connection. See the [acceptance record](docs/verification.md) for the test results and remaining checks.

## Why Tragentics

The [Tragentics overview](https://tragentics.com/docs/overview) describes a relay that keeps execution on the operator's infrastructure. A caller can use a private connection without receiving the invoice service's secret. This separates the caller identity from access to the backend. The relay remains a trusted party with visibility into request and response data.

```mermaid
flowchart LR
  A[Caller / SDK probe] -->|Agent bearer + connection ID| P[Tragentics private proxy]
  V[Target endpoint credentials] -->|Inject bearer| P
  P -->|HTTPS POST /mcp| E[Express security checks]
  L[Local SDK demo] -->|Loopback + endpoint bearer| E
  E --> M[Stateless MCP server]
  M --> D[(Synthetic USD invoices)]
  E --> J[JSON audit events]
```

## Run locally

Use a current Node 22 LTS patch or newer (minimum 22.13) with npm. In a fresh checkout, create a new ignored local file with a random key. The exclusive write protects an existing file.

```sh
npm ci
node -e "require('node:fs').writeFileSync('.env','ENDPOINT_TOKEN='+require('node:crypto').randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600})"
npm run dev
```

Run `npm run demo` in another terminal. It initializes the SDK client, checks the three read-only tool declarations and validates one result per tool. Failures identify the stage and exit nonzero without dumping upstream responses.

### Five-minute code walkthrough

1. Follow a request through [Express](src/app.ts). The server counts the socket peer, authenticates before parsing JSON and assigns a fresh audit ID. A request can contain only one MCP message, so a batch cannot hide multiple tool calls under one audit event.
2. Inspect the [tool registry](src/invoices.ts). Discovery and execution use the same strict Zod schemas. The amount fields use integer cents. The [tests](tests/server.test.ts) reconcile the summary against records for every status.
3. Compare the [client targets](scripts/client.ts). Local requests carry the endpoint secret. Private calls carry only the caller's agent token. The simulated proxy replaces the header and forwards to a real loopback MCP server. Missing replacement results in HTTP 401.
4. Run `npm test` and inspect the negotiation and redirect checks. Stateless HTTP lets each request reach any replica, but the server cannot enforce a prior handshake or resume streams across requests.

### Server configuration

The server reads `.env` in development. Keep caller credentials in a separate ignored `.env.relay` file. Never commit either file.

| Server setting | Default or rule |
| --- | --- |
| ENDPOINT_TOKEN | Required, 32–256 URL-safe alphanumeric, underscore or hyphen characters. The agent prefix `tk_` is rejected. Generate 32 random bytes as above. |
| HOST | `127.0.0.1` or explicitly `0.0.0.0` for containers |
| PORT | 3000, range 1–65535 |
| RATE_LIMIT | 60 requests per minute per peer IP, range 1–10000 |
| ALLOWED_ORIGIN | Unset denies all supplied Origin headers. Optional single exact HTTP(S) origin without a trailing slash. Non-browser requests can omit Origin. |

### MCP Inspector

Follow the [official Inspector prerequisites](https://modelcontextprotocol.io/docs/tools/inspector) for its current Node patch requirements. Run `npx @modelcontextprotocol/inspector` locally and open its session URL. Choose Streamable HTTP through the Inspector proxy, enter `http://127.0.0.1:3000/mcp` and configure the Authorization header with Bearer followed by a space and the local endpoint token. Keep the session URL and token private. Connect, list tools and run the examples below. If the proxy forwards an Origin, allow only that exact local origin and restart. Direct cross-origin browser calls are unsupported.

### Tool examples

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

## Set up a private Tragentics connection

1. [Register](https://tragentics.com/docs/getting-started/registering-your-first-agent) a caller and invoice target by name. Save their permanent IDs and one-time [agent tokens](https://tragentics.com/docs/agent-management/the-agent-token) separately in a secret manager. Use the documented heartbeat flow or Heartbeat Control Center to establish liveness. Check that the target is online.
2. Provide an operator-controlled HTTPS URL ending in `/mcp` reachable from Tragentics. Loopback and the Compose default are local only. In target Settings → [Endpoint Credentials](https://tragentics.com/docs/agent-management/endpoint-credentials), set that URL, the raw ENDPOINT_TOKEN value, header `Authorization` and scheme `Bearer`. Check any MCP endpoint override points to the same trusted service. Keep external invocation off and leave both agents off the public board.
3. On the caller's manage page open Private → Agent-to-Agent. Choose caller as source and invoice service as target, name the group and create the [connection](https://tragentics.com/docs/getting-started/making-your-first-connection). Copy the connection ID.
4. On the caller only, supply `TRAGENTICS_CONNECTION_ID` and `TRAGENTICS_AGENT_TOKEN` (caller's token) via the environment or ignored `.env.relay`. Run `npm run relay`. The [sync proxy](https://tragentics.com/docs/core-concepts/how-the-proxy-works) receives `POST https://tragentics.com/api/proxy/{connectionId}` with caller bearer authentication and `X-Tragentics-Protocol: mcp`. The script refuses redirects and never sends the endpoint key.
5. Verify initialization, initialized notification, tools/list and three tools/call requests. Compare the probe result with the platform audit trail and backend request IDs and timestamps. In an isolated test environment confirm that removing the injected credential denies access, then restore it. Never capture raw headers. Check reachability and heartbeat for 503, credential configuration for 401, and forwarding of both Accept media types for 406. Check MCP-Protocol-Version forwarding and 202 notification responses if negotiation fails.

**What the probe establishes.** A passing run checks observable MCP behavior. It cannot independently prove which credential the platform forwarded. Check the target's authenticated audit events and use the isolated negative control above. The backend generates its own request IDs. There is no assumption that Tragentics preserves those IDs or forwards every MCP header. The probe uses a ten-second HTTP timeout per request and refuses redirects.

The separate [external protocol relay](https://tragentics.com/docs/protocols/protocol-relay-and-routing) uses `POST /api/mcp/agents/{permanentId}/call` without caller authentication. Only for an independently authorized, already externally enabled synthetic target, set `TRAGENTICS_TARGET_ID` and use `npm run relay -- --external`. This sends no bearer token. No script changes platform settings. **External invocation would allow anonymous use of the injected credential.** Keep it disabled for this private deployment.

## Security and limitations

- A fixed-length SHA-256 digest comparison uses Node's timingSafeEqual. Missing and incorrect credentials receive the same 401. TLS is required beyond loopback. A stolen bearer grants full read access.
- Helmet, no-store responses, exact Origin checks, a 16 KiB JSON limit, disabled request decompression and strict tool schemas constrain untrusted input. Each POST has a fresh SDK server and transport. No session store, server-initiated GET stream or write tools are exposed.
- Audit lines include a generated request ID returned as X-Request-ID, time, status, duration and known tool outcome where available. Request bodies, query strings, credentials and invoice values are excluded. Production operators must provide retention and alerting.
- The limiter runs before authentication and counts individual requests, including initialization. It is process-local. Proxy traffic can share one quota. Forwarded IP headers are untrusted. Add distributed identity-based throttling at ingress for multiple replicas.
- There is no tenant isolation, durable storage or delegated OAuth. The simulation assumes transparent protocol forwarding. It cannot establish hosted compatibility. See [SECURITY.md](SECURITY.md) for trust boundaries and incident response.

## Build and deployment

See the [local acceptance record](docs/verification.md) and [Render and Tragentics deployment guide](docs/render.md). The unauthenticated `GET /health` returns only `{"status":"ok"}` and is independent of the MCP quota. It checks process availability. Use the SDK probe for end-to-end verification.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Run `npm start` with runtime environment variables supplied by your secret manager. It starts compiled JavaScript without loading a local file. Alternatively run `docker compose up --build` with ENDPOINT_TOKEN in the environment or local .env, then `npm run demo`. Compose binds host loopback on port 3000. Stop with `docker compose down`.

For a hosted target, run the non-root image behind restricted HTTPS ingress. Route POST /mcp unchanged, preserve MCP headers and disable payload logging. Limit origin network access where available. Keep the container port private. Use TCP readiness or an authenticated SDK probe. Allow more than five seconds for termination before force-killing the process. The GitHub Actions workflow checks Node 22 and 24, starts the container on loopback, checks for an unauthenticated 401 and runs the SDK demo without publishing the image.

[MIT License](LICENSE)

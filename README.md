# Secure invoice MCP demo for Tragentics

An AI orchestrator can look up an invoice, filter by payment status and reconcile totals without holding the invoice service’s credential. This independent demo uses four synthetic invoices, a private Tragentics connection and a read-only MCP server on Render Free.

**Live integration passed.** Both agents returned HTTP 200 for heartbeats. The private relay completed MCP initialization, discovered the tools and passed all three invoice checks. [Verification record](docs/verification.md) · [Reproduce the live run](docs/render.md) · [Security boundaries](SECURITY.md)

## How a request travels

```mermaid
flowchart LR
  subgraph caller["Caller environment"]
    A["Invoice Orchestrator<br/>MCP SDK client"]
  end
  subgraph relay["Tragentics"]
    P["Private connection<br/>MCP routing"]
    V["Target endpoint<br/>credential store"]
    V -.->|Inject target bearer| P
  end
  subgraph render["Render Free · Secure Invoice Agent"]
    H["Express · POST /mcp<br/>Authenticate and rate limit"]
    M["Stateless MCP server<br/>Zod validation"]
    D[("Synthetic invoices<br/>USD cents")]
    L["JSON audit events"]
    H --> M --> D
    H -.->|Request ID and outcome| L
  end
  A -->|Caller bearer and connection ID| P
  P -->|HTTPS · endpoint bearer| H
  classDef managed fill:#e0f2fe,stroke:#0369a1,color:#0c4a6e
  classDef service fill:#dcfce7,stroke:#15803d,color:#14532d
  class P,V managed
  class H,M,D service
```

The SDK sends Streamable HTTP requests through the [private sync proxy](https://tragentics.com/docs/core-concepts/how-the-proxy-works) with `X-Tragentics-Protocol: mcp`. Tragentics authenticates the caller, resolves the connection and injects the target’s bearer credential. The relay can see invoice data. External invocation stays disabled.

| Tool | Example arguments | Expected fixture result |
| --- | --- | --- |
| `get_invoice` | `{"id":"INV-1001"}` | Juniper Labs · paid · $125.00 |
| `list_invoices` | `{"status":"pending"}` | One invoice · $80.00 |
| `get_invoice_summary` | `{}` | Four invoices · $300.00 total · $175 paid, $80 pending, $45 overdue |

## Run locally

Use Node.js 22.13+ and npm. No Tragentics account or database is needed. In a fresh checkout, generate an ignored local credential. The command refuses to overwrite an existing `.env`.

```sh
npm ci
node -e "require('node:fs').writeFileSync('.env','ENDPOINT_TOKEN='+require('node:crypto').randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600})"
npm run dev
```

In a second terminal, run `npm run demo`. It connects to `http://127.0.0.1:3000/mcp`, checks the three read-only declarations and validates each result. See [configuration, Inspector and JSON-RPC examples](docs/local.md).

```sh
npm test
npm run lint
npm run typecheck
npm run build
```

## Reproduce the live integration

Follow the [Render and Tragentics guide](docs/render.md) to configure the endpoint and private connection. Start `npm run heartbeat` on a trusted machine, warm the service with `GET /health`, then run `npm run relay` in another terminal. [Render Free](https://render.com/docs/free) can sleep after 15 idle minutes. A cold start can take about a minute, longer than the probe’s ten-second HTTP timeout.

## Design tradeoffs

- [Request handling](src/app.ts) authenticates before parsing, limits JSON to 16 KiB and records a server-generated request ID. Each POST carries one message and creates a fresh SDK transport. Replicas need no shared session state, but streams cannot resume across requests.
- [Tool definitions](src/invoices.ts) share strict schemas with discovery. Money stays in integer cents. [Tests](tests/server.test.ts) reconcile filtered results against the summary and check rejected requests.
- The Render service has a public HTTPS address. Anyone with its endpoint credential can read every record. The limiter is process-local and proxied callers can share a quota. Real financial data would require tenant authorization, managed secret rotation, distributed quotas and protected audit storage.

[MIT license](LICENSE)

# Local acceptance record

**PASS — 2026-12-13.** Windows, Node 24.18.1, npm 12.0.2, official MCP SDK 1.32.2. The test used the local working tree. No remote service was created or called for MCP testing.

## Compiled service

At 13:19:06 UTC a test harness started `node dist/main.js` with `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=10000` and an ephemeral 32-byte random secret encoded as hex. The child emitted a ready event on port 10000. An SDK Client using StreamableHTTPClientTransport connected to `http://127.0.0.1:10000/mcp`. The harness checked full fixture values, inspected captured server output and stopped the child.

| Check | Observed result | Verdict |
| --- | --- | --- |
| GET /health without a token | HTTP 200, `{"status":"ok"}` | PASS |
| POST /mcp without credentials | HTTP 401, Bearer challenge | PASS |
| POST /mcp with a different random token | HTTP 401, Bearer challenge | PASS |
| initialize | HTTP 200, MCP 2025-11-25, invoice-reader 1.0.0 | PASS |
| notifications/initialized | HTTP 202 | PASS |
| tools/list | Exactly get_invoice, list_invoices and get_invoice_summary | PASS |
| get_invoice with INV-1001 | Juniper Labs, paid, 12500 cents | PASS |
| list_invoices with pending | One row, INV-1002, Orchid Works, 8000 cents | PASS |
| get_invoice_summary | USD, 4 invoices, 30000 cents total, 17500 paid, 8000 pending, 4500 overdue | PASS |
| Invalid ID `bad`, status `void`, extra summary field `extra: true` | Each returned `isError: true` with `Invalid tool arguments. Check the input schema.` | PASS |
| Credential check | Neither test credential appeared in captured server output | PASS |

## Automated checks

| Command or check | Observed result |
| --- | --- |
| `npm ls --depth=0` and `npm ls --all --json` | 13 direct dependencies, full dependency tree exit 0 |
| `npm test` | Vitest 4.1.12, 17 passed in 1 file, 1.16 seconds, exit 0 |
| `npm run lint` | ESLint exit 0 |
| `npm run typecheck` | TypeScript exit 0 |
| `npm run build` | Production compilation exit 0, dist/main.js present |
| Blueprint | Parsed YAML and validated with Ajv 2020 and formats against [Render's JSON schema](https://render.com/schema/render.yaml.json). Valid, no schema errors |
| Dockerfile | Static review passed. Checked install, build, dev dependency pruning, runtime host, non-root user, compiled entry point and absence of an embedded credential. Build context excludes environment files |

For repeat checks, follow the [local setup](../README.md#run-locally), run the commands above, start the build with `node --env-file=.env dist/main.js` and run `npm run demo` in another terminal. Set PORT=10000 in the local file to match this run. The demo checks the positive path. Vitest covers the negative cases and a simulated credential-injecting proxy.

## Unverified

Docker and Podman were unavailable. No image build or container runtime check was executed locally. The workflow defines the Compose smoke test. Hosted CI, Render provisioning, public HTTPS health checks and live Tragentics routing remain untested. The local run deliberately used loopback. See [deployment checks](render.md).

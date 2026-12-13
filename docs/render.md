# Render deployment and Tragentics setup

These steps are for an approved deployment. Applying the Blueprint creates a **public HTTPS web service**. The health route is public and the MCP route requires a bearer token. Tragentics private routing does not make the Render URL network-private. Use synthetic data only.

## 1. Prepare the service

1. Review the [acceptance record](verification.md). On a Docker host, use a fresh local endpoint token as described in the [README](../README.md#run-locally). Run `docker compose up --build -d`, check `curl -fsS http://127.0.0.1:3000/health`, run `npm run demo`, then `docker compose down`. Resolve failures before deployment.
2. Generate an independent **production** secret in a password manager using 32 cryptographically random bytes encoded as 64 hex characters. Save it as the target endpoint credential. Keep it out of Git, shell arguments, build instructions and logs.
3. After approval, make the reviewed repository available to Render through a connected Git provider. Include [render.yaml](../render.yaml), Dockerfile, .dockerignore and package-lock.json at the root. A private repository is sufficient.
4. In the [Render Dashboard](https://dashboard.render.com/), choose **New → Blueprint**, connect the repository, choose the reviewed branch, enter a Blueprint name and use `render.yaml` at the repository root. Supply the raw secret when prompted for ENDPOINT_TOKEN. Review the proposed service and costs. Choose **Deploy Blueprint** only when authorized. See [Render Blueprints](https://render.com/docs/infrastructure-as-code) and the [Blueprint reference](https://render.com/docs/blueprint-spec).
5. Service auto-deploys are off. Separately disable Blueprint Auto Sync in the Blueprint settings to require manual review of later infrastructure changes. For secret rotation, update the service environment directly and coordinate the same change in Tragentics. Render only prompts for `sync: false` values during initial creation.

| Setting | Value |
| --- | --- |
| Runtime | Docker, root Dockerfile, default image command `node dist/main.js` |
| HOST | `0.0.0.0` via Blueprint and Dockerfile |
| PORT | Leave unset in the Blueprint. Render supplies it, normally 10000. Docker EXPOSE 3000 documents the local default and does not bind the application |
| NODE_ENV | `production` in the runtime image |
| RATE_LIMIT | 60 per minute per socket peer. Render ingress may share this quota across callers |
| ENDPOINT_TOKEN | Required secret, entered without the Bearer prefix |
| ALLOWED_ORIGIN | Leave unset for server-to-server traffic. Only configure an exact trusted origin if needed |
| Tragentics credentials | None on Render. Keep them in the caller or heartbeat runtime |

The Blueprint selects the [free plan](https://render.com/docs/free) for the demo. It can sleep after 15 minutes of inactivity. Warm it with a health request before the ten-second relay probe. For predictable availability choose an always-on instance after cost approval. See [Render port binding](https://render.com/docs/web-services) and [Docker environment handling](https://render.com/docs/docker).

## 2. Verify the hosted service

Copy the actual HTTPS service URL from Render, without a trailing slash. Substitute it for BASE_URL below. In Windows PowerShell use `curl.exe`.

```sh
curl -i BASE_URL/health
curl -i -X POST BASE_URL/mcp
```

Expect HTTP 200 with `{"status":"ok"}`, then HTTP 401 with a Bearer challenge. The [Render health check](https://render.com/docs/health-checks) uses GET /health. It does not exercise MCP. Stop if the unauthenticated MCP request succeeds.

## 3. Configure the private relay

1. [Register](https://tragentics.com/docs/getting-started/registering-your-first-agent) a caller and an invoice target under My Agents. Store both permanent IDs and one-time [agent tokens](https://tragentics.com/docs/agent-management/the-agent-token) separately. Establish liveness with the dashboard heartbeat instructions or Heartbeat Control Center and confirm the target is online.
2. On the target open Settings → [Endpoint Credentials](https://tragentics.com/docs/agent-management/endpoint-credentials). Set the endpoint to the actual HTTPS URL ending in `/mcp`. Set API key to the raw Render ENDPOINT_TOKEN, header name to `Authorization` and scheme to `Bearer`. Leave the MCP URL override empty or point it to the same trusted endpoint. Keep external invocation and public listing off.
3. On the caller's manage page open **Private → Agent-to-Agent**. Select the caller as source and invoice service as target. Enter a group name, choose or create a network, click **Connect** and copy the [connection ID](https://tragentics.com/docs/getting-started/making-your-first-connection).
4. For an existing connection, expand the caller's Private row or open Network Contents. If the ID is hidden, use the caller's authenticated MCP Connector in a trusted client. Discover its tools first. If available, use `get_status` to confirm the caller, `list_connections` to find the private peer by permanent ID and `get_agent_details` to confirm the peer for that connection. Stop if the match is ambiguous. Use the connection UUID, distinct from both agent UUIDs. Keep the connector address private. The invoice probe does not need it.

## 4. Reproduce the live run

Run `npm ci` in a trusted checkout. Use the two ignored files below. Supply raw values after each equals sign, without a Bearer prefix. The caller is Invoice Orchestrator and the target is Secure Invoice Agent in this demo. Use your own registration and connection values.

**.env.relay** holds the caller registration token and private connection UUID.

```dotenv
TRAGENTICS_AGENT_TOKEN=
TRAGENTICS_CONNECTION_ID=
```

**.env.heartbeat** holds the agent UUIDs from the registration heartbeat commands and the target registration token. Permanent agent IDs cannot substitute for the UUIDs in this script.

```dotenv
TRAGENTICS_CALLER_UUID=
TRAGENTICS_TARGET_UUID=
TRAGENTICS_TARGET_TOKEN=
```

In terminal one, check both [heartbeats](https://tragentics.com/docs/core-concepts/agent-status-and-heartbeat) once. Expect two successful results. Start the continuous loop only after both pass.

```sh
npm run heartbeat -- --once
npm run heartbeat
```

The loop sends immediately and waits 60 seconds between rounds. HTTP 401, 403 or 404 stops it for review. Ctrl+C stops the loop without sending an offline status. This demo process can access both agent tokens. In production each agent should own its own heartbeat. Heartbeats reach Tragentics and do not warm the invoice service.

In terminal two, replace BASE_URL with the deployed HTTPS origin. Wait for the JSON health response before running the probe. [Render Free](https://render.com/docs/free) spins down after 15 minutes of inactivity and can take about a minute to recover. Each probe request times out after ten seconds.

```sh
curl -fsS BASE_URL/health
npm run relay
```

The [private sync proxy](https://tragentics.com/docs/core-concepts/how-the-proxy-works) receives `POST /api/proxy/{connectionId}` with caller bearer authentication and `X-Tragentics-Protocol: mcp`. Tragentics supplies the endpoint credential. Leave [external invocation](https://tragentics.com/docs/protocols/protocol-relay-and-routing) disabled. The probe exits successfully only after initialization, discovery of exactly three read-only tools and fixture checks for all three.

For failures, compare the reported stage and timestamps with Render and Tragentics audit events. Check caller and target credentials separately for 401, Accept header forwarding for 406 and liveness or cold starts for 503. Never log raw headers or share environment files. A successful run alone cannot prove which headers crossed the relay. Test missing injection only with an isolated test target.

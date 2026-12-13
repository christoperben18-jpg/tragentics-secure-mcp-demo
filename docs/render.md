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
4. On the caller only, set `TRAGENTICS_AGENT_TOKEN` to the caller's token and `TRAGENTICS_CONNECTION_ID` to that connection ID via the environment or ignored `.env.relay`. Run `npm run relay` from the checkout with dev dependencies installed. The [private sync proxy](https://tragentics.com/docs/core-concepts/how-the-proxy-works) receives `POST https://tragentics.com/api/proxy/{connectionId}`, caller bearer authentication and `X-Tragentics-Protocol: mcp`. The [external relay](https://tragentics.com/docs/protocols/protocol-relay-and-routing) is unnecessary.
5. Confirm initialization, discovery and all three fixture checks. Compare timestamps and tool outcomes with Render logs and Tragentics audit events. Investigate 401 at the caller and target separately, 406 for missing Accept media types, and 503 for liveness or cold starts. Verify header forwarding and 202 notification handling before claiming hosted compatibility. Test missing credential injection only on an isolated test target.

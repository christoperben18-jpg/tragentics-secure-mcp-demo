# Security policy

Report vulnerabilities privately through GitHub private vulnerability reporting if enabled, or contact the repository maintainer privately. Include the affected revision, expected behavior and a minimal synthetic reproduction. Remove headers, tokens, environment files and invoice data from evidence. Avoid public issues for unresolved vulnerabilities.

## Operating boundaries

The private connection governs access through Tragentics. Render exposes the origin over HTTPS and the application authenticates requests independently. A leaked endpoint credential permits direct access outside Tragentics. The public health endpoint reports process availability only.

- Use only synthetic data. Every authorized caller can read every record. There is no caller-specific authorization or tenant isolation.
- Keep external invocation and public listings disabled. An external relay can inject the same backend credential for anonymous callers. The backend cannot distinguish those requests from private proxy requests.
- Use an independent random endpoint secret per environment. Restrict dashboard credential and endpoint editing privileges. A user who controls the destination could redirect forwarded credentials.
- Keep TLS termination, network access controls and per-caller quotas at a trusted edge. Do not log Authorization, request bodies, query strings or response content there. Restrict retention and access to audit events.
- Inject secrets at runtime. Never build them into images or pass them as command arguments. Keep the target endpoint credential on Render and in the target credential store. Keep agent tokens off Render. The demo heartbeat process reads both registration tokens, so run it only on a trusted host. The relay command loads the caller file only. Keep any MCP Connector address in a separate secret store.
- A request ID correlates one backend event. The relay can see request and response data and may assign its own identifiers. Restrict access to both log systems. In-memory quotas reset on restart and may be shared across callers behind the same proxy.
- If an endpoint token leaks, isolate ingress, replace it at the server and in target settings, restart and recheck the private connection before restoring access. For a leaked agent token, disable affected connections immediately and follow [Tragentics token guidance](https://tragentics.com/docs/agent-management/the-agent-token) for containment and replacement.
- Review the lockfile and run npm audit and CI before releases. Review changes to tool schemas and log fields for unintended exposure.

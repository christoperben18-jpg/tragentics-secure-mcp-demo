# Security policy

Report vulnerabilities privately through GitHub private vulnerability reporting if enabled, or contact the repository maintainer privately. Include the affected revision, expected behavior and a minimal synthetic reproduction. Remove headers, tokens, environment files and invoice data from evidence. Avoid public issues for unresolved vulnerabilities.

## Operating boundaries

- Use only synthetic data. Every authorized caller can read every record. There is no caller-specific authorization or tenant isolation.
- Keep external invocation and public listings disabled. An external relay can inject the same backend credential for anonymous callers. The backend cannot distinguish those requests from private proxy requests.
- Use an independent random endpoint secret per environment. Restrict dashboard credential and endpoint editing privileges. A user who controls the destination could redirect forwarded credentials.
- Keep TLS termination, network access controls and per-caller quotas at a trusted edge. Do not log Authorization, request bodies, query strings or response content there. Restrict retention and access to audit events.
- Inject secrets at runtime. Never build them into images or pass them as command arguments. Keep agent tokens in the caller's secret store. Use a separate profile for local demos.
- If an endpoint token leaks, isolate ingress, replace it at the server and in target settings, restart and recheck the private connection before restoring access. For a leaked agent token, disable affected connections immediately and follow [Tragentics token guidance](https://tragentics.com/docs/agent-management/the-agent-token) for containment and replacement.
- Review the lockfile and run npm audit and CI before releases. Review changes to tool schemas and log fields for unintended exposure.

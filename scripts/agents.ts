import { z } from "zod";

export const agentToken = z.string().regex(/^tk_[A-Za-z0-9_-]+$/);

const config = z.object({
  TRAGENTICS_CALLER_UUID: z.uuid(),
  TRAGENTICS_TARGET_UUID: z.uuid(),
  TRAGENTICS_AGENT_TOKEN: agentToken,
  TRAGENTICS_TARGET_TOKEN: agentToken,
});

export function heartbeatAgents(env: NodeJS.ProcessEnv) {
  const result = config.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join("."));
    throw new Error("Missing or invalid settings: " + fields.join(", "));
  }
  const {
    TRAGENTICS_CALLER_UUID: caller,
    TRAGENTICS_TARGET_UUID: target,
    TRAGENTICS_AGENT_TOKEN: callerToken,
    TRAGENTICS_TARGET_TOKEN: targetToken,
  } = result.data;
  if (
    caller.toLowerCase() === target.toLowerCase() ||
    callerToken === targetToken
  )
    throw new Error("Caller and target must have distinct UUIDs and tokens.");
  return [
    { role: "caller", id: caller, token: callerToken },
    { role: "target", id: target, token: targetToken },
  ];
}

export async function heartbeat(agents: ReturnType<typeof heartbeatAgents>) {
  return Promise.all(
    agents.map(async ({ role, id, token }) => {
      try {
        const response = await fetch(
          `https://tragentics.com/api/agents/${id}/heartbeat`,
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "online" }),
          },
        );
        await response.body?.cancel();
        return { role, ok: response.ok, status: response.status };
      } catch {
        return { role, ok: false, status: "request failed" };
      }
    }),
  );
}

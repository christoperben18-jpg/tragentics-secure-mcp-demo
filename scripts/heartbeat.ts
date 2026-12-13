import { setTimeout as sleep } from "node:timers/promises";
import { heartbeat, heartbeatAgents } from "./agents.js";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--once")) {
  console.error("Usage: npm run heartbeat [-- --once]");
  process.exit(1);
}

function readAgents() {
  try {
    return heartbeatAgents(process.env);
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Invalid heartbeat configuration",
    );
    process.exit(1);
  }
}

const agents = readAgents();
while (true) {
  const results = await heartbeat(agents);
  for (const result of results) {
    console.log(JSON.stringify({ time: new Date().toISOString(), ...result }));
  }
  const rejected = results.some(
    ({ status }) => status === 401 || status === 403 || status === 404,
  );
  if (rejected || args.includes("--once")) {
    process.exitCode = results.every((result) => result.ok) ? 0 : 1;
    break;
  }
  await sleep(60000);
}

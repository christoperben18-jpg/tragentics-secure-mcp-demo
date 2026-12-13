import { settings } from "./config.js";
import { createApp } from "./app.js";
const parsed = settings.safeParse(process.env);
if (!parsed.success) {
  console.error(
    "Invalid settings:",
    parsed.error.issues.map((i) => i.path.join(".")).join(", "),
  );
  process.exit(1);
}
const { HOST, PORT } = parsed.data;
const server = createApp(parsed.data).listen(PORT, HOST, () =>
  console.log(JSON.stringify({ event: "ready", port: PORT })),
);
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.on("error", () => {
  console.error("HTTP server failure");
  process.exit(1);
});
function shutdown() {
  server.close();
  // Leave time for in-flight requests, then release stalled connections.
  setTimeout(() => server.closeAllConnections(), 5000).unref();
}
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, shutdown);

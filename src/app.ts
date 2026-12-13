import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { SUPPORTED_PROTOCOL_VERSIONS } from "@modelcontextprotocol/sdk/types.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { invoiceServer } from "./invoices.js";
import type { Config } from "./config.js";

const digest = (s: string) => createHash("sha256").update(s).digest();
export function createApp(
  config: Config,
  log: (line: string) => void = console.log,
) {
  const app = express();
  const expected = digest(config.ENDPOINT_TOKEN);
  app.disable("x-powered-by");
  app.use(
    helmet(),
    (req, res, next) => {
      const requestId = randomUUID();
      const started = Date.now();
      res.set({ "X-Request-ID": requestId, "Cache-Control": "no-store" });
      res.once("close", () =>
        log(
          JSON.stringify({
            time: new Date().toISOString(),
            requestId,
            status: res.writableFinished ? res.statusCode : 499,
            durationMs: Date.now() - started,
            tool: res.locals.tool,
            outcome: res.locals.outcome,
          }),
        ),
      );
      next();
    },
  );
  // Platform probes must not consume the MCP quota or fail when it is exhausted.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.use(
    rateLimit({
      windowMs: 60000,
      limit: config.RATE_LIMIT,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      // We deliberately count the socket peer even behind an ingress.
      validate: { xForwardedForHeader: false, forwardedHeader: false },
      message: { error: "Too many requests" },
    }),
  );
  app.all("/mcp", (req, res, next) => {
    const origin = req.get("origin");
    if (origin !== undefined && origin !== config.ALLOWED_ORIGIN)
      return res.sendStatus(403);
    const token = /^Bearer ([A-Za-z0-9_-]{32,256})$/i.exec(
      req.get("authorization") ?? "",
    )?.[1];
    if (
      !timingSafeEqual(expected, digest(token ?? "")) ||
      req.headersDistinct.authorization?.length !== 1
    )
      return res.set("WWW-Authenticate", "Bearer").sendStatus(401);
    if (req.method !== "POST") return res.set("Allow", "POST").sendStatus(405);
    if (!req.is("application/json")) return res.sendStatus(415);
    next();
  });
  app.post(
    "/mcp",
    express.json({ limit: "16kb", inflate: false }),
    async (req, res) => {
      // One HTTP request must represent one auditable MCP message.
      if (Array.isArray(req.body)) {
        res
          .status(400)
          .json({
            jsonrpc: "2.0",
            error: { code: -32600, message: "Expected one JSON-RPC message" },
          });
        return;
      }
      const version = req.get("MCP-Protocol-Version");
      if (
        version !== undefined &&
        !SUPPORTED_PROTOCOL_VERSIONS.includes(version)
      ) {
        res
          .status(400)
          .json({
            jsonrpc: "2.0",
            error: { code: -32000, message: "Unsupported protocol version" },
          });
        return;
      }
      const server = invoiceServer((tool, outcome) => {
        res.locals.tool = tool;
        res.locals.outcome = outcome;
      });
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.once("close", () => {
        void server.close().catch(() => undefined);
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );
  app.use((_req, res) => res.sendStatus(404));
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) {
      next(new Error("Response interrupted"));
      return;
    }
    const status = [400, 413, 415].includes(err?.status) ? err.status : 500;
    res.sendStatus(status);
  };
  app.use(errors);
  return app;
}

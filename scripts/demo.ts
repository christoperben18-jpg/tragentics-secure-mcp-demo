import { local, run } from "./client.js";
await run(() => local(process.env));

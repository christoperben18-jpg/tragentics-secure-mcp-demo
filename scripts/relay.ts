import { relay, run } from "./client.js";
await run(() => {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--external"))
    throw new Error("Unsupported relay arguments");
  return relay(process.env, args.length === 1);
});

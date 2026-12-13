import { z } from "zod";
export const endpointToken = z
  .string()
  .regex(/^[A-Za-z0-9_-]{32,256}$/)
  .refine((t) => !t.startsWith("tk_"));
export const settings = z.object({
  ENDPOINT_TOKEN: endpointToken,
  HOST: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  RATE_LIMIT: z.coerce.number().int().positive().max(10000).default(60),
  ALLOWED_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine((v) => {
      try {
        return new URL(v).origin === v;
      } catch {
        return false;
      }
    })
    .optional(),
});
export type Config = z.output<typeof settings>;

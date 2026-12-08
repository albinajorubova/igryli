import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3001),
  HOST: z.string().default("0.0.0.0"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  RESEND_API_KEY: z.string().min(1).optional(),
  ACCOUNT_EMAIL_FROM: z.string().email().optional(),
  ACCOUNT_CODE_SECRET: z.string().min(32).optional(),
  ACCOUNT_EMAIL_LOCAL_FILE: z.string().min(1).optional(),
  NODE_ENV: z.string().optional(),
}).refine(
  (env) => !env.ACCOUNT_EMAIL_LOCAL_FILE || (
    env.NODE_ENV !== "production" && ["127.0.0.1", "::1", "localhost"].includes(env.HOST) && env.ACCOUNT_CODE_SECRET
  ),
  { path: ["ACCOUNT_EMAIL_LOCAL_FILE"], message: "Local login requires a loopback HOST, a code secret, and a non-production environment" },
);

export const config = envSchema.parse(process.env);

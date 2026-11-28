import { z } from "zod";

const EnvSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    SCRAPLING_MCP_URL: z.url().default("http://scrapling-mcp:8000/mcp"),
    SCRAPLING_MCP_AUTH_TOKEN: z.string().min(1),
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1),
    LLM_MODEL: z.string().min(1).default("gemini-3.5-flash"),
    JUDGE_MODEL: z.string().min(1).default("gemini-3.8-flash"),
    MINDCASE_API_KEY: z.string().min(1).optional(),
    /** The most paid collection may cost in any 24 hours, in rupees. */
    MINDCASE_DAILY_BUDGET_INR: z.coerce.number().positive().default(10),
    /** The most paid collection may cost in any 24 hours across all users together, in rupees. */
    GLOBAL_DAILY_BUDGET_INR: z.coerce.number().positive().default(150),
    /** How many people may be active at once. Later sign-ups wait for a place. */
    MAX_USERS: z.coerce.number().int().positive().default(10),
    /** The person who owns the data from before accounts existed. Claimed on their first sign-in. */
    OWNER_EMAIL: z.string().min(1).optional(),
    /** Members of this Authentik group are admins. */
    ADMIN_GROUP: z.string().min(1).default("daybook-admins"),
    EMBEDDING_PROVIDER: z.enum(["local", "openai", "gemini"]).default("local"),
    OPENAI_API_KEY: z.string().min(1).optional(),
    REDDIT_CLIENT_ID: z.string().min(1).optional(),
    REDDIT_CLIENT_SECRET: z.string().min(1).optional(),
    SCRAPLING_STATE_DIR: z.string().min(1).default("/app/state"),
    SCHEDULE_TZ: z.string().min(1).default("UTC"),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(20).default(10),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  })
  .refine((env) => (env.REDDIT_CLIENT_ID === undefined) === (env.REDDIT_CLIENT_SECRET === undefined), {
    path: ["REDDIT_CLIENT_SECRET"],
    error: "Set both REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET, or neither",
  })
  .refine((env) => env.EMBEDDING_PROVIDER !== "openai" || env.OPENAI_API_KEY !== undefined, {
    path: ["OPENAI_API_KEY"],
    error: "OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai",
  });

export type Env = z.infer<typeof EnvSchema>;

export const parseEnv = (raw: Record<string, string | undefined>): Env => {
  const present = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined && value !== ""));
  const result = EnvSchema.safeParse(present);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => `  ${issue.path.join(".") || "env"}: ${issue.message}`);
  throw new Error(`Invalid environment:\n${lines.join("\n")}`);
};

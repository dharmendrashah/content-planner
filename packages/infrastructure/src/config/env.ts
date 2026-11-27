import { z } from "zod";

const EnvSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    SCRAPLING_MCP_URL: z.url().default("http://scrapling-mcp:8000/mcp"),
    SCRAPLING_MCP_AUTH_TOKEN: z.string().min(1),
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1),
    LLM_MODEL: z.string().min(1).default("gemini-3.5-flash"),
    EMBEDDING_PROVIDER: z.enum(["local", "openai"]).default("local"),
    OPENAI_API_KEY: z.string().min(1).optional(),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  })
  .refine((env) => env.EMBEDDING_PROVIDER !== "openai" || env.OPENAI_API_KEY !== undefined, {
    path: ["OPENAI_API_KEY"],
    message: "OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai",
  });

export type Env = z.infer<typeof EnvSchema>;

export const parseEnv = (raw: Record<string, string | undefined>): Env => {
  const result = EnvSchema.safeParse(raw);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => `  ${issue.path.join(".") || "env"}: ${issue.message}`);
  throw new Error(`Invalid environment:\n${lines.join("\n")}`);
};

import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const base = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SCRAPLING_MCP_AUTH_TOKEN: "token",
  GOOGLE_GENERATIVE_AI_API_KEY: "key",
};

describe("parseEnv", () => {
  it("applies defaults", () => {
    const env = parseEnv(base);
    expect(env.EMBEDDING_PROVIDER).toBe("local");
    expect(env.LLM_MODEL).toBe("gemini-3.5-flash");
    expect(env.JUDGE_MODEL).toBe("gemini-3.8-flash");
    expect(env.MINDCASE_API_KEY).toBeUndefined();
    expect(env.SCRAPLING_MCP_URL).toBe("http://scrapling-mcp:8000/mcp");
  });

  it("reports every missing variable in one readable error", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL[\s\S]*GOOGLE_GENERATIVE_AI_API_KEY/);
  });

  it("requires an OpenAI key when the openai embedder is chosen", () => {
    expect(() => parseEnv({ ...base, EMBEDDING_PROVIDER: "openai" })).toThrow(/OPENAI_API_KEY/);
    expect(parseEnv({ ...base, EMBEDDING_PROVIDER: "openai", OPENAI_API_KEY: "sk" }).OPENAI_API_KEY).toBe("sk");
  });

  it("treats empty strings as unset, as docker compose passes them", () => {
    const env = parseEnv({ ...base, OPENAI_API_KEY: "", EMBEDDING_PROVIDER: "", LLM_MODEL: "" });
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.EMBEDDING_PROVIDER).toBe("local");
    expect(env.LLM_MODEL).toBe("gemini-3.5-flash");
  });

  it("still requires the OpenAI key when it is blank and openai is chosen", () => {
    expect(() => parseEnv({ ...base, EMBEDDING_PROVIDER: "openai", OPENAI_API_KEY: "" })).toThrow(/OPENAI_API_KEY/);
  });

  it("needs both Reddit credentials or neither", () => {
    expect(parseEnv(base).REDDIT_CLIENT_ID).toBeUndefined();
    expect(() => parseEnv({ ...base, REDDIT_CLIENT_ID: "id" })).toThrow(/REDDIT_CLIENT_SECRET/);
    expect(parseEnv({ ...base, REDDIT_CLIENT_ID: "id", REDDIT_CLIENT_SECRET: "s" }).REDDIT_CLIENT_ID).toBe("id");
  });

  it("accepts gemini as an embedding provider without any extra key", () => {
    expect(parseEnv({ ...base, EMBEDDING_PROVIDER: "gemini" }).EMBEDDING_PROVIDER).toBe("gemini");
  });

  it("rejects an unknown embedding provider", () => {
    expect(() => parseEnv({ ...base, EMBEDDING_PROVIDER: "cohere" })).toThrow(/EMBEDDING_PROVIDER/);
  });

  it("keeps the database pool small when asked, and rejects nonsense", () => {
    expect(parseEnv({ ...base, DB_POOL_MAX: "3" }).DB_POOL_MAX).toBe(3);
    expect(parseEnv(base).DB_POOL_MAX).toBe(10);
    expect(() => parseEnv({ ...base, DB_POOL_MAX: "0" })).toThrow(/DB_POOL_MAX/);
  });

  it("caps Mindcase spending at ten rupees a day unless told otherwise", () => {
    expect(parseEnv(base).MINDCASE_DAILY_BUDGET_INR).toBe(10);
    expect(parseEnv({ ...base, MINDCASE_DAILY_BUDGET_INR: "25" }).MINDCASE_DAILY_BUDGET_INR).toBe(25);
    expect(() => parseEnv({ ...base, MINDCASE_DAILY_BUDGET_INR: "0" })).toThrow(/MINDCASE_DAILY_BUDGET_INR/);
  });
});

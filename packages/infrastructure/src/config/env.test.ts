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
    expect(env.SCRAPLING_MCP_URL).toBe("http://scrapling-mcp:8000/mcp");
  });

  it("reports every missing variable in one readable error", () => {
    expect(() => parseEnv({})).toThrowError(/DATABASE_URL[\s\S]*GOOGLE_GENERATIVE_AI_API_KEY/);
  });

  it("requires an OpenAI key when the openai embedder is chosen", () => {
    expect(() => parseEnv({ ...base, EMBEDDING_PROVIDER: "openai" })).toThrowError(/OPENAI_API_KEY/);
    expect(parseEnv({ ...base, EMBEDDING_PROVIDER: "openai", OPENAI_API_KEY: "sk" }).OPENAI_API_KEY).toBe("sk");
  });

  it("rejects an unknown embedding provider", () => {
    expect(() => parseEnv({ ...base, EMBEDDING_PROVIDER: "cohere" })).toThrowError(/EMBEDDING_PROVIDER/);
  });
});

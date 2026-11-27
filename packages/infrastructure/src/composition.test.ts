import { describe, expect, it } from "vitest";
import { createServices } from "./composition";
import { parseEnv } from "./config/env";

describe("createServices", () => {
  it("wires every service without connecting to anything", async () => {
    const env = parseEnv({
      DATABASE_URL: "postgres://u:p@127.0.0.1:1/none",
      SCRAPLING_MCP_AUTH_TOKEN: "t",
      GOOGLE_GENERATIVE_AI_API_KEY: "k",
    });
    const services = createServices(env);
    expect(services.collectPosts).toBeDefined();
    expect(services.buildDailyTask).toBeDefined();
    expect(services.expandNiche).toBeDefined();
    expect(services.recordPostedLink).toBeDefined();
    expect(services.updatePlaybook).toBeDefined();
    await services.close();
  });
});

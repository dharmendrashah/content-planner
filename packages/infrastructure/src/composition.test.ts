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
    expect(services.signIn).toBeDefined();
    const mine = services.forUser({ id: "u1", timezone: "UTC" });
    expect(mine.collectPosts).toBeDefined();
    expect(mine.buildDailyTask).toBeDefined();
    expect(mine.expandNiche).toBeDefined();
    expect(mine.recordPostedLink).toBeDefined();
    expect(mine.updatePlaybook).toBeDefined();
    expect(services.forUser({ id: "u1", timezone: "UTC" })).toBe(mine);
    expect(services.forUser({ id: "u2", timezone: "UTC" })).not.toBe(mine);
    await services.close();
  });
});

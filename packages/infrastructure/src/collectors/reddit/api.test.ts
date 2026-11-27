import { describe, expect, it, vi } from "vitest";
import { RedditApiClient, RedditApiError } from "./api";

const tokenResponse = (token = "tok1", expiresIn = 3600) => new Response(JSON.stringify({ access_token: token, expires_in: expiresIn, token_type: "bearer" }));

const make = (responses: Response[], clock = { t: 1_000_000 }) => {
  const fetchMock = vi.fn().mockImplementation(() => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return Promise.resolve(next);
  });
  const client = new RedditApiClient({ clientId: "id", clientSecret: "secret", fetch: fetchMock, now: () => clock.t });
  return { client, fetchMock, clock };
};

describe("RedditApiClient", () => {
  it("gets an app token with basic auth, then calls the oauth host with a bearer token", async () => {
    const { client, fetchMock } = make([tokenResponse(), new Response('{"data":{"children":[]}}')]);
    const result = await client.httpGet("https://www.reddit.com/r/SaaS/top.json?t=week&limit=50");

    expect(result).toEqual({ status: 200, body: '{"data":{"children":[]}}' });
    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(tokenUrl).toBe("https://www.reddit.com/api/v1/access_token");
    expect((tokenInit.headers as Record<string, string>)["authorization"]).toBe(`Basic ${Buffer.from("id:secret").toString("base64")}`);
    expect(tokenInit.body).toBe("grant_type=client_credentials");

    const [apiUrl, apiInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(apiUrl).toBe("https://oauth.reddit.com/r/SaaS/top?t=week&limit=50&raw_json=1");
    expect((apiInit.headers as Record<string, string>)["authorization"]).toBe("Bearer tok1");
  });

  it("reuses the token until it is close to expiring", async () => {
    const { client, fetchMock, clock } = make([tokenResponse("a", 3600), new Response("1"), new Response("2"), tokenResponse("b", 3600), new Response("3")]);
    await client.httpGet("https://www.reddit.com/search.json?q=x");
    await client.httpGet("https://www.reddit.com/search.json?q=y");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    clock.t += 3_600_000;
    await client.httpGet("https://www.reddit.com/search.json?q=z");
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(((fetchMock.mock.calls[4] as [string, RequestInit])[1].headers as Record<string, string>)["authorization"]).toBe("Bearer b");
  });

  it("refreshes the token once when the API answers 401", async () => {
    const { client } = make([tokenResponse("old"), new Response("no", { status: 401 }), tokenResponse("new"), new Response("ok")]);
    expect((await client.httpGet("https://www.reddit.com/r/a/top.json")).body).toBe("ok");
  });

  it("explains rejected credentials", async () => {
    const { client } = make([new Response("{}", { status: 401 })]);
    await expect(client.httpGet("https://www.reddit.com/r/a/top.json")).rejects.toThrow(/REDDIT_CLIENT_ID/);
  });

  it("refuses URLs outside reddit.com so the token cannot leak", async () => {
    const { client, fetchMock } = make([]);
    await expect(client.httpGet("https://evil.example.com/r/a")).rejects.toBeInstanceOf(RedditApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves a thread URL for the enricher and reader", async () => {
    const { client, fetchMock } = make([tokenResponse(), new Response("[]")]);
    await client.httpGet("https://www.reddit.com/r/SaaS/comments/abc/title.json?limit=15&sort=top");
    expect((fetchMock.mock.calls[1] as [string])[0]).toBe("https://oauth.reddit.com/r/SaaS/comments/abc/title?limit=15&sort=top&raw_json=1");
  });
});

import { describe, expect, it } from "vitest";
import { proxyRequest } from "./worker.js";

const ORIGIN = "daybook-web-abc-el.a.run.app";

const run = async (request, respond = () => new Response("ok")) => {
  const seen = [];
  const response = await proxyRequest(request, {
    origin: ORIGIN,
    fetchImpl: async (upstream, init) => {
      seen.push({ upstream: upstream instanceof Request ? upstream : new Request(upstream, init), init });
      return respond();
    },
  });
  return { response, upstream: seen[0]?.upstream, init: seen[0]?.init };
};

describe("proxyRequest", () => {
  it("sends the same path and query to the origin, over https", async () => {
    const { upstream } = await run(new Request("https://daybook.elitale.com/performance?date=2026-11-27"));
    expect(upstream.url).toBe(`https://${ORIGIN}/performance?date=2026-11-27`);
    expect(upstream.method).toBe("GET");
  });

  it("tells the app which public host the browser used, so server actions pass their origin check", async () => {
    const { upstream } = await run(new Request("https://daybook.elitale.com/"));
    expect(upstream.headers.get("x-forwarded-host")).toBe("daybook.elitale.com");
    expect(upstream.headers.get("x-forwarded-proto")).toBe("https");
  });

  it("does not pass the browser's own Host header to the origin", async () => {
    const { upstream } = await run(new Request("https://daybook.elitale.com/", { headers: { host: "daybook.elitale.com" } }));
    expect(upstream.headers.get("host")).toBeNull();
  });

  it("keeps the method, the body and the browser's headers on a POST", async () => {
    const request = new Request("https://daybook.elitale.com/ask", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "daybook_session=abc", origin: "https://daybook.elitale.com" },
      body: JSON.stringify({ hello: "world" }),
    });
    const { upstream } = await run(request);
    expect(upstream.method).toBe("POST");
    expect(upstream.headers.get("cookie")).toBe("daybook_session=abc");
    expect(upstream.headers.get("origin")).toBe("https://daybook.elitale.com");
    expect(await upstream.text()).toBe('{"hello":"world"}');
  });

  it("does not follow redirects itself, so the browser sees them", async () => {
    const { init } = await run(new Request("https://daybook.elitale.com/"));
    expect(init?.redirect).toBe("manual");
  });

  it("rewrites a redirect that points at the origin back to the public host", async () => {
    const { response } = await run(new Request("https://daybook.elitale.com/"), () => new Response(null, { status: 307, headers: { location: `https://${ORIGIN}/login` } }));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://daybook.elitale.com/login");
  });

  it("leaves other redirects and the response body and status alone", async () => {
    const other = await run(new Request("https://daybook.elitale.com/"), () => new Response(null, { status: 302, headers: { location: "https://example.com/x" } }));
    expect(other.response.headers.get("location")).toBe("https://example.com/x");
    const page = await run(new Request("https://daybook.elitale.com/login"), () => new Response("<h1>hi</h1>", { status: 200, headers: { "content-type": "text/html", "set-cookie": "a=b; Path=/; HttpOnly" } }));
    expect(await page.response.text()).toBe("<h1>hi</h1>");
    expect(page.response.headers.get("set-cookie")).toBe("a=b; Path=/; HttpOnly");
  });

  it("answers 502 when the origin cannot be reached", async () => {
    const response = await proxyRequest(new Request("https://daybook.elitale.com/"), {
      origin: ORIGIN,
      fetchImpl: async () => {
        throw new Error("connection refused");
      },
    });
    expect(response.status).toBe(502);
  });
});

// Serves daybook.elitale.com by forwarding every request to the Cloud Function.
// Cloud Run cannot map a custom domain in Mumbai, so Cloudflare, which already hosts the DNS, sits in front.

/**
 * @param {Request} request the browser's request to the public host
 * @param {{ origin: string, fetchImpl?: typeof fetch }} options origin is the Cloud Run hostname
 */
export const proxyRequest = async (request, { origin, fetchImpl = fetch }) => {
  const incoming = new URL(request.url);
  const target = new URL(`${incoming.pathname}${incoming.search}`, `https://${origin}`);

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", "https");

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  let upstream;
  try {
    upstream = await fetchImpl(target, {
      method: request.method,
      headers,
      ...(hasBody ? { body: request.body, duplex: "half" } : {}),
      redirect: "manual",
    });
  } catch {
    return new Response("The app is not reachable right now.", { status: 502 });
  }

  const response = new Response(upstream.body, upstream);
  const location = response.headers.get("location");
  if (location?.startsWith(`https://${origin}`)) {
    response.headers.set("location", location.replace(`https://${origin}`, `https://${incoming.host}`));
  }
  return response;
};

export default {
  fetch: (request, env) => proxyRequest(request, { origin: env.ORIGIN_HOST }),
};

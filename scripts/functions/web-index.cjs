// Serves the Next.js standalone server from a Cloud Function.
// The server listens on a private local port, and each function request is forwarded to it.
const http = require("node:http");
const path = require("node:path");
const functions = require("@google-cloud/functions-framework");

const INTERNAL_PORT = 3100;
const hop = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer"]);

const publicPort = process.env.PORT;
process.env.PORT = String(INTERNAL_PORT);
process.env.HOSTNAME = "127.0.0.1";
process.env.NODE_ENV = "production";
process.env.NEXT_TELEMETRY_DISABLED = "1";
require(path.join(__dirname, "app/apps/web/server.js"));
if (publicPort === undefined) delete process.env.PORT;
else process.env.PORT = publicPort;

const ready = new Promise((resolve) => {
  const attempt = () => {
    const socket = require("node:net").connect(INTERNAL_PORT, "127.0.0.1");
    socket.on("connect", () => {
      socket.destroy();
      resolve();
    });
    socket.on("error", () => setTimeout(attempt, 50));
  };
  attempt();
});

functions.http("web", async (req, res) => {
  await ready;
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([name]) => !hop.has(name)));
  const upstream = http.request({ host: "127.0.0.1", port: INTERNAL_PORT, method: req.method, path: req.url, headers }, (response) => {
    const out = Object.fromEntries(Object.entries(response.headers).filter(([name]) => !hop.has(name)));
    res.writeHead(response.statusCode || 502, response.statusMessage, out);
    response.pipe(res);
  });
  upstream.on("error", (error) => {
    console.error("web upstream error", error);
    if (!res.headersSent) res.status(502).send("Bad gateway");
    else res.end();
  });
  // The framework has already read the body, so send the raw bytes it kept.
  const body = req.rawBody;
  if (body && body.length > 0) upstream.write(body);
  upstream.end();
});

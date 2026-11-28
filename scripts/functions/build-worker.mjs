// Bundles the scheduled worker into one file that Cloud Functions can run.
import { build } from "esbuild";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, "dist/worker-fn");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(root, "apps/worker/src/function.ts")],
  outfile: path.join(out, "index.js"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: false,
  // Local embeddings are the only users of these, and the cloud setup uses Gemini embeddings.
  external: ["@google-cloud/functions-framework", "@huggingface/transformers", "onnxruntime-node", "sharp", "pg-native"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "info",
});

writeFileSync(
  path.join(out, "package.json"),
  JSON.stringify(
    { name: "daybook-worker-fn", private: true, type: "module", main: "index.js", engines: { node: "22" }, dependencies: { "@google-cloud/functions-framework": "^4.0.0" } },
    null,
    2,
  ),
);
console.log(`worker function ready in ${out}`);

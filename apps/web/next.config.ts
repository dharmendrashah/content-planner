import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  transpilePackages: ["@planner/domain", "@planner/application", "@planner/infrastructure"],
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "sharp", "pg", "pg-boss"],
};

export default config;

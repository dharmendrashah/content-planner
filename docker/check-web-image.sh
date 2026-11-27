#!/bin/sh
# Fails if the web image cannot resolve onnxruntime-node from @huggingface/transformers,
# which is what breaks local embeddings at runtime. Usage: check-web-image.sh <image>
set -eu
image="${1:-daybook-web}"
docker run --rm --entrypoint sh "$image" -c '
  dir=$(ls -d /app/node_modules/.pnpm/@huggingface+transformers@*/node_modules/@huggingface/transformers | head -n 1)
  cd "$dir"
  node -e "const p = require.resolve(\"onnxruntime-node\"); console.log(\"onnxruntime-node resolves to\", p)"
  node -e "require(\"onnxruntime-node\"); console.log(\"onnxruntime-node loads (native binding ok)\")"
'

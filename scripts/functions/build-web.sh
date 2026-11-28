#!/bin/sh
# Packages the built Next.js standalone server as a Cloud Function in dist/web-fn.
# Run `pnpm --filter @planner/web build` first.
set -eu
root="$(cd "$(dirname "$0")/../.." && pwd)"
standalone="$root/apps/web/.next/standalone"
out="$root/dist/web-fn"

[ -f "$standalone/apps/web/server.js" ] || { echo "Build the web app first: pnpm --filter @planner/web build" >&2; exit 1; }

rm -rf "$out"
mkdir -p "$out/app"
# -L: follow pnpm's symlinks, because a function upload does not carry them.
cp -RL "$standalone/." "$out/app/"
mkdir -p "$out/app/apps/web/.next"
cp -RL "$root/apps/web/.next/static" "$out/app/apps/web/.next/static"
[ -d "$root/apps/web/public" ] && cp -RL "$root/apps/web/public" "$out/app/apps/web/public"

# Local embeddings and image optimisation are not used in the cloud (Gemini embeddings), and they are by far the largest packages.
find "$out/app" -type d \( -name '@huggingface*' -o -name 'onnxruntime*' -o -name 'sharp*' -o -name '@img*' \) -prune -exec rm -rf {} +

cp "$root/scripts/functions/web-index.cjs" "$out/index.js"
# Keep the uploaded node_modules: this file replaces the default ignore list, which would drop them.
printf '.git\n.gitignore\n' > "$out/.gcloudignore"
cat > "$out/package.json" <<'JSON'
{
  "name": "daybook-web-fn",
  "private": true,
  "main": "index.js",
  "engines": { "node": "22" },
  "dependencies": { "@google-cloud/functions-framework": "^4.0.0" }
}
JSON
du -sh "$out" | sed 's/^/web function size: /'

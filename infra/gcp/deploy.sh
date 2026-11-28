#!/bin/sh
# Deploys the web app and the scheduled worker as Cloud Functions, then points Cloud Scheduler at the worker.
# Expects dist/web-fn and dist/worker-fn to be built (see docs/deploy-gcp.md). Prints the public URL last.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
. "$here/config.sh"

ENV_FILE="${ENV_FILE:-$root/.env}"
value_of() {
  eval "current=\${$1:-}"
  if [ -n "$current" ]; then printf '%s' "$current"; return; fi
  [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true
}

[ -f "$root/dist/web-fn/index.js" ] || { echo "dist/web-fn is missing: build the web function first" >&2; exit 1; }
[ -f "$root/dist/worker-fn/index.js" ] || { echo "dist/worker-fn is missing: build the worker function first" >&2; exit 1; }
CLOUDSQL_CONNECTION="${CLOUDSQL_CONNECTION:-}"

PRESENT="${SECRETS_PRESENT:-}"
[ -n "$PRESENT" ] || PRESENT="DATABASE_URL $SECRET_KEYS"
secrets_arg=""
for name in $PRESENT; do
  secrets_arg="${secrets_arg:+$secrets_arg,}$name=$name:latest"
done

plain_env="COOKIE_SECURE=true,SCRAPLING_STATE_DIR=/tmp/state"
for key in $PLAIN_ENV_KEYS; do
  val="$(value_of "$key")"
  [ -n "$val" ] && plain_env="$plain_env,$key=$val"
done

common="--gen2 --region=$REGION --project=$PROJECT --runtime=nodejs22 --service-account=$RUNTIME_SA \
  --set-secrets=$secrets_arg --cpu=1 --quiet"
[ -z "$CLOUDSQL_CONNECTION" ] || common="$common --set-cloudsql-instances=$CLOUDSQL_CONNECTION"

say "Deploying the scheduled worker ($TICK_FUNCTION)"
# shellcheck disable=SC2086
gcloud functions deploy "$TICK_FUNCTION" $common \
  --source="$root/dist/worker-fn" --entry-point=tick --trigger-http --no-allow-unauthenticated \
  --memory=1Gi --timeout=3600s --concurrency=4 --min-instances=0 --max-instances=1 \
  --set-env-vars="$plain_env,DB_POOL_MAX=5"

say "Deploying the web app ($WEB_FUNCTION)"
# shellcheck disable=SC2086
gcloud functions deploy "$WEB_FUNCTION" $common \
  --source="$root/dist/web-fn" --entry-point=web --trigger-http --allow-unauthenticated \
  --memory=1Gi --timeout=300s --concurrency=40 --min-instances=0 --max-instances=3 \
  --set-env-vars="$plain_env,DB_POOL_MAX=3"

url_of() { gcloud functions describe "$1" --gen2 --region="$REGION" --project="$PROJECT" --format='value(serviceConfig.uri)'; }
TICK_URL="$(url_of "$TICK_FUNCTION")"
WEB_URL="$(url_of "$WEB_FUNCTION")"

say "Letting Cloud Scheduler call the worker"
gcloud run services add-iam-policy-binding "$TICK_FUNCTION" --region="$REGION" --project="$PROJECT" \
  --member="serviceAccount:$SCHEDULER_SA" --role=roles/run.invoker --quiet >/dev/null

# Every five minutes. The worker decides what is due, so a missed tick (after an outage) is made up for on the next one.
if gcloud scheduler jobs describe "$SCHEDULER_JOB" --location="$REGION" --project="$PROJECT" >/dev/null 2>&1; then verb=update; else verb=create; fi
gcloud scheduler jobs "$verb" http "$SCHEDULER_JOB" --location="$REGION" --project="$PROJECT" --schedule="*/5 * * * *" \
  --time-zone="$(value_of SCHEDULE_TZ)" --uri="$TICK_URL" --http-method=POST \
  --oidc-service-account-email="$SCHEDULER_SA" --oidc-token-audience="$TICK_URL" --attempt-deadline=30m --quiet >/dev/null

say "Deployed"
echo "WEB_URL=$WEB_URL"

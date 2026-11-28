#!/bin/sh
# One-time setup of everything Google Cloud needs for Daybook. Safe to run again.
#
#   gcloud auth login            # an account that can administer the project
#   sh infra/gcp/bootstrap.sh
#
# Reads the app's settings from .env and the database server from the staging secrets file.
# Secret values are piped straight into Secret Manager and are never printed.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
. "$here/config.sh"

ENV_FILE="${ENV_FILE:-$root/.env}"
DB_SECRETS_FILE="${DB_SECRETS_FILE:-$HOME/work/elitale/automatedLinkedIn/deploy/overlays/staging/secrets.env}"
DB_NAME="${DB_NAME:-planner}"

[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE" >&2; exit 1; }
[ -f "$DB_SECRETS_FILE" ] || { echo "Missing $DB_SECRETS_FILE" >&2; exit 1; }
gcloud config set project "$PROJECT" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"

say "Enabling APIs"
gcloud services enable \
  cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com iamcredentials.googleapis.com sqladmin.googleapis.com \
  sts.googleapis.com eventarc.googleapis.com logging.googleapis.com

say "Service accounts"
for name in "$RUNTIME_SA_NAME" "$DEPLOY_SA_NAME" "$SCHEDULER_SA_NAME"; do
  gcloud iam service-accounts describe "$name@$PROJECT.iam.gserviceaccount.com" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$name" --display-name "Daybook $name"
done

grant() { gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$1" --role "$2" --condition=None --quiet >/dev/null; }
# What the functions run as.
grant "$RUNTIME_SA" roles/secretmanager.secretAccessor
grant "$RUNTIME_SA" roles/cloudsql.client
grant "$RUNTIME_SA" roles/logging.logWriter
# What GitHub Actions deploys as.
for role in roles/cloudfunctions.developer roles/run.admin roles/cloudbuild.builds.editor roles/artifactregistry.writer \
  roles/storage.admin roles/cloudscheduler.admin roles/secretmanager.secretAccessor roles/cloudsql.client roles/cloudsql.viewer \
  roles/serviceusage.serviceUsageConsumer; do
  grant "$DEPLOY_SA" "$role"
done
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --member "serviceAccount:$DEPLOY_SA" --role roles/iam.serviceAccountUser --quiet >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$SCHEDULER_SA" --member "serviceAccount:$DEPLOY_SA" --role roles/iam.serviceAccountUser --quiet >/dev/null
# Cloud Build builds function source as the Compute default account unless told otherwise.
COMPUTE_SA="$PROJECT_NUMBER-compute@developer.gserviceaccount.com"
# Newer projects no longer give that account the build roles, so function builds fail without them.
for role in roles/cloudbuild.builds.builder roles/logging.logWriter roles/artifactregistry.writer roles/storage.objectViewer; do
  grant "$COMPUTE_SA" "$role"
done
gcloud iam service-accounts add-iam-policy-binding "$COMPUTE_SA" --member "serviceAccount:$DEPLOY_SA" --role roles/iam.serviceAccountUser --quiet >/dev/null 2>&1 || true

say "Database server"
DB_HOST="$(python3 -c "
from urllib.parse import urlparse
for l in open('$DB_SECRETS_FILE'):
    if l.startswith('DATABASE_URL='): print(urlparse(l.split('=',1)[1].strip().strip('\"\'')).hostname)
")"
# If the server is a Cloud SQL instance in this project, use its socket. Otherwise connect to it directly over SSL.
CLOUDSQL_CONNECTION="${CLOUDSQL_CONNECTION:-$(gcloud sql instances list --format=json | python3 -c "
import json, sys
for i in json.load(sys.stdin):
    if '$DB_HOST' in [a['ipAddress'] for a in i.get('ipAddresses', [])]: print(i['connectionName'])
" | head -n 1)}"
if [ -n "$CLOUDSQL_CONNECTION" ]; then
  echo "Using Cloud SQL instance $CLOUDSQL_CONNECTION through its socket, database $DB_NAME."
else
  echo "$DB_HOST is not a Cloud SQL instance in $PROJECT. Connecting to it directly over SSL, database $DB_NAME."
fi

put_secret() {
  # $1 name; value on stdin
  gcloud secrets describe "$1" >/dev/null 2>&1 || gcloud secrets create "$1" --replication-policy=automatic --quiet >/dev/null
  gcloud secrets versions add "$1" --data-file=- --quiet >/dev/null
}

say "Secrets"
python3 - "$DB_SECRETS_FILE" "$DB_NAME" "$CLOUDSQL_CONNECTION" <<'PY' > /tmp/daybook-db-urls.$$
import sys
from urllib.parse import urlparse
src, db, conn = sys.argv[1:4]
for line in open(src):
    if line.startswith('DATABASE_URL='):
        u = urlparse(line.split('=', 1)[1].strip().strip('"\''))
        cred = f"{u.username}:{u.password}"
        direct = f"postgresql://{cred}@{u.hostname}:{u.port or 5432}/{db}?sslmode=no-verify"
        if conn:
            print(f"postgresql://{cred}@/{db}?host=/cloudsql/{conn}")
            print(f"postgresql://{cred}@127.0.0.1:5432/{db}")
        else:
            print(direct)
            print(direct)
PY
sed -n 1p /tmp/daybook-db-urls.$$ | tr -d '\n' | put_secret DATABASE_URL
sed -n 2p /tmp/daybook-db-urls.$$ | tr -d '\n' | put_secret DATABASE_URL_PROXY
rm -f /tmp/daybook-db-urls.$$
echo "DATABASE_URL and DATABASE_URL_PROXY stored"

value_of() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//'; }
PRESENT_SECRETS="DATABASE_URL"
for key in $SECRET_KEYS; do
  val="$(value_of "$key")"
  if [ -n "$val" ]; then
    printf '%s' "$val" | put_secret "$key"
    PRESENT_SECRETS="$PRESENT_SECRETS $key"
    echo "$key stored"
  else
    echo "$key is empty in .env, skipped"
  fi
done
# Reddit needs both halves or neither.
case " $PRESENT_SECRETS " in
  *" REDDIT_CLIENT_ID "*) case " $PRESENT_SECRETS " in *" REDDIT_CLIENT_SECRET "*) ;; *) echo "REDDIT_CLIENT_ID is set without REDDIT_CLIENT_SECRET" >&2; exit 1;; esac;;
esac
for name in $PRESENT_SECRETS; do
  gcloud secrets add-iam-policy-binding "$name" --member "serviceAccount:$RUNTIME_SA" --role roles/secretmanager.secretAccessor --quiet >/dev/null
done
gcloud secrets add-iam-policy-binding DATABASE_URL_PROXY --member "serviceAccount:$DEPLOY_SA" --role roles/secretmanager.secretAccessor --quiet >/dev/null

say "Workload Identity Federation for GitHub Actions (no service account key)"
gcloud iam workload-identity-pools describe "$WIF_POOL" --location=global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$WIF_POOL" --location=global --display-name="GitHub"
gcloud iam workload-identity-pools providers describe "$WIF_PROVIDER" --workload-identity-pool="$WIF_POOL" --location=global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "$WIF_PROVIDER" --workload-identity-pool="$WIF_POOL" --location=global \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition="assertion.repository=='$GITHUB_REPO'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role roles/iam.workloadIdentityUser --quiet >/dev/null \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$WIF_POOL/attribute.repository/$GITHUB_REPO"
WIF_PROVIDER_NAME="projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$WIF_POOL/providers/$WIF_PROVIDER"

say "Allowing a public URL for the web app"
# The org restricts IAM members to its own domain, which blocks allUsers. This is a project-only exception;
# the web app is protected by its own password. Skip it with ALLOW_PUBLIC_WEB=0 if the org should keep the restriction.
if [ "${ALLOW_PUBLIC_WEB:-1}" = 1 ]; then
  cat > /tmp/daybook-policy.$$ <<POLICY
name: projects/$PROJECT/policies/iam.allowedPolicyMemberDomains
spec:
  rules:
  - allowAll: true
POLICY
  gcloud org-policies set-policy /tmp/daybook-policy.$$ >/dev/null && echo "iam.allowedPolicyMemberDomains is relaxed for $PROJECT only"
  rm -f /tmp/daybook-policy.$$
fi

say "GitHub repository variables"
if command -v gh >/dev/null 2>&1; then
  gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo "$GITHUB_REPO" --body "$WIF_PROVIDER_NAME"
  gh variable set GCP_SERVICE_ACCOUNT --repo "$GITHUB_REPO" --body "$DEPLOY_SA"
  gh variable set GCP_PROJECT --repo "$GITHUB_REPO" --body "$PROJECT"
  gh variable set GCP_REGION --repo "$GITHUB_REPO" --body "$REGION"
  if [ -n "$CLOUDSQL_CONNECTION" ]; then
    gh variable set CLOUDSQL_CONNECTION --repo "$GITHUB_REPO" --body "$CLOUDSQL_CONNECTION"
  else
    gh variable delete CLOUDSQL_CONNECTION --repo "$GITHUB_REPO" >/dev/null 2>&1 || true
  fi
  gh variable set SECRETS_PRESENT --repo "$GITHUB_REPO" --body "$PRESENT_SECRETS"
  for key in $PLAIN_ENV_KEYS; do
    val="$(value_of "$key")"
    [ -n "$val" ] && gh variable set "$key" --repo "$GITHUB_REPO" --body "$val"
  done
else
  echo "gh is not installed: set GCP_WORKLOAD_IDENTITY_PROVIDER=$WIF_PROVIDER_NAME and GCP_SERVICE_ACCOUNT=$DEPLOY_SA as repository variables."
fi

say "Done. Push to main, or run: sh infra/gcp/deploy.sh"

# Shared settings for the Google Cloud scripts. Sourced, not run.
PROJECT="${PROJECT:-automate-linkedin-511215}"
REGION="${REGION:-asia-south1}"
GITHUB_REPO="${GITHUB_REPO:-dharmendrashah/content-planner}"

WEB_FUNCTION="daybook-web"
TICK_FUNCTION="daybook-tick"
SCHEDULER_JOB="daybook-tick"

RUNTIME_SA_NAME="daybook-runtime"
DEPLOY_SA_NAME="daybook-deployer"
SCHEDULER_SA_NAME="daybook-scheduler"
RUNTIME_SA="$RUNTIME_SA_NAME@$PROJECT.iam.gserviceaccount.com"
DEPLOY_SA="$DEPLOY_SA_NAME@$PROJECT.iam.gserviceaccount.com"
SCHEDULER_SA="$SCHEDULER_SA_NAME@$PROJECT.iam.gserviceaccount.com"

WIF_POOL="github"
WIF_PROVIDER="content-planner"

# Variables that are not secret, set on both functions.
PLAIN_ENV_KEYS="LLM_MODEL JUDGE_MODEL EMBEDDING_PROVIDER SCHEDULE_TZ MINDCASE_DAILY_BUDGET_INR GLOBAL_DAILY_BUDGET_INR MAX_USERS OWNER_EMAIL ADMIN_GROUP AUTHENTIK_ISSUER AUTHENTIK_CLIENT_ID PUBLIC_URL"
# Values that are secret. Each becomes a Secret Manager secret of the same name, and an env var on the functions.
SECRET_KEYS="AUTHENTIK_CLIENT_SECRET SESSION_SECRET GOOGLE_GENERATIVE_AI_API_KEY MINDCASE_API_KEY SCRAPLING_MCP_AUTH_TOKEN OPENAI_API_KEY REDDIT_CLIENT_ID REDDIT_CLIENT_SECRET"

say() { printf '\n==> %s\n' "$*"; }

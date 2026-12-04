#!/usr/bin/env bash
# Batch 188: after the functions deploy, grant the public invoker role to the tosApi
# Batch 189: the grant logs every HTTP status and any non-JSON body, and retries the
# IAM read/write on the regional v1 endpoint when the v2 one answers non-JSON.
# Cloud Run service so the site's /api traffic is not refused 401. Batch 187's --force
# (cleanup-policy fix) stays.
# Runs only when DEPLOY_FUNCTIONS=true in the Netlify environment. The service
# account the server already uses is resolved into the build environment by
# Netlify's secret store, so no Google sign-in is needed here. Every failure
# is logged and swallowed: the site build must never fail because of this.
set -u
if [ "${DEPLOY_FUNCTIONS:-}" != "true" ]; then
  echo "[fn-deploy] gate off (DEPLOY_FUNCTIONS is not true), nothing to do"
  exit 0
fi
if [ -z "${FIREBASE_SERVICE_ACCOUNT_KEY:-}" ]; then
  echo "[fn-deploy] FIREBASE_SERVICE_ACCOUNT_KEY missing from build env, aborting (site build continues)"
  exit 0
fi
cleanup() { rm -f /tmp/sa.json functions/.env 2>/dev/null || true; }
trap cleanup EXIT
printf '%s' "$FIREBASE_SERVICE_ACCOUNT_KEY" > /tmp/sa.json
export GOOGLE_APPLICATION_CREDENTIALS=/tmp/sa.json
echo "[fn-deploy] installing functions dependencies..."
npm --prefix functions install --include=dev --no-audit --no-fund --loglevel=error || { echo "[fn-deploy] functions install failed (non-fatal)"; exit 0; }
echo "[fn-deploy] writing functions/.env from the build environment..."
node scripts/fn-env.cjs || { echo "[fn-deploy] env generation failed (non-fatal)"; exit 0; }
echo "[fn-deploy] deploying functions to excellence-tutorial-b20f7 (predeploy build runs first)..."
timeout 480 npx --yes firebase-tools@latest deploy --only functions --project excellence-tutorial-b20f7 --force --non-interactive
echo "[fn-deploy] deploy exit status: $?"
echo "[fn-invoker] ensuring tosApi allows public invocations (allUsers -> run.invoker)..."
node scripts/fn-invoker.mjs || echo "[fn-invoker] grant step failed (non-fatal, site build continues)"
exit 0

#!/usr/bin/env node
// Batch 188: ensure the tosApi Cloud Run service allows public invocations so the
// site's /api traffic can reach it (a plain browser call was refused 401 after the
// batch 187 deploy). Runs inside the Netlify build with the same service account
// the deploy already uses (GOOGLE_APPLICATION_CREDENTIALS). Read-modify-write IAM:
// only adds roles/run.invoker to allUsers when missing. Never fatal: the site
// build must not fail because of this step.
import { readFileSync } from 'fs';
import crypto from 'crypto';

const PROJECT = 'excellence-tutorial-b20f7';
const REGION = 'us-central1';
const SERVICE = 'tosapi';
const ROLE = 'roles/run.invoker';
const MEMBER = 'allUsers';
const BASE = `https://run.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`;
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

try {
  const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({ iss: key.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key);
  const jwt = `${head}.${claim}.${sig.toString('base64url')}`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  const tok = await tokenRes.json();
  if (!tok.access_token) { console.log(`[fn-invoker] token exchange failed: ${JSON.stringify(tok).slice(0, 200)}`); process.exit(0); }
  const H = { authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json' };
  const getRes = await fetch(`${BASE}:getIamPolicy`, { method: 'POST', headers: H });
  const policy = await getRes.json();
  if (!policy.bindings) { console.log(`[fn-invoker] could not read IAM policy: ${JSON.stringify(policy).slice(0, 200)}`); process.exit(0); }
  const binding = policy.bindings.find((b) => b.role === ROLE);
  if (binding && binding.members.includes(MEMBER)) { console.log('[fn-invoker] tosApi already allows public invocations'); process.exit(0); }
  if (binding) binding.members.push(MEMBER);
  else policy.bindings.push({ role: ROLE, members: [MEMBER] });
  const setRes = await fetch(`${BASE}:setIamPolicy`, { method: 'POST', headers: H, body: JSON.stringify({ policy }) });
  const out = await setRes.json();
  if (out.bindings) console.log('[fn-invoker] tosApi now allows public invocations (allUsers -> roles/run.invoker)');
  else console.log(`[fn-invoker] setIamPolicy failed: ${JSON.stringify(out).slice(0, 200)}`);
} catch (err) {
  console.log(`[fn-invoker] grant step failed: ${String(err).slice(0, 200)}`);
}
process.exit(0);

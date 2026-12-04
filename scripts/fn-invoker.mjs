#!/usr/bin/env node
// Batch 189: same goal as batch 188 (grant the tosApi Cloud Run service the public
// invoker role so the site's /api traffic is not refused 401), but hardened. Batch
// 188's build log showed Google answering one of the IAM calls with an HTML error
// page, which crashed the JSON parser before any grant could happen. Now every call
// logs its HTTP status and, when the body is not JSON, the first bytes of that body
// so the build log names the real cause; and the IAM read/write falls back to the
// regional v1 endpoint when the v2 one answers non-JSON. Read-modify-write IAM:
// only adds roles/run.invoker to allUsers when missing. Never fatal: the site
// build must not fail because of this step.
import { readFileSync } from 'fs';
import crypto from 'crypto';

const PROJECT = 'excellence-tutorial-b20f7';
const REGION = 'us-central1';
const SERVICE = 'tosapi';
const ROLE = 'roles/run.invoker';
const MEMBER = 'allUsers';
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const V2 = `https://run.googleapis.com/v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`;
const V1 = `https://${REGION}-run.googleapis.com/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services/${SERVICE}`;

async function call(label, url, opts = {}) {
  try {
    const res = await fetch(url, opts);
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = null; }
    if (!json) {
      console.log(`[fn-invoker] ${label}: HTTP ${res.status}, non-JSON body: ${text.slice(0, 140).replace(/\s+/g, ' ')}`);
      return { ok: false, status: res.status };
    }
    if (res.status >= 400) {
      console.log(`[fn-invoker] ${label}: HTTP ${res.status}: ${text.slice(0, 160).replace(/\s+/g, ' ')}`);
      return { ok: false, status: res.status, json };
    }
    return { ok: true, status: res.status, json };
  } catch (err) {
    console.log(`[fn-invoker] ${label}: request failed: ${String(err).slice(0, 160)}`);
    return { ok: false };
  }
}

try {
  const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({ iss: key.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key);
  const jwt = `${head}.${claim}.${sig.toString('base64url')}`;
  const tokRes = await call('token exchange', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  if (!tokRes.ok || !tokRes.json || !tokRes.json.access_token) {
    console.log('[fn-invoker] no access token, grant not attempted');
    process.exit(0);
  }
  const H = { authorization: `Bearer ${tokRes.json.access_token}`, 'content-type': 'application/json' };
  let base = null;
  let policy = null;
  for (const [name, url] of [['v2', `${V2}:getIamPolicy`], ['v1', `${V1}:getIamPolicy`]]) {
    const r = await call(`${name} getIamPolicy`, url, { method: 'POST', headers: H });
    if (r.ok && r.json && r.json.bindings) { base = url.slice(0, url.indexOf(':getIamPolicy')); policy = r.json; break; }
  }
  if (!policy) {
    console.log('[fn-invoker] could not read the tosApi IAM policy from either endpoint, grant not attempted');
    process.exit(0);
  }
  const binding = policy.bindings.find((b) => b.role === ROLE);
  if (binding && binding.members.includes(MEMBER)) { console.log('[fn-invoker] tosApi already allows public invocations'); process.exit(0); }
  if (binding) binding.members.push(MEMBER);
  else policy.bindings.push({ role: ROLE, members: [MEMBER] });
  const setRes = await call(`${base === V2 ? 'v2' : 'v1'} setIamPolicy`, `${base}:setIamPolicy`, { method: 'POST', headers: H, body: JSON.stringify({ policy }) });
  if (setRes.ok && setRes.json && setRes.json.bindings) console.log('[fn-invoker] tosApi now allows public invocations (allUsers -> roles/run.invoker)');
  else console.log('[fn-invoker] setIamPolicy did not confirm, grant not applied');
} catch (err) {
  console.log(`[fn-invoker] grant step failed: ${String(err).slice(0, 200)}`);
}
process.exit(0);

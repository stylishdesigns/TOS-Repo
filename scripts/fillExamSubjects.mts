/**
 * One-off backfill (batch 136): sign in as the TOS admin and write the
 * default subject list of every launch exam programme into the registry,
 * using the same PATCH /api/tos/exam-types/:id route the console uses.
 * Runs only from GitHub Actions with the E2E_TOS_ADMIN_* secrets; the
 * password never leaves the runner.
 */
import { DEFAULT_SUBJECT_LISTS, mergeDefaultSubjects } from '../src/lib/examSubjects';

const BASE = (process.env.E2E_BASE_URL || 'https://deploy-preview-5--tutorialos.netlify.app').replace(/\/$/, '');
const email = process.env.E2E_TOS_ADMIN_EMAIL;
const password = process.env.E2E_TOS_ADMIN_PASSWORD;
if (!email || !password) { console.error('TOS admin credentials missing.'); process.exit(1); }

const page = await fetch(`${BASE}/`).then((r) => r.text());
const entry = page.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
if (!entry) { console.error('Could not find the app bundle.'); process.exit(1); }
const bundle = await fetch(`${BASE}/${entry}`).then((r) => r.text());
const apiKey = bundle.match(/apiKey:\s*"([^"]+)"/)?.[1] || bundle.match(/"(AIza[A-Za-z0-9_-]{30,})"/)?.[1];
if (!apiKey) { console.error('Could not find the web API key.'); process.exit(1); }

const signin = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password, returnSecureToken: true }),
}).then((r) => r.json());
if (!signin.idToken) { console.error('Sign-in failed:', signin.error?.message || signin); process.exit(1); }
const headers = { Authorization: `Bearer ${signin.idToken}`, 'Content-Type': 'application/json' };

const list = await fetch(`${BASE}/api/tos/exam-types`, { headers }).then((r) => r.json());
const exams = Array.isArray(list?.exams) ? list.exams : [];
if (!exams.length) { console.error('No exams on file.'); process.exit(1); }

let failures = 0;
for (const [id, defaults] of Object.entries(DEFAULT_SUBJECT_LISTS)) {
  const exam = exams.find((e: any) => e.id === id);
  if (!exam) { console.log(`skip ${id}: not in the registry`); continue; }
  const { merged, added, kept } = mergeDefaultSubjects(exam.subjects, defaults as never);
  if (!added.length) { console.log(`ok    ${exam.name}: already filled (${kept} subjects)`); continue; }
  const res = await fetch(`${BASE}/api/tos/exam-types/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers, body: JSON.stringify({ subjects: merged }),
  }).then((r) => r.json());
  const got = Array.isArray(res?.exam?.subjects) ? res.exam.subjects.length : -1;
  if (got < 0) { failures++; console.log(`FAIL  ${exam.name}:`, res?.error || res); continue; }
  console.log(`ok    ${exam.name}: +${added.length} added, ${kept} kept, ${got} stored`);
}
process.exit(failures ? 1 : 0);

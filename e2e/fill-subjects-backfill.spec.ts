/**
 * One-off backfill (batch 136): sign in as the TOS admin and write the
 * default subject list of every launch exam programme into the registry
 * through the same PATCH /api/tos/exam-types/:id route the console uses.
<<<<<<< HEAD
 * Runs only in CI with the E2E_TOS_ADMIN_* secrets; the password never
 * leaves the runner. Remove once the registry is filled.
=======
 * Runs only in CI with the TOS_CHECK_ADMIN_* secrets (the TOS console admin
 * sign-in); the password never leaves the runner. Remove once the registry is filled.
>>>>>>> 385ebc9 (one-off: e2e backfill fills the registry subject lists from batch 136 defaults)
 */
import { test } from '@playwright/test';
import { DEFAULT_SUBJECT_LISTS, mergeDefaultSubjects } from '../src/lib/examSubjects';

const BASE = process.env.E2E_BASE_URL || 'https://deploy-preview-5--tutorialos.netlify.app';

test('one-off: fill the registry subject lists from TOS defaults', async () => {
<<<<<<< HEAD
  test.skip(!process.env.E2E_TOS_ADMIN_EMAIL || !process.env.E2E_TOS_ADMIN_PASSWORD, 'TOS admin credentials not configured');
=======
  const ADMIN_EMAIL = process.env.TOS_CHECK_ADMIN_EMAIL || process.env.E2E_TOS_ADMIN_EMAIL || '';
  const ADMIN_PASSWORD = process.env.TOS_CHECK_ADMIN_PASSWORD || process.env.E2E_TOS_ADMIN_PASSWORD || '';
  console.log(`backfill: admin credentials ${ADMIN_EMAIL ? 'configured' : 'MISSING'}`);
  test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'TOS admin credentials not configured');
>>>>>>> 385ebc9 (one-off: e2e backfill fills the registry subject lists from batch 136 defaults)
  test.setTimeout(120_000);

  const page = await fetch(`${BASE}/`).then((r) => r.text());
  const entry = page.match(/assets\/index-[A-Za-z0-9_-]+\.js/)?.[0];
  if (!entry) throw new Error('Could not find the app bundle.');
  const bundle = await fetch(`${BASE}/${entry}`).then((r) => r.text());
  const apiKey = bundle.match(/"(AIza[A-Za-z0-9_-]{30,})"/)?.[1];
  if (!apiKey) throw new Error('Could not find the web API key.');

  const signin = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
<<<<<<< HEAD
    body: JSON.stringify({ email: process.env.E2E_TOS_ADMIN_EMAIL, password: process.env.E2E_TOS_ADMIN_PASSWORD, returnSecureToken: true }),
=======
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, returnSecureToken: true }),
>>>>>>> 385ebc9 (one-off: e2e backfill fills the registry subject lists from batch 136 defaults)
  }).then((r) => r.json()) as { idToken?: string; error?: { message?: string } };
  if (!signin.idToken) throw new Error(`Sign-in failed: ${signin.error?.message || 'unknown'}`);
  const headers = { Authorization: `Bearer ${signin.idToken}`, 'Content-Type': 'application/json' };

  const list = await fetch(`${BASE}/api/tos/exam-types`, { headers }).then((r) => r.json());
  const exams = Array.isArray(list?.exams) ? list.exams : [];
  if (!exams.length) throw new Error('No exams on file.');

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
  if (failures) throw new Error(`${failures} exam list(s) failed to fill.`);
});

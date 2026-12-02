/**
 * One-off backfill (batch 136): sign in as the TOS admin and write the
 * default subject list of every launch exam programme into the registry
 * through the same PATCH /api/tos/exam-types/:id route the console uses.
 * Runs only in CI with the TOS_CHECK_ADMIN_* secrets (the TOS console admin
 * sign-in); the password never leaves the runner. Remove once the registry is filled.
 * RETIRED (batch 142, 2 Dec 2026): the registry was filled manually in the TOS UI
 * and the admin-credential plan was dropped, so the test is skipped unconditionally.
 */
import { test } from '@playwright/test';
import { DEFAULT_SUBJECT_LISTS, mergeDefaultSubjects } from '../src/lib/examSubjects';

const BASE = process.env.E2E_BASE_URL || 'https://deploy-preview-5--tutorialos.netlify.app';

test('one-off: fill the registry subject lists from TOS defaults', async () => {
  const ADMIN_EMAIL = process.env.TOS_CHECK_ADMIN_EMAIL || process.env.E2E_TOS_ADMIN_EMAIL || '';
  const ADMIN_PASSWORD = process.env.TOS_CHECK_ADMIN_PASSWORD || process.env.E2E_TOS_ADMIN_PASSWORD || '';
  console.log(`backfill: admin credentials ${ADMIN_EMAIL ? 'configured' : 'MISSING'}`);
  test.skip(true, 'obsolete: the registry subject lists were filled manually in the TOS UI (Dec 2026) and the admin-credential plan was dropped, so this one-off spec no longer runs on CI');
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
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, returnSecureToken: true }),
  }).then((r) => r.json()) as { idToken?: string; error?: { message?: string } };
  if (!signin.idToken) throw new Error(`Sign-in failed: ${signin.error?.message || 'unknown'}`);
  const headers = { Authorization: `Bearer ${signin.idToken}`, 'Content-Type': 'application/json' };

  // Mirror the app's own sign-in step: session sync runs the one-time
  // platform bootstrap (it stamps the tos claim when the address is on the
  // server's bootstrap list) and echoes the caller's claims, so a grant
  // problem is visible here instead of masked as an empty exam list.
  const sync = await fetch(`${BASE}/api/session/sync`, { method: 'POST', headers }).then((r) => r.json()) as {
    success?: boolean; claims?: { tos?: boolean }; centreCount?: number; error?: string; detail?: string;
  };
  console.log(`backfill: session sync ${JSON.stringify({ success: sync.success, tos: sync.claims?.tos ?? null, centres: sync.centreCount ?? null, error: sync.error || null })}`);

  const res = await fetch(`${BASE}/api/tos/exam-types`, { headers });
  const list = await res.json().catch(() => null) as { exams?: { id?: string; name?: string; subjects?: string[] }[]; error?: string } | null;
  const exams = Array.isArray(list?.exams) ? list.exams : [];
  if (!exams.length) {
    throw new Error(`Exam list read failed: HTTP ${res.status} ${JSON.stringify(list)?.slice(0, 300)}`);
  }

  let failures = 0;
  for (const [id, defaults] of Object.entries(DEFAULT_SUBJECT_LISTS)) {
    const exam = exams.find((e: any) => e.id === id);
    if (!exam) { console.log(`skip ${id}: not in the registry`); continue; }
    const { merged, added, kept } = mergeDefaultSubjects(exam.subjects, defaults as never);
    if (!added.length) { console.log(`ok    ${exam.name}: already filled (${kept} subjects)`); continue; }
    const patch = await fetch(`${BASE}/api/tos/exam-types/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers, body: JSON.stringify({ subjects: merged }),
    }).then((r) => r.json()) as { exam?: { subjects?: unknown[] }; error?: string };
    const got = Array.isArray(patch?.exam?.subjects) ? patch.exam.subjects.length : -1;
    if (got < 0) { failures++; console.log(`FAIL  ${exam.name}:`, JSON.stringify(patch).slice(0, 300)); continue; }
    console.log(`ok    ${exam.name}: +${added.length} added, ${kept} kept, ${got} stored`);
  }
  if (failures) throw new Error(`${failures} exam list(s) failed to fill.`);
});

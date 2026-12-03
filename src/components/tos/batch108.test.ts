/**
 * Batch 108: two fixes.
 * (1) The admin Subjects page's Most Registered card: the check mark beside
 *     the subject name is gone, and the name gets the whole card width and
 *     wraps instead of truncating, so the full name shows on phones.
 * (2) Tutor AI works again in the student portal: the server resolves the
 *     caller's centre from their own students record when the membership
 *     query comes up empty, because students activated through the seats
 *     panel carry doc-id-keyed membership rows with no uid field, which the
 *     query cannot see. That query-only fallback is what 403'd every student
 *     AI message since batch 102 removed the client-sent centreId.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const subjects = read('src/components/academics/SubjectsManager.tsx');
const tutorAi = read('src/server/tutorAiRoutes.ts');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// --- 1. The Most Registered card ---
ok('SubjectsManager: the check-mark icon no longer sits beside the Most Registered name',
  !subjects.includes('<CheckCircle2'));
ok('SubjectsManager: the icon import is gone',
  !/^\s*CheckCircle2,/m.test(subjects));
ok('SubjectsManager: the name no longer truncates at a fixed width',
  !subjects.includes('truncate max-w-[120px]'));
ok('SubjectsManager: the name wraps inside the card instead of spilling',
  subjects.includes('break-words'));
ok('SubjectsManager: the name keeps a smaller, full-visible size',
  subjects.includes('text-xl font-black text-slate-900 leading-tight break-words'));
ok('SubjectsManager: the candidate count line still names the holder',
  subjects.includes('By {mostRegistered.count} Candidates'));

// --- 2. Tutor AI centre resolution for students ---
ok('tutorAiRoutes: the membership-query fallback is still first when no centreId is sent',
  tutorAi.includes('const memberships = await listActiveMembershipsForUser(caller.uid);'));
ok('tutorAiRoutes: when the query finds nothing, the student\u2019s own students record is read',
  /const stu = await adminDb\.collection\('students'\)\.doc\(caller\.uid\)\.get\(\);/.test(tutorAi));
ok('tutorAiRoutes: the centre comes from the students record\u2019s centreId field',
  tutorAi.includes("const cid = String((stu.data() as any)?.centreId || '').trim();"));
ok('tutorAiRoutes: the fallback still validates access through requireMembership',
  tutorAi.includes('await requireMembership(caller, cid);'));
ok('tutorAiRoutes: real access errors are never swallowed by the fallback',
  tutorAi.includes('if (err?.status) throw err;'));
ok('tutorAiRoutes: a caller with neither path still gets the access error',
  tutorAi.includes("throw httpError(403, 'You do not have access to this feature.')"));

console.log(`batch 108: all checks pass (${passed})`);

/**
 * Batch 115 checks: a student can sit more than one exam programme. The
 * enrolment form and the student's own academic-details editor tick each
 * programme and pick that programme's subjects beneath it, capped at each
 * exam's TOS subject maximum; practice and mock exams read the whole exam
 * set across the student's programmes, not just the primary one.
 * Run: npx tsx src/components/tos/batch115.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

let passed = 0;
function check(name: string, cond: boolean) {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
}

// --- 1. the student record carries the multi-programme picks ---
{
  const types = read('src/types.ts');
  check('types: Student carries a programmes field', /programmes\?: Array<\{ programmeId: string; programmeName: string; subjects: string\[\] \}>/.test(types));
}

// --- 2. server: the fee route accepts and stores the picks ---
{
  const server = read('server.ts');
  check('server: route reads req.body.programmes', server.includes('Array.isArray(req.body?.programmes)'));
  // BATCH 123: the programmes-array path now resolves forgivingly - a pick
  // left behind by a deleted programme drops out instead of failing the save -
  // so only the legacy single-programme path still rejects unknown names.
  check('server: the legacy single-programme path still rejects unknown names', (server.match(/That programme is not one of your facility's programmes/g) || []).length >= 1);
  check('server: array picks resolve forgivingly (ghost picks drop)', server.includes('resolveLiveProgrammePicks(programmesInput'));
  check('server: caps read from the exam registry', server.includes('const examCaps = new Map<string, number>();'));
  check('server: subjects clamped to the exam cap', server.includes('entry.subjects.slice(0, cap)'));
  // BATCH 137: the stored fee now carries the fee resolved LIVE from the
  // student's full pick set (package price or sum of fees), never the first
  // programme's fee alone, so the copy the payment path reads cannot go stale.
  check('server: the resolved live fee drives the stored fee (batch 137)', server.includes('const rawFee = liveProgrammeFee;'));
  check('server: route stores the programmes array', server.includes('updates.programmes = resolvedProgrammes;'));
  check('server: legacy fields kept in sync (exam + subject union)', server.includes('updates.examToRegister = canonicalName;') && server.includes('unionSubjects'));
  check('server: response echoes programmes', server.includes('programmes: updates.programmes !== undefined'));
}

// --- 3. server: public caps endpoint + video filter reads the set ---
{
  const ext = read('src/server/extendedRoutes.ts');
  check('routes: public exam-registry endpoint exists', ext.includes("/api/public/exam-registry"));
  check('routes: registry returns caps per exam', ext.includes('maxSubjects: Number.isFinite(Number(e.maxSubjects))'));
  check('routes: video filter reads student.programmes', ext.includes('if (Array.isArray(row.programmes)) {'));
}

// --- 4. invite route: picks saved on the enrolled record ---
{
  const inv = read('src/server/studentInvite.ts');
  check('invite: normalized shape carries programmes', inv.includes('programmes: Array<{ programmeId: string; programmeName: string; subjects: string[] }>'));
  check('invite: validates and clamps each entry', inv.includes('.slice(0, 8)') && inv.includes('.filter((p: any) => p.programmeName)'));
  check('invite: doc stores the picks when present', inv.includes('...((v.programmes || []).length > 0 ? { programmes: v.programmes } : {})'));
  check('invite: subject union cap raised to 40', inv.includes('slice(0, 40)'));
}

// --- 5. enrolment form: tick programmes, pick per-programme subjects ---
{
  const sl = read('src/components/students/StudentsList.tsx');
  check('students: picks state exists', sl.includes('const [programmePicks, setProgrammePicks]'));
  check('students: caps fetched from the registry', sl.includes("fetch('/api/public/exam-registry')"));
  check('students: cap lookup helper', sl.includes('const capForProgramme ='));
  check('students: extra ticks past the cap ignored', sl.includes('if (cap > 0 && x.subjects.length >= cap) return x;'));
  check('students: legacy fields synced from the picks', sl.includes('programmeId: programmePicks[0]?.programmeId'));
  check('students: validation demands a ticked programme', sl.includes("Tick at least one exam programme."));
  check('students: validation demands a subject per ticked programme', sl.includes("Pick at least one subject for every ticked programme."));
  check('students: each ticked programme shows its own subject pool', sl.includes('ticked && (') && sl.includes('togglePickSubject(String(p.id), sub, cap)'));
  check('students: payload carries the picks', sl.includes('programmes: programmePicks,'));
  check('students: the single-programme dropdown is gone', !sl.includes('Target Exam Programme *'));
  check('students: the flat subject block is gone', !sl.includes('Subjects to Register *'));
  check('students: reset clears the picks', sl.includes('setProgrammePicks([]);'));
}

// --- 6. academic details editor: the same pickers for the student ---
{
  const mt = read('src/components/student-portal/tabs/MoreTab.tsx');
  check('moretab: picks state exists', mt.includes('const [acadPicks, setAcadPicks]'));
  check('moretab: seeded from the record or the legacy track', mt.includes('programmeTrackLabel\n        ? [{ programmeId'));
  check('moretab: caps fetched from the registry', mt.includes("fetch('/api/public/exam-registry')"));
  check('moretab: centre programmes carry subject pools', mt.includes('setCentreProgrammeObjs('));
  check('moretab: tick toggles', mt.includes('const toggleAcadProgramme =') && mt.includes('const toggleAcadSubject ='));
  check('moretab: dirty covers the picks', mt.includes('acadPicksJson !== acadPicksBase'));
  check('moretab: save sends the picks', mt.includes('programmes: acadPicks }'));
  check('moretab: patch carries programmes and the union', mt.includes('patch.programmes = d.programmes;'));
  check('moretab: the editor tiles out the multi picker', mt.includes('acadEditing && centreProgrammeObjs.length > 0'));
  check('moretab: read-only view lists every programme', mt.includes("acadPicks.map((pk) => pk.programmeName).filter(Boolean).join"));
}

// --- 7. practice: questions come from every registered exam ---
{
  const pr = read('src/components/student-portal/tabs/classes/utils/practice.ts');
  check('practice: set matcher exists', pr.includes('export function examMatchesAnyStudent'));
  check('practice: shared filter accepts a set', pr.includes('export function examFilterMatches'));
  check('practice: bank interface accepts a set', pr.includes("examType?: string | string[]"));
  check('practice: topic filter uses the shared matcher', (pr.match(/examFilterMatches\(data\.examType, examType\)/g) || []).length === 2);
  const ps = read('src/components/student-portal/tabs/classes/PracticeSection.tsx');
  check('practice: student exams read the whole set', ps.includes('const studentExams = (() => {') && ps.includes('push(student.examToRegister);'));
  check('practice: questions fetch passes the set', ps.includes('studentExams.length ? studentExams : studentExam'));
}

// --- 8. mocks: an exam matches any registered programme ---
{
  const cbt = read('src/components/student-portal/tabs/CbtTab.tsx');
  check('mocks: exam name set built from programmes', cbt.includes('const studentExamNames = Array.from(new Set(['));
  check('mocks: both filter sites match any programme', (cbt.match(/studentExamNames\.some\(\(n\) => ex\.title\.toLowerCase\(\)\.includes\(n\)\)/g) || []).length === 2);
  check('mocks: empty set still shows everything', (cbt.match(/studentExamNames\.length === 0 \|\| /g) || []).length === 2);
}

console.log(`batch 115: ${passed} checks passed`);

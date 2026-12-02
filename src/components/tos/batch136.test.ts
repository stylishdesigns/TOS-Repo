/**
 * Batch 136 checks: auto-populating the registry's subject lists. TOS ships
 * a default subject list per launch exam programme (the popular subjects
 * that programme asks for, uppercased), the Settings registry card offers an
 * auto-fill with a dry-run preview (nothing is written until confirmed), a
 * registered exam matching a launch programme starts pre-filled, and the
 * merge keeps every subject the admin already saved.
 */
import * as fs from 'fs';
import {
  DEFAULT_SUBJECT_LISTS, defaultSubjectsForExam, mergeDefaultSubjects,
  normalizeExamSubjects, EXAM_SUBJECT_CAP, type ExamSubject,
} from '../../lib/examSubjects';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const routes = fs.readFileSync('src/server/extendedRoutes.ts', 'utf8');
const registry = fs.readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');

const LAUNCH_IDS = ['exam-jamb', 'exam-waec', 'exam-neco', 'exam-ijmb', 'exam-jupeb', 'exam-bece', 'exam-common-entrance'];

// --- defaults: shape ---
check('defaults: every launch exam has a default list',
  LAUNCH_IDS.every((id) => Array.isArray(DEFAULT_SUBJECT_LISTS[id]) && DEFAULT_SUBJECT_LISTS[id].length > 0));
check('defaults: every subject name is uppercase',
  Object.values(DEFAULT_SUBJECT_LISTS).every((list) => list.every((s) => s.name === s.name.toUpperCase())));
check('defaults: every subject carries a valid department',
  Object.values(DEFAULT_SUBJECT_LISTS).every((list) => list.every((s) => ['General', 'Science', 'Commercial', 'Arts'].includes(s.department))));
check('defaults: no duplicates within a list (case-insensitive)',
  Object.values(DEFAULT_SUBJECT_LISTS).every((list) => new Set(list.map((s) => s.name.toLowerCase())).size === list.length));
check('defaults: every list fits the registry cap',
  Object.values(DEFAULT_SUBJECT_LISTS).every((list) => list.length <= EXAM_SUBJECT_CAP));

// --- defaults: content sanity ---
check('defaults: JAMB puts English first',
  DEFAULT_SUBJECT_LISTS['exam-jamb'][0]?.name === 'ENGLISH LANGUAGE');
check('defaults: JAMB carries the four core sciences plus commercial trio',
  ['MATHEMATICS', 'PHYSICS', 'CHEMISTRY', 'BIOLOGY', 'ECONOMICS', 'COMMERCE', 'PRINCIPLES OF ACCOUNTS'].every(
    (n) => DEFAULT_SUBJECT_LISTS['exam-jamb'].some((s) => s.name === n)));
check('defaults: WAEC carries Further Maths, Civic Education and Financial Accounting',
  ['FURTHER MATHEMATICS', 'CIVIC EDUCATION', 'FINANCIAL ACCOUNTING'].every(
    (n) => DEFAULT_SUBJECT_LISTS['exam-waec'].some((s) => s.name === n)));
check('defaults: NECO mirrors WAEC, the subjects the two exams share',
  DEFAULT_SUBJECT_LISTS['exam-neco'].length === DEFAULT_SUBJECT_LISTS['exam-waec'].length);
check('defaults: A-level programmes carry the A-level staples',
  ['exam-ijmb', 'exam-jupeb'].every((id) => ['PHYSICS', 'CHEMISTRY', 'BIOLOGY', 'MATHEMATICS', 'GOVERNMENT', 'LITERATURE IN ENGLISH'].every(
    (n) => DEFAULT_SUBJECT_LISTS[id].some((s) => s.name === n))));
check('defaults: BECE carries the basic-education subjects',
  ['BASIC SCIENCE', 'BASIC TECHNOLOGY', 'CULTURAL AND CREATIVE ARTS', 'SOCIAL STUDIES'].every(
    (n) => DEFAULT_SUBJECT_LISTS['exam-bece'].some((s) => s.name === n)));
check('defaults: common entrance carries the reasoning papers',
  ['VERBAL REASONING', 'QUANTITATIVE REASONING', 'GENERAL PAPER'].every(
    (n) => DEFAULT_SUBJECT_LISTS['exam-common-entrance'].some((s) => s.name === n)));

// --- matching ---
check('matching: exact id wins', defaultSubjectsForExam('exam-jamb').length > 0);
check('matching: a name matches its programme', defaultSubjectsForExam(undefined, 'jamb').length > 0);
check('matching: a compound name still matches (JAMB (UTME))', defaultSubjectsForExam('exam-x1', 'JAMB (UTME)').length > 0);
check('matching: a custom exam nothing matches starts empty',
  defaultSubjectsForExam('exam-x2', 'NABTEB').length === 0 && defaultSubjectsForExam().length === 0);

// --- merge ---
const jamb = defaultSubjectsForExam('exam-jamb');
check('merge: an empty list takes the whole default list',
  (() => { const r = mergeDefaultSubjects([], jamb); return r.kept === 0 && r.added.length === jamb.length && r.merged.length === jamb.length; })());
check('merge: what the admin saved stays first and is not re-added',
  (() => {
    const existing = [{ name: 'ENGLISH LANGUAGE', department: 'General' }, { name: 'HISTORY OF ART', department: 'Arts' }];
    const r = mergeDefaultSubjects(existing, jamb);
    return r.kept === 2
      && r.merged[0]?.name === 'ENGLISH LANGUAGE'
      && r.merged[1]?.name === 'HISTORY OF ART'
      && !r.added.some((s) => s.name === 'ENGLISH LANGUAGE');
  })());
check('merge: matching is case-insensitive (lowercase English counts as added)',
  (() => {
    const r = mergeDefaultSubjects([{ name: 'english language', department: 'General' }], jamb);
    return r.kept === 1 && !r.added.some((s) => s.name === 'ENGLISH LANGUAGE');
  })());
check('merge: the merged list normalises clean and fits the cap',
  (() => {
    const full = Array.from({ length: EXAM_SUBJECT_CAP }, (_, i) => ({ name: `SUBJECT ${i}`, department: 'General' as const }));
    const r = mergeDefaultSubjects(full, jamb);
    return r.merged.length <= EXAM_SUBJECT_CAP && normalizeExamSubjects(r.merged).length === r.merged.length;
  })());
check('merge: unknown department in an existing list falls back to General, subjects kept',
  (() => {
    const r = mergeDefaultSubjects([{ name: 'WEIRD ONE', department: 'Vocational' }], jamb);
    return r.kept === 1 && r.merged[0]?.department === 'General';
  })());

// --- server wiring ---
check('server: POST /api/tos/exam-types pre-fills a matched programme from defaults',
  routes.includes('defaultSubjectsForExam(id, name)')
  && routes.includes("? normalizeExamSubjects(req.body?.subjects)"));
check('server: approving a custom exam request pre-fills a matched programme too',
  routes.includes('defaultSubjectsForExam(examId, name)'));
check('server: the caller can still send their own list instead',
  routes.includes('Array.isArray(req.body?.subjects)'));

// --- console wiring ---
check('console: the Settings registry card offers the auto-fill',
  registry.includes('Auto-fill subject lists') && registry.includes('defaultSubjectsForExam') && registry.includes('mergeDefaultSubjects'));
check('console: the preview is a dry run until confirm',
  registry.includes('Preview before anything is written') && registry.includes('applyFill'));
check('console: applying PATCHes one exam at a time with the merged list',
  registry.includes("method: 'PATCH', body: { subjects: item.merged }"));
check('console: the preview shows adds and keeps per exam',
  registry.includes('· add ') && registry.includes(', keep '));

if (failures) { console.log(`batch136: ${failures} failed`); process.exit(1); }
console.log('batch136: all passed');

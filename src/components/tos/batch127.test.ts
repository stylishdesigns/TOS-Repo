/**
 * Batch 127 checks: the academic-details editor resets fully when the popup
 * closes without saving (reopening shows the read-only view, never the edit
 * session), and question banks are programme-first: the TOS console must pick
 * an exam programme before any bank opens, that programme's MCQ / theory /
 * both switch sits on the bank screen itself, the pick is remembered on the
 * device, and the student's exam programme picker always shows before practice.
 * Run: npx tsx src/components/tos/batch127.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const moreTab = read('../student-portal/tabs/MoreTab.tsx');
const qb = read('./TosQuestionBank.tsx');
const sp = read('../student-portal/tabs/StudentPractice.tsx');

// Academic details: closing the popup discards the edit session.
ok(moreTab.includes("prevAcadModalRef.current === 'academic_details' && activeModal !== 'academic_details'"),
  'a close watcher fires only when the academic details modal is left');
ok(moreTab.includes('setAcadEditing(false);') && moreTab.includes("setAcadOpenProgramme('');"),
  'closing resets edit mode and the open programme dropdown');
ok(moreTab.includes('const picks = baseAcadPicks();'),
  'the drafts are reseeded from the stored record, not the unsaved edits');
ok((moreTab.match(/const picks = baseAcadPicks\(\);/g) || []).length >= 2,
  'the seed helper is shared by the open seed and the close reset');
ok(moreTab.includes('useRef, useMemo, useState') || moreTab.includes('useEffect, useMemo, useRef, useState'),
  'the watcher ref is imported');

// Question bank: programme-first, remembered pick, on-screen question types.
ok(!qb.includes("setExamPick('')") && !qb.includes('All exams'),
  'the unscoped All-exams view is gone');
ok(qb.includes("localStorage.getItem(QB_EXAM_KEY)") && qb.includes("localStorage.setItem(QB_EXAM_KEY"),
  'the exam programme pick is remembered on this device');
ok(qb.includes('Choose an exam programme'),
  'the gate screen asks for an exam programme before any bank opens');
ok(qb.includes("examPick === '' ? (") && qb.includes(") : (\n        <>"),
  'the tab content is scoped behind the programme pick');
ok(qb.includes('Question types · {picked.name}'),
  'the picked programme gets its own on-screen question types switch');
ok(qb.includes('saveQType(picked.id, t)'),
  'the on-screen switch saves to the same registry field the pipeline enforces');
ok(qb.includes('>Exam programme</span>'),
  'the chips row speaks exam-programme language');

// Student portal: the exam programme picker always shows before practice.
ok(!sp.includes('setStep(exams.length === 1 ? 2 : 1)'),
  'the exam step is never skipped, even with a single programme');
ok(sp.includes("setStep(1);\n    } else if (exams.length === 1) {\n      setPipeline(exams[0]);\n      setStep(1);"),
  'prefill lands on the programme picker with the single option preselected');
ok(sp.includes("'Choose your exam programme to start.'"),
  'the practice step names the exam programme');
ok(sp.includes("stepHeader('Choose a subject', 'Pick what you want to practise today.', () => setStep(1))"),
  'the subject step can always go back to the programme picker');

console.log(`batch127: ${passed} checks passed`);

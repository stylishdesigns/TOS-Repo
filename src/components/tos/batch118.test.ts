/**
 * Batch 118 checks: subjects driven by the exam programme on the student
 * side. The Registered Subjects card sits at the top of the academic-details
 * editor and is the pick surface (one app-branded chip section per ticked
 * exam programme, the exam's own max as the only limit), Save stays pinned at
 * the bottom, and practice and mocks gate per programme: a programme whose
 * subjects are short of its exam's max stays locked behind a nudge back to
 * Academic details.
 * Run: npx tsx src/components/tos/batch118.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  studentProgrammeGates,
  programmePicksOf,
  type ExamCaps,
} from '../../lib/programmeGate';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
let passed = 0;
const check = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
};

// --- Gate math (src/lib/programmeGate.ts) ---
const caps: Record<string, ExamCaps> = {
  JAMB: { minSubjects: 4, maxSubjects: 4 },
  WAEC: { minSubjects: 5, maxSubjects: 9 },
  IJMB: { minSubjects: 0, maxSubjects: 0 },
};
check('gate: capped programme short of its max is locked', (() => {
  const g = studentProgrammeGates({ programmes: [{ programmeName: 'JAMB', subjects: ['Mathematics', 'English'] }] }, caps);
  return g.length === 1 && g[0].cap === 4 && g[0].have === 2 && g[0].complete === false;
})());
check('gate: capped programme at its max is complete', (() => {
  const g = studentProgrammeGates({ programmes: [{ programmeName: 'JAMB', subjects: ['a', 'b', 'c', 'd'] }] }, caps);
  return g[0].complete === true && g[0].have === 4;
})());
check('gate: a cap of 0 means no cap, always open', (() => {
  const g = studentProgrammeGates({ programmes: [{ programmeName: 'IJMB', subjects: [] }] }, caps);
  return g[0].cap === 0 && g[0].complete === true;
})());
check('gate: an exam missing from the registry sets no cap', (() => {
  const g = studentProgrammeGates({ programmes: [{ programmeName: 'Custom Exam', subjects: ['x'] }] }, caps);
  return g[0].cap === 0 && g[0].complete === true;
})());
check('gate: legacy student falls back to programmeName + subjects union', (() => {
  const g = studentProgrammeGates({ programmeName: 'WAEC', subjects: ['a', 'b', 'c'] }, caps);
  return g.length === 1 && g[0].name === 'WAEC' && g[0].have === 3 && g[0].complete === false && g[0].isPrimary;
})());
check('gate: no programmes and no legacy name means no gate', (() => {
  return studentProgrammeGates({ subjects: ['a'] }, caps).length === 0;
})());
check('gate: per-programme subjects count for their own programme', (() => {
  const g = studentProgrammeGates(
    { programmes: [{ programmeName: 'JAMB', subjects: ['a', 'b', 'c', 'd'] }, { programmeName: 'WAEC', subjects: ['a'] }] },
    caps,
  );
  return g[0].complete === true && g[1].complete === false;
})());
check('picks: programmePicksOf matches case-insensitively', (() => {
  const picks = programmePicksOf({ programmes: [{ programmeName: 'Jamb', subjects: ['Biology'] }] }, 'JAMB');
  return picks.length === 1 && picks[0] === 'Biology';
})());
check('picks: unknown programme yields empty', (() => programmePicksOf({ programmes: [] }, 'JAMB').length === 0)());

// --- Academic details: Registered Subjects card on top ---
const moreTab = read('../student-portal/tabs/MoreTab.tsx');
check('academic details: the card asks the student to tick a programme below, then pick here', moreTab.includes("Tick an exam programme below, then pick its subjects here."));
check('academic details: the card tells the student where picks go', moreTab.includes("Pick each ticked programme's subjects here."));
check('academic details: picks are chip buttons wired to the capped toggle', moreTab.includes('onClick={() => toggleAcadSubject(pk.programmeName, sub, cap)}'));
check('academic details: chip shows the live count against the cap', moreTab.includes('${pk.subjects.length} / ${cap} selected'));
check('academic details: the chip carries the app check mark when picked', moreTab.includes('{on ? <Check className="w-3 h-3" /> : null}{sub}'));
check('academic details: the inline checkbox grid is gone', !moreTab.includes('mt-1 ml-6 grid grid-cols-2 gap-1.5'));
check('academic details: the tick rows point at the card above', moreTab.includes('Tick each programme you sit, then pick its subjects on the Registered Subjects card above.'));
check('academic details: exactly one subjects modal placeholder remains', (moreTab.match(/\{subjectsModal\}/g) || []).length === 1);
check('academic details: the old bottom block is gone', !moreTab.includes('Registered subjects, moved here from its own section.'));
check('academic details: Save mentions programmes and subjects', moreTab.includes('Saves your department, exam programmes and registered subjects.'));
check('academic details: the finish-your-subjects nudge opens the academic editor', moreTab.includes("setActiveModal('academic_details'); setAcadEditing(true);"));
check('academic details: the new flag is consumed on mount', moreTab.includes("sessionStorage.getItem('EXCELLENCE_open_academic_details')"));
check('academic details: the legacy popup button survives for facilities without programmes', (moreTab.match(/Add or remove/g) || []).length === 1);

// --- Practice tab gates ---
const practice = read('../student-portal/tabs/StudentPractice.tsx');
check('practice tab: builds gates from the exam registry caps', practice.includes('studentProgrammeGates(student, examCaps)'));
check('practice tab: practice stays locked while the active programme is short', practice.includes("screen === 'home' && gateLocked && activeGate"));
check('practice tab: the nudge names the programme and the shortfall', practice.includes('Complete your {activeGate.name} subjects') && practice.includes('You have {activeGate.have} of {activeGate.cap}'));
check('practice tab: the nudge opens the academic details editor', practice.includes("sessionStorage.setItem('EXCELLENCE_open_academic_details', '1')"));
check('practice tab: subjects scope to the active programme picks first', practice.includes('const base = programmePicks.length > 0 ? programmePicks : (student?.subjects || []);'));
check('practice tab: multi-programme students get switch chips', practice.includes('gates.length > 1'));
check('practice tab: the blocked card points at Academic details', practice.includes('Finish your picks in Academic details'));

// --- Classes practice gate ---
const section = read('../student-portal/tabs/classes/PracticeSection.tsx');
check('classes practice: gates built the same way', section.includes('studentProgrammeGates(student, examCaps)'));
check('classes practice: locked programme shows the nudge instead of topics', section.includes('if (gateLocked && activeGate) {'));
check('classes practice: subject list scopes to the active picks', section.includes('if (activeGate && programmePicks.length > 0) return programmePicks;'));
check('classes practice: the selected subject resets when the programme changes', section.includes('!availableSubjects.includes(selectedSubject)'));
check('classes practice: chips row above the subject chips for multi-programme students', (section.match(/gates\.length > 1/g) || []).length === 2);

// --- Mock tab gate ---
const mock = read('../student-portal/tabs/StudentMockTab.tsx');
check('mock tab: gates built from the caps', mock.includes('studentProgrammeGates(student || {}, examCaps)'));
check('mock tab: the day strip hides while the programme is short', mock.includes("tab === 'day' && status && !gateLocked && ("));
check('mock tab: today\u2019s mock hides while the programme is short', mock.includes("dayOffset === 0 && status && !gateLocked && ("));
check('mock tab: past days hide while the programme is short', mock.includes("dayOffset !== 0 && !gateLocked && ("));
check('mock tab: the nudge names the programme and the shortfall', mock.includes('Complete your {activeGate.name} subjects') && mock.includes('{activeGate.name} mocks open once you finish the picks.'));
check('mock tab: the nudge opens the academic details editor', mock.includes("sessionStorage.setItem('EXCELLENCE_open_academic_details', '1')"));
check('mock tab: chips only for multi-programme students and only when open', mock.includes("!gateLocked && gates.length > 1"));

console.log(`BATCH118: ${passed} checks passed`);

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { programmePicksOf } from '../../lib/programmeGate';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
let passed = 0;
const check = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
};

// --- Picks helper (src/lib/programmeGate.ts) ---
check('picks: programmePicksOf matches case-insensitively', (() => {
  const picks = programmePicksOf({ programmes: [{ programmeName: 'Jamb', subjects: ['Biology'] }] }, 'JAMB');
  return picks.length === 1 && picks[0] === 'Biology';
})());
check('picks: unknown programme yields empty', (() => programmePicksOf({ programmes: [] }, 'JAMB').length === 0)());
check('gate: the completeness gate is gone from the shared helper', (() => {
  const lib = read('../../lib/programmeGate.ts');
  return !lib.includes('studentProgrammeGates') && !lib.includes('fetchExamCaps') && lib.includes('programmePicksOf');
})());

// --- Academic details: Registered Subjects card on top ---
const moreTab = read('../student-portal/tabs/MoreTab.tsx');
check('academic details: the registered summary card is gone from the exam-programmes flow', !moreTab.includes("Tick an exam programme above, then pick its subjects.") && !moreTab.includes("Each ticked programme above lists its subjects out; tap the ones you sit."));
check('academic details: the picker chips toggle, tap again removes', moreTab.includes('subjects: x.subjects.filter((s) => s !== sub)'));
check('academic details: picks are chip buttons wired to the capped toggle', moreTab.includes('onClick={() => { if (!isComp) toggleAcadSubject(p.name, sub, cap); }}'));
check('academic details: chip shows the live count against the cap', moreTab.includes('${pick ? keptAcadSubjects(p.name, pick.subjects).length : 0} / ${cap} selected'));
check('academic details: the chip carries the app check mark when picked', moreTab.includes('{on ? <Check className="w-3 h-3 text-emerald-600" /> : null}{sub}'));
check('academic details: the inline checkbox grid is gone', !moreTab.includes('mt-1 ml-6 grid grid-cols-2 gap-1.5'));
check('academic details: the picker explains tap-to-toggle', moreTab.includes('Tick each programme you sit, then tap its subjects: tap once to pick, tap again to remove.'));
check('academic details: exactly one subjects modal placeholder remains', (moreTab.match(/\{subjectsModal\}/g) || []).length === 1);
check('academic details: the old bottom block is gone', !moreTab.includes('Registered subjects, moved here from its own section.'));
check('academic details: the finish-your-subjects nudge opens the academic editor', moreTab.includes("setActiveModal('academic_details'); setAcadEditing(true);"));
check('academic details: the new flag is consumed on mount', moreTab.includes("sessionStorage.getItem('EXCELLENCE_open_academic_details')"));
check('academic details: the legacy popup button survives for facilities without programmes', (moreTab.match(/Add or remove/g) || []).length === 1);
check('academic details: the Save/Edit button caption is gone', !moreTab.includes('Saves your department, exam programmes and registered subjects.'));

// --- Practice is always open (batch 121) ---
const practice = read('../student-portal/tabs/StudentPractice.tsx');
check('practice tab: no completeness gate anywhere', !practice.includes('gateLocked') && !practice.includes('studentProgrammeGates') && !practice.includes('fetchExamCaps'));
check('practice tab: no locked nudge card', !practice.includes("You have {activeGate.have} of {activeGate.cap}"));
check('practice tab: subjects scope to the active programme picks first', practice.includes('const base = programmePicks.length > 0 ? programmePicks : (student?.subjects || []);'));
check('practice tab: a student with no picks gets the pick-subjects card', practice.includes("if (screen === 'home' && registeredSubjects.length === 0) {") && practice.includes('Pick your subjects in Academic details'));
check('practice tab: picks with no bank questions get the honest not-available card, no pick nudge', practice.includes("if (screen === 'home' && subjectsBlocked) {") && practice.includes("aren&apos;t available yet.") && practice.includes('Your subjects are all set') && !practice.includes('Ask your facility to register your subjects'));
check('practice tab: the step-1 exam chooser still switches programmes', practice.includes('examChoices.map((et) => ('));

// --- Classes practice ---
const section = read('../student-portal/tabs/classes/PracticeSection.tsx');
check('classes practice: no completeness gate anywhere', !section.includes('gateLocked') && !section.includes('studentProgrammeGates') && !section.includes('fetchExamCaps'));
check('classes practice: subject list scopes to the active picks', section.includes('if (programmePicks.length > 0) return programmePicks;'));
check('classes practice: the selected subject resets when the programme changes', section.includes('!availableSubjects.includes(selectedSubject)'));
check('classes practice: one chips row for multi-programme students, without n/cap counts', (section.match(/programmeNames\.length > 1/g) || []).length === 1 && !section.includes('g.have}/${g.cap}'));

// --- Mock tab ---
const mock = read('../student-portal/tabs/StudentMockTab.tsx');
check('mock tab: no completeness gate anywhere', !mock.includes('gateLocked') && !mock.includes('studentProgrammeGates') && !mock.includes('fetchExamCaps') && !mock.includes('Finish my picks'));
check('mock tab: the day strip always shows', mock.includes("tab === 'day' && status && ("));
check("mock tab: today's mock always shows", mock.includes("dayOffset === 0 && status && ("));
check('mock tab: past days always show', mock.includes("dayOffset !== 0 && ("));

console.log(`BATCH118: ${passed} checks passed`);

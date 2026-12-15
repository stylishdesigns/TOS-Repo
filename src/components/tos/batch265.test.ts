// Batch 265: the learning-resources dropdown reads uppercase everywhere and
// Mathematics rejoins the video library. Two user reports drove this batch:
// (1) the tutor portal's Home quick access cards and the whole More section
// (except the facility name + version line at the bottom) needed bigger text;
// (2) the student video classes dropdown showed lowercase profile strings
// ("English language", "financial accounting") and Mathematics fetched no
// videos at all: batch 241's server-side subject scoping keys each side
// through subjectKey, and Mathematics is the one subject the exam bodies
// name differently (JAMB "Mathematics", WAEC/NECO "General Mathematics")
// with no family merge, so videos filed under one name never matched a
// student registered under the other. English and Financial Accounting kept
// working precisely because their batch 249 families merge the two names.
import { readFileSync } from 'fs';
import { SUBJECT_FAMILIES, familyLabelOf, subjectKey } from '../../lib/subjectFamilies';

let pass = 0, fail = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else { fail++; fails.push(msg); } };

const tt = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');
const home = readFileSync('src/components/tutor-portal/tabs/HomeTab.tsx', 'utf8');
const more = readFileSync('src/components/tutor-portal/tabs/MoreTab.tsx', 'utf8');
const vcs = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');

// ---- 1. Mathematics joins the family map
ok(SUBJECT_FAMILIES.length === 3, 'three families: accounting, english, mathematics');
ok(SUBJECT_FAMILIES.some((f) => f.key === 'mathematics' && f.members.includes('MATHEMATICS') && f.members.includes('GENERAL MATHEMATICS')), 'the Mathematics family carries both exam names');
ok(subjectKey('Mathematics') === 'family:mathematics' && subjectKey('General Mathematics') === 'family:mathematics', 'both math names key to one family');
ok(familyLabelOf('general mathematics') === 'MATHEMATICS / GENERAL MATHEMATICS', 'the math slashed label renders uppercase');
ok(SUBJECT_FAMILIES.every((f) => f.label === f.label.toUpperCase()), 'every family label is uppercase');

// ---- 2. the dropdown never shows a lowercase profile string again
ok(tt.includes("import { canonicalVideoSubjectName, subjectFamilyOf, subjectKey } from '../../../lib/subjectFamilies';"), 'the timetable pulls the family helpers');
ok(tt.includes('collapsed.add(canonicalVideoSubjectName(raw));'), 'non-family subjects render uppercase canonical names');
// Realigned in batch 289: the one stale-pick check became two, one per
// independent pick (Study materials and Video classes each remember their own).
ok(tt.includes('subjectKey(s) === subjectKey(mPick)') && tt.includes('subjectKey(s) === subjectKey(vPick)'), 'the stale-pick check matches by subject key, not raw spelling');
ok(vcs.includes("qs.set('subject', nextSubject)"), 'video classes still send the picked subject to the server');
ok(vcs.includes('subjectKey('), 'the client subject filter still keys through the family map');

// ---- 3. tutor quick access cards grew a notch
ok((home.match(/text-\[13px\] font-black text-slate-900 mt-2\.5 leading-tight/g) || []).length === 2, 'both quick access labels grew to 13px');
ok((home.match(/text-\[11px\] font-bold text-slate-400 mt-0\.5/g) || []).length === 2, 'both quick access captions grew to 11px');
ok(home.includes('text-[9px] font-black uppercase tracking-widest text-slate-500'), 'the Next Class banner keeps its own 9px eyebrow');

// ---- 4. the More section grew, the facility name + version line did not
ok(more.includes('text-xl font-black text-slate-900 tracking-tight'), 'the tutor name grew to xl');
ok((more.match(/text-base font-black text-slate-900\"/g) || []).length === 1, 'the appearance item label grew');
ok((more.match(/text-lg font-black text-slate-900\"/g) || []).length === 4, 'sheet headings grew to lg (three sheets plus Appearance)');
ok((more.match(/text-sm font-black text-slate-700 tracking-tight/g) || []).length === 9, 'every row label grew to sm (batch 328 adds the switch row, the sheet heading and its branch rows)');
ok(more.includes('text-center pt-6 pb-2 text-slate-400 text-[11px] font-medium'), 'the facility name + version line keeps its exact size');
ok(!more.includes('text-[10px]'), 'no 10px text is left in the More section');
ok((more.match(/text-\[11px\]/g) || []).length === 1, 'the version line is the only 11px text left');

// ---- guard: no newer batch in the guarded files
// Realigned in batch 293: batch 293's own timetable work is now part of
// the chain, so the scan starts beyond it.
let newer = 0;
for (const d of [tt, home, more]) {
  if (/Batch\s*32[9]|Batch\s*3[3-9][0-9]|Batch\s*40[3-9]|Batch\s*4[1-9][0-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 329+ refs');

console.log(`batch265: ${pass} passed, ${fail} failed`);
if (fail) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }

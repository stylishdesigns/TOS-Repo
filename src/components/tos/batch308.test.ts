// Batch 308: the exam-programmes picker is the only subject surface in the
// student's academic details.
//
// The user's Sat 12 Dec request: in the academic-details editor, the
// Registered Subjects card confused the flow (a pick appeared under it and
// removal seemed to live there). The card is removed from the exam-programmes
// flow completely; each subject chip in the picker now toggles (tap to pick,
// tap again to remove), and pinned compulsory subjects stay locked. Facilities
// without exam programmes keep the legacy subject popup, and view mode still
// shows the saved picks beneath the programme chips.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const more = readFileSync('src/components/student-portal/tabs/MoreTab.tsx', 'utf8');

// --- the toggle is a true toggle ---
ok(more.includes('const has = x.subjects.includes(sub);'), 'toggleAcadSubject reads the picked state first');
ok(more.includes('if (has) return { ...x, subjects: x.subjects.filter((s) => s !== sub) };'), 'tapping a picked subject removes it');
ok(more.includes('if (has && isCompulsorySubject(name, sub)) return x;'), 'a pinned compulsory subject still cannot be unticked');
ok(more.includes('const keptCount = keptAcadSubjects(name, x.subjects).length;') && more.includes('if (cap > 0 && keptCount >= cap) return x;'), 'the exam cap still blocks extra picks (0 = no cap)');
ok(more.includes("onClick={() => { if (!isComp) toggleAcadSubject(p.name, sub, cap); }}"), 'the picker chips wire the toggle');
ok(more.includes('const on = Boolean(pick && pick.subjects.includes(sub)) || isComp;'), 'chip state reads the live pick');

// --- picked chips read as picked, compulsory keeps its lock chip ---
ok(more.includes("on ? 'cursor-pointer bg-emerald-50 border-emerald-300 text-emerald-800'"), 'a picked chip fills emerald so tap-again reads as a removal');
ok(more.includes("isComp ? 'bg-orange-50 border-orange-300 text-orange-700 cursor-not-allowed'"), 'compulsory chips keep their locked styling');

// --- the Registered Subjects card is gone from the exam-programmes flow ---
ok(!more.includes('No subjects picked yet.'), 'the edit-mode summary card is gone');
ok(!more.includes('Each ticked programme above lists its subjects out; tap the ones you sit.'), 'the summary explainer is gone');
ok(!more.includes('onClick={() => toggleAcadSubject(pk.programmeName, sub, cap)}'), 'removal happens on the picker chips, not a summary card');
ok(!more.includes('<X className="w-3 h-3 text-slate-400" />{sub}'), 'the summary X chips are gone with the card');
ok(more.split('<p className="text-sm font-black text-slate-900">Registered Subjects</p>').length - 1 === 1, 'the Registered Subjects header survives only in the legacy no-programmes path');
ok(more.includes('acadEditing && centreProgrammeObjs.length > 0 ? null : centreProgrammeObjs.length > 0 && viewProgrammes.length > 0'), 'editing with programmes renders nothing below the picker');

// --- the picker explains the toggle; programme tick still seeds compulsory ---
ok(more.includes('Tick each programme you sit, then tap its subjects: tap once to pick, tap again to remove.'), 'the picker tells the student how toggling works');
ok(more.includes('subjects: compulsoryForExam(name)'), 'ticking a programme still seeds its compulsory subjects');

// --- view mode and the legacy path survive ---
ok(more.includes('programmePicksOf(student, viewTrack)'), 'view mode still shows the saved picks beneath the programme chips');
ok(more.includes('Add or remove') && more.includes("Pick from your facility's registered subjects"), 'facilities without exam programmes keep the legacy subject popup');
ok(more.includes('No subjects listed for this programme yet.'), 'a programme with no subjects still says so');

// --- chain guard: no batch number beyond 344 exists yet ---
ok(existsSync('src/components/tos/batch343.test.ts') && !existsSync('src/components/tos/batch345.test.ts'), 'batch342 is the newest chain file');
ok(!Array.from({ length: 24 }, (_, i) => 345 + i).some((n) => {
  const files = [
    `src/components/tos/batch${n}.test.ts`,
    `src/lib/batch${n}.test.ts`,
    `src/server/batch${n}.test.ts`,
    `src/components/tos/batch${n}.ts`,
  ];
  return files.some((f) => existsSync(f));
}), 'no batch number beyond 344 exists yet');

console.log(`batch308: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }

// Batch 923: the exam programme chip owns its exam in both directions and
// the first programme sits ON by default on both ends. The facility check
// and the chip filter read examMatchesProgramme's tolerance both ways, so a
// mock whose exam key carries the programme's extras ('jamb_5_months') sits
// under the facility's 'JAMB' chip instead of vanishing from every chip,
// while a different exam still matches nothing. The admin toggle's chips are
// the facility's CURRENT exam programmes (the active programme tracks), so a
// programme the owner removed leaves the toggle, and a facility that never
// built tracks keeps its signup list. On the student end the first exam
// programme sits ON by default when more than one is offered, so the mock
// and the leaderboard show without a click; the programme today's unscoped
// mock matched still wins when the server names one. Reads only; nothing
// here writes.

import { readFileSync } from 'fs';
import { join } from 'path';
import { centreMockGate, examMatchesProgramme, programmeChipsFor } from '../../server/examProgrammeGate';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const student = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const admin = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');

// 1. The facility check reads the tolerance in BOTH directions.
const gate = centreMockGate(['JAMB', 'WAEC', 'NECO', 'Common entrance']);
ok(gate !== null, 'a facility with programmes carries a gate');
ok(gate!('jamb'), 'a plain jamb mock passes');
ok(gate!('jamb_5_months'), 'a JAMB mock whose exam key carries the programme extras passes');
ok(gate!('waec_neco'), 'the legacy combined key still passes');
ok(!gate!('ijmb'), 'an exam the facility does not run still fails');
ok(!gate!(''), 'a blank exam type still matches nothing');
ok(centreMockGate([]) === null, 'a facility with no programmes stays ungated');
const single = centreMockGate(['NECO 6 Months']);
ok(single!('neco'), 'a programme named with extras owns its plain exam');
ok(single!('neco'), 'a programme named with extras owns its plain exam');
ok(!single!('waec'), 'a different exam never borrows the programme');

// 2. The chip filter matches both directions the same way.
ok(examMatchesProgramme('jamb_5_months', 'JAMB'), 'the chip match reads the exam key with extras');
ok(!examMatchesProgramme('waec', 'JAMB'), 'the chip match still separates the exams');
ok(examMatchesProgramme('jamb', 'JAMB 5 Months'), 'the original direction keeps matching');

// 3. The admin chips are the facility's CURRENT exam programmes.
ok(programmeChipsFor(['JAMB', 'WAEC'], [
  { status: 'Active', name: 'JAMB' },
  { status: 'Archived', name: 'WAEC' },
  { status: 'Active', name: 'NECO' },
]).join('|') === 'JAMB|NECO', 'removed programmes leave the toggle, active ones name the chips');
ok(programmeChipsFor(['JAMB', 'WAEC'], []).join('|') === 'JAMB|WAEC', 'a facility with no tracks keeps its signup list');
ok(programmeChipsFor([], [{ status: 'Active', name: 'JAMB' }, { status: 'Active', name: 'JAMB' }]).join('|') === 'JAMB', 'duplicate track names collapse to one chip');
ok(routes.includes('programmeChipsFor('), 'the section route serves the current chips');
ok(routes.includes("adminDb.collection('programmes').where('centreId', '==', ctx.centreId)"), 'the chips read the facility programme tracks');

// 4. The section chip filter and the board skips read both directions.
ok(routes.includes('examMatchesProgramme(String(m.examType || \'\'), qProg) || examMatchesProgramme(qProg, String(m.examType || \'\'))'), 'the section chip filter reads both directions');
ok(routes.includes('examMatchesProgramme(programme, String(b.examType || \'\'))'), 'the day default skip reads both directions');
ok(routes.includes('examMatchesProgramme(opts.programme, String(a.examType || \'\'))'), 'the window skip reads both directions');

// 5. The student end sits the first programme ON by default.
ok(student.includes('if (!progName && progs.length > 1 && progs[0] !== matched) setProgName(progs[0]);'), 'the first programme sits ON when more than one is offered');
ok(student.includes('const matched = typeof r?.programmeMatched === \'string\' ? r.programmeMatched : \'\';'), 'the programme today matched still wins first');
ok(student.includes('Batch 923: with more than one exam programme the first one sits on'), 'the default carries its marker');
// The admin end already sits its first programme ON (batch 921); it stays.
ok(admin.includes('if (!progName && section.programmes.length > 1)'), 'the admin keeps its first-programme default');

if (fails.length) { console.error(fails.map((m) => `FAIL: ${m}`).join('\n')); process.exit(1); }
console.log(`batch923: ${pass} checks passed`);

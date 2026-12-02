/**
 * Batch 121 checks: admin-side programme registration visibility and the
 * deleted-programme ghost. The per-programme count and roster on the admin
 * Programmes screen match however the registration was recorded (multi-
 * programme array picks included), admin surfaces show every programme the
 * student belongs to that still exists (a deleted programme's name never
 * keeps showing in a student's name), and the programme-delete cleanup now
 * catches students registered only by name so the deleted programme's fee
 * drops off their record too.
 * Run: npx tsx src/components/tos/batch121.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  studentMatchesProgramme,
  resolveStudentProgrammeNames,
  studentProgrammeSet,
  resolveStudentFee,
} from '../../lib/fees';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
let passed = 0;
const check = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed += 1;
};
const expectNo = (needle: string) => {
  try { read(needle); } catch { return; }
  throw new Error(`FAIL: removed pattern still present in ${needle}`);
};

// --- studentMatchesProgramme ------------------------------------------------
const prog = (id: string, name: string) => ({ id, name } as { id: string; name: string });
const jamb = prog('p-jamb', 'Jamb');
const neco = prog('p-neco', 'NECO');

const arrayStudent = {
  id: 's1',
  programmeId: 'p-jamb',
  programmeName: 'Jamb',
  programmes: [
    { programmeId: 'p-jamb', programmeName: 'Jamb', subjects: ['English'] },
    { programmeId: 'p-neco', programmeName: 'NECO', subjects: ['Maths'] },
  ],
} as any;
const nameOnlyStudent = { id: 's2', programmeId: '', programmeName: 'Jamb' } as any;
const legacyIdStudent = { id: 's3', programmeId: 'p-jamb', programmeName: 'Jamb' } as any;
const ghostStudent = { id: 's4', programmeId: '', programmeName: 'Science' } as any;

check('array pick matches by id', studentMatchesProgramme(arrayStudent, jamb) === true);
check('array pick matches its second programme', studentMatchesProgramme(arrayStudent, neco) === true);
check('name-only legacy record matches by name case-insensitively', studentMatchesProgramme(nameOnlyStudent, prog('p-x', 'JAMB')) === true);
check('legacy id record matches', studentMatchesProgramme(legacyIdStudent, jamb) === true);
check('no match for an unrelated programme', studentMatchesProgramme(arrayStudent, prog('p-waec', 'WAEC')) === false);
check('a pick carrying an id never name-matches a different programme', (() => {
  const s = { id: 's5', programmes: [{ programmeId: 'p-old', programmeName: 'NECO' }] } as any;
  return studentMatchesProgramme(s, neco) === false;
})());
check('ghost name matches nothing', studentMatchesProgramme(ghostStudent, jamb) === false);
check('empty student and programme are safe', studentMatchesProgramme(null, jamb) === false && studentMatchesProgramme(ghostStudent, null) === false);

// --- resolveStudentProgrammeNames -------------------------------------------
const list = [jamb, neco] as any[];
check('resolves every existing programme in pick order', JSON.stringify(resolveStudentProgrammeNames(arrayStudent, list)) === JSON.stringify(['Jamb', 'NECO']));
check('a deleted programme\u2019s name leaves the display', resolveStudentProgrammeNames(ghostStudent, list).length === 0);
check('name-only picks resolve case-insensitively', JSON.stringify(resolveStudentProgrammeNames(nameOnlyStudent, list)) === JSON.stringify(['Jamb']));
check('duplicate programmes collapse to one name', resolveStudentProgrammeNames(
  { id: 's6', programmeId: '', programmeName: 'Jamb', programmes: [{ programmeId: '', programmeName: 'JAMB' }] } as any,
  list
).length === 1);
check('legacy fallback keeps working with no array', JSON.stringify(resolveStudentProgrammeNames(legacyIdStudent, list)) === JSON.stringify(['Jamb']));
check('student with no record shows nothing', resolveStudentProgrammeNames(null, list).length === 0);

// --- the delete cleanup reaches name-only students and zeroes what is gone --
const route = read('../../server/extendedRoutes.ts');
check('delete cleanup catches name-only legacy students', route.includes('legacyHit =') && route.includes("=== delNameKey)"));
check('delete cleanup zeroes the fee when nothing survives', route.includes('const nothingLeft = studentProgrammeSet(stu as any).length === 0;'));
check('delete cleanup imports the set helper', route.includes('studentProgrammeSet'));
check('empty set counts as gone for the rebase', studentProgrammeSet({ id: 's7', programmeId: '', programmeName: '' } as any).length === 0);
check('fully pruned array counts as gone for the rebase', studentProgrammeSet({ id: 's8', programmes: [] } as any).length === 0);
check('a student whose every pick is gone owes nothing', resolveStudentFee(ghostStudent, list, []) === 0);

// --- admin surfaces use the shared matchers and the ghost-free display ------
const pm = read('../programmes/ProgrammesManager.tsx');
check('programme count and roster use the shared matcher', pm.includes('const matchesProgramme = (s: Student, prog: Programme) => studentMatchesProgramme(s, prog);'));
check('the old legacy-only matcher is gone from the programmes screen', !pm.includes('s.programmeId\n      ? s.programmeId === prog.id'));
const sl = read('../students/StudentsList.tsx');
check('student list filter uses the shared matcher', sl.includes('studentMatchesProgramme(s, programmes.find((p) => p.name === programmeFilter))'));
check('student row shows the live programme set, not the raw legacy name', sl.includes("resolveStudentProgrammeNames(st, programmes).join(' \u00b7 ') || '\u2014'"));
const sdm = read('../modals/StudentDetailModal.tsx');
check('student detail header shows the live programme set', sdm.includes("resolveStudentProgrammeNames(selectedStudent, programmes).join(' \u00b7 ')"));

console.log(`batch121.test.ts: ${passed} checks passed`);

// Batch 1031: every question carries its own number on the mock and practice
// CBT screens, an answered question always shows its green tag (the one-chance
// clock no longer hides it), and the mock's total time reads live from
// mockSettings so a settings change lands at once on the student and facility
// admin surfaces.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1033;'), 'the horizon stands at 1033');
ok(!Array.from({ length: 20 }, (_, i) => 1034 + i).some((n) => {
  try { readFileSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`)); return true; } catch { return false; }
}), 'no batch number beyond 1033 exists yet');

const mockTab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
ok(mockTab.includes('Q {idx + 1}'), 'the mock question carries its number beside its subject');
ok(mockTab.indexOf("done ? 'bg-emerald-100 text-emerald-700' : locked") > -1, 'an answered question keeps its green tag even when the clock has taken it');
ok(mockTab.includes('Batch 1031: answered keeps its green tag'), 'the green-tag rule carries its note');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes('Q {qIndex + 1}'), 'the practice question carries its own number');
ok(practice.includes("'bg-emerald-100 text-emerald-800'"), 'the practice question list marks answered green');

const mockRoutes = read('src/server/mockRoutes.ts');
ok(mockRoutes.includes('export function liveDurationMinutes'), 'the live duration reads from mockSettings');
ok(mockRoutes.includes('settings.waecNeco?.durationMinutes') || mockRoutes.includes("(settings as any)?.waecNeco?.durationMinutes"), 'WAEC/NECO answers with its settings duration');
ok(mockRoutes.includes("(settings as any)?.jamb?.durationMinutes"), 'JAMB answers with its settings duration');

const smr = read('src/server/studentMockRoutes.ts');
ok(smr.includes('liveDurationMinutes(settings, String(m.examType'), 'the day and week surfaces answer with the live duration');
ok(smr.includes('mock.durationMinutes = liveDurationMinutes'), 'a new attempt opens on the live duration');
ok(smr.includes('liveDurationMinutes(settings, String(mock.examType'), 'the start route reads the live duration');
ok(smr.includes('liveDurationMinutes(settings, examType, md)'), 'past results quote the live duration too');
ok(!smr.includes('durationMinutes: 101') && !smr.includes('durationMinutes: 90,'), 'no duration is hardcoded');

console.log(`batch1031: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

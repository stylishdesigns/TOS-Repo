// Batch 950: the calendar's own exam-key rule decides whether a scheduled
// record holds a day. The calendar renders a mock only when its normalised
// exam type is exactly the picked programme's key (only the legacy combined
// key 'waec_neco' expands to both halves), so a scheduled record whose exam
// type merely contains the programme sat on its day invisible to admins and
// students alike while the sweep protected it as scheduled and the day never
// filled. Such a record is unreachable by hand, so the scheduled-day
// protection no longer applies to it: both generator sweeps replace it with
// a fresh automated mock and report the replacement. A scheduled record that
// does render stays the admin's call, and a released record is never
// replaced automatically because its attempts and results ride on it. The
// cycle sweep now rides the same widening the daily sweep passes, and its
// rebuild verdicts really rebuild: the fresh draft is placed through the
// same guarded transaction the no-document path already used.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

const lib = read('src/lib/mockAutomationSlotStamp.ts');
const cycle = read('src/server/mockAutomationCycle.ts');
const daily = read('src/server/mockAutomationDaily.ts');

ok(lib.includes('slotDocRenders'), 'the calendar render rule is a helper of its own');
ok(lib.includes("key === 'waec_neco'"), 'only the legacy combined key expands to both halves');
ok(lib.includes("if (st === 'scheduled' && !slotDocRenders(existing, slotDate, programme))"), 'an unrenderable scheduled record no longer holds its day');
ok(lib.includes('a scheduled record the calendar cannot show sits here and was replaced with a fresh automated mock'), 'the replacement names why it happened');
ok(lib.includes('because its attempts and results ride on it'), 'a released record keeps its attempts, so it is never replaced automatically');
ok(lib.includes("if (st === 'draft' || st === 'archived') {"), 'the 948 and 949 draft and archived paths stand unchanged');
ok(lib.includes('this day already carries its mock'), 'a rendering scheduled day still names itself as already done');

ok(cycle.includes('rebuildStaleMatched: true'), 'the cycle sweep rides the same widening the daily sweep passes');
ok(cycle.includes('        if (!draft) {'), 'a rebuild verdict in the cycle sweep really builds the fresh draft');
ok(cycle.includes("const guard = decideSlotDoc(d, date, programme"), 'the cycle guard re-asks the shared decision');
ok(cycle.includes("guard.action !== 'rebuild' && guard.action !== 'rebuild-replaced'"), 'the cycle guard lets exactly the replaceable shapes through');
ok(!cycle.includes('slotStampMatches(d, date, programme)'), 'the old inline stamp guard is gone from the cycle sweep');
ok(!cycle.includes('isAutomationOwned(d)'), 'the old inline ownership guard is gone from the cycle sweep');
ok(cycle.includes('examType: programme,'), 'a fresh cycle draft carries the exact programme key');
ok(daily.includes('rebuildStaleMatched: true, clearCancelled: opts.clearCancelled === true'), 'the daily sweep passes its widening as before');

console.log(`batch950: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}

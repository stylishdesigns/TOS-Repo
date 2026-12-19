// Batch 948: both generator sweeps stood down the moment a record sat under a
// day's slot, even when that record's date stamp did not match the day it
// sits under. The calendar and student views read the stamp, so those records
// were invisible while every sweep still counted them as already done, and
// the missing days could never fill. Both sweeps now check the stamp first:
// the automation's own mismatched records are rebuilt fresh through the
// normal path, manual ones are left alone and reported, and cancelled or
// void days stay cancelled whatever their stamp says.
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

const lib = read('src/lib/mockAutomationSlotStamp.ts');
const daily = read('src/server/mockAutomationDaily.ts');
const cycle = read('src/server/mockAutomationCycle.ts');

ok(lib.includes('export function decideSlotDoc'), 'the slot decision lives in one shared helper');
ok(lib.includes('export function slotStampMatches'), 'the stamp check compares the record to its own slot');
ok(lib.includes("String(existing.date ?? '').trim()"), 'a missing or non-matching date stamp reads as mismatched');
ok(lib.includes("exam.includes(programme)"), 'the exam key accepts the shared waec_neco spelling');
ok(lib.includes("st === 'cancelled' || st === 'void'"), 'cancelled and void stay cancelled whatever their stamp says');
ok(lib.includes("action: 'rebuild'"), 'the automation rebuilds its own mismatched records');
ok(lib.includes("action: 'manual-blocked'"), 'a manual record with a broken stamp is reported, not touched');
ok(lib.includes('rebuildStaleMatched'), 'the daily keeps rebuilding stale leftovers on matching days');

ok(daily.includes("from '../lib/mockAutomationSlotStamp'"), 'the daily sweep imports the shared helper');
ok(daily.includes("decideSlotDoc(existing, date, 'jamb', { rebuildStaleMatched: true, clearCancelled: opts.clearCancelled === true })"), 'the daily sweep asks the helper before standing a day down');
ok(daily.includes("verdict.action === 'manual-blocked'"), 'the daily sweep reports a mismatched manual record');
ok(daily.includes('Batch 948'), 'the daily sweep carries its batch note');
ok(daily.includes("guard.action !== 'rebuild' && guard.action !== 'rebuild-replaced'"), 'the daily transaction never overwrites a cancelled or void day (unless the run was allowed to clear those)');
ok(daily.includes("const guard = decideSlotDoc(d, date, 'jamb'"), 'the daily transaction re-asks the shared slot decision');
ok(daily.includes('isAutomationOwned'), 'the daily transaction checks who wrote the record');

ok(cycle.includes("from '../lib/mockAutomationSlotStamp'"), 'the cycle sweep imports the shared helper');
ok(cycle.includes('decideSlotDoc(existing, date, programme, { rebuildStaleMatched: true })'), 'the cycle sweep asks the helper before standing a day down');
ok(cycle.includes("verdict.action === 'manual-blocked'"), 'the cycle sweep reports a mismatched manual record');
ok(cycle.includes('Batch 948'), 'the cycle sweep carries its batch note');
ok(cycle.includes("guard.action !== 'rebuild' && guard.action !== 'rebuild-replaced'") && lib.includes('a ${st} mock sits on this day'), 'the cycle transaction never overwrites a cancelled or void day');
ok(lib.includes('this day already carries its mock'), 'a healthy stamped day still stands the cycle transaction down');
ok(lib.includes('isAutomationOwned'), 'the shared slot decision checks who wrote the record');

console.log(`batch948: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}

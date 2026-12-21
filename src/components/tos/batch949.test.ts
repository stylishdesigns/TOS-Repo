// Batch 949: the last silent stand-downs in the mock automation are gone.
// The stuck days the console shows as free while a record sits under them
// were invisible in every direction: the calendar renders scheduled and
// released mocks only, so a draft, archived, cancelled or void leftover
// cannot be seen or managed, and the sweep skipped those days without a
// word. Now a draft or archived record the current automation did not write
// is replaced with a fresh automated draft and the replacement is reported,
// every skip names its reason in the run's answer, and a pressed "Rebuild
// cancelled days" hands cancelled or void leftovers to the automation for
// one pass while the normal run keeps leaving them alone (the admin's call).
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

const lib = read('src/lib/mockAutomationSlotStamp.ts');
const daily = read('src/server/mockAutomationDaily.ts');
const routes = read('src/server/mockRoutes.ts');
const screen = read('src/components/tos/TosMocks.tsx');

ok(lib.includes("action: 'rebuild-replaced'"), 'a replaceable leftover is a verdict of its own');
ok(lib.includes('clearCancelled'), 'the shared decision accepts a clear-cancelled pass');
ok(lib.includes("a ${st} mock sits on this day"), 'a cancelled or void day names itself when it stands a run down');
ok(lib.includes('a ${st} record the automation did not write'), 'a non-automation draft names its replacement');
ok(lib.includes('this day already carries its mock'), 'a filled day names itself as already done');
ok(lib.includes('if (st === \'draft\' || st === \'archived\') {'), 'only draft and archived records are replaceable');
ok(lib.includes('opts.rebuildStaleMatched'), 'the widening rides the stale-matched flag the daily sweep already passes');

ok(daily.includes('clearCancelled?: boolean'), 'the sweep accepts the clear-cancelled flag');
ok(daily.includes('clearCancelled: opts.clearCancelled === true'), 'the daily sweep passes the flag into the shared decision');
ok(daily.includes('replaced: string[]'), 'the run reports the days it replaced');
ok(daily.includes('skipReasons'), 'the run reports why each day stood down');
ok(daily.includes('if (verdict.reason) result.skipReasons.push({ date, reason: verdict.reason })'), 'a skip is never silent again');
ok(daily.includes("const guard = decideSlotDoc(d, date, 'jamb'"), 'the placement guard re-asks the shared decision');
ok(daily.includes("guard.action !== 'rebuild' && guard.action !== 'rebuild-replaced'"), 'the guard lets exactly the replaceable shapes through');
ok(daily.includes('if (replacedReason) {'), 'a replacement is recorded with the day that filled');
ok(!daily.includes('staleAutomationDoc'), 'the retired stale-doc check is folded into the shared decision');

ok(routes.includes('clearCancelled: req.body?.clearCancelled === true'), 'the run route accepts the clear-cancelled flag from its body');

ok(screen.includes('Rebuild cancelled days'), 'the console carries the clear-cancelled press');
ok(screen.includes('body: { clearCancelled: true }'), 'the press asks the one-pass rebuild');
ok(screen.includes('applyGenerateResult'), 'the run answer is rendered through one builder');
ok(screen.includes('stood down'), 'the notice names the days that stood down and why');
ok(screen.includes('Nothing generated. '), 'a full stand-down names the reason instead of the old blank line');
ok(screen.includes('replacing old leftovers on'), 'the notice names the replacements');

console.log(`batch949: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}

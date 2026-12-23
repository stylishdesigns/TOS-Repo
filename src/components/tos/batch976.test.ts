// BATCH 976: the rules sheet before a mock reads as three simple rules with
// no TOS on it.
// The user asked Sat 19 Dec 2026: the intro named TOS (it must not, only the
// number of rules and CBT), rule 2 said "our servers" (wrong word), rule 4
// is removed, and old rule 5 folds into rule 3 so three rules remain.
import { readFileSync } from 'fs';
import { existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const tm = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the intro counts the rules and says CBT, no TOS ----
ok(tm.includes('Three simple rules for every CBT mock.'), 'the intro names the count and CBT');
ok(!tm.includes('Five rules for every TOS mock'), 'the old TOS intro is gone');

// ---- 2. rule 1 stands, rule 2 loses the servers word ----
ok(tm.includes("'One mock each day. A missed mock stays missed.'"), 'rule 1 stays exactly as it was');
ok(tm.includes("The clock runs on its own: once you start, time keeps running even if you close the app."), 'rule 2 says the clock runs on its own');
ok(!tm.includes('our servers'), 'the servers word is gone from the rules');

// ---- 3. rule 4 is gone; old 3 and 5 are one short rule ----
ok(!tm.includes('Your answers save by themselves as you go'), 'the autosave rule no longer sits in the sheet');
ok(!tm.includes("'Finish before midnight"), 'the old rule 3 wording is gone');
ok(tm.includes('`Finish before the cutoff time shown on your mock. ${releaseRule}`'), 'the cutoff and the release fold into one rule');
ok(tm.includes("'Your result appears as soon as you submit.'"), 'the unfixed release reads short');
ok(!tm.includes('scores, answers and the leaderboard show then too.'), 'the long release wording is gone from the rules');
ok(!tm.includes('leaderboard show then.`'), 'the fixed release reads short too');

// ---- 4. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1048;'), 'the chain horizon records batch 976');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');
ok(read('src/components/tos/batch975.test.ts').includes('NEWEST = 1048'), 'the previous batch rides the new horizon');

console.log(`batch976: ${pass} passed, ${fails.length} failed`);
fails.forEach((f) => console.log('  FAIL', f));
if (fails.length) process.exit(1);

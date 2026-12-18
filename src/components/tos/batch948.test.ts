// Batch 948: stale automation leftovers no longer hold a mock day hostage.
// The pre-935 generator left drafts titled "Automated ..." on the coming
// days without the current automation marks. Every later sweep then stood
// down with "the coming days already have their mocks", the console create
// route refused those days, and the calendar showed them free while
// students saw no mock. The daily sweep now replaces an automation-made
// draft or archived leftover with a fresh current draft and freezes it.
// Manual drafts, cancelled and void days, scheduled and released days stay
// untouched, and a half-built automation draft still finishes in place.

import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

const daily = readFileSync(join(root, 'src/server/mockAutomationDaily.ts'), 'utf8');

// the stale-leftover test exists and sits above the sweep
const helperAt = daily.indexOf('function staleAutomationDoc');
ok(helperAt > -1, 'the stale leftover test exists');
const sweepAt = daily.indexOf('export async function runAutomationDailySweep');
ok(sweepAt > -1 && helperAt < sweepAt, 'the stale leftover test sits above the sweep');
const helperBody = daily.slice(helperAt, sweepAt);

// only automation-made docs in draft or archived state are caught
ok(helperBody.includes("st !== 'draft' && st !== 'archived'"), 'only draft and archived leftovers are caught');
ok(helperBody.includes("d.createdBy === 'automation'"), 'the automation maker is recognised by createdBy');
ok(helperBody.includes("/^Automated /.test(String(d.title || '')"), 'the retired Automated title is recognised');
ok(!helperBody.includes("'cancelled'") && !helperBody.includes("'void'"), 'cancelled and void days are outside the test, so they stay the admin\u2019s call');

// the finish path still runs first and is unchanged
const finishNeedle = "st === 'draft' && existing.questionSource === 'automation' && existing.automated === true";
const finishAt = daily.indexOf(finishNeedle);
ok(finishAt > -1, 'a half-built automation draft still finishes in place');
const staleUseAt = daily.indexOf('staleAutomationDoc(existing)');
ok(staleUseAt > -1 && finishAt < staleUseAt, 'the finish path is checked before the stale test');
ok(daily.includes('else if (!staleAutomationDoc(existing))'), 'other days still stand down');

// the transaction guard mirrors it, so a live day is never overwritten
ok(daily.includes("if (again.exists && !staleAutomationDoc((again.data() as Record<string, unknown>) || {})) return null;"), 'the transaction guard uses the same test');
ok(daily.includes('freezeScheduledMock(draft, { uid: \'automation\' })'), 'the rebuild freezes through the one shared path');

console.log(`batch948: ${passed} checks green`);

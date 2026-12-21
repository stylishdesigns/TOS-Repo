// Batch 1018: the hourly sweeps stop reading what they cannot use.
// (1) The check-in reminder sweep no longer re-reads a centre's whole
//     student roll and the attendance log every hour after the day's pass
//     has nothing left to send. A day-complete marker keyed by centre and
//     date is read right after the resumption check; once a pass creates
//     no new reminders the marker is written, and later runs of the same
//     day stop at two cheap documents. A new day starts fresh because the
//     marker carries the date, and the first pass of the day works exactly
//     as before.
// (2) The mock automation cycle sweep checks its cheap state before it
//     walks the whole WAEC/NECO bank: every writable day's two programme
//     mocks are read straight from MOCKS, and when each already stands
//     where the calendar can see it, the sweep stands down for the hour
//     without touching the question pools. A day that cannot be built yet
//     is never marked complete, so the retry-next-hour walk keeps working.
import { existsSync, readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const chk = read('src/server/checkInReminders.ts');

// the day marker gate sits between the resumption check and the roll reads
ok(chk.includes('checkin-done-${centreId}-${dateKey}'), 'the day-complete marker is keyed by centre and date');
const resIdx = chk.indexOf('not check-in time yet');
const doneIdx = chk.indexOf('checkin-done-${centreId}-${dateKey}');
const rollIdx = chk.indexOf("adminDb.collection('students').where('centreId', '==', centreId).limit(400).get()");
ok(resIdx >= 0 && doneIdx > resIdx && rollIdx > doneIdx, 'the marker check sits before the student roll read');
ok(chk.includes('this centre\'s day pass already finished'), 'the marker skip carries its reason');

// the marker is written only when a pass created no new reminders
ok(chk.includes('const remindedBefore = out.reminded;'), 'the pass remembers its starting reminder count');
ok(chk.includes('if (out.reminded === remindedBefore)'), 'the marker is written only when no new reminders were created');
ok(chk.includes('doneRef.set({ centreId, date: dateKey, createdAt: Date.now() })'), 'the marker carries the date it closed');

const cyc = read('src/server/mockAutomationCycle.ts');

// the cheap-state pre-check runs before the bank walk
ok(cyc.includes('let cycleComplete = true;'), 'the cycle sweep carries the cheap-state pre-check');
const preIdx = cyc.indexOf('let cycleComplete = true;');
const poolsIdx = cyc.indexOf('const pools = await readWaecNecoPools();');
ok(preIdx >= 0 && poolsIdx > preIdx, 'the pre-check runs before the full-bank read');
ok(cyc.includes("verdict.action !== 'skip'"), 'an incomplete day stops the pre-check');
ok(cyc.includes("result.note = 'The running cycle is already planned; nothing to build this hour.';"), 'a complete cycle stands down with its note');
ok(cyc.includes('if (cycleComplete)'), 'the early return only fires on a complete cycle');
const noteIdx = cyc.indexOf('The running cycle is already planned');
ok(noteIdx >= 0 && noteIdx < poolsIdx, 'the stand-down returns before the pool read');
ok(cyc.includes('is never marked complete') || cyc.includes('retry-next-hour'), 'the retry walk keeps its footing');

// the chain's horizon
ok(existsSync('src/components/tos/batch1018.test.ts'), 'batch1018.test.ts exists');

console.log(`batch1018: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

// Batch 908: the homepage rating pile no longer clears at midnight. Every
// finished class the student has not rated stays under the check-in card
// until they rate it - Monday's unrated class is still waiting on Saturday
// - and each past-day row names its day so the student can tell them
// apart. Topics show in full in the pile rows too, the same no-ellipsis
// rule the rating sheet took on in batch 907.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const home = read('src/components/student-portal/tabs/HomeTab.tsx');

// 1. the pile takes every finished unrated class on record, not just today's
ok(home.includes('const unratedFinishedPile = React.useMemo'), 'the pile memo is unratedFinishedPile');
ok(!home.includes('unratedFinishedToday'), 'the today-only pile is gone');
ok(home.includes("(s.date ? s.date <= todayStr : s.day === todayName)"), 'dated slots include past dates, undated stay today-only');
ok(home.includes(".sort((a, b) => (slotEndTime(b)?.getTime() || 0) - (slotEndTime(a)?.getTime() || 0));"), 'newest finished class first');
ok(home.includes('}, [activeTimetable, todayStr, todayName, ratingsMap, currentTime]);'), 'the pile deps follow the new source');
ok(home.includes(' rated, past days included; a rated class leaves the pile on its'), 'the render comment names the new rule');

// 2. past-day rows name their day
ok(home.includes('const pileDayLabel'), 'past-day rows carry a day label');
ok(home.includes('new Date(`${slot.date}T00:00:00`).getDay()'), 'the weekday comes from the slot date');
ok(home.includes('slot.date === todayStr'), "today's rows keep the plain Ended label");

// 3. pile rows show the topic in full (batch 907's rule, extended here)
ok(home.includes('<span className="block text-[11px] font-black text-slate-900 break-words leading-tight">'), 'the subject line no longer truncates');
ok(!home.includes('{slot.subject}{slot.topic'), 'the old subject · topic one-liner is gone');
ok(home.includes('<span className="block text-[10px] font-bold text-slate-600 break-words leading-snug mt-0.5">'), 'the topic renders on its own line, in full');
ok(home.includes('{pileDayLabel(slot)}'), 'the ended line routes through the day label');
ok(home.includes('{unratedFinishedPile.length > 0 && ('), 'the pile still renders under the check-in card');
ok(home.includes('`Rate your ${unratedFinishedPile.length} finished classes`'), 'the header counts the whole pile');

// 4. chain guards realigned to 910
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905', 'batch906', 'batch907']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 910 yet'"), `${n}: ahead-guard moved to 910`);
}
ok(!existsSync(join(root, 'src/components/tos/batch910.test.ts')), 'no batch 910 yet');

console.log(`batch908: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1); }

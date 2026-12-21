// BATCH 974: Sundays read as rest days in the console, and no mock the day
// runs may sit on any Sunday.
// The user asked Sat 19 Dec 2026: the TOS admin did not show Sunday as a
// rest day for JAMB, and any scheduled mock on a Sunday must be removed.
// A cancelled or void stray is not a mock the day runs: it must not light a
// quiet day beyond the cycle, and on a rest day the cell reads Rest instead
// of Cancelled. The sweep cancels a scheduled mock on any Sunday whoever
// fixed it, and the automation's own Sunday drafts join them.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const consoleMocks = read('src/components/tos/TosMocks.tsx');
const dailySweep = read('src/server/mockAutomationDaily.ts');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the console calendar reads rest on a Sunday even when a dead stray sits there ----
ok(consoleMocks.includes('const mkRaw = scopedByDate[c.date];'), 'the cell reads the raw mock first');
ok(consoleMocks.includes("const deadMk = !!mkRaw && ['cancelled', 'void'].includes(String(mkRaw.status));"), 'a cancelled or void stray is not a mock the day runs');
ok(consoleMocks.includes('const mk = deadMk ? null : mkRaw;'), 'the cell treats a dead stray as no mock');
ok(consoleMocks.includes("raw && !['cancelled', 'void'].includes(String(raw.status)) ? raw : null"), 'the upcoming list reads the same rule');
ok(consoleMocks.includes("if (!mk && pickedIsJamb && String(c.date) >= today && weekdayOfYmd(String(c.date)) === 'Sunday')"), 'a JAMB Sunday still says Rest once the stray is gone');
ok(consoleMocks.includes("if (!mk && gd && gd.rest === true)"), 'a cycle rest day still says Rest');

// ---- 2. the sweep cancels any scheduled mock on a Sunday ----
ok(dailySweep.includes("if (weekdayOfYmd(strayDate) === 'Sunday') {"), 'the sweep knows a Sunday when it sees one');
ok(dailySweep.includes("if (strayStatus !== 'scheduled' && !(isAuto && strayStatus === 'draft')) continue;"), 'a scheduled mock on a Sunday is cancelled, whoever fixed it');
ok(dailySweep.includes("const isAuto = md.automated === true || String(md.questionSource || '') === 'automation';"), 'the sweep still knows its own drafts');
ok(dailySweep.includes('if (!(strayDate > week.weekEnd)) continue;'), 'the week rule survives');
ok(dailySweep.includes("status: 'cancelled', updatedAt"), 'strays are cancelled, not deleted');
ok(dailySweep.includes('restCancelled'), 'the sweep reports what it stood down');
ok(dailySweep.includes('Batch 972'), 'the sweep carries the batch 972 mark');

// ---- 3. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1010;'), 'the chain horizon rides batch 975');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 995'), 'the chain guard rides the new horizon');
ok(read('src/components/tos/batch973.test.ts').includes('NEWEST = 1010'), 'the previous batch rides the new horizon');
ok(read('src/components/tos/batch973.test.ts').includes('beyond 995'), 'batch 971 rides the new horizon too');

console.log(`batch974: ${pass} passed, ${fails.length} failed`);
if (fails.length > 0) { fails.forEach((f) => console.log('  fail:', f)); process.exit(1); }

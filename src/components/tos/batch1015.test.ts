// Batch 1015: the mock page speaks the same language on every day.
// (1) An upcoming day on the mock page itself now lists the day's papers the
//     way the current day does: numbered in vertical order, one per line,
//     each with its subject icon and question count, instead of a joined
//     text line. The rows are the student's own registered subjects for the
//     picked programme.
// (2) A Sunday clicked anywhere on the mock page answers as a rest day with
//     an explanation, never as "No mock this day" - the calendar calls the
//     day a rest day, so the day card says the same thing. A non-Sunday
//     quiet day keeps its plain answer.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const tab = read('src/components/student-portal/tabs/StudentMockTab.tsx');

// the upcoming card carries the numbered vertical list
ok(tab.includes('Batch 1015: an upcoming day reads the same numbered,'), 'the batch marker rides the upcoming card');
const upIdx = tab.indexOf('Batch 1015: an upcoming day reads the same numbered,');
const upcomingBlock = upIdx >= 0 ? tab.slice(upIdx, upIdx + 3200) : '';
ok(upcomingBlock.includes('subjectTileFor(s.subject)'), 'upcoming rows show each subject icon');
ok(upcomingBlock.includes('w-6 h-6 rounded-lg bg-slate-900'), 'upcoming rows are numbered like the current day');
ok(upcomingBlock.includes('questions'), 'upcoming rows carry the question count');
ok(upcomingBlock.includes("None of your subjects that day"), 'the no-subject note survives on an upcoming day');
ok(!upcomingBlock.includes(".join(' · ')"), 'the joined text line is gone from the upcoming card');

// Sunday answers as a rest day, not a missing mock
ok(tab.includes('Sundays are rest days on the mock calendar'), 'the rest-day explanation is on the file');
ok((tab.match(/Rest day/g) || []).length >= 2, 'the today card and the day card both can answer rest day');
ok((tab.match(/getUTCDay\(\) === 0/g) || []).length === 2, 'the Sunday check reads the picked date on both cards');
ok(tab.includes('No mock this day'), 'a non-Sunday quiet day still answers plainly');
ok(tab.includes("Coffee, Zap } from 'lucide-react'"), 'the rest-day icon is imported');

// the chain rides forward
const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1052;'), 'the chain horizon records batch 1015');
ok(existsSync('src/components/tos/batch1014.test.ts'), 'batch 1014 is on the chain');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1023.test.ts')), 'no batch number beyond 1022 exists yet');

console.log(`batch1015: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

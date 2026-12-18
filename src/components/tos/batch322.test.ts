// Batch 322: the mock surface finishes its mirror pass. The exam-programme
// picker stops appearing on past dates (past days answer with what actually
// happened, whichever programme the picker holds), the result page drops the
// All | To learn split and opens on the paper's first subject with the
// student walking the rest chip by chip, and the facility admin's CBT mock
// section mirrors the student tab: programme chips, the previous/next day
// strip with the branded calendar picker, a centred larger Mock |
// Leaderboard toggle, no read-only copy, and release lines that state the
// fixed drop time or "released immediately".

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const mock = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const admin = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');

// 1. Past days ignore the programme pick entirely.
ok(mock.includes('const past = diff < 0;'), 'dayStatus marks the past-day branch');
ok(mock.includes("const cacheKey = `status:${ctx.caller.uid}:${date}:${past ? 'past' : qProg ? qProgRaw : 'all'}`;"), 'past days cache under one key');
ok(mock.includes('Batch 322: a past day ignores the pick entirely'), 'the allowed line carries its marker');
ok(mock.includes('&& (past || !qProg || examMatchesProgramme(String(m.examType || \'\'), qProg));'), 'past days bypass the pick in allowed');
ok(mock.includes("else if (diff < 0 && usable) state = a && String(a.status) === 'submitted' ? 'submitted' : 'missed';"), 'the past-day state drops the pick condition');
ok(!mock.includes("Batch 320: a picked programme reads only its own programme's day"), 'the old past-day pick comment is gone');

// 2. The programme picker lives on present and future days only.
ok(tab.includes('progOptions.length > 1 && dayOffset >= 0 && ('), 'the picker card waits for today or a future day');
ok(tab.includes('picker lives on present and future days only'), 'the picker comment carries its marker');

// 3. The result page: no All | To learn, first subject opens by default.
ok(!tab.includes('To learn'), 'the To learn toggle is gone');
ok(!tab.includes("setFilter"), 'the filter state is gone');
ok(!tab.includes("useState<'all' | 'wrong'>"), 'the all/wrong union is gone');
ok(tab.includes('const [subjectPick, setSubjectPick] = useState<string | null>(null);'), 'the subject pick state stays');
ok(tab.includes('subjectPick && subjectList.includes(subjectPick) ? subjectPick : subjectList.length > 1 ? subjectList[0] : null'), 'the first subject is the default view');
ok(tab.includes('onClick={() => setSubjectPick(sub)}'), 'chips select, never clear');
ok(tab.includes('Batch 322: the first subject of the paper is the default view'), 'the default carries its marker');
ok(!tab.includes('Nothing to fix here'), 'the old empty copy is gone');
ok(tab.includes('No questions here'), 'a neutral empty state stands in');

// 4. The admin section route serves the 62-day window and the programme pick.
ok(mock.includes('dateAddDays(today, -62)'), 'the window reaches 62 days back like the student strip');
ok(mock.includes('dateAddDays(today, 62)'), 'the window reaches 62 days ahead');
ok(mock.includes("That is not one of your facility's exam programmes."), 'an unknown pick is refused');
ok(mock.includes('.filter((m) => !qProg || examMatchesProgramme'), 'the days narrow to the pick');
ok(mock.includes('programmes: ownProgrammes, programme: qProg, range: { min: from, max: to }'), 'the response carries programmes, pick and range');
ok(mock.includes("Batch 925: the chips are the facility's CURRENT exam programmes"), 'the pick block carries its marker');

// 5. The admin tab mirrors the student tab.
ok(admin.includes('api/admin/mock/section'), 'the section route drives it');
ok(admin.includes("q.set('programme', pick)"), 'the pick rides the fetch');
ok(admin.includes('flex justify-center'), 'the toggle row is centred');
ok(admin.includes('px-10 py-3 text-base font-black'), 'the toggle is bigger');
ok(admin.includes("setMode('mock')") && admin.includes("setMode('leaderboard')"), 'both modes stand');
ok(admin.includes('Pick a day'), 'the branded calendar sheet opens from the date block');
ok(admin.includes('shiftDate(selected, -1)'), 'a previous-day arrow steps back');
ok(admin.includes('shiftDate(selected, 1)'), 'a next-day arrow steps forward');
ok(admin.includes("'Coming up' : 'Past'"), 'the strip labels mirror the student');
ok(admin.includes('Your exam programmes'), 'the programme chips card mirrors the student');
ok(admin.includes('No mock on this day'), 'an empty day reads plainly');
ok(!admin.includes('shiftDate(today, -366)'), 'the leaderboard reads windows now, no year-back calendar (batch 922)');
ok(!admin.includes('Read-only'), 'no read-only line on the paper');
ok(!admin.includes('view only'), 'no view-only subtitle');
ok(!admin.includes('read mode'), 'no read-mode copy');
ok(!admin.includes('only your students'), 'no only-your-students line');
ok(!admin.includes("Your facility's students"), 'no facility-only heading');
ok(admin.includes('Results are released immediately'), 'unfixed reads released immediately');
ok(admin.includes('Results drop at ${clockOf'), 'fixed reads the drop time');
ok(admin.includes('They are released immediately'), 'the board states the unfixed release too');

// 6. The chain moves forward.
ok(existsSync('src/components/tos/batch325.test.ts'), 'batch 325 exists');
ok(existsSync('src/components/tos/batch342.test.ts') && !existsSync('src/components/tos/batch344.test.ts'), 'batch343 is the newest chain file');

if (fails.length) {
  console.log(`batch322: ${pass} passed, ${fails.length} FAILED`);
  for (const f of fails) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log(`batch322: ${pass} passed, 0 failed`);

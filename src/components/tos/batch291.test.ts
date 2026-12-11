// Batch 291: the owner's Friday timetable round, admin side and student side.
// (1) The admin Timetable tab's opener reads "Schedule a class", keeps its
//     colour on hover, the popup is titled "New Class" and its submit
//     button reads "Schedule a class" too.
// (2) The tutor list gains "None": a class saved with None attaches no
//     tutor, skips tutor consent, and goes live for students at once.
//     A real tutor keeps the existing consent flow untouched.
// (3) The student's Next Class chip ticks every second as H:MM:SS (hours,
//     minutes and seconds), and a class with no tutor attached carries no
//     tutor row anywhere on the student card, never the word None.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const tm = readFileSync('src/components/academics/TimetableManager.tsx', 'utf8');
const tt = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');

// 1. The opener button: new text, no hover colour change.
const openerAt = tm.indexOf('onClick={handleOpenAdd}');
const opener = openerAt === -1 ? '' : tm.slice(Math.max(0, openerAt - 120), openerAt + 520);
ok(openerAt !== -1 && opener.includes('<span>Schedule a class</span>'), 'the opener reads Schedule a class');
ok(openerAt !== -1 && !opener.includes('hover:bg-black'), 'the opener keeps its colour on hover');
ok(tm.includes("{editingSession ? 'Modify Period' : 'New Class'}"), 'the popup is titled New Class');
ok(tm.includes("{editingSession ? 'Update Class' : 'Schedule a class'}"), 'the submit button reads Schedule a class');
ok(!tm.includes('>Schedule Class<') && !tm.includes("'Schedule Period'") && !tm.includes("'New Schedule'"), 'the old texts are gone');
ok(!tm.includes('hover:bg-black'), 'no hover colour swap is left on the opener');

// 2. None in the tutor list: no tutor, no consent, live at once.
ok(tm.includes("[{ value: '', label: 'None' }, ...tutors.map"), 'the tutor list offers None');
ok(tm.includes("status: formData.tutorName ? 'pending_tutor_consent' : 'active'"), 'a None class is born active, a tutor class waits for consent');
ok(tm.includes('formData.tutorName ? slotBase : { ...slotBase, status: \'active\' }'), 'editing a class to None activates it too');
ok(tm.includes('No tutor is attached to this class'), 'the form explains the None choice');
ok(tm.includes('{!formData.tutorName\n'), 'the hint switches on the None pick');
ok(tm.includes('{viewingSession.tutorName && ('), 'the admin view drops the tutor row when none is attached');
ok(ctx.includes("(firstSlot.tutorId || firstSlot.tutorName)) notifySchedule('assigned', createdIds[0])"), 'a None batch wakes no tutor');
ok(ctx.includes("slotData.tutorName || 'None'"), 'the activity log still says what happened');
ok(ctx.includes("if (newSlot.tutorId || newSlot.tutorName) notifySchedule('assigned', id)"), 'a None class wakes no tutor');

// 3. The student side: H:MM:SS countdown, tutor row gone without a tutor.
ok(tt.includes('const [countdownNow, setCountdownNow] = useState(() => Date.now());'), 'the countdown has its own clock');
ok(tt.includes('const [countdownRound, setCountdownRound] = useState(0);'), 'the countdown can restart the card clock');
ok(tt.includes('Starts in {nextCountdown}'), 'the Next Class chip shows the ticking countdown');
ok(!tt.includes('minutesUntilStart} min'), 'the whole-minutes chip is gone');
ok(tt.includes('setInterval(tick, 1000)'), 'the countdown ticks every second');
ok(tt.includes('${two(Math.floor(totalSec / 3600))}:${two(Math.floor((totalSec % 3600) / 60))}:${two(totalSec % 60)}'), 'the countdown carries hours, minutes and seconds');
ok(tt.includes('Math.max(0, Math.floor((nextStartMs - countdownNow) / 1000))'), 'the countdown never counts negative');
ok(tt.includes('}, [activeTimetable, todayName, countdownRound]);'), 'the card recomputes once the countdown runs out');
ok(tt.includes("{viewingSession.tutorName && (\n              <div className=\"p-4 bg-white border border-slate-100 rounded-2xl"), 'the detail view drops the tutor row with no tutor');
ok(tt.includes('{nextClassToday.slot.tutorName && ('), 'the Next Class card keeps hiding an empty tutor');
ok(tt.includes('{slot.tutorName && ('), 'the day list keeps hiding empty tutors');

// 4. Chain placement: batch 290 is the newest test in the chain.
for (const gn of ['276', '277', '281', '282', '283', '284', '285', '288', '289', '290']) {
  const g = readFileSync(`src/components/tos/batch${gn}.test.ts`, 'utf8');
  ok(g.includes('298 + i') && !g.includes('293 + i'), `batch${gn} guard moved to 297`);
}
ok(!Array.from({ length: 24 }, (_, i) => 298 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 297 exists yet');

console.log(`batch291: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }

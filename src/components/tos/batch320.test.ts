// Batch 320: the mock tab presents the exam programmes first. A student
// sitting more than one exam programme picks the programme before any
// subject, and the server scopes the status, the day strip and the start to
// that one programme (prefix-tolerant, mirroring the client's own matcher),
// so each programme's mocks are sat and read separately. The result page
// stands the Mock | Leaderboard toggle down with it, one subject chip per
// subject sits at the top of the review, and both date determiners open a
// branded calendar sheet.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { examMatchesProgramme } from '../../server/examProgrammeGate';
import { matchesStudentProgrammes } from '../student-portal/examCountdown';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const gate = readFileSync(join(root, 'src/server/examProgrammeGate.ts'), 'utf8');
const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const wrapper = readFileSync(join(root, 'src/components/student-portal/tabs/CbtTabWrapper.tsx'), 'utf8');

// 1. The server matcher mirrors the client's own rule.
ok(gate.includes('export function examMatchesProgramme'), 'examMatchesProgramme lives in the gate module');
ok(routes.includes("import { centreMockGate, examKeyOf, examMatchesProgramme, programmeChipsFor, programmeMockIdFor } from './examProgrammeGate';"), 'the mock routes import the matcher');
ok(examMatchesProgramme('jamb', { programmeName: 'JAMB' }), 'an exact name matches');
ok(examMatchesProgramme('jamb', { programmeName: 'JAMB 5 Months' }), 'a programme naming its exam with extras matches');
ok(examMatchesProgramme('waec_neco', { programmeName: 'NECO' }), 'the shared legacy key answers for both halves');
ok(examMatchesProgramme('jamb', { programmeName: 'WAEC' }) === false, 'another exam never matches');
ok(examMatchesProgramme('', { programmeName: 'JAMB' }) === false, 'a mock without an exam type matches nothing');
ok(examMatchesProgramme('jamb', 'not-an-object') === false, 'a bare string is not a programme');
ok(matchesStudentProgrammes('JAMB', [{ programmeName: 'JAMB 5 Months' }]) === examMatchesProgramme('jamb', { programmeName: 'JAMB 5 Months' }), 'the server rule agrees with the client rule');

// 2. The status route scopes to the picked programme.
ok(routes.includes("const qProgRaw = String((req.query as any)?.programme || '').trim().slice(0, 80);"), 'the status route reads the pick');
ok(routes.includes("if (qProgRaw && !qProg) throw httpError(400, 'That is not one of your exam programmes.');"), 'an unknown programme fails loudly');
ok(routes.includes("const cacheKey = `status:${ctx.caller.uid}:${today}:${qProg ? qProgRaw : 'all'}`;"), 'the cache key carries the pick');
ok(routes.includes(".filter((m) => !qProg || examMatchesProgramme(String(m.examType || ''), qProg) || examMatchesProgramme(qProg, String(m.examType || '')))"), 'the week strip scopes to the pick');
ok(routes.includes('visibleMockSubjects(todayMock, qProg ? [qProg] : ctx.programmes, today)'), 'the subjects scope to the pick');
ok(routes.includes('programmes: ctx.programmes.map'), 'the response carries the picker rows');
ok(routes.includes('programmeMatched'), 'the response names the programme the default matched');
ok(routes.includes('return dayStatus(res, ctx, qDate, today, qProgRaw, qProg);'), 'the day strip scopes too');

// 3. The day status honours the pick.
ok(routes.includes("qProg: StudentContext['programmes'][number] | null = null,"), 'dayStatus takes the pick');
ok(routes.includes("const cacheKey = `status:${ctx.caller.uid}:${date}:${past ? 'past' : qProg ? qProgRaw : 'all'}`;"), 'the day cache key carries the pick (past days cache as one)');
ok(routes.includes('&& (past || !qProg || examMatchesProgramme(String(m.examType || \'\'), qProg))'), 'upcoming days scope to the pick (past days bypass it, batch 322)');
ok(routes.includes("else if (diff < 0 && usable) state = a && String(a.status) === 'submitted' ? 'submitted' : 'missed';"), 'past days answer with what happened (batch 322 drops the pick there)');
ok(routes.includes("&& (past || !qProg || examMatchesProgramme(String(m.examType || ''), qProg));"), 'upcoming days still scope to the pick');

// 4. The start route honours the pick.
ok(routes.includes("const qProgRaw = String((req.body as any)?.programme || '').trim().slice(0, 80);"), 'the start route reads the pick');
ok(routes.includes("Pick the day it sits."), 'a programme the mock does not serve fails loudly');
ok(routes.includes('visibleMockSubjects(mock, qProg ? [qProg] : ctx.programmes, today)'), 'the start scopes the subjects to the pick');

// 5. The tab presents the programmes first.
ok(tab.includes('const [progName, setProgName] = useState'), 'the tab holds the pick');
ok(tab.includes("api(`/api/student/mock/status${progName ?"), 'the fetch carries the pick');
ok(tab.includes('}, [progName]);'), 'a changed pick refetches');
ok(tab.includes('Your exam programmes'), 'the picker presents the programmes first');
ok(tab.includes('const activeProg = progName ||'), 'the chip defaults to the matched programme');
ok(tab.includes("api(`/api/student/mock/status?date=${selectedDate}${activeProg ?"), 'the day strip scopes to the active programme');
ok(tab.includes('}, [tab, dayOffset, selectedDate, activeProg]);'), 'the day effect knows the pick');
ok(tab.includes("progOptions.length > 1"), 'the picker only shows with a real choice');

// 6. The result page stands the toggle down and splits the subjects.
ok(tab.includes('sessionActiveRef.current?.(Boolean(exam || reviewId));'), 'the toggle stands down on the result page too');
ok(tab.includes('const [subjectPick, setSubjectPick] = useState<string | null>(null);'), 'the review holds the subject toggle');
ok(tab.includes("(subject ? String(r.subject || '') === subject : true)"), 'the subject chip filters the rows');
ok(tab.includes('subjectList.length > 1'), 'the chips only show with a real choice');

// 7. The date determiners open the branded calendar.
ok(tab.includes('const MockTimetableCalendar'), 'the calendar sheet exists');
ok(tab.includes('onClick={() => { setDayCalOpen(true); openCalMonth(); }}'), 'the day strip date opens it');
ok(!tab.includes('boardCalOpen') && tab.includes('boardWindow'), 'the leaderboard date control gave way to the window pills (batch 922)');
ok(tab.includes('setDayOffset(Math.round((Date.parse('), 'a picked day drives the strip');
ok(tab.includes('onClick={() => setBoardWindow(w)}'), 'a picked window drives the board (batch 922)');
ok(tab.includes('api(`/api/student/mock/calendar-days?start=${start}&end=${end}`)'), 'the calendar reads its month from the server');
ok(!tab.includes('shiftDate(String(status.today), -366)'), 'the board never offers a date to pick (batch 922)');
ok(wrapper.includes('session or the result page is up'), 'the wrapper says when the toggle hides');

// 8. Chain guards.
ok(existsSync(join(root, 'src/components/tos/batch337.test.ts')) && !existsSync(join(root, 'src/components/tos/batch338.test.ts')), 'batch337 is the newest chain file');

console.log(`batch320: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log(fails.map((f) => `  FAIL: ${f}`).join('\n')); process.exit(1); }
console.log('batch320: guard holds');

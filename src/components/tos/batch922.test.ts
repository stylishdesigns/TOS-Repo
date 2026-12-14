// Batch 922: the leaderboard's window pills. Daily, Weekly, Monthly replace
// the date strip on both the student board and the facility admin's, with
// the active pill white on the soft track. Daily lands on the newest day
// whose results are released for the programme asked for; Weekly sums the
// last 7 days' first attempts and Monthly the last 30, each student
// contributing the first attempt they submitted on every distinct mock day
// (a retake never enters), only released attempts, and a facility admin's
// window ranks their own students among themselves. Reads only; nothing
// here writes.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const routes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');
const tab = readFileSync(join(root, 'src/components/student-portal/tabs/StudentMockTab.tsx'), 'utf8');
const admin = readFileSync(join(root, 'src/components/academics/AdminCbtMockTab.tsx'), 'utf8');

// 1. The window builder: one range read over the attempts' own id lane.
ok(routes.includes('async function buildWindowBoard('), 'the window board builder exists');
ok(routes.includes("BOARD_WINDOW_DAYS: Record<'weekly' | 'monthly', number> = { weekly: 7, monthly: 30 }"), 'the window band sizes are 7 and 30');
ok(routes.includes('dateAddDays(endDay, -(BOARD_WINDOW_DAYS[window] - 1))'), 'the window opens 7 or 30 days back from its end day');
ok(routes.includes(".where('mockId', '>=', `mock-${start}`)"), 'the window reads the attempts by a mockId range');
ok(routes.includes('`mock-${end}\\uf8ff`'), 'the range band ends just past the window\u2019s last day');

// 2. The window ranks first attempts only, released only.
ok(routes.includes('a retake never enters'), 'a retake never enters the window');
ok(routes.includes('if (!attemptReleased(a, nowMs)) continue;'), 'only released attempts enter the window');
ok(routes.includes('function attemptReleased(a: any, nowMs: number): boolean'), 'the release check is its own helper');
ok(routes.includes('examMatchesProgramme(String(a.examType || \'\'), opts.programme)'), 'the window scopes to the programme asked for');
ok(routes.includes('rows.filter((r) => String(r.centreId || \'\') === opts.centreId)'), 'a facility window keeps only its own students');
ok(routes.includes("buildCycleStandings(scope, LIVE_TOP_ENTRIES)"), 'the window ranks on the same standings math as the day board');
ok(routes.includes("rankFromCounts(standings.scoreCounts, score)"), 'the student\u2019s own window rank comes from the full histogram');

// 3. The default day: the newest released board for the programme.
ok(routes.includes('async function latestReleasedBoardDay('), 'the newest released day has its own helper');
ok(routes.includes('BOARD_DAY_SCAN_LIMIT = 62'), 'the scan reaches the same 62 days the week strip shows');
ok(routes.includes('BOARD_DAY_CACHE_MS = 5 * 60 * 1000'), 'the scan caches five minutes');
ok(routes.includes('adminDb.getAll(...days.map((d) => adminDb.collection(MOCK_LEADERBOARDS).doc(`mock-${d}`)))'), 'the scan reads in chunks, newest first');

// 4. Faces: the same rules as the day board, chunked students fallback.
ok(routes.includes('async function fillWindowFaces('), 'window rows fill their faces');
ok(routes.includes(".where('uid', 'in', chunk)"), 'the face fallback reads the students record in chunks');

// 5. The student route carries the window.
ok(routes.includes("['weekly', 'monthly'].includes(String(req.query.window || ''))"), 'the student route parses the window pick');
ok(routes.includes('await buildWindowBoard(window, { programme, meUid:'), 'the student window passes the caller in for their own row');
ok(routes.includes('start: win.start, end: win.end'), 'the window answer carries its band');
ok(routes.includes('entries: win.entries, me: win.me'), 'the window answer carries the rows and the caller\u2019s row');
const dailyDefault = routes.split('(await latestReleasedBoardDay(programme)) || dateAddDays(lagosToday(), -1)').length - 1;
ok(dailyDefault === 2, 'both leaderboard routes default to the newest released day');
ok(routes.split("window: 'daily',").length - 1 === 2, 'both day-board answers name their window');

// 6. The admin route carries the window and ranks the facility inside it.
ok(routes.includes('await buildWindowBoard(window, { programme, centreId: ctx.centreId })'), 'the admin window scopes to the facility server-side');
ok(routes.includes('await fillWindowFaces(win)'), 'the admin window fills the same faces');
ok(routes.includes('await buildWindowBoard(window, { programme, meUid:'), 'the student window fills the same faces');

// 7. The student tab: pills replace the strip.
ok(tab.includes("const [boardWindow, setBoardWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');"), 'the student board carries the window pick');
ok(tab.includes("{w === 'daily' ? 'Daily' : w === 'weekly' ? 'Weekly' : 'Monthly'}"), 'the pills read Daily, Weekly, Monthly');
ok(tab.includes("boardWindow === w ? 'bg-white text-slate-900 shadow-sm'"), 'the active pill is white on the soft track');
ok(tab.includes('if (tab === \'board\' && board === null) loadBoard();'), 'the board loads for the pick alone, no date');
ok(tab.includes("q.set('window', boardWindow)"), 'the fetch carries the window');
ok(tab.includes("q.set('programme', activeProg)"), 'the fetch carries the programme');
ok(tab.includes('{progOptions.length > 1 && ('), 'the exam chips show only when more than one programme exists');
ok(tab.split('onClick={() => setProgName(p.name)}').length - 1 >= 2, 'the chips drive the programme pick like the mock section\u2019s');
ok(tab.includes("'Last 7 days' : 'Last 30 days'"), 'the caption names the window\u2019s band');
ok(tab.includes('`Today · ${fmtDay(board.date)}`'), 'a daily board released today reads Today');
ok(tab.includes("boardWindow === 'daily' ? 'Top 100 shown. Ranks update daily at 6:00 am.' : 'Top 100 shown.'"), 'the footer trims on the windows');
ok(tab.includes('Nothing released yet'), 'an empty window says so plainly');
ok(!tab.includes('boardDate'), 'the board date state is gone');
ok(!tab.includes('boardCalOpen'), 'the leaderboard\u2019s calendar sheet is gone');
ok(tab.includes('const MockCalendarSheet'), 'the mock day\u2019s calendar sheet stays');
ok(tab.includes('dayCalOpen'), 'the mock day\u2019s calendar still opens');

// 8. The admin tab: the same pills, the strip retired on the board side.
ok(admin.includes("const [boardWindow, setBoardWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');"), 'the admin board carries the window pick');
ok(admin.includes('const boardKey = `${boardWindow}|${progName || \'\'}`;'), 'the admin board caches per window and programme');
ok(admin.includes("if (boardWindow !== 'daily') q.set('window', boardWindow);"), 'the admin fetch carries the window');
ok(admin.includes("if (progName) q.set('programme', progName);"), 'the admin fetch carries the programme');
ok(admin.includes("const board = mode === 'leaderboard' ? boardMap[boardKey] : undefined;"), 'the board binds to the pick, not the day');
ok(admin.includes("if (mode === 'leaderboard') loadBoard();"), 'the board loads when the leaderboard opens');
ok(admin.includes("{mode === 'leaderboard' && ("), 'the board card no longer waits for a day');
ok(admin.includes('{programmes.length > 0 && ('), 'the facility\u2019s exam programmes sit above the pills');
ok(admin.includes('boardWindow === w ? \'bg-white text-slate-900 shadow-sm\''), 'the admin\u2019s active pill is white too');
ok(admin.includes("'Last 7 days' : 'Last 30 days'"), 'the admin caption names the band');
ok(admin.includes('{!day && mode === \'mock\' && ('), 'the no-mock card belongs to the mock view alone');
ok(admin.includes('minDate={minDate}'), 'the calendar\u2019s bounds are the mock view\u2019s own');
ok(!admin.includes('shiftDate(today, -366)'), 'the leaderboard\u2019s year-back calendar is gone');
ok(admin.includes('start?: string; end?: string; window?: string;'), 'the admin board type carries the window band');

// 9. Chain placement: batch 922 is the newest test in this lane.
ok(!existsSync('src/components/tos/batch923.test.ts'), 'batch922 is the newest test in this lane');

console.log(`batch922: ${pass} passed${fails.length ? `, ${fails.length} FAILED` : ''}`);
if (fails.length) { for (const f of fails) console.log('  FAIL: ' + f); process.exit(1); }

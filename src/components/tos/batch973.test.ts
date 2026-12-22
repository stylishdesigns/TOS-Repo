// BATCH 973: the leaderboard never vanishes between filters, and the TOS
// console gains the same Daily / Weekly / Monthly filters the student board
// has. The user asked Sat 19 Dec 2026: the student list appeared and
// disappeared as they toggled, and the console showed no filters at all.
// The board already on screen now stays while the next window loads, a slow
// older answer can never overwrite a newer one, and the console board asks
// the same API with the window named: Daily lands on the newest released day
// that actually has names, Weekly and Monthly rebuild the window from the
// first attempts, the same way the student board does.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const mockTab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const mockRoutes = read('src/server/mockRoutes.ts');
const studentRoutes = read('src/server/studentMockRoutes.ts');
const tosMocks = read('src/components/tos/TosMocks.tsx');
const chainState = read('src/components/tos/chainState.test.ts');
const guard309 = read('src/components/tos/batch309.test.ts');

// ---- 1. the student board stays on screen while the next window loads ----
ok(mockTab.includes('const boardFetchSeq = useRef<number>(0);'), 'every board fetch carries its own turn number');
ok(mockTab.includes('if (seq !== boardFetchSeq.current) return;'), 'a slow older answer can never overwrite a newer one');
ok(mockTab.includes('setBoard((cur) => cur || { ok: true'), 'a failed fetch keeps whatever board is already on screen');
ok(!mockTab.includes('try { const r = await api(`/api/student/mock/leaderboard'), 'the old clear-then-fetch one-liner is gone');

// ---- 2. the console route carries the three windows ----
ok(mockRoutes.includes("const window = ['daily', 'weekly', 'monthly'].includes(String(req.query.window"), 'the console board reads the window the way the student board names it');
ok(mockRoutes.includes("await import('./studentMockRoutes')"), 'the console route reuses the student board builders');
ok(mockRoutes.includes("buildWindowBoard(window, { programme: exam, meUid: '' })"), 'weekly and monthly rebuild from the first attempts, nobody on the board');
ok(mockRoutes.includes('(await latestReleasedBoardDay(exam)) || addDaysYmd(lagosToday(), -1)'), 'daily lands on the newest released day, yesterday as the fallback');
ok(mockRoutes.includes('if (boardIdx === -1) boardIdx = bi;'), 'the day board with actual names wins over an empty one');

// ---- 3. the console UI shows the three filters ----
ok(tosMocks.includes("const [boardWindow, setBoardWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');"), 'the console panel remembers which window is open');
ok(tosMocks.includes('&window=${boardWindow}'), 'the console fetch names its window');
ok(tosMocks.includes("Nothing on this day\\'s board yet."), 'an empty day says so in its own words');

// ---- 4. the shared builders are exported for the console ----
ok(studentRoutes.includes('export async function buildWindowBoard('), 'the window builder is shared');
ok(studentRoutes.includes('export async function latestReleasedBoardDay('), 'the newest-day finder is shared');
ok(studentRoutes.includes('export interface WindowBoard {'), 'the window board shape is shared');

// ---- 5. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1042;'), 'the chain horizon rides batch 975');
ok(guard309.includes('beyond 995'), 'the chain guard rides the new horizon');
ok(guard309.includes('batch995 is the newest chain file'), 'the guard pins the newest batch');

console.log(`batch973: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach((f) => console.log(`FAIL ${f}`)); process.exit(1); }

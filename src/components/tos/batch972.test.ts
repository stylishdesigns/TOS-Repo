// BATCH 972: the student leaderboard shows names again on every filter.
// The user reported Sat 19 Dec 2026: students see nothing on Daily, Weekly
// or Monthly. Two causes, both shipped with batch 922's window pills.
// (1) Client: the board effect only fetched while board was null, so
// switching the window pill (or the programme arriving from status) never
// refetched and all three pills kept rendering the first Daily board.
// (2) Server: the default day picker landed on the newest released board
// even when that day's board holds zero entries (the automated mocks
// release a board every day and most carry no attempts), so Daily opened
// on an empty board.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const mockTab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const studentRoutes = read('src/server/studentMockRoutes.ts');

// ---- 1. client: the board refetches when its window or programme changes ----
ok(mockTab.includes('const boardFetchedKey = useRef<string>('), 'batch972: the board remembers the window+programme it was fetched for');
ok(mockTab.includes('boardFetchedKey.current = fetchedKey; setBoard(r)'), 'batch972: a successful board fetch records its key');
ok(mockTab.includes('boardFetchedKey.current = fetchedKey;') && mockTab.includes('setBoard((cur) => cur || { ok: true'), 'batch972: a failed board fetch records its key too');
ok(/if \(boardFetchedKey\.current && boardFetchedKey\.current !== boardKey\) loadBoard\(\);/.test(mockTab), 'batch972: a changed window or programme refetches while a board is on screen');
ok(mockTab.includes('if (board === null) { loadBoard(); return; }'), 'batch972: the first open still fetches');
ok(/if \(tab !== 'board'\) \{ boardFetchedKey\.current = ''/.test(mockTab), 'batch972: leaving the board view clears the remembered key');

// ---- 2. server: the default day skips boards with no names ----
ok(studentRoutes.includes('const entries = Array.isArray(b.entries) ? b.entries : [];\n      if (entries.length > 0) { found = md; break; }'), 'batch972: the newest-first board walk lands on the first day with entries');
ok(studentRoutes.includes('let newest: string | null = null;') && studentRoutes.includes('if (!found) found = newest;'), 'batch972: when every board in range is empty the newest day still answers');
ok(/const entries = Array\.isArray\(b\.entries\) \? b\.entries : \[\];\n        if \(entries\.length > 0\) \{ found = days\[k\]; break; \}/.test(studentRoutes), 'batch972: the legacy doc-id scan skips empty boards too');
ok(studentRoutes.includes("if (boardIdx === -1) boardIdx = bi;\n        if (Array.isArray(b.entries) && b.entries.length > 0) { boardIdx = bi; break; }"), 'batch972: an unscoped daily prefers the day board that has names');

console.log(`batch972: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

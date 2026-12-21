// Batch 403: the Mocks tab becomes programme-first. One exam programme
// selector sits above the four sub-tabs, it is remembered on this device,
// and the picked programme is what every section serves: the calendar lists
// only its mocks (today banner and upcoming list included), the series
// builder stays WAEC/NECO machinery and says so when another programme is
// picked, the settings card edits one programme at a time, and the Usernames
// tab is removed completely in favour of a Leaderboard tab: a live board for
// the picked programme ranked by best released score per username. Students
// set their own mock usernames on the student side, so the console's
// username register tools leave with the tab. The server serves the board
// from the released per-mock boards, so what the console sees is exactly
// what students can see.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const fails: string[] = [];
const pass: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) pass.push(name); else fails.push(name); };
const read = (p: string) => readFileSync(join('src', p), 'utf8');

const tm = read('components/tos/TosMocks.tsx');
const routes = read('server/mockRoutes.ts');

// The usernames machinery leaves the console completely.
ok('the usernames tab is gone completely', !tm.includes("'usernames'") && !tm.includes('UsernamePanel'));
ok('no username assign or free endpoint is called from the console', !tm.includes('/api/tos/mock-usernames'));

// The leaderboard takes its place.
ok('a Leaderboard sub-tab replaces it', tm.includes("{ id: 'leaderboard', label: 'Leaderboard' }"));
ok('the leaderboard panel reads the programme board route', tm.includes('/api/tos/mocks/leaderboard?exam='));
ok('the board is ranked by best score with first attempts only', tm.includes('first attempts only') && tm.includes("first attempt"));
ok('the server board route exists and validates the exam key', routes.includes("'/api/tos/mocks/leaderboard'") && routes.includes('Name the exam programme.'));
ok('only released boards feed the programme board', routes.includes("String(m.data.status) === 'released'"));
ok('the board ranks by best score with ties sharing a rank', routes.includes('(b.score / b.scale) - (a.score / a.scale)') && routes.includes('const rank = prev &&'));
ok('the board merges per username across released mocks', routes.includes('const best = new Map<string,'));
ok('the board caps at the top 100 usernames', routes.includes('.slice(0, 100)'));
ok('the board carries the mock each score came from', routes.includes('mockTitle:') && routes.includes('mockDate:'));

// Programme-first selection.
ok('the exam pick is remembered on this device', tm.includes('TOS_mocks_exam'));
ok('the All-exams escape hatch is gone from the mocks tab', !tm.includes('All exams'));
ok('no programme picked shows the picker gate alone', tm.includes('Choose an exam programme'));
ok('the calendar lists only the picked programme', tm.includes('const scopedByDate') && tm.includes('byDate={scopedByDate}'));
ok('the today banner follows the picked programme', tm.includes("{!scopedByDate[today] && !(pickedIsJamb && weekdayOfYmd(today) === 'Sunday') && ("));
ok('the sub-tab memory no longer accepts series', tm.includes("v === 'settings' || v === 'leaderboard'") && !tm.includes("'series'"));

// Settings and series scoping.
ok('settings edit one programme at a time through the uniform block', tm.includes('SettingsPanel: React.FC<{ examKey: string }>') && tm.includes("const blockKey = examKey === 'jamb' ? 'jamb' : 'waecNeco';"));
ok('the settings card says which programme is being edited', tm.includes('Switch the exam picker above to edit another'));
ok('the series builder is gone from the mocks tab', !tm.includes('Series builder') && !tm.includes('series builder'));

// Chain hygiene.
ok('batch408 is the newest chain file', existsSync('src/components/tos/batch407.test.ts') && existsSync('src/components/tos/batch408.test.ts'));
ok('the ceiling scans cover the 403+ band', read('components/tos/batch262.test.ts').includes('40[3-9]') && read('components/tos/batch265.test.ts').includes('40[3-9]') && read('components/tos/batch275.test.ts').includes('409'));

console.log(`batch403: ${pass.length} passed${fails.length ? `, ${fails.length} failed` : ' - all checks pass'}`);
if (fails.length) { for (const f of fails) console.error(`FAIL ${f}`); process.exitCode = 1; }

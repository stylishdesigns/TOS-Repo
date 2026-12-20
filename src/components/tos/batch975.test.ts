// BATCH 975: each subject counts its own questions on the student mock day
// view, and the per-question-clock explainer under the mock style picker is
// gone.
// The user asked Sat 19 Dec 2026: the day card put one total question count
// on all the subjects writing that day; the mock's prepared count must sit
// in front of each subject instead, on every exam programme. The style
// picker's bottom line ("TOS set N seconds for every question. Classic
// keeps the single countdown for the whole paper.") must be removed.
import { readFileSync } from 'fs';
import { existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const tm = read('src/components/student-portal/tabs/StudentMockTab.tsx');
const routes = read('src/server/studentMockRoutes.ts');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the day card counts each subject in front of it ----
ok(tm.includes('selectables.map((s: any) => `${s.subject} · ${s.questions} questions`)'), 'the day card renders each subject with its own prepared count');
ok(!tm.includes("{status.mock?.questionCount || '?'} questions"), 'the day total no longer sits on the day card');
ok(tm.includes("{status.mock?.durationMinutes || '?'} min"), 'the duration still rides the day card');

// ---- 2. the calendar card counts per subject too ----
ok(tm.includes('yoursQuestions'), 'the calendar day info carries per-subject counts');
ok(tm.includes('yoursQuestions || [])[i] ??'), 'the card maps each of the student\'s subjects to its count');
ok(!tm.includes("{dayInfo.mock.questionCount || '?'} questions"), 'the calendar card no longer shows a day total');
ok(routes.includes('yoursQuestions: mine.map((x) => selectedQuestionCount(m, [x]))'), 'the server counts each subject with the same rule the start uses');

// ---- 3. the per-question-clock explainer under the style picker is gone ----
ok(!tm.includes('TOS set {pqSeconds} seconds for every question'), 'the TOS-set explainer line is removed');
ok(!tm.includes('Classic keeps the single countdown'), 'no countdown explainer rides the picker');
ok(tm.includes('Pick your mock style'), 'the style picker itself stays');
ok(tm.includes("{ key: 'classic', name: 'Classic'"), 'Classic stays');
ok(tm.includes("{ key: 'flexible', name: 'Flexible'"), 'Flexible stays');
ok(tm.includes("{ key: 'one_chance', name: 'One chance'"), 'One chance stays');

// ---- 4. the chain rides the new horizon ----
ok(chainState.includes('const NEWEST = 1003;'), 'the chain horizon records batch 975');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch1003.test.ts')), 'no batch number beyond 1002 exists yet');
ok(read('src/components/tos/batch974.test.ts').includes('NEWEST = 1003'), 'the previous batch rides the new horizon');

console.log(`batch975: ${pass} passed, ${fails.length} failed`);
fails.forEach((f) => console.log('  FAIL', f));
if (fails.length) process.exit(1);

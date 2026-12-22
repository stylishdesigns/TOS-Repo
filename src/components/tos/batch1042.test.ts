// Batch 1042: four review-page fixes, all user-ruled Tue 22 Dec 2026
// ~10:05 PM WAT.
// 1. An essay session's analytics review shows its questions, the student's
//    answers and the AI's explanations (previously only MCQ answers made the
//    review body render).
// 2. The review shows every question of the session, the unanswered ones
//    included; the session's full question list is stored from this batch on.
// 3. The Wrong only filter on the analytics review screen is gone.
// 4. The review page's back button leads back to Analytics, and the
//    Practice | Analytics toggle stands down while the review is open.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const read = (f) => readFileSync(join(root, f), 'utf8');
const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
const summary = read('src/components/student-portal/practiceSummaryClient.ts');
const routes = read('src/server/practiceStatsRoutes.ts');
const analytics = read('src/components/student-portal/tabs/PracticeAnalytics.tsx');
const reviewTypes = read('src/components/student-portal/tabs/practiceReview.ts');
const wrapper = read('src/components/student-portal/tabs/CbtTabWrapper.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) { pass++; } else { fails.push(m); } };

// the chain: 1042 is the newest batch number in the folder
ok(chainState.includes('const NEWEST = 1042;'), 'the horizon stands at 1042');
ok(!Array.from({ length: 20 }, (_, i) => 1043 + i).some((n) => {
  return existsSync(join(root, `src/components/tos/batch${n}.test.ts`));
}), 'no batch number beyond 1042 exists yet');

// 1. essay sessions review like MCQ sessions do
ok(sp.includes('const hasAnything = sessionIds.length > 0 || Object.keys(rec.essayAnswers || {}).length > 0;'), 'the review body opens for essay sessions too');
ok(sp.includes('{essayReviewRows.length > 0 ? ('), 'the essay rows render without the old filter gate');
ok(sp.includes('grade: rec.essayGrades ? rec.essayGrades[qid] : undefined'), 'the stored AI grades reach the review rows');

// 2. the full session list drives the review
ok(reviewTypes.includes('questionIds?: string[];'), 'the review request carries the session question list');
ok(summary.includes('questionIds?: string[];'), 'the summary payload carries the session question list');
ok(summary.includes('payload.questionIds = qIds;'), 'the summary stores the full session list');
ok(routes.includes('Array.isArray(body.questionIds)'), 'the server accepts the question list');
ok(routes.includes('entry.questionIds = questionIds;'), 'the server stores the question list with the session');
ok(analytics.includes('questionIds: Array.isArray(hit.questionIds)'), 'analytics hands the question list to the review');
ok(sp.includes('rec.questionIds'), 'the review rows build from the stored question list');
ok(sp.includes('unanswered: !given'), 'unanswered questions ride the review rows');
ok(sp.includes("ok ? 'Correct' : given ? 'Wrong' : 'Not answered'"), 'unanswered rows read as Not answered');

// 3. the Wrong only filter is gone
ok(!sp.includes('wrongOnly') && !sp.includes('Wrong only'), 'the Wrong only filter is gone from the practice screens');

// 4. back leads to Analytics and the toggle stands down
ok(sp.includes('onExitReview?.();'), 'leaving the review hands back to the wrapper');
ok(sp.includes('aria-label="Back to analytics"'), 'the review arrow points back to Analytics');
ok(sp.includes('\n              Back to analytics\n            </button>'), 'the review bottom button reads Back to analytics');
ok(sp.includes("onReviewActiveChange?.(screen === 'review' && !!reviewRequest);"), 'the review state rides up to the wrapper');
ok(wrapper.includes('const [practiceReviewOpen, setPracticeReviewOpen] = useState(false);'), 'the wrapper tracks the review state');
ok(wrapper.includes('!practiceSessionActive && !practiceReviewOpen'), 'the toggle stands down while the review is open');
ok(wrapper.includes('onExitReview={() => {'), 'the wrapper wires the review exit to Analytics');

ok(chainState.includes('const NEWEST = 1042;'), 'the chain horizon records 1042');

if (fails.length > 0) {
  console.log(`batch1042: ${pass} passed, ${fails.length} failed`);
  for (const f of fails) console.log(`  - ${f}`);
  process.exit(1);
}
console.log(`batch1042: ${pass} passed, 0 failed`);

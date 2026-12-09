// Batch 169: CBT tab keeps your screen across the Analytics toggle, the
// "More questions" dropdown sits beside the chips, Review + Practise this on
// Worth-another-look rows behind a dropdown, and the Last 7 days section
// becomes a per-subject bar graph.
import { readFileSync } from 'fs';

let passed = 0;
let failed = 0;
function ok(cond: boolean, msg: string) {
  if (cond) { passed += 1; console.log(`ok   ${msg}`); }
  else { failed += 1; console.log(`FAIL ${msg}`); }
}

const wrapper = readFileSync('src/components/student-portal/tabs/CbtTabWrapper.tsx', 'utf8');
const practice = readFileSync('src/components/student-portal/tabs/StudentPractice.tsx', 'utf8');
const analytics = readFileSync('src/components/student-portal/tabs/PracticeAnalytics.tsx', 'utf8');
const client = readFileSync('src/components/student-portal/practiceSummaryClient.ts', 'utf8');
const server = readFileSync('src/server/practiceStatsRoutes.ts', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// ---- 1. CbtTabWrapper keeps both screens mounted ----
ok(wrapper.includes("const [analyticsMounted, setAnalyticsMounted] = useState(false)"), 'analytics mounts lazily');
ok(wrapper.includes("if (practiceView === 'analytics') setAnalyticsMounted(true)"), 'first Analytics visit mounts it');
ok(wrapper.includes("practiceView === 'practice' ? 'animate-in fade-in duration-300' : 'hidden'"), 'practice hides instead of unmounting');
ok(wrapper.includes("practiceView === 'analytics' ? 'animate-in fade-in duration-300' : 'hidden'"), 'analytics hides instead of unmounting');
ok(!wrapper.includes("{practiceView === 'practice' ? (\n          <StudentPractice"), 'practice is no longer conditionally rendered');
ok(wrapper.includes("reviewRequest={reviewRequest}"), 'wrapper passes the review request into practice');
ok(wrapper.includes("onReviewOpened={() => setReviewRequest(null)}"), 'closing the review clears the request');
ok(wrapper.includes("onReviewPractice={(record) => {"), 'analytics hands the review record over');
ok(wrapper.includes("import type { PracticeReviewRequest } from './practiceReview';"), 'shared review type imported');

// ---- 2. StudentPractice: review screen + inline dropdown ----
ok(practice.includes("type Screen = 'loading' | 'noBank' | 'error' | 'home' | 'session' | 'done' | 'review'"), 'screen union gains review');
ok(practice.includes("reviewRequest?: PracticeReviewRequest | null;"), 'practice accepts the review request');
ok(practice.includes("if (screen === 'review' && reviewRequest) {"), 'review screen renders from the request');
ok(practice.includes("lastReviewKeyRef.current = key;"), 'review opens keyed on the session id');
ok(practice.includes("Questions for this practice weren&apos;t saved"), 'old sessions say review is unavailable honestly');
ok(practice.includes("no longer in the bank"), 'questions that left the bank are counted');
ok(practice.includes("const ordered = [...foundRows].sort((a, b) => Number(a.ok) - Number(b.ok) || a.i - b.i);"), 'review rows sort wrong first');
ok(practice.includes("const PracticeReviewRow"), 'review row extracted to a shared component');
const doneRowUses = practice.includes("<PracticeReviewRow key={sq.id} sq={sq} i={i} given={given} ok={ok} />");
ok(doneRowUses, 'the done screen uses the shared review row');
ok(practice.includes("<PracticeReviewRow key={r.q.id} sq={r.q} i={r.i} given={r.given} ok={r.ok} />"), 'the review screen uses the shared review row');
ok(practice.includes("onReviewOpened?.();"), 'backing out of the review clears the request');
ok(practice.includes('placeholder="More questions"'), 'the dropdown is renamed More questions');
ok(!practice.includes('More sizes'), 'the old More sizes label is gone');
ok(practice.includes('<div className="w-[150px] shrink-0">'), 'the dropdown sits inline beside the chips');
ok(!practice.includes('min-w-[176px]'), 'the old below-the-chips block is gone');

// ---- 3. PracticeAnalytics: review dropdown + subject graph ----
ok(analytics.includes("student?: Student | null;"), 'analytics takes the student for registered subjects');
ok(analytics.includes("onReviewPractice?: (record: PracticeReviewRequest) => void;"), 'analytics hands reviews upward');
ok(analytics.includes('dailySubjects?: Record<string, Record<string, { answered: number; correct: number }>>;'), 'summary carries per-subject days');
ok(analytics.includes('function normKeyClient'), 'client copy of the subject key normaliser');
ok(analytics.includes('const graphRows = useMemo'), 'graph rows derive from registered subjects');
ok(analytics.includes("'bg-[var(--brand,#0F172A)]' : 'bg-slate-200'"), 'practised bars brand-coloured, unpractised grey');
ok(analytics.includes('data-testid="practice-subject-graph"'), 'the graph is marked for tests');
ok(analytics.includes('Grey means that subject has not been practised this week.'), 'the graph explains grey');
ok(analytics.includes("const [openRow, setOpenRow] = useState<string>('')"), 'one row open at a time');
ok(analytics.includes("const rec = reviewFor(r.subject, r.topic);"), 'each row resolves its stored session');
ok(analytics.includes("aria-label={open ? 'Hide actions' : 'Show review and practice actions'}"), 'the per-row dropdown exists');
ok(analytics.includes("onClick={() => startTopic(r.subject, r.topic)}"), 'Practise this still works');
ok(analytics.includes("disabled={!rec}"), 'Review is off when the session was not stored');
ok(analytics.includes("'Reviews start from your next practice'"), 'the honest hint is present');
ok(analytics.includes("onReviewPractice?.(rec);"), 'Review hands the record to the wrapper');

// ---- 4. Practice summary carries the answers end to end ----
ok(client.includes('answers?: Record<string, string>;'), 'payload type carries answers');
ok(client.includes('if (Object.keys(answers).length > 0) payload.answers = answers;'), 'answers attach only when present');
ok(client.includes("if (id && /^[A-E]$/.test(v)) answers[id] = v;"), 'answers validate to one option letter');
ok(server.includes('const answersRaw = body.answers && typeof body.answers === \'object\' && !Array.isArray(body.answers) ? body.answers : null;'), 'server reads the answers map');
ok(server.includes('Object.keys(answersRaw).slice(0, 400)'), 'answers capped at 400 entries');
ok(server.includes('if (answers) entry.answers = answers; // batch 168'), 'the recent entry stores the answers');
ok(server.includes('dailySubjects: d?.dailySubjects && typeof d.dailySubjects === \'object\' ? d.dailySubjects : {},'), 'GET returns the per-subject days');

// ---- 5. Chain ----
ok(pkg.includes('batch167.test.ts && npx tsx src/components/tos/batch168.test.ts && npx tsx src/components/tos/batch169.test.ts && npx tsx src/components/tos/batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(readFileSync('src/components/tos/batch165.test.ts', 'utf8').includes('batch166.test.ts && npx tsx src/components/tos/batch167.test.ts && npx tsx src/components/tos/batch168.test.ts'), 'batch 165 pointer realigned to 169');

console.log(`batch 169: ${passed} checks, ${failed} failed`);
if (failed > 0) process.exit(1);

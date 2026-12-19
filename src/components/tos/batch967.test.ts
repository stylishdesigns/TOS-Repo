// BATCH 967: the Worth another look card is the practice attempt history.
// The user asked Sat 19 Dec 2026: every practice attempt shows on the card,
// no accuracy restriction (everything, half, nothing, few all show), capped
// at the five most recent; and the practice done screen carries a See my
// analytics button at the top that opens Analytics, where those five sit.
// The review wrong answers button stays removed (batch 963).
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const analytics = read('src/components/student-portal/tabs/PracticeAnalytics.tsx');
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
const cbtWrapper = read('src/components/student-portal/tabs/CbtTabWrapper.tsx');
const chainState = read('src/components/tos/chainState.test.ts');

// ---- 1. the card is the attempt history ----
ok(!analytics.includes('needsWork'), 'the weak-topics filter is gone from analytics');
ok(analytics.includes('{view.recent.map((r) => {'), 'the card lists the stored attempts');
ok(analytics.includes('recent: (summary.recent || []).slice(0, 5),'), 'the card is capped at the five most recent');
ok(!analytics.includes('r.accuracy < 100'), 'no accuracy restriction on the rows');
ok(analytics.includes('data-testid="practice-history"'), 'the card testid reads as history');
ok(analytics.includes('Worth another look'), 'the card heading stays');
ok(analytics.includes('sessionId?: string;'), 'the stored attempt carries its session id');
ok(analytics.includes('(subject: string, topic: string, sessionId?: string)'), 'reviewFor resolves a row by its own session');
ok(analytics.includes('const when = whenLabel(r.at);'), 'each row says when the attempt happened');
ok(analytics.includes('function whenLabel('), 'the when-label helper exists');
ok(analytics.includes("{r.subject || 'Practice'} · {r.correct || 0} of {r.answered || 0} correct"), 'a row shows the attempt score whatever it is');
ok(analytics.includes("{r.topic || 'Practice'}"), 'an all-topics attempt reads as Practice, never blank');
ok(analytics.includes('shrink-0 h-11 px-3.5 rounded-full bg-white border border-[#E2E8F0] text-[#0F172A] text-xs font-extrabold active:scale-[0.98]'), 'the always-visible Practise this pill keeps its batch 292 style');
ok((analytics.split('bg-[var(--brand,#0F172A)]').length - 1) === 2, 'brand colour still stays on the Retry button and the week bar only');

// ---- 2. the done screen opens analytics ----
ok(practice.includes('onSeeAnalytics?: () => void;'), 'StudentPractice accepts onSeeAnalytics');
ok(practice.includes('onReviewOpened, onSeeAnalytics }) => {'), 'the prop is destructured');
ok(practice.includes('See my analytics'), 'the done screen carries the See my analytics button');
ok(practice.includes('onClick={onSeeAnalytics}'), 'the button flips the practice view');
const btnIdx = practice.indexOf('See my analytics');
const scoreIdx = practice.indexOf('p-8 border border-slate-200/90 shadow-sm text-center');
ok(btnIdx > -1 && scoreIdx > btnIdx, 'the button sits at the top, above the score card');
ok(!practice.includes('Review wrong answers'), 'the review wrong answers button stays removed (batch 963)');
ok((practice.match(/Wrong only/g) || []).length === 1, 'the wrong-only filter survives only on the analytics review screen');

// ---- 3. the wrapper wires the flip ----
ok(cbtWrapper.includes("onSeeAnalytics={() => onPracticeViewChange('analytics')}"), 'the CBT wrapper flips to Analytics');

// ---- 4. chain ----
ok(chainState.includes('const NEWEST = 968;'), 'the chain horizon rides batch 968');
ok(read('src/components/tos/batch309.test.ts').includes('beyond 969'), 'the chain guard rides the new horizon');
ok(existsSync('src/components/tos/batch967.test.ts'), 'the batch 967 test file exists');

console.log(`batch967: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
console.log('batch967: checks complete');

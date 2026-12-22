// Batch 1040: two fixes on the student's own asks. (1) The bank still
// served subject spellings in ALL-CAPS: BOOK KEEPING kept its one topic
// under an uppercase header, and every all-caps twin of a properly spelled
// subject (FRENCH, GOVERNMENT, PHYSICS and twenty more) kept its old
// generated run alive beside the real pool. The batch 1032 browser fold
// drops the twins but an all-caps subject with no other spelling kept
// serving in caps. Now a one-time server repair rewrites the stored
// subject spellings to each group's canonical form (majority wins, a lone
// all-caps group takes its Title Case form), and the bank republishes so
// every surface reads one spelling. (2) The assessment review screen never
// showed the total score, so a student re-reading their corrections could
// not see how they did. The review header now carries their score and
// percentage, from the just-computed result, the stored result record, or
// a fresh recount when no result is stored.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1043;'), 'the chain horizon records batch 1040');
let stale = 0;
for (let n = 1044; n <= 1050; n++) { if (existsSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`))) stale++; }
ok(stale === 0, `no batch beyond 1041 exists (found ${stale})`);

// 1. The one-time subject spelling repair.
const proxy = read('src/server/foDbProxy.ts');
const routeStart = proxy.indexOf('qb-fix-subject-case');
const routeEnd = proxy.indexOf("Batch 165: rename a student's picked subjects", routeStart);
const route = routeStart >= 0 && routeEnd > routeStart ? proxy.slice(routeStart, routeEnd) : '';
ok(route.length > 1200, 'the spelling repair route body is present');
ok(route.includes('confirm === "FIX-SUBJECT-CASE"'), 'the repair refuses to write without its confirm token');
ok(route.includes('Dry run: nothing written. Call again with confirm:"FIX-SUBJECT-CASE"'), 'the repair previews the plan before anything is written');
ok(route.includes('String(d.status || "") === "removed"'), 'removed questions are skipped so the publish preview stays clean');
ok(route.includes('const titleCase'), 'a lone all-caps group takes its Title Case form');
ok(route.includes('(b[1] - a[1])'), 'the majority spelling becomes the canonical one');
ok(route.includes('batch.update(p.ref, { subject: p.to, updatedAt: now, editedByUid: "fo-batch-1040" })'), 'the repair rewrites only the subject field');
ok(!route.includes('subjectKey:'), 'subjectKey and paths stay untouched, the key is already correct');
ok(route.includes('slice(i, i + 400)'), 'the writes go out in batches of 400');
ok(route.includes('readCacheDrop("qb:")'), 'the question-bank cache drops after the writes');

// 2. The review screen always shows the total score.
const cbt = read('src/components/student-portal/tabs/CbtTab.tsx');
ok(cbt.includes('const [reviewResult, setReviewResult] = useState<StudentResult | null>(null);'), 'the stored result the review reads is held');
ok(cbt.includes('const reviewScore = useMemo('), 'the review score is derived once per render');
ok(cbt.includes('if (!selectedExam || !isReviewMode) return null;'), 'the score only answers on the review screen');
ok(cbt.includes('finalResult && finalResult.total > 0'), 'a just-computed result wins first');
ok(cbt.includes("stored.scores.find((s) => s.subject === 'MCQ')"), 'the stored result feeds the score and the split');
ok(cbt.includes('if (userAnswers[idx] === q.correctAnswer) mcqScore += perQ;'), 'a fresh recount covers results stored before the scores array');
ok(cbt.includes('{reviewScore && ('), 'the score row renders only when a score is computable');
ok(cbt.includes('/ {reviewScore.total} Total Marks</span>'), 'the review score reads like the results screen');
ok(cbt.includes('Correct answers are highlighted in green'), 'the review hint keeps its place above the score');
ok(cbt.includes('setReviewResult(res);'), 'the archive review loads the stored result');
ok(cbt.includes('setReviewResult(directReviewResult);'), 'the analytics handoff feeds its result to the score');
ok(cbt.includes('setReviewResult(null);'), 'a fresh attempt clears the stored result');

console.log(`batch1040: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

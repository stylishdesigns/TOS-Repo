// BATCH 982: two things the user hit after finishing a mock on preview-9.
// (1) Reviewing answers said "the mock ID looks wrong": the result route's
// id gate still demanded the bare mock-<date> shape and rejected the
// programme-suffixed ids (mock-<date>-<examKey>) the whole mock stack has
// used since batch 926. (2) The settings say attempts for the JAMB mock is
// three, yet no retake button exists: retakes never existed. Batch 982 adds
// them, governed by the programme's "Attempts per day" setting, and every
// retake stays practice, never a record: no tally bump, no board entry, no
// rank, no cycle linkage, no first-attempt count.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const routes = read('src/server/studentMockRoutes.ts');
const release = read('src/server/mockRelease.ts');
const tm = read('src/components/student-portal/tabs/StudentMockTab.tsx');

// ---- 1. the review id gate accepts the programme-suffixed id ----
ok(routes.includes("/^mock-\\d{4}-\\d{2}-\\d{2}(-[a-z0-9_]+)?$/"), 'the result route accepts mock-<date>-<examKey>');
ok(!routes.includes("if (!/^mock-\\d{4}-\\d{2}-\\d{2}$/.test(mockId)) throw httpError(400, 'That mock id looks wrong.');"),
  'the old bare-date-only gate on the result route is gone');

// ---- 2. retake plumbing: ids, loaders, allowance ----
ok(routes.includes('function attemptsAllowedOf(mock: any, settings: MockSettings): number'), 'attemptsAllowedOf reads the frozen schedule first');
ok(routes.includes('Number.isInteger(cur) && cur >= 1 && cur <= 10 ? cur : 1'), 'a mock frozen without the setting answers to the programme’s current value');
ok(routes.includes('function attemptDocId(mockId: string, uid: string, attemptNo: number): string {'), 'attempt doc ids follow the attempt number');
ok(routes.includes("return attemptNo > 1 ? `${mockId}__${uid}__r${attemptNo}` : `${mockId}__${uid}`;"), 'retakes live on __r<attemptNo> documents');
ok(routes.includes('async function loadStudentAttempts(mockId: string, uid: string, allowed: number) {'), 'the attempt loader exists');
ok(routes.includes("if (!first.exists) return [];"), 'a student with no record attempt pays one read, not one per allowed attempt');

// ---- 3. the start route opens retakes on a genuine ask only ----
ok(routes.includes("const bodyRetake = (req.body as any)?.retake === true;"), 'the start route reads the retake ask');
ok(routes.includes("if (!bodyRetake) throw httpError(409, 'You have already submitted this mock.');"), 'a plain start after submitting still refuses');
ok(routes.includes("'That was attempt ${submittedCount} of ${allowed}. You have used every attempt for this mock.'") || routes.includes('That was attempt ${submittedCount} of ${allowed}. You have used every attempt for this mock.'), 'the all-attempts-used message names the count');
ok(routes.includes('...(isRetake ? { retake: true, attemptNo } : {}),'), 'a retake attempt names itself on its document');
ok(routes.includes('groupId: multiDay && !isRetake ? String(mock.id || mockId) : null,'), 'a retake carries no cycle linkage');
ok(routes.includes('const link = mintPaperLink(mockId, ctx.caller.uid, attemptNo);'), 'the retake’s paper link names its attempt');
ok(routes.includes("attemptNo: Number(attemptData.attemptNo || 1),"), 'the start response carries the attempt number and id');
ok(routes.includes('id: attemptDocId(mockId, ctx.caller.uid, attemptNo),'), 'the start response names the attempt document');

// ---- 4. saves and submits land on the right attempt ----
ok((routes.match(/openTodayAttempt\(ctx\.caller\.uid, today, \(req\.body as any\)\?\.mockId, \(req\.body as any\)\?\.attemptId\)/g) || []).length === 2, 'save and submit resolve the named attempt');
ok((routes.match(/attemptDocId\(live\.mockId, ctx\.caller\.uid, live\.attemptNo\)/g) || []).length === 2, 'save and submit build the attempt doc by its number');
ok(routes.includes('function verifyPaperLink(token: string): { mockId: string; uid: string; exp: number; attemptNo: number } {'), 'the paper link verifies a retake part');
ok(routes.includes("(parts.length !== 3 && parts.length !== 4) || !Number.isFinite(exp)"), 'three parts is the record, four names a retake');
ok(routes.includes("const attemptDoc = parsed.attemptNo > 1 ? `${parsed.mockId}__${ctx.caller.uid}__r${parsed.attemptNo}` : `${parsed.mockId}__${ctx.caller.uid}`;"), 'the paper route opens the retake’s own document');

// ---- 5. a retake is practice, never a record ----
ok(routes.includes('if (!receipt.already && !receipt.retake) {\n        await bumpMockTally(mockId, receipt.scoreCorrect, receipt.tallyShards);'), 'the tally only counts the record attempt');
ok(routes.includes('retake: Boolean(attempt.retake),'), 'the submit receipt says whether the attempt is a retake');
ok(routes.includes("...(Boolean(attempt.retake) && submitSched.resultsMode === 'unfixed' ? { releasesAt: submittedAt } : {}),"), 'an unfixed programme’s retake opens its own result at once');
ok(routes.includes('if (!receipt.already && receipt.retake) {'), 'the retake submit branch exists');
ok(routes.includes("markMockEssayAttempt(mockId, ctx.caller.uid, attemptDocId(mockId, ctx.caller.uid, live.attemptNo))"), 'a retake’s essays mark on its own document');
ok(routes.includes('async function markMockEssayAttempt(mockId: string, uid: string, attemptDocIdIn?: string)'), 'the essay marker takes the attempt document');
ok(release.includes("if ((d.data() as any).retake === true) return false;"), 'the release sweep never auto-submits an open retake');
ok(release.includes(".filter((d) => String(d.status || '') === 'submitted' && d.retake !== true)"), 'the release board rows skip retakes');
ok(release.includes("if ((d.data() as any).retake === true) continue;"), 'the release sweep writes no rank on a retake');
ok(routes.includes("// Batch 982: a retake is practice, never a record.") && routes.includes('.filter((r) => r.a.retake !== true)'), 'the essay sweep skips retakes');

// ---- 6. the day card carries the attempt accounting ----
ok(routes.includes('attemptRows = await loadStudentAttempts(String(todayMock.id), ctx.caller.uid, attemptsAllowedOf(todayMock, settings));'), 'the status route loads the day’s attempts');
ok(routes.includes('attempts: { used: attemptsUsed, allowed: attemptsAllowed, canRetake },'), 'the status response carries the attempt accounting');
ok(routes.includes('canRetake = Boolean('), 'canRetake is computed server-side');
ok(routes.includes('&& attemptsUsed < attemptsAllowed'), 'canRetake stops at the allowed count');
ok(routes.includes('&& now + durationMs <= windowEnd,'), 'a retake needs a full attempt to still fit the window');
ok(routes.includes('attemptNo: Number(attempt.attemptNo || 1),'), 'the today card’s attempt names its number');
ok(routes.includes('if (recordAttempt && recordAttempt.groupId) {'), 'cycle totals keep reading the record attempt');

// ---- 7. a retake reviews its own answers ----
ok(routes.includes('const attemptNo = Math.max(1, Math.min(10, Math.floor(Number(req.query.attempt) || 1)));'), 'the result route takes the attempt number');
ok(routes.includes("const attemptDoc = attemptNo > 1 ? `${mockId}__${ctx.caller.uid}__r${attemptNo}` : `${mockId}__${ctx.caller.uid}`;"), 'the result route opens the asked attempt');
ok(routes.includes('if (!boardSnap.exists && !(attemptNo > 1 && attemptReleased(attempt, Date.now()))) {'), 'a retake’s review opens on its release stamp; the record keeps the board gate');
ok(routes.includes('        attemptNo,\n        date: mockIdDateOf(mockId),'), 'the result response names the attempt number');
ok(routes.includes('attemptNo: Number(a.attemptNo || 1),'), 'history rows carry the attempt number');

// ---- 8. the phone: the retake button and the retake review ----
ok(tm.includes('const start = async (picked?: string[], mode?: string, retake = false) => {'), 'start carries the retake flag');
ok(tm.includes('if (retake) body.retake = true;'), 'the retake ask rides the start body');
ok(tm.includes("onClick={() => start(undefined, mockMode || undefined, true)}"), 'the submitted card offers the retake');
ok(tm.includes('Retake (attempt ${Number(status.attempts?.used || 1) + 1} of ${Number(status.attempts?.allowed || 1)})'), 'the button names the attempt it would open');
ok(tm.includes('const [reviewId, setReviewId] = useState<{ mockId: string; attemptNo: number } | null>(null);'), 'the review state names the attempt');
ok(tm.includes('const openReview = (mockId: string, attemptNo = 1) => setReviewId({ mockId, attemptNo });'), 'openReview takes the attempt number');
ok(tm.includes("openReview(String(status.mock?.id || ''), Number(status.attempt?.attemptNo || 1))"), 'the today card reviews the active attempt');
ok(tm.includes("openReview(String(r.mockId || ''), Number((r as any).attemptNo || 1))"), 'the Past tab reviews the row’s own attempt');
ok(tm.includes('const ReviewScreen: React.FC<{ mockId: string; attemptNo?: number; onBack: () => void }>'), 'the review screen takes the attempt number');
ok((tm.match(/&attempt=\$\{attemptNo\}/g) || []).length === 2, 'the review fetch carries the attempt parameter');
ok(tm.includes('` · Retake ${Number(data.attemptNo)}`'), 'the review header names the retake');
ok(tm.includes("attemptId: String(attempt.id)"), 'exam saves and submits name the attempt');

// ---- 9. the weekly and monthly boards stay first-attempt only ----
ok(routes.includes('if (a.retake === true) continue; // Batch 982: a retake is practice, never a record.'), 'the window board skips retakes');

// ---- chain guard: no batch number beyond this one in the ahead-guards ----
ok(!routes.includes('no batch number beyond 984'), 'the server carries no ahead-guard');

if (fails.length) {
  console.error(`batch982: ${pass} checks passed, ${fails.length} failed`);
  for (const f of fails) console.error(`  FAIL: ${f}`);
  process.exit(1);
}
console.log(`batch982: ${pass} checks passed`);

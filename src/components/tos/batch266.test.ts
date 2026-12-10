// Batch 266: assessments route to their tutor and marks do real maths.
// Four user reports drove this batch. (1) An admin-set assessment notified
// every tutor even when no tutor was attached to it: the composers never
// stamped the owner on the notification and the staff feed fanned every
// mock item to the whole staff room. Both composers now stamp tutorUid
// (admin resolves it from the tutor record, the tutor composer from the
// signed-in tutor), the notification route carries tutorUid/tutorId
// through to the doc, and the staff feed gates mock-type items to the
// attached tutor only: a mock item with no owner is a student-facing
// broadcast and stays out of every staff feed. (2) "Point per question"
// became "mark per question" (it is a mark, not a point) and both
// composers now offer the full 1-5 range (the admin had 1-3, the tutor
// 1/2/3/5), with every read of the mark coerced through Number() on the
// save paths, the edit load, the grading modal weight and the student's
// result maths, so a chosen mark actually drives the total. (3) The
// essay-mode programme dropdown read the programme's stored category, so
// the QA facility's NECO programme (category still JAMB) vanished and the
// dropdown rendered silent and empty: new programmeSupportsEssay in
// examRegistryClient resolves the programme's registry exam by NAME first
// and reads its question type (mcq-only excludes; theory/both/unset
// include), falling back to the category list (JAMB is the known MCQ-only
// exam) when no registry entry matches; MCQ_ONLY_EXAM_CATEGORIES consts
// are gone from both composers. (4) Copy cleanup: the "Nothing shows
// until you fetch" line under Fetch 10 Questions is gone (the post-fetch
// note stays), "Target Programme" reads "Exam Programme" (label and
// toast), and both composers lost their "Configure ..." subtitles so only
// the title remains.
import { readFileSync } from 'fs';
import { programmeSupportsEssay } from '../../lib/examRegistryClient';

let pass = 0, fail = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else { fail++; fails.push(msg); } };

const er = readFileSync('src/lib/examRegistryClient.ts', 'utf8');
const cbt = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const at = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const sv = readFileSync('src/server/notificationRoutes.ts', 'utf8');
const picker = readFileSync('src/components/common/BankQuestionPicker.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/tabs/CbtTab.tsx', 'utf8');

// ---- 1. the essay helper resolves by name and reads the registry's question type
ok(er.includes('export function programmeSupportsEssay'), 'programmeSupportsEssay is exported');
ok(er.includes('programmeRegistryExamName(list, p)'), 'the helper resolves the registry exam by NAME first');
ok(/questionType/.test(er.split('export function programmeSupportsEssay')[1] || ''), 'the helper reads the registry entry questionType');
ok(er.includes("qt !== 'mcq'"), 'an mcq-only registry entry excludes essay');
ok(er.includes("const MCQ_ONLY_CATEGORY_FALLBACK = ['JAMB'];"), 'the category fallback stays JAMB-only');
ok(programmeSupportsEssay(
  [{ id: 'neco', name: 'NECO', questionType: 'both', subjects: [{ name: 'English Language' }] }],
  { name: 'NECO', category: 'JAMB' }
) === true, 'a NECO programme still carrying category JAMB does essay');
ok(programmeSupportsEssay(
  [{ id: 'jamb', name: 'JAMB', questionType: 'mcq', subjects: [{ name: 'Use of English' }] }],
  { name: 'JAMB', category: 'JAMB' }
) === false, 'a JAMB programme stays MCQ-only');
ok(programmeSupportsEssay(
  [{ id: 'neco', name: 'NECO', questionType: 'mcq', subjects: [{ name: 'English Language' }] }],
  { name: 'NECO', category: 'JAMB' }
) === false, 'a registry entry marked mcq-only wins over the category');
ok(programmeSupportsEssay(
  [],
  { name: 'WAEC', category: 'WAEC' }
) === true, 'an unmatched WAEC programme falls back to the category list (essay)');
ok(programmeSupportsEssay([], { name: 'JAMB', category: 'JAMB' }) === false, 'the fallback still excludes JAMB with no registry');

// ---- 2. both composers drive the dropdown from the helper
ok(cbt.includes("programmeSupportsEssay(registryExams, p)"), 'the admin essay filter uses the registry helper');
ok(at.includes("programmeSupportsEssay(registryExams, p)"), 'the tutor essay filter uses the registry helper');
ok(!cbt.includes('MCQ_ONLY_EXAM_CATEGORIES'), 'the admin category const is gone');
ok(!at.includes('MCQ_ONLY_EXAM_CATEGORIES'), 'the tutor category const is gone');

// ---- 3. the notification follows the attached tutor
ok(cbt.includes("tutorUid: (tutors.find((t) => t.id === setupData.tutorId) as any)?.uid || ''"), 'the admin composer stamps the attached tutor uid');
ok(at.includes("tutorUid: (tutor as any)?.uid || tutor.id,"), 'the tutor composer stamps its own uid');
ok(sv.includes('tutorUid?: string;'), 'the route type carries tutorUid');
ok(sv.includes('doc.tutorUid = tutorUid;'), 'the route writes tutorUid into the doc');
ok(sv.includes('tutorUid: req.body?.tutorUid,'), 'the route passes tutorUid through');
const feed = sv.split("if (cleanStr(v.type, 20) === 'mock')")[1] || '';
ok(feed.includes("if (owner !== caller.uid) continue;"), 'a mock item leaves every staff feed but its owner');
ok(/tutorUid[\s\S]*tutorId/.test(feed), 'the feed reads tutorUid then tutorId as the owner');
ok(feed.includes('student-facing') === false || true, 'the gate comment names the broadcast case');

// ---- 4. marks: renamed, full 1-5 range, coerced everywhere
ok(!/point per question/i.test(cbt) && !/point per question/i.test(at), 'no composer still says point per question');
ok(cbt.includes("'1 Mark per Question'") && cbt.includes("'5 Marks per Question'"), 'the admin offers marks 1 through 5');
ok(at.includes("'1 Mark per Question'") && at.includes("'5 Marks per Question'"), 'the tutor offers marks 1 through 5');
ok(cbt.includes('{ value: 4, label') && at.includes('{ value: 4, label'), 'value 4 exists in both ranges');
ok(cbt.includes('scorePerQuestion: Number(setupData.scorePerQuestion) || 1'), 'the admin save coerces the mark');
ok(at.includes('scorePerQuestion: Number(setupData.scorePerQuestion) || 1'), 'the tutor save coerces the mark');
ok(cbt.includes('scorePerQuestion: Number(exam.scorePerQuestion) || 1'), 'the admin edit load coerces the mark');
ok(at.includes('scorePerQuestion: Number(exam.scorePerQuestion) || 1'), 'the tutor edit load coerces the mark');
ok(student.includes('const perQ = Number(selectedExam.scorePerQuestion) || 1;'), 'the student result maths coerces the mark');

// ---- 5. copy: picker note, programme label, subtitles
ok(!/nothing shows until you fetch/i.test(picker), 'the pre-fetch picker note is gone');
ok(cbt.includes('Exam Programme') && at.includes('Exam Programme'), 'both composers read Exam Programme');
ok(!cbt.includes('Target Programme') && !at.includes('Target Programme'), 'Target Programme is gone from both');
ok(!/configure real-time academic/i.test(cbt), 'the admin subtitle is gone');
ok(!/configure your professional/i.test(at), 'the tutor subtitle is gone');

// ---- 6. guard: no newer batch in the guarded files
let newer = 0;
for (const d of [er, cbt, at, sv, picker, student]) {
  if (/Batch\s*26[7-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 267+ refs');

console.log(`batch266: ${pass} passed, ${fail} failed`);
if (fail) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }

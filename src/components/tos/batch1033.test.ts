// Batch 1033: three practice-screen fixes, all on the student's own asks.
// (1) The "Missing a subject? Finish your picks in Academic details" nudge
//     is gone: subject minimums are mandatory now, so a saved combination
//     can never be short of subjects and the nudge could never apply.
// (2) The MCQ/Essay chips batch 1032 put above the topic search are gone:
//     the kind is chosen in a pop-up that opens the moment a topic is
//     tapped, and a topic carrying only one kind goes straight to it.
// (3) Essay part and sub-part texts render through the practice caret
//     renderer, so "x^2" reads as x-squared in the answer-entry cards the
//     way it already does in the question card.
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const chainState = read('src/components/tos/chainState.test.ts');
ok(chainState.includes('const NEWEST = 1048;'), 'the horizon stands at 1034');
ok(!Array.from({ length: 20 }, (_, i) => 1049 + i).some((n) => {
  try { readFileSync(join(process.cwd(), `src/components/tos/batch${n}.test.ts`)); return true; } catch { return false; }
}), 'no batch number beyond 1041 exists yet');

const sp = read('src/components/student-portal/tabs/StudentPractice.tsx');
const eq = read('src/components/common/EssayQuestion.tsx');

// 1. The missing-subject nudge is gone, its link gone with it.
ok(!sp.includes('Missing a subject? Finish your picks in Academic details'), 'the missing-subject nudge is gone');
ok((sp.match(/openProfileSubjects/g) || []).length === 2, 'the nudge link is gone; the empty-state button stays');

// 2. The MCQ/Essay pop-up: tap a topic, then pick the kind.
ok(!sp.includes("[['mcq', 'MCQ'], ['essay', 'Essay']]"), 'the static chips are gone');
ok(sp.includes('const [kindPick, setKindPick] = useState<string | null>(null);'), 'the kind pick holds the pending topic');
ok(sp.includes('const pickTopic = (t: string) => {'), 'the topic tap routes through pickTopic');
ok(sp.includes('if (!counts || (counts.mcq > 0 && counts.essay > 0)) { setKindPick(t); return; }'), 'a topic carrying both kinds opens the pop-up');
ok(sp.includes("setQKind(counts.essay > 0 ? 'essay' : 'mcq');"), 'a single-kind topic goes straight to its kind');
ok(sp.includes("onClick={() => pickTopic('all')}"), 'All topics taps through pickTopic too');
ok(sp.includes('onClick={() => pickTopic(t)}'), 'every topic tap routes through pickTopic');
ok(sp.includes('offersBothKinds && subjectPoolKinds.essays > 0 && subjectPoolKinds.mcqs > 0'), 'the pop-up opens only where the pool carries both kinds');
ok(sp.includes('<h3 className="text-lg font-black text-slate-900 tracking-tight">MCQ or Essay?</h3>'), 'the pop-up asks MCQ or Essay');
ok(sp.includes("How do you want to practise {kindPick === 'all' ? 'all topics' : kindPick}?"), 'the pop-up names the topic');
ok(sp.includes("onClick={() => chooseKind('mcq')}") && sp.includes("onClick={() => chooseKind('essay')}"), 'the pop-up offers both kinds');
ok(sp.includes('setQKind(kind);\n    setTopic(kindPick);'), 'the pick carries the topic into the ready step');
ok(sp.includes('setKindPick(null);\n    setStep(4);'), 'the pick closes the pop-up and moves on');
const tcStart = sp.indexOf('const topicChoices = useMemo');
const tcEnd = sp.indexOf('}, [questions, subject, pipeline]);', tcStart);
ok(tcStart !== -1 && tcEnd !== -1 && !sp.slice(tcStart, tcEnd).includes('qKind'), 'the topic list no longer follows a kind pick');
ok(sp.includes('const topicKindCounts = useMemo'), 'per-topic kind counts feed the pop-up gate');

// 3. Essay part texts read like the question card.
ok(eq.includes("import { MathText as SupMathText } from '../../components/student-portal/tabs/MathText';"), 'essay parts render through the practice caret renderer');
ok(eq.includes('const EssayPartText'), 'the part text helper exists');
ok(eq.includes('ESSAY_LATEX_RE'), 'LaTeX questions keep the KaTeX renderer');
ok(eq.includes('<EssayPartText text={pQuestion}'), 'the part text renders with caret superscripts');
ok(eq.includes('<EssayPartText text={sQuestion}'), 'the sub-part text renders with caret superscripts');
ok(!/<MathText text=\{pQuestion\}/.test(eq) && !/<MathText text=\{sQuestion\}/.test(eq), 'no part text renders raw anymore');

console.log(`batch1033: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) process.exit(1);

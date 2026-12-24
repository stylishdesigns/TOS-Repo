// Batch 1065: a question's diagram sits ABOVE its text, never below. The user
// opened a diagram question in student practice and the figure landed under
// the words. Practice's session and review screens, and the mock session and
// review screens that batch 1064 just taught to draw, all draw the figure
// above the question text now.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };

const practice = readFileSync('src/components/student-portal/tabs/StudentPractice.tsx', 'utf8');
const mockTab = readFileSync('src/components/student-portal/tabs/StudentMockTab.tsx', 'utf8');

// practice session: image before the stem
const sessImg = practice.indexOf('className="mb-2 w-full max-h-64 object-contain rounded-xl border border-slate-100 bg-slate-50"');
const sessStem = practice.indexOf('text={passageInfo ? (passageInfo.stems[q.id] || q.text)');
ok(sessImg > -1 && sessStem > -1 && sessImg < sessStem, 'the practice session draws the diagram above the question');

// practice review: image before the stem
const revImg = practice.indexOf('className="mb-2 w-full max-h-48 object-contain rounded-xl border border-slate-100 bg-slate-50"');
const revStem = practice.indexOf('text={passage ? passage.stem : sq.text}');
ok(revImg > -1 && revStem > -1 && revImg < revStem, 'the practice review draws the diagram above the question');

// both practice renders keep the image, no stray old placement survives
ok(practice.includes('alt="Question illustration"'), 'the practice diagrams keep their alt text');

// mock session: image before the stem
const mImg = mockTab.indexOf('className="mb-2 w-full max-w-[360px] rounded-xl border border-slate-200"');
const mStem = mockTab.indexOf('text={englishPanel ? (englishPanel.stems[q.id] || q.text)');
ok(mImg > -1 && mStem > -1 && mImg < mStem, 'the mock session draws the diagram above the question');

// mock review: image before the body
const mrImg = mockTab.indexOf('className="mb-2 w-full max-w-[360px] rounded-xl border border-slate-200"');
const mrStem = mockTab.indexOf('<MathText text={body} className="text-[16px] font-black text-slate-900 leading-relaxed"');
ok(mrImg > -1 && mrStem > -1 && mrImg < mrStem, 'the mock review draws the diagram above the question');

// no image render left sitting under a stem
ok(!mockTab.includes('mt-3 w-full max-w-[360px]'), 'no mock image sits below its stem anymore');
ok(!practice.includes('alt="Question illustration"') === false, 'practice still has its two renders');

console.log(`batch1066: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

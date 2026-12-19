// BATCH 984: three things the user hit checking a student's mock result.
// (1) The result review collated against every subject on the day's paper
// (1,020 questions) instead of the ~180 the student actually sat: the result
// route now scopes the review to the attempt's selectedSubjects, the same
// list the mock itself served, and an older attempt without the list keeps
// the whole paper. (2) In the Use of English review every question in a
// passage family re-embedded the passage: the review now shows the passage
// only on the family's first question (comprehension or cloze) and the rest
// read their own stem with a pointer back up to it. (3) The result, the
// leaderboard and the mock's day view loaded behind blank grey blocks: each
// now loads behind a skeleton shaped like the thing it is becoming.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const routes = read('src/server/studentMockRoutes.ts');
const tab = read('src/components/student-portal/tabs/StudentMockTab.tsx');

// ---- 1. the result reviews only the subjects the student sat ----
ok(routes.includes('the result reviews the paper the student sat, not the'), 'the scoping rule is written where the questions are read');
ok(routes.includes('const paperQuestions = ((paperSnap.data() as any)?.questions || []) as any[];'), 'the paper is read into paperQuestions first');
ok(routes.includes('const selNorm = new Set('), 'the attempt subjects are normalised into a set');
ok(routes.includes('.map((s) => normSubject(String(s ?? \'\')))'), 'each selected subject rides normSubject');
ok(routes.includes('selNorm.size > 0'), 'the scope only applies when the attempt carries subjects');
ok(routes.includes('paperQuestions.filter((q) => selNorm.has(normSubject(String(q.subject || \'\'))))'), 'the review questions are filtered to the selected subjects');
ok(routes.includes(': paperQuestions;'), 'an older attempt without the list keeps the whole paper');

// ---- 2. a passage shows once in the review ----
ok(tab.includes('a passage shows once per family'), 'the passage-once rule is written where the review rows build');
ok(tab.includes("for (const r of data.review as Json[]) {"), 'the grouping walks the whole review list');
ok(tab.includes('const key = passageKeyOf(r as { subject?: unknown; topic?: unknown; year?: unknown });'), 'passage families key through passageKeyOf');
ok(tab.includes('const split = splitPassageGroup(sorted as { id?: unknown; text?: unknown }[]);'), 'the family splits into passage and stems');
ok(tab.includes('out.set(key, { firstN: Number(sorted[0].n), stems: split.stems });'), 'the family\u2019s first question and stems ride the map');
ok(tab.includes('const stem = fam && fam.firstN !== Number(r.n) ? (fam.stems[String(r.id)] || null) : null;'), 'later family questions read their own stem');
ok(tab.includes('Passage on Question {fam.firstN} · scroll up to re-read it'), 'the later questions point back up to the passage');
ok(tab.includes('<MathText text={stem || r.text} className="text-[16px] font-black text-slate-900 leading-relaxed" />'), 'the row renders the stem when split, the full text when first');

// ---- 3. the loaders are shaped like what they become ----
ok(tab.includes('the result loads behind a shaped skeleton'), 'the result skeleton is written where the review loads');
ok(tab.includes('bg-orange-600 text-white px-4 pt-3 pb-6 rounded-b-3xl'), 'the result skeleton shows the orange header');
ok(tab.includes('the board loads behind rows shaped like its entries'), 'the leaderboard skeleton is written where the board loads');
ok(tab.includes('<div className="w-10 h-10 rounded-full bg-slate-200/70" />'), 'the leaderboard skeleton carries the avatar circles');
ok(tab.includes('the day view loads behind its own shape'), 'the day-view skeleton is written where the day loads');
ok(tab.includes('<div className="h-14 w-full rounded-2xl bg-slate-200/70" />'), 'the day-view skeleton carries the CTA card block');
ok(!tab.includes('h-32 rounded-3xl bg-slate-200/60'), 'the result\u2019s old blank block is gone');
ok(!tab.includes('h-40 rounded-3xl bg-slate-200/60'), 'the day view\u2019s old blank blocks are gone');
ok(!tab.includes('h-60 rounded-3xl bg-slate-200/60'), 'the leaderboard\u2019s old blank block is gone');

// ---- 4. the chain rides the new horizon ----
ok(read('src/components/tos/chainState.test.ts').includes('const NEWEST = 984;'), 'the chain horizon records batch 984');
ok(!existsSync(join(process.cwd(), 'src/components/tos/batch985.test.ts')), 'no batch number beyond 984 exists yet');
ok(read('src/components/tos/batch983.test.ts').includes('batch984 is the newest chain file'), 'the previous batch rides the new horizon');

console.log(`batch984: ${pass} checks passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) process.exit(1);

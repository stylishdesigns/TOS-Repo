// Batch 960: the all-topics mix at the cutoff and above carries each passage
// family exactly once: one comprehension passage (its questions), one cloze
// passage (its questions), one reading-text stretch capped at ten, and the
// rest of the length fills from the non-passage topics. No family ever
// repeats inside one session, every passage rides whole and contiguous, and
// the length selector bounds by what the rule can fill. The year and the
// difficulty always fall back to All years and Any difficulty once a session
// ends, and they never restore from the last setup.
import { readFileSync, existsSync } from 'fs';
import { allTopicsMix, allTopicsServeMax } from '../../lib/qbPassages.ts';

const pass: string[] = [];
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass.push(label); else fails.push(label); };
const read = (f: string) => readFileSync(f, 'utf8');

interface Row { id: string; subject: string; topic: string; text: string; examType: string; year: string; }
const row = (id: string, topic: string, year: string): Row => ({
  id, subject: 'Use of English', topic, text: `stem-${id}`, examType: 'jamb', year,
});
const pool: Row[] = [];
for (let y = 0; y < 2; y += 1) for (let n = 1; n <= 5; n += 1) pool.push(row(`c${y}-${n}`, 'Comprehension', String(2007 + y)));
for (let y = 0; y < 2; y += 1) for (let n = 1; n <= 10; n += 1) pool.push(row(`k${y}-${n}`, 'Cloze Passage', String(2007 + y)));
for (let n = 1; n <= 25; n += 1) pool.push(row(`r${n}`, 'Reading Text', ''));
for (let n = 1; n <= 60; n += 1) pool.push(row(`s${n}`, 'Antonyms', String(2007 + (n % 20))));

const famOf = (r: Row): string => {
  const t = r.topic.toLowerCase();
  if (t === 'comprehension') return 'comp';
  if (t === 'cloze passage') return 'cloze';
  if (t === 'reading text') return 'read';
  return 'slim';
};
const counts = (list: Row[]): Record<string, number> => {
  const c: Record<string, number> = { comp: 0, cloze: 0, read: 0, slim: 0 };
  list.forEach((r) => { c[famOf(r)] += 1; });
  return c;
};
const contiguous = (list: Row[], fam: string): boolean => {
  const idxs = list.map((r, i) => (famOf(r) === fam ? i : -1)).filter((i) => i >= 0);
  return idxs.length === 0 || idxs[idxs.length - 1] - idxs[0] + 1 === idxs.length;
};

for (let trial = 0; trial < 25; trial += 1) {
  const picked = allTopicsMix<Row>(pool, 40);
  const c = counts(picked);
  ok(picked.length === 40, 'a 40 pick serves 40');
  ok(c.comp === 5 && c.cloze === 10 && c.read === 10 && c.slim === 15, 'one passage per family, once: 5 + 10 + 10 + 15');
  ok(new Set(picked.map((r) => r.id)).size === picked.length, 'no question repeats inside the session');
  ok(contiguous(picked, 'comp') && contiguous(picked, 'cloze') && contiguous(picked, 'read'), 'every passage block rides whole and contiguous');
  if (fails.length) break;
}

const big = allTopicsMix<Row>(pool, 200);
ok(big.length === 85, 'the largest all-topics session is one of each plus every sentence question');
ok(new Set(big.map((r) => r.id)).size === big.length, 'the largest session never repeats either');
ok(counts(big).read === 10, 'the reading text still caps at ten');

ok(allTopicsServeMax<Row>(pool) === 85, 'the dropdown bound matches the largest servable session');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes('allTopicsMix<BankQuestion>(poolAll, requested'), 'the 40+ draw rides the once-each mix');
ok(practice.includes("topic === 'all' ? allTopicsServeMax(filtered as BankQuestion[]) : filtered.length"), 'the length dropdown bounds by the once-each rule');
ok(practice.includes('requested >= ALL_TOPICS_PASSAGE_MIN'), 'the below-cutoff branch still keeps passages out');
const fi = practice.indexOf('const finishSession = () => {');
const finSeg = fi >= 0 ? practice.slice(fi, fi + 600) : '';
ok(finSeg.includes("setYear('all')") && finSeg.includes("setDifficulty('all')"), 'a finished session resets the year and difficulty');
const qi = practice.indexOf('const quickStart = () => {');
const qSeg = qi >= 0 ? practice.slice(qi, qi + 700) : '';
ok(qSeg.includes("setYear('all')") && !qSeg.includes('lastSetup.year'), 'quick start never restores the year');
ok(!practice.includes('if (last.year) setYear(last.year);'), 'the mount prefill never restores the year');
ok(!practice.includes('if (last.difficulty) setDifficulty(last.difficulty);'), 'the mount prefill never restores the difficulty');

const chain = read('src/components/tos/chainState.test.ts');
ok(chain.includes('const NEWEST = 1049;'), 'the horizon stands at 963');
ok(read('src/components/tos/batch958.test.ts').includes("'NEWEST = 1049'"), 'batch 958 rides the new horizon');
ok(read('src/components/tos/batch959.test.ts').includes("'const NEWEST = 1049;'"), 'batch 959 rides the new horizon');
ok(existsSync('src/components/tos/batch960.test.ts') && !existsSync('src/components/tos/batch964.test.ts'), 'batch960 is the newest chain file');

console.log(`batch960: ${pass.length} passed${fails.length ? `, ${fails.length} failed: ${fails.join('; ')}` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

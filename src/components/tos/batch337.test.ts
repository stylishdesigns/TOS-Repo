// Batch 337: the reading-text draw. The approved reading text is one shared
// pool of 154 questions and no activity ever serves the whole topic at once:
// student practice, the daily mocks and the admin/tutor assessment picker
// each draw a random 10 per activity, the user's ruling of Wed 16 Dec 2026.
// Mocks already take 10 through the daily generator's ENGLISH_WANTS, so this
// batch lands the shared helper, the assessment picker's cap inside
// bankLoader and the practice cap inside StudentPractice, and holds the
// mocks' 10 in place.
import { readFileSync } from 'fs';
import { join } from 'path';
import { drawReadingText, isReadingTextTopic, isUseOfEnglishSubject, READING_TEXT_DRAW } from '../../lib/qbReadingDraw';

const root = join(import.meta.dirname, '..', '..', '..');

let pass = 0; const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (f: string) => readFileSync(join(root, f), 'utf8');

// 1. The shared helper: one draw, ten questions, nothing more.
ok(READING_TEXT_DRAW === 10, 'the draw is ten questions');
ok(isUseOfEnglishSubject('Use of English'), 'the subject name is Use of English');
ok(isUseOfEnglishSubject('  use of english  '), 'the subject check trims and ignores case');
ok(!isUseOfEnglishSubject('English Language'), 'English Language (WAEC/NECO) is not the subject');
ok(!isUseOfEnglishSubject(undefined), 'a missing subject is never the subject');
ok(isReadingTextTopic('Reading Text'), 'the topic check matches Reading Text');
ok(isReadingTextTopic(' reading text '), 'the topic check trims and ignores case');
ok(!isReadingTextTopic('Cloze Passage'), 'cloze is not the reading text');
ok(!isReadingTextTopic('Reading Comprehension'), 'reading comprehension is not the topic');
ok(!isReadingTextTopic('The Life Changer'), 'a bucket keyword alone is not the topic');

const pool = Array.from({ length: 154 }, (_, i) => ({ id: `rt-${i + 1}` }));
const draw = drawReadingText(pool);
ok(draw.length === READING_TEXT_DRAW, 'a full pool draws exactly ten');
ok(new Set(draw.map((r) => r.id)).size === 10, 'the draw never repeats a question');
ok(draw.every((r) => pool.some((p) => p.id === r.id)), 'the draw takes only pool members');
ok(drawReadingText(pool.slice(0, 5)).length === 5, 'a short pool serves whole');
ok(drawReadingText([] as { id: string }[]).length === 0, 'an empty pool draws nothing');
ok(drawReadingText(pool, 3).length === 3, 'an override count is honoured');
const draws = Array.from({ length: 6 }, () => drawReadingText(pool).map((r) => r.id).join(','));
ok(new Set(draws).size > 1, 'every draw reshuffles, two activities never match on purpose');

// 2. The assessment picker (tutor and admin) reads through bankLoader and is
// capped there: a Use of English load keeps every other topic whole and
// replaces the reading text with one random 10.
const loader = read('src/lib/bankLoader.ts');
ok(loader.includes("from './qbReadingDraw'"), 'bankLoader reads the shared helper');
ok(loader.includes('isUseOfEnglishSubject(subject)'), 'the cap keys on the subject name, never position');
ok(loader.includes('isReadingTextTopic(row.topic)'), 'the cap finds the reading-text rows by topic');
ok(loader.includes('...drawReadingText(reading)'), 'the picker takes the draw, never the whole topic');
ok(loader.includes('if (reading.length > 10)'), 'a pool already inside the draw is left alone');
ok(loader.includes('Batch 337'), 'the cap carries its batch');

// 3. Student practice draws the same way: the reading-text topic is a random
// 10 per session, a mixed pool caps the topic at one block of 10, and the
// session length can never exceed the draw on that topic.
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes("from '../../../lib/qbReadingDraw'"), 'practice reads the shared helper');
ok(practice.includes("isReadingTextTopic(topic)"), 'practice keys the draw on the picked topic');
ok(practice.includes('subject === \'all\' || isUseOfEnglishSubject(subject)'), 'the mixed pool rides the same rule');
ok(practice.includes('picked = drawReadingText<BankQuestion>(filtered as BankQuestion[])'), 'the topic session is one random draw');
ok(practice.includes('[...others, ...drawReadingText(reading)]'), 'a mixed pool caps the topic at one block of 10');
ok(practice.includes('Math.min(READING_TEXT_DRAW, filtered.length)'), 'the length dropdown cannot offer more than the draw');
ok(practice.includes('if (readingTextActive && length !== String(READING_TEXT_DRAW))'), 'a longer remembered length snaps back to the draw');
ok(practice.includes('let picked: BankQuestion[];'), 'the draw path types the picked session');

// 4. The mocks already take ten per paper through the daily generator; that
// number stays.
const daily = read('src/lib/mockAutomationDaily.ts');
ok(daily.includes("{ key: 'readingText', want: 10 }"), 'the daily generator keeps its ten reading-text questions');

// 5. Chain guard.
ok(!read('src/components/student-portal/tabs/StudentPractice.tsx').includes('batch338'), 'no batch 338 yet');

console.log(`batch337: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch337: checks complete`);

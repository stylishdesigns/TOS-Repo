// Batch 334, piece 2: the daily generator. With JAMB automation on, one pass
// fills the next seven days with an all-subject mock each: every subject on
// the registry, questions drawn hard-only from the shared practice bank,
// never the easy ones and never a second bank. Use of English keeps its real
// anatomy — comprehension first, then the cloze passage, then the approved
// reading text, then lexis and structure (interpretation, antonyms,
// synonyms, sentence completion), then oral forms — with a passage's
// questions kept together and shuffles staying inside a section. Days rotate
// over the bank so neighbouring days share as few questions as the pool
// allows. The console's Run-now button and an hourly sweep both call the
// same pass, and the freeze itself stays the one path the schedule route
// already uses.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import {
  ENGLISH_WANTS, ENGLISH_TOTAL, ENGLISH_SECTION_ORDER, englishBucketOf,
  scaledEnglishWants, buildJambDailySubjects, rotateSlice, passageSlice,
  sectionSlice, assembleEnglishPaper, AUTOMATION_DAYS_AHEAD,
} from '../../lib/mockAutomationDaily';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };
const root = join(import.meta.dirname, '..', '..', '..');

// The 25-subject JAMB registry, the way the exam programme carries it.
const JAMB_SUBJECTS = [
  'Use of English', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Geography',
  'Agricultural Science', 'Economics', 'Government', 'Literature in English',
  'Christian Religious Studies', 'Islamic Religious Studies', 'History', 'Civic Education',
  'Commerce', 'Accounting', 'Marketing', 'Further Mathematics', 'Computer Studies',
  'French', 'Hausa', 'Igbo', 'Yoruba', 'Arabic', 'Music',
].map((name) => ({ name, departments: [] as string[] }));

// 1. The paper's anatomy: the eight sections sum to the Use of English count
// and ride in the real paper order, tail last.
ok(ENGLISH_TOTAL === 60, 'the Use of English anatomy sums to 60');
ok(ENGLISH_WANTS.reduce((n, w) => n + w.want, 0) === 60, 'the section wants sum to the anatomy total');
ok(JSON.stringify(ENGLISH_WANTS.map((w) => w.key)) === JSON.stringify(
  ['comprehension', 'cloze', 'readingText', 'interpretation', 'antonyms', 'synonyms', 'completion', 'oral'],
), 'the sections ride in the paper order');
ok(ENGLISH_SECTION_ORDER[ENGLISH_SECTION_ORDER.length - 1] === 'tail', 'unmatched topics ride the tail, last');

// 2. The settings' Use of English total scales the anatomy without losing a
// section or a question.
ok(JSON.stringify(scaledEnglishWants(60).map((w) => [w.key, w.want])) === JSON.stringify(
  [['comprehension', 5], ['cloze', 10], ['readingText', 10], ['interpretation', 5], ['antonyms', 5], ['synonyms', 5], ['completion', 10], ['oral', 10]],
), 'the default total keeps the exact paper split');
for (const t of [30, 48, 120]) {
  const w = scaledEnglishWants(t);
  ok(w.reduce((n, x) => n + x.want, 0) === t, `a total of ${t} scales to exactly ${t} questions`);
  ok(w.every((x) => x.want >= 1), `a total of ${t} keeps every section alive`);
}

// 3. The buckets: a question lands by its topic (and class) keywords, the
// reading text before the comprehension, and the unmatched ride the tail.
ok(englishBucketOf('Comprehension') === 'comprehension', 'comprehension topics bucket');
ok(englishBucketOf('Comprehension passage 2') === 'comprehension', 'passage topics bucket with the comprehension');
ok(englishBucketOf('Cloze passage') === 'cloze', 'the cloze passage buckets before the plain passage');
ok(englishBucketOf('Reading text') === 'readingText', 'the reading text buckets');
ok(englishBucketOf('Approved text') === 'readingText', 'the approved text buckets');
ok(englishBucketOf('The Life Changer') === 'readingText', 'the approved book by name buckets');
ok(englishBucketOf('Reading text comprehension') === 'readingText', 'a topic naming both lands in the reading text');
ok(englishBucketOf('Sentence interpretation') === 'interpretation', 'interpretation buckets');
ok(englishBucketOf('Antonyms') === 'antonyms', 'antonyms bucket');
ok(englishBucketOf('Synonyms') === 'synonyms', 'synonyms bucket');
ok(englishBucketOf('Sentence completion') === 'completion', 'completion buckets');
ok(englishBucketOf('Vowels') === 'oral', 'vowel topics bucket into oral forms');
ok(englishBucketOf('Emphatic stress') === 'oral', 'stress topics bucket into oral forms');
ok(englishBucketOf('', 'Consonants') === 'oral', 'the class carries the bucket when the topic is bare');
ok(englishBucketOf('Lexis and Structure') === 'tail', 'an unmatched topic rides the tail');
ok(englishBucketOf('') === 'tail', 'a bare question rides the tail');

// 4. The daily subject list: every registry subject, Use of English carrying
// its own count.
const daily = buildJambDailySubjects(JAMB_SUBJECTS, 40, 60);
ok(daily.subjects.length === 25, 'the daily mock carries every registry subject');
ok(daily.englishName === 'Use of English', 'Use of English is found by name, not position');
ok(daily.subjects.find((s) => s.subject === 'Use of English')?.count === 60, 'Use of English takes its own count');
ok(daily.subjects.find((s) => s.subject === 'Physics')?.count === 40, 'every other subject takes the per-subject count');
ok(daily.subjects.every((s) => s.essay === 0), 'the daily draw is objective only');
let threw = '';
try { buildJambDailySubjects(JAMB_SUBJECTS.filter((s) => s.name !== 'Use of English'), 40, 60); } catch (e: any) { threw = String(e.message); }
ok(threw.includes('Use of English'), 'a registry without Use of English is refused, plainly');
threw = '';
try { buildJambDailySubjects([], 40, 60); } catch (e: any) { threw = String(e.message); }
ok(threw.includes('no subjects'), 'an empty registry is refused, plainly');

// 5. Rotation: the same day always draws the same window, neighbouring days
// slide forward, and the window wraps.
const bigPool = Array.from({ length: 40 }, (_, i) => ({ id: `q${i}`, topic: 'T', year: 2007 + (i % 20) }));
const d1 = rotateSlice(bigPool, 5, '2026-12-16');
const d1again = rotateSlice(bigPool, 5, '2026-12-16');
ok(JSON.stringify(d1) === JSON.stringify(d1again), 'the same day always draws the same window');
const d2 = rotateSlice(bigPool, 5, '2026-12-17');
ok(d1.every((q) => !d2.some((x) => x.id === q.id)), 'the next day draws a different window when the pool allows');
const small = Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, topic: 'T', year: 2007 + i }));
const w1 = rotateSlice(small, 3, '2026-12-16');
const w2 = rotateSlice(small, 3, '2026-12-17');
ok(w1.length === 3 && w2.length === 3 && w1.some((q) => w2.some((x) => x.id === q.id)) && w1.some((q) => !w2.some((x) => x.id === q.id)), 'a small pool wraps and still overlaps honestly');
ok(rotateSlice(bigPool, 50, '2026-12-16').length === 40, 'a draw bigger than the pool takes the whole pool');

// 6. Passage slices keep a passage together.
const passages = [
  ...Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, topic: 'Passage A', year: 2010 })),
  ...Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, topic: 'Passage B', year: 2011 })),
  ...Array.from({ length: 3 }, (_, i) => ({ id: `c${i}`, topic: 'Passage C', year: 2012 })),
];
const five = passageSlice(passages, 5, '2026-12-16');
ok(five.length === 5 && new Set(five.map((q) => q.topic)).size === 1, 'a full draw stays inside one passage');
const seven = passageSlice(passages, 7, '2026-12-16');
let runs = 0;
for (let i = 1; i < seven.length; i++) if (seven[i].topic !== seven[i - 1].topic) runs++;
ok(seven.length === 7 && runs <= 1, 'a bigger draw keeps every passage in one block');

// 7. Flat sections shuffle inside the window only.
const flat = Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, topic: 'Antonyms', year: 2007 + i }));
const f1 = sectionSlice(flat, 5, '2026-12-16', 'antonyms');
const f2 = sectionSlice(flat, 5, '2026-12-16', 'antonyms');
ok(JSON.stringify(f1) === JSON.stringify(f2), 'a section is deterministic for its day');
const fRef = rotateSlice(flat, 5, '2026-12-16');
ok(f1.every((q) => fRef.some((x) => x.id === q.id)), 'the shuffle only reorders the day window');

// 8. The assembled Use of English paper rides in section order, fills its
// count from the tail when a section is short, and never repeats a question.
const mk = (prefix: string, topic: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, topic, year: 2007 + i }));
const bank = [
  ...mk('c', 'Comprehension', 10), ...mk('z', 'Cloze passage', 20), ...mk('r', 'Approved text', 20),
  ...mk('i', 'Interpretation', 10), ...mk('n', 'Antonyms', 10), ...mk('s', 'Synonyms', 10),
  ...mk('p', 'Sentence completion', 20), ...mk('o', 'Vowels', 10), ...mk('t', 'Lexis and Structure', 10),
];
const paper = assembleEnglishPaper(bank, 60, '2026-12-16');
ok(paper.items.length === 60, 'the paper carries its full count');
ok(new Set(paper.items.map((q) => q.id)).size === 60, 'no question repeats inside one paper');
const at = (n: number) => paper.items[n].id[0];
ok(['c', 'c', 'c', 'c', 'c'].every((_, k) => at(k) === 'c'), 'comprehension rides first');
ok(at(5) === 'z' && at(14) === 'z', 'the cloze passage follows');
ok(at(15) === 'r' && at(24) === 'r', 'the approved text follows');
ok(at(25) === 'i' && at(29) === 'i', 'interpretation opens section B');
ok(at(30) === 'n' && at(34) === 'n', 'antonyms follow');
ok(at(35) === 's' && at(39) === 's', 'synonyms follow');
ok(at(40) === 'p' && at(49) === 'p', 'sentence completion follows');
ok(at(50) === 'o' && at(59) === 'o', 'oral forms close the paper');
const shortBank = bank.filter((q) => q.id[0] !== 'o');
const shortPaper = assembleEnglishPaper(shortBank, 60, '2026-12-16');
ok(shortPaper.items.length === 60, 'a short section still hands back a full paper');
ok(shortPaper.shortfalls.some((s) => s.section === 'oral' && s.missing === 10), 'the shortfall is named');
ok(shortPaper.items.slice(50).every((q) => q.id[0] === 't'), 'the gap fills from the tail, last');

// 9. The week horizon: seven days, today first.
ok(AUTOMATION_DAYS_AHEAD === 7, 'the generator fills a week ahead');

// 10. The server side: one freeze path, a manual run button, and the sweep.
const routes = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
ok(routes.includes('export async function freezeScheduledMock'), 'the freeze core is shared by the route and the generator');
ok(routes.includes("'/api/tos/mocks/automation/generate'"), 'the manual generate route exists');
ok(routes.includes("mock.questionSource === 'automation'"), 'the freeze draws from the practice bank for automated mocks');
ok(routes.includes("normName(subject) === 'use of english'"), 'Use of English rides its own sectional draw');
ok(routes.includes('automated: mock.automated === true'), 'generated mocks carry the automated mark');
ok(routes.includes('export async function loadExamRegistry'), 'the registry read is shared with the generator');
ok(routes.includes('export function optionTexts'), 'the option reader is shared with the generator');
ok(routes.includes('Only a Draft can be scheduled.'), 'the schedule route still keeps its draft check');

const dailySrc = readFileSync(join(root, 'src/server/mockAutomationDaily.ts'), 'utf8');
ok(dailySrc.includes('export async function runAutomationDailySweep'), 'the daily sweep lives in one server module');
ok(dailySrc.includes("const entry = exams.find((e) => e.key === 'jamb')"), 'the sweep reads the JAMB programme from the registry');
ok(dailySrc.includes("buildJambDailySubjects(mapped, settings.jamb.perSubject, settings.jamb.english)"), 'the subject list comes from the registry and the saved settings');
ok(dailySrc.includes("decideSlotDoc(existing, date, 'jamb'"), 'a half-built automated draft is finished through the shared slot decision, never duplicated');
ok(readFileSync(join(root, 'src/lib/mockAutomationSlotStamp.ts'), 'utf8').includes("existing.questionSource === 'automation' && existing.automated === true"), 'the shared slot decision finishes a half-built automated draft');
ok(readFileSync(join(root, 'src/lib/mockAutomationSlotStamp.ts'), 'utf8').includes("if (st === 'draft' || st === 'archived') {"), 'only draft and archived leftovers are caught; a cancelled or void day stays the admin\u2019s call');
ok(readFileSync(join(root, 'src/server/practiceBankPool.ts'), 'utf8').includes(".where('difficulty', '==', difficulty)") && dailySrc.includes("difficulty: 'hard' | 'easy' = 'hard'"), 'the draw reads hard questions only, hard by default in the pool query');
ok(readFileSync(join(root, 'src/server/practiceBankPool.ts'), 'utf8').includes("String(v.type || 'mcq') !== 'essay'"), 'essay questions stay out of the draw (batch 341, shared pool)');
ok(readFileSync(join(root, 'src/server/practiceBankPool.ts'), 'utf8').includes("String(v.use || 'both') !== 'assessment'"), 'assessment-only questions stay out of the draw');
ok(dailySrc.includes('freezeScheduledMock(draft, { uid: \'automation\' })'), 'the generator freezes through the one shared path');

const screen = readFileSync(join(root, 'src/components/tos/TosMocks.tsx'), 'utf8');
ok(screen.includes('Run the daily generator now'), 'the card carries the manual run button');
ok(screen.includes('/api/tos/mocks/automation/generate'), 'the button calls the generate route');

const functions = readFileSync(join(root, 'functions/src/index.ts'), 'utf8');
ok(functions.includes('export const mockAutomationSweep'), 'the hourly sweep is registered');
ok(functions.includes("schedule: '20 * * * *'"), 'the sweep runs hourly, off the release sweep\u2019s minute');


console.log(`batch334: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  console.log(fails.map((f) => `  FAIL: ${f}`).join('\n'));
  process.exit(1);
}
console.log(`\nbatch334: checks complete`);

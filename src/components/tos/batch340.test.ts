// Batch 340: the pinned passages. Every comprehension or cloze question in
// the Use of English bank carries its own copy of the passage inside its own
// text, so the practice room repeated the passage for each question (the
// user's Fri 18 Dec 2026 report). The ruled presentation is JAMB's: the
// passage pinned on screen while its questions run one after another, five on
// a comprehension passage and ten on a cloze passage, clearing only when all
// of its questions are answered. The bank needs no regeneration: the group is
// derived from the exam, section and year tags already on the questions, and
// the passage is the longest prefix the group's texts share. The batch also
// fixes batch 337's accidental three-question cap: a practice session honours
// the length the student picked again, and a passage or a combined stem
// enters a session whole, never split across the length cut.
import { readFileSync } from 'fs';
import { join } from 'path';
import { drawSessionPick, orderPassageMembers, passageKeyOf, passageTopicOf, splitPassageGroup } from '../../lib/qbPassages';

const root = join(import.meta.dirname, '..', '..', '..');
let pass = 0;
const fails: string[] = [];
const ok = (cond: any, msg: string) => {
  if (cond) pass += 1;
  else fails.push(msg);
};
const read = (f: string) => readFileSync(join(root, f), 'utf8');

// ---- Unit: the passage key --------------------------------------------------
ok(passageTopicOf('Comprehension') === 'comprehension', 'the comprehension topic normalizes');
ok(passageTopicOf('Cloze Passage') === 'cloze passage', 'the cloze topic normalizes');
ok(passageTopicOf('reading text') === '', 'the approved reading text is not a passage topic');
ok(passageTopicOf('Lexis and Structure') === '', 'plain topics carry no passage');
const row = (over: Record<string, unknown> = {}) => ({
  id: 'q' + Math.random().toString(36).slice(2),
  subject: 'Use of English',
  examType: 'jamb',
  topic: 'Comprehension',
  year: 2018,
  difficulty: 'easy',
  text: '',
  options: {},
  correct: 'A',
  stemGroup: '',
  ...over,
});
ok(passageKeyOf(row()) === 'pg:jamb:comprehension:2018', 'the passage key is exam, topic and year');
ok(passageKeyOf(row({ subject: 'ENGLISH LANGUAGE' })) === '', 'the key only rides Use of English');
ok(passageKeyOf(row({ topic: 'Cloze Passage', year: 2013 })) === 'pg:jamb:cloze passage:2013', 'the cloze key carries its topic');

// ---- Unit: the split --------------------------------------------------------
const PASSAGE = 'Read the following passage carefully and answer the question that follows.\n\nTrust is called infrastructure because, like a flyover, nobody notices it until it collapses. Every promise kept, every deadline met, quietly lays one more beam into the span. The day a society stops checking the welding is the day the bridge starts humming.\n\n';
const compGroup = [
  row({ id: 'c1', text: PASSAGE + 'Trust is called infrastructure because' }),
  row({ id: 'c2', text: PASSAGE + 'Sharing on social media is compared to applause because' }),
  row({ id: 'c3', text: PASSAGE + "The 'interval' in the first paragraph is" }),
  row({ id: 'c4', text: PASSAGE + "'A lie used to need an accomplice' means old lies" }),
  row({ id: 'c5', text: PASSAGE + 'The three defensive questions work by' }),
];
const compSplit = splitPassageGroup(compGroup);
ok(Boolean(compSplit), 'a comprehension group splits');
ok(Boolean(compSplit) && (compSplit as any).passage.startsWith('Read the following passage'), 'the passage keeps its instruction');
ok(Boolean(compSplit) && (compSplit as any).passage.includes('nobody notices it until it collapses'), 'the passage carries the body');
ok(Boolean(compSplit) && Object.keys((compSplit as any).stems).length === 5, 'every member gets a stem');
ok(Boolean(compSplit) && (compSplit as any).stems['c1'] === 'Trust is called infrastructure because', "the stem is the member's own question");

// The cloze instruction rides the shared prefix and ends mid-line, so the
// split pushes the partial line back onto the stems.
const CLOZE_HEAD = 'Choose the word that best completes the numbered gaps in the passage below.\n\nTraffic wardens in the city have a harder (1) than their uniforms suggest. From seven to nine each morning they (2) with a river of drivers who regard every instruction as a personal insult. A good warden (3) the intersection the way a goatherd (4) a stubborn flock: patiently, firmly, and with a long stick. The job has changed over the (5), but the essentials have not: stand firm, wave clearly, and never turn your (6) on oncoming traffic. Motorists complain, wardens (7), and the city (8) along anyway. When the light turns green, the warden (9) the flow with one raised palm, and the whole street (10) to order.\n\nThe word that best fills gap (';
const clozeGroup = [6, 1, 8, 2, 7, 10, 4, 5, 9, 3].map((n) => row({ id: 'k' + n, topic: 'Cloze Passage', year: 2013, difficulty: 'hard', text: CLOZE_HEAD + n + ') is' }));
const clozeSplit = splitPassageGroup(clozeGroup);
ok(Boolean(clozeSplit), 'a cloze group splits');
ok(Boolean(clozeSplit) && (clozeSplit as any).passage.endsWith('to order.'), 'the cloze passage ends on a line boundary, not mid-instruction');
ok(Boolean(clozeSplit) && (clozeSplit as any).stems['k6'] === 'The word that best fills gap (6) is', 'the cloze stem reads whole');
const clozeOrdered = orderPassageMembers(clozeGroup, clozeSplit ? (clozeSplit as any).stems : null, 'cloze passage');
ok(clozeOrdered.map((m: any) => m.id).join(',') === [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => 'k' + n).join(','), 'a cloze group runs in gap order');
ok(orderPassageMembers(compGroup, compSplit ? (compSplit as any).stems : null, 'comprehension').length === 5, 'a comprehension group keeps its bank order');
ok(splitPassageGroup([compGroup[0]]) === null, 'a lone member never splits');

// ---- Unit: the session draw -------------------------------------------------
const singles = Array.from({ length: 15 }, (_, i) => row({ id: 's' + i, topic: 'Antonyms', year: 2020, text: 'Pick the antonym ' + i }));

// A length the pool can fill exactly is filled exactly, passages whole.
const pool1 = [...compGroup, ...compGroup.map((m, i) => ({ ...m, id: 'd' + i, year: 2019 })), ...singles];
const pick1 = drawSessionPick<any>(pool1, 12, {});
ok(pick1.length === 12, 'the draw honours the picked length');
for (const year of [2018, 2019]) {
  const got = pick1.filter((q) => q.year === year);
  ok(got.length === 0 || got.length === 5, `a ${year} passage enters whole or not at all`);
  if (got.length === 5) ok(new Set(got.map((q) => q.id)).size === 5, `the ${year} passage carries no duplicate`);
}

const pool2 = [...compGroup, ...compGroup.map((m, i) => ({ ...m, id: 'e' + i, year: 2019 })), ...singles.slice(0, 3)];
const pick2 = drawSessionPick<any>(pool2, 8, {});
ok(pick2.length === 8, 'the remainder fills exactly with singles');
const seenYears = new Set(pick2.filter((q) => q.topic === 'Comprehension').map((q) => q.year));
ok([...seenYears].every((y) => pick2.filter((q) => q.year === y).length === 5), 'no passage is ever split by the length cut');

// With only whole blocks left, the session overshoots rather than splitting.
const clozeOther = clozeGroup.map((m, i) => ({ ...m, id: 'f' + i, year: 2014 }));
const pick3 = drawSessionPick<any>([...clozeGroup, ...clozeOther], 12, {});
ok(pick3.length === 20, 'with only passages left the session takes whole blocks');
ok(new Set(pick3.map((q) => q.year)).size === 2, 'both cloze passages ride whole');

// The approved reading text still caps at one block of ten in a mixed pool.
const readingRows = Array.from({ length: 15 }, (_, i) => row({ id: 'r' + i, topic: 'Reading Text', text: 'Reading line ' + i }));
const fillers = Array.from({ length: 20 }, (_, i) => row({ id: 'o' + i, topic: 'Antonyms', text: 'Filler ' + i }));
const pick4 = drawSessionPick<any>([...readingRows, ...fillers], 10, { isReadingTextRow: (q: any) => q.topic === 'Reading Text', readingCap: 10 });
ok(pick4.length === 10, 'the mixed pool still fills the length');
ok(pick4.filter((q) => q.topic === 'Reading Text').length <= 10, 'reading text never exceeds its block of ten');

// A combined stem never shuffles apart.
const stemRows = [row({ id: 't1', text: 'Table stem A' }), row({ id: 't2', text: 'Table stem B' }), row({ id: 't3', text: 'Plain question' })];
const pick5 = drawSessionPick<any>(stemRows, 3, { stemGroupOf: (q: any) => (q.id === 't1' || q.id === 't2' ? 'sg-1' : '') });
ok(pick5.length === 3, 'the draw still fills the session');
ok(Math.abs(pick5.findIndex((q) => q.id === 't1') - pick5.findIndex((q) => q.id === 't2')) === 1, 'a combined stem never shuffles apart');

// ---- Source checks ----------------------------------------------------------
const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes("from '../../../lib/qbPassages'"), 'practice reads the shared passage helper');
ok(practice.includes('drawSessionPick<BankQuestion>(filtered as BankQuestion[]'), 'the session draw rides the shared helper');
ok(practice.includes("const passageInfo = passageSplits.get(passageKeyOf(q));"), 'the session resolves the pinned passage');
ok(practice.includes('Answer questions {passageInfo.first} to {passageInfo.last} from this passage.'), 'the panel says how many questions ride the passage');
ok(practice.includes('passageInfo ? (passageInfo.stems[q.id] || q.text) : q.text'), 'a passage question renders its own stem only');
ok(practice.includes("sticky top-2 z-20"), 'the passage pins above the running questions');
ok(practice.includes('passage={passageById.get(sq.id)}'), 'the session review shows the passage');
ok(practice.includes('passage={passageById.get(r.q.id)}'), 'the stored review shows the passage');
ok(!practice.includes('shuffled.slice(0, 3)'), 'the accidental three-question cap is gone');
ok(practice.includes("const count = length === 'all' ? filtered.length : Math.min(Number(length) || filtered.length, filtered.length);"), 'the length the student picked is honoured again');
const lib = read('src/lib/qbPassages.ts');
ok(lib.includes("comprehension: 'Comprehension'"), 'the topic labels ride the helper');
ok(lib.includes('if (passage.length < 120) return null;'), 'an unsplitable group falls back to the old render');

// ---- Chain horizon ---------------------------------------------------------
ok(!read('src/components/student-portal/tabs/StudentPractice.tsx').includes('batch341'), 'no batch 341 yet');
ok(!read('src/lib/qbPassages.ts').includes('batch341'), 'no batch 341 yet');

console.log(`batch340: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) {
  for (const f of fails) console.log('  FAIL ' + f);
  process.exit(1);
}
console.log('\nbatch340: checks complete');

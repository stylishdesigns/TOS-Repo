// BATCH 984: the facility admin mock view reads like the student portal's
// paper, and the cloze section reads like the exam. (1) Each subject in the
// frozen paper is a toggle: the rows stay listed with their counts and a
// tap opens that subject's questions. (2) The mock's cloze section takes ONE
// whole passage, every one of its questions easy and hard alike, in the
// passage's own gap order (JAMB runs the gaps 1 to 10 in exam order, never
// shuffled), and the gaps renumber to the paper's own question numbers in
// mock and practice. (3) No surface reads the word "Automated": the
// automation word reads "Live", admin and student alike.
import { readFileSync } from 'fs';
import { join } from 'path';
import { pickClozePassage, assembleEnglishPaper, clozeGapNumberOf } from '../../lib/mockAutomationDaily';
import { clozeStemAtPosition, clozePassageAtOffset } from '../../lib/qbPassages';
import { cleanMockTitle, isAutomatedMockDoc, liveMockTitle } from '../../lib/mockTitles';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

// One passage per year, ten questions per passage, five easy then five hard,
// gaps 1 to 10 in the bank's own numbering.
const mk = (id: string, gap: number, year: number, difficulty: string) => ({
  id, year, difficulty, topic: 'Cloze Passage',
  text: `The city market grew quiet, its traders gone home to rest. Gap (${gap}) between the stalls told the day's story plainly to the watchman.`,
});
const pool: any[] = [];
for (const year of [2007, 2008]) {
  for (let g = 1; g <= 10; g++) {
    pool.push(mk(`Y${year}E${g}`, g, year, g <= 5 ? 'easy' : 'hard'));
  }
}

// ---- 1. the cloze draw: one whole passage, gap order 1..10 ----
const draw = pickClozePassage(pool, 10, '2026-12-19');
ok(draw.length === 10, 'the cloze draw takes ten questions');
ok(new Set(draw.map((q) => q.year)).size === 1, `all ten come from one passage (years: ${draw.map((q) => q.year).join(',')})`);
const gaps = draw.map((q) => clozeGapNumberOf(q.text));
ok(gaps.every((g, i) => g === i + 1), `gaps run 1 to 10 in order (got ${gaps.join(',')})`);
ok(draw.map((q) => q.difficulty).includes('easy') && draw.map((q) => q.difficulty).includes('hard'), 'the draw mixes easy and hard rows of that passage');
const again = pickClozePassage(pool, 10, '2026-12-19');
ok(again.map((q) => q.id).join(',') === draw.map((q) => q.id).join(','), 'the same day draws the same passage deterministically');
ok(pickClozePassage(pool, 10, '2026-12-20').every((q) => q.year === pickClozePassage(pool, 10, '2026-12-20')[0].year), 'the next day still takes one whole passage');

// the paper's cloze section rides the full pool: one passage even though the
// hard-only slice of each passage holds just five
const paper = assembleEnglishPaper(pool, 60, '2026-12-19', { clozeFull: pool });
const clozeRows = paper.items.filter((q: any) => q.topic === 'Cloze Passage');
ok(clozeRows.length === 10, `the paper's cloze section carries ten (got ${clozeRows.length})`);
ok(new Set(clozeRows.map((q: any) => q.year)).size <= 1, 'the paper never splits the cloze section across passages');
const paperGaps = clozeRows.map((q: any) => clozeGapNumberOf(q.text));
ok(paperGaps.every((g: number, i: number) => g === i + 1), `the paper's cloze gaps stay in exam order (got ${paperGaps.join(',')})`);

// ---- 2. the renumber helpers ----
ok(clozeStemAtPosition('Which word fills gap (6) in the passage?', 14) === 'Which word fills gap (14) in the passage?', 'the stem renumbers to the paper position');
ok(clozeGapNumberOf('gap (6)') === 6, 'the gap number reads from the stem');
const off = clozePassageAtOffset('The gap (1) sits beside gap (10); see (2015) for history.', 30, 10);
ok(off.includes('(31)') && off.includes('(40)') && off.includes('(2015)'), `passage markers shift by the offset, outside numbers stay (${off})`);
ok(clozePassageAtOffset('a gap (3) check', 0, 10) === 'a gap (3) check', 'no offset, no change');

// ---- 3. the title reads Live, never Automated ----
ok(cleanMockTitle('Automated JAMB mock') === 'JAMB mock', 'cleanMockTitle strips the word');
ok(isAutomatedMockDoc({ automated: true, title: 'JAMB mock' }) === true, 'the automation mark drives the rule');
ok(isAutomatedMockDoc({ automated: false, title: 'First of its kind' }) === false, 'a manual mock is not automation-made');
ok(liveMockTitle({ automated: true, title: 'Automated JAMB mock' }) === 'Live JAMB mock', 'legacy automation titles read Live');
ok(liveMockTitle({ automated: true, title: 'JAMB mock' }) === 'Live JAMB mock', 'clean automation titles read Live too');
ok(liveMockTitle({ automated: false, title: 'First of its kind' }) === 'First of its kind', 'manual titles stay untouched');
ok(liveMockTitle(null) === '', 'a missing doc maps to nothing');

const routes = read('src/server/studentMockRoutes.ts');
ok(routes.includes("replace(/^\\s*automated\\s+/i, 'Live ')"), 'the student title mapper sends Automated to Live');
ok(routes.includes("import { liveMockTitle, mockTitleOnDay } from '../lib/mockTitles';"), 'the mock routes import the title rule');
ok(routes.includes('title: liveMockTitle(m) || \'Mock\',') && routes.includes('title: liveMockTitle(mock) || \'Mock\','), 'the admin section and paper titles read Live');
ok(!routes.includes('admin screens keep the stored wording'), 'the old admin-keeps-Automated comment is gone');
const mRoutes = read('src/server/mockRoutes.ts');
ok(mRoutes.includes("import { cleanMockTitle, isAutomatedMockDoc, liveMockTitle } from '../lib/mockTitles';"), 'the programme board import the title rule');
ok(mRoutes.includes('mockTitle: liveMockTitle(mockData),'), 'the programme leaderboard reads Live');

const mirror = read('src/components/academics/AdminCbtMockTab.tsx');
ok(mirror.includes('setOpenSubject(on ? null : subject)'), 'the admin paper subjects are toggles');
ok(mirror.includes('const [openSubject, setOpenSubject] = useState<string | null>(null);'), 'one subject opens at a time');

const mockTab = read('src/components/student-portal/tabs/StudentMockTab.tsx');
ok(mockTab.includes('clozeStemAtPosition(stem, idxs[k] + 1)'), 'the mock renumbers cloze stems to the paper position');
ok(mockTab.includes('clozePassageAtOffset(split.passage, idxs[0], idxs.length)'), 'the mock renumbers the passage markers');
ok(mockTab.includes('fam.cloze && fam.firstN === Number(r.n)'), 'the mock review renumbers the passage too');
const pracTab = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(pracTab.includes('clozeStemAtPosition(stem, pos + 1)'), 'practice renumbers cloze stems to the session position');
ok(pracTab.includes('clozePassageAtOffset(split.passage, firstIdx, members.length)'), 'practice renumbers the passage markers');

if (fails.length) {
  console.log(`FAIL ${pass} ok / ${fails.length} bad`);
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log(`OK batch984: ${pass} checks`);

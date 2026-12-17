// Batch 931: the study-materials section opens on subject cards (one card
// per subject that holds materials on the shown side), tapping a card opens
// the taller bottom-sheet splash with that subject's materials and the
// pagination inside it, closing a material's popup returns to the splash
// (the splash only closes when the student closes it), and the two sides
// differ by STRUCTURE, never by colour: Personal is the full-width landscape
// handout card (who shared it, how many, the newest titles on the card),
// Library the compact portrait shelf cover with a count and the small
// Library chip and no person's name. One title system on both sides: the topic line shows only when the
// topic says something the title does not.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { groupSubjectRows, topicDiffersFromTitle } from '../../lib/materialGroups';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const section = readFileSync(join(root, 'src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx'), 'utf8');
const server = readFileSync(join(root, 'src/server/extendedRoutes.ts'), 'utf8');
const lib = readFileSync(join(root, 'src/lib/materialGroups.ts'), 'utf8');
const now = (d: string) => new Date(d).getTime();

// 1. The shared grouping + title rule.
const rows = [
  { subject: 'English Language', uploadedAt: '2026-12-10T09:00:00Z', title: 'a' },
  { subject: 'Use of English', uploadedAt: '2026-12-14T09:00:00Z', title: 'b' },
  { subject: 'Mathematics', uploadedAt: '2026-12-09T09:00:00Z', title: 'c' },
  { subject: 'Mathematics', uploadedAt: '2026-12-13T09:00:00Z', title: 'd' },
  { subject: 'Mathematics', uploadedAt: '2026-12-12T09:00:00Z', title: 'e' },
];
const grouped = groupSubjectRows(rows);
ok(grouped.length === 2, 'subject families merge under one card');
ok(grouped[0].subject === 'Mathematics' && grouped[0].count === 3, 'the fuller subject leads and carries the newest spelling');
ok(grouped[1].count === 2 && grouped[1].subject === 'Use of English', 'the family card keeps the newest row\u2019s own name');
ok(grouped[0].latestAt === '2026-12-13T09:00:00Z', 'the card dates the newest material');
ok(groupSubjectRows([]).length === 0, 'an empty side shows no cards');
ok(topicDiffersFromTitle('Quadratic Equations', 'Completing the square') === true, 'a real topic shows');
ok(topicDiffersFromTitle('Quadratic Equations', 'Quadratic Equations') === false, 'a topic that repeats the title stays hidden');
ok(topicDiffersFromTitle('Quadratic Equations', '  quadratic   equations ') === false, 'the comparison ignores case and spacing');
ok(topicDiffersFromTitle('Quadratic Equations', '') === false, 'no topic means no topic line');
ok(lib.includes("import { subjectKey } from './subjectFamilies'"), 'the grouping keys on the same subject families the server matches on');

// 2. The section: subject cards, the splash, the pager inside it.
ok(section.includes("import { groupSubjectRows, topicDiffersFromTitle, type SubjectSummary } from '../../../../lib/materialGroups';"), 'the section builds its cards from the shared grouping');
ok(section.includes('<div className="grid grid-cols-2 gap-3">'), 'the cards sit in a grid');
ok(section.includes('onClick={() => openSplash(s.subject)}'), 'tapping a card opens the splash');
ok(section.includes('w-full text-left bg-white rounded-[18px] p-4 border'), 'the Personal side is the full-width landscape handout card');
ok(section.includes('{(s.recent || []).slice(0, 2).map((r, i) => ('), 'the handout card previews the subject\u2019s two most recent materials');
ok(section.includes('h-20 flex items-center justify-center bg-slate-100 text-3xl font-black text-slate-400'), 'the Library side is the compact portrait shelf cover');
ok(lib.includes('tutor?: string; recent?: SubjectRecent[];'), 'the subject summary carries who shared it and the recent titles');
ok(lib.includes("if ((cur.recent || []).length < 2) (cur.recent = cur.recent || []).push(row(m));"), 'the grouping keeps the two newest titles per subject');
ok(server.includes("tutor: String(m.tutorName || '').trim().slice(0, 80)"), 'the server subject list carries the newest tutor');
ok(server.includes('if (cur.recent.length < 2) cur.recent.push(previewRow(m));'), 'the server subject list carries the recent titles');
ok(section.includes("{s.count} material{s.count === 1 ? '' : 's'}"), 'a card shows how many the subject holds');
ok(!section.includes('SubjectDropdown'), 'the subject dropdown is gone; the cards are the picker now');
ok(section.includes('{splashSubject && (') && section.includes('rounded-t-[24px]'), 'the splash is the taller bottom sheet');
ok(section.includes('slide-in-from-bottom'), 'the splash slides up from the bottom');
ok(section.includes('Page ${splashPageNum} of ${splashPagesTotal}'), 'the pager and its counter live inside the splash');
ok(section.includes("goSplashPage(splashPageNum - 1)") && section.includes("goSplashPage(splashPageNum + 1)"), 'Prev and Next move the splash\u2019s page');
ok(section.includes('void fetchSubjectPage(subject, cached?.page || 1, \u0027silent\u0027)'), 'a re-opened splash repaints its cached page and refreshes it silently');

// 3. The splash-return rule: the popups render above the splash and only
// ever clear themselves, so closing one lands back on the splash.
const splashAt = section.indexOf('{splashSubject && (');
const readingAt = section.indexOf('{readingMaterial && (');
ok(splashAt > -1 && readingAt > splashAt, 'the splash is mounted before and beneath the reading popup');
ok(section.includes('className="fixed inset-0 z-40"'), 'the splash sits at z-40');
ok((section.match(/fixed inset-0 z-50/g) || []).length >= 2, 'the material popups sit above it at z-50');
ok((section.match(/setReadingMaterial\(null\)/g) || []).length === 3, 'every way out of the reading popup clears only the reading popup');
ok(section.includes('onClose={() => setViewing(null)}'), 'closing the file viewer clears only the file viewer');
ok(section.includes('onClick={closeSplash}') || section.includes('onClick={closeSplash}"'), 'the splash\u2019s own close and backdrop call closeSplash');
ok(section.includes('const closeSplash = () => {'), 'closeSplash is the one door out of the splash');

// 4. The two sides differ by structure, never by colour.
ok(/Library\s*<\/span>/.test(section), 'Library cards carry the Library chip');
ok(section.includes('bg-orange-100 text-orange-700 border border-orange-200'), 'the small Library chip stays the one TOS-orange label on the Library side');
ok(section.includes('className="px-4 py-3 flex items-center justify-between gap-3 shrink-0 bg-white border-b border-[#E2E8F0]"'), 'the splash band is white on both sides');
ok(!section.includes('linear-gradient(90deg,#EA580C,#F97316)'), 'no orange splash band is left');
ok(!section.includes("isLibrary ? 'bg-orange-700 hover:bg-orange-600'"), 'the Open button no longer follows the side\u2019s colour');
ok(section.includes("const openBtnClass = 'bg-[var(--brand,#0F172A)] hover:brightness-110';"), 'the Open button wears the facility brand on both sides');
ok(!section.includes("const style = isLibrary\n      ? { bg: 'bg-orange-50'"), 'the material card no longer dresses Library rows in orange');
ok(!section.includes('bg-orange-600 text-white shadow-2xs'), 'no side-colour fill is left on the toggle');
ok(!section.includes('{material.topic && ('), 'the old always-show topic line is gone');
ok((section.match(/topicDiffersFromTitle\(/g) || []).length === 2, 'the title rule gates the card line and the reading popup kicker');
ok(section.includes("{String((readingMaterial as any).source || '') === 'tos'"), 'the reading popup still hides the tutor on Library materials');

// 5. Search: the centre\u2019s side asks the server, the Library filters its own list.
ok(section.includes("new URLSearchParams({ centreId, q, page: '1', limit: '50' })"), 'a centre search asks the server for matches');
ok(section.includes('const librarySearch = useMemo('), 'the Library search filters its own list');
ok(section.includes('{!err && !searchHits && ('), 'searching hides the subject cards');
ok(section.includes('{!err && searchHits && ('), 'matches show as material cards across subjects');

// 6. The server: the subject list and the search both run server-side.
ok(server.includes("app.get('/api/student/study-materials/subjects'"), 'the subject-cards endpoint exists');
ok(server.indexOf("/api/student/study-materials/subjects") < server.indexOf("app.get('/api/student/study-materials',"), 'it is registered as its own route');
ok(server.includes('await requireMembership(caller, centreId);'), 'membership is checked before a centre\u2019s subject list is read');
ok(server.includes('const searchQ = String(req.query.q || \u0027\u0027).trim().toLowerCase().slice(0, 80);'), 'the search query is read server-side');
ok(server.includes('return res.json({ ok: true, materials: hits.slice(0, 50), page: 1, limit: 50, hasMore: false, total: hits.length });'), 'a search hands back matches, never a page');
ok(server.includes('readCacheGet(materialsCacheKey, MATERIALS_CACHE_TTL_MS)'), 'the subject list rides the same cached snapshot the list route uses');

// 7. The favourites popup survives the redesign.
ok(section.includes('aria-label="Saved materials"'), 'the saved-materials popup is still here');
ok(section.includes('shownFavouriteMaterials.map'), 'it still shows the sorted saved list');
ok(section.includes('Tap the star on any study material to save it here for next time.'), 'its empty note is unchanged');

// 8. Chain discipline: no batch 935 yet.
ok(!existsSync(join(root, 'src/components/tos/batch940.test.ts')), 'no batch 940 yet');

console.log(`batch931: ${pass} checks passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL ' + f)); process.exit(1); }

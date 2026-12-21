// Batch 247: the commercial starter packs join the one-tap console import.
// Economics, Commerce, Financial Accounting, Book Keeping, Marketing, Office
// Practice and Business Studies each get a curated, oEmbed-validated YouTube
// library (262 videos, 157 measured lengths) wired into the same dry-run
// import the math and science packs use, and the console picker lists them.

import { readFileSync } from 'fs';
import { join } from 'path';
import { COMMERCIAL_STARTER_PACKS, COMMERCIAL_STARTER_PACK_SUBJECTS, COMMERCIAL_VIDEO_DURATIONS } from '../../server/data/commercialStarterPack';
import { MATH_VIDEO_DURATIONS } from '../../server/data/mathStarterPack';
import { SCIENCE_VIDEO_DURATIONS } from '../../server/data/scienceStarterPack';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

// ---- 1. the pack subjects match the registry's commercial list
ok(JSON.stringify([...COMMERCIAL_STARTER_PACK_SUBJECTS]) === JSON.stringify(['Economics', 'Commerce', 'Financial Accounting', 'Book Keeping', 'Marketing', 'Office Practice', 'Business Studies']), 'the pack list is the seven commercial subjects, in order');

// ---- 2. every pack is populated with the harvested counts
const expected: Record<string, number> = { Economics: 82, Commerce: 56, 'Financial Accounting': 19, 'Book Keeping': 20, Marketing: 14, 'Office Practice': 43, 'Business Studies': 28 };
let total = 0;
for (const subj of COMMERCIAL_STARTER_PACK_SUBJECTS) {
  const rows = COMMERCIAL_STARTER_PACKS[subj] || [];
  total += rows.length;
  ok(rows.length === expected[subj], `${subj} ships ${expected[subj]} videos, has ${rows.length}`);
}
ok(total === 262, `the commercial packs total 262 videos, has ${total}`);

// ---- 3. every entry is a well-formed single video, no duplicates anywhere
const seen = new Set<string>();
let bad = 0;
for (const subj of COMMERCIAL_STARTER_PACK_SUBJECTS) {
  for (const v of COMMERCIAL_STARTER_PACKS[subj] || []) {
    if (!/^[\w-]{11}$/.test(v.videoId) || seen.has(v.videoId) || !v.topic || !v.description) bad += 1;
    seen.add(v.videoId);
  }
}
ok(bad === 0, 'every entry carries an 11-char video id, a topic and a description, with no duplicate ids');
ok(!Array.from(seen).some((id) => (MATH_VIDEO_DURATIONS as Record<string, number>)[id] || (SCIENCE_VIDEO_DURATIONS as Record<string, number>)[id]), 'no video id overlaps the math or science packs');

// ---- 4. exam tags: BECE alone for the junior subject, the big three elsewhere
ok((COMMERCIAL_STARTER_PACKS['Business Studies'] || []).every((v) => v.examTypes.length === 1 && v.examTypes[0] === 'BECE'), 'Business Studies is tagged BECE only');
const wrongTag = COMMERCIAL_STARTER_PACK_SUBJECTS.filter((s) => s !== 'Business Studies').some((s) => (COMMERCIAL_STARTER_PACKS[s] || []).some((v) => !(v.examTypes.length === 3 && v.examTypes.includes('JAMB') && v.examTypes.includes('WAEC') && v.examTypes.includes('NECO'))));
ok(!wrongTag, 'the senior commercial subjects are tagged JAMB, WAEC and NECO');

// ---- 5. durations: only measured lengths, all positive
const durIds = Object.keys(COMMERCIAL_VIDEO_DURATIONS);
ok(durIds.length === 157, `the commercial durations map holds 157 measured lengths, has ${durIds.length}`);
ok(durIds.every((id) => Number.isInteger(COMMERCIAL_VIDEO_DURATIONS[id]) && COMMERCIAL_VIDEO_DURATIONS[id] > 0), 'every stored duration is a positive whole number of seconds');
ok(durIds.every((id) => seen.has(id)), 'every stored duration belongs to a pack video');

// ---- 6. the bulk import route accepts the commercial packs
const routes = read('src/server/extendedRoutes.ts');
ok(routes.includes("import { COMMERCIAL_STARTER_PACKS, COMMERCIAL_VIDEO_DURATIONS } from './data/commercialStarterPack';"), 'the import route pulls the commercial pack module');
ok(routes.includes('const commercialPack = Object.prototype.hasOwnProperty.call(COMMERCIAL_STARTER_PACKS, requested) ? COMMERCIAL_STARTER_PACKS[requested] : null;'), 'the dry-run resolves a requested commercial subject');
ok(routes.includes('requested && !sciencePack && !commercialPack && !artPack && !englishPack && !civicPack && requested !== MATH_STARTER_PACK_SUBJECT'), 'an unknown subject is still refused with the batch 166 gate (english and civic joined in batch 258)');
ok(routes.includes('const subject = sciencePack || commercialPack || artPack || englishPack || civicPack ? requested : MATH_STARTER_PACK_SUBJECT;'), 'the import falls through math, then science, then commercial (english and civic joined in batch 258)');
ok(routes.includes('...SCIENCE_VIDEO_DURATIONS, ...COMMERCIAL_VIDEO_DURATIONS, ...ART_VIDEO_DURATIONS }'), 'the import merges the commercial durations with the older packs (art joined in batch 248)');
ok(routes.includes('?? SCIENCE_VIDEO_DURATIONS[String(v.videoId || \'\')] ?? COMMERCIAL_VIDEO_DURATIONS[String(v.videoId || \'\')]'), 'the duration backfill reads the commercial lengths too');
ok(routes.includes("error: 'Unknown starter pack subject.'"), 'the unknown-subject message survives');

// ---- 7. the console picker lists the commercial subjects
const tos = read('src/components/tos/TosVideos.tsx');
ok(tos.includes("const COMMERCIAL_SUBJECTS = ['Economics', 'Commerce', 'Financial Accounting', 'Book Keeping', 'Marketing', 'Office Practice', 'Business Studies'];"), 'the console carries the commercial subject list');
ok(tos.includes('{COMMERCIAL_SUBJECTS.map((subj) => ('), 'the dropdown renders the commercial subjects');
ok(tos.includes("Import ${importSubject} videos"), 'the import button label generalises over the new subjects');
ok(tos.includes('Dry-run first; nothing writes until the admin taps the confirm button.'), 'the dry-run-first promise stays in the console comments');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch247: ${passed} passed, 0 failed`);

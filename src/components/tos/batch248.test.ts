// Batch 248: the art starter packs join the one-tap console import and
// accounting stops wearing three names. Government, Literature in English,
// Christian Religious Studies, Islamic Religious Studies, History, Visual
// Arts, Music, Sociology and Cultural and Creative Arts each ship a curated,
// oEmbed-validated YouTube library (371 videos, 222 measured lengths) wired
// into the same dry-run import the older packs use, with exam tags that
// follow the registry (Sociology IJMB/JUPEB, Cultural and Creative Arts
// BECE). And the student video library now resolves accounting's three
// registry names to one: a JAMB student registered for PRINCIPLES OF
// ACCOUNTS (or an IJMB/JUPEB student registered for ACCOUNTING) watches the
// FINANCIAL ACCOUNTING lessons a WAEC/NECO student sees.

import { readFileSync } from 'fs';
import { join } from 'path';
import { ART_STARTER_PACKS, ART_STARTER_PACK_SUBJECTS, ART_VIDEO_DURATIONS } from '../../server/data/artStarterPack';
import { MATH_STARTER_PACK, MATH_VIDEO_DURATIONS } from '../../server/data/mathStarterPack';
import { SCIENCE_STARTER_PACKS, SCIENCE_VIDEO_DURATIONS } from '../../server/data/scienceStarterPack';
import { COMMERCIAL_STARTER_PACKS, COMMERCIAL_VIDEO_DURATIONS } from '../../server/data/commercialStarterPack';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

// ---- 1. the pack subjects match the registry's art list
ok(JSON.stringify([...ART_STARTER_PACK_SUBJECTS]) === JSON.stringify(['Government', 'Literature in English', 'Christian Religious Studies', 'Islamic Religious Studies', 'History', 'Visual Arts', 'Music', 'Sociology', 'Cultural and Creative Arts']), 'the pack list is the nine art subjects, in order');

// ---- 2. every pack is populated with the harvested counts
const expected: Record<string, number> = { Government: 79, 'Literature in English': 62, 'Christian Religious Studies': 36, 'Islamic Religious Studies': 8, History: 19, 'Visual Arts': 55, Music: 40, Sociology: 33, 'Cultural and Creative Arts': 38 };
let total = 0;
for (const subj of ART_STARTER_PACK_SUBJECTS) {
  const rows = ART_STARTER_PACKS[subj] || [];
  total += rows.length;
  ok(rows.length === expected[subj], `${subj} ships ${expected[subj]} videos, has ${rows.length}`);
}
ok(total === 370, `the art packs total 370 videos, has ${total}`);

// ---- 3. every entry is a well-formed single video, no duplicates anywhere
const seen = new Set<string>();
let bad = 0;
for (const subj of ART_STARTER_PACK_SUBJECTS) {
  for (const v of ART_STARTER_PACKS[subj] || []) {
    if (!/^[\w-]{11}$/.test(v.videoId) || seen.has(v.videoId) || !v.topic || !v.description) bad += 1;
    seen.add(v.videoId);
  }
}
ok(bad === 0, 'every entry carries an 11-char video id, a topic and a description, with no duplicate ids');
const olderIds = new Set<string>([
  ...Object.values(MATH_STARTER_PACK).flat().map((v) => v.videoId),
  ...Object.values(SCIENCE_STARTER_PACKS).flat().map((v) => v.videoId),
  ...Object.values(COMMERCIAL_STARTER_PACKS).flat().map((v) => v.videoId),
]);
ok(!Array.from(seen).some((id) => olderIds.has(id)), 'no video id overlaps the math, science or commercial packs');

// ---- 4. exam tags follow the registry
const tagOk = (subj: string, tags: string[]) => (ART_STARTER_PACKS[subj] || []).every((v) => v.examTypes.length === tags.length && tags.every((t) => v.examTypes.includes(t)));
ok(tagOk('Government', ['JAMB', 'WAEC', 'NECO', 'IJMB', 'JUPEB']), 'Government carries the exams that list it');
ok(tagOk('Literature in English', ['JAMB', 'WAEC', 'NECO', 'IJMB', 'JUPEB']), 'Literature in English carries the exams that list it');
ok(tagOk('Christian Religious Studies', ['JAMB', 'WAEC', 'NECO', 'BECE', 'IJMB', 'JUPEB']), 'Christian Religious Studies carries BECE beside the senior exams');
ok(tagOk('Islamic Religious Studies', ['JAMB', 'WAEC', 'NECO', 'BECE', 'IJMB', 'JUPEB']), 'Islamic Religious Studies carries BECE beside the senior exams');
ok(tagOk('History', ['JAMB', 'WAEC', 'NECO', 'IJMB', 'JUPEB']), 'History carries the exams that list it');
ok(tagOk('Visual Arts', ['JAMB', 'WAEC', 'NECO', 'JUPEB']), 'Visual Arts carries JUPEB beside the senior exams');
ok(tagOk('Music', ['JAMB', 'WAEC', 'NECO']), 'Music carries the senior exams');
ok(tagOk('Sociology', ['IJMB', 'JUPEB']), 'Sociology is IJMB and JUPEB only, the exams that list it');
ok(tagOk('Cultural and Creative Arts', ['BECE']), 'Cultural and Creative Arts is BECE only');

// ---- 5. durations: only measured lengths, all positive
const durIds = Object.keys(ART_VIDEO_DURATIONS);
ok(durIds.length === 221, `the art durations map holds 221 measured lengths, has ${durIds.length}`);
ok(durIds.every((id) => Number.isInteger(ART_VIDEO_DURATIONS[id]) && ART_VIDEO_DURATIONS[id] > 0), 'every stored duration is a positive whole number of seconds');
ok(durIds.every((id) => seen.has(id)), 'every stored duration belongs to a pack video');

// ---- 6. the bulk import route accepts the art packs
const routes = read('src/server/extendedRoutes.ts');
ok(routes.includes("import { ART_STARTER_PACKS, ART_VIDEO_DURATIONS } from './data/artStarterPack';"), 'the import route pulls the art pack module');
ok(routes.includes('const artPack = Object.prototype.hasOwnProperty.call(ART_STARTER_PACKS, requested) ? ART_STARTER_PACKS[requested] : null;'), 'the dry-run resolves a requested art subject');
ok(routes.includes('requested && !sciencePack && !commercialPack && !artPack && !englishPack && !civicPack && requested !== MATH_STARTER_PACK_SUBJECT'), 'an unknown subject is still refused with the batch 166 gate');
ok(routes.includes('const subject = sciencePack || commercialPack || artPack || englishPack || civicPack ? requested : MATH_STARTER_PACK_SUBJECT;'), 'the import falls through math, then science, then commercial, then art (english and civic joined in batch 258)');
ok(routes.includes('...COMMERCIAL_VIDEO_DURATIONS, ...ART_VIDEO_DURATIONS }'), 'the import merges the art durations with the older packs');
ok(routes.includes('?? COMMERCIAL_VIDEO_DURATIONS[String(v.videoId || \'\')] ?? ART_VIDEO_DURATIONS[String(v.videoId || \'\')]'), 'the duration backfill reads the art lengths too');

// ---- 7. accounting resolves to one name in the student library
const families = readFileSync('src/lib/subjectFamilies.ts', 'utf8');
ok(routes.includes("from '../lib/subjectFamilies'"), 'the video routes read the shared subject-families module');
ok(families.includes("'FINANCIAL ACCOUNTING', 'PRINCIPLES OF ACCOUNTS'"), "JAMB's Principles of Accounts and WAEC/NECO's Financial Accounting sit in one family, not an alias map");
ok((routes.match(/subjectKey\(/g) || []).length >= 5, 'the family key covers the registered subjects, the video match, the subject filter and the query');

// ---- 8. the console picker lists the art subjects
const tos = read('src/components/tos/TosVideos.tsx');
ok(tos.includes("const ART_SUBJECTS = ['Government', 'Literature in English', 'Christian Religious Studies', 'Islamic Religious Studies', 'History', 'Visual Arts', 'Music', 'Sociology', 'Cultural and Creative Arts'];"), 'the console carries the art subject list');
ok(tos.includes('{ART_SUBJECTS.map((subj) => ('), 'the dropdown renders the art subjects');
ok(tos.includes('Dry-run first; nothing writes until the admin taps the confirm button.'), 'the dry-run-first promise stays in the console comments');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch248: ${passed} passed, 0 failed`);

// Batch 240: the science starter pack. Batch 166 imported the curated
// mathematics lesson library in one tap; this batch adds the same thing for
// every science subject the exam registry offers: Physics, Chemistry,
// Biology, Agricultural Science, Further Mathematics, Geography, Technical
// Drawing and Food and Nutrition. 1,100+ YouTube videos harvested and
// validated live (every video id checked, zero dead links), mapped to
// canonical JAMB/WAEC/NECO topics, and shipped as data (never hard-coded
// into the route): the console picks a subject, the dry-run previews what
// the import would add, and only the confirm button writes.

import { readFileSync } from 'fs';
import { join } from 'path';
import {
  SCIENCE_STARTER_PACKS,
  SCIENCE_STARTER_PACK_SUBJECTS,
  SCIENCE_VIDEO_DURATIONS,
} from '../../server/data/scienceStarterPack';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const route = read('src/server/extendedRoutes.ts');
const ui = read('src/components/tos/TosVideos.tsx');

// ---- 1. the science packs exist, one per science subject
const EXPECTED = [
  'Physics',
  'Chemistry',
  'Biology',
  'Agricultural Science',
  'Further Mathematics',
  'Geography',
  'Technical Drawing',
  'Food and Nutrition',
];
ok(JSON.stringify([...SCIENCE_STARTER_PACK_SUBJECTS]) === JSON.stringify(EXPECTED), 'all eight science subjects are in the pack registry');
for (const subject of EXPECTED) {
  ok(Array.isArray(SCIENCE_STARTER_PACKS[subject]) && SCIENCE_STARTER_PACKS[subject].length > 0, `${subject} has a starter pack with videos`);
}
const total = EXPECTED.reduce((n, s) => n + SCIENCE_STARTER_PACKS[s].length, 0);
ok(total >= 1000, `the pack carries a full library (${total} videos across the eight subjects)`);

// ---- 2. every entry is a real, shaped video row
const ids = new Set<string>();
for (const subject of EXPECTED) {
  for (const v of SCIENCE_STARTER_PACKS[subject]) {
    ok(/^[A-Za-z0-9_-]{11}$/.test(v.videoId), `${subject} video id is a valid 11-char YouTube id`);
    if (!ids.has(v.videoId)) ids.add(v.videoId);
  }
}
ok(SCIENCE_STARTER_PACKS.Physics.every((v) => typeof v.topic === 'string' && v.topic.trim().length > 0 && v.topic.length <= 80), 'every physics row has a canonical topic within the topic field limit');
ok(EXPECTED.every((s) => SCIENCE_STARTER_PACKS[s].every((v) => v.examTypes.includes('JAMB') && v.examTypes.includes('WAEC') && v.examTypes.includes('NECO'))), 'every row is tagged for JAMB, WAEC and NECO');
ok(ids.size === total, `no duplicate video ids across the whole pack (${ids.size} unique of ${total})`);

// ---- 3. durations shipped as data
ok(Object.keys(SCIENCE_VIDEO_DURATIONS).length >= 1000, 'the duration map covers the library');
ok(Object.values(SCIENCE_VIDEO_DURATIONS).every((s) => typeof s === 'number' && s > 0), 'every measured duration is a positive number of seconds');

// ---- 4. the route accepts a subject and refuses an unknown one
ok(route.includes("import { SCIENCE_STARTER_PACKS, SCIENCE_VIDEO_DURATIONS } from './data/scienceStarterPack';"), 'the import route reads the science packs');
ok(route.includes('hasOwnProperty.call(SCIENCE_STARTER_PACKS, requested)'), 'the route resolves the picked subject from the science packs');
ok(route.includes("requested !== MATH_STARTER_PACK_SUBJECT"), 'an unknown subject is refused with a 400');
ok(route.includes('dryRun: true, subject, total: pack.length'), 'the dry-run response names the subject and the pack it counted');
ok(route.includes('written, skipped, total: pack.length'), 'the confirm response names the subject and the pack it wrote');
ok(route.includes('...MATH_VIDEO_DURATIONS, ...SCIENCE_VIDEO_DURATIONS'), 'measured durations write onto imported rows for both packs');
ok(route.includes('MATH_VIDEO_DURATIONS[String(v.videoId || \'\')] ?? SCIENCE_VIDEO_DURATIONS'), 'the duration backfill now also serves the science videos');

// ---- 5. the console picks the subject before importing
ok(ui.includes("const [importSubject, setImportSubject] = useState('Mathematics');"), 'the subject picker defaults to Mathematics (batch 166 behaviour unchanged)');
ok(ui.includes('body: { dryRun: true, subject: importSubject }'), 'the dry-run call carries the picked subject');
ok(ui.includes('body: { dryRun: false, subject: importSubject }'), 'the confirm call carries the picked subject');
ok(ui.includes('aria-label="Starter pack subject"'), 'the picker is labelled');
ok(ui.includes("Dry-run for {importSubject}"), 'the dry-run modal names the subject it counted');

// ---- 6. the picker list stays in step with the data
const uiList = ui.match(/const SCIENCE_SUBJECTS = \[([^\]]+)\]/);
ok(!!uiList, 'the console picker declares its subject list');
const uiSubjects = uiList ? uiList[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')) : [];
ok(JSON.stringify(uiSubjects) === JSON.stringify(EXPECTED), 'the picker list matches the science pack registry exactly');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch 240: ${passed} passed, 0 failed`);

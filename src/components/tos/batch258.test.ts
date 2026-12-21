// Batch 258: two new starter packs for the video library, English and Civic
// Education. (1) The English pack (126 videos) serves BOTH sides of the
// English Language / Use of English family (batch 253): WAEC/NECO "English
// Language" and JAMB "Use of English" students see the same library through
// the subject family. (2) The Civic Education pack (39 videos) covers the
// WAEC/NECO Civic Education syllabus. Both follow the one-tap dry-run import
// flow: the console lists the subject, the dry-run writes nothing, and only
// the admin's confirm writes to Firestore. Every video id was validated live
// through YouTube's oEmbed endpoint when the pack was harvested, and dead
// links were dropped. Also folds the batch 256 checks (the Learning Resources
// subject filter remembering each student's last pick) into the chain, since
// that batch shipped without its own test file.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'fs';

let passed = 0;
let failed = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; fails.push(msg); }
};

const english = readFileSync('src/server/data/englishStarterPack.ts', 'utf8');
const civic = readFileSync('src/server/data/civicStarterPack.ts', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const console_ = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const timetable = readFileSync('src/components/student-portal/tabs/TimetableTab.tsx', 'utf8');

// --- 1. The pack files are well-formed starter packs ---
for (const [name, src, subjects, packs, exams] of [
  ['english', english, 'ENGLISH_STARTER_PACK_SUBJECTS', 'ENGLISH_STARTER_PACKS', ['JAMB', 'WAEC', 'NECO']],
  ['civic', civic, 'CIVIC_STARTER_PACK_SUBJECTS', 'CIVIC_STARTER_PACKS', ['WAEC', 'NECO']],
] as const) {
  ok(src.includes(`export const ${subjects} =`), `${name}: subject list exported`);
  ok(src.includes(`export const ${packs}: Record<string, StarterVideo[]>`), `${name}: pack map exported`);
  const ids = [...src.matchAll(/videoId: '([A-Za-z0-9_-]{11})'/g)].map((m) => m[1]);
  ok(ids.length >= 30, `${name}: pack carries its videos (${ids.length})`);
  ok(new Set(ids).size === ids.length, `${name}: no duplicate video ids`);
  const topics = [...src.matchAll(/topic: '([^']+)'/g)].map((m) => m[1]);
  ok(topics.length === ids.length && topics.every((t) => t.length > 0), `${name}: every video has a topic`);
  const types = [...src.matchAll(/examTypes: \[([^\]]+)\]/g)].map((m) => m[1]);
  ok(types.length === ids.length && types.every((t) => t.split(', ').every((e) => (exams as readonly string[]).includes(e.replace(/'/g, '')))), `${name}: exam tags valid`);
  ok(!/videoId: ''/.test(src), `${name}: no empty ids`);
}

// --- 2. The subject lists stay in step with the pack keys ---
ok(english.includes("'English Language'") && civic.includes("'Civic Education'"), 'pack subjects named');

// --- 3. The import route serves the new packs ---
ok(routes.includes("import { ENGLISH_STARTER_PACKS } from './data/englishStarterPack';"), 'route imports the english pack');
ok(routes.includes("import { CIVIC_STARTER_PACKS } from './data/civicStarterPack';"), 'route imports the civic pack');
ok(routes.includes('const englishPack = Object.prototype.hasOwnProperty.call(ENGLISH_STARTER_PACKS, requested)'), 'route resolves the english pack');
ok(routes.includes('const civicPack = Object.prototype.hasOwnProperty.call(CIVIC_STARTER_PACKS, requested)'), 'route resolves the civic pack');
ok(routes.includes('!englishPack && !civicPack') && routes.includes('englishPack || civicPack'), 'route gate and resolution include both packs');

// --- 4. The console dropdown lists both subjects ---
ok(console_.includes("const ENGLISH_SUBJECTS = ['English Language'];"), 'console lists the english pack');
ok(console_.includes("const CIVIC_SUBJECTS = ['Civic Education'];"), 'console lists the civic pack');
ok(console_.includes('ENGLISH_SUBJECTS.map') && console_.includes('CIVIC_SUBJECTS.map'), 'console dropdown renders both');

// --- 5. Batch 256 regression: the subject filter remembers the last pick ---
// Realigned in batch 289: the shared pick became two independent picks, one
// for Study materials and one for Video classes, each saved under its own
// per-student device key (the old shared key still seeds both once).
ok(timetable.includes("return uid ? `tos:learning-subject:${uid}` : 'tos:learning-subject';"), 'filter memory keys the pick per student');
ok(timetable.includes("readLearningSubject('materials')") && timetable.includes("readLearningSubject('videos')"), 'filter memory restores each pick on its own');
ok(timetable.includes("learningSubjectStorageKey('materials'), next)") && timetable.includes("learningSubjectStorageKey('videos'), next)"), 'filter memory saves every pick under its own key');
ok(timetable.includes('materialsSubject, setMaterialsSubject') && timetable.includes('videosSubject, setVideosSubject'), 'both filter states stay in the component');
ok(timetable.includes("catch { return 'All'; }"), 'a stale pick falls back to All');

// --- 6. No batch 259 markers in the guarded sources ---
// Realigned in batch 259: the scan reads the guarded source files (the chain
// convention) instead of the tos test directory, so a newer batch's own test
// file landing no longer trips this guard.
let newer = 0;
for (const f of ['components/tutor-portal/tabs/AssessmentTab.tsx', 'components/academics/CBTManager.tsx', 'components/academics/SubjectsManager.tsx', 'components/students/StudentsList.tsx', 'lib/examSubjects.ts']) {
  const d = readFileSync(`src/${f}`, 'utf8');
  if (/Batch\s*259/.test(d)) newer += 1;
}
ok(newer === 0, 'no batch 259 refs');

console.log(`batch258: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }

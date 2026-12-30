// Batch 1076: the practice bank publishes one file per exam type AND subject.
// Cloudinary's free plan caps a single file at 10 MB and the jamb file now
// sits at 9.7 MB against it, so every publish would fail mid-upload. The
// split now runs per subject: each subject carries its own
// questionbank_practice_v{N}_{examType}_{subject} file, the meta map keys
// every file by "examType::subject", and the two differently named subjects
// that slug to the same string get a counter suffix so neither ever
// overwrites the other's file. The readers are untouched: they merge every
// file in the map back into one bank, so a per-subject map reads the same
// as the per-exam-type map did.
// (1) Both publishers (the door publish and the console publish) group the
//     live questions by "examType::subject", stamp each payload with its
//     subject, carry the subject through the dry-run file list, the publish
//     record and the verification errors, and name each file
//     questionbank_{kind}_v{N}_{examType}_{subjectSlug}.
// (2) The meta map, the pointer and the three client readers keep their
//     shape; the readers still merge every file the pointer lists.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const door = read('src/server/foDbProxy.ts');
ok(door.includes('const key = `${String(q.examType || "jamb")}::${String(q.subject || "")}`;'), 'the door publish groups the live questions by exam type and subject');
ok(door.includes('const subjectSlug = (s: string) =>'), 'the door publish slugs the subject into the file name');
ok(door.includes('const usedSlugs: Record<string, Set<string>> = {};'), 'the door publish guards slug collisions');
ok(door.includes('questionbank_practice_v${version}_${et}_${slug}'), 'each subject carries its own door file name');
ok(door.includes('examType: et, subject, bodyText'), 'the door payloads carry their subject');
ok(door.includes('files: payloads.map((p) => ({ examType: p.examType, subject: p.subject,'), 'the door dry run lists every subject file');
ok(door.includes('filesOut.push({ examType: p.examType, subject: p.subject, publicId: p.publicId, fileUrl, count: p.count });'), 'the door publish record carries every subject file');
ok(door.includes('filesMap[`${f.examType}::${f.subject}`] = f.fileUrl;'), 'the door meta map keys every file by exam type and subject');
ok(door.includes('files: filesOut.map((f) => ({ examType: f.examType, subject: f.subject,'), 'the door publish history lists every subject file');
ok(door.includes('The published ${p.examType} ${p.subject || "(no subject)"} file'), 'the door verification errors name the subject file');

const consolePub = read('src/server/questionBankRoutes.ts');
ok(consolePub.includes('const key = `${String((q as any).examType || \'jamb\')}::${String((q as any).subject || \'\')}`;'), 'the console publish groups the live questions by exam type and subject');
ok(consolePub.includes('const subjectSlug = (s: string) =>'), 'the console publish slugs the subject into the file name');
ok(consolePub.includes('const usedSlugs: Record<string, Set<string>> = {};'), 'the console publish guards slug collisions');
ok(consolePub.includes('questionbank_${kind}_v${version}_${et}_${slug}'), 'each subject carries its own console file name');
ok(consolePub.includes('examType: et, subject, bodyText'), 'the console payloads carry their subject');
ok(consolePub.includes('filesOut.push({ examType: p.examType, subject: p.subject, publicId: p.publicId, fileUrl: etUrl, count: p.count });'), 'the console publish record carries every subject file');
ok(consolePub.includes('filesMap[`${f.examType}::${f.subject}`] = f.fileUrl;'), 'the console meta map keys every file by exam type and subject');
ok(consolePub.includes('files: filesOut.map((f) => ({ examType: f.examType, subject: f.subject,'), 'the console publish history lists every subject file');
ok(consolePub.includes('The uploaded ${p.examType} ${p.subject || "(no subject)"} ${kind} file'), 'the console verification errors name the subject file');

const pointer = read('src/server/extendedRoutes.ts');
ok(pointer.includes("files: d.currentFiles && typeof d.currentFiles === 'object' ? d.currentFiles : null,"), 'the pointer still serves the per-file map');

const loader = read('src/lib/bankLoader.ts');
ok(loader.includes('Batch 1076: the published bank ships one file per exam type AND subject'), 'the loader comment names the per-subject split');
ok(loader.includes('Object.values(pointer.files)'), 'the shared reader still merges every file the pointer lists');
ok(loader.includes('pointer.fileUrl ? [pointer.fileUrl] : []'), 'the shared reader keeps the single-file fallback');

if (fails.length) { console.error('batch1076 FAIL'); fails.forEach((f) => console.error(' - ' + f)); process.exit(1); }
console.log(`batch1076 ok: ${pass} checks`);

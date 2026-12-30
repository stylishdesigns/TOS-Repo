// Batch 1019: the practice bank publishes one file per exam type.
// Cloudinary's free plan caps a single file at 10 MB and the whole bank
// (22,870 questions with the new drafts in) passes it, so each exam type
// now carries its own questionbank_practice_v{N}_{jamb|waec_neco} file.
// (1) Both publishers (the door publish and the console publish) group the
//     live questions by exam type, guard each file at the 9.5 MB cap, and
//     upload every file with the no-overwrite retry name before anything
//     is stamped or recorded; the meta doc keeps currentFileUrl for older
//     readers and gains currentFiles.
// (2) The bank pointer serves the per-type map beside the old fileUrl, and
//     the three client readers merge the files back into one bank through
//     the shared fetchPublishedBankPayload helper, falling back to the
//     single-file path when no map exists.
import { existsSync, readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const door = read('src/server/foDbProxy.ts');
ok(door.includes('const groups: Record<string, any[]> = {};'), 'the door publish groups the live questions by exam type');
ok(door.includes('questionbank_practice_v${version}_${et}'), 'each exam type carries its own door file name');
ok(door.includes("The ${et} ${subject || \"(no subject)\"} practice file is ${(bodyBytes / 1024 / 1024).toFixed(1)} MB"), 'the door guard names the file that passes the cap');
ok(door.includes('filesMap[`${f.examType}::${f.subject}`] = f.fileUrl;'), 'the door writes the per-type file map');
ok(door.includes('currentFiles: filesMap,'), 'the door meta doc carries currentFiles');
ok(door.includes('files: filesOut.map'), 'the door publish record lists every file');
ok(door.includes('files: filesMap,'), 'the door response lists the file map');
ok(!door.includes('`questionbank_practice_v${version}`\n'), 'the door no longer writes a single whole-bank file');

const consolePub = read('src/server/questionBankRoutes.ts');
ok(consolePub.includes('questionbank_${kind}_v${version}_${et}'), 'the console publish splits its practice file by exam type too');
ok(consolePub.includes('currentFiles: filesMap,'), 'the console meta doc carries currentFiles');
ok(consolePub.includes('files: filesOut.map'), 'the console publish record lists every file');

const pointer = read('src/server/extendedRoutes.ts');
ok(pointer.includes("files: d.currentFiles && typeof d.currentFiles === 'object' ? d.currentFiles : null,"), 'the pointer serves the per-type file map');

const loader = read('src/lib/bankLoader.ts');
ok(loader.includes('export async function fetchPublishedBankPayload'), 'the shared reader exists');
ok(loader.includes('Object.values(pointer.files)'), 'the shared reader merges the per-type files');
ok(loader.includes('pointer.fileUrl ? [pointer.fileUrl] : []'), 'the shared reader falls back to the single file');
ok(loader.includes("payload?.format !== 'tos-questionbank'"), 'every merged file is validated before use');
ok(loader.includes("reads.some((p) => !p)"), 'a failed file read aborts the whole merge');

const classes = read('src/components/student-portal/tabs/classes/utils/practice.ts');
ok(classes.includes('fetchPublishedBankPayload'), 'the classes practice reads the split files');

const practice = read('src/components/student-portal/tabs/StudentPractice.tsx');
ok(practice.includes('fetchPublishedBankPayload'), 'the practice tab reads the split files');
ok(practice.includes('files?: Record<string, string> | null;'), 'the pointer type carries the file map');
ok(!practice.includes('fetch(pointer.fileUrl)'), 'the practice tab no longer fetches one whole-bank file');

// the chain's horizon
ok(existsSync('src/components/tos/batch1019.test.ts'), 'batch1019.test.ts exists');

console.log(`batch1019: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

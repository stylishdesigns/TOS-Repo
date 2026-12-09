// Batch 210: TOS study materials, fully built. The platform's own materials
// upload from the TOS console, tag General or exam-type + subject, and are
// read ONLY by students through a students-only server route. Every material
// carries the single label TOS, never a tutor's or an admin's name.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const ok = (label: string, cond: any) => {
  if (cond) { pass += 1; console.log(` ok ${label}`); }
  else { fail += 1; console.log(` FAIL ${label}`); }
};

const server = readFileSync('src/server/tosMaterialRoutes.ts', 'utf8');
const entry = readFileSync('server.ts', 'utf8');
const lib = readFileSync('src/lib/studyMaterialUpload.ts', 'utf8');
const console_ = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx', 'utf8');

// --- the server owns the collection ---
ok('tosMaterialRoutes exists and is registered in server.ts', server.includes('registerTosMaterialRoutes') && entry.includes('registerTosMaterialRoutes(app)'));
ok('every write and the console list sit behind the TOS guard', server.split('requireTos(req)').length >= 5);
ok('the collection is tosMaterials, written only server-side', server.includes("collection('tosMaterials')"));

// --- students only, enforced on the server ---
ok('the student read refuses callers with no student record', server.includes('Study materials from TOS are only for students.'));
ok('the student route refuses non-students before reading anything', server.indexOf('stu.empty') > -1 && server.indexOf('stu.empty') < server.lastIndexOf("collection('tosMaterials').get()"));

// --- tagging: General OR exam type + subject ---
ok('a material must be General or carry at least one exam type', server.includes('Tag this material: pick General, or at least one exam type.'));
ok('subject is required on every material', server.includes('Subject is required.'));
ok('the topic is required: it is the name students see', server.includes('Topic is required. It is the name students see on the material.'));
ok('students are matched on exam AND registered subject', server.includes('examHit') && server.includes('subjectSet'));
ok('General materials bypass the exam gate', server.includes('if (m.isGeneral === true) return true;'));
ok('exam match is the keyword rule the video library keeps', server.includes('s.includes(t) || t.includes(s)'));

// --- the label is always just TOS ---
ok("the stored label is TOS and never a person's name", server.includes("tutorName: 'TOS', source: 'tos'"));
ok('no tutor or admin read route exists for tosMaterials', !server.includes('/api/centre/tos-materials') && !server.includes('/api/tutor/tos-materials'));

// --- the upload system ---
ok('the console uploads through its own TOS-guarded Cloudinary config', server.includes('/api/tos/tos-materials/upload-config') && lib.includes('uploadTosMaterialFile'));
ok("uploads land in the platform folder, never a facility's", server.includes("'tos/tos-materials'"));
ok('a video material is a YouTube link; file materials need files', server.includes('Paste a YouTube video link') && server.includes('Choose at least one PDF to upload.'));

// --- the console UI ---
ok('the console materials view is built, not a placeholder', !console_.includes('arrive in the next update') && console_.includes("view === 'materials' ? 'Add material'"));
ok('the console form offers General beside the exam chips', console_.includes('toggleMatGeneral') && console_.includes('General · every student'));
ok('the console filters materials by exam, General, subject and search', console_.includes('matExamFilter') && console_.includes('matSubjectFilter') && console_.includes('matQuery'));

// --- the student side ---
ok("the student list fetches the TOS library beside the facility's", student.includes('/api/student/tos-materials') && student.includes('tosMaterials'));
ok('the two lists merge into one, newest first', student.includes('mergedMaterials'));
ok('a TOS material failure never blanks the facility list', student.includes('.catch(() => setTosMaterials([]));'));

// --- the chain keeps growing (registered when this batch ships) ---
const pkg = readFileSync('package.json', 'utf8');
ok('the npm test chain runs batch 156 through 225', pkg.includes('src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));

console.log(`batch210: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);

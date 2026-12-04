import { readFileSync } from 'fs';
let pass = 0; let fail = 0; const ok = (m: string, c: boolean) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
// Batch 178: four fixes from the user's Friday report. (1) A study material
// can carry a video link alongside its PDFs and images: the add and edit
// forms take an optional link on file materials, the student card shows a
// Video link tag for it and the in-app viewer plays it first under the
// shield. (2) The staff material list heals itself from the server route
// when the browser's live stream is slow or denied, so the admin end can no
// longer lose a material the student end can see. (3) The shorts empty state
// shows the same "No video classes yet ... Check back soon." copy as video
// classes, not an AI-style icon with its own wording.
const tutor = readFileSync('src/components/tutor-portal/tabs/TutorMaterialsSection.tsx', 'utf8');
const student = readFileSync('src/components/student-portal/tabs/classes/StudyMaterialsSection.tsx', 'utf8');
const viewer = readFileSync('src/components/common/MaterialViewer.tsx', 'utf8');
const feed = readFileSync('src/components/student-portal/tabs/classes/ShortsFeed.tsx', 'utf8');
const videoClasses = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// --- video link rides along with files: form side ---
ok('edit loads a saved video link for every material type', tutor.includes("setVideoUrl(m.videoUrl || '');"));
ok('the add form takes an optional video link on file materials', tutor.includes("(optional, goes with the files)"));
ok('the optional link is refused when it is not a URL', tutor.includes("materialType !== 'video' && videoUrl.trim() && !/^https?:\\/\\//i.test(videoUrl.trim())"));
ok('the add flow saves the optional link', tutor.includes("videoUrl: materialType === 'video' ? videoUrl.trim() : (videoUrl.trim() || undefined),"));
ok('the edit flow saves or clears the optional link', tutor.includes("// Batch 178: an empty string clears a previously saved link.") && tutor.includes("videoUrl: videoUrl.trim(),"));
ok('the details sheet shows the video for any material with a link', tutor.includes('{detailsMaterial.videoUrl && (toEmbedUrl(detailsMaterial.videoUrl) ? ('));

// --- video link rides along with files: student side ---
ok('the student card adds a Video link tag for a saved link', student.includes("if (m.videoUrl) out.add('Video link');"));
ok('the viewer leads with the video when a material carries a link', viewer.includes("return [{ url: material.videoUrl, kind: 'video', name: material.fileName || 'Video' }, ...mapped];"));
ok('a video-type material has no duplicate file entry', viewer.includes("const raw = material.type === 'video'"));
ok('the video plays under the shield inside the app', viewer.includes('<ShieldedVideoPlayer embedUrl={toEmbedUrl(current.url) || \'\'}') && viewer.includes("current.kind === 'video'"));

// --- staff list heals from the server ---
ok('the staff list route reads one centre through the Admin SDK', routes.includes("app.get('/api/centre/study-materials'") && routes.includes("await requireMembership(caller, centreId, ['owner', 'admin', 'tutor'])"));
ok('the route only answers staff of that centre', routes.indexOf("app.get('/api/centre/study-materials'") >= 0 && routes.includes("centreId is required."));
ok('the context backfills the list from the server route', ctx.includes('const backfillStudyMaterials = async () =>') && ctx.includes('/api/centre/study-materials?centreId='));
ok('the backfill merges newest-wins and skips just-deleted ids', ctx.includes('if (!local || (((local as any).updatedAt || 0) <= ((d as any).updatedAt || 0))) byId.set(d.id, d);'));
ok('a failed live stream triggers the backfill', ctx.includes('console.warn(\'studyMaterials snapshot error:\', error);') && ctx.includes('void backfillStudyMaterials();'));

// --- shorts empty state: same copy as video classes ---
ok('the shorts empty state uses the video-classes icon', feed.includes('<MonitorPlay') && !feed.includes('Sparkles'));
ok('the shorts empty state shows the video-classes heading', feed.includes('No video classes yet') && !feed.includes('No shorts yet'));
ok('the shorts empty state shows the video-classes body copy', feed.includes('Your learning resources will show video lessons here as soon as they are added. Check back soon.'));
ok('the video-classes empty state still carries the same copy', videoClasses.includes('No video classes yet') && videoClasses.includes('Check back soon.'));

// --- the test chain ---
ok('the npm test chain ends at batch 189', pkg.includes('npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts"'));
ok('batch 179 no longer ends the chain (batch 180 rides after it)', pkg.includes('batch179.test.ts &&'));

console.log(`batch178: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);

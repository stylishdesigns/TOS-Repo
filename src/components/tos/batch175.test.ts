/**
 * Batch 175 checks: the academic-details editor lists a ticked programme's
 * subjects OUT beneath its checkbox row (no dropdown); the study-material
 * upload picker follows the material type (a PDF material opens the picker
 * straight on PDF files, an image material on images) for the tutor portal
 * AND the admin portal (ResourcesManager shares the same section); and video
 * links inside study materials play embedded in the app behind the same
 * shield as the video-resources player, in the student viewer and the tutor
 * preview, never out to the video site.
 * Run: npx tsx src/components/tos/batch175.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

// --- Academic details: subjects listed out, no dropdown ---
const moreTab = read('../student-portal/tabs/MoreTab.tsx');
ok(!moreTab.includes('acadOpenProgramme'), 'the subject-dropdown state is gone');
ok(moreTab.includes('Pick your subjects'), 'each ticked programme lists its subjects out beneath it');
ok(moreTab.includes("onClick={() => toggleAcadSubject(p.name, sub, cap)}"), 'the listed chips still wire the capped toggle');
ok(moreTab.includes('Tick each programme you sit, then pick its subjects from the list under it.'), 'the card asks for picks from the list');
ok(moreTab.includes('Each ticked programme above lists its subjects out; tap the ones you sit.'), 'the registered summary explains the listed-out layout');
ok(moreTab.includes('>Registered Subjects<'), 'the read-only registered summary card stays as it is');
ok(moreTab.includes('{on ? <Check className="w-3 h-3" /> : null}{sub}'), 'picked subjects carry the app check chip');
ok(moreTab.includes('No subjects listed for this programme yet.'), 'a programme with no subjects still says so');

// --- Materials: the picker follows the material type (both portals share this section) ---
const tutor = read('../tutor-portal/tabs/TutorMaterialsSection.tsx');
ok(tutor.includes("materialType === 'pdf' ? 'application/pdf,.pdf'"), 'a PDF material opens the picker straight on PDF files');
ok(!tutor.includes("accept={'.pdf,application/pdf"), 'the old mixed pdf+image picker is gone');
ok(tutor.includes("'.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,image/jpeg"), 'an image material opens the picker on images');
ok(tutor.includes("from '../../common/ShieldedVideoPlayer'"), 'the tutor preview plays video links inside the app');
ok(!tutor.includes('allowFullScreen'), 'the tutor preview never hands fullscreen back to YouTube');
ok(tutor.includes('Open video link'), 'non-embeddable links keep the open-out fallback');

// --- Materials viewer: embedded playback behind the shield ---
const mv = read('../common/MaterialViewer.tsx');
ok(mv.includes('<ShieldedVideoPlayer embedUrl={toEmbedUrl(current.url)'), 'the student viewer plays video links embedded');
ok(!mv.includes('allowFullScreen'), 'the embedded player owns fullscreen, not YouTube');

const svp = read('../common/ShieldedVideoPlayer.tsx');
ok(svp.includes("height: '46%'"), 'the shield covers the title and channel row on top');
ok(svp.includes("height: '25%'"), 'the bottom band covers the copy-link and suggested-video rows');
ok(svp.includes('enablejsapi=1'), 'the player runs with the YouTube JS API so the end screen is caught');
ok(svp.includes('Watch again'), 'a finished video gets the Watch again overlay instead of suggested cards');
ok(svp.includes("top: '46%', height: '24%', right: 0, width: '24%'"), 'full screen keeps play/pause live while the action rail is shielded');
ok(svp.includes('video-fs-wrap'), 'full screen stretches the player like the video-resources player');
ok(svp.includes('rel=0'), 'the player keeps suggested cards to the same channel');

// --- Chain ---
const pkg = read('../../../package.json');
ok(pkg.includes('npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');

console.log(`batch175: ${passed} checks passed`);

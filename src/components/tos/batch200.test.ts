// Batch 200: TikTok is out of the video system; the app is YouTube-only
// again. Batch 192 added TikTok links to the video and shorts registries,
// the study-material embeds and the server routes, and batch 198 fixed the
// save button for them, but TikTok's own embed player spent Dec 7 serving
// "Server error" for valid, embeddable videos, so the integration is
// removed: the add form, the server validation, the materials embeds and
// every hint return to the pre-192 YouTube-only shape. Records saved while
// TikTok was live keep videoKind 'tiktok' and still play through TikTok's
// hosted player, which is why tiktokPlayerUrl stays; new records are
// YouTube-only. The landing pages' TikTok social-link boxes are a
// different feature and stay untouched.
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };

const pkg = readFileSync('package.json', 'utf8');
const vl = readFileSync(join('src', 'lib', 'videoLinks.ts'), 'utf8');
const admin = readFileSync(join('src', 'components', 'tos', 'TosVideos.tsx'), 'utf8');
const student = readFileSync(join('src', 'components', 'student-portal', 'tabs', 'classes', 'VideoClassesSection.tsx'), 'utf8');
const shorts = readFileSync(join('src', 'components', 'student-portal', 'tabs', 'classes', 'ShortsFeed.tsx'), 'utf8');
const materials = readFileSync(join('src', 'components', 'common', 'MaterialViewer.tsx'), 'utf8');
const tutor = readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'TutorMaterialsSection.tsx'), 'utf8');
const server = readFileSync(join('src', 'server', 'extendedRoutes.ts'), 'utf8');
const types = readFileSync(join('src', 'types.ts'), 'utf8');
const landing = readFileSync(join('src', 'landing', 'landingContent.ts'), 'utf8');

// the shared helper: the intake parsers are gone, the legacy player url stays
ok('videoLinks.ts no longer parses TikTok links', !vl.includes('parseTikTokId') && !vl.includes('isTikTokShortLink'));
ok('tiktokPlayerUrl stays for records saved while TikTok was live', vl.includes('export const tiktokPlayerUrl'));

// the admin add-video form is YouTube-only again
ok('the link box has no TikTok kind logic left', !admin.includes('linkKind') && !admin.includes('isTikTokShortLink'));
ok('the save button gate checks the YouTube id again', admin.includes('disabled={busy || !parsedLink || !form.examTypes.length || !form.topic.trim()}'));
ok('the save guard rejects non-YouTube links with the old message', admin.includes('Paste a YouTube video link, like https://www.youtube.com/watch?v=...'));
ok('the label and placeholder are YouTube-only', admin.includes('>YouTube link</label>') && admin.includes('placeholder="https://www.youtube.com/watch?v=..."'));
ok('the not-a-link hint is YouTube-only again', admin.includes('Not a single YouTube video link yet') && !admin.includes('TikTok video link'));
ok('no TikTok preview blocks remain in the form', !admin.includes("linkKind === 'tiktok'") && !admin.includes('TikTok share link detected'));
ok('records saved while TikTok was live still play in the watch pop-up', admin.includes("watching.videoKind === 'tiktok' ? tiktokPlayerUrl(watching.videoId)"));

// the student portals keep legacy TikTok records playable, accept nothing new
ok('the student player still plays legacy TikTok records', student.includes("video.videoKind === 'tiktok' ? tiktokPlayerUrl(video.videoId) : playerUrl(video.videoId)"));
ok('the student list no longer parses TikTok urls', !student.includes('parseTikTokId'));
ok('the shorts feed still plays legacy TikTok shorts', shorts.includes("s.videoKind === 'tiktok' ? tiktokShortPlayerUrl(s.videoId) : shortsPlayerUrl(s.videoId)"));

// materials and the tutor materials form are YouTube-only again
ok('study-material embeds are YouTube-only again', !materials.toLowerCase().includes('tiktok'));
ok('the tutor materials box no longer offers TikTok', !tutor.toLowerCase().includes('tiktok') && tutor.includes('placeholder="https://youtube.com/watch?v=..."'));

// the server validates YouTube-only again
ok('the server no longer resolves TikTok links', !server.includes('resolveVideoLink') && !server.includes('parseTikTokId') && !server.includes('isTikTokShortLink'));
ok('the server holds no TikTok link info left', !server.includes('linkInfo'));
ok('adding a video validates a YouTube link with the old message', server.includes('That link is not a YouTube video link. Paste a link like https://www.youtube.com/watch?v=...'));
ok('adding a short validates a YouTube link with the old message', server.includes('or a youtube.com/shorts/... link.'));
ok('new records carry no TikTok fields', !server.includes('videoKind:') && !server.includes('tiktokUrl'));
ok('the type keeps the legacy TikTok fields for saved records', types.includes("videoKind?: 'youtube' | 'tiktok'") && types.includes('batch 200'));

// the test chain: 192 and 198 are out, 200 is in after 199
ok('batch192 and batch198 tests are gone', !existsSync(join('src', 'components', 'tos', 'batch192.test.ts')) && !existsSync(join('src', 'components', 'tos', 'batch198.test.ts')));
ok('the npm test chain no longer runs batch 192 or 198', !pkg.includes('batch192.test.ts') && !pkg.includes('batch198.test.ts'));
ok('batch 193 follows batch 191 directly in the chain', pkg.includes('batch191.test.ts && npx tsx src/components/tos/batch193.test.ts'));
ok('the npm test chain ends at batch 234', pkg.includes('batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('the landing pages keep their TikTok social-link boxes', landing.includes('socials: { facebook: string; instagram: string; tiktok: string }'));

console.log('batch200: checks done');

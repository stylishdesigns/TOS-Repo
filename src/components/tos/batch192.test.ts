// Batch 192: TikTok joins YouTube across the video registries and players.
// (1) The TOS console link box accepts YouTube and TikTok links, including
// TikTok share short links (vt.tiktok.com / vm.tiktok.com), which the server
// resolves at save time by following the redirect to the /video/<id> it
// lands on. (2) Records carry videoKind and tiktokUrl; YouTube records are
// untouched. (3) The shorts feed and the lesson player embed TikTok through
// TikTok's hosted player; the shield bands keep covering it. (4) TikTok
// shorts pasted into study materials embed inside the app too.
import { readFileSync } from 'fs';

let passed = 0; let failed = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { passed += 1; } else { failed += 1; console.log(`FAIL ${name}`); }
};
const read = (p: string) => readFileSync(p, 'utf8');
const count = (s: string, needle: string) => s.split(needle).length - 1;

const lib = read('src/lib/videoLinks.ts');
const types = read('src/types.ts');
const server = read('src/server/extendedRoutes.ts');
const tos = read('src/components/tos/TosVideos.tsx');
const feed = read('src/components/student-portal/tabs/classes/ShortsFeed.tsx');
const vcs = read('src/components/student-portal/tabs/classes/VideoClassesSection.tsx');
const mv = read('src/components/common/MaterialViewer.tsx');
const tms = read('src/components/tutor-portal/tabs/TutorMaterialsSection.tsx');
const pkg = read('package.json');

// 1. The shared TikTok link helpers.
ok('parseTikTokId is a shared helper', lib.includes('export function parseTikTokId'));
ok('it reads the numeric id from a full TikTok link', lib.includes('/video/') && lib.includes('tiktok.com'));
ok('share short links are recognised as needing a server resolve', lib.includes('export function isTikTokShortLink') && lib.includes('vt.tiktok.com') && lib.includes('vm.tiktok.com'));
ok('the hosted player url builder exists', lib.includes('tiktok.com/player/v1/'));

// 2. The data model carries the kind.
ok('VideoResource carries videoKind', types.includes("videoKind?: 'youtube' | 'tiktok'"));
ok('VideoResource carries tiktokUrl', types.includes('tiktokUrl?: string'));

// 3. The server accepts either platform on all four write routes.
ok('the server imports the shared helpers', server.includes("from '../lib/videoLinks'"));
ok('resolveVideoLink is the single entry point', server.includes('async function resolveVideoLink'));
ok('short links are resolved server-side by following the redirect', server.includes("fetch(url, { redirect: 'follow'"));
ok('both POST routes resolve the link', count(server, "await resolveVideoLink(String(req.body?.youtubeUrl || req.body?.link || ''))") === 2);
ok('both PATCH routes resolve the link', count(server, 'await resolveVideoLink(String(req.body.youtubeUrl))') === 2);
ok('new records store the kind', count(server, 'videoKind: linkInfo.kind') === 2);
ok('TikTok records store the canonical tiktok link', count(server, "{ tiktokUrl: linkInfo.canonical } : {})") === 2);
ok('edits store the kind and clear a stale tiktok link', server.includes("patch.tiktokUrl = linkInfo.kind === 'tiktok' ? linkInfo.canonical : '';"));
ok('the refusal message names both platforms', server.includes('not a YouTube or TikTok video link'));

// 4. The console form takes TikTok and previews it.
ok('the link kind branches on TikTok', tos.includes("isTikTokShortLink(form.link.trim()) ? 'tiktok-short'"));
ok('the form label names both platforms', tos.includes('Video link (YouTube or TikTok)'));
ok('the helper text names the TikTok shape', tos.includes('tiktok.com/@user/video/...'));
ok('edits no longer force a YouTube url onto TikTok records', count(tos, "videoKind: 'tiktok' as const") === 2);
ok('a TikTok link previews through the hosted player', tos.includes('tiktokPlayerUrl(parseTikTokId(form.link)'));
ok('a share short link explains the save-time resolve', tos.includes('TikTok share link detected'));
ok('the console player branches on the kind', tos.includes("watching.videoKind === 'tiktok' ? tiktokPlayerUrl(watching.videoId)"));
ok('saving a share short link refetches the resolved record', tos.includes("linkKind === 'tiktok-short') void load();"));

// 5. The student players.
ok('shorts feed plays TikTok shorts through the hosted player', feed.includes("s.videoKind === 'tiktok' ? tiktokShortPlayerUrl(s.videoId) : shortsPlayerUrl(s.videoId)"));
ok('the YouTube shorts path is untouched', feed.includes('youtube-nocookie.com/embed/'));
ok('the lesson player branches on the kind', vcs.includes("video.videoKind === 'tiktok' ? tiktokPlayerUrl(video.videoId) : playerUrl(video.videoId)"));
ok('lesson card thumbs fall back to the TikTok parser', vcs.includes('parseTikTokId(v.youtubeUrl)'));

// 6. Study materials embed TikTok shorts.
ok('MaterialViewer embeds TikTok links through the hosted player', mv.includes('const tt = parseTikTokId(raw)') && mv.includes('tiktokPlayerUrl(tt)'));
ok('the tutor materials hint mentions TikTok', tms.includes('or a TikTok video link'));

// 7. The chain.
ok('the npm test chain ends at batch 199', pkg.includes('npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch192.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch198.test.ts && npx tsx src/components/tos/batch199.test.ts"'));

console.log(`batch192: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

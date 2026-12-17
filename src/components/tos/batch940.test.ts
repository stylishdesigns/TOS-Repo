// Batch 940: the video lessons get a best-performers-first list, the
// YouTube arrangement the console asked for. The student list used to read
// newest-first, so a strong lesson could sit under every newer upload
// however well it performed. Now the server records engagement as students
// watch (one view per player open, one watch-through percent per session),
// scores every video (watch-through weighted above raw opens, completions
// next, a small capped views term, and a freshness floor so a brand-new
// video is never buried before it has numbers), and the student list reads
// best-first. The console gets a read-only performance table so weak
// lessons are spotted by hand, the way the owner reviews videos themselves.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  applyVideoBeacon, clampWatchPct, computeVideoScore, humanViews,
  rankCompare, videoRankConfigFrom, VIDEO_RANK_DEFAULTS,
} from '../../server/videoRanking';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
let passed = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); } passed++; };

// 1. the wire percent is clamped: junk can never poison an average
ok(clampWatchPct(150) === 100, '150 clamps to 100');
ok(clampWatchPct(-5) === 0, '-5 clamps to 0');
ok(clampWatchPct('abc') === 0, 'non-number clamps to 0');
ok(clampWatchPct(66.66) === 66.7, 'keeps one decimal');

// 2. the open beacon counts one view and stamps the first-seen time
const opened = applyVideoBeacon({}, { open: true }, 'now');
ok(opened.views === 1, 'one open = one view');
ok(opened.createdAt === 'now', 'first open stamps createdAt');
ok(opened.watchCount === undefined, 'an open alone records no watch session');

// 3. the watch beacon records the session's furthest reach
const watched = applyVideoBeacon({}, { pct: 80 }, 'now');
ok(watched.watchSum === 80 && watched.watchCount === 1, '80% reach recorded');
ok(!watched.completions, '80% is not a completion');
const finished = applyVideoBeacon({}, { pct: 97 }, 'now');
ok(finished.completions === 1, '95%+ counts as completed');
const junk = applyVideoBeacon({}, { pct: -3 }, 'now');
ok(junk.watchCount === undefined, 'a junk percent records nothing');
const rewatch = applyVideoBeacon({ views: 5, watchSum: 50, watchCount: 1 }, { pct: 50 }, 'now');
ok(rewatch.watchSum === 100 && rewatch.watchCount === 2, 'sessions add up');

// 4. the score: watch-through weighted above clicks, freshness floors the new
const strong = computeVideoScore(
  { views: 200, watchCount: 100, watchSum: 6800, completions: 40 },
  VIDEO_RANK_DEFAULTS,
);
// 0.55 * 0.68 + 0.30 * 0.20 + 0.15 * 1.00 = 0.584
ok(Math.abs(strong - 0.584) < 0.0001, `a strong video scores 0.584, got ${strong}`);
ok(computeVideoScore({}, VIDEO_RANK_DEFAULTS) === 0.5, 'a brand-new video sits at the freshness floor');
const abandoned = computeVideoScore({ views: 300, watchCount: 300, watchSum: 3000, completions: 0 }, VIDEO_RANK_DEFAULTS);
// 0.55 * 0.10 + 0 + 0.15 * 1 = 0.205 -> below the floor? no: 300 views is proven, floor only under 10
ok(Math.abs(abandoned - 0.205) < 0.0001, `an opened-but-abandoned video sinks to 0.205, got ${abandoned}`);
const capped = computeVideoScore({ views: 100000, watchCount: 10, watchSum: 100, completions: 0 }, VIDEO_RANK_DEFAULTS);
ok(Math.abs(capped - 0.205) < 0.0001, 'a huge view count cannot buy back a bad watch-through');

// 5. the ranking comparator: best first, ties keep the incoming order
ok(rankCompare({ rankScore: 0.6 }, { rankScore: 0.9 }) > 0, 'the better score sorts first');
ok(rankCompare({ rankScore: 0.5 }, { rankScore: 0.5 }) === 0, 'a tie keeps the registry order');

// 6. settings-as-data: a partial or broken override falls back per field
const cfg = videoRankConfigFrom({ wWatch: 2, freshMinViews: 'x' });
ok(cfg.wWatch === 1, 'an out-of-range weight clamps to 1');
ok(cfg.freshMinViews === VIDEO_RANK_DEFAULTS.freshMinViews, 'a broken number falls back to its default');
ok(videoRankConfigFrom(null).wViews === VIDEO_RANK_DEFAULTS.wViews, 'no override at all keeps every default');

// 7. the view count reads the way people say it
ok(humanViews(940) === '940', '940 stays 940');
ok(humanViews(1200) === '1.2k', '1200 reads 1.2k');
ok(humanViews(12400) === '12k', '12400 reads 12k');
ok(humanViews(0) === '0', 'zero reads 0 (the card hides it)');

// 8. the server wiring: gated beacon, scored student list, read-only console table
const er = readFileSync(join(root, 'src/server/extendedRoutes.ts'), 'utf8');
ok(er.includes("app.post('/api/student/video-stats'"), 'the beacon route exists');
ok(er.includes("getCaller(req);\n      const videoId = cleanStr(req.body?.videoId"), 'the beacon route verifies its caller');
ok(er.includes('computeVideoScore'), 'the student list scores every row');
ok(er.includes('.sort(rankCompare)'), 'the student list sorts best-first');
ok(er.includes("app.get('/api/tos/video-performance'"), 'the console performance route exists');
ok(er.includes("requireTos(req);\n      const videos = await videoRowsCached();\n      let statsMap"), 'the performance route sits behind the TOS gate');
ok(er.includes('videoRankConfigFrom'), 'the weights read from platform settings data');

// 9. the student player beacons open and watch-through
const vcs = readFileSync(join(root, 'src/components/student-portal/tabs/classes/VideoClassesSection.tsx'), 'utf8');
ok(vcs.includes("fetch('/api/student/video-stats'"), 'the player beacons the stats route');
ok(vcs.includes("body: JSON.stringify({ videoId: videoKey, open: true })"), 'one open beacon per session');
ok(vcs.includes('if (state === 0) sendPct(100)'), 'a finished lesson reports 100');
ok(vcs.includes('sentPctRef.current >= p'), 'the percent only ever climbs: no double reports');
ok(vcs.includes('Eye') && vcs.includes('humanViews(v.views)'), 'the card shows its view count');

// 10. the console performance card
const tv = readFileSync(join(root, 'src/components/tos/TosVideos.tsx'), 'utf8');
ok(tv.includes("api('/api/tos/video-performance')"), 'the console fetches the performance table');
ok(tv.includes('Video performance'), 'the performance card is on the videos screen');
ok(tv.includes('avgWatchPct'), 'the table shows average watch-through');
ok(tv.includes('completionPct'), 'the table shows completions');

// 11. chain tail
ok(!existsSync(join(root, 'src/components/tos/batch943.test.ts')), 'no batch 943 yet');

console.log(`ok batch940: ${passed} passed`);

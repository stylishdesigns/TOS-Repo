// Batch 251: the status video gets a playback ladder, the status rings step
// up a size, and the chat DM header shows a bigger picture and name. The
// viewer tries the compressed copy first (it is small and loads fast), and
// when that copy will not load it steps down to the stored original before
// it gives up with the failure message. The per-person rings grow from 104
// to 116 with bigger circles, a bigger middle picture and a bigger middle
// name. The DM header picture grows from 36 to 48 and the DM name from
// text-base to text-lg, while channel and group headers keep their size.

import { readFileSync } from 'fs';
import { join } from 'path';
import { statusVideoSources } from '../../lib/statusMedia';
import { ringLayout } from '../../lib/statusRing';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const tab = read('src/components/student-portal/tabs/StatusTab.tsx');
const chat = read('src/components/student-portal/tabs/ChatTab.tsx');
const lib = read('src/lib/statusMedia.ts');
const ring = read('src/lib/statusRing.ts');

// ---- 1. the playback ladder in the library
{
  const url = 'https://res.cloudinary.com/cu6pmbic/video/upload/v1796820075/tos/status/jipbon76fxoin2hix2rw.mp4';
  const srcs = statusVideoSources(url);
  ok(srcs.length === 2 && srcs[0] === 'https://res.cloudinary.com/cu6pmbic/video/upload/f_mp4,q_auto:eco,w_720/v1796820075/tos/status/jipbon76fxoin2hix2rw.mp4' && srcs[1] === url, 'the ladder tries the compressed copy first and the stored original second');
  ok(statusVideoSources('https://example.com/a.mp4').length === 1 && statusVideoSources('https://example.com/a.mp4')[0] === 'https://example.com/a.mp4', 'a non-Cloudinary address has no compressed copy, so the ladder is just itself');
  ok(statusVideoSources('').length === 0 && statusVideoSources(undefined).length === 0, 'empty inputs stay empty');
}

// ---- 2. the viewer climbs the ladder instead of failing on the first step
ok(tab.includes('statusVideoSources(current.videoUrl)'), 'the viewer builds the ladder for the current video');
ok(tab.includes('src={videoSrc}'), 'the video element plays the current rung of the ladder');
ok(tab.includes('if (videoSrcIdx < videoSources.length - 1) setVideoSrcIdx(videoSrcIdx + 1); else setVideoFailed(true);'), 'an error steps down the ladder before the failure message shows');
ok(tab.includes('setVideoSrcIdx(0);'), 'the ladder restarts at the top of every new update');

// ---- 3. the rings step up a size
ok(tab.includes('const RING_BOX = 116;'), 'the ring box grew from 104 to 116');
ok(tab.includes('w-10 h-10 rounded-full object-cover shrink-0'), "the middle picture grew with it");
ok(tab.includes('w-10 h-10 rounded-full bg-orange-50 text-orange-700'), 'the initials fallback grew with it');
ok(tab.includes('text-[9px] font-black text-slate-900 leading-tight truncate'), 'the middle name grew with it');
ok(tab.includes('Math.max(40, Math.min(64,'), 'the middle name keeps room for the wider ring');
ok(ring.includes('Math.min(34, Math.floor((0.99 * Math.PI * box) / (n + Math.PI)))'), 'the circle cap moved up with the box');
ok(ringLayout(1, 116).every((p) => p.size === 34), 'a single circle now paints at the bigger size');
ok(ringLayout(3, 116).every((p) => p.size === 34), 'a three-circle ring paints at the bigger size');

// ---- 4. the DM header picture and name grew
ok(chat.split('w-12 h-12 rounded-full bg-white/20 text-white flex items-center justify-center text-sm font-black overflow-hidden shrink-0').length === 3, 'both DM headers carry the bigger round picture');
ok(chat.includes("isPersonal ? 'text-lg' : 'text-base'} font-black text-white truncate"), 'the DM name steps up while channel and group names keep their size');

if (failures.length === 0) { console.log(`batch251: ${passed} passed, 0 failed`); process.exit(0); }
console.log(`batch251: ${passed} passed, ${failures.length} failed`); failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1);

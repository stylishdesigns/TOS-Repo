// Batch 246: status videos stopped looking broken on slow connections and
// other people's updates found a new home. On delivery, Cloudinary now serves
// a compressed playback copy and a first-frame poster for every status video
// (the stored upload never changes), the cards show the poster instead of a
// video element, and the viewer plays the compressed copy with the poster
// behind it. The per-person rails are gone: everyone else's updates form one
// ring, every update its own circle in the facility colour until it is seen
// (ash once seen), a tap lands on the exact update that was tapped, and the
// viewer's arrows walk that person's sequence from there.

import { readFileSync } from 'fs';
import { join } from 'path';
import { cloudinaryTransformed, statusVideoSrc, statusVideoPoster } from '../../lib/statusMedia';
import { buildRingEntries, ringLayout } from '../../lib/statusRing';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const tab = read('src/components/student-portal/tabs/StatusTab.tsx');

// ---- 1. delivery transforms exist and do the real work
ok(statusVideoSrc('https://res.cloudinary.com/cu6pmbic/video/upload/v1796820075/tos/status/jipbon76fxoin2hix2rw.mp4') === 'https://res.cloudinary.com/cu6pmbic/video/upload/f_mp4,q_auto:eco,w_720/v1796820075/tos/status/jipbon76fxoin2hix2rw.mp4', 'the playback copy asks Cloudinary for the compressed transform');
ok(statusVideoPoster('https://res.cloudinary.com/cu6pmbic/video/upload/v1796820075/tos/status/jipbon76fxoin2hix2rw.mp4') === 'https://res.cloudinary.com/cu6pmbic/video/upload/so_0,f_jpg/v1796820075/tos/status/jipbon76fxoin2hix2rw.mp4', 'the poster asks for the first frame as a jpg');
ok(cloudinaryTransformed('https://example.com/a.mp4', 'f_mp4') === 'https://example.com/a.mp4', 'non-Cloudinary media is passed through untouched');
ok(statusVideoSrc('') === '' && statusVideoSrc(undefined) === '' && statusVideoPoster(undefined) === undefined, 'empty inputs stay empty');
ok(cloudinaryTransformed('https://res.cloudinary.com/demo/image/upload/cats.jpg', 'w_100') === 'https://res.cloudinary.com/demo/image/upload/w_100/cats.jpg', 'the transform also works for image urls');

// ---- 2. the cards show a poster, not a video element
ok(tab.includes('const poster = statusVideoPoster(videoUrl);'), 'StatusThumb computes the poster for videos');
ok(tab.includes("return <img src={poster} alt=\"\" loading=\"lazy\" className=\"w-full h-full object-cover\" />;"), 'the video card renders the poster img when a poster exists');
ok(tab.includes("preload=\"metadata\"\n        muted"), 'the video element stays as the fallback when no poster can be built');

// ---- 3. the viewer plays the compressed copy with the poster behind it
ok(tab.includes('src={statusVideoSrc(current.videoUrl)}'), 'the viewer video element uses the compressed playback copy');
ok(tab.includes('poster={statusVideoPoster(current.videoUrl)}'), 'the viewer video element carries the poster frame');
ok(!tab.includes('            src={current.videoUrl}\n            autoPlay'), 'the viewer no longer fetches the raw upload as-is');
ok(tab.includes('This video could not be played.'), 'the batch 236 playback failure message stays put');

// ---- 4. the ring: one circle per update, facility colour while unseen
ok(tab.includes('import { buildRingEntries, ringLayout }'), 'the ring helpers are imported');
ok(tab.includes('const ringItems = React.useMemo(() => buildRingEntries(recent, viewed, uid), [recent, viewed, uid]);'), 'the ring is built from recent and viewed with the seen flags');
ok(tab.includes('const StatusRing: React.FC<{ items: (StatusEntry & { seen: boolean })[]; onOpen: (e: StatusEntry) => void }>'), 'the ring renders one component');
ok(tab.includes("style={{ stroke: dimmed ? '#CBD5E1' : 'var(--brand, #EA580C)' }}"), 'an unseen circle wears the facility colour, a seen one ash');
ok(!tab.includes("const ring = dimmed ? '#CBD5E1' : '#EA580C';"), 'the hardcoded orange unseen ring is gone');
ok(tab.includes('<StatusRing items={ringItems} onOpen={(e) => openViewer(e, e.statusId)} />'), 'the ring replaces the rails in the render');
ok(!tab.includes('<StatusRail label="RECENT UPDATES"'), 'the RECENT UPDATES rail no longer renders');
ok(!tab.includes('<StatusRail label="VIEWED"'), 'the VIEWED rail no longer renders');
ok(tab.includes('Updates from your centre</p>'), 'the ring carries its own heading');
ok(tab.includes('const live = items.filter((it) => it.expiresAt > now);'), 'expired updates leave the ring at once');

// ---- 5. a tap lands on the exact update; the WhatsApp rule stays as the fallback
ok(tab.includes('const openViewer = (entry: StatusEntry, startStatusId?: string) => {'), 'openViewer takes an explicit start update');
ok(tab.includes('startStatusId && seed.some((s) => s.statusId === startStatusId)'), 'an explicit start only applies when the seed holds it');
ok(tab.includes(': (firstUnseen || seed[0])?.statusId;'), 'without a pick the first-unseen rule stands');
ok(tab.includes('onPress={() => onOpen(it)}'), 'each ring circle opens its own update');

// ---- 6. the ring layout helpers do the real geometry
{
  const entries = buildRingEntries(
    [
      { statusId: 'a1', uid: 'uB', centreId: 'c1', at: 3000, expiresAt: 9000, kind: 'text', text: 'b-new', name: 'Bola', username: 'b' },
      { statusId: 'a0', uid: 'uB', centreId: 'c1', at: 2000, expiresAt: 9000, kind: 'text', text: 'b-old', name: 'Bola', username: 'b' },
      { statusId: 'me1', uid: 'me', centreId: 'c1', at: 4000, expiresAt: 9000, kind: 'text', text: 'mine', name: 'Me', username: 'me' },
    ],
    [{ statusId: 'z9', uid: 'uC', centreId: 'c1', at: 1000, expiresAt: 9000, kind: 'text', text: 'c-seen', name: 'Chidi', username: 'c' }],
    'me',
  );
  ok(entries.length === 3, 'one circle per update across everyone, own updates excluded');
  ok(entries[0].statusId === 'a1' && entries[1].statusId === 'a0' && entries[2].statusId === 'z9', 'newest first, then older, then seen');
  ok(entries[0].seen === false && entries[2].seen === true, 'the seen flag rides each entry');
  const dup = buildRingEntries(
    [{ statusId: 'x', uid: 'uB', centreId: 'c1', at: 3000, expiresAt: 9000, kind: 'text', text: 'x', name: 'B', username: 'b' }],
    [{ statusId: 'x', uid: 'uB', centreId: 'c1', at: 3000, expiresAt: 9000, kind: 'text', text: 'x', name: 'B', username: 'b' }],
    'me',
  );
  ok(dup.length === 1, 'a status in both lists stays one circle');
}
{
  const one = ringLayout(1, 320);
  ok(one.length === 1 && one[0].size === 56 && Math.abs(one[0].x - 160) < 0.01 && Math.abs(one[0].y - 160 + (160 - 28)) < 0.01, 'a single circle sits centred at the top');
  const twelve = ringLayout(12, 320);
  ok(twelve.every((p) => p.size === 44), 'the circles shrink as the ring grows');
  const ids = new Set(twelve.map((p) => `${p.x.toFixed(2)}:${p.y.toFixed(2)}`));
  ok(ids.size === 12, 'every slot holds exactly one circle');
  const first = ringLayout(8, 320)[0];
  ok(Math.abs(first.x - 160) < 0.01 && first.y < first.x, "the ring starts at 12 o'clock");
  const big = ringLayout(20, 320);
  ok(big.every((p) => p.size === 36), 'a crowded ring shrinks further');
}

// ---- 7. the old per-person grouping survives for its test contract
ok(tab.includes('const railGroups = (wanted:'), 'railGroups stays defined for the batch 234 contract');
ok(tab.includes('label: string; groups: { key: string;'), 'StatusRail keeps its props contract');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch246: ${passed} passed, 0 failed`);

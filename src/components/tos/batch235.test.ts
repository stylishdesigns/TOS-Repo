// Batch 235: the status viewer opens like WhatsApp and never jumps back, the
// My status rows show what was posted, tutors get their real profile
// pictures on the status tab, and a status video that will not play says so.
//
// The user's report: with three or four statuses up, tapping a person's
// status showed the recent one and then reverted to an older one; the My
// status row showed the poster's profile picture instead of the posted
// photo; the tutor's own row showed initials before any post and kept
// initials in the Tutor Spotter; and status videos never loaded at all.

import { readFileSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const p = (rel: string) => readFileSync(join(root, rel), 'utf-8');

const tab = p('src/components/student-portal/tabs/StatusTab.tsx');
const server = p('src/server/chatRoutes.ts');
const pkg = readFileSync(join(root, 'package.json'), 'utf-8');

// ---- 1. the viewer is anchored to the update it is showing, by id
ok(tab.includes('const [currentId, setCurrentId] = useState<string | null>'), 'the viewer keeps its place as an update id, not an index');
ok(tab.includes('const idx = statuses ? statuses.findIndex((s) => s.statusId === currentId) : -1;'), 'the position is derived from the anchored id');
ok(!tab.includes('setIdx'), 'the old index setter is gone from the status tab');
ok(tab.includes('setCurrentId(statuses[idx - 1].statusId)'), 'tap back moves by update id');
ok(tab.includes('setCurrentId(statuses[idx + 1].statusId)'), 'tap forward moves by update id');

// ---- 2. the full-list merge can no longer move the viewer
ok(tab.includes('const prev = statusesRef.current;'), 'the merge reads the live list through a ref');
ok(tab.includes('out.sort((a, b) => a.at - b.at);'), 'the merged list still lands in posting order');
ok(tab.includes('wantFirstUnseen.current = false;\n    if (idx + n >= total) onClose();'), 'advancing releases the pickup');

// ---- 3. WhatsApp pickup: first unseen, or the first when all seen
ok(tab.includes('const seenSet = React.useMemo(() => new Set<string>(seenIds || []), [seenIds]);'), 'the viewer holds the ids the caller has already seen');
ok(tab.includes('const first = merged.find((s) => !seenSet.has(s.statusId)) || merged[0];'), 'the pickup lands on the first unseen update, or the first when all seen');
ok(tab.includes('if (wantFirstUnseen.current && !mine && merged.length)'), 'the pickup only runs before the viewer has moved and never on the owner');
ok(tab.includes('const seen = viewed\n      .filter((o) => o.uid === entry.uid && (o.centreId || \'\') === (entry.centreId || \'\'))'), 'openViewer collects this person\'s seen update ids');
ok(tab.includes('startStatusId: (firstUnseen || seed[0])?.statusId,'), 'opening starts from the first unseen update in the seed');
ok(tab.includes('seenIds: seen,'), 'the seen ids ride along to the viewer');
ok(tab.includes('seenIds={viewer.seenIds}'), 'the viewer receives the seen ids');

// ---- 4. the My status rows show what was posted
ok(tab.includes('<StatusThumb kind={m.kind} photoUrl={m.photoUrl} videoUrl={m.videoUrl} bg={m.bg} />'), 'the posted row icon is the photo, a video frame, or the text background');
ok(tab.split('me?.avatar ? (').length === 2, 'the profile picture only leads when nothing is posted (the empty row)');

// ---- 5. status videos say what is happening
ok(tab.includes('preload="auto"'), 'the viewer video asks for the full file up front');
ok(tab.includes('onCanPlay={() => setMediaLoaded(true)}'), 'the spinner clears as soon as the video can play');
ok(tab.includes('onError={() => setVideoFailed(true)}'), 'a video that cannot be fetched is marked failed');
ok(tab.includes('!mediaReady && !videoFailed'), 'the spinner stands down when the video failed');
ok(tab.includes('The video is still loading...'), 'a slow video admits it is still loading');
ok(tab.includes('This video could not be played.'), 'a failed video says so instead of spinning forever');
ok(tab.includes('if (!current || current.kind !== \'video\' || mediaLoaded) return;'), 'the slow-loading note waits for a video that has not loaded');

// ---- 6. the tutor's real profile picture reaches the staff status tab
ok(server.includes('async function staffDisplayProfile(caller: Caller)'), 'the staff profile helper exists');
const prof = server.slice(server.indexOf('async function staffDisplayProfile'), server.indexOf('async function staffDisplayName'));
ok(prof.includes("collection('tutors').where('uid', '==', caller.uid)"), 'a tutor is looked up by uid when the admins miss');
ok(prof.includes("collection('tutors').where('email', '==', cleanStr(caller.email, 120).toLowerCase())"), 'a tutor is looked up by email as the fallback');
ok(prof.includes("cleanStr(d.avatar || d.photoUrl, 400)"), 'the tutor picture is read the same way the admins picture is');

// ---- 7. chain discipline
ok(pkg.includes('npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'batch 235 is registered in the npm test chain');
ok(!pkg.includes('batch238.test.ts &&'), 'no newer batch claims the chain');

console.log(`batch235: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }

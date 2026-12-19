// Batch 264: the ring wears the poster's name. The name no longer sits under
// the picture in the middle: it rides a circular path around the outside of
// the whole ring, so every poster is recognisable at a glance even when the
// pictures look alike. The name wears the facility colour while the person
// has anything unseen, ash once every update is seen, and the middle picture
// grows to fill the space the name left (initials only when they have no
// picture). The rings line up two per row on the phone now that each carries
// its name band, three on wider screens; the packed circle layout, the tap
// rules and the My status rows all stay as they were.

import { readFileSync } from 'fs';
import { buildRingGroups, ringLayout } from '../../lib/statusRing';

let passed = 0;
let failed = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => {
  if (cond) { passed += 1; } else { failed += 1; fails.push(msg); }
};

const tab = readFileSync('src/components/student-portal/tabs/StatusTab.tsx', 'utf8');
const lib = readFileSync('src/lib/statusRing.ts', 'utf8');

// ---- 1. the name rides a circular path around the ring, not the middle
ok(tab.includes('<svg viewBox={`0 0 ${RING_OUT} ${RING_OUT}`} className="absolute inset-0 w-full h-full" aria-hidden="true">'), 'the name rides an svg ring around the outside of the circles');
ok(tab.includes('<path id={pathId} d={RING_NAME_PATH} />'), 'the circular name path is defined once per ring');
ok(tab.includes('<textPath href={`#${pathId}`} startOffset="50%">{group.name}</textPath>'), 'the poster\'s full name rides the circular path, centred at the top');
ok(tab.includes('textAnchor="middle"'), 'the name is centred on its arc');
ok(tab.includes('const RING_NAME_R = 64;'), 'the name band sits clear of the circles outer rim');
ok(tab.includes('A ${RING_NAME_R},${RING_NAME_R} 0 1 1'), 'the name path arcs over the top of the ring');
ok(!tab.includes('text-[9px] font-black text-slate-900 leading-tight truncate'), 'the old middle name is gone');
ok(!tab.includes('nameMax'), 'the old middle-name width clamp is gone');

// ---- 2. the name colours with the person's seen state
ok(tab.includes('const allSeen = !group.entries.some((it) => !it.seen);'), 'the ring knows when every update is seen');
ok(tab.includes("style={{ fill: allSeen ? '#CBD5E1' : 'var(--brand, #EA580C)' }}"), 'an unseen name wears the facility colour, a fully seen one ash');

// ---- 3. the middle picture grows to fill the space the name left
ok(tab.includes('w-12 h-12 rounded-full object-cover shrink-0'), 'the middle picture grew with the name moved out');
ok(tab.includes('{initials(group.name)}'), 'a person without a picture still falls back to their initials');
ok(tab.includes('title={group.name}'), 'the ring still names the person it opens on hover');

// ---- 4. the ring grows to carry the name band; two per row on the phone
ok(tab.includes('const RING_OUT = 148;'), 'the ring grows to carry the name band');
ok(tab.includes('const RING_PAD = (RING_OUT - RING_BOX) / 2;'), 'the circle layout keeps its own box inside the outer ring');
ok(tab.includes('const RING_BOX = 116;'), 'the packed circle layout stays phone-sized');
ok(tab.includes('grid grid-cols-2 gap-2 sm:grid-cols-3'), 'the rings line up two per row on the phone, three on wider screens');
ok(tab.includes('left: s.x - s.size / 2 + RING_PAD, top: s.y - s.size / 2 + RING_PAD'), 'the circles keep their packed positions inside the grown ring');
ok(tab.includes('const pathId = `st-ring-name-${group.key.replace(/[^a-zA-Z0-9]/g, \'-\')}`'), 'each ring names its own path so the arcs never collide');

// ---- 5. everything that was settled stays settled
ok(tab.includes('const PersonRing: React.FC<{ group: RingGroup<StatusEntry>; now: number; onOpen: (e: StatusEntry, startStatusId?: string) => void }>'), 'each person renders their own ring component');
ok(tab.includes('onClick={() => onOpen(firstUnseen)}'), 'tapping the middle opens that person first unseen');
ok(tab.includes('onPress={() => onOpen(it, it.statusId)}'), 'each circle opens the exact update it shows');
ok(tab.includes("aria-label={`Open ${group.name}'s statuses`}"), 'the ring names the person it opens');
ok(tab.includes('const ringGroups = React.useMemo(() => buildRingGroups(recent, viewed, uid), [recent, viewed, uid]);'), 'the groups still come from recent and viewed with the seen flags');
ok(tab.includes('<StatusRing groups={ringGroups} onOpen={openViewer} />'), 'the rings still replace the rails in the render');
ok(tab.includes('Updates from your centre</p>'), 'the rings keep their heading');
ok(tab.includes('.filter((it) => it.expiresAt > now)'), 'expired updates leave their person at once');
ok(tab.includes('filter((g) => g.entries.length > 0)'), 'a person whose every update ran out leaves the grid');
ok(tab.includes('const StatusRail: React.FC<{ label: string;'), 'StatusRail keeps its props contract');
ok(tab.includes('const railGroups = (wanted:'), 'railGroups stays defined for the batch 234 contract');
ok(tab.includes('const StatusThumb: React.FC<{ kind: string; photoUrl?: string; videoUrl?: string; bg?: string }>'), 'StatusThumb keeps its contract');

// ---- 6. the helpers keep their tested contracts
ok(lib.includes('export function buildRingGroups'), 'buildRingGroups groups the updates per person');
ok(lib.includes('export function ringLayout'), 'ringLayout keeps the packed geometry');
{
  const groups = buildRingGroups(
    [
      { statusId: 'a1', uid: 'uB', centreId: 'c1', at: 3000, expiresAt: 9000, kind: 'text', text: 'b-new', name: 'Bola', username: 'b', avatar: 'x.png' },
      { statusId: 'a0', uid: 'uB', centreId: 'c1', at: 2000, expiresAt: 9000, kind: 'text', text: 'b-old', name: 'Bola', username: 'b' },
      { statusId: 'me1', uid: 'me', centreId: 'c1', at: 4000, expiresAt: 9000, kind: 'text', text: 'mine', name: 'Me', username: 'me' },
    ],
    [],
    'me',
  );
  ok(groups.length === 1, 'one ring per person, own updates excluded');
  ok(groups[0].entries[0].statusId === 'a1', 'the newest update leads the ring');
  ok(groups[0].name === 'Bola', "the name that rides the arc is the poster's");
}
ok(ringLayout(1, 116).length === 1 && ringLayout(1, 116)[0].size === 34, 'the packed geometry still answers at the phone size');

// ---- guard: no newer batch in the guarded files
let newer = 0;
for (const d of [tab, lib]) {
  if (/Batch\s*26[5-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 265+ refs');

console.log(`batch264: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }

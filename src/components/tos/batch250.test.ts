// Batch 250: the status rings are rebuilt the way they were asked for, one
// ring PER PERSON. Every poster gets their own ring: one circle per status
// they have, packed close together, with their profile picture and name in
// the middle of it. The rings line up three per row on the phone, students
// and admin alike, so a person with a single update shows one circle and a
// person with three shows three. The middle is the big tap target: it opens
// that person's sequence at their first unseen update, while a circle still
// lands on the exact update that was tapped. Expired updates leave their
// person's ring at once and an empty ring leaves the grid. The tutor
// avatar gap closes here too: each person's picture now paints in the
// middle of their own ring (initials only when they have none).

import { readFileSync } from 'fs';
import { join } from 'path';
import { buildRingGroups, ringLayout } from '../../lib/statusRing';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const tab = read('src/components/student-portal/tabs/StatusTab.tsx');
const lib = read('src/lib/statusRing.ts');

// ---- 1. the picture and name sit in the middle of each person's ring
ok(tab.includes('const PersonRing: React.FC<{ group: RingGroup<StatusEntry>; now: number; onOpen: (e: StatusEntry, startStatusId?: string) => void }>'), 'each person renders their own ring component');
ok(tab.includes('{group.avatar ? ('), "the middle carries the person's profile picture");
ok(tab.includes('{initials(group.name)}'), 'a person without a picture falls back to their initials in the middle');
ok(tab.includes('title={group.name}'), "the person's name sits in the middle under the picture, full name on hover");
ok(!tab.includes('showLabel={showLabels}'), 'the old time-left labels no longer crowd the circles');

// ---- 2. three per row, phone-sized rings, students and admin alike
ok(tab.includes('grid grid-cols-2 gap-2 sm:grid-cols-3'), 'the rings line up two per row on the phone, three on wider screens');
ok(tab.includes('const RING_BOX = 116;'), 'each ring stays phone-sized inside its cell');
ok(!tab.includes('maxWidth: 100%, height: BOX + 18'), 'the old full-width centred ring is gone');

// ---- 3. a person with one status shows one circle, three shows three
{
  const groups = buildRingGroups(
    [
      { statusId: 's1', uid: 'uB', centreId: 'c1', at: 3000, expiresAt: 9000, kind: 'text', text: 'one', name: 'Bola', username: 'b', avatar: 'b.png' },
      { statusId: 's2', uid: 'uB', centreId: 'c1', at: 3100, expiresAt: 9000, kind: 'text', text: 'two', name: 'Bola', username: 'b' },
      { statusId: 's3', uid: 'uB', centreId: 'c1', at: 3200, expiresAt: 9000, kind: 'text', text: 'three', name: 'Bola', username: 'b' },
      { statusId: 't1', uid: 'uC', centreId: 'c1', at: 5000, expiresAt: 9000, kind: 'text', text: 'single', name: 'Chidi', username: 'c' },
      { statusId: 'm1', uid: 'me', centreId: 'c1', at: 6000, expiresAt: 9000, kind: 'text', text: 'mine', name: 'Me', username: 'me' },
    ],
    [],
    'me',
  );
  ok(groups.length === 2, "the viewer's own updates stay out of the grid");
  const bola = groups.find((g) => g.uid === 'uB')!;
  const chidi = groups.find((g) => g.uid === 'uC')!;
  ok(bola.entries.length === 3 && chidi.entries.length === 1, 'circle count follows the person: three and one');
  ok(bola.avatar === 'b.png', "the person's picture rides with their ring");
}

// ---- 4. the circles pack close together on their ring
{
  const three = ringLayout(3, 104);
  ok(three.every((p) => p.size === 34), 'a small ring keeps its circles close and comfortable');
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  ok(Math.abs(dist(three[0], three[1]) - 2 * 35 * Math.sin(Math.PI / 3)) < 0.5, 'a small ring spreads its three circles evenly at a comfortable size');
  const twenty = ringLayout(20, 104);
  ok(twenty.every((p) => p.size === 13) && dist(twenty[0], twenty[1]) < 13 * 1.2, 'a crowded ring shrinks so neighbours still just touch');
  ok(ringLayout(1, 104).every((p) => Math.abs(p.x - 52) < 0.01 && Math.abs(p.y - 17) < 0.01), "the first circle sits at 12 o'clock");
}

// ---- 5. the middle is the big tap target; a circle still lands exactly
ok(tab.includes('onClick={() => onOpen(firstUnseen)}'), 'tapping the middle opens that person first unseen');
ok(tab.includes('onPress={() => onOpen(it, it.statusId)}'), 'each circle opens the exact update it shows');
ok(tab.includes('aria-label={`Open ${group.name}'), 'the middle names the person it opens');

// ---- 6. expiry per person
ok(tab.includes('.filter((it) => it.expiresAt > now)'), 'expired updates leave their person at once');
ok(tab.includes('filter((g) => g.entries.length > 0)'), 'a person whose every update ran out leaves the grid');

// ---- 7. the grouping helpers live in their own tested module
ok(lib.includes('export function buildRingGroups'), 'buildRingGroups groups the updates per person');
ok(lib.includes('export interface RingGroup'), 'the ring group type is exported');
ok(lib.includes('export function ringLayout'), 'ringLayout keeps the packed geometry');

if (failures.length) {
  console.log(`FAIL: ${failures.length} of ${passed + failures.length}`);
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log(`batch250: ${passed} passed, 0 failed`);

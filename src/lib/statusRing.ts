// Batch 248: other people's updates form one ring PER PERSON. Each person's
// ring carries one circle per status they have, with their profile picture
// and name sitting in the middle of it; the rings line up three per row.
// The helpers here are pure so the grouping and the layout can be tested on
// their own.

export interface RingSource {
  statusId: string;
  uid: string;
  centreId?: string;
  at: number;
  expiresAt: number;
  kind: string;
  text: string;
  bg?: string;
  photoUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  durationSeconds?: number;
  name: string;
  username: string;
  avatar?: string;
}

export interface RingGroup<T> {
  key: string;
  uid: string;
  centreId?: string;
  name: string;
  username: string;
  avatar?: string;
  entries: (T & { seen: boolean })[];
}

// One group per poster: their updates deduped by centreId:uid:statusId and
// newest first, the viewer's own updates never included. A seen flag rides
// each entry. Groups are ordered by their newest update, so viewing a status
// only changes a circle's colour, never the arrangement.
export function buildRingGroups<T extends RingSource>(
  recent: T[],
  viewed: T[],
  viewerUid: string,
): RingGroup<T>[] {
  const groups = new Map<string, RingGroup<T>>();
  const add = (e: T, seen: boolean) => {
    if (e.uid === viewerUid) return;
    const key = `${e.centreId || ''}:${e.uid}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        uid: e.uid,
        centreId: e.centreId,
        name: e.name || (e.username ? `@${e.username}` : 'Student'),
        username: e.username,
        avatar: e.avatar,
        entries: [],
      };
      groups.set(key, g);
    }
    const idkey = `${e.centreId || ''}:${e.uid}:${e.statusId}`;
    if (g.entries.some((x) => `${x.centreId || ''}:${x.uid}:${x.statusId}` === idkey)) return;
    g.entries.push({ ...e, seen });
  };
  for (const e of recent) add(e, false);
  for (const e of viewed) add(e, true);
  const out = [...groups.values()];
  for (const g of out) g.entries.sort((a, b) => b.at - a.at);
  return out.sort((a, b) => b.entries[0].at - a.entries[0].at);
}

// Even spacing starting at 12 o'clock, clockwise, with the circles packed
// close together on the ring: the circle shrinks as the count grows so
// neighbours just touch, and a small ring keeps a comfortable size.
export function ringLayout(count: number, box: number): { size: number; x: number; y: number }[] {
  const n = Math.max(1, count);
  const size = Math.max(10, Math.min(26, Math.floor((0.99 * Math.PI * box) / (n + Math.PI))));
  const r = box / 2 - size / 2;
  const out: { size: number; x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    out.push({ size, x: box / 2 + r * Math.cos(a), y: box / 2 + r * Math.sin(a) });
  }
  return out;
}

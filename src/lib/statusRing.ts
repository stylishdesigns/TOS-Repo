// Batch 246: updates from other people form one ring, every update its own
// circle, instead of the horizontal per-person rails. The helpers here are
// pure so the ordering and the layout can be tested on their own.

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

// One circle per update across everyone, deduped, newest first, the viewer's
// own updates never included. A seen flag rides each entry: the ring colours
// an unseen circle in the facility colour and a seen one ash. The order is
// fixed by posting time, so viewing a status never rearranges the ring.
export function buildRingEntries<T extends RingSource>(
  recent: T[],
  viewed: T[],
  viewerUid: string,
): (T & { seen: boolean })[] {
  const out = new Map<string, T & { seen: boolean }>();
  const add = (e: T, seen: boolean) => {
    if (e.uid === viewerUid) return;
    const key = `${e.centreId || ''}:${e.uid}:${e.statusId}`;
    if (out.has(key)) return;
    out.set(key, { ...e, seen });
  };
  for (const e of recent) add(e, false);
  for (const e of viewed) add(e, true);
  return [...out.values()].sort((a, b) => b.at - a.at);
}

// Even spacing starting at 12 o'clock, clockwise. The circle shrinks as the
// ring grows so every status keeps its own slot; positions depend only on the
// count, never on what was seen or when.
export function ringLayout(count: number, box: number): { size: number; x: number; y: number }[] {
  const n = Math.max(1, count);
  const size = n <= 8 ? 56 : n <= 15 ? 44 : 36;
  const r = box / 2 - size / 2;
  const out: { size: number; x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    out.push({ size, x: box / 2 + r * Math.cos(a), y: box / 2 + r * Math.sin(a) });
  }
  return out;
}

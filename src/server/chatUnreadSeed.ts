// BATCH 999: automated chat messages must count as unread for everyone who
// receives them. The unread rule seeds a member who has never seen a chat at
// the message count current at their first list read, which would let a
// message the automation posted first slip through as already-read: their
// first look absorbs it. Each automated writer calls preSeedUnread just
// before posting, so every listed member with no read marker yet is seeded
// at the count BEFORE the new message and exactly that message shows as
// their unread badge. Members who already have a marker keep it and the
// normal rules apply. Never throws: a missed seed only means the badge
// follows the old behaviour for that one send.
import { adminRtdb } from './firebaseAdmin';

export async function preSeedUnread(chatId: string, uids: string[]): Promise<void> {
  const clean = (uids || []).map((u) => String(u || '').trim()).filter(Boolean);
  if (!chatId || !clean.length) return;
  try {
    const metaSnap = await adminRtdb.ref(`chat/groups/${chatId}/meta`).get();
    const meta = metaSnap.val() || {};
    const base = Math.max(0, (Number(meta.msgCount) || 0) - (Number(meta.pruned) || 0));
    await Promise.all(clean.map(async (uid) => {
      const counterRef = adminRtdb.ref(`chat/groups/${chatId}/counters/${uid}/lastReadCount`);
      const snap = await counterRef.get();
      if (!snap.exists()) await counterRef.set({ lastReadCount: base, seededAt: Date.now() });
    }));
  } catch { /* the badge waits for the normal rules on a missed seed */ }
}

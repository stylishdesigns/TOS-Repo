// Batch 278: the tick rules live in their own file so the chain can test
// them without booting Firebase. Moved here unchanged from chatRoutes.ts,
// with one addition: floors.
//
/** One of the caller's own messages: seen when someone else had the room open
 *  after it was written, delivered when their app pulled the thread, sent
 *  otherwise. Batch 278: rooms whose members stopped chatting before the
 *  receipts feature shipped kept a lone grey tick forever, even though the
 *  other side plainly answered. A reply is proof the room was open: a member
 *  whose first stored message in the loaded window came AFTER this message
 *  must have pulled and read the thread before posting, so floors carries
 *  that first-message time per member and counts as seen, same as a receipt. */
export function tickFor(at: number, states: Record<string, { deliveredAt?: number; seenAt?: number }>, callerUid: string, otherUids?: string[], floors?: Record<string, number>): 'sent' | 'delivered' | 'seen' {
  const targets = (otherUids && otherUids.length ? otherUids : Object.keys(states || {})).filter((u) => u && u !== callerUid);
  if (!targets.length) return 'sent';
  // Groups tick all-or-nothing: the double tick moves only when every
  // member has been delivered, and to yellow only when every member has
  // had the room open.
  const saw = (uid: string) => Number(states?.[uid]?.seenAt) >= at || (floors ? Number(floors[uid] || 0) > at : false);
  const got = (uid: string) => saw(uid) || Number(states?.[uid]?.deliveredAt) >= at;
  if (targets.every(saw)) return 'seen';
  if (targets.every(got)) return 'delivered';
  return 'sent';
}

// Batch 278: the tick rules live in their own file so the chain can test
// them without booting Firebase. Moved here unchanged from chatRoutes.ts,
// with one addition: floors.
//
/** One of the caller's own messages: seen when someone else had the room open
 *  after it was written, delivered when their app pulled the thread, sent
 *  otherwise. Batch 278: rooms whose members stopped chatting before the
 *  receipts feature shipped kept a lone grey tick forever, even though the
 *  other side plainly answered. A reply is proof the room was open: a member
 *  with ANY stored message in the loaded window that came AFTER this message
 *  must have pulled and read the thread before posting, so memberMsgAts
 *  carries every stored message time per member and any one of them past
 *  this message counts as seen, same as a receipt. Batch 280: the old
 *  floors rule only ever used each member's FIRST message, so in a
 *  back-and-forth chat every turn after their first reply stayed grey even
 *  though they plainly kept reading. */
export function tickFor(at: number, states: Record<string, { deliveredAt?: number; seenAt?: number }>, callerUid: string, otherUids?: string[], memberMsgAts?: Record<string, number[]>): 'sent' | 'delivered' | 'seen' {
  const targets = (otherUids && otherUids.length ? otherUids : Object.keys(states || {})).filter((u) => u && u !== callerUid);
  if (!targets.length) return 'sent';
  // Groups tick all-or-nothing: the double tick moves only when every
  // member has been delivered, and to yellow only when every member has
  // had the room open.
  const saw = (uid: string) => Number(states?.[uid]?.seenAt) >= at || (memberMsgAts ? (memberMsgAts[uid] || []).some((t) => t > at) : false);
  const got = (uid: string) => saw(uid) || Number(states?.[uid]?.deliveredAt) >= at;
  if (targets.every(saw)) return 'seen';
  if (targets.every(got)) return 'delivered';
  return 'sent';
}

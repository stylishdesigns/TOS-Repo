// Batch 948: the slot-stamp check both generator sweeps share. A mock record
// sits under a day's slot at the id the slot implies (mock-<date>-<examKey>),
// but a record can carry a date stamp that does not match the day it sits
// under: written by an older pass or re-dated since. The calendar and the
// student views read the stamp, so a mismatched record is invisible to them
// while the generator sweeps still see it and skip the day as already done,
// so the day never fills. Both sweeps now ask this helper before standing
// down: the automation's own mismatched record is rebuilt fresh through the
// normal path, a manual record is left alone and reported so it can be
// fixed by hand, and a cancelled or void day stays cancelled whatever its
// stamp says, because that is the admin's call.
// Batch 949: the last silent stand-downs are gone. A draft or archived record
// the current automation did not write (the retired pre-935 generator left
// these without today's ownership marks) no longer holds a day down either
// when the sweep asks for stale matched replacements: the day is rebuilt with
// a fresh automated draft and the replacement is reported, so the console
// names exactly which days were cleared and why. Every skip the helper
// returns for an invisible record now carries its reason, and the admin can
// let the automation also rebuild cancelled or void leftovers by passing
// clearCancelled; without that flag they stay the admin's call.
export type SlotVerdict =
  | { action: 'finish' }
  | { action: 'rebuild' }
  | { action: 'rebuild-replaced'; reason: string }
  | { action: 'skip'; reason?: string }
  | { action: 'manual-blocked'; status: string };

export function isAutomationOwned(existing: Record<string, unknown>): boolean {
  if (existing.questionSource === 'automation' && existing.automated === true) return true;
  if (existing.createdBy === 'automation') return true;
  return /^Automated /.test(String(existing.title || ''));
}

export function slotStampMatches(existing: Record<string, unknown>, slotDate: string, programme: string): boolean {
  const stamp = String(existing.date ?? '').trim();
  if (stamp !== slotDate) return false;
  const exam = String(existing.examType ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return exam === programme || exam.includes(programme);
}

export function decideSlotDoc(
  existing: Record<string, unknown>,
  slotDate: string,
  programme: string,
  opts: { rebuildStaleMatched?: boolean; clearCancelled?: boolean } = {},
): SlotVerdict {
  const st = String(existing.status || '');
  if (st === 'cancelled' || st === 'void') {
    if (opts.clearCancelled) {
      return { action: 'rebuild-replaced', reason: `a ${st} leftover sits here and this run was allowed to clear it` };
    }
    return { action: 'skip', reason: `a ${st} mock sits on this day, so the automation leaves it alone (the admin's call)` };
  }
  if (!slotStampMatches(existing, slotDate, programme)) {
    if (isAutomationOwned(existing)) return { action: 'rebuild' };
    return { action: 'manual-blocked', status: st || 'none' };
  }
  if (st === 'draft' && existing.questionSource === 'automation' && existing.automated === true) {
    return { action: 'finish' };
  }
  if (st === 'draft' || st === 'archived') {
    if (isAutomationOwned(existing)) {
      if (opts.rebuildStaleMatched) return { action: 'rebuild' };
      return { action: 'skip' };
    }
    // Batch 949: a draft or archived record the automation did not write is
    // invisible in the console (the calendar only renders scheduled and
    // released mocks), so nobody can manage it by hand. Inside the sweep's
    // own forward window the day is rebuilt and the replacement reported.
    if (opts.rebuildStaleMatched) {
      return { action: 'rebuild-replaced', reason: `a ${st} record the automation did not write sits here and was replaced with a fresh automated mock` };
    }
    return { action: 'skip' };
  }
  return { action: 'skip', reason: `this day already carries its mock (status ${st || 'unknown'})` };
}

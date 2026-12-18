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
// Batch 950: the calendar's own exam-key rule decides whether a scheduled
// record holds a day. The calendar renders a mock only when its normalised
// exam type is exactly the picked programme's key (only the legacy combined
// key 'waec_neco' expands to both halves), so a scheduled record whose exam
// type merely contains the programme (an older generator's 'JAMB mock'
// spelling, for example) sits on the day invisible to admins and students
// alike while the sweep protects it as scheduled and the day never fills.
// Such a record is unreachable by hand, so the scheduled-day protection no
// longer applies to it: the sweep replaces it with a fresh automated mock
// and reports the replacement. A scheduled record that does render stays
// the admin's call, and a released record is never replaced automatically
// because its attempts and results ride on it.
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

// Batch 950: the calendar's own render rule, mirrored here so the sweeps can
// tell a record the calendar cannot show from one it can. The normaliser is
// the same one examKeyOf uses everywhere (lowercase, non-alphanumerics fold
// to underscores, edges trimmed), and only the legacy combined key expands.
function examKeyNorm(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function slotDocRenders(existing: Record<string, unknown>, slotDate: string, programme: string): boolean {
  if (String(existing.date ?? '').trim() !== slotDate) return false;
  const key = examKeyNorm(existing.examType);
  if (!key) return false;
  if (key === programme) return true;
  if (key === 'waec_neco') return programme === 'waec' || programme === 'neco';
  return false;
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
  // Batch 950: a scheduled record the calendar cannot show is invisible to
  // admins and students alike, so nobody can manage it by hand either; it no
  // longer holds the day down. A released record keeps its attempts and
  // results, so it is never replaced automatically.
  if (st === 'scheduled' && !slotDocRenders(existing, slotDate, programme)) {
    return { action: 'rebuild-replaced', reason: 'a scheduled record the calendar cannot show sits here and was replaced with a fresh automated mock' };
  }
  return { action: 'skip', reason: `this day already carries its mock (status ${st || 'unknown'})` };
}

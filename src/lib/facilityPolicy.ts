// Batch 143: per-facility policy. The facility console edits its own policy
// text (Settings > Facility); the student More tab shows the saved text,
// falling back to this default while the facility has saved none.
export const DEFAULT_FACILITY_POLICY = `1. Punctuality
Arrive at least 15 minutes before your session starts. Latecomers may miss the opening exercise.

2. Conduct
Treat tutors and classmates with respect. Keep phones on silent during classes.

3. Fees
Pay your fees by the due date and keep your receipt. Unpaid balances can affect your seat.

4. Progress
Scores and attendance are shared with parents through the parent portal.`;

// Split stored policy text into display blocks: a blank line starts a new
// block, and the first line of a block renders as its heading.
export function policyBlocks(text: string): string[] {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
}

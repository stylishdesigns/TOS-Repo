/**
 * Facility-type exam picker helpers (batch 119). The TOS console's facility
 * type registry picks each kind's exam programmes from the exam registry
 * instead of typing them. Pure logic, no React, so the test chain can load
 * it directly. The cap is passed in and mirrors the server's cap inside
 * /api/tos/facility-types (sanitizeFacilityExams silently truncates at 8,
 * so the picker blocks the 9th pick with a message instead).
 */

/** Normalise an exam name the same way the server stores it: trimmed, uppercase, 24 chars max. */
export const normExamName = (x: unknown): string => String(x || '').trim().toUpperCase().slice(0, 24);

/** Exams currently saved on the kind that the registry does not know. Kept visible so an edit never drops them silently. */
export const legacyExamsOf = (picked: string[], registry: string[]): string[] =>
  picked.filter((x) => !registry.includes(normExamName(x)));

/** Add or remove one exam from the pick list. Removing always wins over the cap; adding past the cap returns an error and leaves the list unchanged. */
export const toggleExamPick = (picked: string[], name: string, registry: string[], cap: number): { next: string[]; err: string } => {
  const key = normExamName(name);
  if (!key) return { next: picked, err: '' };
  const has = picked.some((x) => normExamName(x) === key);
  if (has) return { next: picked.filter((x) => normExamName(x) !== key), err: '' };
  if (cap > 0 && picked.length >= cap) return { next: picked, err: `Up to ${cap} exam programmes per kind. Remove one to add another.` };
  return { next: [...picked, key], err: '' };
};

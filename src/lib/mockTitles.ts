// Batch 984: mock titles. The user's ruling: the word "Automated" never
// shows on any surface, admin or student; an automation-made mock reads
// "Live" instead. Old Firestore docs still store "Automated JAMB mock"
// (the pre-935 generator's wording), while the current generator stores the
// clean "JAMB mock", so the display rule keys on the doc's automation mark:
// an automation-owned doc always reads "Live <title>", a manual mock keeps
// its own title exactly as stored.

// The stored title without the automation words. Batch 1010: the freeze step
// used to write the display title ("Live JAMB mock") into scheduled docs, so
// some carry a leading "Live "; stripping it here keeps those reading
// "Live X mock" once instead of "Live Live X mock".
export function cleanMockTitle(t: unknown): string {
  return String(t || '').replace(/^\s*automated\s+/i, '').replace(/^\s*live\s+/i, '').trim();
}

// Whether a mock was made by the automation: the automation flag, the
// automation author, or the legacy title the pre-935 generator wrote.
export function isAutomatedMockDoc(
  doc: { automated?: unknown; createdBy?: unknown; createdById?: unknown; title?: unknown } | null | undefined,
): boolean {
  if (!doc) return false;
  if (doc.automated === true) return true;
  const by = String((doc.createdBy ?? doc.createdById ?? '') || '');
  if (by === 'automation') return true;
  return /^\s*automated\s+/i.test(String(doc.title || ''));
}

// What any surface reads for a mock's title: automation-made mocks read
// "Live ...", manual mocks read their stored title untouched.
export function liveMockTitle(
  doc: { automated?: unknown; createdBy?: unknown; createdById?: unknown; title?: unknown } | null | undefined,
): string {
  if (!doc) return '';
  const title = String(doc.title || '');
  if (!isAutomatedMockDoc(doc)) return title;
  return `Live ${cleanMockTitle(title)}`;
}

// BATCH 1055: the prefix reads the calendar, not the clock. The user's
// ruling: only the day a mock runs reads "Live"; a day already gone reads
// "Past", a day still to come reads "Upcoming". Manual mocks keep their own
// title exactly as stored (the batch 984 ruling stands). Days compare as
// YYYY-MM-DD strings, so the ordering is plain text.
export function mockTitleOnDay(
  doc: { automated?: unknown; createdBy?: unknown; createdById?: unknown; title?: unknown } | null | undefined,
  dayISO?: unknown,
  todayISO?: unknown,
): string {
  if (!doc) return '';
  const title = String(doc.title || '');
  if (!isAutomatedMockDoc(doc)) return title;
  const clean = cleanMockTitle(title);
  const day = String(dayISO || '');
  const today = String(todayISO || '');
  if (!day || !today) return `Live ${clean}`;
  if (day < today) return `Past ${clean}`;
  if (day > today) return `Upcoming ${clean}`;
  return `Live ${clean}`;
}

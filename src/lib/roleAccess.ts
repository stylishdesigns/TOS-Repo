/**
 * Batch 83: role-based admin section access.
 *
 * The single source of truth for which admin-portal sections each staff role
 * may open. The server reads this file (plain TypeScript, no React or Firebase
 * imports) when it answers GET /api/admin/permissions and when it role-gates
 * routes; the sidebar renders from it; setAdminSection refuses anything
 * outside it. Lists approved by the owner on 30 Nov 2026. Keep ROLE_LEGEND
 * in step with ROLE_MAP in src/context/AppContext.tsx.
 */

export const ALL_ADMIN_SECTIONS = [
  'dashboard', 'overview', 'students', 'subjects', 'admissions', 'tutors',
  'programmes', 'timetable', 'attendance', 'results', 'cbt', 'cbt-mock', 'resources',
  'payments', 'announcements', 'chat', 'website', 'cms-editor', 'branches',
  'settings', 'account', 'profile', 'staff-roles', 'staff-pay', 'parent-portal',
  'student-portal', 'tutor-portal',
];

/** Legacy role spellings carried forward (same map the client holds). */
const ROLE_LEGEND: Record<string, string> = {
  'Super Administrator': 'Super Admin',
  'Facility Administrator': 'Facility Admin',
  'Admission Officer': 'Admin Secretary',
  'Accountant': 'Finance Admin',
  'Reviewer': 'Facility Admin',
};

/** Normalize a stored role to the five current names (default Facility Admin). */
export function normalizeAdminRole(raw?: string | null): string {
  const value = (raw || '').trim();
  return ROLE_LEGEND[value] || value || 'Facility Admin';
}

// Batch 85: 'profile' joins the base set so every admin role can open their
// own profile (TopNav sets adminSection 'profile'); nothing else changes.
const BASE_SECTIONS = ['dashboard', 'overview', 'account', 'profile'];

/** The approved section lists per role. */
export const ROLE_SECTIONS: Record<string, string[]> = {
  'Super Admin': [...ALL_ADMIN_SECTIONS],
  // Batch 324: 'branches' joins Facility Admin (owner's ruling, 14 Dec 2026:
  // the role closest to the owner carries the owner's branch powers).
  'Facility Admin': [...BASE_SECTIONS, 'students', 'tutors', 'subjects',
    'programmes', 'timetable', 'attendance', 'results', 'cbt', 'cbt-mock', 'resources',
    'announcements', 'chat', 'website', 'cms-editor', 'branches', 'admissions'],
  'Admin Secretary': [...BASE_SECTIONS, 'students', 'timetable', 'attendance',
    'payments', 'chat', 'admissions'],
  'Finance Admin': [...BASE_SECTIONS, 'students', 'payments', 'staff-pay'],
  'Tutor': [...BASE_SECTIONS],
};

/** Sections a role may open; an unknown role fails closed to overview + account. */
export function allowedSectionsFor(role?: string | null): string[] {
  return [...(ROLE_SECTIONS[normalizeAdminRole(role)] || BASE_SECTIONS)];
}

export function isSectionAllowed(role: string | undefined | null, section: string): boolean {
  return allowedSectionsFor(role).includes(section);
}

/**
 * For a client holding the server's allowedSections list rather than the raw
 * role. An empty list means "not loaded yet", so nothing is locked (the role
 * map fills the state at sign-in; this is belt). student-portal and
 * tutor-portal are view-mode switches, not sections.
 */
export function isSectionInList(allowed: string[] | null | undefined, section: string): boolean {
  if (!allowed || allowed.length === 0) return true;
  if (section === 'student-portal' || section === 'tutor-portal') return true;
  const target = section === 'overview' ? 'dashboard' : section;
  return allowed.includes(target);
}

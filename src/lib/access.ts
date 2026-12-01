// The sign-in access gate as one pure decision, so the login screen and the
// portal read the same rule. Memberships come from /api/centre/my-access.
export interface AccessMembership {
  centreId: string;
  status: string;
  centreName?: string;
  hasSeat?: boolean;
}

export type AccessBlock = 'off' | 'no-seat' | null;

export function evaluateAccessGate(
  memberships: AccessMembership[]
): { blocked: AccessBlock; centreName: string } {
  const named = memberships.find((m) => m.centreName)?.centreName || '';
  // A facility admin switched this student off: the original banner wins.
  if (memberships.length > 0 && !memberships.some((m) => m.status === 'active')) {
    return { blocked: 'off', centreName: named };
  }
  // Enrolled and not switched off, but no seat granted in any of their
  // facilities: the dashboard stays closed until a seat is assigned.
  const active = memberships.filter((m) => m.status === 'active');
  if (active.length > 0 && !active.some((m) => m.hasSeat)) {
    return { blocked: 'no-seat', centreName: named || 'your facility' };
  }
  return { blocked: null, centreName: named };
}

import { adminDb } from './firebaseAdmin';
import { allowedSectionsFor, normalizeAdminRole } from '../lib/roleAccess';

export interface AdminRoleInfo {
  role: string;
  allowedSections: string[];
}

/**
 * Reads the caller's staff record (by uid, falling back to an email lookup
 * for legacy records whose id is not the uid) and returns their normalized
 * role plus the sections that role may open. Platform callers (tos claim)
 * pass everywhere as Super Admin. An empty role means no staff record was
 * found: fail closed with an empty section list.
 */
export async function adminRoleOf(uid: string, email: string, tosClaim: boolean): Promise<AdminRoleInfo> {
  if (tosClaim) {
    return { role: 'Super Admin', allowedSections: allowedSectionsFor('Super Admin') };
  }
  let raw = '';
  try {
    const snap = await adminDb.collection('admins').doc(uid).get();
    if (snap.exists) raw = String((snap.data() as Record<string, unknown>)?.role || '');
  } catch {
    // fall through to the email lookup
  }
  if (!raw && email) {
    const legacy = await adminDb.collection('admins').where('email', '==', email).limit(1).get();
    if (!legacy.empty) raw = String(legacy.docs[0].data()?.role || '');
  }
  if (!raw) return { role: '', allowedSections: [] };
  const role = normalizeAdminRole(raw);
  return { role, allowedSections: allowedSectionsFor(role) };
}

/**
 * Express middleware factory: 403 unless the caller's staff role is one of
 * the given roles. Platform (tos-claim) callers pass everywhere. Attaches
 * adminRoleInfo to the request so handlers can reuse the lookup.
 */
export function requireAdminRole(roles: string[]) {
  return async (req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }, next: () => void) => {
    const r = req as { caller?: { uid: string; email: string; tos?: boolean } };
    if (!r.caller) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    try {
      const info = await adminRoleOf(r.caller.uid, r.caller.email, !!r.caller.tos);
      (req as { adminRoleInfo?: AdminRoleInfo }).adminRoleInfo = info;
      if (r.caller.tos || (info.role && roles.includes(info.role))) {
        next();
        return;
      }
      res.status(403).json({ error: `Only ${roles.join(' or ')} can do that.` });
    } catch {
      res.status(403).json({ error: 'Could not confirm your role. Ask the facility owner.' });
    }
  };
}

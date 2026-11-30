/**
 * Batch 68: the set-new-password screen is the facility's own.
 * The forced password-change screen (admins and invited tutors) carried the
 * TOS orange, a generic graduation-cap mark and no facility identity. Now
 * it takes the facility's branding from the caller: the facility's logo,
 * its name and its picked colour on the header, button and focus states,
 * falling back to the TOS style only when no facility context or colour is
 * known. The generic mark stays as the fallback when the facility has no
 * logo.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const overlay = readFileSync('src/components/auth/PasswordChangeOverlay.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/TutorPortal.tsx', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

check('the overlay accepts the facility branding',
  overlay.includes('centre?: PasswordCentreBranding | null'));
check('the facility colour wins, TOS orange only as fallback',
  overlay.includes("String(centre?.accent) : '#EA580C'"));
check('no hardcoded TOS orange remains on the screen',
  !overlay.includes('bg-[#EA580C]') && !overlay.includes('bg-[#C2410C]') && !overlay.includes('ring-orange-500'));
check('the header carries the facility colour',
  overlay.includes('style={{ backgroundColor: accent }}'));
check('the facility logo replaces the generic mark',
  overlay.includes("{centre?.logo ? (") && overlay.includes('alt="Facility logo"'));
check('the generic mark stays as the fallback',
  overlay.includes('<GraduationCap className="w-8 h-8 text-white" />'));
check('the facility name shows on the screen',
  overlay.includes("{centre?.name ? ("));
check('the button takes the facility colour',
  overlay.includes('style={{ backgroundColor: accent }}') && overlay.includes('hover:brightness-95'));
check('focus borders follow the facility colour',
  overlay.includes('focus:border-[var(--brand,#EA580C)]'));
check('brand vars drive the selection colour',
  overlay.includes('style={brandVars(accent)}') && overlay.includes("import { brandVars } from '../../lib/brand'"));

check('the admin guard passes the facility',
  app.includes('centre={activeCentre') && app.includes('appFacility.centreName'));
check('the tutor overlay passes the facility',
  tutor.includes('centre={{ name: centreName') && tutor.includes('brandAccent'));

check('batch68 registered in the chain', pkg.scripts.test.includes('batch68.test.ts'));

if (failed) { console.error(`batch68: ${failed} check(s) failed`); process.exit(1); }
console.log('batch68: all checks pass');

/**
 * Batch 69: the owner's first-password screen is the facility's own too.
 * The provisioned-owner "Set your password" page (FirstLoginPasswordChange)
 * still carried the Tutorial OS name and the TOS orange, no facility logo,
 * name or colour. Now it takes the same facility branding the invited-staff
 * overlay got in batch 68: the facility's logo replaces the generic shield
 * mark, its name replaces the Tutorial OS wordmark, and its picked colour
 * leads the glow, icon, focus borders and button, with the TOS style only as
 * the fallback when no facility context is known.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const first = readFileSync('src/components/auth/FirstLoginPasswordChange.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

check('the first-login screen accepts facility branding',
  first.includes('centre?: FirstLoginCentreBranding | null'));
check('the facility colour wins, TOS orange only as fallback',
  first.includes("String(centre?.accent) : '#EA580C'"));
check('no hardcoded TOS orange classes remain on the screen',
  !first.includes('text-orange-400') && !first.includes('bg-orange-600') &&
  !first.includes('text-orange-300') && !first.includes('bg-orange-500/20') &&
  !first.includes('border-orange-500/30') && !first.includes('focus:border-orange-500/60'));
check('the facility logo replaces the generic shield mark',
  first.includes('{centre?.logo ? (') && first.includes('alt="Facility logo"'));
check('the shield mark stays as the fallback',
  first.includes('<ShieldCheck') && first.includes("<ShieldCheck className=\"w-8 h-8\" style={{ color: accent }} />"));
check('the facility name replaces the Tutorial OS wordmark',
  first.includes("{centre?.name || 'Tutorial OS'}"));
check('the brand colour drives glow, icon, button and sign-out link',
  first.includes('style={{ backgroundColor: accent, opacity: 0.1 }}') &&
  first.includes('style={{ color: accent }}') &&
  first.includes('style={{ backgroundColor: accent }}'));
check('focus borders follow the facility colour',
  first.includes('focus:border-[var(--brand,#EA580C)]'));
check('brand vars are set on the screen',
  first.includes("import { brandVars } from '../../lib/brand'") &&
  first.includes('style={brandVars(accent)}'));
check('App passes the resolved facility branding to the screen',
  app.includes('centre={authCentre ? { name: authCentre.centreName, accent: authCentre.accent || \'\', logo: authCentre.logoUrl || \'\' } : null}'));
check('batch 69 registered in the test chain',
  (pkg.scripts.test || '').includes('batch69.test.ts'));

if (failed) { console.log(`batch 69: ${failed} check(s) failed`); process.exit(1); }
console.log('batch 69: all checks pass');

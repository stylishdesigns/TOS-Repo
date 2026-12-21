/**
 * Batch 80: facility-landing header and staff-form fixes.
 *
 * 1. The facility landing header no longer shows the "Send an enquiry"
 *    button; the install button takes its place so a facility's full name
 *    fits beside the menu.
 * 2. The header shows the facility's real logo when it has one, never an
 *    initials tile.
 * 3. The install button opens the how-to guide instantly instead of waiting
 *    seconds for the browser's install pop-up.
 * 4. The access-code gate is one real input behind the display boxes: fast
 *    typing, backspace and paste all land, and the page never shakes.
 * 5. The Add Staff phone field takes digits only, up to 11.
 * 6. Monthly pay days go up to 31 (picker and summary), and a 29-31 pay day
 *    falls on a shorter month's last day instead of spilling over.
 * 7. The facility-admin landing editor shows white cards like the rest of
 *    the portal, without touching the phone preview.
 * 8. REVERTED at the user's request (30 Nov): attendance timing settings use
 *    the browser's time field again; the branded AM/PM pickers felt too
 *    complicated and are gone.
 */
import { readFileSync } from 'fs';

// The pay-date helpers live beside modules that configure Firebase at import
// time; under the test runner import.meta.env is empty, so a stub goes in
// before those modules load.
if (!(import.meta as any).env) (import.meta as any).env = {};
Object.assign((import.meta as any).env, {
  FIREBASE_API_KEY: 'test', FIREBASE_APP_ID: 'test', FIREBASE_PROJECT_ID: 'test',
  FIREBASE_AUTH_DOMAIN: 'test', FIREBASE_STORAGE_BUCKET: 'test',
  FIREBASE_MESSAGING_SENDER_ID: 'test', FIREBASE_OAUTH_CLIENT_ID: 'test',
  FIRESTORE_DATABASE_ID: 'test',
});
const { computeNextPayDate } = await import('../../lib/staffPay');
// skipped for probe

const src = readFileSync('src/landing/LandingBody.tsx', 'utf8');
const gate = readFileSync('src/components/auth/CentreCodeGate.tsx', 'utf8');
const staff = readFileSync('src/components/staff/StaffRolesManager.tsx', 'utf8');
const pay = readFileSync('src/components/staff/PaySetupFields.tsx', 'utf8');
const nextPay = readFileSync('src/lib/staffPay.ts', 'utf8');
const attendance = readFileSync('src/components/academics/AttendanceTracker.tsx', 'utf8');
const editor = readFileSync('src/components/landing/LandingEditor.tsx', 'utf8');
const website = readFileSync('src/components/dashboard/WebsiteLanding.tsx', 'utf8');
const publicPage = readFileSync('src/components/landing/PublicLandingPage.tsx', 'utf8');

const results: string[] = [];
const check = (name: string, cond: boolean) => {
  results.push(`${cond ? 'ok' : 'FAIL'} ${name}`);
  if (!cond) process.exitCode = 1;
};

// 1. header CTA removed, install pill keeps its place
check('the header no longer renders the first hero CTA', !src.includes('lpb-navcta'));
check('the install pill still sits in the header', src.includes('<LandingInstallPill centreName={name}'));

// 2. facility logo in the header
check('the header shows the facility logo when uploaded', src.includes('{logoUrl ? ('));
check('the public landing page carries logoUrl to the header', publicPage.includes('logoUrl={data.logoUrl}'));
check('the editor preview can show the logo too', editor.includes('logoUrl={logoUrl}'));

// 3. install guide opens fast
check('the install tap no longer waits for the browser pop-up', !src.includes('4000'));
check('a missing pop-up opens the guide straight away', src.includes("setNote('noprompt')"));

// 4. access-code gate: one input, no shake
check('the gate has one real input behind the boxes', gate.includes('opacity-0 cursor-text'));
check('the boxes are display only', gate.includes('pointer-events-none'));
check('the per-digit focus dance is gone', !gate.includes('handleDigitChange') && !gate.includes('handlePaste'));
check('typing clears the error without shaking', gate.includes('setError(null);'));
check('the code field is uncontrolled', !gate.includes("value={digits.join('')}") && gate.includes('codeRef.current.value'));
check('phone-keyboard helpers are off on the code field', gate.includes('autoCorrect="off"') && gate.includes('inputMode="numeric"'));
check('the gate focuses the single code input on mount', gate.includes('codeRef.current?.focus()'));
check('the six display boxes render even before typing', !gate.includes("padEnd(6, '')") && gate.includes('Array.from({ length: 6 }'));
check('an empty slot is visible on the dark card', gate.includes('border-slate-600 bg-slate-800'));

// 5. phone field: 11 digits
check('the phone field caps at 11 characters', staff.includes('maxLength={11}'));
check('the phone field takes digits only', staff.includes("phone: e.target.value.replace(/[^0-9]/g, '').slice(0, 11)"));

// 6. pay day 31
check('the monthly pay day picker goes to 31', pay.includes('length: 31'));
check('the pay summary reads pay days up to 31', pay.includes('dayNum <= 31'));
check('a 31st pay date in a 30-day month falls on the 31st', computeNextPayDate('monthly', 31, '2026-09-30') === '2026-10-31');
check('a 31st pay date after February falls on Feb 28', computeNextPayDate('monthly', 31, '2026-01-31') === '2026-02-28');
check('the 31st stays the 31st in a 31-day month', computeNextPayDate('monthly', 31, '2026-11-30') === '2026-12-31');
check('the pay summary branch reads pay days past 28', pay.includes('dayNum <= 31'));
check('nextAnchorFrom clamps to the month length', nextPay.includes('Math.min(target, daysIn'));

// 7. light cards in the facility landing editor
check('the editor has a light style for the facility portal', editor.includes('const LIGHT_INPUT'));
check('light cards are white with a slate border', editor.includes('bg-white border border-slate-200 rounded-2xl p-5 shadow-sm'));
check('the TOS console keeps its dark cards', editor.includes("light ? LightCard : Card"));
check('the phone preview keeps the landing design', editor.includes('<PhonePreview content={content} centreName={centreName}'));
check('the facility website shell renders light', website.includes('bg-white text-slate-600 border-slate-200'));
check('the website shell passes light to the editor', website.includes('showViewButton={false} light'));

// 8. Batch 402 puts the platform's own clock back, the dropdown kind the user asked
// for (hour, minute, AM/PM) - not the old panel, and not the browser's field.
check('attendance timing runs on the branded dropdown clock', attendance.includes('<BrandClockField') && !attendance.includes('type="time"'));
check('the branded AM/PM picker is gone from attendance settings', !attendance.includes('<BrandedTimeField'));

for (const r of results) console.log(r);
if (process.exitCode) process.exit(1);
console.log('batch80: all checks pass');

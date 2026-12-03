/**
 * Batch 74: four pieces.
 * (1) Recent Facility Activities sits at the foot of the facility admin's
 *     overview page, after Top Academic Performers and Programme Capacities;
 *     Today's Classes is a full-width section.
 * (2) The facility settings WhatsApp number is compulsory and must be
 *     exactly 11 digits: the label loses "(optional)" and the save is
 *     refused with a clear error until it holds 11 digits.
 * (3) The main campus physical address entered at onboarding auto-populates
 *     the settings field, so the owner never types it a second time.
 * (4) On mobile, Website (Landing page)'s Template design and Website
 *     enquiries tabs sit side by side instead of stacked.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const overview = readFileSync('src/components/dashboard/DashboardOverview.tsx', 'utf8');
const settings = readFileSync('src/components/settings/SettingsView.tsx', 'utf8');
const landing = readFileSync('src/components/dashboard/WebsiteLanding.tsx', 'utf8');

// (1) the activities section is at the foot of the page
check("the overview no longer pairs classes with activities in one row", !overview.includes("{/* Middle Row: Today's Scheduled Classes (left) & Recent Activities (right) */}"));
check('the activities panel carries its foot-of-page comment', overview.includes('Recent Facility Activities sits at the foot of the page'));
const classesIdx = overview.indexOf("Today's Classes</h3>");
const performersIdx = overview.indexOf('Top Academic Performers</h3>');
const programmesIdx = overview.indexOf('Programme Capacities</h3>');
const activitiesIdx = overview.indexOf('Recent Facility Activities</h3>');
check('the overview reads classes, performers, programme capacities, then activities last', classesIdx > -1 && classesIdx < performersIdx && performersIdx < programmesIdx && programmesIdx < activitiesIdx);

// (2) the WhatsApp number is compulsory and exactly 11 digits
check('the WhatsApp label no longer says optional', !settings.includes('WhatsApp number (optional)'));
check('the WhatsApp label names the 11-digit rule', settings.includes('WhatsApp number (11 digits)'));
check('the WhatsApp save is refused until it holds 11 digits', settings.includes('The WhatsApp number must be exactly 11 digits.'));
check('the WhatsApp save check counts digits only', settings.includes("(centreForm.whatsapp || '').replace(/\\D/g, '').length !== 11"));
check('the WhatsApp input is required', /type="tel"\s*\n\s*required/.test(settings));

// (3) the onboarding address auto-populates the settings field
check('the settings address field falls back to the onboarding address', settings.includes("address: settings.address || activeCentre?.address || ''"));
check('the prefill effect copies the onboarding address once, only when empty', settings.includes('The main campus address entered at onboarding prefills the settings') && settings.includes('if (activeCentre?.address && !centreForm.address)'));

// (4) the landing tabs sit side by side on mobile
check('the landing tabs share the row on mobile and stand alone on desktop', landing.includes('flex flex-1 min-w-0 items-center justify-center gap-2 px-3 sm:px-4 h-11 rounded-xl text-[13px] sm:text-sm font-bold border transition-colors sm:flex-none'));

if (failed) { console.error(`batch 74: ${failed} check(s) failed`); process.exit(1); }
console.log('batch 74: all checks pass');

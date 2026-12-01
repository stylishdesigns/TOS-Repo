/**
 * Batch 107: three Attendance Check fixes in the student portal.
 * (1) The time chip and the fill stop at the facility's closing time when a
 *     student checks in but never checks out; the chip no longer rides the
 *     clock past closing, and Check Out stays live.
 * (2) The bottom line shows the check-in time from the moment of check-in and
 *     the check-out time the moment they check out.
 * (3) The "Facility Hours" heading reads plain white with a light weight, no
 *     faded orange tone.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const homeTab = read('src/components/student-portal/tabs/HomeTab.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// --- 1. The chip and fill stop at closing time ---
ok('HomeTab: the chip freezes at the student\u2019s check-out time once they check out',
  /const chipSource = clockedOutAt\s*\?\s*clockedOutAt/.test(homeTab));
ok('HomeTab: a checked-in student with no check-out stops the chip at the facility\u2019s closing time',
  /clockedInAt && isClosingTime\s*\?\s*closingToday/.test(homeTab));
ok('HomeTab: before closing the chip still rides the clock',
  /: currentTime;/.test(homeTab) && /const chipTime = chipSource\.toLocaleTimeString\('en-GB'/.test(homeTab));
ok('HomeTab: ring progress is clamped so the fill never runs past closing',
  homeTab.includes('Math.min(1, Math.max(0, (currentTime.getTime() - clockedInAt.getTime())'));
ok('HomeTab: closing time is derived from the facility\u2019s own settings, not hard-coded',
  homeTab.includes("parseTimeToMinutes(attendanceSettings.closingTime || '03:30 PM')"));

// --- 2. Check-in and check-out times on the bottom line ---
ok('HomeTab: the bottom line shows the check-in time while the day is on-going',
  homeTab.includes('`Checked in ${clockInLabel} \u2022 Check out opens at ${attendanceSettings.closingTime}`'));
ok('HomeTab: the bottom line shows the check-in time once closing time passes, before check-out',
  homeTab.includes('`Checked in ${clockInLabel} \u2022 Time complete'));
ok('HomeTab: the bottom line shows the check-out time once they check out',
  homeTab.includes('`Checked in ${clockInLabel} \u2022 Checked out ${clockOutLabel}`'));

// --- 3. The Facility Hours heading reads plain white, light weight ---
ok('HomeTab: the Facility Hours heading is white with a light font weight',
  homeTab.includes('className="font-light uppercase tracking-widest text-white mb-1.5 text-[10px]">Facility Hours</p>'));
ok('HomeTab: no faded orange tone remains on the heading',
  !homeTab.includes('text-orange-400 mb-1.5'));

console.log(`batch 107: all checks pass (${passed})`);

/**
 * Batch 112: five tutor and student portal fixes.
 * (1) Student portal: the menu header (facility name + notification bell)
 *     now steps aside while the Status screen is open, so the status
 *     sender's name and profile picture are never covered.
 * (2) Tutor status composer: the Text / Photo / Video chips the plus button
 *     reveals keep their dark text in dark mode — the colour is pinned
 *     inline so the shared dark-canvas text flip cannot wash it out on
 *     these white chips.
 * (3) Tutor greeting card: the Award ("tie") icon button is gone, matching
 *     the student card; the card tap still opens the full greetings splash.
 * (4) Tutor profile setup opens read-only; an Edit Details button at the
 *     bottom unlocks the fields and becomes Save Changes.
 * (5) The tutor homepage next-pay flash is a steady display card: next pay
 *     date and the amount, no popup, no swapping label. The More tab's
 *     My Pay line keeps its details popup.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const studentPortal = read('src/components/student-portal/StudentPortal.tsx');
const statusTab = read('src/components/student-portal/tabs/StatusTab.tsx');
const tutorHome = read('src/components/tutor-portal/tabs/HomeTab.tsx');
const tutorMore = read('src/components/tutor-portal/tabs/MoreTab.tsx');

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// 1. Student header steps aside while the status screen is open.
ok('the student header hides while the status screen is open',
  studentPortal.includes("!titoOpen && !statusScreenOpen && activeTab !== 'chat' && !hideTopBar"));
ok('the bottom nav stays while status is open',
  studentPortal.includes('!hideBottomNav && !bellOpen && (!titoOpen || chatFanOpen)'));

// 2. Staff status chips keep dark text in dark mode.
ok('the staff chips no longer lean on the flippable text-slate-700 class',
  !statusTab.includes('shadow-sm text-xs font-black text-slate-700 flex items-center gap-1.5'));
ok('the staff chips pin a dark text colour inline',
  statusTab.includes("style={{ color: '#1e293b' }}"));
ok('the pinned colour sits on the staff chip row',
  /staff && fanOpen[\s\S]{0,1200}style=\{\{ color: '#1e293b' \}\}/.test(statusTab));
ok('the student fan is untouched',
  statusTab.includes('w-12 h-12 rounded-full bg-white text-slate-800 shadow-lg'));

// 3. Tutor greeting card: Award button gone, splash still reachable from the card.
ok('the tutor greeting card no longer carries the Award icon',
  !tutorHome.includes('<Award') && !tutorHome.includes('  Award\n'));
ok('the full greetings splash still opens from the card tap',
  tutorHome.includes('onClick={() => setShowGreeting(true)}'));

// 4. Tutor profile setup: read-only by default, Edit at the bottom.
ok('the profile sheet tracks its edit mode',
  tutorMore.includes('const [profileEditing, setProfileEditing] = useState(false)'));
ok('the sheet opens read-only every time',
  tutorMore.includes('setProfileEditing(false); setEditOpen(true);'));
ok('the name field is read-only until Edit',
  tutorMore.includes('readOnly={!profileEditing}'));
ok('the phone field is read-only until Edit',
  (tutorMore.match(/readOnly=\{!profileEditing\}/g) || []).length >= 2);
ok('the about-you field is read-only until Edit',
  (tutorMore.match(/readOnly=\{!profileEditing\}/g) || []).length >= 3);
ok('the bottom button reads Edit when idle and Save when editing',
  tutorMore.includes("{profileEditing ? 'Save Changes' : 'Edit Details'}"));
ok('tapping Edit unlocks the fields instead of saving',
  tutorMore.includes('if (!profileEditing) setProfileEditing(true); else saveProfile();'));
ok('saving exits edit mode',
  /setEditOpen\(false\);\s*\n\s*setProfileEditing\(false\);/.test(tutorMore));
ok('the photo change button only shows while editing',
  tutorMore.includes('{profileEditing && ('));
ok('the More tab no longer carries the pay details popup; only the payment history shows (batch 209 moved it to home)',
  !tutorMore.includes('NextPayDetails') &&
  tutorMore.includes('Payment History'));

// 5. Next-pay flash: steady display card.
ok('the homepage pay flash opens the pay details splash (batch 209 made the card the way in)',
  tutorHome.includes('NextPayDetails'));
ok('the pay flash label is a steady Next Pay',
  tutorHome.includes('>Next Pay</p>'));
ok('the pay flash shows the amount from the pay setup',
  tutorHome.includes('ratePerPeriod') && tutorHome.includes("toLocaleString('en-NG')"));
ok('the pay flash is a button again, opening the pay details splash (batch 209 reversed batch 112 on the user\u2019s ask)',
  tutorHome.includes("onClick={() => setNextPayOpen(true)}"));
ok('the pay flash still turns red while overdue',
  tutorHome.includes("status === 'overdue'"));

console.log(`batch 112: ${passed} checks passed BATCH112_GREEN`);

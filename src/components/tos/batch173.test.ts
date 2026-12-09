// Batch 173: the app-only blocked screen is the facility's, not the
// platform's: facility logo and name, the admin-browser sentence and the
// free-seats line removed, and Get the app routes to the facility's landing
// page instead of the access-code stop. In practice analytics the
// always-visible Practise this on a Worth-another-look row steps aside while
// that row's dropdown is open and returns when it closes.
import { readFileSync } from 'fs';

let passed = 0;
let failed = 0;
function ok(cond: boolean, msg: string) {
  if (cond) { passed += 1; console.log(`ok   ${msg}`); }
  else { failed += 1; console.log(`FAIL ${msg}`); }
}

const gate = readFileSync('src/components/portal/AppOnlyGate.tsx', 'utf8');
const analytics = readFileSync('src/components/student-portal/tabs/PracticeAnalytics.tsx', 'utf8');
const b45 = readFileSync('src/components/tos/batch45.test.ts', 'utf8');
const pkg = readFileSync('package.json', 'utf8');
const b170 = readFileSync('src/components/tos/batch170.test.ts', 'utf8');

// ---- 1. The blocked screen carries the facility, not Tutorial OS ----
ok(gate.includes('useState(() => readLaunchBranding())'), 'the screen starts from the branding the device already remembers');
ok(gate.includes('/api/public/centre-by-slug?centre=${encodeURIComponent(slug)}'), 'with no remembered branding the facility is resolved from the address');
ok(gate.includes("localStorage.setItem('tos:launch-brand'"), 'the resolved branding is remembered for the screens that follow');
ok(gate.includes("alt={brandName || 'Facility'}"), 'the facility logo replaces the TOS icon');
ok(gate.includes('{brandName}</p>'), 'the facility name is shown above the heading');
ok(gate.includes('bg-orange-600 grid place-items-center'), 'a facility with no logo still gets its own initials tile');
ok(gate.includes("the ${brandName} app"), 'the paragraph says the facility app, not the Tutorial OS app');
ok(!gate.includes('On a desktop computer, admins can also sign in from the browser'), 'the desktop admin sentence is gone');
ok(!gate.includes('Free seats included'), 'the free-seats line under the button is gone');
ok(gate.includes('For safety, the tutor and student portals open only inside'), 'the rest of the explanation stays');

// ---- 2. Get the app opens the facility landing page ----
ok(!gate.includes('href="/app"'), 'the access-code stop route is gone from the button');
ok(gate.includes('href={landingHref}'), 'Get the app routes to the facility landing page');
ok(gate.includes('if (brand?.name) return `/${slugifyName(brand.name)}`'), 'the landing address follows the facility name rule: tutorialos.com/<facility-name>');
ok(gate.includes("seg.toLowerCase() !== 'app'"), 'a browser visit on the facility landing path routes back to it');
ok(gate.includes("seg && seg.toLowerCase() !== 'app'"), 'the /app page never counts as a facility landing path');
ok(b45.includes('no longer names the admin exception'), 'the old batch 45 check now asserts the sentence is gone');

// ---- 3. Worth-another-look: inline Practise this yields to the dropdown ----
ok(analytics.includes('{!open ? ('), 'the always-visible Practise this is conditional now');
ok(analytics.includes('{!open ? (\n                      <button\n                        type="button"\n                        onClick={() => startTopic(r.subject, r.topic)}'), 'the inline button hides the moment the row dropdown opens');
ok((analytics.match(/Practise this\n                      <\/button>/g) || []).length === 2, 'one Practise this lives in the dropdown, one stays inline for the closed state');
ok(analytics.includes("setOpenRow(open ? '' : rowKey)"), 'closing the dropdown restores the inline button');
ok(analytics.includes("disabled={!rec}"), 'Review still only lights up for stored sessions');

// ---- 4. Chain: the npm test chain now ends at batch 171 ----
ok(pkg.includes('batch170.test.ts && npx tsx src/components/tos/batch172.test.ts && npx tsx src/components/tos/batch173.test.ts && npx tsx src/components/tos/batch174.test.ts && npx tsx src/components/tos/batch175.test.ts && npx tsx src/components/tos/batch176.test.ts && npx tsx src/components/tos/batch177.test.ts && npx tsx src/components/tos/batch178.test.ts && npx tsx src/components/tos/batch179.test.ts && npx tsx src/components/tos/batch180.test.ts && npx tsx src/components/tos/batch181.test.ts && npx tsx src/components/tos/batch182.test.ts && npx tsx src/components/tos/batch183.test.ts && npx tsx src/components/tos/batch184.test.ts && npx tsx src/components/tos/batch185.test.ts && npx tsx src/components/tos/batch186.test.ts && npx tsx src/components/tos/batch187.test.ts && npx tsx src/components/tos/batch188.test.ts && npx tsx src/components/tos/batch189.test.ts && npx tsx src/components/tos/batch190.test.ts && npx tsx src/components/tos/batch191.test.ts && npx tsx src/components/tos/batch193.test.ts && npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'), 'the npm test chain ends at batch 234');
ok(b170.includes('ends at batch 234') && b170.includes('batch173.test.ts'), 'batch 170 points the chain at 173');

console.log(`batch173: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);

/**
 * Batch 144 checks: More-tab polish + per-facility policy.
 * 1: personal-details and change-password submit buttons use the facility
 *    colour (bg-orange-600, recoloured by the brandVars layer), not slate.
 * 2: every student MoreTab bottom-sheet header is sticky, so the title and
 *    close button stay visible while the sheet scrolls.
 * 3: tutor portal profile sheet header stays sticky (regression guard).
 * 4: per-facility policy: the Centre type carries facilityPolicy, the server
 *    route saves it, the shared default lives in lib/facilityPolicy, the
 *    student More tab falls back to it, and the facility console edits it.
 * Run: npx tsx src/components/tos/batch144.test.ts
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string) => readFileSync(join(here, p), 'utf8');

let passed = 0;
function ok(cond: boolean, msg: string) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

const more = read('../../components/student-portal/tabs/MoreTab.tsx');
const tut = read('../../components/tutor-portal/tabs/MoreTab.tsx');
const types = read('../../types.ts');
const routes = read('../../server/landingAdminRoutes.ts');
const lib = read('../../lib/facilityPolicy.ts');
const sv = read('../settings/SettingsView.tsx');

// 1: facility-colour submit buttons
ok(!more.includes('bg-slate-900 hover:bg-black text-white font-bold text-sm shadow-md'),
  'no slate submit buttons remain in the student More tab');
const facilityBtn = more.split('\n').filter((l) => l.includes("type=\"submit\"") || l.includes('bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md active:scale-98'));
ok(facilityBtn.filter((l) => l.includes('bg-orange-600 hover:bg-orange-700')).length >= 2,
  'personal-details and change-password submit buttons use the facility colour');

// 2: sticky headers on the eight student MoreTab sheets
const sheets = ['personal_details', 'academic_details', 'id_card', 'tuition_statement',
  'change_password', 'theme_settings', 'help_support', 'exam_policy'];
const moreLines = more.split('\n');
for (const sheet of sheets) {
  const i = moreLines.findIndex((l) => l.includes(`activeModal === '${sheet}'`) && (moreLines[moreLines.indexOf(l) + 1] || '').includes('p-6 overflow-y-auto'));
  const idx = moreLines.findIndex((l, k) => l.includes(`activeModal === '${sheet}'`) && (moreLines[k + 1] || '').includes('p-6 overflow-y-auto'));
  ok(idx >= 0, `${sheet} modal exists`);
  const hdr = moreLines.slice(idx, idx + 15).some((l) => l.includes('sticky top-0 z-20 bg-white flex items-start justify-between'));
  ok(hdr, `${sheet} header is sticky`);
}
ok(!moreLines.some((l) => l.includes('activeModal === \'logout\'') && (moreLines[moreLines.indexOf(l) + 1] || '').includes('sticky top-0')),
  'the logout sheet is untouched');

// 3: tutor profile sheet keeps its sticky header
ok(tut.includes('sticky top-0 bg-white rounded-t-3xl border-b border-slate-100'),
  'tutor profile sheet header stays sticky');

// 4: per-facility policy
ok(types.includes('facilityPolicy?: string;'), 'Centre type carries facilityPolicy');
ok(routes.includes("app.put('/api/centre/facility-policy'"), 'server route saves the facility policy');
ok(routes.includes("collection('centres').doc(admin.centreId).set({ facilityPolicy"), 'route writes the centre doc');
ok(lib.includes('export const DEFAULT_FACILITY_POLICY'), 'shared default policy exists');
ok((lib.match(/\d+\. /g) || []).length >= 4, 'default policy has the four points');
ok(lib.includes('export function policyBlocks'), 'policyBlocks splitter exists');
ok(more.includes('policyBlocks(activeCentre?.facilityPolicy || DEFAULT_FACILITY_POLICY)'),
  'student More tab renders the saved policy with the default fallback');
ok(sv.includes('>Facility policy</h3>'), 'facility console has the policy card');
ok(!sv.includes("'Save policy'"), 'per-card policy Save button removed (batch 217: the one Save button saves it)');
ok(sv.includes('DEFAULT_FACILITY_POLICY'), 'policy editor seeds with the shared default');

console.log(`batch144: ${passed} passed, 0 failed`);

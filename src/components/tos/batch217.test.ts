// Batch 217: the facility settings page cleanup. (1) The header's subtitle
// line under "Facility Settings" is gone. (2) The accent colour card and the
// facility policy card lost their own Save buttons; the accent colour, the
// facility policy and the identity details now all save through ONE ordinary
// Save button in the Facility Identity card. (3) The facility logo and the
// welcome image live in one component (one card, two sub-sections). (4) The
// facility photos section is removed entirely. (5) The Facility Identity
// heading drops "and academic parameters" and the helper line under it is
// gone. (6) The website landing page view lost its "public page families
// see" line. (7) Every dropdown in the landing page editor is now the
// app-branded ModernSelect, not a native select. (8) In admin Resources, the
// "Facility uploads" title and its description line are removed; the upload
// tool itself stays.
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

let passed = 0;
const failures: string[] = [];
const ok = (cond: boolean, label: string) => {
  if (cond) {
    passed++;
    console.log('ok ' + label);
  } else {
    failures.push(label);
    console.log('FAIL ' + label);
  }
};

const sv = read('src/components/settings/SettingsView.tsx');
const ed = read('src/components/landing/LandingEditor.tsx');
const rs = read('src/components/academics/ResourcesManager.tsx');
const pkg = read('package.json');

// 1. header subtitle removed
ok(!sv.includes('Facility parameters, branding and your website landing page.'),
  'facility settings header subtitle is gone');

// 2. per-card Save buttons removed, unified save wired
ok(!sv.includes(">Save colour<") && !sv.includes("'Save colour'"),
  'accent card has no Save colour button');
ok(!sv.includes("'>Save policy<'") && !sv.includes("'Save policy'"),
  'policy card has no Save policy button');
ok(sv.includes('const saveAccentSilent') && sv.includes('const savePolicySilent'),
  'accent and policy save silently for the unified button');
const saveFn = sv.slice(sv.indexOf('const handleSaveCentreSettings'), sv.indexOf('const handleSaveCentreSettings') + 2600);
ok(saveFn.includes('async (e: React.FormEvent)') && saveFn.includes('await saveAccentSilent()') && saveFn.includes('await savePolicySilent()'),
  'the identity Save runs accent colour and policy with the details');
ok(sv.includes("description: 'Identity details, accent colour and facility policy updated.'"),
  'one success toast covers all three parts');

// 3. merged logo + welcome card
ok(sv.includes('>Facility Logo &amp; Welcome Image</h3>'),
  'one card titled Facility Logo & Welcome Image');
ok(!sv.includes('>Facility Logo</h3>') && !sv.includes('>Welcome Image</h3>'),
  'the logo and welcome image are no longer separate cards');
ok(sv.includes('tracking-widest text-slate-500 mb-2">Facility Logo</h4>') &&
   sv.includes('tracking-widest text-slate-500 mb-2">Welcome Image</h4>'),
  'the merged card keeps both sub-sections');

// 4. facility photos section removed
ok(!sv.includes('Facility Photos') && !sv.includes('facilityPhotos') &&
   !sv.includes('handleFacilityPick') && !sv.includes('facilityInputRef'),
  'the facility photos section is fully removed');
ok(!sv.includes('lightbox') && !sv.includes('Trash2'),
  'the photos lightbox and its icon import went with it');

// 5. Facility Identity heading + one Save button
ok(sv.includes('>Facility Identity</h3>') && !sv.includes('Academic Parameters'),
  'the identity heading reads just Facility Identity');
ok(!sv.includes('Global Facility name, active academic session, and official contact lines.'),
  'the identity helper line is gone');
ok(sv.includes("{savingAll ? 'Saving…' : 'Save'}"),
  'the save button is an ordinary Save tied to all three parts');
ok(!sv.includes('>Save Facility Parameters<'),
  'the old Save Facility Parameters label is gone');

// 6. landing page subtitle removed
ok(!sv.includes("The public page families see at your facility's address."),
  'the landing view subtitle is gone');

// 7. app-branded dropdowns in the landing editor
ok(!ed.includes('<select'), 'the landing editor has no native select left');
ok(ed.includes("import { ModernSelect } from '../ui/ModernSelect';"),
  'the landing editor imports the app-branded ModernSelect');
ok(ed.includes('<ModernSelect') && (ed.match(/<ModernSelect/g) || []).length >= 2,
  'both landing editor dropdowns render ModernSelect');

// 8. resources: uploads header + description removed, tool stays
ok(!rs.includes('Facility uploads</h2>') && !rs.includes('Upload PDFs, images and video links'),
  'the Facility uploads title and description are gone');
ok(rs.includes('<TutorMaterialsSection tutor={adminTutor} />'),
  'the uploads tool itself stays in place');

// 9. the chain ends at this batch
ok(pkg.includes('npx tsx src/components/tos/batch218.test.ts'),
  'the npm test chain ends at batch 221');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(2(2[2-9]|[3-9]\d)|[3-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

if (failures.length > 0) {
  console.log(`batch217: ${passed} passed, ${failures.length} failed`);
  throw new Error('batch 217 failed: ' + failures.join(' | '));
}
console.log(`batch217: ${passed} passed, 0 failed`);

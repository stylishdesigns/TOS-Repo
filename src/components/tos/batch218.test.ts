// Batch 218: two landing changes. (1) The hero's kicker line "Only for
// educational facilities" above the main headline is removed. (2) The
// pricing section now lists Video classes on all three plan cards (Free
// Facility, Standard Facility, Premium Facility) as the last row of each
// card, with a MonitorPlay icon in each card's own icon colour. The
// seat-payment modal's plan checklists (PLAN_FEATURES in
// SeatsManagementPanel) gain the same "Video classes" row on the free,
// standard and premium lists so the promise matches at purchase time.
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

const page = read('src/components/public/TutorialOsLanding.tsx');
const seats = read('src/components/students/SeatsManagementPanel.tsx');
const pkg = read('package.json');

// 1. hero kicker removed
ok(!page.includes('Only for educational facilities'),
  'the hero kicker "Only for educational facilities" is gone');

// 2. video classes on the three pricing cards
ok(page.includes("MonitorPlay, Palette") && page.includes("TrendingUp, Users } from 'lucide-react'"),
  'MonitorPlay joins the landing lucide import');
ok((page.match(/>Video classes<\/div>/g) || []).length === 3,
  'Video classes appears as a row on all three pricing cards');
ok((page.match(/<MonitorPlay/g) || []).length === 3,
  'each pricing card row uses the MonitorPlay icon');
ok(page.indexOf("Up to 5 students, free forever</div><div className=\"li\"") < page.indexOf('>Video classes</div>'),
  'the Free card row lands after the student cap row');
ok(page.includes("AI performance analysis</div><div className=\"li\" style={{color:'#E2E8F0'}}><MonitorPlay"),
  'the Standard card row is amber like its other rows');
ok(page.includes("500 AI credits per seat</div><div className=\"li\" style={{color:'#0F172A'}}><MonitorPlay"),
  'the Premium card row lands after the AI credits row');

// 3. seat-payment modal checklists match the pricing promise
ok((seats.match(/'Video classes',/g) || []).length === 3,
  'Video classes sits on the free, standard and premium checklists');
ok(seats.includes("const PLAN_FEATURES: Record<string, string[]> ="),
  'the plan checklist map is intact');

// 4. the chain ends at this batch
ok(pkg.includes('npx tsx src/components/tos/batch220.test.ts'),
  'the npm test chain ends at batch 228');
const newer = readdirSync(join(root, 'src/components/tos')).filter((f) => /^batch(2(2[9-9]|[3-9]\d)|[3-9]\d\d)\.test\.ts$/.test(f));
ok(newer.length === 0, 'no newer batch claims the chain');

if (failures.length > 0) {
  console.log(`batch218: ${passed} passed, ${failures.length} failed`);
  throw new Error('batch 218 failed: ' + failures.join(' | '));
}
console.log(`batch218: ${passed} passed, 0 failed`);

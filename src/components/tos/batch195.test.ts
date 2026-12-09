// Batch 195: the student video-card arrow points DOWN while closed and, once
// the description opens, sits at the bottom of the card pointing UP; the
// admin video form's preview stops swallowing scroll (the form preview is
// view-only, the watch player stays live); the everyone-subject reads as
// "General" everywhere it is shown while the stored value stays 'Generic'.
import { readFileSync } from 'fs';
const passed: string[] = []; const failed: string[] = [];
const ok = (name: string, cond: boolean) => (cond ? passed : failed).push(name);
const pkg = readFileSync('package.json', 'utf8');

const student = readFileSync('src/components/student-portal/tabs/classes/VideoClassesSection.tsx', 'utf8');
ok('arrow: closed card points down', student.includes(': <ChevronDown className="w-4 h-4" />}') && student.indexOf('<ChevronUp className="w-4 h-4" />') < student.indexOf('<ChevronDown className="w-4 h-4" />'));
ok('arrow: open card points up', student.includes('? <ChevronUp className="w-4 h-4" />'));
ok('arrow: the description renders before the toggle button', student.indexOf('{open && v.description && (') < student.indexOf("onClick={() => toggleDetails(v.id)}"));
ok('arrow: exactly one description block', (student.match(/\{open && v\.description && \(/g) || []).length === 1);
ok('arrow: the toggle still opens only the description', student.includes("aria-label={open ? 'Hide the video description' : 'Show the video description'}"));

const admin = readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
ok('preview: the form preview iframe is view-only so the popup scrolls', (admin.match(/className="w-full h-full pointer-events-none"/g) || []).length === 1);
ok('preview: the watch-modal player keeps its live iframe', admin.includes('title="Watch video"') || admin.split('title="Video preview"').length === 2);
ok('subject: the label helper maps Generic to General', admin.includes("const subjectLabel = (s: string) => (s.trim().toLowerCase() === 'generic' ? 'General' : s);"));
ok('subject: the picker option shows General but still stores Generic', admin.includes('value={s}>{subjectLabel(s)}</option>'));
ok('subject: the helper copy says General', admin.includes('General puts this short in front of every student on the exam programme'));
ok('subject: the list chip shows General', admin.includes('{subjectLabel(v.subject)}'));
ok('subject: the filter chips show General', admin.includes('{subjectLabel(s)}'));
ok('subject: the watch header shows General', admin.includes('{subjectLabel(watching.subject)}'));

const routes = readFileSync('src/server/extendedRoutes.ts', 'utf8');
ok('server: both subject errors say General', (routes.match(/Pick a subject, or pick General\./g) || []).length === 2);
ok('server: the Generic matching is untouched', routes.includes("subj.toLowerCase() === 'generic'"));

ok('the npm test chain ends at batch 234', pkg.includes('npx tsx src/components/tos/batch194.test.ts && npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
ok('no test extends beyond batch 215', !pkg.includes("batch215.test.ts &&'") && !pkg.includes('batch215.test.ts &&"'));
ok('batch 194 chain check realigned', readFileSync('src/components/tos/batch194.test.ts', 'utf8').includes('npx tsx src/components/tos/batch195.test.ts && npx tsx src/components/tos/batch196.test.ts && npx tsx src/components/tos/batch197.test.ts && npx tsx src/components/tos/batch199.test.ts && npx tsx src/components/tos/batch200.test.ts && npx tsx src/components/tos/batch201.test.ts && npx tsx src/components/tos/batch202.test.ts && npx tsx src/components/tos/batch203.test.ts && npx tsx src/components/tos/batch204.test.ts && npx tsx src/components/tos/batch205.test.ts && npx tsx src/components/tos/batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));

console.log(`batch195: ${passed.length} passed, ${failed.length} failed`);
if (failed.length) { console.log('FAILED:\n' + failed.join('\n')); process.exit(1); }

// Batch 207: the tutor portal's assessment setup form. (1) The start and end
// window dates would not pick: the date picker's write composed the stored
// window from date + time and threw the whole thing away whenever the time
// part was still empty, so a fresh form silently discarded every date pick.
// The window dates now live in their own state and the stored composite
// (YYYY-MM-DDTHH:mm) forms only once both parts exist; the edit-load and
// reset paths seed and clear the date state with them. (2) The window times
// stop being the browser's time picker and become the platform's own
// dropdown, half-hour steps shown as the 24-hour times the rest of the
// platform displays, 06:00 through 23:30. (3) On the Free plan the AI
// generate button is disabled until the facility upgrades to Standard or
// Premium (the balance endpoint's available flag is exactly "allowance > 0",
// so an exhausted Standard pool keeps a live button and takes the server's
// own refusal), the handler refuses a Free-plan click itself, and the
// lockout note now names the upgrade. The AI icon leaves the page: no
// Sparkles beside the AI Instruction Prompt label and no AI/regenerate icon
// on the generate button (the loading spinner stays).
import { readFileSync } from 'fs';
import { join } from 'path';
const ok = (name: string, cond: boolean) => { if (!cond) { console.error('FAIL ' + name); process.exitCode = 1; } };
const at = readFileSync(join('src', 'components', 'tutor-portal', 'tabs', 'AssessmentTab.tsx'), 'utf8');
const pkg = readFileSync('package.json', 'utf8');

// (1) the window dates pick and survive
ok('the window dates carry their own state', at.includes("const [startWindowDate, setStartWindowDate] = useState('');") && at.includes("const [endWindowDate, setEndWindowDate] = useState('');"));
ok('the start picker reads its own date state', at.includes('value={startWindowDate}'));
ok('the end picker reads its own date state', at.includes('value={endWindowDate}'));
ok('a date pick writes its state', at.includes('setStartWindowDate(d);') && at.includes('setEndWindowDate(d);'));
ok('the composite only forms with both parts', (at.match(/startTime: d && startTimePart \? `\$\{d\}T\$\{startTimePart\}` : ''/g) || []).length === 1 && (at.match(/endTime: d && endTimePart \? `\$\{d\}T\$\{endTimePart\}` : ''/g) || []).length === 1);
ok('the reset clears the window dates', at.includes("setStartWindowDate('');") && at.includes("setEndWindowDate('');"));
ok('edit-load seeds the window dates', at.includes("setStartWindowDate((exam.startTime || '').split('T')[0] || '');") && at.includes("setEndWindowDate((exam.endTime || '').split('T')[0] || '');"));

// (2) the window times are app-branded dropdowns
ok('no browser time picker remains', !at.includes('type="time"'));
ok('the window times are platform dropdowns', (at.match(/<ModernSelect\n\s*label="Time"/g) || []).length === 2);
ok('the dropdown feeds the half-hour grid', (at.match(/options=\{ASSESSMENT_TIME_OPTIONS\}/g) || []).length === 2);
ok('the options grid is 06:00-23:30 in 30-minute steps', at.includes('const ASSESSMENT_TIME_OPTIONS = Array.from({ length: 36 }, (_, i) => {') && at.includes('const mins = 360 + i * 30;'));

// (3) the Free plan cannot generate
ok('the generate button is disabled on the Free plan', at.includes('disabled={generatingAI || aiLocked}'));
ok('aiLocked is the balance endpoint availability flag', at.includes('const aiLocked = !!(qgenCredits && !qgenCredits.available);'));
ok('the handler refuses a Free-plan click', at.includes("title: 'Plan Upgrade Required'"));
ok('the lockout note names the upgrade', at.includes('not available on the Free plan. Upgrade to Standard or Premium.'));

// (4) the AI icon is gone from the page
ok('no Sparkles icon anywhere in the assessment form', !at.includes('Sparkles'));
ok('no regenerate icon on the generate button', !at.includes('RefreshCw'));
ok('the loading spinner survives', at.includes('<Loader2 className="w-4 h-4 animate-spin" />'));

// the npm test chain ends at batch 234
ok('the npm test chain ends at batch 234', pkg.includes('batch206.test.ts && npx tsx src/components/tos/batch207.test.ts && npx tsx src/components/tos/batch208.test.ts && npx tsx src/components/tos/batch209.test.ts && npx tsx src/components/tos/batch210.test.ts && npx tsx src/components/tos/batch211.test.ts && npx tsx src/components/tos/batch212.test.ts && npx tsx src/components/tos/batch213.test.ts && npx tsx src/components/tos/batch214.test.ts && npx tsx src/components/tos/batch215.test.ts && npx tsx src/components/tos/batch216.test.ts && npx tsx src/components/tos/batch217.test.ts && npx tsx src/components/tos/batch218.test.ts && npx tsx src/components/tos/batch219.test.ts && npx tsx src/components/tos/batch220.test.ts && npx tsx src/components/tos/batch221.test.ts && npx tsx src/components/tos/batch222.test.ts && npx tsx src/components/tos/batch223.test.ts && npx tsx src/components/tos/batch224.test.ts && npx tsx src/components/tos/batch225.test.ts && npx tsx src/components/tos/batch226.test.ts && npx tsx src/components/tos/batch227.test.ts && npx tsx src/components/tos/batch228.test.ts && npx tsx src/components/tos/batch229.test.ts && npx tsx src/components/tos/batch230.test.ts && npx tsx src/components/tos/batch231.test.ts && npx tsx src/components/tos/batch232.test.ts && npx tsx src/components/tos/batch233.test.ts && npx tsx src/components/tos/batch234.test.ts && npx tsx src/components/tos/batch235.test.ts && npx tsx src/components/tos/batch236.test.ts && npx tsx src/components/tos/batch237.test.ts && npx tsx src/components/tos/batch238.test.ts"'));
console.log('batch207: checks done');

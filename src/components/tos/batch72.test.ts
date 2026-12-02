/**
 * Batch 72: five portal fixes.
 * (1) The access-code gate is branded from the facility the device already
 *     knows (lockedCentre), so its Find-my-facility button is never TOS orange.
 * (2) The admin overview's floating mobile sections rail is gone.
 * (3) The reminder title input renders dark, readable text.
 * (4) The exam-programme form starts with no tuition fee and lets any amount
 *     be typed and fully deleted.
 * (5) The exam-programme title comes from the exam dropdown (batch 114) and
 *     is uppercased, and no programme code is shown under its name anywhere.
 */
import { readFileSync } from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`); if (!ok) failed++; };
const gate = readFileSync('src/components/auth/CentreCodeGate.tsx', 'utf8');
const dash = readFileSync('src/components/dashboard/DashboardOverview.tsx', 'utf8');
const cal = readFileSync('src/components/common/CalendarView.tsx', 'utf8');
const prog = readFileSync('src/components/programmes/ProgrammesManager.tsx', 'utf8');
const fees = readFileSync('src/components/programmes/ExamProgrammesFeesTab.tsx', 'utf8');
const fin = readFileSync('src/components/finance/FinanceManager.tsx', 'utf8');
const pub = readFileSync('src/components/public/PublicWebsite.tsx', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

// (1) gate branding
check('the gate is branded from the facility the device already knows',
  gate.includes('brandVars(centre?.accentColor || lockedCentre?.accent)'));

// (2) floating sections rail removed
check('the admin overview has no floating sections rail',
  !dash.includes('sectionsOpen') && !dash.includes('PanelLeft') &&
  dash.includes("id=\"admin-greeting-card\""));

// (3) reminder title readable
check('the reminder title input renders dark text',
  /value=\{formTitle\}[\s\S]{0,420}text-slate-900/.test(cal));

// (4) tuition fee: empty start, raw typing, no forced zero
check('the programme form starts with no tuition fee',
  prog.includes("    fee: '',") && prog.includes("      fee: '',") && !prog.includes('45000,'));
check('the fee input keeps what is typed and allows deleting it all',
  prog.includes('setFormData({ ...formData, fee: e.target.value })') &&
  !prog.includes('fee: Number(e.target.value)') && !prog.includes('step={500}'));
check('the fee field is optional and the edit form keeps the saved amount',
  prog.includes('Tuition fee (&#8358;)') && !prog.includes('Tuition fee (&#8358;) *') && prog.includes("fee: String(prog.fee ?? ''),"));

// (5) the title is picked from the exam dropdown and uppercased; the old
// free-text title input is gone since batch 114.
check('the exam-programme title comes from the exam dropdown, uppercased',
  prog.includes('label="Exam Program *"') &&
  prog.includes('String(val).toUpperCase()') &&
  !prog.includes('Exam Program Title *'));
check('no programme code is shown under its name anywhere',
  !prog.includes('Code: {prog.code}') && !fees.includes('{programme.code}') &&
  !fin.includes('{p.code}') && !pub.includes('{prog.code}'));

check('batch 72 registered in the test chain',
  (pkg.scripts.test || '').includes('batch72.test.ts'));

if (failed) { console.log(`batch 72: ${failed} check(s) failed`); process.exit(1); }
console.log('batch 72: all checks pass');

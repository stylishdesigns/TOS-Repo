/**
 * Batch 95 tests: the admin enrolment form matches the sign-up flow's branded
 * controls (date-of-birth calendar, gender and state dropdowns), a manually
 * enrolled student saves before any seat step so the record always reaches the
 * directory, and the post-sign-in loading splash + identity resolution can no
 * longer hang or flash the Tutorial OS wordmark on a facility's own door.
 * Source-of-truth checks (read the code, assert its shape).
 */
import { readFileSync } from 'fs';

let pass = 0;
let fail = 0;
const expect = (cond: boolean, label: string) => {
  if (cond) { pass++; console.log(`  ok ${label}`); }
  else { fail++; console.error(`  FAIL ${label}`); }
};

const list = readFileSync('src/components/students/StudentsList.tsx', 'utf8');
const ctx = readFileSync('src/context/AppContext.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

console.log('Batch 95: the enrolment form uses the facility-branded controls');
expect(list.includes("import { BrandDatePicker } from '../ui/BrandDatePicker';"), 'StudentsList: the branded calendar is imported');
expect(!list.includes('type="date"'), 'StudentsList: no native date input left anywhere');
expect(!list.includes('<select'), 'StudentsList: no native dropdown left anywhere');
expect(list.includes('accent={brandAccent'), 'StudentsList: the calendar follows the facility accent');
const formRegion = list.slice(list.indexOf('Date of Birth *'));
expect(formRegion.includes('BrandDatePicker'), 'StudentsList: date of birth sits on the branded calendar');
const genderRegion = formRegion.slice(formRegion.indexOf('Gender *'), formRegion.indexOf('State *'));
expect(genderRegion.includes('<ModernSelect'), 'StudentsList: gender sits on the branded dropdown');
expect(genderRegion.includes("{ value: 'Male', label: 'Male' }"), 'StudentsList: gender keeps its two options');
const stateRegion = formRegion.slice(formRegion.indexOf('State *'), formRegion.indexOf('Phone Number'));
expect(stateRegion.includes('<ModernSelect'), 'StudentsList: state sits on the branded dropdown');
expect(stateRegion.includes("NIGERIAN_STATES.map((st) => ({ value: st, label: st }))"), 'StudentsList: state keeps every Nigerian state');

console.log('Batch 95: a manually enrolled student always reaches the directory');
expect(!ctx.includes('await activateStudentMembership(id);'), 'AppContext: addStudent no longer activates a membership before the save');
expect(ctx.includes('const newStudent = {') && ctx.includes("await setDoc(doc(db, 'students', id), tenantWrite(newStudent));"), 'AppContext: the student record itself is still written');
expect(ctx.includes("title: 'Enrollment Blocked'") && ctx.includes('description: e.message'), 'AppContext: a failed save surfaces the real server reason');
expect(list.includes('const handleAddStudentSubmit = async'), 'StudentsList: the enrolment submit awaits the save');
// Batch 96 moved the enrolment through the server invite (login minted like a staff invite); still awaited.
expect(list.includes('await inviteStudent('), 'StudentsList: the save is genuinely awaited, not fired');
expect(list.includes('The server\'s real reason was already shown as a toast'), 'StudentsList: a failed save keeps the form open instead of saying success');

console.log('Batch 95: the login loading can no longer hang or flash the Tutorial OS wordmark');
expect(ctx.includes('const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T>'), 'AppContext: the bounded-read helper exists');
const boundedReads = ctx.split('await withTimeout(').length - 1;
expect(boundedReads >= 5, `AppContext: every identity read is bounded (found ${boundedReads})`);
expect(ctx.includes("reject(new Error('auth-read-timeout'))"), 'AppContext: a timed-out read falls into the offline path');
expect(app.includes("if (doorSlug()) return false;"), 'App: a browser tab on a facility door never loads the TOS wordmark splash');
expect(app.includes('const doorBrand = cachedDoorBrand(slug);'), 'App: the door splash carries the door\'s own remembered colour');
expect(app.includes("import { applyAccentToRoot, cachedAccentFor, cachedDoorBrand, doorSlug, rememberAccent, rememberDoorBrand } from './lib/brandCache';"), 'App: the door colour helper is imported');

console.log('');
console.log(`Batch 95: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);

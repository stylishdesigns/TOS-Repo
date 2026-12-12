// Batch 906: the student registration surfaces are rebuilt around one
// three-step flow. The old one-page StudentOnboarding form is deleted, a
// half-registered (skeleton) student now completes inside the same flow in
// complete mode, and the flow remembers where a student stopped: a return
// visit to Get Started reopens at the exact step and fields they left, and
// an email that already holds an account lands on a sign-in page instead of
// a second registration. A student whose account has no record in this
// facility is signed out to the welcome screen, never trapped on a form.

import { readFileSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';

const ok = (cond: boolean, label: string) => { if (!cond) failures.push(label); else passed++; };
let passed = 0;
const failures: string[] = [];
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const portal = read('src/components/student-portal/StudentPortal.tsx');
const flow = read('src/components/auth/StudentSignupFlow.tsx');
const srv = read('src/server/extendedRoutes.ts');
const b244 = read('src/components/tos/batch244.test.ts');
const b301 = read('src/components/tos/batch301.test.ts');

// 1. the old form is gone, everywhere
ok(!existsSync(join(root, 'src/components/student-portal/StudentOnboarding.tsx')), 'the old one-page StudentOnboarding form is deleted');
let onboardingRefs = 0;
const walk = (dir: string) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if ((f.name.endsWith('.tsx') || f.name.endsWith('.ts')) && f.name !== 'batch906.test.ts') {
      if (readFileSync(p, 'utf8').includes('StudentOnboarding')) onboardingRefs++;
    }
  }
};
walk(join(root, 'src'));
ok(onboardingRefs === 0, 'no source file references the deleted form anymore');

// 2. the portal gate routes by why the profile is missing
ok(portal.includes("import { StudentSignupFlow } from '../auth/StudentSignupFlow';"), 'the portal mounts the three-step flow');
ok(portal.includes("useState<'loading' | 'ok' | 'skeleton' | 'missing' | 'error'>('loading')"), 'the gate records why the profile is missing');
ok(portal.includes("setProfileGate(exists ? (skeleton ? 'skeleton' : 'ok') : 'missing');"), 'the snapshot classifies the student record: complete, skeleton or missing');
ok(portal.includes("profileGate !== 'missing' || signedOutForMissing || !user") && portal.includes('signOut(auth).catch(() => undefined);'), 'a record-less account signs out to the welcome screen');
ok(portal.includes("profileGate === 'error'") && portal.includes('Try again') && portal.includes('Sign out'), 'a profile-read error keeps the session with a retry and a sign-out escape');
ok(portal.includes("profileGate === 'skeleton' && profileSeed") && portal.includes('completeMode'), 'a half-registered student completes inside the flow');

// 3. the flow remembers where the student stopped
ok(flow.includes('tos:signup-draft:'), 'the draft is keyed per facility');
ok(flow.includes('draftableForm') && flow.includes("const { password, confirmPassword, ...rest } = f;"), 'the draft never stores the passwords');
ok(flow.includes('setFormStep(draft.formStep)') && flow.includes('We picked up where you left off.'), 'a return visit reopens at the exact step the student left');
ok(flow.includes('email-registered?email=') && flow.includes("setAccountExists(true);\n                  setExistingEmail(email);\n                  setStep('done');"), 'a draft email that already belongs to an account lands on the sign-in page');
ok(flow.includes('form: draftableForm(form), formStep, savedAt: Date.now(),'), 'the draft saves as the student types');

// 4. an existing account is a sign-in page, never an error wall
ok(flow.includes("emailStatus === 'registered'") && flow.includes('You can log in with it instead.'), 'the account step flags a registered email as the student types');
ok(flow.includes("if (emailStatus === 'registered') {\n      setAccountExists(true);"), 'the create step refuses to double-register a known email');
ok(flow.includes("if (err?.code === 'auth/email-already-in-use') {\n        // Batch 906: an existing account is not an error wall."), 'the create attempt catching an existing account lands on the finish page');
ok(flow.includes('You already have an account') && flow.includes('Log in instead') && flow.includes('This is not me. Start a new registration'), 'the finish page offers sign-in and a fresh-registration escape');
ok(!flow.includes('An account already exists with this email. Use'), 'the old inline error copy is gone');

// 5. complete mode finishes a skeleton record without creating anything
const saveStart = flow.indexOf('const handleSaveProfile = async () => {');
const saveEnd = flow.indexOf('const handleGoogle = async () => {');
const saveBlock = flow.slice(saveStart, saveEnd);
ok(saveStart > -1 && saveEnd > saveStart, 'complete mode has its own save path');
ok(saveBlock.includes("setDoc(doc(db, 'students', uid)") && saveBlock.includes('{ merge: true }'), 'complete mode merges into the record that already exists');
ok(saveBlock.includes('skeleton: false'), 'saving a profile completes the registration');
ok(!saveBlock.includes('createUserWithEmailAndPassword') && !saveBlock.includes('totalFee') && !saveBlock.includes('paymentStatus') && !saveBlock.includes('paidAmount') && !saveBlock.includes('outstandingBalance') && !saveBlock.includes('regNumber'), 'complete mode touches no locked field and creates no account');
ok(saveBlock.includes("...(centreId ? { centreId } : {})"), 'complete mode keeps the record inside its facility');
ok(flow.includes('usernameValue === String(seed?.username || \'\').toLowerCase()'), 'complete mode lets the student keep their own username');
ok(flow.includes("{completeMode ? 'Confirm' : 'Account'}"), 'the last step reads as a confirmation in complete mode');
ok(flow.includes("(completeMode ? 'Back to welcome' : 'Back to home')"), 'the back control in complete mode leads to the welcome screen');
ok(flow.includes("{completeMode ? 'Profile complete!' : 'Congratulations!'}"), 'the finish page speaks complete mode');

// 6. exam type first, subjects filtered by the department
ok(flow.indexOf('>Exam type<') < flow.indexOf('>Department<'), 'the exam type is the first field of the academic step');
ok(flow.includes('departmentOpensSubject(s, form.department)'), 'the subject list filters General plus the chosen department');

// 7. the server answers whether an email already holds an account
ok(srv.includes("app.get('/api/public/email-registered'") && srv.includes('adminAuth.getUserByEmail(email)'), 'the email check route reads the account register');
ok(srv.includes("includes('user-not-found')") && srv.includes("res.json({ registered: false }), 'check-failed' })".replace("res.json({ registered: false }), 'check-failed' })", "res.json({ registered: false, error: 'check-failed' })")), 'an unknown email is simply not registered; a broken check never blocks a signup');

// 8. the older chain tests follow the new flow
ok(b244.includes("read('src/components/auth/StudentSignupFlow.tsx')") && b244.includes("the registration flow puts the exam type before the department"), 'batch244 now reads the flow and asserts exam-first');
ok(b301.includes("readFileSync('src/components/auth/StudentSignupFlow.tsx', 'utf8')"), 'batch301 follows the flow too');

// 9. chain guards realigned to 907
for (const n of ['batch901', 'batch902', 'batch903', 'batch904', 'batch905']) {
  ok(readFileSync(join(root, `src/components/tos/${n}.test.ts`), 'utf8').includes("'no batch 907 yet'"), `${n}: ahead-guard moved to 907`);
}
ok(!existsSync(join(root, 'src/components/tos/batch907.test.ts')), 'no batch 907 yet');

console.log(`batch906: ${passed} passed, ${failures.length} failed`);
if (failures.length) { failures.forEach((f) => console.log(`  FAIL: ${f}`)); process.exit(1); }

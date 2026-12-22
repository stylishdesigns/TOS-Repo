// Batch 1024: every assessment carries its tag. The classwork/assignment
// pair is no longer optional: classwork starts pre-selected in both the
// admin and tutor forms, the two switch freely (no more disabled/grayscale
// locking), and publishing refuses while neither is on. Old assessments
// keep their stored tags; editing a tagless one forces a pick before save.
import { readFileSync, existsSync } from 'fs';

const pass: string[] = []; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass.push(m); else fails.push(m); };
const cbt = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

// 1. the default opens on classwork, in both forms
ok(cbt.includes("// BATCH 1024: classwork is pre-selected so every assessment carries its tag.\n    isClasswork: true,\n    isAssignment: false,"), 'the admin form defaults to classwork');
ok(tutor.includes("// BATCH 1024: classwork is pre-selected so every assessment carries its tag.\n    isClasswork: true,\n    isAssignment: false,"), 'the tutor form defaults to classwork');
ok(cbt.includes("// BATCH 1024: the reset also starts on classwork, never tagless.\n      isClasswork: true,"), 'the admin reset reopens on classwork');
ok(tutor.includes("// BATCH 1024: the reset also starts on classwork, never tagless.\n      isClasswork: true,"), 'the tutor reset reopens on classwork');

// 2. publishing refuses while neither tag is on
const GUARD_MSG = 'Pick whether this assessment is Classwork or Assignment before publishing.';
ok(cbt.includes(GUARD_MSG) && cbt.includes('if (!setupData.isClasswork && !setupData.isAssignment) {'), 'the admin publish refuses a tagless assessment');
ok(tutor.includes(GUARD_MSG) && tutor.includes('if (!setupData.isClasswork && !setupData.isAssignment) {'), 'the tutor publish refuses a tagless assessment');
ok(cbt.indexOf(GUARD_MSG) < cbt.indexOf('isClasswork: setupData.isClasswork,'), 'the admin refusal sits before the exam payload is built');
ok(tutor.indexOf(GUARD_MSG) < tutor.indexOf('isClasswork: setupData.isClasswork || false,'), 'the tutor refusal sits before the exam payload is built');

// 3. the pair switches freely: no disabled locking, no grayscale gating
ok(!cbt.includes('disabled={setupData.isAssignment}') && !cbt.includes('disabled={setupData.isClasswork}'), 'the admin checkboxes no longer lock each other out');
ok(!tutor.includes('disabled={setupData.isAssignment}') && !tutor.includes('disabled={setupData.isClasswork}'), 'the tutor checkboxes no longer lock each other out');
ok(!cbt.includes('opacity-40 grayscale'), 'the admin toggle lost its grayscale gating');
ok(!tutor.includes('opacity-40 grayscale'), 'the tutor toggle lost its grayscale gating');
ok(cbt.includes('tap Assignment to switch, tap Classwork to switch back'), 'the admin toggle names the free switch where it is written');
ok(tutor.includes('tap Assignment to switch, tap Classwork to switch back'), 'the tutor toggle names the free switch where it is written');

// 4. old assessments keep their stored tags; the payload still carries both flags
ok(cbt.includes('isClasswork: !!exam.isClasswork,') && cbt.includes('isAssignment: !!exam.isAssignment,'), 'the admin edit still loads the stored tag faithfully');
ok(tutor.includes('isClasswork: !!exam.isClasswork,') && tutor.includes('isAssignment: !!exam.isAssignment,'), 'the tutor edit still loads the stored tag faithfully');
ok(cbt.includes('isClasswork: setupData.isClasswork,') && cbt.includes('isAssignment: setupData.isAssignment,'), 'the admin payload still carries both flags');
ok(tutor.includes('isClasswork: setupData.isClasswork || false,') && tutor.includes('isAssignment: setupData.isAssignment || false,'), 'the tutor payload still carries both flags');
ok(readFileSync('src/components/student-portal/tabs/CbtTab.tsx', 'utf8').includes('exam.isClasswork'), 'the student side still reads the tag chips');

// 5. chain
ok(chainState.includes('const NEWEST = 1041;'), 'the chain horizon records batch 1024');
ok(existsSync('src/components/tos/batch1024.test.ts'), 'the batch 1024 test file exists');
ok(!existsSync('src/components/tos/batch1030.test.ts'), 'no batch 1030 test file exists yet');

console.log(`batch1024: ${pass.length} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
console.log('batch1024: checks complete');

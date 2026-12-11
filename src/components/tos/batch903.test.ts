// Batch 903 (reserved band, essay session): two changes from the owner's
// Friday-night message. (1) The admin assessment form no longer carries an
// Assessment Type selector: the Tutors Assessment / Tutors Mock dropdown is
// gone, so every assessment a facility admin creates from the form is a
// Tutors Assessment (the General default). Already-created Tutors Mocks stay
// listed and still edit as mocks. (2) The acquisition lock now covers all
// three modes: a waiting preview in ANY mode (a bank fetch, processed pasted
// questions, generated AI questions) disables the other two acquisition
// tiles until the preview is cleared, in the admin and tutor composers alike.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const FILES: [string, string][] = [
  ['CBTManager', 'src/components/academics/CBTManager.tsx'],
  ['AssessmentTab', 'src/components/tutor-portal/tabs/AssessmentTab.tsx'],
];

for (const [name, path] of FILES) {
  const src = readFileSync(path, 'utf8');

  // 1. All three waiting flags, one per acquisition mode.
  ok(src.includes("const bankPreviewWaiting = setupData.questionInputMode === 'Bank' && bankQ.length > 0;"),
    `${name}: bank waiting flag`);
  ok(src.includes("const pastePreviewWaiting = setupData.questionInputMode === 'Paste' && pasteQ.length > 0;"),
    `${name}: paste waiting flag`);
  ok(src.includes("const aiPreviewWaiting = setupData.questionInputMode === 'AI' && generatedQuestions.length > 0;"),
    `${name}: AI waiting flag`);

  // 2. Every tile locks when either OTHER mode has a preview waiting.
  ok(src.includes('disabled={pastePreviewWaiting || aiPreviewWaiting}'),
    `${name}: bank tile locks while a paste or AI preview waits`);
  ok(src.includes('disabled={bankPreviewWaiting || aiPreviewWaiting}'),
    `${name}: paste tile locks while a bank or AI preview waits`);
  ok(src.includes('disabled={bankPreviewWaiting || pastePreviewWaiting}'),
    `${name}: AI tile locks while a bank or paste preview waits`);
  ok(!src.includes('disabled={bankPreviewWaiting}'),
    `${name}: no bare bank-only lock left`);
  ok(!src.includes('disabled={pastePreviewWaiting}') && !src.includes('disabled={aiPreviewWaiting}'),
    `${name}: no single-source locks left`);

  // 3. Locked tiles dim and show the blocked cursor.
  ok((src.match(/\(pastePreviewWaiting \|\| aiPreviewWaiting\) \? ' opacity-50 cursor-not-allowed' : ''/g) || []).length === 1,
    `${name}: bank tile dims`);
  ok((src.match(/\(bankPreviewWaiting \|\| aiPreviewWaiting\) \? ' opacity-50 cursor-not-allowed' : ''/g) || []).length === 1,
    `${name}: paste tile dims`);
  ok((src.match(/\(bankPreviewWaiting \|\| pastePreviewWaiting\) \? ' opacity-50 cursor-not-allowed' : ''/g) || []).length === 1,
    `${name}: AI tile dims`);

  // 4. One mode-neutral unlock hint.
  ok((src.match(/Clear the question preview before switching to another acquisition mode\./g) || []).length === 1,
    `${name}: the unlock hint is mode-neutral`);
  ok(!src.includes('Clear the question bank preview before switching'),
    `${name}: the bank-only hint wording is gone`);
}

// 5. The admin form: Assessment Type removed, creation fixed to Tutors Assessment.
const admin = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
ok(!admin.includes('label="Assessment Type"'), 'admin: the Assessment Type selector is gone');
ok(!admin.includes("{ value: 'Mock', label: 'Tutors Mock' }"), 'admin: the Tutors Mock option is gone from the form');
ok(admin.includes("frequency: 'General' as 'General' | 'Mock'"), 'admin: fresh setups default to Tutors Assessment');
ok(!admin.includes("onChange={(val) => setSetupData({...setupData, frequency: val})}"), 'admin: nothing else lets the form switch frequency');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
ok(!tutor.includes('label="Assessment Type"'), 'tutor: no Assessment Type selector there either');

// 6. The band guards stay aligned.
const b901 = readFileSync('src/components/tos/batch901.test.ts', 'utf8');
ok(b901.includes("'no batch 904 yet'"), 'batch901 ahead-guard moved to 904');
ok(!b901.includes("'no batch 903 yet'"), 'batch901 no longer guards 903');
const b902 = readFileSync('src/components/tos/batch902.test.ts', 'utf8');
ok(b902.includes("'no batch 904 yet'"), 'batch902 ahead-guard moved to 904');
ok(!existsSync('src/components/tos/batch904.test.ts'), 'no batch 904 yet');

console.log(`batch903: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }

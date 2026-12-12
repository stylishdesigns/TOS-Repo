// Batch 902 (reserved band, essay session): the acquisition row locks to one
// source at a time. Once a Question Bank fetch leaves a preview waiting, the
// Paste and AI buttons stop responding to clicks until the preview is
// cleared, so a composer can never carry two sources' questions pending at
// publish time. The two mode labels now read the way the owner words them:
// Paste copied questions, AI question generation.
// Batch 903 widened the lock to all three acquisition modes and dropped the
// admin Assessment Type selector; the expectations below track that state.

import { readFileSync, existsSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const FILES: [string, string][] = [
  ['CBTManager', 'src/components/academics/CBTManager.tsx'],
  ['AssessmentTab', 'src/components/tutor-portal/tabs/AssessmentTab.tsx'],
];

for (const [name, path] of FILES) {
  const src = readFileSync(path, 'utf8');

  // 1. The labels read the owner's wording.
  ok(src.includes('>Paste copied questions</span>'), `${name}: paste label renamed`);
  ok(src.includes('>AI question generation</span>'), `${name}: AI label renamed`);
  ok(!src.includes('Paste Copied Text'), `${name}: old paste label gone`);
  ok(!src.includes('>AI Generation</span>'), `${name}: old AI label gone`);

  // 2. The lock: a waiting bank preview disables the other two modes.
  ok(src.includes("const bankPreviewWaiting = setupData.questionInputMode === 'Bank' && bankQ.length > 0;"),
    `${name}: lock flag is bank mode with a waiting preview`);
  ok(src.includes('disabled={bankPreviewWaiting || aiPreviewWaiting}') && src.includes('disabled={bankPreviewWaiting || pastePreviewWaiting}'),
    `${name}: Paste and AI still carry the bank lock`);
  ok((src.match(/\(bankPreviewWaiting \|\| (ai|paste)PreviewWaiting\) \? ' opacity-50 cursor-not-allowed' : ''/g) || []).length === 2,
    `${name}: locked buttons dim and show the blocked cursor`);
  ok((src.match(/Clear the question preview before switching to another acquisition mode\./g) || []).length === 1,
    `${name}: the lock hint tells the user how to unlock`);
}

// 3. The band guards stay aligned.
const b901 = readFileSync('src/components/tos/batch901.test.ts', 'utf8');
ok(b901.includes("'no batch 905 yet'"), 'batch901 ahead-guard moved to 905');
ok(!b901.includes("'no batch 902 yet'"), 'batch901 no longer guards 902');
ok(!existsSync('src/components/tos/batch905.test.ts'), 'no batch 905 yet');

console.log(`batch902: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL: ' + f)); process.exit(1); }

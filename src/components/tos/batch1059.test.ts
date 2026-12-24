// Batch 1059: the mock bank component is gone from the console. Right after
// the mock bank's leftover questions were purged (the bank read 0 on the
// live console), the user asked to delete the component completely so only
// the practice bank ever shows. The bank-chooser hub, the mock card, the
// "How they differ" table, the mock library tabs and the mock papers tab are
// all removed: Question Bank now opens straight into the practice bank. The
// library and bank-tab components stay; the shell pins them to practice.
import { strict as assert } from 'assert';
import * as fs from 'fs';

let n = 0;
const ok = (c: boolean, msg?: string) => { n += 1; assert.ok(c, msg); };
const src = (p: string) => fs.readFileSync(p, 'utf8');

// The mock bank component file is deleted outright.
ok(!fs.existsSync('src/components/tos/TosQuestionHub.tsx'), 'TosQuestionHub.tsx removed');

// No mock-bank UI strings survive in the portal shell.
const portal = src('src/components/tos/TosPortal.tsx');
for (const gone of ['TosQuestionHub', 'QuestionBankHub', 'MockPapersTab', 'QB_SUBS_MOCK',
  'BankMode', 'isMock', 'MOCK BANK', 'Open Mock Bank', 'How they differ', 'Switch bank',
  'bank-scope-mock', 'onNewMock', 'TOS_qb_stream']) {
  ok(!portal.includes(gone), `portal free of "${gone}"`);
}

// The practice shell stays whole: banner, tabs, screens, summary read.
ok(portal.includes('YOU ARE IN THE PRACTICE BANK'), 'practice banner kept');
ok(portal.includes('QB_SUBS_PRACTICE'), 'practice tabs kept');
ok(portal.includes('kind="practice"'), 'library and bank tabs pinned to practice');
ok(portal.includes('/api/tos/questionbank/bank-summary'), 'summary read kept');
ok(portal.includes('<QuestionLibraryTab refreshKey={fullKey} kind="practice" />'), 'library tab wired');
ok(portal.includes('<QuestionBankTab refreshKey={fullKey} view="edit" kind="practice" />'), 'import & edit tab wired');
ok(portal.includes('<QuestionBankTab refreshKey={fullKey} view="publish" kind="practice" />'), 'publish tab wired');

// The library and bank-tab components themselves are untouched.
ok(fs.existsSync('src/components/tos/TosQuestionLibrary.tsx'), 'library component kept');
ok(fs.existsSync('src/components/tos/TosQuestionBank.tsx'), 'bank tab component kept');

console.log(`batch1058: ${n} checks passed`);

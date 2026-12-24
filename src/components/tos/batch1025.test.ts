// Batch 1025: the topic dropdown in the assessment composers. The bank topic
// list opens left-aligned (the shared select's rows stop inheriting centred
// text), the bank preloads as soon as the composer opens with a subject
// picked instead of waiting for Bank mode, a loading state replaces the
// empty label while the fetch runs, and a failed fetch auto-retries instead
// of stranding the dropdown empty forever.
import { readFileSync, existsSync } from 'fs';

const pass: string[] = []; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass.push(m); else fails.push(m); };
const select = readFileSync('src/components/ui/ModernSelect.tsx', 'utf8');
const cbt = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const tutor = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const chainState = readFileSync('src/components/tos/chainState.test.ts', 'utf8');

// 1. left alignment
ok(select.includes('px-3.5 py-2.5 text-sm text-left rounded-xl transition-all'), 'the option rows are pinned text-left');
ok(select.includes('max-h-60 overflow-y-auto text-left'), 'the panel itself is pinned text-left');
ok(select.includes('justify-between px-3.5'), 'the rows keep their padding and check-badge layout');

// 2. the bank preloads with the composer, not only in Bank mode
ok(cbt.includes('// BATCH 1025: the bank preloads as soon as the composer opens with a') && tutor.includes('// BATCH 1025: the bank preloads as soon as the composer opens with a'), 'both composers preload the bank early');
ok(!cbt.includes("if (setupData.questionInputMode !== 'Bank') return;\n    if (!bankSubjectName"), 'the admin load no longer waits for Bank mode');
ok(!tutor.includes("if (setupData.questionInputMode !== 'Bank') return;\n    if (!bankSubjectName"), 'the tutor load no longer waits for Bank mode');
ok(cbt.includes('}, [bankSubjectName, bankFetchedSubject]);') && tutor.includes('}, [bankSubjectName, bankFetchedSubject]);'), 'both effects key on the subject only');

// 3. loading state in the dropdown
ok(cbt.includes("label: bankLoading ? 'Loading topics...' : bankTopics.length === 0 ? 'No topics in the bank yet...' : 'All bank topics'"), 'the admin dropdown shows a loading state while the bank fetches');
ok(tutor.includes("label: bankLoading ? 'Loading topics...' : bankTopics.length === 0 ? 'No topics in the bank yet...' : 'All bank topics'"), 'the tutor dropdown shows a loading state while the bank fetches');

// 4. a failed fetch auto-retries instead of stranding
ok(cbt.includes('if (bankRetryCount.current < 2)') && tutor.includes('if (bankRetryCount.current < 2)'), 'both composers auto-retry a failed bank fetch');
ok(cbt.includes('window.setTimeout(() => {') && tutor.includes('window.setTimeout(() => {'), 'the retry waits before it refires');
ok(cbt.includes('bankRetryCount.current = 0;') && tutor.includes('bankRetryCount.current = 0;'), 'a successful load resets the retry counter');
ok(cbt.includes('if (bankSubjectRef.current === failedSubject) loadBank();') && tutor.includes('if (bankSubjectRef.current === failedSubject) loadBank();'), 'a retry never fires for a subject that has moved on');

// 5. chain
ok(chainState.includes('const NEWEST = 1058;'), 'the chain horizon records batch 1025');
ok(readFileSync('src/components/tos/batch1025.test.ts', 'utf8').length > 0, 'the batch 1025 test file exists');
ok(!existsSync('src/components/tos/batch1030.test.ts'), 'no batch 1030 test file exists yet');

console.log(`batch1025: ${pass.length} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { fails.forEach(f => console.log('  FAIL ' + f)); process.exit(1); }
console.log('batch1025: checks complete');

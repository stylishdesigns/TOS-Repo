// Batch 269: a Fetch press that draws nothing says so. The bank picker's
// auto-pick bailed with a bare return when every question in the pool was
// already drawn, leaving the form silent under the "Fetch 10 Questions"
// button, which read as a broken page (the user's "instead of going
// silent" report). The picker now keeps a noFresh note: an empty draw
// flips it on and the panel says "Every bank question for <subject> is
// already drawn. Clear the fetched set or pick another subject." A
// successful draw or a clear turns it off again, and switching subject or
// topic resets it so a stale note cannot survive a subject change.
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const fails: string[] = [];
const ok = (cond: boolean, msg: string) => { if (cond) pass++; else { fail++; fails.push(msg); } };

const picker = readFileSync('src/components/common/BankQuestionPicker.tsx', 'utf8');
const cbt = readFileSync('src/components/academics/CBTManager.tsx', 'utf8');
const at = readFileSync('src/components/tutor-portal/tabs/AssessmentTab.tsx', 'utf8');
const er = readFileSync('src/lib/examRegistryClient.ts', 'utf8');

// ---- 1. the empty draw speaks
ok(picker.includes('const [noFresh, setNoFresh] = React.useState(false);'), 'the picker keeps a no-fresh note');
ok(/if \(picked\.length === 0\) \{ setNoFresh\(true\); return; \}/.test(picker), 'an empty draw turns the note on instead of a bare return');
ok(picker.includes('Every bank question for {subjectName} is already drawn.'), 'the panel names the exhausted pool');
ok(picker.includes('Clear the fetched set or pick another subject.'), 'the note offers the two ways out');

// ---- 2. the note does not outlive its subject
ok(/React\.useEffect\(\(\) => \{ setNoFresh\(false\); setKindFilter\('all'\); \}, \[subjectName, topicFilter\]\)/.test(picker), 'switching subject or topic resets the note');
ok(/const clearSet = \(\) => \{[\s\S]*?setNoFresh\(false\);/.test(picker), 'clearing the set resets the note');
ok(/setNoFresh\(false\);\s*\n\s*setLastDrawn\(picked\.map/.test(picker), 'a successful draw clears the note');

// ---- 3. the ready line hides while the exhausted note shows
ok(picker.includes('!noFresh && pool.length > 0'), 'the ready-to-draw line hides while the note shows');
ok(!/if \(picked\.length === 0\) return;/.test(picker), 'no bare silent return remains');

// ---- 4. guard: no newer batch in the guarded files
let newer = 0;
for (const d of [picker, cbt, at, er]) {
  if (/Batch\s*289|Batch\s*29[0-9]|Batch\s*3[0-9][0-9]/.test(d)) newer++;
}
ok(newer === 0, 'no batch 289+ refs');

console.log(`batch269: ${pass} passed, ${fail} failed`);
if (fail) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }

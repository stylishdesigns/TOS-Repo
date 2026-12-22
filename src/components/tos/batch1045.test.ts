// Batch 1045: the facility settings exam picker lists WAEC and NECO as
// separate exam programmes (the one merged unit stays TOS-bank-only), and the
// student performance subject breakdown calls the grade band a Scale.
import { readFileSync } from 'fs';

let pass = 0;
const fails: string[] = [];
const ok = (cond: boolean, label: string) => { if (cond) pass++; else fails.push(label); };
const read = (p: string) => readFileSync(p, 'utf8');

const set = read('src/components/settings/SettingsView.tsx');
const sb = read('src/components/student-portal/tabs/performance/SubjectBreakdown.tsx');
const tosLib = read('src/components/tos/TosQuestionLibrary.tsx');

// 1. Settings: every registry exam sits on its own row; the collapse is gone.
ok(set.includes('(regDocs || [])') && set.includes('.filter((r: { name: string }) => r.name)'), 'settings rows come straight from the registry, one row per exam');
ok(!set.includes('collapseWaecNecoChips'), 'the settings picker no longer collapses WAEC and NECO into one row');

// 2. Seed: a legacy merged programme ticks both separate rows.
ok(set.includes("if (n === 'WAEC & NECO') {") && set.includes("picks.push('WAEC')") && set.includes("picks.push('NECO')"), 'a legacy merged programme seeds both rows');

// 3. Save: the WAEC/NECO rows count a legacy merged programme as existing, so
// ticking one never creates a duplicate, and it archives only when both rows
// are dropped.
ok(set.includes("isExamPair && n === 'WAEC & NECO'"), 'the WAEC/NECO rows count a legacy merged programme as existing');
ok(set.includes("=== 'WAEC & NECO' && regPicks.includes(other)") && set.includes('archiveIds'), 'a legacy merged programme archives only when both rows are dropped');

// 4. Performance subject breakdown: the grade band is a Scale, not a WAEC scale.
ok(sb.includes('Scale: A1 (\u226575)') && !sb.includes('WAEC scale'), 'the breakdown footnote says Scale, not WAEC scale');

// 5. The one merged unit stays where it belongs: TOS bank management only.
ok(tosLib.includes('collapseWaecNecoChips(exams as any).map'), 'the TOS question bank keeps the one merged unit');

console.log(`batch1045: ${pass} checks passed${fails.length ? `, ${fails.length} failed` : ''}`);
if (fails.length) { for (const f of fails) console.error('FAIL ' + f); process.exit(1); }

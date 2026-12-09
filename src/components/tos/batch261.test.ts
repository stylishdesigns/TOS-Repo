// Batch 261: the registry matcher reads the subject's name off the registry's
// {name, department} entries instead of stringifying them. The public
// endpoint serves normalizeExamSubjects' object shape (batch 133), so the old
// String(s) read turned every entry into "[OBJECT OBJECT]" and the composers'
// subject lists came out empty while the Subjects page (which reads s.name
// directly) counted the same registry fine. The WAEC+NECO merge in
// collapseWaecNecoChips had the same stringify bug and pushed the garbage
// string into the merged chip's subject list.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0; let fail = 0;
const R: string[] = [];
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; R.push(name); } };
const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const root = 'src';
const er = src(`${root}/lib/examRegistryClient.ts`);
const at = src(`${root}/components/tutor-portal/tabs/AssessmentTab.tsx`);
const cbt = src(`${root}/components/academics/CBTManager.tsx`);
const sv = src(`${root}/components/settings/SettingsView.tsx`);

// registrySubjectsForExam: object-aware name read
ok('er: string entries pass through', er.includes("typeof s === 'string' ? s"));
ok('er: name read off the object entry', er.includes('s?.name ?? s?.NAME'));
ok('er: trim + uppercase kept', er.includes("raw.trim().toUpperCase()"));
ok('er: dedupe kept', er.includes('!out.includes(up)'));

// the broken stringify pattern is gone from the file
ok('er: registry stringify bug gone', !er.includes("String(s || '').trim().toUpperCase()"));
ok('er: merge stringify bug gone', !er.includes("String(s || '').toUpperCase()"));

// collapseWaecNecoChips: the NECO -> WAEC merge keeps entry shape and dedupes by name
ok('er: merge pushes the raw entry, not a string', er.includes('(waec as any).subjects.push(s)'));
ok('er: merge dedupes by extracted name', (er.match(/trim\(\)\.toUpperCase\(\) === up/g) || []).length >= 1);
ok('er: WAEC chip rename intact', er.includes("name: 'WAEC & NECO'"));
ok('er: batch 259 public-endpoint fallback intact', er.includes('list.length > 0 ? list : authed()'));

// both composers and the settings seeder still ride the shared matcher
ok('cbt: uses the shared matcher', cbt.includes('registrySubjectsForExam(registryExams, programmeName)'));
ok('at: uses the shared matcher', at.includes('registrySubjectsForExam(registryExams, programmeName)'));
ok('sv: seeder uses the shared matcher', sv.includes('registrySubjectsForExam(regDocs, r.name)'));

// guard: no newer batch in the guarded files
const files = [er, at, cbt, sv];
let newer = 0;
for (const d of files) {
  if (/Batch\s*26[2-9]/.test(d)) newer++;
}
ok('no batch 262+ refs', newer === 0);

console.log(`batch 261: ${pass} passed, ${fail} failed`);
if (fail) { console.log(R.join('\n')); process.exit(1); }

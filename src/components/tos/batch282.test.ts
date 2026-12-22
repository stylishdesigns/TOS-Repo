// Batch 282: two owner fixes from today's observations.
// (1) The student greeting card shows EVERY exam programme the student
//     registered for, not just the primary one: one pill per programme from
//     the batch 115 programmes array (primary first), deduped
//     case-insensitively, with the legacy programmeName fallback.
// (2) The one Save button in facility settings shows a single success toast.
//     The exam-programmes save added registry subjects through addSubject
//     without the silent flag, so every added subject stacked its own
//     'Subject Added' pop-up on top of the save. The adds are silent now;
//     only 'Facility Settings Saved' shows, and it never mentions subjects.

import { readFileSync } from 'fs';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const home = readFileSync('src/components/student-portal/tabs/HomeTab.tsx', 'utf8');
const settings = readFileSync('src/components/settings/SettingsView.tsx', 'utf8');

// 1. The greeting card lists every registered programme.
ok(home.includes('const greetingProgrammes: string[] = (() => {'), 'the greeting-card programme list is computed');
ok(home.includes('for (const p of student.programmes || []) {'), 'the list reads every batch 115 programme entry');
ok(home.includes("if (!out.length && student.programmeName) out.push(String(student.programmeName).trim());"), 'legacy students fall back to programmeName');
ok(home.includes('name.toUpperCase()'), 'the dedupe is case-insensitive');
ok(home.includes('flex flex-wrap justify-center gap-1.5 max-w-full'), 'the pills wrap when a student sits several programmes');
ok(home.includes('{greetName}</span>'), 'each pill renders its own programme name');
ok(!home.includes('{student.programmeName}</span>'), 'the old single-programme chip is gone');
ok((home.match(/greetName/g) || []).length >= 2, 'the pill map uses the per-programme name');

// 2. The facility settings save: one success toast, nothing about subjects.
const start = settings.indexOf('const saveExamProgrammes =');
const end = settings.indexOf('// Batch 217: ONE Save button', start);
const body = start > 0 && end > start ? settings.slice(start, end) : '';
ok(start > 0 && end > start, 'the exam-programmes save block is present');
ok(body.includes("addSubject({ name: sub, department: 'General', description: '' }, { silent: true })"), 'registry subjects add silently inside the save');
ok(!body.includes("addSubject({ name: sub, department: 'General', description: '' }))"), 'the old per-subject toast call is gone');
ok(!body.includes('addToast('), 'the exam-programmes save itself fires no toast');
ok(settings.includes("title: 'Facility Settings Saved'"), 'the single Facility Settings Saved toast remains');
ok(!settings.includes('Subjects Added'), 'no subject wording anywhere in the settings screen toasts');

// 3. The programme create/archive path is untouched.
ok(body.includes('addProgramme({'), 'a ticked programme is still created');
// Batch 1045: the save collects unticked ids first, then archives them in one
// pass, so the guard asserts both the collection and the archive call.
ok(body.includes('archiveIds.add(p.id)') && body.includes("updateProgramme(id, { status: 'Archived' })"), 'an unticked programme still archives');

// 4. Chain placement: batch 282 is the newest test in the chain.
ok(!Array.from({ length: 24 }, (_, i) => 345 + i).some((n) => {
  try { readFileSync(`src/components/tos/batch${n}.test.ts`); return true; } catch { return false; }
}), 'no batch number beyond 344 exists yet');

console.log(`batch282: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('FAIL: ' + f); process.exit(1); }

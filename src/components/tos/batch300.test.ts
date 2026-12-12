// Batch 300: facilities can no longer add subjects by hand. TOS owns the
// exam registry and the pipeline that carries its subjects to facilities,
// so the facility Subjects Manager loses the "Add Subject" button and the
// manual add/edit form entirely: subjects come from the registry picker
// (one-tap add) and facilities can still delete ones they no longer teach.
// The empty-registry copy now points at TOS adding to the registry instead
// of the removed button.
import { readFileSync } from 'node:fs';

const pass: string[] = [];
const fails: string[] = [];
function ok(label: string, cond: boolean): void {
  (cond ? pass : fails).push(label);
}

const sm = readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');

// 1. The manual add path is gone.
ok('the Add Subject button is gone', !sm.includes('Add Subject'));
ok('the add handler is gone', !sm.includes('handleOpenAdd'));
ok('the add/edit modal is gone', !sm.includes('Add / Edit Subject Modal'));
ok('the manual subject-name input is gone', !sm.includes('FURTHER MATHEMATICS'));
ok('the form submit handler is gone', !sm.includes('const handleSubmit'));
ok('the form state is gone', !sm.includes('const [formData'));
ok('the editing state is gone', !sm.includes('const [editingSubject'));
ok('the open state is gone', !sm.includes('const [showModal'));
ok('the manual-edit updateSubject path is gone', !sm.includes('updateSubject'));
ok('the Plus import is gone', !/^\s*Plus,$/m.test(sm));
ok('the X import is gone', !/^\s*X,$/m.test(sm));
ok('the ModernSelect import is gone', !sm.includes("from '../ui/ModernSelect'"));

// 2. The registry pipeline stays: facilities still pick and add.
ok('the registry picker is still there', sm.includes('Pick from the exam registry'));
ok('the registry one-tap add is still there', sm.includes('addSubject('));
ok('the registry department map is still there', sm.includes('registryDepartmentMap'));

// 3. Facilities can still remove subjects they no longer teach.
ok('the delete confirm is still there', sm.includes('confirmDelete'));
ok('the delete handler is still there', sm.includes('deleteSubject'));

// 4. The empty-registry copy points at TOS, not a removed button.
ok('the empty-registry copy names TOS as the source', sm.includes('TOS adds subjects to the registry'));

// 5. No batch number beyond 300 exists yet.
ok('no batch number beyond 309 exists yet', !Array.from({ length: 24 }, (_, i) => 310 + i).some((n) => {
  try {
    return readFileSync(`src/components/tos/batch${n}.test.ts`, 'utf8').length > 0;
  } catch {
    return false;
  }
}));

if (fails.length) {
  console.log(`batch300: ${pass.length} passed, ${fails.length} failed`);
  fails.forEach((f) => console.log('FAIL:', f));
  process.exit(1);
}
console.log(`batch300: ${pass.length} passed`);

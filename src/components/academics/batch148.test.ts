/**
 * Batch 148: two more fixes from the admin's retest.
 * 1. One tap on a registry subject adds it to the facility's list right away,
 *    so the check mark and Added tag come straight from the saved list and
 *    survive a refresh. The pick-and-confirm staging is gone.
 * 2. The View/Edit button beside a subject row is gone: facilities pick from
 *    the registry, they no longer edit subjects. Delete stays.
 */
import fs from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { failed += 1; console.error(`FAIL ${name}`); } else { console.log(`ok   ${name}`); }
};

const subj = fs.readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');

// ---- 1. Tap to add, permanent marks ---------------------------------------
check('one tap adds the subject through addFromRegistry', subj.includes('const addFromRegistry'));
check('the tap writes a real subject with the registry department', subj.includes("department: subjectDepartments(hit)[0] as SubjectEntry['department']"));
check('the add is silent so the single pop-up is the only confirmation', subj.includes('}, { silent: true }'));
check('one pop-up per tap, naming the subject', subj.includes("title: 'Subject Added'"));
check('a double tap cannot create a duplicate subject', subj.includes('addingRef.current.has(up)'));
check('a subject already on the list never adds again', subj.includes('some((s) => s.name.trim().toUpperCase() === up)'));
check('the row is a tappable button that goes quiet once added', subj.includes('onClick={() => addFromRegistry(prog.name, sub.name)}') && subj.includes('disabled={isAdded}'));
check('no pick-and-confirm staging is left behind', !subj.includes('toggleRegPick') && !subj.includes('addPicked') && !subj.includes('regAdded') && !subj.includes('regPicks'));
check('the checkbox is gone from the picker rows', !subj.includes('type="checkbox"'));
check('the footer tells the truth about the tap', subj.includes('Tap a subject to add it'));
check('the marks still read the saved facility list, so they survive a refresh', subj.includes('planSubjectAdds(list, (subjects || []).map((sub) => sub.name), [])'));
check('the collapsed header count still shows before anyone opens anything', subj.includes('already in your subjects'));

// ---- 2. No more editing subjects -------------------------------------------
check('the View/Edit button beside a subject row is gone', !subj.includes('View and Edit Subject') && !subj.includes('handleOpenEdit'));
check('the edit icon import went with it', !subj.includes('Edit2'));
check('delete stays on the row', subj.includes('Delete Subject'));
check('manual adds stay gone (batch 300): subjects come only from the registry', !subj.includes('Add New Subject'));

process.exit(failed ? 1 : 0);

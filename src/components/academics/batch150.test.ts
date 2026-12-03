/**
 * Batch 150: the registry marks read the facility's saved list, not the
 * session's picks. The admin's screen recording caught the bug: a subject
 * sitting on the saved list showed no mark and "0 of N already in your
 * subjects", because "already" only counted names picked during the session,
 * so the marks vanished on refresh. Now every registry subject already on the
 * saved list is marked, in every exam's list, whatever was picked.
 */
import fs from 'fs';
import { planSubjectAdds, type ExamSubject } from '../../lib/examSubjects';

let failed = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { failed += 1; console.error(`FAIL ${name}`); } else { console.log(`ok   ${name}`); }
};

const JAMB_LIST = [
  { name: 'USE OF ENGLISH', department: 'General' },
  { name: 'MATHEMATICS', department: 'Science' },
  { name: 'PHYSICS', department: 'Science' },
  { name: 'BIOLOGY', department: 'Science' },
  { name: 'FRENCH', department: 'General' },
] as ExamSubject[];

// A facility whose saved list holds three of the five, saved under mixed
// casing and stray spaces exactly as real data arrives.
const saved = ['Mathematics', 'physics', ' Biology '];

const noPicks = planSubjectAdds(JAMB_LIST, saved, []);
check('a saved subject is marked with nothing picked this session', noPicks.already.includes('MATHEMATICS') && noPicks.already.includes('PHYSICS') && noPicks.already.includes('BIOLOGY'));
check('matching survives casing and stray spaces', noPicks.already.length === 3 && noPicks.toAdd.length === 0);
check('the collapsed header and footer count what is really saved', noPicks.already.length === 3);

const picksNew = planSubjectAdds(JAMB_LIST, saved, ['FRENCH']);
check('a genuinely new subject still queues to add', picksNew.toAdd.length === 1 && picksNew.toAdd[0].name === 'FRENCH' && picksNew.already.length === 3);

const picksKnown = planSubjectAdds(JAMB_LIST, saved, ['MATHEMATICS']);
check('tapping a subject already on the list never duplicates it', picksKnown.toAdd.length === 0 && picksKnown.already.includes('MATHEMATICS'));

const subj = fs.readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');
check('the picker still marks rows straight from the saved list', subj.includes('const isAdded = plan.already.includes(sub.name)'));
check('the picker adds on tap with no session staging left', subj.includes('const addFromRegistry') && !subj.includes('toggleRegPick'));

process.exit(failed ? 1 : 0);

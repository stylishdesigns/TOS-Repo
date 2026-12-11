/**
 * Batch 133: centralised subject lists per exam programme. The TOS admin
 * maintains one subject list for every exam in the registry (each subject
 * tagged with its department), the public exam-registry read serves it, the
 * registry panel in the TOS console edits it, and the facility's Subjects
 * manager picks from it with a checklist instead of typing subjects.
 */
import * as fs from 'fs';
import { normalizeExamSubjects, planSubjectAdds, SUBJECT_DEPARTMENTS, EXAM_SUBJECT_CAP, type ExamSubject } from '../../lib/examSubjects';

let failures = 0;
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`ok   ${name}`);
  else { failures++; console.log(`FAIL ${name}`); }
};
const routes = fs.readFileSync('src/server/extendedRoutes.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const videos = fs.readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8'); // batch 134: the registry moved from TosVideos into the Settings tab
const subjectsMgr = fs.readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');
const pkg = fs.readFileSync('package.json', 'utf8');

// --- lib: normalizeExamSubjects ---
check('lib: department list is General, Science, Commercial, Arts',
  JSON.stringify(SUBJECT_DEPARTMENTS) === JSON.stringify(['General', 'Science', 'Commercial', 'Arts']));
check('lib: non-array input normalises to an empty list', JSON.stringify(normalizeExamSubjects('nope')) === '[]');
check('lib: strings are accepted as bare names (batch 213 uppercases)', JSON.stringify(normalizeExamSubjects(['Biology'])) === JSON.stringify([{ name: 'BIOLOGY', department: 'General', departments: ['General'] }]));
check('lib: names are trimmed and blank names dropped',
  JSON.stringify(normalizeExamSubjects([{ name: '  Biology  ' }, { name: '   ' }])) === JSON.stringify([{ name: 'BIOLOGY', department: 'General', departments: ['General'] }]));
check('lib: duplicates collapse case-insensitively, first spelling wins (batch 213 stores uppercase)',
  JSON.stringify(normalizeExamSubjects([{ name: 'Biology' }, { name: 'biology' }, { name: 'BIOLOGY' }])) === JSON.stringify([{ name: 'BIOLOGY', department: 'General', departments: ['General'] }]));
check('lib: known departments kept, unknown or blank fall back to General',
  JSON.stringify(normalizeExamSubjects([
    { name: 'Physics', department: 'Science' },
    { name: 'Commerce', department: 'Commercial' },
    { name: 'Government', department: 'Arts' },
    { name: 'Weird', department: 'Vocational' },
    { name: 'None', department: '' },
  ])) === JSON.stringify([
    { name: 'PHYSICS', department: 'Science', departments: ['Science'] },
    { name: 'COMMERCE', department: 'Commercial', departments: ['Commercial'] },
    { name: 'GOVERNMENT', department: 'Arts', departments: ['Arts'] },
    { name: 'WEIRD', department: 'General', departments: ['General'] },
    { name: 'NONE', department: 'General', departments: ['General'] },
  ]));
check('lib: names cap at 60 characters', normalizeExamSubjects([{ name: 'x'.repeat(90) }])[0].name.length === 60);
check('lib: the list caps at 60 subjects', normalizeExamSubjects(Array.from({ length: 80 }, (_, i) => ({ name: `S${i}` }))).length === EXAM_SUBJECT_CAP);

// --- lib: planSubjectAdds ---
const registry: ExamSubject[] = [
  { name: 'General Mathematics', department: 'General' },
  { name: 'Physics', department: 'Science' },
  { name: 'Economics', department: 'Commercial' },
];
const plan = planSubjectAdds(registry, ['general mathematics'], ['Physics', 'physics', 'General Mathematics', 'Yoruba']);
check('lib: plan adds registry subjects the facility lacks', JSON.stringify(plan.toAdd) === JSON.stringify([{ name: 'Physics', department: 'Science' }]));
check('lib: plan reports already-added names for the checklist', JSON.stringify(plan.already) === JSON.stringify(['General Mathematics']));
check('lib: picks that are not on the registry list are ignored', !plan.toAdd.some((s) => s.name === 'Yoruba'));

// --- server: the registry stores and serves the subject lists ---
check('server: PATCH exam-types/:id accepts the subject list',
  routes.includes('if (req.body?.subjects !== undefined)') &&
  routes.includes('update.subjects = normalizeExamSubjects(req.body.subjects)'));
check('server: a non-array subjects body is rejected', routes.includes("throw httpError(400, 'The subject list must be a list of subjects.')"));
check('server: the public exam-registry read serves each exam\u0027s subjects', /subjects: normalizeExamSubjects\(e\.subjects\),/.test(routes));

// --- console: the registry panel edits the subject list ---
check('types: TosExamType carries subjects with departments',
  /subjects\?: Array<\{ name: string; department: string \}>;/.test(types));
check('console: the registry panel has a subject list editor', videos.includes('Save subjects') && videos.includes('subject list editor'));
// Batch 249 realignment: the combined WAEC & NECO card PATCHes both registry
// docs, so the save target is a `target` id, not the row's own ex.id.
check('console: the editor saves through the registry PATCH',
  videos.includes('{ subjects }') && videos.includes('/api/tos/exam-types/${encodeURIComponent(target)}`'));
check('console: drafts are normalised before save', videos.includes('normalizeExamSubjects(draftOf(ex))'));

// --- facility: the Subjects manager picks from the registry list ---
check('facility: the Subjects screen fetches the public exam registry', subjectsMgr.includes("fetch('/api/public/exam-registry')"));
check('facility: picking plans adds against the existing subjects', subjectsMgr.includes('planSubjectAdds'));
check('facility: one tap adds the subject straight to the saved list', subjectsMgr.includes('const addFromRegistry') && subjectsMgr.includes('}, { silent: true }'));
check('facility: the picker card reads "Pick from the exam registry"', subjectsMgr.includes('Pick from the exam registry'));
check('facility: one programme dropdown open at a time', subjectsMgr.includes("setRegOpen((cur) => (cur === examKey ? '' : examKey))"));
check('facility: already-added subjects show the Added chip with its check mark and stay untouchable', subjectsMgr.includes('<Check className="w-3 h-3" /> Added'));
check('facility: a programme with no registry list tells the truth', subjectsMgr.includes('no subject list for'));

if (failures > 0) { console.log(`batch133: ${failures} checks failed`); process.exit(1); }
console.log('batch133: all checks passed');

/** Batch 119 checks: facility-type exam programmes are picked from the exam registry, never typed. */
import { legacyExamsOf, normExamName, toggleExamPick } from './facilityTypeExams';

let passed = 0;
function check(label: string, cond: boolean) { if (cond) { passed++; } else { console.error('FAIL ' + label); process.exitCode = 1; } }
function eq(label: string, got: unknown, want: unknown) { check(label + ' (got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want) + ')', JSON.stringify(got) === JSON.stringify(want)); }

const REG = ['IJMB', 'JAMB', 'JUPEB', 'NECO', 'WAEC'];

// normExamName matches the server's sanitisation exactly
check('norm trims and uppercases', normExamName('  waec ') === 'WAEC');
check('norm slices to 24 characters like the server', normExamName('X'.repeat(30)).length === 24);
check('norm drops empty names', normExamName('   ') === '');

// legacy exams: saved exams the registry does not know stay visible, nothing silently dropped
eq('legacy finds exams outside the registry', legacyExamsOf(['JAMB', 'TRCN', 'WAEC'], REG), ['TRCN']);
eq('legacy matches case-insensitively', legacyExamsOf(['jamb'], REG), []);
eq('legacy keeps nothing when every exam is registered', legacyExamsOf(REG, REG), []);
eq('legacy on an empty pick list', legacyExamsOf([], REG), []);

// toggling adds and removes from the library
eq('toggle adds a registry exam', toggleExamPick(['JAMB'], 'WAEC', REG, 8).next, ['JAMB', 'WAEC']);
eq('toggle normalises the name before adding', toggleExamPick(['JAMB'], ' waec ', REG, 8).next, ['JAMB', 'WAEC']);
eq('toggle removes case-insensitively', toggleExamPick(['JAMB', 'WAEC'], 'jamb', REG, 8).next, ['WAEC']);
eq('toggle keeps the list unchanged on an empty name', toggleExamPick(['JAMB'], '   ', REG, 8), { next: ['JAMB'], err: '' });
eq('toggling twice returns to the start', toggleExamPick(toggleExamPick([], 'WAEC', REG, 8).next, 'WAEC', REG, 8).next, []);

// the cap blocks the 9th pick with a message, removal always works
eq('toggle blocks past the cap', toggleExamPick(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], 'JAMB', REG, 8), { next: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], err: 'Up to 8 exam programmes per kind. Remove one to add another.' });
eq('toggle at the cap still allows removal', toggleExamPick(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], 'A', REG, 8).next, ['B', 'C', 'D', 'E', 'F', 'G', 'H']);
eq('toggle with cap 0 treats the cap as off', toggleExamPick(['A', 'B', 'C'], 'JAMB', REG, 0).next, ['A', 'B', 'C', 'JAMB']);

console.log('BATCH119: ' + passed + ' checks passed');

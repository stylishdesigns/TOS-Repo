// Batch 926: mocks move to one document per day per exam programme, so
// JAMB, WAEC and IJMB can all hold mocks on the same day and run all year.
// The document id carries the exam programme (mock-<date>-<examKey>) while
// legacy mock-<date> documents keep working; the day-freedom check, the
// series planner, the scheduler's day documents, cancels and voids all
// follow the mock's own id shape. On the student side every date read goes
// through the programme-aware read: the day card answers with the mock the
// student actually sat on a past day and the picked programme's own mock on
// today and upcoming days; the exam loop (start, paper, save, submit) names
// its mock; the board day default reads the board's own mockDate; and the
// facility mirror's board and paper routes resolve the programme too.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { examKeyOf, programmeMockIdFor } from '../../server/examProgrammeGate';

let pass = 0; const fails: string[] = [];
const ok = (c: boolean, m: string) => { if (c) pass++; else fails.push(m); };

const root = join(import.meta.dirname, '..', '..', '..');
const gate = readFileSync(join(root, 'src/server/examProgrammeGate.ts'), 'utf8');
const mockRoutes = readFileSync(join(root, 'src/server/mockRoutes.ts'), 'utf8');
const studentRoutes = readFileSync(join(root, 'src/server/studentMockRoutes.ts'), 'utf8');

// 1. The exam key and the programme-scoped mock id.
ok(examKeyOf('JAMB') === 'jamb', 'examKeyOf normalises case');
ok(examKeyOf('WAEC/NECO') === 'waec_neco', 'examKeyOf normalises separators');
ok(examKeyOf('  IJMB  ') === 'ijmb', 'examKeyOf trims');
ok(programmeMockIdFor('2026-12-20', 'jamb') === 'mock-2026-12-20-jamb', 'the programme id carries the exam key');
ok(programmeMockIdFor('2026-12-20', 'WAEC/NECO') === 'mock-2026-12-20-waec_neco', 'the programme id normalises the exam name');
ok(programmeMockIdFor('2026-12-20', '') === 'mock-2026-12-20', 'an empty exam key keeps the legacy id');

// 2. Creation: the id carries the programme and the free-day check is per programme.
ok(mockRoutes.includes('const id = programmeMockIdFor(date, examType);'), 'the created mock id carries the exam programme');
ok(mockRoutes.includes("assertMockDatesFree(dates, '', title, exam.name);"), 'creation checks the day free for its own programme');
ok(mockRoutes.includes('assertMockDatesFree(dates, id, mock.title, String(mock.examType'), 'editing checks the day free for the mock\'s programme');
ok(mockRoutes.includes('examLabel?: string'), 'the day-freedom check takes the programme label');
ok(mockRoutes.includes('no other mock of the same programme covers it'), 'a date is free per programme');
ok(mockRoutes.includes("where('date', 'in', dates.slice(0, 30))"), 'the single-day check reads every document on the date, legacy or programme-scoped');
ok(mockRoutes.includes('function mockChildIdsOf(mock: any): string[]'), 'the day-document helper exists');
ok(mockRoutes.includes('? mockChildIdsOf(mock)\n        : [id];'), 'cancel and void walk every day through the helper', );
ok(mockRoutes.includes('const childId = legacyShape ? `mock-${d}` : `mock-${d}-${mockKey}`;'), 'the scheduler\'s day documents follow the mock\'s own id shape');
ok(mockRoutes.includes("String(mock.id || '') !== (legacyShape ? `mock-${dates[0]}` : `mock-${dates[0]}-${mockKey}`)"), 'the stale draft cleanup follows the id shape too');

// 3. The series plans one programme's papers, so its day check is per programme.
ok(mockRoutes.includes("existingStatuses(papers, 'waec_neco')"), 'the series reads its own programme\'s mocks');
ok(mockRoutes.includes("examKeyOf(d?.examType) !== key"), 'the existing-day map scopes to the series\' programme');
ok(mockRoutes.includes("doc(programmeMockIdFor(p.date, 'waec_neco'))"), 'the series writes programme-scoped documents');
ok(mockRoutes.includes("id: programmeMockIdFor(p.date, 'waec_neco'),"), 'the series document id carries the programme');
ok(!mockRoutes.includes('function examKeyOf(raw: unknown): string {'), 'the local exam key helper moved to the shared module');
ok(mockRoutes.includes("import { examKeyOf, programmeMockIdFor } from './examProgrammeGate';"), 'the shared helpers are imported');

// 4. Student side: every date read is programme-aware.
ok(studentRoutes.includes('export async function mocksForDate(date: string)'), 'the date read helper exists');
ok(studentRoutes.includes('async function openTodayAttempt('), 'the open-attempt resolver exists');
ok(studentRoutes.includes('String(bodyMockId'), 'the resolver honours the mock id the exam screen names');
ok(studentRoutes.includes('`mock-${today}`,'), 'legacy attempts still answer on their plain id');
ok(studentRoutes.includes('const dateMocks = (await mocksForDate(date)).slice()'), 'the day card reads every mock on the date');
ok(studentRoutes.includes("const sat = dateMocks.find((mm) => String((attemptOf.get(String(mm.id)) || {}).status || '') === 'submitted');"), 'a past day answers with the mock the student actually sat');
ok(studentRoutes.includes('const yMocks = await mocksForDate(yesterday);'), 'the unseen check reads every mock on yesterday');
ok(studentRoutes.includes('unseen = { mockId: String(yMocks[yi].id), date: yesterday };'), 'the unseen result names the mock it belongs to');

// 5. The exam loop names its mock; the attempt id shape is unchanged.
ok(studentRoutes.includes('const mockId = String(mock.id);'), 'the start resolves today\'s mock from the date');
ok(studentRoutes.includes("!String(parsed.mockId || '').startsWith(`mock-${today}`)"), 'the paper link still has to be today\'s mock');
ok(studentRoutes.includes('const live = await openTodayAttempt(ctx.caller.uid, today, (req.body as any)?.mockId);'), 'save and submit resolve the live attempt');
ok(studentRoutes.includes('`${live.mockId}__${ctx.caller.uid}`'), 'the attempt id stays mockId plus student');
ok(studentRoutes.includes("There is no mock today."), 'the start keeps its no-mock message');
ok(studentRoutes.includes("There is no mock today for your facility."), 'the start keeps its facility gate message');
ok(studentRoutes.includes("Pick the day it sits."), 'the start keeps its programme mismatch message');

// 6. Boards: one board per programme per day, default day read from mockDate.
ok(studentRoutes.includes(".where('mockDate', '>=', oldest)"), 'the default board day walks the newest boards first');
ok(studentRoutes.includes("doc(`mock-${d}`)))"), 'the legacy board-day scan stays as the fallback');
ok(studentRoutes.includes('const candidateIds = [`mock-${date}`];'), 'the day board resolves legacy and programme boards');
ok(studentRoutes.includes('const mockId = boardIdx >= 0 ? candidateIds[boardIdx] : candidateIds[0];'), 'the board the programme asked for wins');
ok(studentRoutes.includes("const qProgRaw = String((req.query as any)?.programme || '').slice(0, 120);"), 'the mirror paper takes the programme pick');
ok(studentRoutes.includes("There is no mock on that day.'"), 'the mirror keeps its no-mock message');

// 7. The old per-date direct reads are gone.
ok(!studentRoutes.includes(".doc(`mock-${date}`).get()"), 'no student route reads the date document directly any more');
ok(!mockRoutes.includes(".doc(`mock-${d}`).get()"), 'no console route reads the date document directly any more');

// 8. Prior batches still stand.
ok(studentRoutes.includes("app.get('/api/student/mock/calendar-days'"), 'batch 927: the mock calendar route stands');
ok(studentRoutes.includes('Batch 320: the exam-programme picker'), 'batch 320: the programme picker still stands');
ok(!existsSync(join(root, 'src/components/tos/batch944.test.ts')), 'no batch 944 yet');

console.log(`batch926: ${pass} checks passed`);
if (fails.length) { console.error(fails.map((f) => `FAILED: ${f}`).join('\n')); process.exit(1); }

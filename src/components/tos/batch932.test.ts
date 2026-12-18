// Batch 932: chat reference cards for assessments and timetable classes,
// and the contrast fix on the study-material card. From the user's live
// checks: the material card a staff member sends showed white text on white
// (the mine card used the translucent white style the dark console uses on a
// white bubble), so a card the sender is about to see now wears the facility
// brand with white text the way the receiver's dark side always did; the tap
// line shows a spinner instead of "Tap to open" while the send is still in
// flight, and a pending card cannot be tapped into a viewer with nothing in
// it. Then the missing assessment picker: staff get an Assessment row in the
// chat composer's plus menu, a picker of their facility's active assessments
// (drafts, mocks and anything already over are not shareable), newest first,
// capped at ten, a preview with an optional caption, and the thread renders
// a compact card that opens the assessment's details as a popup inside the
// chat. Facility admins also get a Timetable row for upcoming active
// classes from their facility's timetable; tutors do not (the timetable is
// theirs to read, not to share). Students never get a picker but see both
// cards and open them the same way. Only the id travels: the server reads
// the assessment or class itself, checks it belongs to the poster's
// facility, refuses drafts and non-active classes, and hands the snapshot
// through all three read mappings plus the room lists.

import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

const root = process.cwd();
const src = (p: string) => readFileSync(join(root, 'src', p), 'utf8');
const comp = src('components/communications/ChatManager.tsx');
const tab = src('components/student-portal/tabs/ChatTab.tsx');
const server = src('server/chatRoutes.ts');
const mat = src('components/communications/materialRef.tsx');
const assess = src('components/communications/assessmentRef.tsx');
const tt = src('components/communications/timetableRef.tsx');

let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, label: string) => { if (c) { pass++; } else { fails.push(label); } };

// 1. The contrast fix: a card the sender wears the facility brand, white on
// brand, and a pending card never invites a tap into an empty viewer.
ok(mat.includes("mine ? 'bg-[var(--brand,#EA580C)] border-transparent' : 'bg-white border-slate-200 shadow-sm'"), 'a material card the sender sees wears the facility brand with white text');
ok(!mat.includes('bg-white/10 border-white/20'), 'the unreadable white-on-white mine card is gone');
ok(mat.includes("mine ? 'text-white' : 'text-slate-800'"), 'the title stays readable on both sides');
ok(mat.includes("mine ? 'text-white/70' : 'text-slate-400'"), 'the sub line follows the sides');
ok(mat.includes("mine ? 'text-white/90' : 'text-orange-600'"), 'the tap line follows the sides');
ok(mat.includes("{!pending ?"), 'the tap line never shows a spinner word');
ok(mat.includes('disabled={pending}'), 'a pending card cannot be tapped');
ok(mat.includes('block text-left w-[248px] rounded-xl px-3 py-2.5 border'), 'the card keeps its size');

// 2. The assessment picker: staff only, active only.
ok(comp.includes("onClick={() => { setAttachSheet(false); setAssessSheetOpen(true); }}"), 'the plus menu carries the assessment row');
ok(comp.includes('bg-amber-50 border border-amber-100 text-amber-600'), 'the assessment row wears its own amber tile');
ok(comp.includes("Share one of your facility's active assessments"), 'the row explains what it shares');
ok(comp.includes("e.frequency !== 'Mock'"), 'the picker skips mocks');
ok(comp.includes('if (Number.isFinite(end) && end < nowMs) return false;'), 'the picker skips assessments already over');
ok(comp.includes('start < todayMid'), 'the picker skips assessments that started before today');
ok(comp.includes('.slice(0, 10)'), 'the picker caps at ten');
ok(comp.includes("String(b.createdAt || b.startTime || '').localeCompare"), 'the picker lists newest first');
ok(assess.includes('Share an assessment'), 'the sheet has its own header');
ok(assess.includes("Your facility's active assessments, newest first. Pick one to attach."), 'the sheet explains itself');
ok(comp.includes('No active assessments in your facility yet.'), 'the empty sheet says where assessments come from');
ok(comp.includes('setAssessModal(e);'), 'picking opens the preview');
ok(comp.includes('send({ assessment: e, text: assessCaption.trim() });'), 'sending posts the reference with its caption');

// 3. The timetable picker: facility admins only, upcoming active classes.
ok(comp.includes('isAdmin && (\n              <button onClick={() => { setAttachSheet(false); setTtSheetOpen(true); }}'), 'the timetable row is admin-only');
ok(comp.includes('Share an upcoming class from your timetable'), 'the timetable row explains what it shares');
ok(comp.includes("sl.status === 'active' && String(sl.date || '') >= todayIso"), 'the picker keeps upcoming active classes only');
ok(comp.includes("String(a.date || '').localeCompare(String(b.date || ''))"), 'the picker lists soonest first');
ok(comp.includes("const timetableItems = useMemo"), 'the timetable picker is its own memo');
ok(comp.includes("No upcoming classes on your facility's timetable yet."), 'the timetable empty sheet says why');
ok(comp.includes('send({ timetableSlot: sl, text: ttCaption.trim() });'), 'sending posts the class with its caption');

// 4. The cards and the popups inside the chat.
ok(assess.includes('ClipboardList'), 'the assessment card wears the clipboard icon');
ok(assess.includes('Assessment details'), 'tapping an assessment card opens its details');
ok(tt.includes('CalendarDays'), 'the timetable card wears the calendar icon');
ok(tt.includes('Class details'), 'tapping a timetable card opens its details');
ok(comp.includes('{assessViewer && <AssessmentRefViewer'), 'the staff thread opens the assessment popup');
ok(comp.includes('{ttViewer && <TimetableRefViewer'), 'the staff thread opens the class popup');
ok(tab.includes('{assessViewer && <AssessmentRefViewer'), 'the student thread opens the assessment popup');
ok(tab.includes('{ttViewer && <TimetableRefViewer'), 'the student thread opens the class popup');
ok(tab.includes('!m.removed && m.assessmentRef'), 'students see assessment cards in the thread');
ok(tab.includes('!m.removed && m.timetableRef'), 'students see timetable cards in the thread');
ok(comp.includes("lm.fileKind === 'assessment' ? 'Assessment' : lm.fileKind === 'timetable' ? 'Timetable class'"), 'the staff room list names the new kinds');
ok(tab.includes("'assessment' ? 'Assessment' : g.lastMessage.fileKind === 'timetable' ? 'Timetable class'"), 'the student room list names the new kinds too');
ok(comp.includes('isAdmin={isAdmin}'), 'the thread panel knows who is staff');
ok(tab.includes('materialRef?: MaterialRef | null;') && !tab.includes('assessSheetOpen'), 'students get no picker of their own');

// 5. The server: the id travels, the snapshot is written server-side.
ok(server.includes('function assessmentRefPayload'), 'the assessment snapshot builder exists');
ok(server.includes('function timetableRefPayload'), 'the class snapshot builder exists');
ok(server.includes('function readAssessmentRefValue'), 'reads hand the assessment card through a sanitizer');
ok(server.includes('function readTimetableRefValue'), 'reads hand the class card through a sanitizer');
ok(server.includes("adminDb.collection('cbt_exams').doc(wantedAssessment).get()"), 'the staff route reads the real assessment');
ok(server.includes("adminDb.collection('timetable').doc(wantedSlot).get()"), 'the staff route reads the real class');
ok(server.includes("if (cleanRefStr(d?.status, 20) === 'Draft') throw httpError(403, 'Draft assessments cannot be shared yet.');"), 'drafts cannot be shared');
ok(server.includes("if (cleanRefStr(d?.status, 32) !== 'active') throw httpError(403, 'Only active classes can be shared.');"), 'archived classes cannot be shared');
ok((server.match(/!text && !photoUrl && !fileUrl && !materialRef && !assessmentRef && !timetableRef/g) || []).length === 1, 'the staff route accepts a reference without text');
ok((server.match(/assessmentRef: readAssessmentRefValue\(v.assessmentRef\)/g) || []).length === 3, 'all three read mappings carry the assessment card');
ok((server.match(/timetableRef: readTimetableRefValue\(v.timetableRef\)/g) || []).length === 3, 'all three read mappings carry the class card');
ok((server.match(/readAssessmentRefValue\(v.assessmentRef\) \? 'assessment'/g) || []).length === 3, 'every room list previews the assessment');
ok((server.match(/readTimetableRefValue\(v.timetableRef\) \? 'timetable'/g) || []).length === 3, 'every room list previews the class');
const consoleBlock = server.split("collection('tosMaterials').doc(wantedMaterial)")[1] || '';
ok(!!consoleBlock && !consoleBlock.includes('assessmentId'), 'the console route stays study-material only');

// 6. Chain discipline: no batch 935 yet.
ok(!existsSync(join(root, 'src/components/tos/batch948.test.ts')), 'no batch 948 yet');

console.log(`batch932: ${pass} checks passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('FAIL ' + f)); process.exit(1); }

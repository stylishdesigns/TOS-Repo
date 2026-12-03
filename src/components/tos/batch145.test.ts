/**
 * Batch 145: six changes the admin asked for, all console-side.
 * 1. Subject-section toasts confirm once (the double pop-up is gone).
 * 2. Registered subjects carry a permanent check mark + ADDED tag in every
 *    exam's list, matched by name across exams; Use of English never shares
 *    a mark with English Language.
 * 3. "Learning Resources" is renamed "Resources" in the TOS console.
 * 4. The console dashboard wears the current logo and a boxed name.
 * 5. Settings' subject registry gets a left slide-in drawer listing every
 *    registered subject per exam.
 * 6. A question trash bin: 30-day retention, one-tap restore, auto-purge.
 */
import fs from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { failed += 1; console.error(`FAIL ${name}`); } else { console.log(`ok   ${name}`); }
};

const ctx = fs.readFileSync('src/context/AppContext.tsx', 'utf8');
const subj = fs.readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');
const reg = fs.readFileSync('src/components/tos/TosExamRegistry.tsx', 'utf8');
const portal = fs.readFileSync('src/components/tos/TosPortal.tsx', 'utf8');
const videos = fs.readFileSync('src/components/tos/TosVideos.tsx', 'utf8');
const lib = fs.readFileSync('src/server/questionBankLibrary.ts', 'utf8');
const trash = fs.readFileSync('src/components/tos/TosTrash.tsx', 'utf8');
const qLib = fs.readFileSync('src/components/tos/TosQuestionLibrary.tsx', 'utf8');

// ---- 1. Toast dedupe ------------------------------------------------------
check('subject writers accept a silent option', (ctx.match(/opts\?: \{ silent\?: boolean \}/g) || []).length >= 6);
check('all three silent gates exist in the subject writers', (ctx.match(/if \(!opts\?\.silent\) addToast/g) || []).length === 3);
check('the registry import no longer stacks a toast per subject', /addSubject\(\{[\s\S]*?\}, \{ silent: true \}\)/.test(subj));
check('deleting a subject passes silent so only one pop-up shows', subj.includes('deleteSubject(confirmDelete.id, { silent: true })'));

// ---- 2. Check mark + ADDED tag across exams ------------------------------
check('the mark set is matched by name across every exam (upper-trim equality)', reg.includes('registeredNames') && reg.includes("trim().toUpperCase()"));
check('no aliasing exists between Use of English and English Language (marks are name equality only)', !/ENGLISH\s*LANGUAGE.*USE OF ENGLISH|USE OF ENGLISH.*ENGLISH\s*LANGUAGE/.test(reg.split('registeredNames')[1]?.split('const isRegistered')[0] || ''));
check('registered rows show a permanent ADDED tag with a check', reg.includes('>ADDED</span>') && reg.includes('isRegistered(s.name)'));
check('unregistered draft rows show a hollow dot instead', reg.includes('Not registered yet: save the list to register it'));
check('typing an already-registered name warns before it is added', reg.includes('is already registered'));

// ---- 3. Resources rename --------------------------------------------------
check("the TOS tab is named Resources, never Learning Resources", portal.includes("label: 'Resources'") && !portal.includes("label: 'Learning Resources'"));
check('the student-facing copy says Resources', videos.includes('under Resources &gt; Video classes') && !videos.includes('under Learning Resources'));

// ---- 4. Dashboard logo + boxed name --------------------------------------
check('the console brand wears the current logo image, not the shield placeholder', (portal.match(/src="\/tos-brand-icon\.png"/g) || []).length === 2);
check('the name sits in a bordered box (both sidebars)', (portal.match(/rounded-xl border border-orange-500\/40 bg-orange-500\/10 px-2\.5 py-1\.5/g) || []).length === 2);

// ---- 5. All-subjects drawer ----------------------------------------------
check('an All-subjects button opens the drawer from the registry card', reg.includes('All subjects') && reg.includes('setAllOpen(true)'));
check('the drawer slides in from the left and dims the page', reg.includes('transition-transform duration-300 ease-in-out') && reg.includes('-translate-x-full') && reg.includes('bg-black/60'));
check('the drawer lists every exam and its registered subjects', reg.includes('Registered subjects') && reg.includes('has no registered subjects yet.'));

// ---- 6. Trash bin ---------------------------------------------------------
check('trash routes exist behind the TOS gate', lib.includes("/api/tos/questionbank/trash'") && lib.includes('/api/tos/questionbank/trash/restore'));
check('the 30-day retention window is the constant the purge and daysLeft share', lib.includes('const TRASH_DAYS = 30;'));
check('the purge only deletes questions actually past 30 days', lib.includes('at < cutoff') && lib.includes('purgeExpiredRemoved'));
check('restore puts a question back to the status it was removed from', lib.includes("String(d.prevStatus || 'published') === 'draft' ? 'draft' : 'published'"));
check('restore clears the removal fields instead of leaving them behind', lib.includes('removedAt: FieldValue.delete()'));
check('drafts are no longer deleted outright on remove', !lib.includes('batch.delete(doc.ref);\n          acc.change(d, null);') && (lib.match(/prevStatus: prev/g) || []).length >= 2);
check('removal always stamps prevStatus so restore is exact', (lib.match(/prevStatus: prev/g) || []).length >= 4);
check('the console has a Trash section in the nav', portal.includes("{ id: 'trash', label: 'Trash', mlabel: 'Trash', icon: Trash2, group: 'Content' }"));
check('the Trash section renders the bin', portal.includes("{tab === 'trash' && <TosTrash />}") && trash.includes('export const TosTrash'));
check('the bin shows days left and restores in one tap', trash.includes('day${q.daysLeft === 1 ? \'\' : \'s\'} left') && trash.includes('/api/tos/questionbank/trash/restore'));
check('the library copy no longer claims drafts are deleted outright', !qLib.includes('Drafts are deleted outright'));
check('the library copy points at the 30-day trash', qLib.includes('waits 30 days there'));

process.exit(failed ? 1 : 0);

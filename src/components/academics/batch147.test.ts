/**
 * Batch 147: two fixes from the admin's retest.
 * 1. Facility admin subject picker: a subject already in the facility's own
 *    subject list wears a check mark and an Added tag on the row itself, in
 *    every programme's list (Physics added via JAMB shows Added under WAEC
 *    and NECO too), and the collapsed programme header shows the count
 *    without anyone opening anything.
 * 2. Tutor assessment section of the admin (CBTManager): the top-right
 *    global settings gear is gone, the AI logo badge is gone from the
 *    assessment setup form header, and the native datetime picker and its
 *    OK button are replaced by the app-branded date-time picker with no OK
 *    button (every tap applies at once).
 */
import fs from 'fs';

let failed = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { failed += 1; console.error(`FAIL ${name}`); } else { console.log(`ok   ${name}`); }
};

const subj = fs.readFileSync('src/components/academics/SubjectsManager.tsx', 'utf8');
const cbt = fs.readFileSync('src/components/academics/CBTManager.tsx', 'utf8');

// ---- 1. The marks in the facility picker ----------------------------------
check('the collapsed programme header shows how many are already added', subj.includes('already in your subjects'));
check('the header count only shows when something is added', /plan\.already\.length > 0 && \(/.test(subj));
check('already-added rows wear the check mark beside the name', subj.includes('{isAdded && <Check className="w-4 h-4 text-emerald-600 shrink-0"'));
check('the Added tag itself carries a check icon', /inline-flex items-center gap-1 text-\[10px\] font-black text-emerald-700[\s\S]{0,200}<Check className="w-3 h-3" \/> Added/.test(subj));
check('added rows tint emerald so they read as done at a glance', subj.includes("'border-emerald-200 bg-emerald-50/70'"));
check('the marks come from the facility list, so they cross programmes', subj.includes('planSubjectAdds(list, (subjects || []).map((sub) => sub.name), picks)'));

// ---- 2. CBTManager ---------------------------------------------------------
check('the top-right global settings gear is gone', !cbt.includes('Global Settings Trigger'));
check('nothing opens the global grading modal anymore', !cbt.includes('setShowGlobalGradingModal(true)'));
check('the AI logo badge is gone from the setup form header', !cbt.includes('w-10 h-10 md:w-12 md:h-12 bg-white/20 rounded-2xl'));
check('the AI feature itself stays (mode cards keep their sparkles)', (cbt.match(/Sparkles/g) || []).length >= 3);
check('the native datetime-local inputs are gone from CBTManager', !cbt.includes('type="datetime-local"'));
check('the OK confirm buttons are gone', !cbt.includes('Confirm Time') && !cbt.includes('tracking-tighter">ok'));
check('the app-branded picker exists with a month grid', cbt.includes('const AppDateTimePicker') && cbt.includes('grid grid-cols-7 gap-0.5'));
check('hour and minute are app selects, not native inputs', cbt.includes('>Hour</option>') && cbt.includes('>Min</option>'));
check('both assessment windows use the picker', (cbt.match(/<AppDateTimePicker label="Start Window"/g) || []).length === 1 && (cbt.match(/<AppDateTimePicker label="End Window"/g) || []).length === 1);
check('picking a day or time applies at once (no OK step)', cbt.includes('const pickDay = (d: number) => onChange') && cbt.includes('const pickTime = (h: number, m: number) => onChange'));
check('the picker writes the same value format the form already saves', cbt.includes('pad2(selHour ?? 8)}:${pad2(selMin ?? 0)}`'));
check('the DD/MM/YYYY placeholder hint is gone with the native input', !cbt.includes('DD/MM/YYYY HH:MM'));
check('the picker closes by tapping outside, not by confirming', cbt.includes("document.addEventListener('mousedown', onDoc)"));

process.exit(failed ? 1 : 0);

// BATCH 986: the final notice. The day before a student's seat pauses (the
// due date itself, or the joining day for a student with no payment record),
// the sweep sends one more reminder on every channel, whatever the reminder
// settings say and whatever has already gone out. Its own key, so an earlier
// reminder for the same due date never suppresses it: no student is switched
// off without being told the day before.
import { readFileSync } from 'fs';
import { join } from 'path';

let pass = 0;
const fails: string[] = [];
const ok = (cond: unknown, msg: string) => { if (cond) pass++; else fails.push(msg); };
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

const fee = read('src/server/feeReminders.ts');

// the due-date final notice: gated on the lock, never on the reminder settings
ok(fee.includes('if (settings.autoLock && due === today) {'), 'the final notice fires the day before the seat pause');
ok(fee.includes('__final-${due}__email'), 'the final notice has its own email key');
ok(fee.includes('__final-${due}__push'), 'the final notice has its own push key');
ok(fee.includes('__final-${due}__chat'), 'the final notice has its own chat key');
ok(fee.indexOf('__final-${due}__push') < fee.indexOf('if (!settings.enabled) continue;'), 'the final notice runs even when the reminders are switched off');

// it rides every channel whatever the toggles say
ok(fee.split('settings.channels.email').length - 1 === 1, 'the final notice does not wait for the email toggle');
ok(fee.split('settings.channels.push').length - 1 === 1, 'the final notice does not wait for the push toggle');
ok(fee.split('settings.channels.chat').length - 1 === 1, 'the final notice does not wait for the chat toggle');

// the wording names tomorrow's pause
ok(fee.includes('access to the app will be paused until the centre confirms your payment'), 'the chat notice names tomorrow\u2019s pause');
ok(fee.includes('Final notice: access pauses tomorrow'), 'the email names tomorrow\u2019s pause in its subject');
ok(fee.includes('pushTitle: `${centreName}: final notice`'), 'the push is titled final notice');
ok(fee.includes("'fee_final_notice'"), 'the final notice carries its own push kind');

// emailFor learned the final variant without touching the regular reminder
ok(fee.includes('This is a <strong>final reminder</strong>'), 'the final email opens as a final reminder');
ok(fee.includes('disregard this final notice'), 'the final email rewords the paid line');
ok(fee.includes('This is a friendly reminder from <strong>${facility}</strong> about your fees'), 'the regular email copy is untouched');
ok(fee.includes('__${trigger}__email') && fee.includes('__${trigger}__push'), 'the regular reminder keys are untouched');

// the no-record student: their joining day is their warning day
ok(fee.includes('if (settings.autoLock && !due && joinedDay === today) {'), 'a no-record student hears it on their joining day');
ok(fee.includes('__final-norecord__push'), 'the no-record final notice has its own push key');
ok(fee.includes('__final-norecord__chat'), 'the no-record final notice has its own chat key');

if (fails.length) {
  console.log(`FAIL ${pass} ok / ${fails.length} bad`);
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log(`OK batch986: ${pass} checks`);

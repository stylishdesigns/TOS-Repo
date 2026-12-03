// Batch 86: four user changes.
// 1. The Security and Password tab no longer offers two-factor authentication.
// 2. The subject name field saves uppercase, however the admin types it.
// 3. A staff record whose password was already settled shows Active in the
//    staff directory, and first login flips a still-Invited record server-side.
// 4. The announcement form no longer carries an image upload.

import { readFileSync } from 'fs';
const root = process.cwd();

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failures++; };

const settings = readFileSync(`${root}/src/components/settings/SettingsView.tsx`, 'utf8');
check('two-factor is gone from the Security and Password tab', !settings.includes('Two-Factor Authentication') && !settings.includes('twoFactorEnabled'));
check('the password update form still stands', settings.includes('Update Password'));

const subjects = readFileSync(`${root}/src/components/academics/SubjectsManager.tsx`, 'utf8');
check('the subject name field uppercases as the admin types', subjects.includes("name: e.target.value.toUpperCase()"));
check('the saved subject name is uppercase', (subjects.match(/name: formData\.name\.trim\(\)\.toUpperCase\(\),/g) || []).length === 2);
check('the example placeholder is uppercase', subjects.includes('e.g. FURTHER MATHEMATICS'));

const announcements = readFileSync(`${root}/src/components/communications/AnnouncementsManager.tsx`, 'utf8');
check('the announcement form has no image upload', !announcements.includes('announcement-image-upload') && !announcements.includes('Upload Image'));
check('the form image preview is gone', !announcements.includes('formData.imageUrl && ('));
check('the message body field still stands', announcements.includes('Message Body *'));

const provisioning = readFileSync(`${root}/src/server/provisioning.ts`, 'utf8');
check('first login flips a still-Invited staff record to Active', provisioning.includes("staffData.hasChangedPassword !== true || staffData.status === 'Invited'") && provisioning.includes("staffData.status === 'Invited' ? { status: 'Active' }"));
check('a Suspended record is never reactivated by first login', !provisioning.includes("status: 'Active',\n          updatedAt: new Date().toISOString(),"));

const context = readFileSync(`${root}/src/context/AppContext.tsx`, 'utf8');
check('the staff directory shows Active for settled records (tutors)', context.includes("t.status === 'Invited' && t.hasChangedPassword === true"));
check('the staff directory shows Active for settled records (admins)', context.includes("a.status === 'Invited' && a.hasChangedPassword === true"));

if (failures) { console.log('BATCH86 FAILED'); process.exit(1); }
console.log('BATCH86 OK');

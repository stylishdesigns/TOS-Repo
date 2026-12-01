/**
 * Batch 109: four fixes.
 * (1) Personal details: the contact trio (residential address, parent name,
 *     WhatsApp) sits behind Edit again, the WhatsApp label reads
 *     "Parent / Guardian WhatsApp Number", and the email address, sex and
 *     date of birth stay read-only even while editing. The profile picture
 *     stays editable throughout.
 * (2) The ID card: the facility name wraps into two balanced centred lines
 *     when it is long and reads big and white, the footer says
 *     "Issued by the facility" without the verify line, and the caption
 *     under the Download ID Card button is gone.
 * (3) Chat duplicates: the student post route returns the saved message, the
 *     composer drops the optimistic copy before a fallback reload, and a
 *     stuck optimistic copy is swept from any merge after two minutes.
 * (4) The new-chat directory shows every student of the facility (name first,
 *     username not required) and unions the admins collection into staff, so
 *     other admins are reachable even without a membership document.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, '..', '..', '..', rel), 'utf-8');

const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const chat = read('src/server/chatRoutes.ts');
const tab = read('src/components/student-portal/tabs/ChatTab.tsx');
const pkg = JSON.parse(read('package.json'));

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

// --- 1. Personal details ---
ok('MoreTab: the change-counting dirty flag is gone (Edit always opens edit mode)',
  !more.includes('personalTrioDirty'));
ok('MoreTab: the hint names what Edit unlocks',
  more.includes('Edit unlocks everything except your email address, sex and date of birth.'));
ok('MoreTab: the WhatsApp label reads Parent / Guardian WhatsApp Number',
  more.includes('Parent / Guardian WhatsApp Number') && !more.includes('>Guardian WhatsApp Number<'));
ok('MoreTab: the email address is a read-only row everywhere',
  !more.includes('type="email"'));
ok('MoreTab: sex shows as a read-only row with no editor left',
  more.includes('<ReadOnlyRow label="Sex"') && !more.includes('setGender'));
ok('MoreTab: the date picker is out of the personal modal',
  !more.includes('BrandDatePicker'));
{ // Each of the three contact fields has its editable input inside a
  // personalEditing branch and a read-only row as the idle fallback.
  const reg = (pat: RegExp) => pat.test(more);
  ok('MoreTab: the contact trio sits behind Edit',
    reg(/personalEditing \? \(\s*<div>\s*<label[^>]*>\s*Residential Address/) &&
    reg(/personalEditing \? \(\s*<>[\s\S]{0,600}Parent \/ Guardian Name[\s\S]{0,1200}Parent \/ Guardian WhatsApp Number/) &&
    more.includes('<ReadOnlyRow label="Residential Address"') &&
    more.includes('<ReadOnlyRow label="Parent / Guardian Name"') &&
    more.includes('<ReadOnlyRow label="Parent / Guardian WhatsApp Number"'));
}
ok('MoreTab: the save no longer writes email, sex or date of birth',
  /name:\s*updatedFullName,\s*phone,\s*address,/.test(more) &&
  !/\bemail,\s*gender,/.test(more));

// --- 2. The ID card ---
ok('ID card: the facility name wraps into balanced centred lines when long',
  more.includes('centreLines') && !more.includes('centreShort'));
ok('ID card: the name line stays white',
  more.includes('fill="#FFFFFF"'));
ok('ID card: no verify-with-the-facility line anywhere',
  !more.includes('Verify with the facility office'));
ok('ID card: the footer reads Issued by the facility',
  (more.match(/Issued by the facility</g) || []).length >= 2);
ok('ID card: the caption under the download button is gone',
  !more.includes('Saved as a picture in your downloads'));

// --- 3. Chat duplicates ---
ok('chatRoutes: the student post route returns the saved message',
  /message:\s*{\s*id:\s*saved\.id,/.test(chat));
ok('ChatTab: a stuck optimistic copy is swept from any merge after two minutes',
  tab.includes('!m.pending || now - (m.at || 0) < 120000'));
ok('ChatTab: the optimistic copy is dropped before a fallback reload',
  /prev\.filter\(\(x\) => x\.id !== penId\)\);\s*await loadLatest\(\);/.test(tab));

// --- 4. The new-chat directory ---
ok('chatRoutes: the register is read by uid too in statusNamesFor',
  /collection\('usernames'\)\.where\('uid', 'in', part\)/.test(chat));
ok('chatRoutes: a register miss falls back to the students record username',
  chat.includes('stuUsername.get(uid)'));
ok('chatRoutes: students no longer need a register username to appear',
  chat.includes('.filter((u) => u !== excludeUid)') &&
  !chat.includes("(studentMap.get(u)?.username || '') !== ''"));
ok('chatRoutes: the admins collection is unioned into staff',
  /collection\('admins'\)\.where\('centreId', '==', centreId\)/.test(chat));

ok('package.json: batch 109 is in the test chain',
  pkg.scripts.test.includes('batch109.test.ts'));

console.log(`batch 109: all checks pass (${passed})`);

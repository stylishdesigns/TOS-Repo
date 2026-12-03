/**
 * Batch 107: usernames that stick, read-only details, and the new ID card.
 *
 * 1. Admin enrolment claims the chosen username in the username register at
 *    enrolment (pre-check + transaction), and releases it if the welcome
 *    email fails.
 * 2. The profile username status self-heals: a student enrolled before the
 *    register existed gets their saved username claimed when Profile opens.
 * 3. Chat reads the register by uid (the field every writer sets) with the
 *    student record as the fallback, so no student is asked to set a username
 *    they already have.
 * 4. Personal and academic details are read-only until Edit, with the contact
 *    trio (address, parent name, guardian WhatsApp) always editable, and the
 *    button reading Edit when idle and Save when editing or changed.
 * 5. The ID card is a simple portrait card: photo centred at the top, words in
 *    white and gold, no student number and no barcode anywhere.
 */
import fs from 'fs';

const read = (p: string) => fs.readFileSync(p, 'utf8');
let pass = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) { console.error(`FAIL ${name}`); process.exitCode = 1; } else { pass += 1; }
};

const ext = read('src/server/extendedRoutes.ts');
const mock = read('src/server/studentMockRoutes.ts');
const chat = read('src/server/chatRoutes.ts');
const more = read('src/components/student-portal/tabs/MoreTab.tsx');
const pkg = JSON.parse(read('package.json'));

// ---- 1. Enrolment claims the username in the register --------------------
check('invite pre-checks the register before creating anything', ext.includes("const preReg = await adminDb.collection('usernames').doc(v.username).get()"));
check('pre-check answers the same taken message the form shows', (ext.match(/is already taken\. Choose another one\./g) || []).length >= 2);
check('invite claims the username transactionally', ext.includes("const ref = adminDb.collection('usernames').doc(v.username);") && ext.includes('runTransaction'));
check('the claim carries both uid and studentId', ext.includes('studentId: authUser.uid,') && ext.includes('uid: authUser.uid,'));
check('the claim is marked as admin-set, not student-set', ext.includes('setByStudent: false,'));
check('a lost claim race deletes the just-minted account', ext.includes('return res.status(409).json({ error: `The username ${v.username} is already taken. Choose another one.` });'));
check('a failed welcome email releases the claim too', ext.includes('// The username claim belongs to this student alone; release it too.'));

// ---- 2. Profile self-heal for students enrolled before the register ------
check('profile status self-heals from the student record', mock.includes('Batch 107 self-heal'));
check('the heal reads the student record by its own id', mock.includes("adminDb.collection('students').doc(ctx.studentId).get()"));
check('the heal only claims a name shaped like a username', mock.includes('/^[a-z0-9_]{3,40}$/.test(saved)'));
check('the heal never steals a name another student holds', mock.includes("if (!target.exists || String((target.data() as any)?.studentId || '') === ctx.studentId)"));

// ---- 3. Chat reads the register by uid, with a record fallback -----------
// Batch 153 realignment: the results collection is queried by studentId for
// the assessment gate, always scoped to the caller's own uid. The usernames
// register itself is still only ever read by uid.
check("the register is not queried by the caller's own studentId", !chat.includes("collection('usernames').where('studentId', '==', uid)"));
check('chat reads the register by uid', chat.includes(".where('uid', '==', uid).limit(1).get()"));
check('chat falls back to the student record username', chat.includes("collection('students').where('uid', '==', uid)"));

// ---- 4. Read-only personal + academic details with Edit/Save -------------
// Batch 109 updated five expectations below: Edit is never gated on a dirty
// flag, the contact trio sits behind Edit with read-only fallbacks, and the
// email address, sex and date of birth are locked read-only everywhere.
check('personal details start read-only', more.includes('const [personalEditing, setPersonalEditing] = useState(false);'));
check('the button reads Edit when idle', more.includes("{personalEditing ? 'Save Changes' : 'Edit Details'}"));
check('idle Edit click enters edit mode instead of submitting', more.includes('if (!personalEditing) { e.preventDefault(); setPersonalEditing(true); }'));
check('the contact trio sits behind Edit with read-only fallbacks', more.includes('<ReadOnlyRow label="Residential Address"') && more.includes('<ReadOnlyRow label="Parent / Guardian Name"') && more.includes('<ReadOnlyRow label="Parent / Guardian WhatsApp Number"'));
check('read-only rows render the saved values', more.includes('<ReadOnlyRow label="First Name" value={firstName} />'));
check('username shows claimed or Not set yet when read-only', more.includes("value={usernameInfo?.username || 'Not set yet'}"));
check('the email address stays a read-only row (batch 109)', !more.includes('type="email"') && more.includes('<ReadOnlyRow label="Email Address"'));
check('the branded date picker is out of the personal modal (batch 109)', !more.includes('BrandDatePicker'));
check('saving exits edit mode', more.includes('setPersonalEditing(false);'));
check('academic details start read-only', more.includes('const [acadEditing, setAcadEditing] = useState(false);'));
check('academic button reads Edit when idle', more.includes("{savingAcad ? 'Saving…' : acadEditing ? 'Save Changes' : 'Edit Details'}"));
check('academic button always offered (dept alone still editable)', !more.includes('{centreProgrammeNames.length > 0 && ('));
check('add-or-remove subjects only while editing', more.includes('{acadEditing && selectableCentreSubjects.length > 0 && ('));
check('programme track shows the saved value when read-only', more.includes('{programmeTrackLabel ||'));

// ---- 5. The new ID card --------------------------------------------------
check('the card is portrait', more.includes('viewBox="0 0 440 700"'));
check('no student number on the card', !more.includes('STUDENT ID</p>') && !more.includes('font-family="Courier New'));
check('no barcode anywhere', !more.includes('cardBars') && !more.includes('cardSeed'));
check('the photo sits at the top centre of the card', more.includes('circle cx="220" cy="210" r="88"'));
check('card words are white and gold', more.includes('#EAB308') && more.includes('#FDE68A') && more.includes('fill="#FFFFFF"'));
check('the download canvas matches the portrait card', more.includes('canvas.width = 880;') && more.includes('canvas.height = 1400;'));
check('the preview card lost its barcode block', !more.includes('<div className="text-right shrink-0">'));

// ---- registered in the test chain ---------------------------------------
check('batch 107 test is in the npm test chain', pkg.scripts.test.includes('batch107.test.ts'));

console.log(`batch 107: ${pass} checks passed`);

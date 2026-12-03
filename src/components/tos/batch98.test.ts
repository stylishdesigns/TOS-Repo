/**
 * Batch 98: manually enrolled students take the staff first-login flow.
 * The admin-entered email is trusted (the account is minted verified), and
 * the freshly minted auth account carries the mustChangePassword claim that
 * drives the app's permanent-password screen, so the email-code gate never
 * grabs an invited student and the seat/access gates at the door never sign
 * the account back out before the password is set.
 */
import { buildStudentInviteDoc, studentInviteFirstLoginClaims, INVITE_TEMP_PASSWORD_TTL_MS } from '../../server/studentInvite';
import { firstLoginClaimsHold } from '../../lib/access';

let passed = 0;
const ok = (name: string, cond: boolean) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  passed++;
};

const invite = {
  name: 'Ada Obi',
  email: 'ada@example.com',
  username: 'adaobi',
  programmeName: 'JAMB 2027',
  programmeId: 'prog-1',
  branchName: 'Main Campus',
  department: 'Science',
  subjects: ['Physics'],
  courseOfStudy: 'Medicine',
  universityChoice: 'UNILAG',
  dob: '2007-04-01',
  gender: 'Female',
  state: 'Lagos',
  phone: '08030000000',
  address: '12 Awolowo Road',
  parentName: 'Bola Obi',
  parentWhatsApp: '08031111111',
  totalFee: 50000,
  // Batch 115: the multi-programme picks; empty here for the legacy shape.
  programmes: [],
};

const doc = buildStudentInviteDoc(invite, 'uid-1', 'centre-1', 'STU-1234');
ok('doc keeps the identity fields', doc.name === 'Ada Obi' && doc.username === 'adaobi' && doc.email === 'ada@example.com');
ok('doc is scoped to the facility', doc.centreId === 'centre-1' && doc.id === 'uid-1' && doc.uid === 'uid-1');
ok('doc carries the student id', doc.studentId === 'STU-1234');
// Batch 100: students mint as Invited until their first sign-in completes.
ok('doc mints invited and unskeleton', doc.status === 'Invited' && doc.skeleton === false);
// The email-code gate must never grab an invited student.
ok('doc is minted email-verified', doc.emailVerified === true);
// First sign-in must land on the permanent-password page.
ok('doc starts with the password unchanged', doc.hasChangedPassword === false);
ok('doc keeps the batch-96 fee rule', doc.totalFee === 50000 && doc.paidAmount === 0 && doc.outstandingBalance === 50000 && doc.paymentStatus === 'Pending');
ok('doc keeps the batch-96 fresh-notification rule', typeof doc.createdAt === 'string' && doc.createdAt.length > 0);

const now = 1733000000000;
const claims = studentInviteFirstLoginClaims(now);
ok('claims force the password change', claims.mustChangePassword === true);
ok('claims carry the one-week window', Math.abs(Number(new Date(String(claims.tempPasswordExpiresAt)).getTime()) - (now + INVITE_TEMP_PASSWORD_TTL_MS)) < 60000);

ok('first-login claim holds the door gates', firstLoginClaimsHold({ mustChangePassword: true }) === true);
ok('ordinary sessions never hold the door gates', firstLoginClaimsHold({}) === false && firstLoginClaimsHold(null) === false && firstLoginClaimsHold(undefined) === false);
ok('other claims never hold the door gates', firstLoginClaimsHold({ tos: true }) === false);

console.log(`batch98: ${passed} passed, 0 failed`);

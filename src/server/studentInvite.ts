// Validation for the admin's manual student enrolment: the route that mints a
// student login the way staff invites do. Pure, so the batch tests exercise it.
export interface NormalizedStudentInvite {
  name: string;
  email: string;
  username: string;
  programmeName: string;
  programmeId: string;
  branchName: string;
  department: string;
  subjects: string[];
  programmes: Array<{ programmeId: string; programmeName: string; subjects: string[] }>;
  courseOfStudy: string;
  universityChoice: string;
  dob: string;
  gender: string;
  state: string;
  phone: string;
  address: string;
  parentName: string;
  parentWhatsApp: string;
  totalFee: number;
}

const clean = (v: unknown, max: number): string => String(v ?? '').trim().slice(0, max);

export function validateStudentInvite(body: any): { error?: string; value?: NormalizedStudentInvite } {
  const name = clean(body?.name, 120);
  const email = clean(body?.email, 200).toLowerCase();
  const username = clean(body?.username, 40).toLowerCase();
  if (!name) return { error: "The student's name is required." };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'A valid email address is required. The student signs in with it.' };
  }
  if (!/^[a-z0-9_]{3,40}$/.test(username)) {
    return { error: 'A username of 3 to 40 letters, numbers or underscores is required.' };
  }
  const totalFee = Number(body?.totalFee);
  return {
    value: {
      name,
      email,
      username,
      programmeName: clean(body?.programmeName, 120) || 'General Programme',
      programmeId: clean(body?.programmeId, 80),
      branchName: clean(body?.branchName, 80) || 'Main Campus',
      department: clean(body?.department, 40) || 'Science',
      subjects: Array.isArray(body?.subjects) ? body.subjects.map((x: any) => String(x)).filter(Boolean).slice(0, 40) : [],
      // Batch 115: every exam programme the student sits, each with its own
      // subject picks. Empty for the legacy single-programme enrolment.
      programmes: Array.isArray(body?.programmes)
        ? body.programmes
            .slice(0, 8)
            .map((p: any) => ({
              programmeId: clean(p?.programmeId, 80),
              programmeName: clean(p?.programmeName, 120),
              subjects: Array.isArray(p?.subjects)
                ? Array.from(new Set(p.subjects.map((x: any) => String(x).trim()).filter(Boolean))).slice(0, 20)
                : [],
            }))
            .filter((p: any) => p.programmeName)
        : [],
      courseOfStudy: clean(body?.courseOfStudy, 120),
      universityChoice: clean(body?.universityChoice, 120),
      dob: clean(body?.dob, 20),
      gender: clean(body?.gender, 10) || 'Male',
      state: clean(body?.state, 60),
      phone: clean(body?.phone, 20),
      address: clean(body?.address, 200),
      parentName: clean(body?.parentName, 120),
      parentWhatsApp: clean(body?.parentWhatsApp, 20),
      totalFee: Number.isFinite(totalFee) && totalFee > 0 ? Math.round(totalFee) : 0,
    },
  };
}

// ---------------------------------------------------------------------------
// Batch 97: the invited student's first sign-in must land on the permanent-
// password page (the same screen staff invites use), never the email-code
// page. The admin entered the email and the student proves control of the
// account by signing in with the temporary password the admin issued, so the
// account is minted already verified and carrying the first-login claim that
// drives the app's password screen.
// ---------------------------------------------------------------------------

/** The temporary password stops working as a first-login route after a week,
 * the same window staff invites use. */
export const INVITE_TEMP_PASSWORD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Claims stamped on the freshly minted auth account at enrolment time. */
export function studentInviteFirstLoginClaims(nowMs: number): Record<string, string | boolean> {
  return {
    mustChangePassword: true,
    tempPasswordExpiresAt: new Date(nowMs + INVITE_TEMP_PASSWORD_TTL_MS).toISOString(),
  };
}

/** The students document written for a manually enrolled student. */
export function buildStudentInviteDoc(
  v: NormalizedStudentInvite,
  uid: string,
  centreId: string,
  studentId: string,
): Record<string, any> {
  const nameParts = v.name.split(/\s+/);
  return {
    id: uid,
    uid,
    name: v.name,
    firstName: nameParts[0] || v.name,
    lastName: nameParts.slice(1).join(' '),
    username: v.username,
    email: v.email,
    parentEmail: v.email,
    dob: v.dob,
    gender: v.gender,
    state: v.state,
    phone: v.phone,
    address: v.address,
    parentName: v.parentName,
    parentWhatsApp: v.parentWhatsApp,
    programmeId: v.programmeId,
    programmeName: v.programmeName,
    examToRegister: v.programmeName,
    branchName: v.branchName,
    department: v.department,
    subjects: v.subjects,
    // Batch 115: the multi-programme picks, omitted when the caller sent
    // none (legacy single-programme enrolment keeps the old record shape).
    ...((v.programmes || []).length > 0 ? { programmes: v.programmes } : {}),
    courseOfStudy: v.courseOfStudy,
    universityChoice: v.universityChoice,
    studentId,
    // Batch 99: a manually enrolled student is Invited until their first
    // sign-in completes (the temporary password becomes permanent and they
    // reach their dashboard), then completeFirstLogin flips them Active.
    status: 'Invited',
    // The email-code gate must never grab an invited student.
    emailVerified: true,
    skeleton: false,
    registrationDate: new Date().toISOString(),
    avatar: '',
    attendancePercent: 0,
    // Batch 96 fee rule: a new student is registered as NOT paid. The
    // balance starts at the full programme fee; they pay it from their
    // profile or the admin records the payment.
    totalFee: v.totalFee,
    paidAmount: 0,
    outstandingBalance: v.totalFee,
    paymentStatus: 'Pending',
    centreId,
    createdAt: new Date().toISOString(),
    // First sign-in holds on the permanent-password page until it is changed.
    hasChangedPassword: false,
  };
}

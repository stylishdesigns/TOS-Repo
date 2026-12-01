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
      subjects: Array.isArray(body?.subjects) ? body.subjects.map((x: any) => String(x)).filter(Boolean).slice(0, 20) : [],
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

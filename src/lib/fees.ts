import { Programme, ProgrammePackage, Student } from '../types';

// BATCH 116: the student's exam-programme picks as (id, name) pairs.
// Multi-programme students carry the programmes array (batch 115); everyone
// else resolves to the single legacy programme so old records keep working.
export const studentProgrammeSet = (
  student: Partial<Student> | undefined | null
): Array<{ programmeId: string; programmeName: string }> => {
  if (!student) return [];
  const picks = (student as { programmes?: Array<{ programmeId?: string; programmeName?: string }> }).programmes;
  if (Array.isArray(picks) && picks.length) {
    return picks
      .map((p) => ({ programmeId: String(p?.programmeId || ''), programmeName: String(p?.programmeName || '') }))
      .filter((p) => p.programmeId || p.programmeName);
  }
  const id = String((student as { programmeId?: string }).programmeId || '');
  const name = String((student as { programmeName?: string }).programmeName || '');
  return id || name ? [{ programmeId: id, programmeName: name }] : [];
};

// How many exam programmes the student sits, for the fee displays.
export const studentProgrammeCount = (student: Partial<Student> | undefined | null): number =>
  studentProgrammeSet(student).length;

// Order-independent set key, so a package matches however the admin ticked.
const programmeSetKey = (values: string[]): string =>
  values.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean).sort().join('|');

// The facility package covering a student's EXACT set of programmes, if the
// facility priced one. Two or more programmes only: a single programme is
// never a package.
export const matchProgrammePackage = (
  set: Array<{ programmeId: string; programmeName: string }>,
  packages: ProgrammePackage[] = []
): ProgrammePackage | null => {
  if (set.length < 2 || !packages.length) return null;
  const idKey = programmeSetKey(set.map((s) => s.programmeId));
  const nameKey = programmeSetKey(set.map((s) => s.programmeName));
  for (const pkg of packages) {
    if (idKey && programmeSetKey(Array.isArray(pkg.programmeIds) ? pkg.programmeIds : []) === idKey) return pkg;
    if (nameKey && programmeSetKey(Array.isArray(pkg.programmeNames) ? pkg.programmeNames : []) === nameKey) return pkg;
  }
  return null;
};

// The sum of the live fees of every programme in the student's set.
export const sumProgrammeFees = (
  set: Array<{ programmeId: string; programmeName: string }>,
  programmes: Programme[] = []
): number =>
  set.reduce((sum, s) => {
    const prog =
      programmes.find((p) => p.id === s.programmeId) ||
      programmes.find((p) => !s.programmeId && p.name === s.programmeName);
    return sum + (prog ? Number(prog.fee || 0) : 0);
  }, 0);

// Total tuition is read LIVE from the student's programme (the admin portal's
// settings), never from the copy stored on the student at enrolment, so a fee
// change in admin settings reaches every portal at once. The stored copy is
// only the fallback when the student's programme no longer exists, and a fee
// the admin set for this one student (feeOverride) always wins.
export const resolveStudentFee = (
  student: Partial<Student> | undefined | null,
  programmes: Programme[] = [],
  packages: ProgrammePackage[] = []
): number => {
  if (!student) return 0;
  if ((student as { feeOverride?: boolean }).feeOverride) return Number(student.totalFee || 0);
  const set = studentProgrammeSet(student);
  if (set.length > 1) {
    // BATCH 116: a student on two or more programmes pays either the
    // facility's package price for their exact set, or the sum of each
    // programme's live fee. The live read keeps a package or fee edit
    // reaching every portal at once, the same rule the single-programme
    // path has always followed.
    const matched = matchProgrammePackage(set, packages);
    if (matched) return Number(matched.packagePrice || 0);
    const sum = sumProgrammeFees(set, programmes);
    if (sum > 0) return sum;
    return Number(student.totalFee || 0);
  }
  const prog =
    programmes.find((p) => p.id === student.programmeId) ||
    programmes.find((p) => !student.programmeId && p.name === student.programmeName);
  const liveFee = prog ? Number(prog.fee || 0) : 0;
  return liveFee > 0 ? liveFee : Number(student.totalFee || 0);
};

// Balance due = the live fee minus what the student has actually paid.
export const resolveStudentBalance = (
  student: Partial<Student> | undefined | null,
  programmes: Programme[] = [],
  packages: ProgrammePackage[] = []
): { fee: number; paid: number; balance: number } => {
  const fee = resolveStudentFee(student, programmes, packages);
  const paid = Number(student?.paidAmount || 0);
  return { fee, paid, balance: Math.max(0, fee - paid) };
};

// "Cleared" only means something when a fee exists: a fee of zero is 'no fee
// set', never 'paid in full'. Batch 96: the read is the live programme fee
// minus what was actually paid, never a stored balance, so a self-signup
// student (stored balance 0) can never display as Paid Full.
export const isFeeCleared = (
  student: Partial<Student> | undefined | null,
  programmes: Programme[] = []
): boolean => {
  const { fee, balance } = resolveStudentBalance(student, programmes);
  return fee > 0 && balance <= 0;
};

// Batch 99/101: a facility's expected fee income counts only the students
// actually holding a RUNNING seat. Membership flags drift (a student can
// read active in memberships while sitting on no seat), so the live seat
// docs are the truth: a seat counts only when it is running AND carries a
// student. A student sitting seatless owes nothing until the facility seats
// them. Without a loaded seat pool the caller shows nothing rather than a
// wrong total (NaN signals that).
export const seatFeeBalance = (
  students: Partial<Student>[] | undefined | null,
  programmes: Programme[],
  seats: Array<{ status?: string; studentUid?: string | null }> | null | undefined
): number => {
  if (!seats) return NaN;
  const holders = new Set(
    (seats || [])
      .filter((s) => s.status === 'active' && s.studentUid)
      .map((s) => String(s.studentUid))
  );
  return (students || [])
    .filter((s) => holders.has(String(s.uid || s.id || '')))
    .reduce((sum, s) => sum + resolveStudentBalance(s, programmes).balance, 0);
};

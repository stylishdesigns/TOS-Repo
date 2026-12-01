import { Programme, Student } from '../types';

// Total tuition is read LIVE from the student's programme (the admin portal's
// settings), never from the copy stored on the student at enrolment, so a fee
// change in admin settings reaches every portal at once. The stored copy is
// only the fallback when the student's programme no longer exists, and a fee
// the admin set for this one student (feeOverride) always wins.
export const resolveStudentFee = (
  student: Partial<Student> | undefined | null,
  programmes: Programme[] = []
): number => {
  if (!student) return 0;
  if ((student as { feeOverride?: boolean }).feeOverride) return Number(student.totalFee || 0);
  const prog =
    programmes.find((p) => p.id === student.programmeId) ||
    programmes.find((p) => !student.programmeId && p.name === student.programmeName);
  const liveFee = prog ? Number(prog.fee || 0) : 0;
  return liveFee > 0 ? liveFee : Number(student.totalFee || 0);
};

// Balance due = the live fee minus what the student has actually paid.
export const resolveStudentBalance = (
  student: Partial<Student> | undefined | null,
  programmes: Programme[] = []
): { fee: number; paid: number; balance: number } => {
  const fee = resolveStudentFee(student, programmes);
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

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

// BATCH 120: a programme counts toward a student's fee only while it is
// ACTIVE. An archived programme resolves to nothing (its fee leaves every
// balance until it is restored), and a deleted programme resolves to
// nothing because it is no longer in the facility's list. Resolving works
// by id when the pick carries one and by name for the older name-only
// picks, matching the rest of this file.
export const activeProgrammeOf = (
  programmes: Programme[] = [],
  pick: { programmeId?: string; programmeName?: string } | undefined | null
): Programme | null => {
  if (!pick) return null;
  const id = String(pick.programmeId || '');
  const name = String(pick.programmeName || '').trim().toLowerCase();
  const prog =
    (id ? programmes.find((p) => p.id === id) : undefined) ||
    (!id && name ? programmes.find((p) => String(p.name || '').trim().toLowerCase() === name) : undefined);
  if (!prog || String(prog.status || '') === 'Archived') return null;
  return prog;
};

// BATCH 121: does this student belong to this exam programme, however the
// registration was recorded? The admin's per-programme counts used to read
// only the legacy single-programme fields, so students registered through
// the multi-programme flow were invisible on the programme card and its
// roster. Array picks match by id, or by case-insensitive name for the
// older name-only picks; students registered before the multi-programme
// flow keep matching their legacy single programme.
export const studentMatchesProgramme = (
  student: Partial<Student> | undefined | null,
  prog: Pick<Programme, 'id' | 'name'> | undefined | null
): boolean => {
  if (!student || !prog) return false;
  const pid = String(prog.id || '');
  const pname = String(prog.name || '').trim().toLowerCase();
  if (!pid && !pname) return false;
  return studentProgrammeSet(student).some((p) => {
    if (p.programmeId && pid) return p.programmeId === pid;
    return !!pname && p.programmeName.trim().toLowerCase() === pname;
  });
};

// BATCH 121: the names of the programmes a student belongs to that STILL
// EXIST in the facility's list, resolved by id or case-insensitive name.
// A deleted programme's name stops showing on admin surfaces the moment it
// is gone, even if an old record still carries it, so no ghost programme
// shows in a student's name.
export const resolveStudentProgrammeNames = (
  student: Partial<Student> | undefined | null,
  programmes: Programme[] = []
): string[] => {
  const names: string[] = [];
  for (const pick of studentProgrammeSet(student)) {
    const pid = String(pick.programmeId || '');
    const pname = String(pick.programmeName || '').trim().toLowerCase();
    if (!pid && !pname) continue;
    const prog =
      (pid ? programmes.find((p) => p.id === pid) : undefined) ||
      (!pid && pname ? programmes.find((p) => String(p.name || '').trim().toLowerCase() === pname) : undefined);
    if (!prog) continue;
    const label = String(prog.name || '').trim();
    if (label && !names.includes(label)) names.push(label);
  }
  return names;
};

// Order-independent set key, so a package matches however the admin ticked.
const programmeSetKey = (values: string[]): string =>
  values.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean).sort().join('|');

// The facility package covering a student's EXACT set of programmes, if the
// facility priced one. Two or more programmes only: a single programme is
// never a package.
export const matchProgrammePackage = (
  set: Array<{ programmeId: string; programmeName: string }>,
  packages: ProgrammePackage[] = [],
  programmes?: Programme[]
): ProgrammePackage | null => {
  // When the caller passes the facility's programme list, only picks that
  // resolve to an ACTIVE programme take part in the match (batch 120): a
  // package no longer covers a set whose member was archived or deleted.
  const effSet = programmes ? set.filter((s) => activeProgrammeOf(programmes, s)) : set;
  if (effSet.length < 2 || !packages.length) return null;
  const idKey = programmeSetKey(effSet.map((s) => s.programmeId));
  const nameKey = programmeSetKey(effSet.map((s) => s.programmeName));
  for (const pkg of packages) {
    if (idKey && programmeSetKey(Array.isArray(pkg.programmeIds) ? pkg.programmeIds : []) === idKey) return pkg;
    if (nameKey && programmeSetKey(Array.isArray(pkg.programmeNames) ? pkg.programmeNames : []) === nameKey) return pkg;
  }
  return null;
};

// The sum of the live fees of every ACTIVE programme in the student's set.
// Archived and deleted programmes contribute nothing (batch 120), so a
// facility's outstanding fees only ever reflect programmes it still runs.
export const sumProgrammeFees = (
  set: Array<{ programmeId: string; programmeName: string }>,
  programmes: Programme[] = []
): number =>
  set.reduce((sum, s) => {
    const prog = activeProgrammeOf(programmes, s);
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
  // No programme on the record at all: the stored copy from enrolment or an
  // admin-set fee is all there is (legacy rows).
  if (set.length === 0) return Number(student.totalFee || 0);
  const resolved = set.map((s) => activeProgrammeOf(programmes, s));
  // BATCH 120: every programme the student sat is gone or archived, so
  // nothing is owed. The stored copy must not step back in here, or a
  // deleted programme's fee would keep showing as outstanding.
  if (!resolved.some(Boolean)) return 0;
  if (set.length > 1) {
    // BATCH 116: a student on two or more programmes pays either the
    // facility's package price for their exact set, or the sum of each
    // programme's live fee. BATCH 120: only the picks that still resolve to
    // an ACTIVE programme take part, so the package and the sum both follow
    // a deleted or archived programme out. The live read keeps a package or
    // fee edit reaching every portal at once, the same rule the
    // single-programme path has always followed.
    const activeSet = set.filter((_, i) => resolved[i]);
    if (activeSet.length > 1) {
      const matched = matchProgrammePackage(activeSet, packages);
      if (matched) return Number(matched.packagePrice || 0);
    }
  }
  const sum = resolved.reduce((acc, p) => acc + (p ? Number(p.fee || 0) : 0), 0);
  if (sum > 0) return sum;
  // Programmes live but no fee set on them yet: the stored copy stands, the
  // same fallback the single-programme path has always used.
  return Number(student.totalFee || 0);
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

// BATCH 120: what the student has actually paid toward programmes that are
// still active. A payment record carries the programme it covers
// (programmeId on new records; the receipt's programmeName on older ones),
// and a payment tied to a programme that is deleted or archived stops
// counting, so the balance only ever nets payments against live programmes.
// A payment carrying NO programme at all (a legacy receipt) keeps counting:
// it was paid against the student's fee before programmes existed, so it is
// not tied to any programme and never drops out with one. A student with no
// programme picks at all counts every payment too: nothing to attribute
// against.
export const resolveStudentPaid = (
  student: Partial<Student> | undefined | null,
  payments: Array<{ programmeId?: string; programmeName?: string; amountPaid?: number | string }> | undefined | null,
  programmes: Programme[] = []
): number => {
  const set = studentProgrammeSet(student);
  const pays = Array.isArray(payments) ? payments : [];
  const amountOf = (pay: { amountPaid?: number | string }): number => Number(pay?.amountPaid || 0);
  if (set.length === 0) return pays.reduce((sum, pay) => sum + amountOf(pay), 0);
  const activeIds = new Set<string>();
  const activeNames = new Set<string>();
  set.forEach((pick) => {
    const prog = activeProgrammeOf(programmes, pick);
    if (!prog) return;
    activeIds.add(String(prog.id));
    activeNames.add(String(prog.name || '').trim().toLowerCase());
  });
  return pays.reduce((sum, pay) => {
    const pid = String((pay as { programmeId?: string })?.programmeId || '');
    if (pid) return activeIds.has(pid) ? sum + amountOf(pay) : sum;
    const pname = String((pay as { programmeName?: string })?.programmeName || '').trim().toLowerCase();
    if (!pname) return sum + amountOf(pay); // legacy receipt, not programme-bound
    return activeNames.has(pname) ? sum + amountOf(pay) : sum;
  }, 0);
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

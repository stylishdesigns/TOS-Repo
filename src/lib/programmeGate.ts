// Batch 117: per-programme practice and mock gating. The exam registry's
// "Subjects per student" max is the ONLY limit: a programme's CBT sections
// (practice and mocks) open once the student has picked that many subjects
// for it, and stay locked with a nudge back to Academic details before that.
// A cap of 0 means the exam sets no cap, so its sections stay open.
export interface ExamCaps { minSubjects: number; maxSubjects: number; }
export interface ProgrammeGate {
  name: string;
  cap: number;      // the exam's max subjects per student (0 = no cap)
  have: number;     // subjects the student picked for this programme
  complete: boolean;
  isPrimary: boolean;
}

export function studentProgrammeGates(
  student: any,
  examCaps: Record<string, ExamCaps>
): ProgrammeGate[] {
  const caps = examCaps || {};
  const capFor = (name: string) => caps[String(name || '').trim().toUpperCase()]?.maxSubjects || 0;
  const list = Array.isArray(student?.programmes) ? student.programmes : [];
  const named = list
    .map((p: any, i: number) => ({
      name: String(p?.programmeName || '').trim(),
      subjects: Array.isArray(p?.subjects) ? p.subjects.map((s: any) => String(s).trim()).filter(Boolean) : [],
      isPrimary: i === 0,
    }))
    .filter((p: any) => p.name);
  const source = named.length > 0
    ? named
    : (() => {
        const legacyName = String(student?.programmeName || student?.examToRegister || '').trim();
        const legacySubjects = Array.isArray(student?.subjects)
          ? student.subjects.map((s: any) => String(s).trim()).filter(Boolean)
          : [];
        return legacyName ? [{ name: legacyName, subjects: legacySubjects, isPrimary: true }] : [];
      })();
  return source.map((p: any) => {
    const cap = capFor(p.name);
    const have = p.subjects.length;
    return { name: p.name, cap, have, complete: cap === 0 || have >= cap, isPrimary: p.isPrimary };
  });
}

// The subjects a student picked for one programme, empty when none recorded
// (legacy records carry their subjects only in the union).
export function programmePicksOf(student: any, name: string): string[] {
  const match = ((student?.programmes || []) as any[]).find(
    (p) => String(p?.programmeName || '').trim().toLowerCase() === String(name || '').trim().toLowerCase()
  );
  return match && Array.isArray(match.subjects)
    ? match.subjects.map((s: any) => String(s).trim()).filter(Boolean)
    : [];
}

// The exam registry's caps, fetched once per page load and shared by every
// screen that gates practice or mocks on subject completeness.
let capsCache: Record<string, ExamCaps> | null = null;
let capsWaiter: Promise<Record<string, ExamCaps>> | null = null;
export function fetchExamCaps(): Promise<Record<string, ExamCaps>> {
  if (capsCache) return Promise.resolve(capsCache);
  if (!capsWaiter) {
    capsWaiter = fetch('/api/public/exam-registry')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no registry'))))
      .then((d: any) => {
        const map: Record<string, ExamCaps> = {};
        for (const e of Array.isArray(d?.exams) ? d.exams : []) {
          map[String(e?.name || '').trim().toUpperCase()] = {
            minSubjects: Number(e?.minSubjects) || 0,
            maxSubjects: Number(e?.maxSubjects) || 0,
          };
        }
        capsCache = map;
        return map;
      })
      .catch(() => {
        capsWaiter = null;
        return {};
      });
  }
  return capsWaiter;
}

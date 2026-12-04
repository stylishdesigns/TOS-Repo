// Batch 164: one shared reader for every place that needs the exam
// programmes a student registered for. Records hold them in several shapes
// depending on which flow wrote them (programmeNames from the academic
// editor, programmes[] from the invite builder, or the single
// programmeName/examToRegister pair), and reading only one shape hid the
// student's second exam from the Tutor AI scope line. Pure logic, no React,
// so the test chain can load it directly.

export const collectProgrammeNames = (stu: unknown): string[] => {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: unknown) => {
    let value = raw;
    if (value && typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      value = obj.programmeName ?? obj.name ?? obj.examToRegister;
    }
    const s = String(value ?? '').trim().slice(0, 160);
    if (!s) return;
    const key = s.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  };
  const record = (stu && typeof stu === 'object' ? stu : {}) as Record<string, unknown>;
  if (Array.isArray(record.programmeNames)) record.programmeNames.forEach(push);
  if (Array.isArray(record.programmes)) record.programmes.forEach(push);
  push(record.programmeName);
  push(record.examToRegister);
  return out;
};

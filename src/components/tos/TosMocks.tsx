import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Batch 1057: bank maths renders as maths everywhere it shows.
import { MathText } from '../student-portal/tabs/MathText';
import {
  CalendarDays, ChevronLeft, ChevronRight, Loader2, Plus, Trash2,
  AlertTriangle, CheckCircle2, FileText, RefreshCw, Rocket, Trophy, X,
} from 'lucide-react';
import { api, Card, Field, inputCls, btnPrimary, btnGhost, fmtDateTime } from './tosShared';
import { BrandTimePopup } from '../ui/BrandTimePopup';
import { BrandRangeDatePicker } from '../ui/BrandRangeDatePicker';
import { BrandDatePicker } from '../ui/BrandDatePicker';
import { compulsorySubjectNames } from '../../lib/examSubjects';
import { addDaysYmd, jambWeekForDate, weekdayOfYmd } from '../../lib/mockAutomationGrid';

/**
 * TOS Mocks tab (Prompt M, piece M3): the mock calendar plus create and edit
 * screens. Mocks are owned entirely by Tutorial OS, so this lives in the TOS
 * console and talks only to the /api/tos/mocks routes. Nothing here writes to
 * Firestore directly: every change goes through the server, which owns the
 * rules, the timing and the marking key.
 *
 * Guard rails mirrored from the server:
 *  - the mock date is the document id, so one mock per day is structural;
 *  - only Drafts can be edited; Scheduled mocks are frozen;
 *  - scheduling runs the readiness check first and goes through in one press;
 *  - cancelling needs the word CANCEL and only works on Drafts and
 *    Scheduled mocks;
 *  - the frozen paper shows questions and options only: the marking key is
 *    server-only and never reaches any screen, before or after release.
 */

type Json = any;

export const STATUS_STYLES: Record<string, string> = {
  draft: 'bg-slate-500/15 text-slate-300 border-slate-400/30',
  scheduled: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30',
  live: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30',
  closed: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
  released: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
  archived: 'bg-slate-500/15 text-slate-400 border-slate-400/20',
  cancelled: 'bg-rose-500/15 text-rose-300 border-rose-400/30',
  void: 'bg-purple-500/15 text-purple-300 border-purple-400/30',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft', scheduled: 'Scheduled', live: 'Live', closed: 'Closed',
  released: 'Results out', archived: 'Archived', cancelled: 'Cancelled', void: 'Voided',
};

export const EXAM_LABELS: Record<string, string> = { jamb: 'JAMB', waec_neco: 'WAEC/NECO' };

// Batch 60: exams come from the registry. The tab merges the registry names
// into the label map on load, so older labels keep working and new exams
// label themselves.
export const examKeyOf = (raw: unknown): string =>
  String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// The legacy combined WAEC/NECO pipeline still answers for WAEC and NECO.
export const examCandidateKeysOf = (key: string): string[] => {
  if (key === 'waec_neco') return ['waec', 'neco', 'waec_neco'];
  if (key === 'waec' || key === 'neco') return [key, 'waec_neco'];
  return [key];
};

// Batch 315: the subjects the TOS admin pinned compulsory on an exam read
// from the registry. A mock for that programme must always carry them, so
// the picker pre-selects and locks them and only the other subjects move.
export const compulsorySubjectsForExam = (exams: RegistryExam[], key: string): string[] => {
  const fam = examCandidateKeysOf(key);
  const out: string[] = [];
  for (const e of exams) {
    if (!fam.includes(examKeyOf(e.name))) continue;
    for (const name of compulsorySubjectNames(e.subjects)) {
      if (!out.some((x) => sameSubject(x, name))) out.push(name);
    }
  }
  return out;
};

export const qTypeLabelOf = (t: string): string =>
  t === 'mcq' ? 'MCQ only' : t === 'theory' ? 'Essay only' : 'MCQ + essay';

interface RegistryExam { id: string; name: string; questionType: string; subjects: unknown[]; }
export const useExamRegistry = (): RegistryExam[] => {
  const [exams, setExams] = useState<RegistryExam[]>([]);
  useEffect(() => {
    let alive = true;
    api('/api/tos/exam-types').then((r: any) => {
      if (!alive) return;
      const list = ((r.exams || []) as any[]).map((e) => ({ id: String(e.id), name: String(e.name), questionType: String(e.questionType || 'both'), subjects: Array.isArray(e.subjects) ? e.subjects : [] }));
      setExams(list);
      for (const e of list) EXAM_LABELS[examKeyOf(e.name)] = e.name;
    }).catch(() => { /* the legacy labels still work */ });
    return () => { alive = false; };
  }, []);
  return exams;
};

const pad = (n: number) => String(n).padStart(2, '0');
const monthRange = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y, m, days, firstWeekday: (first.getUTCDay() + 6) % 7 }; // Monday-first
};
const shiftMonth = (ym: string, delta: number) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
};
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// Subject names can differ in wording ("English" in settings vs "English
// Language" in the bank); match on normalised containment in either direction,
// mirroring the server.
const sameSubject = (a: unknown, b: unknown): boolean => {
  const norm = (x: unknown) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
};

interface SubjectRow { subject: string; questions: string; essay: string; date: string; compulsory?: boolean; }

const emptyForm = (examType: string): { title: string; examType: string; rows: SubjectRow[] } => ({
  title: '', examType, rows: [{ subject: '', questions: '', essay: '', date: '' }],
});

// Batch 405: one exam, its subjects spread across days. Batch 407: MCQ and
// essay each carry their own count per subject (whole numbers, the essay one
// starting at zero), and both types share the exam day set on the subject
// row above them.
const QUESTIONS_MAX = 100;
const dateLabel = (d: string) => {
  const dt = new Date(`${d}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return d;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dt.getUTCDay()];
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][dt.getUTCMonth()];
  return `${wd}, ${mo} ${dt.getUTCDate()}`;
};

// Batch 925: a 24-hour HH:MM value reads as 9:00 AM.
const clock12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isInteger(h) || h < 0 || h > 23) return '';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(Number.isInteger(m) ? m : 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

// ---------------------------------------------------------------------------
// Editor: the create and edit form. Subjects are picked from what the mock
// bank has published (typed only as a fallback). Hand-picked mocks take
// question ids per subject.
// ---------------------------------------------------------------------------
const MockForm: React.FC<{
  initial: { title: string; examType: string; rows: SubjectRow[]; dates?: string[]; date?: string; dayTimes?: Record<string, string> };
  busy: boolean;
  showDate?: boolean;
  exams?: RegistryExam[];
  onSubmit: (payload: Json) => void;
}> = ({ initial, busy, showDate, exams = [], onSubmit }) => {
  const [title, setTitle] = useState(initial.title);
  const [examType, setExamType] = useState(initial.examType);
  const [rows, setRows] = useState<SubjectRow[]>(initial.rows);
  // Batch 405: the mock's dates. One date keeps the single-day behaviour;
  // several dates make it a multi-day mock (its subjects spread across them).
  const [dates, setDates] = useState<string[]>(
    Array.isArray(initial.dates) && initial.dates.length ? initial.dates : (initial.date ? [initial.date] : []),
  );
  // Batch 925: each day of the run can open at its own time. The map is
  // keyed by date and holds an HH:MM string; a day left empty keeps the
  // programme's default window start.
  const [dayTimes, setDayTimes] = useState<Record<string, string>>(initial.dayTimes || {});
  const [localError, setLocalError] = useState('');
  useEffect(() => {
    // A dropped date drops its time with it.
    setDayTimes((cur) => {
      const keep = Object.fromEntries(Object.entries(cur).filter(([d]) => dates.includes(d)));
      return Object.keys(keep).length === Object.keys(cur).length ? cur : keep;
    });
  }, [dates]);

  // The subjects offered here come from the mock bank itself: anything with
  // published questions shows up as a choice, so a paper is only built from
  // what students can actually be given. Nothing hard-coded; if the bank has
  // no published subjects yet, the form falls back to typing.
  const [publishedSubjects, setPublishedSubjects] = useState<Array<{ label: string; published: number; topics: string[] }>>([]);
  useEffect(() => {
    let alive = true;
    api('/api/tos/questionbank/tree?kind=mock').then((r: any) => {
      if (!alive) return;
      const list = ((r.subjects || []) as any[])
        .filter((x) => Number(x?.byStatus?.published) > 0)
        .map((x) => ({
          label: String(x.label || x.key),
          published: Number(x.byStatus.published) || 0,
          topics: ((x.topics || []) as any[]).map((t) => String(t.label || t.key)),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
      setPublishedSubjects(list);
    }).catch(() => { /* the typed-input fallback still works */ });
    return () => { alive = false; };
  }, []);

  const subjectOptions = (current: string) => {
    const labels = publishedSubjects.map((x) => x.label);
    if (current && !labels.some((l) => l === current)) labels.unshift(current);
    return labels;
  };
  const subjectField = (i: number, r: SubjectRow) => {
    if (publishedSubjects.length === 0 && !r.subject) {
      return <input className={`${inputCls} flex-1 min-w-0 w-auto`} value={r.subject} onChange={(e) => setRow(i, { subject: e.target.value })} placeholder="Subject name" maxLength={80} />;
    }
    return (
      <select className={`${inputCls} flex-1 min-w-0 w-auto`} value={r.subject} onChange={(e) => setRow(i, { subject: e.target.value })}>
        <option value="">Select subject</option>
        {subjectOptions(r.subject).map((label) => {
          const info = publishedSubjects.find((x) => x.label === label);
          return <option key={label} value={label}>{label}{info ? ` (${info.published} published)` : ''}</option>;
        })}
      </select>
    );
  };
  const subjectHint = (label: string) => {
    const x = publishedSubjects.find((s2) => sameSubject(s2.label, label));
    if (!x) return '';
    return `${x.published} published question${x.published === 1 ? '' : 's'} in the bank${x.topics.length ? ` · topics: ${x.topics.join(', ')}` : ''}`;
  };

  const examQType = exams.find((e) => examKeyOf(e.name) === examType)?.questionType || '';
  // Batch 315: the exam programme's compulsory subjects come pre-selected and
  // locked. They prepend themselves as locked rows the admin cannot untick or
  // rename; the admin adds every other subject around them.
  const compulsory = useMemo(
    () => compulsorySubjectsForExam(exams, examType),
    [exams, examType],
  );
  useEffect(() => {
    if (compulsory.length === 0) return;
    setRows((cur) => {
      const missing = compulsory.filter((name) => !cur.some((r) => sameSubject(r.subject, name)));
      if (missing.length === 0) return cur;
      return [...missing.map((name) => ({ subject: name, questions: '', essay: '', date: '', compulsory: true })), ...cur];
    });
  }, [compulsory]);
  // Batch 326: switching programme rebuilds the subject list for that
  // programme alone. Locked compulsory rows carry no remove button, so the
  // previous programme's pins could never be cleared by hand and rode along
  // into every other programme's list (JAMB's pins showing on a WAEC mock and
  // back). The prepend effect above only ever adds; the switch replaces.
  const pickExamType = (t: string) => {
    if (t === examType) return;
    setExamType(t);
    const pins = compulsorySubjectsForExam(exams, t);
    setRows(pins.length > 0
      ? pins.map((name) => ({ subject: name, questions: '', essay: '', date: '', compulsory: true }))
      : [{ subject: '', questions: '', essay: '', date: '' }]);
  };
  // Batch 407: only subjects with a name carry counts; the two editor cards
  // below the subject rows list these.
  const namedRows = rows.map((r, i) => ({ r, i })).filter((x) => x.r.subject.trim().length > 0);
  const setRow = (i: number, patch: Partial<SubjectRow>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = () => {
    setLocalError('');
    // Batch 407: MCQ and essay carry separate counts per subject, and both
    // share the exam day set on the subject row. An exam that takes only one
    // type pins the other count to zero.
    const cleaned = rows.map((r) => ({
      subject: r.subject.trim(),
      count: examQType === 'theory' ? 0 : Number(r.questions || 0),
      essay: examQType === 'mcq' ? 0 : Number(r.essay || 0),
      date: r.date,
    }));
    if (!title.trim()) { setLocalError('Give the mock a title.'); return; }
    if (showDate && dates.length < 1) { setLocalError('Pick at least one date for the mock.'); return; }
    if (cleaned.some((r) => !r.subject)) { setLocalError('Every subject row needs a subject name.'); return; }
    if (cleaned.some((r) => !Number.isInteger(r.count) || r.count < 0 || r.count > QUESTIONS_MAX)) {
      setLocalError(`MCQ question counts must be whole numbers from 0 to ${QUESTIONS_MAX}.`); return;
    }
    if (cleaned.some((r) => !Number.isInteger(r.essay) || r.essay < 0 || r.essay > QUESTIONS_MAX)) {
      setLocalError(`Essay question counts must be whole numbers from 0 to ${QUESTIONS_MAX}.`); return;
    }
    if (cleaned.some((r) => r.count + r.essay < 1)) {
      setLocalError('Every subject needs at least one MCQ or essay question.'); return;
    }
    if (showDate && cleaned.some((r) => !dates.includes(r.date))) {
      setLocalError('Every subject needs an exam day from the mock\u2019s dates.'); return;
    }
    if (showDate && dates.some((d) => !cleaned.some((r) => r.date === d))) {
      setLocalError('Every day the mock runs needs at least one subject.'); return;
    }
    const times = showDate
      ? dates.filter((d) => (dayTimes[d] || '').includes(':')).map((d) => ({
          date: d,
          hour: Number((dayTimes[d].split(':')[0] || 0)) || 0,
          minute: Number((dayTimes[d].split(':')[1] || 0)) || 0,
        }))
      : [];
    onSubmit({
      title: title.trim(),
      examType,
      dates: showDate ? dates : undefined,
      subjects: cleaned.map((r) => ({ subject: r.subject, count: r.count, mcq: r.count, essay: r.essay, date: r.date })),
      ...(showDate && times.length > 0 ? { dayTimes: times } : {}),
      ...(showDate ? { date: dates[0] } : {}),
    });
  };

  return (
    <div className="space-y-4">
      {showDate && (
        <Field label="Mock dates">
          <BrandRangeDatePicker values={dates} onChange={setDates} minDate={todayStr()} buttonClassName={`${inputCls} text-left`} ariaLabel="Mock dates" />
          {dates.length > 0 && (
            <div className="mt-2 space-y-1.5">
              {dates.map((d, i) => (
                <div key={d} className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 shrink-0 w-[9.5rem]">Day {i + 1} · {dateLabel(d)}</span>
                  <BrandTimePopup
                    value={dayTimes[d] || ''}
                    onChange={(v) => setDayTimes((cur) => ({ ...cur, [d]: v }))}
                    buttonClassName="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800"
                    ariaLabel={`Exam time ${dateLabel(d)}`}
                  />
                </div>
              ))}
              <p className="text-[11px] text-slate-400">Optional. A day without a time opens at the programme's usual window start.</p>
            </div>
          )}
        </Field>
      )}
      <Field label="Title">
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. November full-length practice" maxLength={120} />
      </Field>
      <Field label="Exam type">
        <div className="flex flex-wrap gap-2">
          {(exams.length > 0
            ? exams.map((e) => ({ t: examKeyOf(e.name), label: e.name, qt: e.questionType }))
            : ['jamb', 'waec_neco'].map((t) => ({ t, label: EXAM_LABELS[t], qt: 'both' }))
          ).map(({ t, label, qt }) => (
            <button key={t} type="button" onClick={() => pickExamType(t)}
              className={`px-4 py-2.5 rounded-xl text-sm font-bold border transition-colors ${examType === t ? 'bg-orange-500/15 text-orange-300 border-orange-500/40' : 'text-slate-300 border-white/10 hover:border-white/25 bg-slate-950/40'}`}>
              {label}
              <span className="block text-[10px] font-semibold opacity-75">{qTypeLabelOf(qt)}</span>
            </button>
          ))}
        </div>
        {examQType === 'theory' && (
          <p className="text-[11px] text-amber-300 mt-1.5">This exam takes essay questions only. The essay pipeline is still being built, so its mock bank is empty until then.</p>
        )}
      </Field>
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Subjects</span>
          <button type="button" onClick={() => setRows([...rows, { subject: '', questions: '', date: '' }])} className="text-xs font-bold text-orange-300 hover:text-orange-200 inline-flex items-center gap-1">
            <Plus className="w-3.5 h-3.5" /> Add subject
          </button>
        </div>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="space-y-1">
              <div className="flex gap-2">
                {r.compulsory ? (
                  <div className={`${inputCls} flex-1 min-w-0 w-auto flex items-center justify-between gap-2 border-orange-500/40 bg-orange-500/10`} aria-label={`${r.subject}, compulsory`}>
                    <span className="text-sm font-bold text-orange-200 truncate">{r.subject}</span>
                    <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-orange-500/25 border border-orange-400/50 text-[9px] font-black uppercase tracking-wider text-orange-100">Compulsory</span>
                  </div>
                ) : subjectField(i, r)}
                <select className={`${inputCls} shrink-0`} style={{ width: '9.5rem' }} value={r.date}
                  onChange={(e) => setRow(i, { date: e.target.value })} aria-label="Exam day" disabled={dates.length === 0}>
                  <option value="">Exam day</option>
                  {dates.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
                </select>
                {rows.length > 1 && !r.compulsory && (
                  <button type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="shrink-0 px-2 text-slate-500 hover:text-rose-300" aria-label="Remove subject">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
              {subjectHint(r.subject) && <p className="text-[11px] text-slate-500">{subjectHint(r.subject)}</p>}
            </div>
          ))}
          <p className="text-xs text-slate-500">Pick every day the mock runs first; each subject then attaches to one of those days.{compulsory.length > 0 ? ' The compulsory subjects are locked in; add the others around them.' : ''}</p>
        </div>
      </div>
      {/* Batch 407: the MCQ part and the essay part are worked separately.
          Each card carries one count per subject; both share the exam day set
          on the subject row above. */}
      {examQType !== 'theory' && (
        <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">MCQ questions</p>
          {namedRows.length < 1 && <p className="text-xs text-slate-500">Pick the subjects above first.</p>}
          {namedRows.map(({ r, i }) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-sm text-slate-300 flex-1 min-w-0 truncate">{r.subject}</span>
              <select className={`${inputCls} shrink-0`} style={{ width: '7.5rem' }} value={r.questions}
                onChange={(e) => setRow(i, { questions: e.target.value })} aria-label="MCQ count">
                <option value="">MCQ count</option>
                {Array.from({ length: QUESTIONS_MAX }, (_, n) => n + 1).map((n) => (
                  <option key={n} value={String(n)}>{n}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      {examQType !== 'mcq' && (
        <div className="rounded-xl border border-white/10 bg-slate-950/40 p-3 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">Essay questions</p>
          <p className="text-[11px] text-slate-500">Essay and MCQ share the same exam day set above.</p>
          {namedRows.length < 1 && <p className="text-xs text-slate-500">Pick the subjects above first.</p>}
          {namedRows.map(({ r, i }) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-sm text-slate-300 flex-1 min-w-0 truncate">{r.subject}</span>
              <select className={`${inputCls} shrink-0`} style={{ width: '7.5rem' }} value={r.essay}
                onChange={(e) => setRow(i, { essay: e.target.value })} aria-label="Essay count">
                <option value="">Essay count</option>
                <option value="0">No essays</option>
                {Array.from({ length: QUESTIONS_MAX }, (_, n) => n + 1).map((n) => (
                  <option key={n} value={String(n)}>{n}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      {localError && <p className="text-rose-300 text-sm">{localError}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={submit} disabled={busy} className={btnPrimary}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Save draft
        </button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Paper preview: questions and options only. The marking key is never fetched
// and never rendered; the server would not send it anyway.
// ---------------------------------------------------------------------------
const PaperPreview: React.FC<{ mockId: string }> = ({ mockId }) => {
  const [paper, setPaper] = useState<Json | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setPaper(await api(`/api/tos/mocks/${mockId}/paper`)); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [mockId]);
  useEffect(() => { setPaper(null); load(); }, [load]);

  if (loading) return <div className="flex items-center gap-2 text-slate-400 text-sm py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading the paper…</div>;
  if (error) return (
    <div className="space-y-2">
      <p className="text-rose-300 text-sm">{error}</p>
      <button onClick={load} className={btnGhost}><RefreshCw className="w-4 h-4" /> Try again</button>
    </div>
  );
  const questions = paper?.paper?.questions || [];
  return (
    <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
      <p className="text-xs text-slate-400">{paper?.paper?.questionCount} questions · {paper?.paper?.durationMinutes} minutes. Questions and options only; the marking key stays on the server.</p>
      {questions.map((q: Json, i: number) => (
        <div key={q.id} className="bg-slate-950/40 border border-white/5 rounded-xl p-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">{i + 1} · {q.subject}{q.topic ? ` · ${q.topic}` : ''}{q.year ? ` · ${q.year}` : ''}</p>
          <p className="text-sm text-white whitespace-pre-wrap"><MathText as="span" text={q.text} /></p>
          {/* Batch 1064: the paper preview draws the question's diagram, not a note about it. */}
          {q.imageLink ? <img src={q.imageLink} alt="Question diagram" loading="lazy" className="mt-2 max-w-[320px] rounded-lg border border-white/10 bg-white" /> : null}
          <div className="grid grid-cols-2 gap-1.5 mt-2">
            {q.options.map((o: string, j: number) => (
              <p key={j} className="text-xs text-slate-300 bg-white/5 rounded-lg px-2 py-1">{String.fromCharCode(65 + j)}. {o}</p>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

// MB2: the three-step workflow strip shown on every mock panel, with the
// current step highlighted. Step 2 is the Mock Bank's Publish tab (the bank
// ships no public file); step 3 is the one-press Schedule freeze.
const WORKFLOW_STEPS = ['Draft', 'Publish', 'Scheduled (students can take it)'];
const WorkflowStrip: React.FC<{ active: number }> = ({ active }) => (
  <div className="space-y-1.5">
    <div className="flex items-center gap-1.5 flex-wrap">
      {WORKFLOW_STEPS.map((label, i) => {
        const done = i < active;
        const now = i === active;
        return (
          <React.Fragment key={label}>
            {i > 0 && <span className="text-slate-600 text-xs" aria-hidden="true">&#8594;</span>}
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${done ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300' : now ? 'border-orange-400/60 bg-orange-500/15 text-orange-300' : 'border-white/10 bg-slate-950/40 text-slate-500'}`}>
              {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span>{i + 1}</span>}
              {label}
            </span>
          </React.Fragment>
        );
      })}
    </div>
    <p className="text-xs text-slate-500">Scheduling freezes the questions, builds the private paper and opens the mock for students on its date.</p>
  </div>
);

// ---------------------------------------------------------------------------
// Detail panel: definition, readiness, schedule, cancel, paper preview.
// ---------------------------------------------------------------------------
const TypedConfirm: React.FC<{ word: string; label: string; onConfirm: () => void; busy: boolean; onCancel: () => void }> =
  ({ word, label, onConfirm, busy, onCancel }) => {
    const [typed, setTyped] = useState('');
    return (
      <div className="bg-slate-950/60 border border-white/10 rounded-xl p-3 space-y-2">
        <p className="text-xs text-slate-300">Type <span className="font-black text-white">{word}</span> to {label.toLowerCase()}.</p>
        <div className="flex gap-2">
          <input className={inputCls} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={word} />
          <button onClick={onConfirm} disabled={busy || typed.trim() !== word} className={btnPrimary}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {label}
          </button>
          <button onClick={onCancel} disabled={busy} className={btnGhost}>Back</button>
        </div>
      </div>
    );
  };

export const MockDetail: React.FC<{ mockId: string; onChanged: () => void; onClose: () => void }> = ({ mockId, onChanged, onClose }) => {
  const [mock, setMock] = useState<Json | null>(null);
  const [loadError, setLoadError] = useState('');
  const [readiness, setReadiness] = useState<Json | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState<'' | 'cancel' | 'release' | 'void'>('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showPaper, setShowPaper] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [showCorrect, setShowCorrect] = useState(false);
  const [editing, setEditing] = useState(false);
  const [scheduleBlock, setScheduleBlock] = useState('');

  const load = useCallback(async () => {
    setLoadError(''); setReadiness(null); setEditing(false);
    try { setMock((await api(`/api/tos/mocks/${mockId}`)).mock); }
    catch (e: any) { setLoadError(e.message); }
  }, [mockId]);
  useEffect(() => { setMock(null); setShowPaper(false); load(); }, [load]);

  const runReadiness = async (): Promise<Json | null> => {
    setChecking(true); setNotice('');
    try {
      const r: Json = await api(`/api/tos/mocks/${mockId}/readiness`);
      setReadiness(r);
      if (r.ready) setScheduleBlock('');
      return r;
    }
    catch (e: any) { setNotice(e.message); return null; }
    finally { setChecking(false); }
  };

  // MB2, batch 915: the Schedule button is always visible on a draft and
  // schedules in one press. Pressing it runs the readiness check first (when
  // it has not run yet) and schedules straight away when the check passes,
  // with no typed confirmation. When the check fails, the warnings show in
  // red and the button stays disabled with the reason beside it until a
  // fresh check passes.
  const scheduleFromDraft = async () => {
    setScheduleBlock('');
    if (!readiness) {
      const r = await runReadiness();
      if (!r) return;
      if (r.ready) { await schedule(); return; }
      const errs = (r.warnings || []).filter((w: Json) => w.level === 'error');
      setScheduleBlock(errs[0]?.message || 'Readiness found problems. Fix them, then check readiness again.');
      return;
    }
    if (readiness.ready) await schedule();
  };

  const schedule = async () => {
    setBusy(true); setNotice('');
    try {
      const r = await api(`/api/tos/mocks/${mockId}/schedule`, { method: 'POST' });
      setNotice(`Scheduled: ${r.questionCount} questions, ${r.durationMinutes} minutes.`);
      setConfirming(''); await load(); onChanged();
    } catch (e: any) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const cancel = async () => {
    setBusy(true); setNotice('');
    try {
      await api(`/api/tos/mocks/${mockId}/cancel`, { method: 'POST' });
      setConfirming(''); await load(); onChanged();
    } catch (e: any) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const doVoid = async () => {
    setBusy(true); setNotice('');
    try {
      const r = await api(`/api/tos/mocks/${mockId}/void`, { method: 'POST', body: { confirm: 'VOID' } });
      setNotice(r.hadBoard
        ? 'Voided. The leaderboard is hidden and these results do not count.'
        : 'Voided. The date can be reused for a fresh mock.');
      setConfirming(''); await load(); onChanged();
    } catch (e: any) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  const [monitor, setMonitor] = useState<Json | null>(null);

  const loadMonitor = useCallback(async () => {
    try { setMonitor(await api(`/api/tos/mocks/${mockId}/monitor`)); }
    catch { setMonitor(null); }
  }, [mockId]);
  useEffect(() => { if (mock && mock.status !== 'draft') loadMonitor(); }, [mock, loadMonitor]);

  const release = async () => {
    setBusy(true); setNotice('');
    try {
      const r = await api('/api/tos/mocks/release', { method: 'POST', body: { mockId, confirm: 'RELEASE' } });
      setNotice(r.outcome === 'already' ? 'Results were already released.' : 'Results released: the leaderboard is built.');
      setConfirming(''); await load(); await loadMonitor(); onChanged();
    } catch (e: any) { setNotice(e.message); }
    finally { setBusy(false); }
  };

  if (loadError) return (
    <div className="space-y-2">
      <p className="text-rose-300 text-sm">{loadError}</p>
      <button onClick={() => { load(); }} className={btnGhost}><RefreshCw className="w-4 h-4" /> Try again</button>
    </div>
  );
  if (!mock) return <div className="flex items-center gap-2 text-slate-400 text-sm py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;

  const isDraft = mock.status === 'draft';
  const isScheduled = mock.status === 'scheduled';
  const ready = readiness?.ready;
  const stripActive = isDraft ? (readiness ? (ready ? 2 : 1) : 0) : 3;
  const errors = (readiness?.warnings || []).filter((w: Json) => w.level === 'error');
  const warns = (readiness?.warnings || []).filter((w: Json) => w.level !== 'error');

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-black text-white">{mock.title}</p>
          <p className="text-xs text-slate-400 mt-0.5">
            {EXAM_LABELS[mock.examType] || mock.examType} · {Array.isArray(mock.dates) && mock.dates.length > 1 ? `${dateLabel(mock.date)} + ${(mock.dates as string[]).length - 1} more day${(mock.dates as string[]).length - 1 === 1 ? '' : 's'}` : mock.date} ·{' '}
            <span className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider ${STATUS_STYLES[mock.status] || ''}`}>{STATUS_LABELS[mock.status] || mock.status}</span>
          {mock.dayTimes && Object.keys(mock.dayTimes as Record<string, unknown>).length > 0 && (
            <p className="text-xs text-slate-400">
              Exam times: {Object.entries(mock.dayTimes as Record<string, { hour: number; minute: number }>)
                .sort((a, b) => a[0].localeCompare(b[0]))
                .map(([d, t]) => `${dateLabel(d)} ${clock12(`${String(Math.trunc(Number(t?.hour) || 0)).padStart(2, '0')}:${String(Math.trunc(Number(t?.minute) || 0)).padStart(2, '0')}`)}`)
                .join(' \u00b7 ')}
            </p>
          )}
          </p>
        </div>
        <button onClick={onClose} className="text-slate-500 hover:text-white p-1" aria-label="Close"><X className="w-5 h-5" /></button>
      </div>

      <WorkflowStrip active={stripActive} />
      {mock.groupId && (
        <p className="text-[11px] text-slate-500">
          One day of the multi-day mock &quot;{mock.title}&quot; ({(mock.dates || []).length} days). Its results release on this day's own time.
        </p>
      )}

      {editing ? (
        <MockForm
          initial={{
            title: mock.title,
            examType: mock.examType,
            rows: (mock.subjects || []).map((s: Json) => ({ subject: s.subject, questions: String(s.count), essay: String(s.essay ?? 0), date: String(s.date || mock.date || '') })),
            dates: Array.isArray(mock.dates) && mock.dates.length ? mock.dates : [mock.date],
            // Batch 925: the per-day exam times the mock already holds.
            dayTimes: Object.fromEntries(
              Object.entries((mock.dayTimes || {}) as Record<string, { hour: number; minute: number }>)
                .map(([d, t]) => [d, `${String(Math.trunc(Number(t?.hour) || 0)).padStart(2, '0')}:${String(Math.trunc(Number(t?.minute) || 0)).padStart(2, '0')}`]),
            ),
          }}
          busy={busy}
          onSubmit={async (payload) => {
            setBusy(true); setNotice('');
            try {
              await api(`/api/tos/mocks/${mockId}/edit`, { method: 'POST', body: payload });
              setEditing(false); await load(); onChanged();
            } catch (e: any) { setNotice(e.message); }
            finally { setBusy(false); }
          }}
        />
      ) : (
        <>
          <div className="bg-slate-950/40 border border-white/5 rounded-xl p-4 space-y-1.5">
            <p className="text-xs text-slate-400">
              {(mock.subjects || []).map((s: Json) => `${s.subject}: ${s.count}${Array.isArray(mock.dates) && mock.dates.length > 1 ? ` (${dateLabel(String(s.date || mock.date))})` : ''}`).join(' · ') || 'No subjects set'}
              {' '}· picked at random when scheduled
            </p>
            {mock.questionCount != null && <p className="text-xs text-slate-400">{mock.questionCount} questions · {mock.durationMinutes} minutes · frozen {fmtDateTime(mock.frozenAt)}</p>}
          </div>

          {isDraft && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setEditing(true)} className={btnGhost}>Edit draft</button>
                <button onClick={scheduleFromDraft} disabled={checking || Boolean(readiness && !ready)} className={btnPrimary}>
                  {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarDays className="w-4 h-4" />} Schedule this mock
                </button>
                <button onClick={runReadiness} disabled={checking} className={btnGhost}>
                  {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4 text-orange-400" />} Check readiness
                </button>
                <button onClick={() => { setConfirming('cancel'); setReadiness(null); }} className={btnGhost}>Cancel mock</button>
              </div>
              {scheduleBlock && <p className="text-xs text-rose-300">{scheduleBlock}</p>}
            </div>
          )}

          {readiness && (
            <Card title="Readiness check">
              <div className="space-y-2">
                {readiness.warnings.length === 0 && <p className="text-sm text-emerald-300 inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> Ready to schedule.</p>}
                {errors.map((w: Json, i: number) => (
                  <p key={i} className="text-sm text-rose-300 inline-flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {w.message}</p>
                ))}
                {warns.map((w: Json, i: number) => (
                  <p key={i} className="text-sm text-amber-300 inline-flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {w.message}</p>
                ))}
                <p className="text-xs text-slate-500">
                  {Object.entries(readiness.counts || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                </p>
              </div>
            </Card>
          )}

          {isDraft && readiness && !ready && (
            <p className="text-xs text-slate-500">Fix the red items, then check readiness again before scheduling.</p>
          )}

          {confirming === 'cancel' && (
            <TypedConfirm word="CANCEL" label="Cancel mock" busy={busy} onConfirm={cancel} onCancel={() => setConfirming('')} />
          )}

          {isScheduled && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setShowPaper(!showPaper)} className={btnGhost}><FileText className="w-4 h-4" /> {showPaper ? 'Hide paper' : 'Preview paper'}</button>
              <button onClick={() => { setConfirming('cancel'); setShowPaper(false); }} className={btnGhost}>Cancel mock</button>
              <button onClick={() => setShowCorrect(!showCorrect)} className={btnGhost}>Correct a question</button>
              {confirming !== 'void' && <button onClick={() => setConfirming('void')} className={btnGhost}>Void this mock</button>}
            </div>
          )}
          {isScheduled && showPaper && <Card title="Frozen paper"><PaperPreview mockId={mockId} /></Card>}
          {isScheduled && confirming === 'void' && (
            <TypedConfirm word="VOID" label="Void this mock" busy={busy} onConfirm={doVoid} onCancel={() => setConfirming('')} />
          )}

          {mock.status !== 'draft' && monitor && (
            <Card title="Monitor">
              <div className="space-y-2">
                <p className="text-sm text-slate-300">
                  {monitor.started} started · {monitor.openNow} in progress · {monitor.submitted} submitted
                </p>
                {mock.status === 'released' ? (
                  <p className="text-xs text-emerald-300">
                    Results released{monitor.releasedTotal != null ? ` · ${monitor.releasedTotal} marked attempts` : ''}.
                  </p>
                ) : (
                  <p className="text-xs text-slate-500">
                    Results release at each programme's own results time (by default 06:00 Lagos the morning after); this button is the fallback.
                  </p>
                )}
                {['scheduled', 'live', 'closed'].includes(mock.status) && mock.date < todayStr() && confirming !== 'release' && (
                  <div><button onClick={() => setConfirming('release')} className={btnPrimary}><Rocket className="w-4 h-4" /> Release results now</button></div>
                )}
                {confirming === 'release' && (
                  <TypedConfirm word="RELEASE" label="Release results" busy={busy} onConfirm={release} onCancel={() => setConfirming('')} />
                )}
              </div>
            </Card>
          )}

          {!isDraft && !isScheduled && (
            <div className="flex flex-wrap gap-2">
              {['live', 'closed', 'released', 'archived'].includes(mock.status) && (
                <button onClick={() => setShowPaper(!showPaper)} className={btnGhost}><FileText className="w-4 h-4" /> {showPaper ? 'Hide paper' : 'Preview paper'}</button>
              )}
              {mock.status === 'released' && (
                <button onClick={() => setShowBoard(!showBoard)} className={btnGhost}><Trophy className="w-4 h-4" /> {showBoard ? 'Hide leaderboard' : 'View leaderboard'}</button>
              )}
              {['scheduled', 'released'].includes(mock.status) && (
                <button onClick={() => setShowCorrect(!showCorrect)} className={btnGhost}>Correct a question</button>
              )}
              {['scheduled', 'released'].includes(mock.status) && confirming !== 'void' && (
                <button onClick={() => setConfirming('void')} className={btnGhost}>Void this mock</button>
              )}
              <p className="text-xs text-slate-500 self-center">A {STATUS_LABELS[mock.status] || mock.status} mock is read-only here.</p>
            </div>
          )}
          {!isDraft && !isScheduled && showPaper && <Card title="Frozen paper"><PaperPreview mockId={mockId} /></Card>}
          {mock.status === 'released' && showBoard && <Card title="Leaderboard"><BoardView mockId={mockId} /></Card>}
          {['scheduled', 'released'].includes(mock.status) && showCorrect && (
            <Card title="Correct a question"><CorrectPanel mockId={mockId} released={mock.status === 'released'} /></Card>
          )}
          {!isDraft && !isScheduled && ['scheduled', 'released'].includes(mock.status) && confirming === 'void' && (
            <TypedConfirm word="VOID" label="Void this mock" busy={busy} onConfirm={doVoid} onCancel={() => setConfirming('')} />
          )}

          {notice && <p className="text-sm text-orange-300">{notice}</p>}
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// M5b: the leaderboard view. The server serves the released board (top 100,
// usernames only); this just shows it. A GET, so nothing is written.
// ---------------------------------------------------------------------------
const fmtMs = (ms: number) => {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const m = Math.floor(ms / 60000);
  const s = Math.round((ms % 60000) / 1000);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
};

const BoardView: React.FC<{ mockId: string }> = ({ mockId }) => {
  const [board, setBoard] = useState<Json | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setBoard(await api(`/api/tos/mocks/${mockId}/board`)); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [mockId]);
  useEffect(() => { setBoard(null); load(); }, [load]);

  if (loading) return <div className="flex items-center gap-2 text-slate-400 text-sm py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading the board…</div>;
  if (error) return (
    <div className="space-y-2">
      <p className="text-rose-300 text-sm">{error}</p>
      <button onClick={load} className={btnGhost}><RefreshCw className="w-4 h-4" /> Try again</button>
    </div>
  );
  const entries = board?.board?.entries || [];
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-400">
        Top {entries.length} of {board?.board?.totalAttempts ?? '…'} marked attempts · released {fmtDateTime(board?.board?.releasedAt)}. One board across all facilities; usernames only.
      </p>
      {entries.length === 0 && <p className="text-sm text-slate-400">No entries on this board.</p>}
      <div className="max-h-[380px] overflow-y-auto pr-1 space-y-1.5">
        {entries.map((e: Json, i: number) => (
          <div key={i} className="flex items-center gap-3 bg-slate-950/40 border border-white/5 rounded-xl px-3 py-2">
            <span className="text-sm font-black text-orange-300 w-12 shrink-0">#{e.rank}</span>
            <span className="text-sm text-white flex-1 truncate">{e.username}</span>
            <span className="text-sm text-slate-300 shrink-0">{e.score}</span>
            <span className="text-[11px] text-slate-500 shrink-0 w-16 text-right">{fmtMs(e.sortMs)}</span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">Score = questions correct. Ties share a rank; the faster finish sits higher.</p>
    </div>
  );
};

// ---------------------------------------------------------------------------
// M5b: the username register tools. One username per student, kept in a
// server-side register; the boards keep the snapshot they were built with,
// so a reset never rewrites a past board.
// ---------------------------------------------------------------------------
// Batch 403: the programme leaderboard. One live board for the picked exam
// programme: the best released score per username across its released mocks.
// Only released results feed it, so the console sees exactly what students
// see. Scores come from first attempts only; practice retakes never appear.
// ---------------------------------------------------------------------------
const LeaderboardPanel: React.FC<{ examKey: string }> = ({ examKey }) => {
  const [rows, setRows] = useState<Json[] | null>(null);
  const [meta, setMeta] = useState<Json | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Batch 973: the console board carries the same three filters the student
  // board does: Daily lands on the newest released day with names, Weekly
  // covers the last 7 days and Monthly the last 30.
  const [boardWindow, setBoardWindow] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const r = await api(`/api/tos/mocks/leaderboard?exam=${encodeURIComponent(examKey)}&window=${boardWindow}`);
      setRows(r.entries || []);
      setMeta(r);
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }, [examKey, boardWindow]);
  useEffect(() => { load(); }, [load]);
  const medal = (rank: number) => (rank === 1 ? 'text-amber-300' : rank === 2 ? 'text-slate-300' : rank === 3 ? 'text-orange-300' : 'text-slate-500');
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-400 flex-1 min-w-[200px]">
          Live board for {EXAM_LABELS[examKey] || examKey}. Only each student's first attempt per day counts; practice retakes never appear, and results show as they release.
        </p>
        <button onClick={load} disabled={busy} className={btnGhost}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Refresh</button>
      </div>
      <div className="flex p-1.5 rounded-2xl bg-slate-900/60 border border-white/5">
        {(['daily', 'weekly', 'monthly'] as const).map((w) => (
          <button key={w} type="button" onClick={() => setBoardWindow(w)} className={`flex-1 min-w-[96px] py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${boardWindow === w ? 'bg-orange-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
            {w === 'daily' ? 'Daily' : w === 'weekly' ? 'Weekly' : 'Monthly'}
          </button>
        ))}
      </div>
      {meta && (String(meta.window) === 'daily'
        ? <p className="text-[11px] text-slate-500">Day board: {String(meta.date || '')}</p>
        : <p className="text-[11px] text-slate-500">{String(meta.window) === 'weekly' ? 'Last 7 days' : 'Last 30 days'} · {String(meta.start || '')} to {String(meta.end || '')}</p>)}
      {error && <p className="text-rose-300 text-sm">{error}</p>}
      {rows && rows.length === 0 && (
        <p className="text-xs text-slate-500">{(String((meta as any)?.window || boardWindow) === 'daily' ? 'Nothing on this day\'s board yet.' : 'Nothing in this window yet. Rows appear the moment a mock\'s results are released.')}</p>
      )}
      {rows && rows.length > 0 && (
        <div className="divide-y divide-white/5">
          {(rows as any[]).map((r) => (
            <div key={`${String(r.username)}-${Number(r.rank)}`} className="flex items-center gap-3 py-2.5">
              <span className={`w-8 text-sm font-black text-right ${medal(Number(r.rank))}`}>{Number(r.rank)}</span>
              <span className="flex-1 min-w-0 text-sm font-bold text-white truncate">{String(r.username)}</span>
              <span className="text-sm font-black text-orange-300 whitespace-nowrap">{Number(r.score)}{r.scale ? <span className="text-slate-500 font-bold">/{Number(r.scale)}</span> : null}</span>
              {String((meta as any)?.window || boardWindow) === 'daily' && (
                <span className="hidden sm:block text-[11px] text-slate-500 whitespace-nowrap truncate max-w-[180px]">{String(r.mockTitle)} · {String(r.mockDate)}</span>
              )}
            </div>
          ))}
        </div>
      )}
      {meta && String(meta.window) === 'daily' && Number(meta.totalAttempts) > 0 && (
        <p className="text-[11px] text-slate-500">{Number(meta.totalAttempts)} recorded attempt{Number(meta.totalAttempts) === 1 ? '' : 's'} on that day.</p>
      )}
    </div>
  );
};

const SettingsPanel: React.FC<{ examKey: string }> = ({ examKey }) => {
  const [s, setS] = useState<Json | null>(null);
  const [stored, setStored] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  // Batch 918: the countdown block names every exam in the registry, so the
  // settings card lists a date field per exam, pre-filled where TOS shipped
  // a date and Not set elsewhere.
  const exams = useExamRegistry();

  // Subject choices come from the mock bank itself, so settings name subjects
  // the same way the bank does. Typed inputs remain only as a fallback when
  // the bank has no published subjects yet.
  const [publishedSubjects, setPublishedSubjects] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    api('/api/tos/questionbank/tree?kind=mock').then((r: any) => {
      if (!alive) return;
      const list = ((r.subjects || []) as any[])
        .filter((x) => Number(x?.byStatus?.published) > 0)
        .map((x) => String(x.label || x.key))
        .sort((a, b) => a.localeCompare(b));
      setPublishedSubjects(list);
    }).catch(() => { /* typed inputs remain */ });
    return () => { alive = false; };
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/settings');
      setS({ ...r.settings, compulsorySubjectsText: (r.settings?.compulsorySubjects || []).join(', ') });
      setStored(r.stored);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (path: string, value: any) => {
    setS((cur: Json) => {
      // Batch 401: schedule paths go three deep (jamb.schedule.mocksPerDay).
      const seg = path.split('.');
      const next: Json = { ...cur };
      let o: Json = next;
      for (let i = 0; i < seg.length - 1; i += 1) {
        o[seg[i]] = { ...(o[seg[i]] || {}) };
        o = o[seg[i]];
      }
      o[seg[seg.length - 1]] = value;
      return next;
    });
  };

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      // Batch 401: each programme family saves its own daily schedule.
      const scheduleBody = (block: Json) => ({
        mocksPerDay: Number(block?.schedule?.mocksPerDay ?? 1),
        windowStartHourLagos: Number(block?.schedule?.windowStartHourLagos ?? 6),
        windowStartMinuteLagos: Number(block?.schedule?.windowStartMinuteLagos ?? 0),
        windowEndHourLagos: Number(block?.schedule?.windowEndHourLagos ?? 22),
        windowEndMinuteLagos: Number(block?.schedule?.windowEndMinuteLagos ?? 0),
        resultsHourLagos: Number(block?.schedule?.resultsHourLagos ?? 6),
        resultsMinuteLagos: Number(block?.schedule?.resultsMinuteLagos ?? 0),
        resultsNextDay: block?.schedule?.resultsNextDay !== false,
        resultsMode: block?.schedule?.resultsMode === 'unfixed' ? 'unfixed' : 'fixed',
      });
      const body = {
        jamb: {
          durationMinutes: Number(s.jamb.durationMinutes),
          scoreScale: Number(s.jamb.scoreScale),
          subjectCount: Number(s.jamb.subjectCount),
          perQuestionSeconds: s.jamb.perQuestionSeconds === '' || s.jamb.perQuestionSeconds == null ? 0 : Number(s.jamb.perQuestionSeconds),
          schedule: scheduleBody(s.jamb),
        },
        waecNeco: { durationMinutes: Number(s.waecNeco.durationMinutes), scoreScale: Number(s.waecNeco.scoreScale), perQuestionSeconds: s.waecNeco.perQuestionSeconds === '' || s.waecNeco.perQuestionSeconds == null ? 0 : Number(s.waecNeco.perQuestionSeconds), schedule: scheduleBody(s.waecNeco) },
        compulsorySubjects: String(s.compulsorySubjectsText || '').split(',').map((x: string) => x.trim()).filter(Boolean),
        releaseHourLagos: Number(s.releaseHourLagos),
        releaseMinuteLagos: Number(s.releaseMinuteLagos),
        // Batch 918: the exam countdown calendar rides the same save.
        examDates: s.examDates && typeof s.examDates === 'object' ? s.examDates : {},
      };
      const r = await api('/api/tos/mocks/settings', { method: 'POST', body });
      setS({ ...r.settings, compulsorySubjectsText: (r.settings?.compulsorySubjects || []).join(', ') });
      setStored(true);
      setNotice('Saved. New values apply to mocks scheduled from now on; a mock that is already scheduled keeps the values it was frozen with.');
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="flex items-center gap-2 text-slate-400 text-sm py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading settings…</div>;
  if (error && !s) return (
    <div className="space-y-2">
      <p className="text-rose-300 text-sm">{error}</p>
      <button onClick={load} className={btnGhost}><RefreshCw className="w-4 h-4" /> Try again</button>
    </div>
  );
  if (!s) return null;
  const num = (label: string, path: string, lo: number, hi: number) => (
    <label className="block space-y-1">
      <span className="text-xs text-slate-400">{label}</span>
      <input className={inputCls} type="number" min={lo} max={hi} value={path.split('.').reduce((o: Json, k: string) => o?.[k], s)} onChange={(e) => set(path, e.target.value === '' ? '' : Number(e.target.value))} />
    </label>
  );

  // Batch 402: every time in the settings runs on the platform's own clock,
  // never the browser's time picker. Batch 404: the clock opens as a popup -
  // tap the field, pick hour, minute and AM/PM, tap Done. The value still
  // travels as 24-hour HH:MM, so the saved settings and the release sweep keep
  // their storage untouched.
  const clock = (label: string, hourPath: string, minutePath: string) => {
    const get = (p: string) => p.split('.').reduce((o: Json, k: string) => o?.[k], s);
    const h = Number(get(hourPath) ?? 0) || 0;
    const m = Number(get(minutePath) ?? 0) || 0;
    return (
      <div className="space-y-1">
        <span className="text-xs text-slate-400">{label}</span>
        <BrandTimePopup
          ariaLabel={label}
          buttonClassName={`${inputCls} text-left`}
          value={`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`}
          onChange={(v) => { const parts = v.split(':').map(Number); set(hourPath, parts[0]); set(minutePath, parts[1]); }}
        />
      </div>
    );
  };
  const getv = (p: string) => p.split('.').reduce((o: Json, k: string) => o?.[k], s) as any;

  // Batch 404: fixed choices are dropdowns, never free number boxes. A stored
  // value the list does not carry joins the list so nothing ever jumps.
  const pick = (label: string, path: string, values: number[], fmt: (v: number) => string) => {
    const cur = Number(getv(path));
    const list = Number.isFinite(cur) && cur > 0 && !values.includes(cur) ? [...values, cur].sort((a, b) => a - b) : values;
    return (
      <label className="block space-y-1">
        <span className="text-xs text-slate-400">{label}</span>
        <select className={inputCls} value={String(Number.isFinite(cur) && cur > 0 ? cur : values[0])} onChange={(e) => set(path, Number(e.target.value))}>
          {list.map((v) => <option key={v} value={String(v)}>{fmt(v)}</option>)}
        </select>
      </label>
    );
  };
  const fmtClock = (h: any, m: any) => {
    const H = Number(h) || 0;
    const M = Number(m) || 0;
    return `${H % 12 === 0 ? 12 : H % 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`;
  };
  const releaseModeSel = (basePath: string) => (
    <label className="block space-y-1">
      <span className="text-xs text-slate-400">Results release</span>
      <select className={inputCls} value={getv(`${basePath}.resultsMode`) === 'unfixed' ? 'unfixed' : 'fixed'} onChange={(e) => set(`${basePath}.resultsMode`, e.target.value)}>
        <option value="unfixed">Immediate: results the moment each student finishes</option>
        <option value="fixed">Fixed time: results at a set time</option>
      </select>
    </label>
  );
  const groupLabel = (text: string) => (
    <p className="text-[10px] font-black uppercase tracking-wider text-orange-300/80">{text}</p>
  );
  return (
    <div className="space-y-4">
      {!stored && <p className="text-xs text-amber-300">Nothing stored yet: these are the platform defaults. Saving makes them yours.</p>}
      <p className="text-xs text-slate-500">
        {examKey === 'jamb'
          ? 'Editing JAMB only. Switch the exam picker above to edit another programme\'s settings.'
          : 'WAEC and NECO share one settings block: what you set here runs both programmes. Students and facilities still see WAEC and NECO as separate exams.'}
      </p>
      {(() => {
        const blockKey = examKey === 'jamb' ? 'jamb' : 'waecNeco';
        const blk = getv(blockKey) || {};
        const blkLabel = examKey === 'jamb' ? 'JAMB mock' : 'WAEC & NECO mock (shared settings)';
        return (
      <div className="bg-slate-950/40 border border-white/5 rounded-xl p-3 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{blkLabel}</p>
        <div className="space-y-2">
          {groupLabel('Mock structure \u2014 how the paper is built')}
          <div className="grid grid-cols-2 gap-3">
            {pick('Duration', `${blockKey}.durationMinutes`, Array.from({ length: 24 }, (_, i) => (i + 1) * 15), (v) => `${v} minutes`)}
            {blockKey === 'jamb' ? num('Score scale (total marks)', 'jamb.scoreScale', 20, 2000) : num('Score scale (%)', 'waecNeco.scoreScale', 10, 1000)}
            {pick('Subjects per mock', `${blockKey}.subjectCount`, Array.from({ length: 12 }, (_, i) => i + 1), (v) => `${v} subject${v === 1 ? '' : 's'}`)}
            {num('Seconds per question', `${blockKey}.perQuestionSeconds`, 0, 600)}
          </div>
          <p className="text-[11px] text-slate-500">Every subject a mock takes is picked when the mock is created, with its own question count and exam day. Per-student compulsory subjects arrive with the student-records build.</p>
          <p className="text-[11px] text-slate-500">Seconds per question turns on the per-question clock: every question must be answered in that time, the clock takes it when it runs out and the next one opens, and seconds saved carry forward. Students then pick Classic or Sprint before they start. Leave 0 for the single countdown over the whole paper.</p>
        </div>
        <div className="space-y-2">
          {groupLabel('Daily schedule \u2014 when the day runs')}
          <div className="grid grid-cols-2 gap-3">
            {pick('Attempts per day', `${blockKey}.schedule.mocksPerDay`, Array.from({ length: 10 }, (_, i) => i + 1), (v) => `${v} attempt${v === 1 ? '' : 's'} a day`)}
            {releaseModeSel(`${blockKey}.schedule`)}
          </div>
          {getv(`${blockKey}.schedule.resultsMode`) === 'unfixed' ? (
            <p className="text-[11px] text-slate-500">Immediate: each student's own result is ready the moment they finish, and it joins the leaderboard right away. A full release (status flip and leaderboard rebuild) still closes the day after the attempt window ends.</p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {clock('Attempts open at', `${blockKey}.schedule.windowStartHourLagos`, `${blockKey}.schedule.windowStartMinuteLagos`)}
                {clock('Window closes at', `${blockKey}.schedule.windowEndHourLagos`, `${blockKey}.schedule.windowEndMinuteLagos`)}
                {clock('Results release at', `${blockKey}.schedule.resultsHourLagos`, `${blockKey}.schedule.resultsMinuteLagos`)}
              </div>
            </>
          )}
          <p className="text-[11px] text-slate-500">Times are Lagos time. Students can start while a full attempt still fits before the window closes; the timer itself is Duration under Mock structure.</p>
        </div>
      </div>
        );
      })()}

      {/* Batch 918: the exam countdown calendar. One date per exam in the
          registry: the day its papers begin. Students registered for an exam
          see its countdown once a day from 8:00 AM until that day. */}
      <div className="bg-slate-950/40 border border-white/5 rounded-xl p-3 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Exam start dates \u2014 the day each exam's papers begin</p>
        <div className="space-y-2">
          {exams.length === 0 && <p className="text-[11px] text-slate-500">Loading the exam registry…</p>}
          {exams.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-3">
              <span className="text-sm text-slate-200">{e.name}</span>
              <BrandDatePicker
                ariaLabel={`Start date for ${e.name}`}
                dark
                value={typeof getv(`examDates.${e.name}`) === 'string' ? String(getv(`examDates.${e.name}`)) : ''}
                onChange={(v) => set(`examDates.${e.name}`, v || null)}
              />
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-500">Students registered for an exam see its countdown once a day from 8:00 AM until that day. JAMB, NECO and WAEC come pre-filled; clearing a field takes that exam's countdown down.</p>
      </div>
      <button onClick={save} disabled={busy} className={btnPrimary}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Save settings</button>
      {notice && <p className="text-sm text-orange-300">{notice}</p>}
      {error && <p className="text-sm text-rose-300">{error}</p>}
    </div>
  );
};

// ---------------------------------------------------------------------------
// M5c: correct one question on a frozen or released paper. The correct
// answer is never shown on any screen: the picker only sets which option
// SHOULD be correct, and only the server writes it. On a released mock the
// marks already counted stand; if the fix is material, void the mock.
// ---------------------------------------------------------------------------
const CorrectPanel: React.FC<{ mockId: string; released: boolean }> = ({ mockId, released }) => {
  const [paper, setPaper] = useState<Json | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [find, setFind] = useState('');
  const [page, setPage] = useState(0);
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [form, setForm] = useState<Json | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setPaper(await api(`/api/tos/mocks/${mockId}/paper`)); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [mockId]);
  useEffect(() => { setPaper(null); setPickedIdx(null); setForm(null); load(); }, [load]);

  const questions: Json[] = paper?.paper?.questions || [];
  const filtered = useMemo(() => {
    const f = find.trim().toLowerCase();
    const all = questions.map((q: Json, i: number) => ({ q, i }));
    if (!f) return all;
    const num = /^\d+$/.test(f) ? Number(f) : null;
    return all.filter(({ q, i }) => (num !== null && i + 1 === num)
      || String(q.id).toLowerCase().includes(f)
      || String(q.text).toLowerCase().includes(f));
  }, [questions, find]);
  const pageSlice = filtered.slice(page * 25, page * 25 + 25);

  const pick = (i: number) => {
    const q = questions[i];
    setPickedIdx(i);
    setForm({ text: q.text, options: (q.options || []).slice(), correctIndex: null, explanation: '' });
    setNotice('');
  };

  const setOpt = (j: number, v: string) => setForm((f: Json) => ({ ...f, options: f.options.map((o: string, k: number) => (k === j ? v : o)) }));

  const save = async () => {
    if (pickedIdx === null || !form) return;
    const patch: Json = {};
    if (form.text !== questions[pickedIdx].text) patch.question = form.text;
    if (JSON.stringify(form.options) !== JSON.stringify(questions[pickedIdx].options)) patch.options = form.options;
    if (form.correctIndex !== null) patch.correctIndex = form.correctIndex;
    if (form.explanation.trim()) patch.explanation = form.explanation.trim();
    if (patch.question === undefined && patch.options === undefined && patch.correctIndex === undefined && patch.explanation === undefined) {
      setNotice('Change something first: edit the text, an option, the answer or the explanation.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/api/tos/mocks/${mockId}/correct-question`, { method: 'POST', body: { questionId: questions[pickedIdx].id, patch } });
      setNotice(`Saved to the paper and the marking key.${released ? ' Scores already released stand.' : ''}`);
      setPickedIdx(null); setForm(null);
      await load();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="flex items-center gap-2 text-slate-400 text-sm py-4"><Loader2 className="w-4 h-4 animate-spin" /> Loading the paper…</div>;
  if (error) return (
    <div className="space-y-2">
      <p className="text-rose-300 text-sm">{error}</p>
      <button onClick={load} className={btnGhost}><RefreshCw className="w-4 h-4" /> Try again</button>
    </div>
  );
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-400">
        Correct a question on the frozen paper. The current answer is never shown here; pick the option that should be correct.{released ? ' Scores already released stand; if the fix should change results, void the mock.' : ''}
      </p>
      {pickedIdx === null ? (
        <>
          <input className={inputCls} value={find} onChange={(e) => { setFind(e.target.value); setPage(0); }} placeholder="Find: question number, id or words from the text" />
          <div className="max-h-[340px] overflow-y-auto pr-1 space-y-1.5">
            {pageSlice.map(({ q, i }: Json) => (
              <button key={q.id} onClick={() => pick(i)} className="w-full text-left bg-slate-950/40 border border-white/5 rounded-xl px-3 py-2 hover:border-orange-500/40">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">{i + 1} · {q.subject}{q.topic ? ` · ${q.topic}` : ''}</p>
                <p className="text-sm text-white truncate"><MathText as="span" text={q.text} /></p>
              </button>
            ))}
            {pageSlice.length === 0 && <p className="text-sm text-slate-400">Nothing matches that search.</p>}
          </div>
          {filtered.length > 25 && (
            <div className="flex items-center gap-2">
              <button onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0} className={btnGhost}>Back</button>
              <span className="text-xs text-slate-500">Page {page + 1} of {Math.ceil(filtered.length / 25)}</span>
              <button onClick={() => setPage(page + 1)} disabled={(page + 1) * 25 >= filtered.length} className={btnGhost}>Next</button>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <button onClick={() => { setPickedIdx(null); setForm(null); }} className={btnGhost}>Back to the list</button>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">Question text</span>
            <textarea className={inputCls} rows={4} value={form.text} onChange={(e) => setForm((f: Json) => ({ ...f, text: e.target.value }))} />
          </label>
          <div className="space-y-1.5">
            <p className="text-xs text-slate-400">Options (text only; the count stays the same)</p>
            {form.options.map((o: string, j: number) => (
              <div key={j} className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400 w-4">{String.fromCharCode(65 + j)}</span>
                <input className={inputCls} value={o} onChange={(e) => setOpt(j, e.target.value)} maxLength={300} />
              </div>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">The correct answer (pick the option that should be correct)</span>
            <select className={inputCls} value={form.correctIndex ?? ''} onChange={(e) => setForm((f: Json) => ({ ...f, correctIndex: e.target.value === '' ? null : Number(e.target.value) }))}>
              <option value="">No change</option>
              {form.options.map((_: string, j: number) => <option key={j} value={j}>{String.fromCharCode(65 + j)}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-400">Explanation (leave empty to keep the current one)</span>
            <textarea className={inputCls} rows={3} value={form.explanation} onChange={(e) => setForm((f: Json) => ({ ...f, explanation: e.target.value }))} />
          </label>
          <button onClick={save} disabled={busy} className={btnPrimary}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Save correction</button>
        </div>
      )}
      {notice && <p className="text-sm text-orange-300">{notice}</p>}
      {error && <p className="text-sm text-rose-300">{error}</p>}
    </div>
  );
};

// ---------------------------------------------------------------------------
// The tab: month calendar with a side panel for create and detail.
// ---------------------------------------------------------------------------
// MB2: the next 14 days at a glance, beside the calendar on desktop and
// under it on phones. A calendar alone hides drafts that are not on the
// screen's month. Every empty day is one tap away from its own draft.
const UpcomingMocks: React.FC<{
  byDate: Record<string, Json>;
  onPick: (date: string, mock: Json | null) => void;
  subjectsFor: (date: string, mk: Json | null) => string[];
  isRest: (date: string) => boolean;
  // Batch 958: the cycle programme's last day. The list stops there: the
  // next cycle's rows appear only when this cycle has run out.
  // Batch 971: JAMB rides a week, so the caption says week.
  cycleEnd: string | null;
  cycleNoun?: string;
}> = ({ byDate, onPick, subjectsFor, isRest, cycleEnd, cycleNoun }) => {
  const start = todayStr();
  const days: string[] = useMemo(() => {
    const [sy, sm, sd] = start.split('-').map(Number);
    const base = new Date(Date.UTC(sy, sm - 1, sd));
    const out: string[] = [];
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(base);
      d.setUTCDate(d.getUTCDate() + i);
      out.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`);
    }
    // Batch 958: a cycle programme's list never runs past the cycle's last
    // day, so nothing beyond the cycle shows while it is still running.
    return cycleEnd ? out.filter((d) => d <= cycleEnd) : out;
  }, [start, cycleEnd]);
  return (
    <Card title="Upcoming mocks">
      <p className="text-xs text-slate-500 mb-3">{cycleEnd ? `The rest of this ${cycleNoun || 'cycle'}. Tap a mock to open it, or a free day to create its mock.` : 'The next 14 days. Tap a mock to open it, or a free day to create its mock.'}</p>
      <div className="space-y-1.5">
        {days.map((date) => {
          const raw = byDate[date] || null;
          // Batch 972: a cancelled or void stray is not a mock the day runs;
          // the row reads free or rest instead of a Cancelled chip.
          const mk = raw && !['cancelled', 'void'].includes(String(raw.status)) ? raw : null;
          const label = date === start
            ? 'Today'
            : new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
          return (
            <button key={date} onClick={() => onPick(date, mk)}
              className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${mk ? `${STATUS_STYLES[mk.status]} hover:brightness-125` : 'border-white/5 bg-white/[0.02] hover:border-orange-500/40'}`}>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-xs font-black shrink-0 ${mk ? 'text-white' : 'text-slate-500'}`}>{label}</span>
                {mk ? (
                  <>
                    <span className={`inline-block px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider ${STATUS_STYLES[mk.status] || ''}`}>
                      {STATUS_LABELS[mk.status] || mk.status}
                    </span>
                    <span className="text-xs text-slate-200 flex-1 min-w-[120px] truncate">
                      {EXAM_LABELS[mk.examType] || mk.examType} &middot; {subjectsFor(date, mk).join(', ') || 'No subjects'}
                    </span>
                    <span className={`text-[11px] font-black px-2.5 py-1 rounded-lg shrink-0 ${mk.status === 'draft' ? 'bg-orange-500 text-white' : 'bg-white/10 text-slate-200'}`}>
                      {mk.status === 'draft' ? 'Schedule' : 'View'}
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-slate-600 flex-1">{isRest(date) ? 'Rest day' : 'Free · tap to create'}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
};



// Batch 333, piece 1: the Automation card. One place where TOS switches the
// year-round cycle on: JAMB daily, WAEC and NECO on the shared two-week
// Monday grid. Only this console saves; facilities see the results
// read-only. The grid is computed from (anchor Monday, cycle, salt,
// majors), so every reader of a cycle agrees without storing it.
const fmtDay = (ymd: string) => {
  const parts = String(ymd || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ymd;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${parts[2]} ${months[parts[1] - 1] || ''} ${parts[0]}`;
};

const AutomationToggle: React.FC<{ on: boolean; label: string; onClick: () => void }> = ({ on, label, onClick }) => (
  <button type="button" role="switch" aria-checked={on} onClick={onClick} title={label}
    className={`relative w-12 h-7 rounded-full border transition-colors shrink-0 ${on ? 'bg-emerald-500/80 border-emerald-300/40' : 'bg-slate-700 border-white/15'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? 'left-6' : 'left-0.5'}`} />
    <span className="sr-only">{label}</span>
  </button>
);

const AutomationPanel: React.FC = () => {
  const [data, setData] = useState<Json>(null);
  const [draft, setDraft] = useState<Json>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setBusy('load'); setErr(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/automation');
      if (r?.ok) { setData(r); setDraft(r.settings); } else setErr(String(r?.error || 'Could not load the automation.'));
    } catch (e: any) { setErr(String(e?.message || 'Could not load the automation.')); }
    setBusy('');
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!data || !draft) {
    return <p className="text-sm text-slate-500">{err || 'Loading the automation…'}</p>;
  }
  const s = draft;
  const grid = data.grid as Json | null;
  const nextGrid = data.nextGrid as Json | null;
  const patch = (part: Json) => setDraft((d: Json) => {
    const merged = { ...d, ...part };
    return merged;
  });
  const save = async () => {
    setBusy('save'); setErr(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/automation', { method: 'POST', body: s });
      if (r?.ok) { setData(r); setDraft(r.settings); setNotice('Automation saved.'); }
      else setErr(String(r?.error || 'Could not save the automation.'));
    } catch (e: any) { setErr(String(e?.message || 'Could not save the automation.')); }
    setBusy('');
  };
  const reshuffle = async () => {
    setBusy('reshuffle'); setErr(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/automation/reshuffle', { method: 'POST', body: {} });
      if (r?.ok) { setData(r); setDraft(r.settings); setNotice('The coming cycle takes a fresh arrangement.'); }
      else setErr(String(r?.error || 'Could not reshuffle.'));
    } catch (e: any) { setErr(String(e?.message || 'Could not reshuffle.')); }
    setBusy('');
  };

  // Batch 949: the run's own answer names every day it could not fill, so a
  // stand-down is never silent again.
  const applyGenerateResult = (r: any, cleared: boolean) => {
    if (r?.error) { setErr(String(r.error)); return; }
    if (r?.enabled === false) { setErr('JAMB automation is off. Switch it on and save first.'); return; }
    const created = Array.isArray(r?.created) ? r.created.length : 0;
    const replaced = Array.isArray(r?.replaced) ? r.replaced.length : 0;
    const reasons = Array.isArray(r?.skipReasons) ? r.skipReasons.filter((x: any) => x && String(x.reason || '').length > 0) : [];
    if (created === 0 && replaced === 0) {
      if (Array.isArray(r?.errors) && r.errors.length > 0) {
        setErr(String(r.errors[0]?.error || 'The generator could not run.').slice(0, 220));
        return;
      }
      if (reasons.length > 0) {
        setErr(`Nothing generated. ${String(reasons[0].reason)}${reasons.length > 1 ? ` (and ${reasons.length - 1} more day${reasons.length - 1 === 1 ? '' : 's'}.)` : ''}`.slice(0, 300));
        return;
      }
      setNotice('Nothing to generate; the coming days already have their mocks.');
      return;
    }
    let line = `Generated ${created} day${created === 1 ? '' : 's'} of mocks`;
    if (replaced > 0) line += `, replacing old leftovers on ${replaced} day${replaced === 1 ? '' : 's'} (${(r.replaced as string[]).join(', ')})`;
    line += '.';
    if (reasons.length > 0) {
      line += ` ${reasons.length} day${reasons.length === 1 ? '' : 's'} stood down: ${String(reasons[0].reason)}${reasons.length > 1 ? ' (and more)' : ''}`;
      if (!cleared && reasons.some((x: any) => String(x.reason || '').includes('cancelled'))) line += ' Rebuild cancelled days lets the automation clear those.';
    }
    setNotice(line);
    const first = Array.isArray(r?.errors) && r.errors.length > 0 ? String(r.errors[0]?.error || '') : '';
    if (first) setErr(first.slice(0, 220));
  };

  const generateNow = async () => {
    setBusy('generate'); setErr(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/automation/generate', { method: 'POST', body: {} });
      applyGenerateResult(r, false);
    } catch (e: any) { setErr(String(e?.message || 'The generator could not run.')); }
    setBusy('');
  };

  // Batch 949: cancelled and void days stay the admin's call on the normal
  // run; this press hands those leftovers to the automation for one pass.
  const clearCancelledDays = async () => {
    setBusy('clearCancelled'); setErr(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/automation/generate', { method: 'POST', body: { clearCancelled: true } });
      applyGenerateResult(r, true);
    } catch (e: any) { setErr(String(e?.message || 'The generator could not run.')); }
    setBusy('');
  };

  const generateCycle = async () => {
    setBusy('cycle'); setErr(''); setNotice('');
    try {
      const r = await api('/api/tos/mocks/automation/generate-cycle', { method: 'POST', body: {} });
      if (r?.error) setErr(String(r.error));
      else if (r?.enabled === false) setErr('WAEC and NECO automation is off. Switch it on and save first.');
      else if (Array.isArray(r?.created) && r.created.length > 0) {
        const short = Array.isArray(r?.shortfalls) && r.shortfalls.length > 0 ? ` ${r.shortfalls.length} bank gap${r.shortfalls.length === 1 ? '' : 's'} noted.` : '';
        setNotice(`Generated ${r.created.length} cycle mock${r.created.length === 1 ? '' : 's'} on the coming days.${short}`);
        const first = Array.isArray(r?.errors) && r.errors.length > 0 ? String(r.errors[0]?.error || '') : '';
        if (first) setErr(first.slice(0, 220));
      } else if (Array.isArray(r?.errors) && r.errors.length > 0) setErr(String(r.errors[0]?.error || 'The cycle generator could not run.').slice(0, 220));
      else setNotice('Nothing to generate; the coming cycle already has its mocks.');
    } catch (e: any) { setErr(String(e?.message || 'The cycle generator could not run.')); }
    setBusy('');
  };

  const gridTable = (g: Json, heading: string) => (
    <div>
      <p className="text-sm font-bold text-white mb-2">{heading}</p>
      <div className="rounded-xl border border-white/10 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-500 text-left">
              <th className="px-3 py-2 font-bold uppercase tracking-wider text-[10px]">Day</th>
              <th className="px-3 py-2 font-bold uppercase tracking-wider text-[10px]">Subjects</th>
            </tr>
          </thead>
          <tbody>
            {(g.days as Json[]).map((d) => (
              <tr key={d.date} className={d.rest ? 'text-slate-600' : 'text-slate-200 border-t border-white/5'}>
                <td className="px-3 py-2 whitespace-nowrap">{d.weekday} {fmtDay(d.date)}</td>
                <td className="px-3 py-2">{d.rest ? 'Rest day' : (d.subjects as Json[]).map((x) => `${x.name}${x.major ? ' ●' : ''}`).join(' · ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-500 mt-1">● marks a major subject. Majors and minors stay mixed across both weeks; the core subjects never sit back to back.</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">TOS sets the whole year-round cycle here; facilities and tutors see the results read-only. Release time, attempt window and timer stay on each programme&apos;s settings card.</p>
      {err && <p className="text-xs text-rose-300">{err}</p>}
      {notice && <p className="text-xs text-emerald-300">{notice}</p>}

      <div className="rounded-xl border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">JAMB · every day</p>
            <p className="text-[11px] text-slate-500">All 25 subjects set up daily; students see only their registered subjects. Batch 971: a weekly cycle, Monday to Saturday, Sunday rests; the coming week's mocks are fixed only when its Monday begins.</p>
          </div>
          <AutomationToggle on={s.jamb?.enabled === true} label="JAMB automation"
            onClick={() => patch({ jamb: { ...s.jamb, enabled: !(s.jamb?.enabled === true) } })} />
        </div>
        {s.jamb?.enabled === true && (
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Questions per subject">
              <input type="number" min={1} max={200} className={inputCls} value={String(s.jamb?.perSubject ?? 40)}
                onChange={(e) => patch({ jamb: { ...s.jamb, perSubject: Number(e.target.value) } })} />
            </Field>
            <Field label="Use of English questions">
              <input type="number" min={1} max={200} className={inputCls} value={String(s.jamb?.english ?? 60)}
                onChange={(e) => patch({ jamb: { ...s.jamb, english: Number(e.target.value) } })} />
            </Field>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">WAEC · two-week cycle</p>
            <p className="text-[11px] text-slate-500">The 33-subject grid, Monday to Sunday; every Sunday rests.</p>
          </div>
          <AutomationToggle on={s.waecNeco?.enabled === true} label="WAEC/NECO automation"
            onClick={() => patch({ waecNeco: { ...s.waecNeco, enabled: !(s.waecNeco?.enabled === true) } })} />
        </div>
        <Field label="Cycle starts on (a Monday)">
          <BrandDatePicker
            ariaLabel="Automation cycle start Monday"
            dark
            value={String(s.waecNeco?.anchorMonday || '')}
            onChange={(v) => patch({ waecNeco: { ...s.waecNeco, anchorMonday: v || s.waecNeco?.anchorMonday || '2026-12-21' } })}
          />
        </Field>
        {s.waecNeco?.enabled === true && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="MCQ questions per subject">
                <input type="number" min={0} max={200} className={inputCls} value={String(s.waecNeco?.mcqPerSubject ?? 20)}
                  onChange={(e) => patch({ waecNeco: { ...s.waecNeco, mcqPerSubject: Number(e.target.value) } })} />
              </Field>
              <Field label="Essay questions per subject">
                <input type="number" min={0} max={50} className={inputCls} value={String(s.waecNeco?.essayPerSubject ?? 5)}
                  onChange={(e) => patch({ waecNeco: { ...s.waecNeco, essayPerSubject: Number(e.target.value) } })} />
              </Field>
            </div>
            {grid && gridTable(grid, `This cycle · starts Monday ${fmtDay(grid.startMonday)}`)}
            {nextGrid && (
              <details>
                <summary className="text-xs text-slate-400 cursor-pointer select-none">Next cycle preview</summary>
                <div className="mt-2">{gridTable(nextGrid, `Next cycle · starts Monday ${fmtDay(nextGrid.startMonday)}`)}</div>
              </details>
            )}
            <button type="button" onClick={reshuffle} disabled={busy !== ''} className={btnGhost}>
              <RefreshCw className={`w-4 h-4 ${busy === 'reshuffle' ? 'animate-spin' : ''}`} /> Reshuffle the coming cycle
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white">NECO · shares the WAEC timetable</p>
            <p className="text-[11px] text-slate-500">Draws its own questions from the shared bank, so NECO never shows the same paper as WAEC on the same day.</p>
          </div>
          <AutomationToggle on={s.waecNeco?.enabled === true} label="NECO rides the WAEC cycle"
            onClick={() => patch({ waecNeco: { ...s.waecNeco, enabled: !(s.waecNeco?.enabled === true) } })} />
        </div>
      </div>

      <p className="text-[11px] text-slate-500">Essays draw from the shared bank&apos;s essay shelf; a subject without published essays yet runs MCQ-only until the bank fills.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={save} disabled={busy !== ''} className={btnPrimary}>
          {busy === 'save' ? 'Saving…' : 'Save automation'}
        </button>
        <button type="button" onClick={generateNow} disabled={busy !== ''} className={btnGhost}>
          <RefreshCw className={`w-4 h-4 ${busy === 'generate' ? 'animate-spin' : ''}`} /> Run the daily generator now
        </button>
        <button type="button" onClick={generateCycle} disabled={busy !== ''} className={btnGhost}>
          <RefreshCw className={`w-4 h-4 ${busy === 'cycle' ? 'animate-spin' : ''}`} /> Run the cycle generator now
        </button>
        <button type="button" onClick={clearCancelledDays} disabled={busy !== ''} className={btnGhost}>
          <RefreshCw className={`w-4 h-4 ${busy === 'clearCancelled' ? 'animate-spin' : ''}`} /> Rebuild cancelled days
        </button>
      </div>
    </div>
  );
};

// MB2: the last create-open signal this device has handled (survives remounts).
let mocksCreateHandled = -1;

export const MocksTab: React.FC<{ refreshKey: number; openCreateSignal?: number }> = ({ refreshKey, openCreateSignal }) => {
  const [month, setMonth] = useState(() => todayStr().slice(0, 7));
  const [byDate, setByDate] = useState<Record<string, Json[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<Json>(null); // {mode:'create', date} | {mode:'detail', id} | {mode:'pastday', date}
  // N2: the Mocks screen carries four tabs; the last one is remembered on
  // this device. A refresh still never closes an open panel.
  const [subTab, setSubTabState] = useState<string>(() => {
    try { const v = localStorage.getItem('TOS_mocks_subtab'); return v === 'settings' || v === 'leaderboard' || v === 'automation' ? v : 'calendar'; } catch { return 'calendar'; }
  });
  const setSubTab = (s: string) => {
    setSubTabState(s);
    try { localStorage.setItem('TOS_mocks_subtab', s); } catch { /* storage unavailable */ }
  };
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Batch 60: the exam picker is the first screen on this tab, and a mock
  // cannot be set up until a specific exam is picked. The registry also
  // feeds the create form's exam chips and the labels.
  const exams = useExamRegistry();
  // Batch 403: the picked programme is remembered on this device and drives
  // every sub-tab below; nothing on this tab opens until one is picked.
  const [examPick, setExamPickState] = useState<string>(() => {
    try { return String(localStorage.getItem('TOS_mocks_exam') || ''); } catch { return ''; }
  });
  const setExamPick = (k: string) => {
    setExamPickState(k);
    try { localStorage.setItem('TOS_mocks_exam', k); } catch { /* storage unavailable */ }
  };
  const [examNotice, setExamNotice] = useState('');
  const examQTypeOf = (key: string) => exams.find((e) => examKeyOf(e.name) === key)?.questionType || '';

  // UI piece 1, revised Oct 28 (user's call): the panel is now a slide-in
  // drawer instead of a card below the calendar, so a tap always brings the
  // form to the front. The date field takes focus when the create drawer
  // opens, Escape closes it, and the picked calendar day keeps its orange
  // ring while the form is open.
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!panel) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !creating) setPanel(null); };
    window.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => {
      const input = drawerRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Mock date"]');
      if (input) input.focus({ preventScroll: true });
    }, 350);
    return () => { window.removeEventListener('keydown', onKey); window.clearTimeout(t); };
  }, [panel, creating]);


  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      // The shown month plus the next one, so the upcoming-14-days list
      // never misses a mock across a month boundary.
      const [a, b] = await Promise.all([
        api(`/api/tos/mocks?month=${month}`),
        api(`/api/tos/mocks?month=${shiftMonth(month, 1)}`),
      ]);
      // One date can carry a mock for every programme at once (a JAMB, a WAEC
      // and a NECO mock the same day). Keying by date alone let the last record
      // the API returned win, so the other programmes' mocks vanished from
      // their tabs and those days read as free. Keep every mock per date; the
      // picked programme's own is chosen in scopedByDate below.
      const map: Record<string, Json[]> = {};
      for (const m of [...(a.mocks || []), ...(b.mocks || [])]) {
        const list = map[m.date] || (map[m.date] = []);
        list.push(m);
      }
      setByDate(map);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [month]);
  useEffect(() => { load(); }, [load, refreshKey]); // a refresh must not close an open panel

  const { y, m, days, firstWeekday } = useMemo(() => monthRange(month), [month]);
  const monthLabel = useMemo(() => {
    const [yy, mm] = month.split('-').map(Number);
    return new Date(Date.UTC(yy, mm - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }, [month]);
  const monthCells: Array<{ date: string | null }> = useMemo(() => {
    const arr: Array<{ date: string | null }> = Array.from({ length: firstWeekday }, () => ({ date: null }));
    for (let d = 1; d <= days; d += 1) arr.push({ date: `${month}-${pad(d)}` });
    return arr;
  }, [month, days, firstWeekday]);
  const today = todayStr();
  // Batch 403: the calendar (and everything that reads it) lists only the
  // picked programme's mocks.
  const scopedByDate = useMemo(() => {
    const out: Record<string, Json> = {};
    for (const [d, list] of Object.entries(byDate)) {
      const mk = (list as Json[]).find((m) => examKeyOf((m as any)?.examType) === examPick);
      if (mk) out[d] = mk;
    }
    return out;
  }, [byDate, examPick]);

  // Batch 957: the calendar reads the automation the way the students'
  // calendar now does: the cycle windows on top, and every cycle day
  // carrying the subjects that day writes, whether or not the sweep has
  // written the day's record yet. Records the sweep finished before the
  // subject stamping landed carry no subjects and stay that way, so the
  // grid answers for them instead; nothing here writes.
  const [auto, setAuto] = useState<Json | null>(null);
  useEffect(() => {
    let dead = false;
    api('/api/tos/mocks/automation').then((r: any) => { if (!dead && r?.ok) setAuto(r as Json); }).catch(() => {});
    return () => { dead = true; };
  }, []);
  const ridesCycle = /^(waec|neco)$/i.test(String(examPick || ''));
  // Batch 971: JAMB rides a weekly cycle (Monday to Saturday; Sunday
  // rests), so the console's JAMB view speaks in weeks instead of days.
  const pickedIsJamb = /^jamb$/i.test(String(examPick || ''));
  const jambWeek = useMemo(() => (pickedIsJamb ? jambWeekForDate(today) : null), [pickedIsJamb, today]);

  const cycleWins = useMemo(() => {
    if (!ridesCycle || !auto) return [] as Array<{ startMonday: string; lastDay: string; restDates: string[] }>;
    const wins: Array<{ startMonday: string; lastDay: string; restDates: string[] }> = [];
    for (const g of [auto.grid, auto.nextGrid] as Json[]) {
      const start = String((g as any)?.startMonday || '');
      if (!start || !Array.isArray((g as any)?.days)) continue;
      wins.push({
        startMonday: start,
        lastDay: addDaysYmd(start, 13),
        restDates: ((g as any).days as Json[]).filter((d: any) => d?.rest === true).map((d: any) => String(d.date)),
      });
    }
    return wins;
  }, [auto, ridesCycle]);
  // Batch 961: the admin calendar is a full month again, every month,
  // 1 to 28/30/31 with its leading blanks, exactly as the user ruled
  // ("I want the full calendar for every month... I don't want you
  // cutting the calendar at all"). The cycle's days sit inside it
  // carrying their mocks, rest marks and past-day detail; the rest of
  // the month stays empty and quiet. Month arrows are back for every
  // programme.
  const cycleDays = useMemo(() => {
    if (cycleWins.length < 1) return null;
    const out: string[] = [];
    for (let i = 0; i < 14; i += 1) out.push(addDaysYmd(cycleWins[0].startMonday, i));
    return out;
  }, [cycleWins]);
  const cells: Array<{ date: string | null }> = monthCells;
  const cycleSet = useMemo(() => new Set(cycleDays ?? []), [cycleDays]);
  // Batch 971: hoisted above the cycle memos so the week lines can share it.
  const dayShort = (ymd: string) => {
    const dt = new Date(`${ymd}T12:00:00Z`);
    return `${dt.toLocaleDateString('en-GB', { weekday: 'short' })} ${Number(ymd.slice(8))} ${dt.toLocaleDateString('en-GB', { month: 'short' })}`;
  };
  const cycleLines = useMemo(() => {
    const lines = cycleWins.map((c) => {
      if (c.startMonday <= today && c.lastDay >= today) return `This cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`;
      if (c.startMonday > today) return `Next cycle · starts ${dayShort(c.startMonday)}`;
      return `Cycle · ${dayShort(c.startMonday)} to ${dayShort(c.lastDay)}`;
    });
    return Array.from(new Set(lines));
  }, [cycleWins, today]);
  const calLines = useMemo(() => {
    if (ridesCycle) return cycleLines;
    if (jambWeek && jambWeek.weekStart) {
      const nextMonday = addDaysYmd(jambWeek.weekLast, 2);
      const lines = today > jambWeek.weekLast
        ? [`Next week · starts ${dayShort(nextMonday)}`]
        : [`This week · ${dayShort(jambWeek.weekStart)} to ${dayShort(jambWeek.weekEnd)}`,
           `Next week · starts ${dayShort(nextMonday)}`];
      return Array.from(new Set(lines));
    }
    return [];
  }, [ridesCycle, cycleLines, jambWeek, today]);
  const gridDayFor = useCallback((date: string): Json | null => {
    if (!ridesCycle || !auto) return null;
    for (const g of [auto.grid, auto.nextGrid] as Json[]) {
      const list = Array.isArray((g as any)?.days) ? (g as any).days as Json[] : [];
      const hit = list.find((d: any) => String(d?.date || '') === date);
      if (hit) return hit as Json;
    }
    return null;
  }, [auto, ridesCycle]);
  const subjectsForDay = useCallback((date: string, mk: Json | null): string[] => {
    const names: string[] = [];
    for (const s of (Array.isArray(mk?.subjects) ? mk!.subjects : []) as Json[]) {
      const n = String((s as any)?.subject || '').trim();
      if (n && !names.includes(n)) names.push(n);
    }
    if (names.length) return names;
    if (mk && !(mk.automated === true || String(mk.questionSource || '') === 'automation')) return [];
    const gd = gridDayFor(date) as any;
    if (!gd || gd.rest === true) return [];
    const out: string[] = [];
    for (const s of (Array.isArray(gd.subjects) ? gd.subjects : []) as Json[]) {
      const n = String(s?.name || '').trim();
      if (n && !out.includes(n)) out.push(n);
    }
    return out;
  }, [gridDayFor]);

  const createOn = async (date: string) => {
    if (!examPick) {
      setExamNotice('Choose an exam first: every mock is built for one exam.');
      setSubTab('calendar');
      return;
    }
    setExamNotice('');
    setPanel({ mode: 'create', date });
    setCreateError('');
  };

  useEffect(() => {
    if (openCreateSignal && openCreateSignal !== mocksCreateHandled) {
      mocksCreateHandled = openCreateSignal;
      setSubTab('calendar');
      createOn(todayStr());
    }
  }, [openCreateSignal]);

  // MB2: the Overview and Mock papers screens can send the admin here with
  // the create form already open. The signal is compared against a
  // module-level marker, because the component mounts fresh when the tab
  // switches, after the signal has already been bumped.

  // Batch 403: programme first. With no programme picked this tab shows the
  // picker alone; every sub-tab below is scoped to the picked programme.
  if (!examPick) {
    return (
      <div className="space-y-5">
        <Card title="Choose an exam programme">
          <p className="text-xs text-slate-400 mb-3">Everything on this tab follows the picked programme: its calendar, leaderboard and settings.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {exams.map((e) => (
              <button key={e.id} type="button" onClick={() => setExamPick(examKeyOf(e.name))}
                className="text-left p-4 rounded-xl border border-white/10 bg-slate-950/40 hover:border-orange-500/40 transition-colors">
                <p className="text-sm font-black text-white">{e.name}</p>
                <p className="text-xs text-slate-400 mt-0.5">{qTypeLabelOf(e.questionType)}</p>
              </button>
            ))}
            {exams.length === 0 && <p className="text-xs text-slate-500">Loading exams…</p>}
          </div>
        </Card>

      </div>
    );
  }

  const MOCK_SUBS = [
    { id: 'calendar', label: 'Calendar' },
    { id: 'leaderboard', label: 'Leaderboard' },
    { id: 'settings', label: 'Settings' },
    { id: 'automation', label: 'Automation' },
  ] as const;

  const chipIdle = 'px-4 py-2.5 rounded-xl text-sm font-bold border transition-colors text-slate-300 border-white/10 hover:border-white/25 bg-slate-950/40';
  const chipActive = 'px-4 py-2.5 rounded-xl text-sm font-bold border transition-colors bg-orange-500/15 text-orange-300 border-orange-500/40';

  return (
    <div className="space-y-5">
      {/* Batch 60: exam picker first. A mock is always built for one exam,
          and the form stays closed until that exam is chosen here. */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 mr-1">Exam</span>
        {exams.map((e) => (
          <button key={e.id} type="button" onClick={() => { setExamPick(examKeyOf(e.name)); setExamNotice(''); }}
            title={`${e.name}: ${qTypeLabelOf(e.questionType)}`}
            className={examPick === examKeyOf(e.name) ? chipActive : chipIdle}>
            {e.name}
          </button>
        ))}
        {exams.length === 0 && <span className="text-xs text-slate-500">Loading exams…</span>}
      </div>
      <p className={`text-xs ${examNotice ? 'text-amber-300' : 'text-slate-500'}`}>
        {examNotice
          ? examNotice
          : examPick
            ? `${EXAM_LABELS[examPick] || examPick}: ${qTypeLabelOf(examQTypeOf(examPick))}. Pick the exam before setting a mock up; its subjects and question types follow it.`
            : 'Everything below follows the picked programme: its calendar, leaderboard and settings.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => createOn(todayStr())} className={btnPrimary} disabled={!examPick} title={examPick ? 'New mock' : 'Choose an exam first'}>
          <Plus className="w-4 h-4" /> New mock
        </button>
      </div>
      {!scopedByDate[today] && !(pickedIsJamb && weekdayOfYmd(today) === 'Sunday') && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
          <p className="text-xs text-amber-100 flex-1 min-w-[200px]">No mock scheduled for today. Students will see &quot;no mock today&quot;.</p>
          <button onClick={() => createOn(today)}
            className="text-xs font-black px-3 py-2 rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 min-h-[36px]">
            Create it
          </button>
        </div>
      )}
      {/* Batch 971: JAMB's Sunday is a rest day; the banner reads rest,
          not an alarm. */}
      {!scopedByDate[today] && pickedIsJamb && weekdayOfYmd(today) === 'Sunday' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
          <p className="text-xs text-slate-300">Sunday is a rest day for JAMB: no mock is fixed, and students see no mock today.</p>
        </div>
      )}
      <div className="flex gap-1.5 overflow-x-auto pb-0.5">
        {MOCK_SUBS.map((s) => (
          <button key={s.id} onClick={() => setSubTab(s.id)} className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-bold border transition-all whitespace-nowrap ${subTab === s.id ? 'bg-orange-500/15 text-orange-300 border-orange-500/30' : 'text-slate-400 border-white/10 hover:text-white'}`}>{s.label}</button>
        ))}
      </div>
      {subTab === 'calendar' && (
    <div className="grid lg:grid-cols-[1fr_380px] gap-5 items-start">
      <Card>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-1">
            <button onClick={() => setMonth(shiftMonth(month, -1))} className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/5" aria-label="Previous month"><ChevronLeft className="w-4 h-4" /></button>
            <button onClick={() => setMonth(shiftMonth(month, 1))} className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/5" aria-label="Next month"><ChevronRight className="w-4 h-4" /></button>
            <p className="text-sm font-black text-white ml-2">{monthLabel}</p>
          </div>
          <button onClick={load} disabled={loading} className={btnGhost}>{loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Refresh</button>
        </div>
        {calLines.length > 0 && (
          <div className="mb-2.5 space-y-0.5">
            {calLines.map((t) => (
              <p key={t} className="text-[11px] font-bold text-slate-400">{t}</p>
            ))}
          </div>
        )}
        {error && <p className="text-rose-300 text-sm mb-3">{error}</p>}
        <div className="grid grid-cols-7 gap-1.5">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <p key={d} className="text-[10px] font-bold uppercase tracking-wider text-slate-500 text-center py-1">{d}</p>
          ))}
          {cells.map((c, i) => (
            <div key={i} className="min-h-[64px]">
              {c.date && (() => {
                const mkRaw = scopedByDate[c.date];
                // Batch 972: a cancelled or void stray is not a mock the day
                // runs; it must not light a quiet day, and on a rest day the
                // cell reads Rest instead of Cancelled.
                const deadMk = !!mkRaw && ['cancelled', 'void'].includes(String(mkRaw.status));
                const mk = deadMk ? null : mkRaw;
                const day = Number(c.date.slice(8));
                // Batch 971: JAMB rides a weekly cycle. The days beyond
                // the running week's Sunday stay quiet (no tap, no hover)
                // until the next Monday begins, the same rule the
                // WAEC/NECO cycle keeps for its two weeks.
                const jambCut = pickedIsJamb && jambWeek && jambWeek.weekEnd ? jambWeek.weekEnd : '';
                const inCycle = !ridesCycle || cycleWins.length < 1 || cycleSet.has(String(c.date)) || Boolean(mk);
                const visible = ridesCycle ? inCycle : !jambCut || String(c.date) <= jambCut;
                if (!visible) {
                  return (
                    <div className="w-full h-full min-h-[64px] rounded-xl border border-white/5 bg-white/[0.01] p-1.5">
                      <span className="text-[11px] font-bold text-slate-600">{day}</span>
                    </div>
                  );
                }
                return (
                  <button
                    onClick={() => {
                      const d = String(c.date);
                      // Batch 958: a past day never opens the set-up form. A
                      // filled past day opens its own details; an empty past
                      // day says what that day was.
                      if (mk) { setPanel({ mode: 'detail', id: mk.id }); return; }
                      if (d < today) { setPanel({ mode: 'pastday', date: d }); return; }
                      createOn(d);
                    }}
                    className={`w-full h-full min-h-[64px] rounded-xl border p-1.5 text-left transition-colors ${mk ? `${STATUS_STYLES[mk.status]} hover:brightness-125` : 'border-white/5 hover:border-orange-500/40 bg-white/[0.02]'} ${panel?.mode === 'create' && panel.date === c.date ? 'ring-2 ring-orange-400' : c.date === today ? 'ring-1 ring-orange-500/50' : ''}`}
                  >
                    <span className={`text-[11px] font-bold ${mk ? 'text-white' : 'text-slate-500'}`}>{day}</span>
                    {mk && <span className="block text-[9px] font-bold uppercase tracking-wider mt-0.5 truncate">{STATUS_LABELS[mk.status] || mk.status}</span>}
                    {mk && <span className="block text-[9px] font-bold text-slate-400 mt-0.5 truncate">{EXAM_LABELS[mk.examType] || mk.examType}</span>}
                    {(() => {
                      const subs = subjectsForDay(String(c.date), mk || null);
                      if (subs.length > 0) {
                        return (
                          <span className="block text-[9px] font-semibold text-slate-300/80 mt-0.5 truncate" title={subs.join(', ')}>
                            {subs.slice(0, 2).join(', ')}{subs.length > 2 ? ` +${subs.length - 2}` : ''}
                          </span>
                        );
                      }
                      const gd = gridDayFor(String(c.date)) as any;
                      if (!mk && gd && gd.rest === true) {
                        return <span className="block text-[9px] font-bold text-slate-500 mt-0.5">Rest</span>;
                      }
                      // Batch 971: JAMB's Sunday is a rest day; the console
                      // says so on every coming Sunday without a mock.
                      if (!mk && pickedIsJamb && String(c.date) >= today && weekdayOfYmd(String(c.date)) === 'Sunday') {
                        return <span className="block text-[9px] font-bold text-slate-500 mt-0.5">Rest</span>;
                      }
                      return null;
                    })()}
                  </button>
                );
              })()}
            </div>
          ))}
        </div>
        <p className="text-xs text-slate-500 mt-3">{ridesCycle && cycleWins.length > 0 ? "The month always shows in full. Only the cycle's days carry mocks: tap one to open it, a free cycle day still ahead can start a new mock (it can run across several days), and past days show what ran. Two mocks may never overlap on a day." : 'Tap a day to open it. A free day still ahead can start a new mock (it can run across several days); past days show what ran. Two mocks may never overlap on a day.'}</p>
      </Card>

      <UpcomingMocks
        byDate={scopedByDate}
        subjectsFor={subjectsForDay}
        isRest={(d) => { const gd = gridDayFor(d) as any; if (gd && gd.rest === true) return true; return pickedIsJamb && d >= today && weekdayOfYmd(d) === 'Sunday'; }}
        cycleEnd={ridesCycle && cycleWins.length > 0 ? cycleWins[0].lastDay : (pickedIsJamb && jambWeek ? jambWeek.weekEnd : null)}
        cycleNoun={pickedIsJamb ? 'week' : 'cycle'}
        onPick={(date, mk) => (mk ? setPanel({ mode: 'detail', id: mk.id }) : createOn(date))}
      />
    </div>
      )}
      {panel && (
        <div className="fixed inset-0 z-50 bg-slate-950 lg:bg-slate-950/80 lg:flex lg:justify-end" onClick={() => { if (!creating) setPanel(null); }}>
          <div ref={drawerRef} className="w-full lg:max-w-[480px] h-full bg-slate-950 border-l border-slate-800 overflow-y-auto p-5 lg:p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-lg font-black text-white">{panel.mode === 'create' ? `New mock · ${panel.date}` : panel.mode === 'pastday' ? 'Past day' : 'Mock'}</p>
              <button onClick={() => setPanel(null)} aria-label="Close panel" className="p-2 rounded-lg text-slate-400 hover:text-white min-h-[44px] min-w-[44px]"><X className="w-5 h-5" /></button>
            </div>
            {panel.mode === 'create' && (
              <>
                <MockForm
                  showDate
                  exams={exams}
                  initial={{ ...emptyForm(examPick || 'jamb'), date: panel.date }}
                  busy={creating}
                  onSubmit={async (payload) => {
                    setCreating(true); setCreateError('');
                    try {
                      const r = await api('/api/tos/mocks', { method: 'POST', body: { ...payload, date: payload.date || panel.date } });
                      setPanel({ mode: 'detail', id: r.id });
                      await load();
                    } catch (e: any) { setCreateError(e.message); }
                    finally { setCreating(false); }
                  }}
                />
                {createError && <p className="text-rose-300 text-sm mt-3">{createError}</p>}
              </>
            )}
            {panel.mode === 'detail' && (
              <MockDetail mockId={panel.id} onChanged={load} onClose={() => setPanel(null)} />
            )}
            {panel.mode === 'pastday' && (() => {
              // Batch 958: a past day's own details, never the set-up form.
              const gd = gridDayFor(String(panel.date)) as any;
              const rest = Boolean(gd && gd.rest === true);
              const label = new Date(`${panel.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
              return (
                <div className="space-y-2">
                  <p className="text-sm font-black text-white">{label}</p>
                  <p className="text-xs text-slate-400">{rest ? 'This was a rest day. No mock was scheduled.' : 'No mock ran on this day.'}</p>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      {subTab === 'leaderboard' && (
        <Card title="Leaderboard">
          <LeaderboardPanel examKey={examPick} />
        </Card>
      )}
      {subTab === 'settings' && (
        <Card title="Mock settings">
          <SettingsPanel examKey={examPick} />
        </Card>
      )}

      {subTab === 'automation' && (
        <Card title="Mock automation">
          <AutomationPanel />
        </Card>
      )}

    </div>
  );
};

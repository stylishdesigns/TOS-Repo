import React, { useCallback, useEffect, useState } from 'react';
import {
  GraduationCap, Plus, Trash2, X, Check, Loader2, BookOpen, RefreshCw, Sparkles, Type,
} from 'lucide-react';
import { api, Card, inputCls } from './tosShared';
import type { TosExamType } from '../../types';
import { enablePush, pushPermission, type PushState } from '../student-portal/push';
import { SUBJECT_DEPARTMENTS, normalizeExamSubjects, defaultSubjectsForExam, mergeDefaultSubjects, subjectDepartments, subjectTagLabel, type ExamSubject, type SubjectDepartment } from '../../lib/examSubjects';

// Batch 301: shared tag toggle for the registry editor. General is the
// open-to-everyone tag and carries no department with it; a department tag
// drops General; the list never empties.
const toggleDeptTag = (tags: string[], tag: string): string[] => {
  if (tags.includes(tag)) {
    const rest = tags.filter((t) => t !== tag);
    return rest.length ? rest : [tag];
  }
  if (tag === 'General') return ['General'];
  return [...tags.filter((t) => t !== 'General'), tag];
};
import { collapseWaecNecoChips } from '../../lib/examRegistryClient';

/** Batch 64: a custom exam a facility typed on the signup form, waiting for
 *  the TOS admin to approve it into the registry or discard it. */
interface ExamRequest {
  id: string;
  examName: string;
  centreName?: string;
  requestedBy?: string;
  requestedAt?: string;
  status?: string;
}

/** Batch 136: one exam's auto-fill plan: the default subjects to append and
 * exactly what a confirm will write. */
interface FillItem {
  id: string;
  name: string;
  merged: ExamSubject[];
  added: ExamSubject[];
  kept: number;
}

/**
 * Batch 134: the exam registry moved out of Resources into the TOS
 * admin console's Settings tab, where it is easy to find. One card holds the
 * whole registry: the examinations learning resources and question banks are
 * built for (JAMB, WAEC, NECO, IJMB, JUPEB out of the box), the per-exam
 * subject caps, the batch 133 subject list editor (add, rename, re-department
 * or remove the subjects a facility picks from for each exam), and the custom
 * exam requests facilities typed on signup. Everything talks to the same
 * /api/tos/exam-types and /api/tos/exam-requests routes the registry panel
 * always did; only the home moved.
 */
const TosExamRegistry: React.FC = () => {
  const [exams, setExams] = useState<TosExamType[]>([]);
  const [loading, setLoading] = useState(true);
  const [examName, setExamName] = useState('');
  const [examBusy, setExamBusy] = useState(false);
  const [examErr, setExamErr] = useState('');
  const [examConfirmId, setExamConfirmId] = useState('');
  // BATCH 114: per-exam subject caps. The TOS admin sets the minimum and
  // maximum number of subjects a student may pick for each exam; 0 means no
  // cap. Saved straight to the exam-types registry on blur.
  const [capDrafts, setCapDrafts] = useState<Record<string, { min: string; max: string }>>({});
  const [capBusy, setCapBusy] = useState('');
  const [capSaved, setCapSaved] = useState('');
  // BATCH 133: the registry's centralised per-exam subject list editor.
  const [subjOpen, setSubjOpen] = useState('');
  const [subjDrafts, setSubjDrafts] = useState<Record<string, ExamSubject[]>>({});
  const [subjName, setSubjName] = useState('');
  const [subjDepts, setSubjDepts] = useState<SubjectDepartment[]>(['General']);
  const [subjBusy, setSubjBusy] = useState('');
  const [subjSaved, setSubjSaved] = useState('');
  // Batch 246: the subject-department fix. The registry tags every subject
  // with its department; a wrong tag locks students out of the subject.
  // Scan reads and reports; Apply writes.
  const [deptFixSubject, setDeptFixSubject] = useState('MATHEMATICS');
  const [deptFixDept, setDeptFixDept] = useState('General');
  const [deptFixScan, setDeptFixScan] = useState<any>(null);
  const [deptFixBusy, setDeptFixBusy] = useState(false);
  const [deptFixErr, setDeptFixErr] = useState('');
  const runDeptFix = async (mode: 'dry_run' | 'execute') => {
    setDeptFixBusy(true);
    setDeptFixErr('');
    try {
      const d: any = await api('/api/tos/exam-types/fix-subject-department', { method: 'POST', body: { mode, subject: deptFixSubject, department: deptFixDept } });
      setDeptFixScan(d);
      if (mode === 'execute') load();
    } catch (e: any) {
      setDeptFixErr(String(e?.message || 'The scan failed.'));
    } finally {
      setDeptFixBusy(false);
    }
  };
  // Batch 213: subject-casing normaliser. Uppercase is enforced on every
  // save now; this pass fixes what older saves stored and merges the
  // lowercase subjects students already picked into their uppercase
  // counterpart. Scan reads and reports; Apply writes.
  const [casingScan, setCasingScan] = useState<any>(null);
  const [casingBusy, setCasingBusy] = useState(false);
  const [casingErr, setCasingErr] = useState('');
  const runCasing = async (mode: 'dry_run' | 'execute') => {
    setCasingBusy(true);
    setCasingErr('');
    try {
      const d: any = await api('/api/tos/subjects/normalize-casing', { method: 'POST', body: { mode } });
      setCasingScan(d);
      if (mode === 'execute') load();
    } catch (e: any) {
      setCasingErr(String(e?.message || 'The scan failed.'));
    } finally {
      setCasingBusy(false);
    }
  };
  // Batch 64: custom exams facilities typed on signup, waiting for review.
  const [pendingReqs, setPendingReqs] = useState<ExamRequest[]>([]);
  const [reqBusy, setReqBusy] = useState('');
  const [reqMsg, setReqMsg] = useState('');
  const [pushOn, setPushOn] = useState<PushState>(() => pushPermission());
  // Batch 136: auto-fill the registry's subject lists from TOS's default
  // subject list for each launch programme. Dry-run first: the preview lists
  // exactly what would be added and nothing is written until the admin
  // confirms it.
  const [fillOpen, setFillOpen] = useState(false);
  const [fillBusy, setFillBusy] = useState(false);
  // Batch 145: the every-subject drawer and the registered-subject marks.
  const [allOpen, setAllOpen] = useState(false);
  const [allExamId, setAllExamId] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setExamErr('');
    Promise.all([
      api('/api/tos/exam-types'),
      api('/api/tos/exam-requests').catch(() => null),
    ])
      .then(([e, r]: any[]) => {
        if (e && Array.isArray(e?.exams)) setExams(e.exams);
        const rs = Array.isArray(r?.requests) ? r.requests : [];
        setPendingReqs(rs.filter((x: any) => x?.status === 'pending'));
      })
      .catch((e: any) => setExamErr(e?.message || 'Loading the exam registry failed.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  // Batch 136: the auto-fill plan, derived from the live registry: one entry
  // per exam with a known default list and at least one subject missing.
  const fillPlan = React.useMemo<FillItem[]>(() => exams
    .map((ex) => {
      const defaults = defaultSubjectsForExam(ex.id, ex.name);
      if (!defaults.length) return null;
      const { merged, added, kept } = mergeDefaultSubjects(ex.subjects, defaults);
      return added.length ? { id: ex.id, name: ex.name, merged, added, kept } : null;
    })
    .filter((x): x is FillItem => Boolean(x)), [exams]);

  // Batch 145: the set of subject names already registered anywhere in the
  // registry, matched by name across every exam's list. Mathematics picked
  // for JAMB is the same Mathematics for WAEC and NECO, so each list shows
  // the same permanent check mark and Added tag. Use of English is a
  // different NAME from English Language, so the two never share a mark:
  // that distinction is exactly why the batch-143 rename exists.
  const registeredNames = React.useMemo(() => {
    const set = new Set<string>();
    exams.forEach((ex) => (Array.isArray(ex.subjects) ? (ex.subjects as ExamSubject[]) : []).forEach((s) => {
      const key = String(s?.name || '').trim().toUpperCase();
      if (key) set.add(key);
    }));
    return set;
  }, [exams]);

  const isRegistered = (name: string) => registeredNames.has(String(name || '').trim().toUpperCase());

  const addExam = async () => {
    setExamErr('');
    const name = examName.trim();
    if (!name) { setExamErr('Type the exam name to register.'); return; }
    setExamBusy(true);
    try {
      const d: any = await api('/api/tos/exam-types', { method: 'POST', body: { name } });
      if (d?.exam) setExams((list) => [...list, d.exam].sort((a, b) => String(a.name).localeCompare(String(b.name))));
      setExamName('');
    } catch (e: any) {
      setExamErr(e?.message || 'Registering the exam failed.');
    } finally {
      setExamBusy(false);
    }
  };

  // Batch 306: the combined card's saves PATCHed the bare ids waec and neco,
  // which are not the registry docs' real ids (those carry the exam- prefix),
  // so every combined-card save died with 404 "That exam is not registered."
  // while JAMB's own save worked. Resolve the two docs' real ids from the
  // loaded list, by normalised id or name, and fall back to the card's own id.
  const targetsForExam = (ex: TosExamType): string[] => {
    if (String(ex.name).toUpperCase() !== 'WAEC & NECO') return [ex.id];
    const ids = exams
      .filter((x) => ['waec', 'neco'].includes(String(x.id || '').toLowerCase().replace(/^exam-/, '')) || ['WAEC', 'NECO'].includes(String(x.name || '').toUpperCase()))
      .map((x) => String(x.id || ''))
      .filter(Boolean);
    return ids.length ? Array.from(new Set(ids)) : [ex.id];
  };

  // BATCH 114: save the subject caps for one exam.
  const saveCaps = async (ex: TosExamType) => {
    if (!capDrafts[ex.id]) return;
    const min = Math.max(0, Math.min(30, Math.floor(Number(capDrafts[ex.id].min) || 0)));
    const max = Math.max(0, Math.min(30, Math.floor(Number(capDrafts[ex.id].max) || 0)));
    if (min === Number(ex.minSubjects || 0) && max === Number(ex.maxSubjects || 0)) return;
    if (min > 0 && max > 0 && min > max) {
      setExamErr('The minimum cannot exceed the maximum.');
      return;
    }
    setCapBusy(ex.id);
    try {
      // Batch 249: the combined card keeps both docs' caps in step.
      // Batch 306: targets resolve to the docs' real ids (see targetsForExam).
      const targets = targetsForExam(ex);
      for (const target of targets) {
        const d: any = await api(`/api/tos/exam-types/${encodeURIComponent(target)}`, { method: 'PATCH', body: { minSubjects: min, maxSubjects: max } });
        if (d?.exam) setExams((list) => list.map((x) => (x.id === target ? { ...x, ...(d.exam as TosExamType) } : x)));
      }
      setCapSaved(ex.id);
      window.setTimeout(() => setCapSaved(''), 1500);
    } catch (e: any) {
      setExamErr(e?.message || 'Saving the subject caps failed.');
    } finally {
      setCapBusy('');
    }
  };

  const capOfExam = (ex: TosExamType, key: 'min' | 'max') =>
    capDrafts[ex.id]?.[key] ?? String((key === 'min' ? ex.minSubjects : ex.maxSubjects) || 0);

  // BATCH 133: edit the registry's centralised subject list for one exam.
  // The draft lives per exam so switching between exams never loses work;
  // Save replaces the stored list wholesale.
  const draftOf = (ex: TosExamType): ExamSubject[] =>
    subjDrafts[ex.id] ?? (Array.isArray(ex.subjects) ? (ex.subjects as ExamSubject[]) : []);

  const openSubjects = (ex: TosExamType) => {
    setSubjOpen((cur) => (cur === ex.id ? '' : ex.id));
    setSubjName('');
    setSubjDepts(['General']);
    setExamErr('');
  };

  const draftAdd = (ex: TosExamType) => {
    const name = subjName.trim().slice(0, 60);
    if (!name) return;
    setSubjDrafts((d) => ({ ...d, [ex.id]: normalizeExamSubjects([...draftOf(ex), { name, department: subjDepts[0], departments: [...subjDepts] }]) }));
    setSubjName('');
  };

  const draftRename = (ex: TosExamType, idx: number, name: string) => {
    setSubjDrafts((d) => ({ ...d, [ex.id]: draftOf(ex).map((s, i) => (i === idx ? { ...s, name: name.slice(0, 60) } : s)) }));
  };

  // Batch 301: tags toggle instead of a single department pick.
  const draftToggleTag = (ex: TosExamType, idx: number, tag: string) => {
    setSubjDrafts((d) => ({
      ...d,
      [ex.id]: draftOf(ex).map((s, i) => {
        if (i !== idx) return s;
        const next = toggleDeptTag(subjectDepartments(s), tag) as SubjectDepartment[];
        return { ...s, departments: next, department: (next.includes(s.department) ? s.department : next[0]) as ExamSubject['department'] };
      }),
    }));
  };

  // Batch 307: pin a subject compulsory for this exam. A pinned subject is
  // auto-checked and locked in every student subject picker (self sign-up,
  // admin enrolment, academic settings), whatever department they choose.
  const draftToggleCompulsory = (ex: TosExamType, idx: number) => {
    setSubjDrafts((d) => ({ ...d, [ex.id]: draftOf(ex).map((s, i) => (i === idx ? { ...s, compulsory: !s.compulsory } : s)) }));
  };

  const draftRemove = (ex: TosExamType, idx: number) => {
    setSubjDrafts((d) => ({ ...d, [ex.id]: draftOf(ex).filter((_, i) => i !== idx) }));
  };

  const saveSubjects = async (ex: TosExamType) => {
    setExamErr('');
    setSubjBusy(ex.id);
    try {
      const subjects = normalizeExamSubjects(draftOf(ex));
      // Batch 249: the combined WAEC & NECO card writes both registry docs.
      // Batch 306: targets resolve to the docs' real ids (see targetsForExam).
      const targets = targetsForExam(ex);
      for (const target of targets) {
        const d: any = await api(`/api/tos/exam-types/${encodeURIComponent(target)}`, { method: 'PATCH', body: { subjects } });
        if (d?.exam) setExams((list) => list.map((x) => (x.id === target ? { ...x, ...(d.exam as TosExamType) } : x)));
      }
      setSubjDrafts((dd) => ({ ...dd, [ex.id]: subjects }));
      setSubjSaved(ex.id);
      window.setTimeout(() => setSubjSaved(''), 1500);
    } catch (e: any) {
      setExamErr(e?.message || 'Saving the subject list failed.');
    } finally {
      setSubjBusy('');
    }
  };

  // Batch 136: write the auto-fill plan. The PATCHes run one exam at a time
  // so a failure mid-way leaves the exams already done filled.
  const applyFill = async () => {
    setExamErr('');
    setFillBusy(true);
    try {
      const done: TosExamType[] = [];
      for (const item of fillPlan) {
        const d: any = await api(`/api/tos/exam-types/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: { subjects: item.merged } });
        if (d?.exam) done.push(d.exam as TosExamType);
      }
      setExams((list) => list.map((x) => {
        const hit = done.find((r) => r.id === x.id);
        return hit ? { ...x, ...hit } : x;
      }));
      // Any open editor draft for a filled exam would now be stale: drop it.
      setSubjDrafts((dd) => {
        const n = { ...dd };
        for (const r of done) delete n[r.id];
        return n;
      });
      setFillOpen(false);
    } catch (e: any) {
      setExamErr(e?.message || 'Auto-filling the subject lists failed.');
    } finally {
      setFillBusy(false);
    }
  };

  const removeExam = async (exam: TosExamType) => {
    setExamErr('');
    setExamBusy(true);
    try {
      await api(`/api/tos/exam-types/${exam.id}`, { method: 'DELETE' });
      setExams((list) => list.filter((x) => x.id !== exam.id));
      setExamConfirmId('');
    } catch (e: any) {
      setExamErr(e?.message || 'Removing the exam failed.');
    } finally {
      setExamBusy(false);
    }
  };

  // Batch 64: review a custom exam request. Approve registers the exam in
  // the shared registry (server adds it with the both question forms);
  // discard closes the request without touching the registry.
  const decide = async (rq: ExamRequest, decision: 'approve' | 'discard') => {
    setReqBusy(rq.id);
    setExamErr('');
    try {
      const d: any = await api(`/api/tos/exam-requests/${encodeURIComponent(rq.id)}/decide`, { method: 'POST', body: { decision } });
      setPendingReqs((list) => list.filter((x) => x.id !== rq.id));
      if (decision === 'approve') {
        if (d?.exam) setExams((list) => [...list, d.exam as TosExamType].sort((a, b) => String(a.name).localeCompare(String(b.name))));
        setReqMsg(`Approved: ${d?.exam?.name || rq.examName} is now in the registry.`);
      } else {
        setReqMsg(`Discarded the ${rq.examName} request.`);
      }
    } catch (e: any) {
      setExamErr(e?.message || 'Could not record that decision.');
    } finally {
      setReqBusy('');
    }
  };

  // Batch 64: turn on push notifications for the console, so new custom exam
  // requests (and anything else TOS sends) reach the admin's device.
  const enableConsolePush = async () => {
    const st = await enablePush();
    setPushOn(st);
    setReqMsg(
      st === 'granted' ? 'Push notifications are on for this device.'
      : st === 'denied' ? 'Notifications are blocked for this site in this browser.'
      : st === 'unsupported' ? 'This browser does not support push notifications.'
      : 'Could not turn push on. Try again.',
    );
  };

  return (
    <>
    <Card title="Registered exams">
      {/* The exam registry card: register the examinations learning resources
          and question banks are built for, set each exam's subject caps and
          its centralised subject list editor, and review custom exam
          requests. */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] text-slate-400 leading-relaxed">
            The examinations every facility's programmes, questions and learning resources hang off. Set how many subjects a student may pick per exam, and maintain each exam's subject list that facilities pick from.
          </p>
          <button
            onClick={load}
            title="Refresh the exam registry"
            className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            onClick={() => { setAllOpen(true); setAllExamId((cur) => cur || (exams[0]?.id || '')); }}
            title="See every registered subject, exam by exam"
            className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10"
          >
            <BookOpen className="w-3.5 h-3.5" /> All subjects
          </button>
          {fillPlan.length > 0 && (
            <button
              onClick={() => setFillOpen(true)}
              title="Fill each exam's subject list with the popular subjects TOS ships for that programme"
              className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-orange-600 text-[11px] font-bold text-white hover:bg-orange-500"
            >
              <Sparkles className="w-3.5 h-3.5" /> Auto-fill subject lists ({fillPlan.length})
            </button>
          )}
        </div>
        {/* Batch 213: subject casing normaliser. One-time data pass; the
            save path uppercases from now on. */}
        <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-orange-300 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5" /> Subject casing
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => runCasing('dry_run')}
                disabled={casingBusy}
                className="h-7 px-3 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-50"
              >
                {casingBusy ? 'Working...' : 'Scan'}
              </button>
              {casingScan && casingScan.mode === 'dry_run' && (casingScan.registry.examsChanged > 0 || casingScan.students.updated > 0) && (
                <button
                  onClick={() => runCasing('execute')}
                  disabled={casingBusy}
                  className="h-7 px-3 rounded-lg bg-orange-600 text-[11px] font-bold text-white hover:bg-orange-500 disabled:opacity-50"
                >
                  Apply fixes
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Subject names store uppercase. This pass uppercases the registry lists saved before that and merges the lowercase subjects students already picked into their uppercase counterpart. Scan first, then apply.
          </p>
          {casingErr && <p className="text-[11px] font-bold text-rose-400">{casingErr}</p>}
          {casingScan && !casingErr && (
            <div className="text-[11px] text-slate-300 space-y-1">
              <p>
                Registry: {casingScan.registry.namesChanged} name{casingScan.registry.namesChanged === 1 ? '' : 's'} to uppercase across {casingScan.registry.examsChanged} exam list{casingScan.registry.examsChanged === 1 ? '' : 's'}{casingScan.registry.duplicatesMerged > 0 ? `, ${casingScan.registry.duplicatesMerged} duplicate${casingScan.registry.duplicatesMerged === 1 ? '' : 's'} merged` : ''}.
              </p>
              <p>
                Students: {casingScan.students.stringsRewritten} subject entr{casingScan.students.stringsRewritten === 1 ? 'y' : 'ies'} across {casingScan.students.updated} student{casingScan.students.updated === 1 ? '' : 's'} {casingScan.mode === 'dry_run' ? 'would be' : 'were'} merged to uppercase ({casingScan.students.scanned} scanned).
              </p>
              {Array.isArray(casingScan.students.samples) && casingScan.students.samples.length > 0 && (
                <p className="text-slate-400 break-words">{casingScan.students.samples.join(' · ')}</p>
              )}
              {casingScan.mode === 'execute' && (
                <p className="font-bold text-emerald-400">Saved. The registry and every student record now carry uppercase subjects.</p>
              )}
            </div>
          )}
        </div>
        {/* Batch 246: the subject-department fix. The exam registry tags
            every subject with its department; a wrong tag locks students out
            of the subject (Mathematics sat under Science, so non-Science
            students could not find it). Scan reads; Apply writes. */}
        <div className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-orange-300 flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5" /> Subject department
            </p>
            <div className="flex items-center gap-2">
              <input
                value={deptFixSubject}
                onChange={(e) => { setDeptFixSubject(e.target.value.toUpperCase()); setDeptFixScan(null); }}
                placeholder="SUBJECT"
                className="h-7 w-32 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] font-semibold text-white placeholder:text-slate-500 outline-none focus:border-orange-500/50"
              />
              <select
                value={deptFixDept}
                onChange={(e) => { setDeptFixDept(e.target.value); setDeptFixScan(null); }}
                className="h-7 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] font-semibold text-white outline-none focus:border-orange-500/50"
              >
                {['General', 'Science', 'Commercial', 'Arts'].map((d) => (
                  <option key={d} value={d} className="bg-slate-900">{d}</option>
                ))}
              </select>
              <button
                onClick={() => runDeptFix('dry_run')}
                disabled={deptFixBusy || !deptFixSubject.trim()}
                className="h-7 px-3 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-50"
              >
                {deptFixBusy ? 'Working...' : 'Scan'}
              </button>
              {deptFixScan && deptFixScan.mode === 'dry_run' && deptFixScan.examsChanged > 0 && (
                <button
                  onClick={() => runDeptFix('execute')}
                  disabled={deptFixBusy}
                  className="h-7 px-3 rounded-lg bg-orange-600 text-[11px] font-bold text-white hover:bg-orange-500 disabled:opacity-50"
                >
                  Apply fixes
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Moves a subject into the department you pick, in every exam list that carries it under a different department. Scan first, then apply.
          </p>
          {deptFixErr && <p className="text-[11px] font-bold text-rose-400">{deptFixErr}</p>}
          {deptFixScan && !deptFixErr && (
            <div className="text-[11px] text-slate-300 space-y-1">
              <p>
                {deptFixScan.examsChanged} exam list{deptFixScan.examsChanged === 1 ? '' : 's'} {deptFixScan.mode === 'dry_run' ? 'would move' : 'moved'} {deptFixScan.subject} into {deptFixScan.department} ({deptFixScan.flips} change{deptFixScan.flips === 1 ? '' : 's'}).
              </p>
              {Array.isArray(deptFixScan.detail) && deptFixScan.detail.length > 0 && (
                <p className="text-slate-400 break-words">{deptFixScan.detail.map((r: any) => r.examName + ' (' + r.flips.length + ')').join(' · ')}</p>
              )}
              {deptFixScan.mode === 'execute' && (
                <p className="font-bold text-emerald-400">Saved. Every exam list now carries {deptFixScan.subject} under {deptFixScan.department}.</p>
              )}
            </div>
          )}
        </div>
        {pendingReqs.length > 0 && (
          <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-3 space-y-2">
            <p className="text-[11px] font-bold text-orange-300 flex items-center gap-1.5">
              <GraduationCap className="w-3.5 h-3.5" /> Custom exam requests
            </p>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Exams facilities added on signup that are not in the registry. Approving adds the exam to the registry so it can get its own questions; discarding closes the request.
            </p>
            <div className="space-y-1.5">
              {pendingReqs.map((rq) => (
                <div key={rq.id} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white flex-1 truncate">{rq.examName}</span>
                    {reqBusy === rq.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                    ) : (
                      <span className="flex items-center gap-1.5">
                        <button
                          onClick={() => decide(rq, 'approve')}
                          className="h-7 px-2.5 rounded-lg bg-emerald-600 text-[11px] font-bold text-white hover:bg-emerald-500"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => decide(rq, 'discard')}
                          className="h-7 px-2.5 rounded-lg bg-rose-600 text-[11px] font-bold text-white hover:bg-rose-500"
                        >
                          Discard
                        </button>
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {rq.centreName || 'A facility'}{rq.requestedBy ? ` · ${rq.requestedBy}` : ''}{rq.requestedAt ? ` · ${new Date(rq.requestedAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}` : ''}
                  </p>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={enableConsolePush}
                disabled={pushOn === 'granted' || pushOn === 'unsupported'}
                className="h-7 px-2.5 rounded-lg border border-white/15 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10 disabled:opacity-60 disabled:cursor-default"
              >
                {pushOn === 'granted' ? 'Push is on for this device' : 'Turn on push notifications'}
              </button>
            </div>
          </div>
        )}
        {reqMsg && <p className="text-[11px] text-emerald-300">{reqMsg}</p>}
        <div className="space-y-1.5 max-h-96 overflow-y-auto">
          {collapseWaecNecoChips(exams as any).map((ex: any) => (
            <div key={ex.id} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white flex-1 truncate">{ex.name}</span>
              {examConfirmId === ex.id ? (
                <span className="flex items-center gap-1.5">
                  <button
                    onClick={() => removeExam(ex)}
                    disabled={examBusy}
                    className="h-7 px-2.5 rounded-lg bg-rose-600 text-[11px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    Remove
                  </button>
                  <button
                    onClick={() => setExamConfirmId('')}
                    className="h-7 px-2 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-white"
                  >
                    Keep
                  </button>
                </span>
              ) : String(ex.name).toUpperCase() === 'WAEC & NECO' ? (
                <span className="w-7" />
              ) : (
                <button
                  onClick={() => setExamConfirmId(ex.id)}
                  title={`Remove ${ex.name} from the registry`}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/10"
                  aria-label={`Remove ${ex.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                <span className="shrink-0">Subjects per student:</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={capOfExam(ex, 'min')}
                  onChange={(e) => setCapDrafts((d) => ({ ...d, [ex.id]: { min: e.target.value, max: capOfExam(ex, 'max') } }))}
                  onBlur={() => saveCaps(ex)}
                  className="w-12 h-7 rounded-lg border border-white/15 bg-white/5 px-1.5 text-center text-[10px] font-bold text-white outline-none focus:border-orange-400"
                  placeholder="min"
                />
                <span>to</span>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={capOfExam(ex, 'max')}
                  onChange={(e) => setCapDrafts((d) => ({ ...d, [ex.id]: { min: capOfExam(ex, 'min'), max: e.target.value } }))}
                  onBlur={() => saveCaps(ex)}
                  className="w-12 h-7 rounded-lg border border-white/15 bg-white/5 px-1.5 text-center text-[10px] font-bold text-white outline-none focus:border-orange-400"
                  placeholder="max"
                />
                <span className="text-slate-500">(0 = no cap)</span>
                {capBusy === ex.id ? <Loader2 className="w-3 h-3 animate-spin text-slate-400" /> : capSaved === ex.id ? <Check className="w-3 h-3 text-emerald-400" /> : null}
              </div>
              <div className="pt-0.5">
                <button
                  onClick={() => openSubjects(ex)}
                  className="inline-flex items-center gap-1.5 text-[10px] font-bold text-orange-300 hover:text-orange-200"
                >
                  <BookOpen className="w-3 h-3" />
                  Subject list{Array.isArray(ex.subjects) && ex.subjects.length ? ` · ${ex.subjects.length}` : ' · not set yet'}
                </button>
                {subjOpen === ex.id && (
                  <div className="mt-1.5 space-y-1.5 rounded-lg border border-white/10 bg-black/30 p-2">
                    {draftOf(ex).map((s, i) => (
                      <div key={`${s.name}-${i}`} className="space-y-1">
                        <div className="flex items-center gap-1.5">
                        {isRegistered(s.name) ? (
                          <span title="Registered: this subject is in the registry, here or under another exam" className="inline-flex items-center gap-0.5 shrink-0 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-1.5 h-5">
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-[9px] font-black text-emerald-300">ADDED</span>
                          </span>
                        ) : (
                          <span title="Not registered yet: save the list to register it" className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0" />
                        )}
                        <input
                          value={s.name}
                          onChange={(e) => draftRename(ex, i, e.target.value)}
                          maxLength={60}
                          className="flex-1 h-7 rounded-lg border border-white/15 bg-white/5 px-2 text-[10px] font-semibold text-white outline-none focus:border-orange-400"
                          aria-label={`Subject ${i + 1} name`}
                        />
                        <button
                          onClick={() => draftRemove(ex, i)}
                          className="p-1 rounded text-slate-500 hover:text-rose-300"
                          aria-label={`Remove ${s.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {SUBJECT_DEPARTMENTS.map((d) => {
                            const on = subjectDepartments(s).includes(d);
                            return (
                              <button
                                key={d}
                                onClick={() => draftToggleTag(ex, i, d)}
                                aria-label={`Subject ${i + 1} tag ${d}`}
                                className={on ? 'h-5 px-1.5 rounded-full bg-orange-500/20 border border-orange-400/60 text-[9px] font-bold text-orange-200' : 'h-5 px-1.5 rounded-full border border-white/15 text-[9px] font-bold text-slate-400 hover:border-white/30'}
                              >
                                {d}
                              </button>
                            );
                          })}
                          <button
                            onClick={() => draftToggleCompulsory(ex, i)}
                            aria-label={`Subject ${i + 1} pin compulsory`}
                            className={s.compulsory ? 'h-5 px-1.5 rounded-full bg-orange-500/30 border border-orange-400/70 text-[9px] font-bold text-orange-100' : 'h-5 px-1.5 rounded-full border border-white/15 text-[9px] font-bold text-slate-400 hover:border-white/30'}
                          >
                            {s.compulsory ? 'Compulsory' : 'Pin'}
                          </button>
                        </div>
                      </div>
                    ))}
                    {!draftOf(ex).length && (
                      <p className="text-[10px] text-slate-500">No subjects yet. Add the subjects students sit for in {ex.name}.</p>
                    )}
                    <div className="flex items-center gap-1.5">
                      <input
                        value={subjName}
                        onChange={(e) => setSubjName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); draftAdd(ex); } }}
                        placeholder="Add a subject, e.g. Biology"
                        maxLength={60}
                        className="flex-1 h-7 rounded-lg border border-white/15 bg-white/5 px-2 text-[10px] font-semibold text-white outline-none focus:border-orange-400"
                      />
                      <button
                        onClick={() => draftAdd(ex)}
                        disabled={!subjName.trim()}
                        className="h-7 px-2.5 rounded-lg bg-white/10 text-[10px] font-bold text-white hover:bg-white/20 disabled:opacity-50"
                      >
                        Add
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {SUBJECT_DEPARTMENTS.map((d) => (
                        <button
                          key={d}
                          onClick={() => setSubjDepts((cur) => toggleDeptTag(cur, d) as SubjectDepartment[])}
                          aria-label={`New subject tag ${d}`}
                          className={subjDepts.includes(d) ? 'h-5 px-1.5 rounded-full bg-orange-500/20 border border-orange-400/60 text-[9px] font-bold text-orange-200' : 'h-5 px-1.5 rounded-full border border-white/15 text-[9px] font-bold text-slate-400 hover:border-white/30'}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                    {(() => {
                      const typed = subjName.trim().toUpperCase();
                      if (!typed) return null;
                      const hits = exams.filter((x) => (Array.isArray(x.subjects) ? (x.subjects as ExamSubject[]) : []).some((s) => String(s?.name || '').trim().toUpperCase() === typed));
                      if (!hits.length) return null;
                      const other = hits.filter((h) => h.id !== ex.id).map((h) => h.name);
                      return (
                        <p className="text-[9px] text-amber-300">
                          {typed} is already registered{other.length ? ` under ${other.slice(0, 3).join(', ')}` : ' in this exam'}.
                        </p>
                      );
                    })()}
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[10px] text-slate-500">
                        {draftOf(ex).length} subject{draftOf(ex).length === 1 ? '' : 's'} · facilities pick from this list
                      </span>
                      <button
                        onClick={() => saveSubjects(ex)}
                        disabled={subjBusy === ex.id}
                        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-orange-500 text-[10px] font-extrabold text-white hover:bg-orange-400 disabled:opacity-50"
                      >
                        {subjBusy === ex.id ? <Loader2 className="w-3 h-3 animate-spin" /> : subjSaved === ex.id ? <Check className="w-3 h-3" /> : null}
                        Save subjects
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
          {!exams.length && <p className="text-xs text-slate-500 py-2">{loading ? 'Loading the registry…' : 'No exams registered yet.'}</p>}
        </div>
        <div className="flex gap-2">
          <input
            value={examName}
            onChange={(e) => setExamName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !examBusy) addExam(); }}
            placeholder="Add an exam, e.g. NABTEB"
            className={inputCls}
            maxLength={24}
          />
          <button
            onClick={addExam}
            disabled={examBusy || !examName.trim()}
            className="shrink-0 inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 disabled:opacity-50"
          >
            {examBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Add
          </button>
        </div>
        {examErr && <p className="text-[11px] text-rose-300">{examErr}</p>}
        {fillOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            onClick={() => { if (!fillBusy) setFillOpen(false); }}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-4 space-y-3 max-h-[80vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-orange-400" /> Auto-fill subject lists
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Preview before anything is written. Subjects each exam already has stay exactly as they are; only the missing popular subjects for that programme are added.
              </p>
              <div className="space-y-2">
                {fillPlan.map((p) => (
                  <div key={p.id} className="rounded-xl border border-white/10 bg-white/5 p-2.5 space-y-1">
                    <p className="text-xs font-bold text-white">{p.name} · add {p.added.length}, keep {p.kept}</p>
                    <p className="text-[10px] text-slate-400 leading-relaxed">{p.added.map((x) => x.name).join(', ')}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={applyFill}
                  disabled={fillBusy || !fillPlan.length}
                  className="h-8 px-3 rounded-lg bg-emerald-600 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {fillBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : `Add subjects to ${fillPlan.length} exam${fillPlan.length === 1 ? '' : 's'}`}
                </button>
                <button
                  onClick={() => setFillOpen(false)}
                  disabled={fillBusy}
                  className="h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
    {/* Batch 145: every registered subject, one exam at a time, in a
        slide-in drawer from the left. Always mounted so it animates. */}
    <div className={`fixed inset-0 z-[70] ${allOpen ? '' : 'pointer-events-none'}`} aria-hidden={!allOpen}>
      <div
        className={`absolute inset-0 bg-black/60 transition-opacity duration-300 ${allOpen ? 'opacity-100' : 'opacity-0'}`}
        onClick={() => setAllOpen(false)}
      />
      <div className={`absolute top-0 left-0 h-full w-80 max-w-[85vw] bg-slate-950 border-r border-white/10 shadow-2xl flex flex-col transition-transform duration-300 ease-in-out ${allOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <p className="text-xs font-black text-white">Registered subjects</p>
          <button onClick={() => setAllOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5" aria-label="Close the subject list">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 px-4 py-2.5 border-b border-white/10 max-h-28 overflow-y-auto">
          {collapseWaecNecoChips(exams as any).map((x: any) => (
            <button
              key={x.id}
              onClick={() => setAllExamId(x.id)}
              className={`h-7 px-2.5 rounded-lg text-[10px] font-bold transition-colors ${allExamId === x.id ? 'bg-orange-600 text-white' : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'}`}
            >
              {x.name}{Array.isArray(x.subjects) && x.subjects.length ? ` · ${(x.subjects as ExamSubject[]).length}` : ''}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1">
          {(() => {
            const cur = exams.find((x) => x.id === allExamId);
            if (!cur) return <p className="text-[11px] text-slate-500">Pick an exam to see its registered subjects.</p>;
            const list = Array.isArray(cur.subjects) ? (cur.subjects as ExamSubject[]) : [];
            if (!list.length) return <p className="text-[11px] text-slate-500">{cur.name} has no registered subjects yet.</p>;
            return list.map((s, i) => (
              <div key={`${s.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-[11px] font-bold text-white flex-1 truncate">{s.name}</span>
                <span className="text-[9px] font-bold text-slate-400 shrink-0">{subjectTagLabel(s)}</span>
              </div>
            ));
          })()}
        </div>
      </div>
    </div>
    </>
  );
};

export default TosExamRegistry;

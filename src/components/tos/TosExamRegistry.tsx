import React, { useCallback, useEffect, useState } from 'react';
import {
  GraduationCap, Plus, Trash2, X, Check, Loader2, BookOpen, RefreshCw,
} from 'lucide-react';
import { api, Card, inputCls } from './tosShared';
import type { TosExamType } from '../../types';
import { enablePush, pushPermission, type PushState } from '../student-portal/push';
import { SUBJECT_DEPARTMENTS, normalizeExamSubjects, type ExamSubject } from '../../lib/examSubjects';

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

/**
 * Batch 134: the exam registry moved out of Learning Resources into the TOS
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
  const [subjDept, setSubjDept] = useState<string>('General');
  const [subjBusy, setSubjBusy] = useState('');
  const [subjSaved, setSubjSaved] = useState('');
  // Batch 64: custom exams facilities typed on signup, waiting for review.
  const [pendingReqs, setPendingReqs] = useState<ExamRequest[]>([]);
  const [reqBusy, setReqBusy] = useState('');
  const [reqMsg, setReqMsg] = useState('');
  const [pushOn, setPushOn] = useState<PushState>(() => pushPermission());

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
      const d: any = await api(`/api/tos/exam-types/${encodeURIComponent(ex.id)}`, { method: 'PATCH', body: { minSubjects: min, maxSubjects: max } });
      if (d?.exam) setExams((list) => list.map((x) => (x.id === ex.id ? { ...x, ...(d.exam as TosExamType) } : x)));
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
    setSubjDept('General');
    setExamErr('');
  };

  const draftAdd = (ex: TosExamType) => {
    const name = subjName.trim().slice(0, 60);
    if (!name) return;
    setSubjDrafts((d) => ({ ...d, [ex.id]: normalizeExamSubjects([...draftOf(ex), { name, department: subjDept as ExamSubject['department'] }]) }));
    setSubjName('');
  };

  const draftRename = (ex: TosExamType, idx: number, name: string) => {
    setSubjDrafts((d) => ({ ...d, [ex.id]: draftOf(ex).map((s, i) => (i === idx ? { ...s, name: name.slice(0, 60) } : s)) }));
  };

  const draftDept = (ex: TosExamType, idx: number, department: string) => {
    setSubjDrafts((d) => ({ ...d, [ex.id]: draftOf(ex).map((s, i) => (i === idx ? { ...s, department: department as ExamSubject['department'] } : s)) }));
  };

  const draftRemove = (ex: TosExamType, idx: number) => {
    setSubjDrafts((d) => ({ ...d, [ex.id]: draftOf(ex).filter((_, i) => i !== idx) }));
  };

  const saveSubjects = async (ex: TosExamType) => {
    setExamErr('');
    setSubjBusy(ex.id);
    try {
      const subjects = normalizeExamSubjects(draftOf(ex));
      const d: any = await api(`/api/tos/exam-types/${encodeURIComponent(ex.id)}`, { method: 'PATCH', body: { subjects } });
      if (d?.exam) setExams((list) => list.map((x) => (x.id === ex.id ? { ...x, ...(d.exam as TosExamType) } : x)));
      setSubjDrafts((dd) => ({ ...dd, [ex.id]: subjects }));
      setSubjSaved(ex.id);
      window.setTimeout(() => setSubjSaved(''), 1500);
    } catch (e: any) {
      setExamErr(e?.message || 'Saving the subject list failed.');
    } finally {
      setSubjBusy('');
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
          {exams.map((ex) => (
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
                    {(subjDrafts[ex.id] || []).map((s, i) => (
                      <div key={`${s.name}-${i}`} className="flex items-center gap-1.5">
                        <input
                          value={s.name}
                          onChange={(e) => draftRename(ex, i, e.target.value)}
                          maxLength={60}
                          className="flex-1 h-7 rounded-lg border border-white/15 bg-white/5 px-2 text-[10px] font-semibold text-white outline-none focus:border-orange-400"
                          aria-label={`Subject ${i + 1} name`}
                        />
                        <select
                          value={s.department}
                          onChange={(e) => draftDept(ex, i, e.target.value)}
                          className="h-7 rounded-lg border border-white/15 bg-white/5 px-1 text-[10px] font-bold text-slate-200 outline-none focus:border-orange-400"
                          aria-label={`Subject ${i + 1} department`}
                        >
                          {SUBJECT_DEPARTMENTS.map((d) => (
                            <option key={d} value={d} className="text-slate-900">{d}</option>
                          ))}
                        </select>
                        <button
                          onClick={() => draftRemove(ex, i)}
                          className="p-1 rounded text-slate-500 hover:text-rose-300"
                          aria-label={`Remove ${s.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    {!(subjDrafts[ex.id] || []).length && (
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
                      <select
                        value={subjDept}
                        onChange={(e) => setSubjDept(e.target.value)}
                        className="h-7 rounded-lg border border-white/15 bg-white/5 px-1 text-[10px] font-bold text-slate-200 outline-none focus:border-orange-400"
                        aria-label="New subject department"
                      >
                        {SUBJECT_DEPARTMENTS.map((d) => (
                          <option key={d} value={d} className="text-slate-900">{d}</option>
                        ))}
                      </select>
                      <button
                        onClick={() => draftAdd(ex)}
                        disabled={!subjName.trim()}
                        className="h-7 px-2.5 rounded-lg bg-white/10 text-[10px] font-bold text-white hover:bg-white/20 disabled:opacity-50"
                      >
                        Add
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[10px] text-slate-500">
                        {(subjDrafts[ex.id] || []).length} subject{(subjDrafts[ex.id] || []).length === 1 ? '' : 's'} · facilities pick from this list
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
      </div>
    </Card>
  );
};

export default TosExamRegistry;

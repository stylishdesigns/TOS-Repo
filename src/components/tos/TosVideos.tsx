import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MonitorPlay, Plus, Search, Play, Pencil, Trash2, X,
  CheckCircle2, Film, GraduationCap, BookOpen, ListPlus, Check, Loader2,
} from 'lucide-react';
import { api, fmtDate, inputCls } from './tosShared';
import type { VideoResource, TosExamType } from '../../types';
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
 * Learning Resources (batch 42): the TOS console where platform staff build
 * the learning library every facility's students read. Two halves behind one
 * toggle: Video resources (the YouTube lesson videos) and Study materials
 * (platform study materials, arriving in the next batch). The Exams button
 * in the corner registers the examinations TOS adds learning resources for -
 * JAMB, WAEC, NECO, IJMB, JUPEB out of the box - and every video is tagged
 * with the exams it prepares students for, which is how students see only
 * what matches their own programme. One video = one YouTube link; it
 * previews and plays right here, nothing has to be checked on YouTube first.
 * Data lives in server-only collections (videoResources, examTypes); the
 * student side reads them through the student server route, so no Firestore
 * rules release is needed for any of this to work.
 */

// The launch subjects first, then the common WAEC/JAMB ones. A fixed list
// keeps the library tidy; "Other" catches the rest.
const SUBJECTS = [
  'Mathematics', 'English Language', 'Chemistry', 'Physics', 'Biology',
  'Further Mathematics', 'Economics', 'Government', 'Literature-in-English',
  'Agricultural Science', 'Civic Education', 'Computer Studies', 'Commerce',
  'Accounting', 'Other',
];

/** Pulls the 11-character video id out of any normal YouTube URL shape.
 *  Mirrors the server's parser, so what the admin types is judged the same
 *  way the server will judge it. */
export function parseYoutubeId(raw: string): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const idOk = (v: string) => /^[A-Za-z0-9_-]{11}$/.test(v);
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return idOk(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (v && idOk(v)) return v;
    const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
    if (m) return m[1];
  }
  return null;
}

export const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
export const embedUrl = (id: string, autoplay = false) =>
  `https://www.youtube-nocookie.com/embed/${id}?rel=0${autoplay ? '&autoplay=1' : ''}`;

const emptyForm = { subject: 'Mathematics', topic: '', link: '', description: '', examTypes: [] as string[] };

export const TosVideos: React.FC<{ refreshKey: number }> = ({ refreshKey }) => {
  const [videos, setVideos] = useState<VideoResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<VideoResource | null>(null);
  const [watching, setWatching] = useState<VideoResource | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formErr, setFormErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState('');

  // Batch 42: the learning-resources toggle and the exam registry.
  const [view, setView] = useState<'videos' | 'materials'>('videos');
  // Batch 43: exam-type filter for the video list (All + every registered
  // exam).
  const [examFilter, setExamFilter] = useState<string>('All');
  const [exams, setExams] = useState<TosExamType[]>([]);
  // BATCH 114: per-exam subject caps. The TOS admin sets the minimum and
  // maximum number of subjects a student may pick for each exam; 0 means no
  // cap. Saved straight to the exam-types registry on blur.
  const [capDrafts, setCapDrafts] = useState<Record<string, { min: string; max: string }>>({});
  // BATCH 133: the registry's centralised per-exam subject list editor.
  const [subjOpen, setSubjOpen] = useState('');
  const [subjDrafts, setSubjDrafts] = useState<Record<string, ExamSubject[]>>({});
  const [subjName, setSubjName] = useState('');
  const [subjDept, setSubjDept] = useState<string>('General');
  const [subjBusy, setSubjBusy] = useState('');
  const [subjSaved, setSubjSaved] = useState('');
  const [capBusy, setCapBusy] = useState('');
  const [capSaved, setCapSaved] = useState('');
  const capOfExam = (ex: TosExamType, key: 'min' | 'max') =>
    capDrafts[ex.id]?.[key] ?? String((key === 'min' ? ex.minSubjects : ex.maxSubjects) || 0);
  const [examsOpen, setExamsOpen] = useState(false);
  const [examName, setExamName] = useState('');
  const [examBusy, setExamBusy] = useState(false);
  const [examErr, setExamErr] = useState('');
  const [examConfirmId, setExamConfirmId] = useState('');
  // Batch 64: custom exams facilities typed on signup, waiting for review.
  const [pendingReqs, setPendingReqs] = useState<ExamRequest[]>([]);
  const [reqBusy, setReqBusy] = useState('');
  const [reqMsg, setReqMsg] = useState('');
  const [pushOn, setPushOn] = useState<PushState>(() => pushPermission());

  const load = useCallback(() => {
    setLoading(true);
    setErr('');
    Promise.all([
      api('/api/tos/video-resources'),
      api('/api/tos/exam-types').catch(() => null),
      api('/api/tos/exam-requests').catch(() => null),
    ])
      .then(([v, e, r]: any[]) => {
        setVideos(Array.isArray(v?.videos) ? v.videos : []);
        if (e && Array.isArray(e?.exams)) setExams(e.exams);
        const rs = Array.isArray(r?.requests) ? r.requests : [];
        setPendingReqs(rs.filter((x: any) => x?.status === 'pending'));
      })
      .catch((e: any) => setErr(e?.message || 'Loading the video list failed.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load, refreshKey]);

  const subjects = useMemo(() => {
    const list = Array.from(new Set<string>(videos.map((v) => v.subject).filter(Boolean)));
    return list.sort((a, b) => a.localeCompare(b));
  }, [videos]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return videos.filter((v) => {
      if (subjectFilter !== 'All' && v.subject !== subjectFilter) return false;
      if (examFilter !== 'All' && !(v.examTypes || []).includes(examFilter)) return false;
      if (!q) return true;
      return `${v.topic || ''} ${v.subject} ${(v.examTypes || []).join(' ')} ${v.description || ''}`.toLowerCase().includes(q);
    });
  }, [videos, query, subjectFilter, examFilter]);

  const parsedLink = parseYoutubeId(form.link);

  const openAdd = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormErr('');
    setFormOpen(true);
  };

  const openEdit = (v: VideoResource) => {
    setEditing(v);
    setForm({
      subject: v.subject,
      topic: v.topic || '',
      link: v.youtubeUrl,
      description: v.description || '',
      examTypes: Array.isArray(v.examTypes) ? [...v.examTypes] : [],
    });
    setFormErr('');
    setFormOpen(true);
  };

  const toggleExam = (name: string) => {
    setForm((f) => ({
      ...f,
      examTypes: f.examTypes.includes(name)
        ? f.examTypes.filter((x) => x !== name)
        : [...f.examTypes, name],
    }));
  };

  const save = async () => {
    setFormErr('');
    if (!form.examTypes.length) { setFormErr('Pick at least one exam type for this video.'); return; }
    if (!form.subject) { setFormErr('Choose a subject.'); return; }
    if (!form.topic.trim()) { setFormErr('Topic is required. It is the name students see on the video.'); return; }
    if (!parsedLink) { setFormErr('Paste a YouTube video link, like https://www.youtube.com/watch?v=...'); return; }
    setBusy(true);
    try {
      if (editing) {
        const d: any = await api(`/api/tos/video-resources/${editing.id}`, { method: 'PATCH', body: form });
        setVideos((list) => list.map((v) => (v.id === editing.id ? { ...v, ...form, youtubeUrl: `https://www.youtube.com/watch?v=${parseYoutubeId(form.link) || v.videoId}`, ...(d?.video || {}) } : v)));
      } else {
        const d: any = await api('/api/tos/video-resources', { method: 'POST', body: form });
        if (d?.video) setVideos((list) => [d.video, ...list]);
      }
      setFormOpen(false);
      setEditing(null);
      setForm(emptyForm);
    } catch (e: any) {
      setFormErr(e?.message || 'Saving the video failed.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (v: VideoResource) => {
    setFormErr('');
    setBusy(true);
    try {
      await api(`/api/tos/video-resources/${v.id}`, { method: 'DELETE' });
      setVideos((list) => list.filter((x) => x.id !== v.id));
      setConfirmId('');
      if (watching?.id === v.id) setWatching(null);
    } catch (e: any) {
      setFormErr(e?.message || 'Deleting the video failed.');
    } finally {
      setBusy(false);
    }
  };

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
    <div className="space-y-5">
      {/* Toolbar: refresh + add on the left, the Exams registry button in the
          top-right corner of the section. */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={openAdd}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" /> Add video
        </button>
        <p className="text-xs text-slate-500 ml-auto">
          {loading ? 'Loading…' : `${videos.length} video${videos.length === 1 ? '' : 's'} · ${subjects.length || 0} subject${subjects.length === 1 ? '' : 's'}`}
        </p>
        <button
          onClick={() => { setExamErr(''); setExamConfirmId(''); setExamsOpen(true); }}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
          title="Register the examinations learning resources are added for"
        >
          <ListPlus className="w-4 h-4 text-orange-400" /> Exams
          {pendingReqs.length > 0 && (
            <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-orange-500 text-[10px] font-extrabold text-white">
              {pendingReqs.length}
            </span>
          )}
        </button>
      </div>

      {/* Learning resources toggle (batch 43): stretched across the full
          width of the section. Platform videos here, platform study
          materials arriving in the next batch. */}
      <div className="grid grid-cols-2 rounded-xl border border-white/10 bg-white/5 p-1">
        {([
          ['videos', 'Video resources'],
          ['materials', 'Study materials'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setView(key)}
            className={`h-10 rounded-lg text-xs font-extrabold transition-colors ${
              view === key ? 'bg-orange-500 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-100 flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={load} className="underline underline-offset-2 hover:text-white">Retry</button>
        </div>
      )}

      {view === 'materials' ? (
        /* Study materials: the platform's own materials students and
           facilities will fetch. Arriving in the next batch. */
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-500/15 border border-orange-500/30 grid place-items-center mb-4">
            <BookOpen className="w-6 h-6 text-orange-400" />
          </div>
          <h3 className="text-sm font-bold text-white mb-1">Study materials arrive in the next update</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            The platform's own study materials, which students and facilities will fetch here, are being built now.
            Videos are live: switch back to Video resources to keep adding lessons.
          </p>
        </div>
      ) : (
        <>
          {/* Filters: exam-type chips (from the registry) + subject chips +
              search */}
          {!loading && !err && videos.length > 0 && (
            <div className="space-y-3">
              {exams.length > 0 && (
                <div className="flex gap-1.5 flex-wrap">
                  {['All', ...exams.map((e) => e.name)].map((name) => (
                    <button
                      key={name}
                      onClick={() => setExamFilter(name)}
                      className={`inline-flex items-center gap-1 h-8 px-3.5 rounded-full text-xs font-bold transition-colors border ${
                        examFilter === name
                          ? 'bg-orange-500 text-white border-transparent'
                          : 'text-slate-300 border-white/10 bg-white/5 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <GraduationCap className={`w-3.5 h-3.5 ${examFilter === name ? 'text-white' : 'text-orange-400'}`} />
                      {name}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-1.5 flex-wrap">
                {['All', ...subjects].map((s) => (
                  <button
                    key={s}
                    onClick={() => setSubjectFilter(s)}
                    className={`h-8 px-3.5 rounded-full text-xs font-bold transition-colors border ${
                      subjectFilter === s
                        ? 'bg-orange-500/15 text-orange-300 border-orange-500/40'
                        : 'text-slate-400 border-white/10 bg-white/5 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="relative max-w-md">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by topic, subject or exam"
                  className={`${inputCls} pl-9`}
                  aria-label="Search videos"
                />
              </div>
            </div>
          )}

          {/* Loading: quiet skeleton cards, never a spinner */}
          {loading && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden">
                  <div className="aspect-video bg-white/5" />
                  <div className="p-4 space-y-2.5">
                    <div className="h-3.5 w-3/4 rounded bg-white/5" />
                    <div className="h-3 w-1/3 rounded bg-white/5" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Empty state */}
          {!loading && !err && videos.length === 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-500/15 border border-orange-500/30 grid place-items-center mb-4">
                <MonitorPlay className="w-6 h-6 text-orange-400" />
              </div>
              <h3 className="text-sm font-bold text-white mb-1">No videos yet</h3>
              <p className="text-xs text-slate-400 mb-5 max-w-sm mx-auto">
                Add your first YouTube lesson. Students will find it under Learning Resources &gt; Video classes on their portal, organised by subject.
              </p>
              <button
                onClick={openAdd}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors"
              >
                <Plus className="w-4 h-4" /> Add the first video
              </button>
            </div>
          )}

          {/* Video grid */}
          {!loading && shown.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((v) => (
                <div key={v.id} className="group rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden flex flex-col hover:border-white/20 transition-colors">
                  <button
                    onClick={() => setWatching(v)}
                    className="relative block w-full aspect-video bg-slate-900"
                    title="Watch this video here"
                  >
                    <img
                      src={thumbUrl(v.videoId)}
                      alt=""
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover"
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                    <span className="absolute inset-0 grid place-items-center">
                      <span className="w-12 h-12 rounded-full bg-black/60 border border-white/20 grid place-items-center group-hover:bg-orange-500 group-hover:border-orange-400 transition-colors">
                        <Play className="w-5 h-5 text-white fill-white ml-0.5" />
                      </span>
                    </span>
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 h-6 px-2 rounded-full bg-black/70 text-[10px] font-bold text-orange-200">
                      <BookOpen className="w-3 h-3" /> {v.subject}
                    </span>
                  </button>
                  <div className="p-4 flex-1 flex flex-col gap-2">
                    <h3 className="text-sm font-bold text-white leading-snug line-clamp-2">{v.topic}</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {(v.examTypes || []).map((t) => (
                        <span key={t} className="inline-flex items-center h-5 px-2 rounded-full bg-orange-500/10 border border-orange-500/25 text-[10px] font-extrabold text-orange-300">
                          <GraduationCap className="w-3 h-3 mr-1" /> {t}
                        </span>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {v.description ? `${v.description} · ` : ''}Added {fmtDate(v.addedAt)}
                    </p>
                    <div className="mt-auto flex items-center gap-2 pt-2">
                      <button
                        onClick={() => setWatching(v)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-orange-500/15 border border-orange-500/30 text-xs font-bold text-orange-300 hover:bg-orange-500/25 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" /> Watch
                      </button>
                      <button
                        onClick={() => openEdit(v)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-xs font-semibold text-slate-300 hover:bg-white/10 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      {confirmId === v.id ? (
                        <span className="ml-auto inline-flex items-center gap-1.5">
                          <button
                            onClick={() => remove(v)}
                            disabled={busy}
                            className="h-8 px-3 rounded-lg bg-rose-600 text-xs font-bold text-white hover:bg-rose-500 transition-colors disabled:opacity-50"
                          >
                            Delete for good
                          </button>
                          <button
                            onClick={() => setConfirmId('')}
                            className="h-8 px-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
                          >
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          onClick={() => setConfirmId(v.id)}
                          title="Delete this video"
                          className="ml-auto inline-flex items-center justify-center w-8 h-8 rounded-lg border border-white/10 bg-white/5 text-slate-500 hover:text-rose-300 hover:border-rose-500/40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !err && videos.length > 0 && shown.length === 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
              <p className="text-sm font-bold text-white">No videos match</p>
              <p className="text-xs text-slate-400 mt-1">Try another subject or clear the search.</p>
            </div>
          )}
        </>
      )}

      {formErr && !formOpen && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {formErr}
        </div>
      )}

      {/* Watch modal: the video plays here in the console, never sent out to YouTube */}
      {watching && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={() => setWatching(null)}>
          <div className="w-full max-w-3xl rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/5">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">{watching.topic}</h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {watching.subject}{(watching.examTypes || []).length ? ` · ${(watching.examTypes || []).join(' · ')}` : ''}
                </p>
              </div>
              <button onClick={() => setWatching(null)} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 shrink-0" aria-label="Close player">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                key={watching.videoId}
                src={embedUrl(watching.videoId, true)}
                title={watching.topic}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
            {watching.description && (
              <p className="px-4 py-3 text-xs text-slate-400 leading-relaxed">{watching.description}</p>
            )}
          </div>
        </div>
      )}

      {/* Add / edit modal. Batch 42 form: exam types with check marks
          (multi-select), subject, required topic, short description, then the
          YouTube link with its live preview last. No title any more. */}
      {formOpen && (
        <div className="fixed inset-0 z-[70] flex items-start md:items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto" onClick={() => !busy && setFormOpen(false)}>
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden my-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-orange-400" />
                {editing ? 'Edit video' : 'Add a video'}
              </h3>
              <button onClick={() => !busy && setFormOpen(false)} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5" aria-label="Close form">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Exam type (pick every exam this video prepares students for)</label>
                {exams.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {exams.map((ex) => {
                      const on = form.examTypes.includes(ex.name);
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => toggleExam(ex.name)}
                          className={`inline-flex items-center gap-1 h-9 px-3.5 rounded-xl text-xs font-extrabold transition-all border ${
                            on
                              ? 'bg-orange-500 text-white border-orange-400'
                              : 'text-slate-300 border-white/10 bg-white/5 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {on && <Check className="w-3.5 h-3.5" />} {ex.name}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-300">
                    The exam list could not load or is empty. Open the Exams button in the corner to register exams, then try again.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Subject</label>
                  <div className="relative">
                    <GraduationCap className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                    <select
                      value={form.subject}
                      onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                      className={`${inputCls} pl-9`}
                    >
                      {SUBJECTS.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Topic (required)</label>
                  <input
                    value={form.topic}
                    onChange={(e) => setForm((f) => ({ ...f, topic: e.target.value }))}
                    placeholder="e.g. Quadratic equations"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                  Short description <span className="text-slate-600">({form.description.length}/280)</span>
                </label>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value.slice(0, 280) }))}
                  placeholder="One line students read before they press play"
                  className={`${inputCls} min-h-[72px] resize-none`}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">YouTube link</label>
                <input
                  value={form.link}
                  onChange={(e) => setForm((f) => ({ ...f, link: e.target.value }))}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className={inputCls}
                  autoComplete="off"
                  spellCheck={false}
                />
                {form.link.trim() && !parsedLink && (
                  <p className="mt-1.5 text-[11px] text-amber-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Not a single YouTube video link yet. watch?v= links, youtu.be links and Shorts all work; playlist links do not.
                  </p>
                )}
              </div>

              {parsedLink && (
                <div>
                  <p className="text-[11px] font-bold text-slate-400 mb-1.5">Preview: this is exactly what students will see</p>
                  <div className="rounded-xl overflow-hidden border border-white/10 aspect-video bg-black">
                    <iframe
                      key={parsedLink}
                      src={embedUrl(parsedLink)}
                      title="Video preview"
                      className="w-full h-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                </div>
              )}

              {formErr && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-100">{formErr}</div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  onClick={() => setFormOpen(false)}
                  disabled={busy}
                  className="h-10 px-4 rounded-xl border border-white/10 bg-white/5 text-sm font-semibold text-slate-300 hover:bg-white/10 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={save}
                  disabled={busy || !parsedLink || !form.examTypes.length || !form.topic.trim()}
                  className="h-10 px-5 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy ? 'Saving…' : editing ? 'Save changes' : 'Add video'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Exam registry modal: register the examinations learning resources
          are added for. JAMB, WAEC, NECO, IJMB and JUPEB are already there;
          add any other exam, remove one with two taps. */}
      {examsOpen && (
        <div className="fixed inset-0 z-[80] flex items-start justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto" onClick={() => !examBusy && setExamsOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden my-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-orange-400" /> Registered exams
              </h3>
              <button onClick={() => !examBusy && setExamsOpen(false)} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5" aria-label="Close exams">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                These are the examinations learning resources can be tagged with. Students only see videos tagged with the exam on their own programme.
              </p>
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
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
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
                {!exams.length && <p className="text-xs text-slate-500 py-2">No exams registered yet.</p>}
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
          </div>
        </div>
      )}
    </div>
  );
};

export default TosVideos;

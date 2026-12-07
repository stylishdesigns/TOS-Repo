import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MonitorPlay, Plus, Search, Play, Pencil, Trash2, X, CheckCircle2, Film, Check,
  GraduationCap, BookOpen, Download, Clock,
} from 'lucide-react';
import { api, fmtDate, inputCls } from './tosShared';
import { parseTikTokId, isTikTokShortLink, tiktokPlayerUrl } from '../../lib/videoLinks';

// Batch 195: the everyone-subject is stored as 'Generic' (legacy shorts and
// the server matching keep that value) but it reads to people as "General",
// so every place a subject name is SHOWN maps it. Nothing stored changes.
const subjectLabel = (s: string) => (s.trim().toLowerCase() === 'generic' ? 'General' : s);
import type { VideoResource, TosExamType } from '../../types';


/**
 * Resources (batch 42): the TOS console where platform staff build
 * the learning library every facility's students read. Two halves behind one
 * toggle: Video resources (the YouTube lesson videos) and Study materials
 * (platform study materials, arriving in the next batch). The exam registry
 * (registered examinations, subject caps and the per-exam subject lists)
 * moved to the console's Settings tab in batch 134; this screen reads it for
 * the tagging chips. TOS adds learning resources for -
 * JAMB, WAEC, NECO, IJMB, JUPEB out of the box - and every video is tagged
 * with the exams it prepares students for, which is how students see only
 * what matches their own programme. One video = one link, YouTube or
 * (batch 192) TikTok; it previews and plays right here, nothing has to be
 * checked on the platform first.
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
  // Math starter pack (batch 163): one-tap import of the curated library.
  // Dry-run first; nothing writes until the admin taps the confirm button.
  const [importPlan, setImportPlan] = useState<{ total: number; toAdd: number; skipped: number; topics: Record<string, number> } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importErr, setImportErr] = useState('');
  const [importNote, setImportNote] = useState('');

  // Board-teaching cleanup (batch 167): the duration backfill and the
  // non-board removal, both dry-run first; nothing writes until the admin
  // taps their confirm buttons.
  const [durPlan, setDurPlan] = useState<{ wouldUpdate: number; alreadyHave: number; noneAvailable: number } | null>(null);
  const [durBusy, setDurBusy] = useState(false);
  const [durErr, setDurErr] = useState('');
  const [durNote, setDurNote] = useState('');

  // Batch 42: the learning-resources toggle and the exam registry.
  // Batch 173: 'shorts' joins it - the vertical shorts feed library.
  const [view, setView] = useState<'videos' | 'shorts' | 'materials'>('videos');
  // The shorts library loads the first time the Shorts segment is opened,
  // then stays cached in the component.
  const [shorts, setShorts] = useState<VideoResource[]>([]);
  const [shortsLoaded, setShortsLoaded] = useState(false);
  // Batch 43: exam-type filter for the video list (All + every registered
  // exam).
  const [examFilter, setExamFilter] = useState<string>('All');
  const [exams, setExams] = useState<TosExamType[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    setErr('');
    Promise.all([
      api('/api/tos/video-resources'),
      api('/api/tos/exam-types').catch(() => null),
    ])
      .then(([v, e]: any[]) => {
        setVideos(Array.isArray(v?.videos) ? v.videos : []);
        if (e && Array.isArray(e?.exams)) setExams(e.exams);
      })
      .catch((e: any) => setErr(e?.message || 'Loading the video list failed.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load, refreshKey]);

  // Batch 173: the shorts list, fetched only when its segment is first
  // opened so the videos tab never pays for it.
  const loadShorts = useCallback(() => {
    setLoading(true);
    setErr('');
    api('/api/tos/short-resources')
      .then((d: any) => {
        setShorts(Array.isArray(d?.shorts) ? d.shorts : []);
        setShortsLoaded(true);
      })
      .catch((e: any) => setErr(e?.message || 'Loading the shorts list failed.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (view === 'shorts' && !shortsLoaded) loadShorts();
  }, [view, shortsLoaded, loadShorts]);

  // The list under the filters and the cards is the shorts list when the
  // Shorts segment is open, the videos list otherwise.
  const list = view === 'shorts' ? shorts : videos;

  const subjects = useMemo(() => {
    const rows = Array.from(new Set<string>(list.map((v) => v.subject).filter(Boolean)));
    return rows.sort((a, b) => a.localeCompare(b));
  }, [list]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((v) => {
      if (subjectFilter !== 'All' && v.subject !== subjectFilter) return false;
      if (examFilter !== 'All' && !(v.examTypes || []).includes(examFilter)) return false;
      if (!q) return true;
      return `${v.topic || ''} ${v.subject} ${(v.examTypes || []).join(' ')} ${v.description || ''}`.toLowerCase().includes(q);
    });
  }, [list, query, subjectFilter, examFilter]);

  // Batch 192: the link box takes YouTube and TikTok. A full TikTok link
  // (tiktok.com/@user/video/ID) parses offline; a TikTok share short link
  // (vt.tiktok.com) keeps its id behind a redirect, which the server
  // follows at save time, so the console accepts it without an id to
  // preview. Everything else is judged exactly as before.
  const linkKind: 'youtube' | 'tiktok' | 'tiktok-short' | null =
    parseYoutubeId(form.link) ? 'youtube'
      : parseTikTokId(form.link) ? 'tiktok'
        : isTikTokShortLink(form.link.trim()) ? 'tiktok-short'
          : null;
  const parsedLink = parseYoutubeId(form.link);

  const openAdd = () => {
    setEditing(null);
    setForm(view === 'shorts' ? { ...emptyForm, subject: 'Generic' } : emptyForm);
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
    if (!linkKind) { setFormErr('Paste a YouTube video link (https://www.youtube.com/watch?v=...) or a TikTok video link (https://www.tiktok.com/@user/video/...).'); return; }
    setBusy(true);
    try {
      if (view === 'shorts') {
        if (editing) {
          const d: any = await api(`/api/tos/short-resources/${editing.id}`, { method: 'PATCH', body: form });
          setShorts((l) => l.map((v) => (v.id === editing.id ? { ...v, ...form,
            ...(linkKind === 'youtube'
              ? { youtubeUrl: `https://www.youtube.com/watch?v=${parseYoutubeId(form.link) || v.videoId}` }
              : { youtubeUrl: form.link.trim(), tiktokUrl: form.link.trim(), videoKind: 'tiktok' as const }),
            ...(d?.short || {}) } : v)));
        } else {
          const d: any = await api('/api/tos/short-resources', { method: 'POST', body: form });
          if (d?.short) setShorts((l) => [d.short, ...l]);
        }
      } else if (editing) {
        const d: any = await api(`/api/tos/video-resources/${editing.id}`, { method: 'PATCH', body: form });
        setVideos((l) => l.map((v) => (v.id === editing.id ? { ...v, ...form,
          ...(linkKind === 'youtube'
            ? { youtubeUrl: `https://www.youtube.com/watch?v=${parseYoutubeId(form.link) || v.videoId}` }
            : { youtubeUrl: form.link.trim(), tiktokUrl: form.link.trim(), videoKind: 'tiktok' as const }),
          ...(d?.video || {}) } : v)));
      } else {
        const d: any = await api('/api/tos/video-resources', { method: 'POST', body: form });
        if (d?.video) setVideos((l) => [d.video, ...l]);
      }
      // A TikTok share short link is resolved on the server (its video id
      // is behind a redirect), so refetch to show the resolved record.
      if (linkKind === 'tiktok-short') void load();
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
      if (view === 'shorts') {
        await api(`/api/tos/short-resources/${v.id}`, { method: 'DELETE' });
        setShorts((l) => l.filter((x) => x.id !== v.id));
      } else {
        await api(`/api/tos/video-resources/${v.id}`, { method: 'DELETE' });
        setVideos((l) => l.filter((x) => x.id !== v.id));
      }
      setConfirmId('');
      if (watching?.id === v.id) setWatching(null);
    } catch (e: any) {
      setFormErr(e?.message || 'Deleting the video failed.');
    } finally {
      setBusy(false);
    }
  };

  const runImportDry = async () => {
    setImportErr(''); setImportNote(''); setImportBusy(true);
    try {
      const d: any = await api('/api/tos/video-resources/bulk-import', { method: 'POST', body: { dryRun: true } });
      setImportPlan({ total: Number(d.total || 0), toAdd: Number(d.toAdd || 0), skipped: Number(d.skipped || 0), topics: d.topics || {} });
    } catch (e: any) {
      setImportErr(e?.message || 'The dry-run failed.');
    } finally { setImportBusy(false); }
  };

  const confirmImport = async () => {
    setImportErr(''); setImportBusy(true);
    try {
      const d: any = await api('/api/tos/video-resources/bulk-import', { method: 'POST', body: { dryRun: false } });
      setImportPlan(null);
      setImportNote(`Imported ${d.written} video${d.written === 1 ? '' : 's'}${d.skipped ? `, ${d.skipped} already in the library` : ''}.`);
      load();
    } catch (e: any) {
      setImportErr(e?.message || 'The import failed.');
    } finally { setImportBusy(false); }
  };

  const runDurationsDry = async () => {
    setDurErr(''); setDurNote(''); setDurBusy(true);
    try {
      const d: any = await api('/api/tos/video-resources/backfill-durations', { method: 'POST', body: { dryRun: true } });
      setDurPlan({ wouldUpdate: Number(d.wouldUpdate || 0), alreadyHave: Number(d.alreadyHave || 0), noneAvailable: Number(d.noneAvailable || 0) });
    } catch (e: any) {
      setDurErr(e?.message || 'The duration dry-run failed.');
    } finally { setDurBusy(false); }
  };

  const confirmDurations = async () => {
    setDurErr(''); setDurBusy(true);
    try {
      const d: any = await api('/api/tos/video-resources/backfill-durations', { method: 'POST', body: { dryRun: false } });
      setDurPlan(null);
      setDurNote(`Durations added to ${d.written} video${d.written === 1 ? '' : 's'}${d.noneAvailable ? `, ${d.noneAvailable} still without one on file` : ''}.`);
      load();
    } catch (e: any) {
      setDurErr(e?.message || 'The duration backfill failed.');
    } finally { setDurBusy(false); }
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
          <Plus className="w-4 h-4" /> {view === 'shorts' ? 'Add short' : 'Add video'}
        </button>
        {view === 'videos' && (
          <>
        <button
          onClick={runImportDry}
          disabled={importBusy}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-orange-500/60 text-sm font-extrabold text-orange-300 hover:bg-orange-500/10 transition-colors disabled:opacity-50"
        >
          <Download className="w-4 h-4" /> Import math starter pack
        </button>
        <button
          onClick={runDurationsDry}
          disabled={durBusy}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-white/15 text-sm font-extrabold text-slate-300 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50"
        >
          <Clock className="w-4 h-4" /> Add video durations
        </button>
          </>
        )}
        <p className="text-xs text-slate-500 ml-auto">
          {loading
            ? 'Loading…'
            : `${list.length} ${view === 'shorts' ? 'short' : 'video'}${list.length === 1 ? '' : 's'} · ${subjects.length || 0} categor${subjects.length === 1 ? 'y' : 'ies'}`}
        </p>
      </div>

      {importErr && (
        <p className="text-xs text-rose-300">{importErr}</p>
      )}
      {importNote && (
        <p className="text-xs text-emerald-300">{importNote}</p>
      )}
      {importPlan && (
        <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4 space-y-3">
          <div>
            <p className="text-sm font-extrabold text-white">Dry-run: {importPlan.toAdd} video{importPlan.toAdd === 1 ? '' : 's'} would be added</p>
            <p className="text-xs text-slate-400 mt-1">
              {importPlan.total} in the pack · {importPlan.skipped} already in the library and skipped. Nothing has been written yet.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {Object.entries(importPlan.topics).sort((a, b) => Number(b[1]) - Number(a[1])).map(([t, n]) => (
              <span key={t} className="px-2 py-1 rounded-lg bg-white/5 text-[11px] text-slate-300">{t} · {n}</span>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              onClick={confirmImport}
              disabled={importBusy}
              className="h-9 px-4 rounded-lg bg-orange-500 text-xs font-extrabold text-white hover:bg-orange-400 transition-colors disabled:opacity-50"
            >
              {importBusy ? 'Adding…' : `Add ${importPlan.toAdd} video${importPlan.toAdd === 1 ? '' : 's'}`}
            </button>
            <button
              onClick={() => setImportPlan(null)}
              className="h-9 px-4 rounded-lg border border-white/10 text-xs font-extrabold text-slate-300 hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {durErr && (<p className="text-xs text-rose-300">{durErr}</p>)}
      {durNote && (<p className="text-xs text-emerald-300">{durNote}</p>)}
      {durPlan && (
        <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4 space-y-3">
          <div>
            <p className="text-sm font-extrabold text-white">Dry-run: {durPlan.wouldUpdate} video{durPlan.wouldUpdate === 1 ? '' : 's'} would get a duration</p>
            <p className="text-xs text-slate-400 mt-1">
              {durPlan.alreadyHave} already have one · {durPlan.noneAvailable} have none on file yet. Nothing has been written yet.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={confirmDurations}
              disabled={durBusy}
              className="h-9 px-4 rounded-lg bg-orange-500 text-xs font-extrabold text-white hover:bg-orange-400 transition-colors disabled:opacity-50"
            >
              {durBusy ? 'Adding…' : `Add ${durPlan.wouldUpdate} duration${durPlan.wouldUpdate === 1 ? '' : 's'}`}
            </button>
            <button
              onClick={() => setDurPlan(null)}
              className="h-9 px-4 rounded-lg border border-white/10 text-xs font-extrabold text-slate-300 hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {/* Resources toggle (batch 43): stretched across the full
          width of the section. Platform videos here, platform study
          materials arriving in the next batch. */}
      <div className="grid grid-cols-3 rounded-xl border border-white/10 bg-white/5 p-1">
        {([
          ['videos', 'Video resources'],
          ['shorts', 'Shorts'],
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
                    {subjectLabel(s)}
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
              <h3 className="text-sm font-bold text-white mb-1">{view === 'shorts' ? 'No shorts yet' : 'No videos yet'}</h3>
              <p className="text-xs text-slate-400 mb-5 max-w-sm mx-auto">
                {view === 'shorts'
                  ? 'Add your first short: motivation, exam-prep tips, study hacks. Students swipe through them in a vertical feed under Resources > Shorts.'
                  : 'Add your first YouTube lesson. Students will find it under Resources &gt; Video classes on their portal, organised by subject.'}
              </p>
              <button
                onClick={openAdd}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors"
              >
                <Plus className="w-4 h-4" /> {view === 'shorts' ? 'Add the first short' : 'Add the first video'}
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
                      <BookOpen className="w-3 h-3" /> {subjectLabel(v.subject)}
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
        <div className="fixed inset-0 z-[70] flex justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain" onClick={() => setWatching(null)}>
          <div className="m-auto w-full max-w-3xl rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/5">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">{watching.topic}</h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {subjectLabel(watching.subject)}{(watching.examTypes || []).length ? ` · ${(watching.examTypes || []).join(' · ')}` : ''}
                </p>
              </div>
              <button onClick={() => setWatching(null)} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 shrink-0" aria-label="Close player">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                key={watching.videoId}
                src={watching.videoKind === 'tiktok' ? tiktokPlayerUrl(watching.videoId) : embedUrl(watching.videoId, true)}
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

      {/* Add / edit modal. Batch 197: the overlay centres the card with auto
          margins, not items-center, so a card taller than the window (the
          preview can do that) falls back to a scrollable top-aligned layout
          instead of pinning its top half above the viewport. Batch 42 form: exam types with check marks
          (multi-select), subject, required topic, short description, then the
          YouTube link with its live preview last. No title any more. */}
      {formOpen && (
        <div className="fixed inset-0 z-[70] flex justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain" onClick={() => !busy && setFormOpen(false)}>
          <div className="m-auto w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-orange-400" />
                {editing
                  ? (view === 'shorts' ? 'Edit short' : 'Edit video')
                  : (view === 'shorts' ? 'Add a short' : 'Add a video')}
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
                      {(view === 'shorts' ? ['Generic', ...SUBJECTS] : SUBJECTS).map((s) => <option key={s} value={s}>{subjectLabel(s)}</option>)}
                    </select>
                  </div>
                  {view === 'shorts' && (
                    <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                      General puts this short in front of every student on the exam programme, whatever subjects they offer. A subject keeps it for students who registered that subject.
                    </p>
                  )}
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
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Video link (YouTube or TikTok)</label>
                <input
                  value={form.link}
                  onChange={(e) => setForm((f) => ({ ...f, link: e.target.value }))}
                  placeholder="https://www.youtube.com/watch?v=... or a TikTok video link"
                  className={inputCls}
                  autoComplete="off"
                  spellCheck={false}
                />
                {form.link.trim() && !linkKind && (
                  <p className="mt-1.5 text-[11px] text-amber-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Not a video link yet. YouTube watch?v=, youtu.be and Shorts links work, and so do TikTok video links (tiktok.com/@user/video/...); playlist links do not.
                  </p>
                )}
              </div>

              {linkKind === 'youtube' && parsedLink && (
                <div>
                  <p className="text-[11px] font-bold text-slate-400 mb-1.5">Preview: this is exactly what students will see</p>
                  <div className="rounded-xl overflow-hidden border border-white/10 aspect-video bg-black">
                    <iframe
                      key={parsedLink}
                      src={embedUrl(parsedLink)}
                      title="Video preview"
                      className="w-full h-full pointer-events-none"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                </div>
              )}

              {linkKind === 'tiktok' && (
                <div>
                  <p className="text-[11px] font-bold text-slate-400 mb-1.5">Preview: this is exactly what students will see</p>
                  <div className="rounded-xl overflow-hidden border border-white/10 aspect-video bg-black">
                    <iframe
                      key={parseTikTokId(form.link) || 'tiktok'}
                      src={tiktokPlayerUrl(parseTikTokId(form.link) || '')}
                      title="Video preview"
                      className="w-full h-full pointer-events-none"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                </div>
              )}

              {linkKind === 'tiktok-short' && (
                <p className="text-[11px] text-slate-400">
                  TikTok share link detected. The player preview shows up after you save, once the server resolves the video id behind it.
                </p>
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
                  {busy ? 'Saving…' : editing ? 'Save changes' : view === 'shorts' ? 'Add short' : 'Add video'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default TosVideos;

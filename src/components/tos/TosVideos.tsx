import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MonitorPlay, Plus, Search, Play, Pencil, Trash2, X, CheckCircle2, Film, Check,
  GraduationCap, BookOpen, Download, Clock, FileText, Image as ImageIcon, Link2, Upload,
} from 'lucide-react';
import { api, fmtDate, inputCls } from './tosShared';
import { tiktokPlayerUrl } from '../../lib/videoLinks';

// Batch 195: the everyone-subject is stored as 'Generic' (legacy shorts and
// the server matching keep that value) but it reads to people as "General",
// so every place a subject name is SHOWN maps it. Nothing stored changes.
const subjectLabel = (s: string) => (s.trim().toLowerCase() === 'generic' ? 'General' : s);
import type { VideoResource, TosExamType, StudyMaterial } from '../../types';
import { uploadTosMaterialFile } from '../../lib/studyMaterialUpload';
import { MaterialViewer } from '../common/MaterialViewer';

/** Batch 210: a platform study material in the console. Students alone read
 *  these through their server route, and the only label on them is TOS:
 *  never a tutor's or an admin's name. */
export interface TosMaterial {
  id: string;
  title: string;
  topic?: string;
  subject: string;
  description?: string;
  materialType?: 'pdf' | 'image' | 'video';
  type?: 'pdf' | 'image' | 'video';
  examTypes?: string[];
  isGeneral?: boolean;
  files?: Array<{ url: string; name: string; sizeLabel?: string }>;
  videoUrl?: string;
  uploadedAt?: string;
  tutorName?: string;
}

const emptyMatForm = {
  materialType: 'pdf' as 'pdf' | 'image' | 'video',
  subject: 'Mathematics', topic: '', description: '',
  examTypes: [] as string[], isGeneral: false, videoUrl: '',
};

const matTypeLabel = (m: TosMaterial): string =>
  (m.materialType || m.type) === 'video' ? 'Video link'
  : (m.materialType || m.type) === 'image' ? 'Image' : 'PDF';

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
  // Starter packs (batch 166 for Mathematics, batch 240 for the science
// subjects): one-tap import of the curated libraries. Dry-run first; nothing
// writes until the admin taps the confirm button. This list must stay in
// step with SCIENCE_STARTER_PACK_SUBJECTS in src/server/data/scienceStarterPack.ts.
const SCIENCE_SUBJECTS = ['Physics', 'Chemistry', 'Biology', 'Agricultural Science', 'Further Mathematics', 'Geography', 'Technical Drawing', 'Food and Nutrition'];
  // Commercial starter packs (batch 247): same one-tap dry-run import flow.
  // This list must stay in step with COMMERCIAL_STARTER_PACK_SUBJECTS in
  // src/server/data/commercialStarterPack.ts.
  const COMMERCIAL_SUBJECTS = ['Economics', 'Commerce', 'Financial Accounting', 'Book Keeping', 'Marketing', 'Office Practice', 'Business Studies'];
  // Art starter packs (batch 248): same one-tap dry-run import flow.
  // This list must stay in step with ART_STARTER_PACK_SUBJECTS in
  // src/server/data/artStarterPack.ts.
  const ART_SUBJECTS = ['Government', 'Literature in English', 'Christian Religious Studies', 'Islamic Religious Studies', 'History', 'Visual Arts', 'Music', 'Sociology', 'Cultural and Creative Arts'];
  // English and Civic Education starter packs (batch 258): same one-tap
  // dry-run import flow. These lists must stay in step with
  // ENGLISH_STARTER_PACK_SUBJECTS / CIVIC_STARTER_PACK_SUBJECTS in
  // src/server/data/englishStarterPack.ts and civicStarterPack.ts.
  const ENGLISH_SUBJECTS = ['English Language'];
  const CIVIC_SUBJECTS = ['Civic Education'];
  // Math starter pack (batch 163): one-tap import of the curated library.
  // Dry-run first; nothing writes until the admin taps the confirm button.
  const [importPlan, setImportPlan] = useState<{ total: number; toAdd: number; skipped: number; topics: Record<string, number> } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importErr, setImportErr] = useState('');
  const [importNote, setImportNote] = useState('');
  const [importSubject, setImportSubject] = useState('Mathematics');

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

  // Batch 210: the platform's own study materials. Loaded the first time
  // their segment opens, then cached like the shorts list.
  const [materials, setMaterials] = useState<TosMaterial[]>([]);
  const [materialsLoaded, setMaterialsLoaded] = useState(false);
  const [matQuery, setMatQuery] = useState('');
  const [matSubjectFilter, setMatSubjectFilter] = useState('All');
  const [matExamFilter, setMatExamFilter] = useState('All');
  const [matFormOpen, setMatFormOpen] = useState(false);
  const [matEditing, setMatEditing] = useState<TosMaterial | null>(null);
  // Batch 293: every material card opens its full record for review.
  const [matDetails, setMatDetails] = useState<TosMaterial | null>(null);
  // Batch 294: the material the console is READING, not editing. One
  // click opens the shared inline viewer (the portals' system), and
  // viewStart remembers which file the details sheet asked for.
  const [viewing, setViewing] = useState<TosMaterial | null>(null);
  const [viewStart, setViewStart] = useState(0);
  const [matForm, setMatForm] = useState(emptyMatForm);
  const [matFormErr, setMatFormErr] = useState('');
  const [matBusy, setMatBusy] = useState(false);
  const [matConfirmId, setMatConfirmId] = useState('');
  const [matPicked, setMatPicked] = useState<File[]>([]);
  const [matSaved, setMatSaved] = useState<Array<{ url: string; name: string; sizeLabel?: string }>>([]);
  const [matUploadNote, setMatUploadNote] = useState('');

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

  // Batch 210: the materials list, fetched only when its segment first
  // opens so the videos tab never pays for it.
  const loadMaterials = useCallback(() => {
    setLoading(true);
    setErr('');
    api('/api/tos/tos-materials')
      .then((d: any) => {
        setMaterials(Array.isArray(d?.materials) ? d.materials : []);
        setMaterialsLoaded(true);
      })
      .catch((e: any) => setErr(e?.message || 'Loading the materials list failed.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (view === 'materials' && !materialsLoaded) loadMaterials();
  }, [view, materialsLoaded, loadMaterials]);

  // Batch 940: the video performance table (best performers first). Fetched
  // only when the videos segment is first opened, like the shorts and
  // materials lists, and read-only: it shows which lessons hold students
  // (views, average watch-through, completions) and the score the student
  // list ranks them by, so weak videos can be found and removed by hand.
  const [perfRows, setPerfRows] = useState<Array<any>>([]);
  const [perfLoaded, setPerfLoaded] = useState(false);
  const [perfErr, setPerfErr] = useState('');
  const loadPerf = useCallback(() => {
    setPerfErr('');
    api('/api/tos/video-performance')
      .then((d: any) => {
        setPerfRows(Array.isArray(d?.videos) ? d.videos : []);
        setPerfLoaded(true);
      })
      .catch((e: any) => setPerfErr(e?.message || 'Loading video performance failed.'));
  }, []);
  useEffect(() => {
    if (view === 'videos' && !perfLoaded) loadPerf();
  }, [view, perfLoaded, loadPerf]);

  const matSubjects = useMemo(
    () => Array.from(new Set<string>(materials.map((m) => String(m.subject || '')).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [materials],
  );

  const matShown = useMemo(() => {
    const q = matQuery.trim().toLowerCase();
    return materials.filter((m) => {
      if (matSubjectFilter !== 'All' && m.subject !== matSubjectFilter) return false;
      if (matExamFilter === 'General' && m.isGeneral !== true) return false;
      if (matExamFilter !== 'All' && matExamFilter !== 'General' && !(m.examTypes || []).includes(matExamFilter)) return false;
      if (!q) return true;
      return `${m.topic || ''} ${m.subject} ${(m.examTypes || []).join(' ')} ${m.description || ''}`.toLowerCase().includes(q);
    });
  }, [materials, matQuery, matSubjectFilter, matExamFilter]);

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
    if (!parsedLink) { setFormErr('Paste a YouTube video link, like https://www.youtube.com/watch?v=...'); return; }
    setBusy(true);
    try {
      if (view === 'shorts') {
        if (editing) {
          const d: any = await api(`/api/tos/short-resources/${editing.id}`, { method: 'PATCH', body: form });
          setShorts((l) => l.map((v) => (v.id === editing.id ? { ...v, ...form, youtubeUrl: `https://www.youtube.com/watch?v=${parseYoutubeId(form.link) || v.videoId}`, ...(d?.short || {}) } : v)));
        } else {
          const d: any = await api('/api/tos/short-resources', { method: 'POST', body: form });
          if (d?.short) setShorts((l) => [d.short, ...l]);
        }
      } else if (editing) {
        const d: any = await api(`/api/tos/video-resources/${editing.id}`, { method: 'PATCH', body: form });
        setVideos((l) => l.map((v) => (v.id === editing.id ? { ...v, ...form, youtubeUrl: `https://www.youtube.com/watch?v=${parseYoutubeId(form.link) || v.videoId}`, ...(d?.video || {}) } : v)));
      } else {
        const d: any = await api('/api/tos/video-resources', { method: 'POST', body: form });
        if (d?.video) setVideos((l) => [d.video, ...l]);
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
      const d: any = await api('/api/tos/video-resources/bulk-import', { method: 'POST', body: { dryRun: true, subject: importSubject } });
      setImportPlan({ total: Number(d.total || 0), toAdd: Number(d.toAdd || 0), skipped: Number(d.skipped || 0), topics: d.topics || {} });
    } catch (e: any) {
      setImportErr(e?.message || 'The dry-run failed.');
    } finally { setImportBusy(false); }
  };

  const confirmImport = async () => {
    setImportErr(''); setImportBusy(true);
    try {
      const d: any = await api('/api/tos/video-resources/bulk-import', { method: 'POST', body: { dryRun: false, subject: importSubject } });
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

  // ---- Study materials handlers (batch 210) ----
  const openMatAdd = () => {
    setMatEditing(null);
    setMatForm(emptyMatForm);
    setMatPicked([]);
    setMatSaved([]);
    setMatFormErr('');
    setMatUploadNote('');
    setMatFormOpen(true);
  };

  const openMatEdit = (m: TosMaterial) => {
    setMatEditing(m);
    setMatForm({
      materialType: (m.materialType || m.type || 'pdf') as 'pdf' | 'image' | 'video',
      subject: m.subject || 'Mathematics',
      topic: m.topic || '',
      description: m.description || '',
      examTypes: Array.isArray(m.examTypes) ? [...m.examTypes] : [],
      isGeneral: m.isGeneral === true,
      videoUrl: m.videoUrl || '',
    });
    setMatSaved(Array.isArray(m.files) ? [...m.files] : []);
    setMatPicked([]);
    setMatFormErr('');
    setMatUploadNote('');
    setMatFormOpen(true);
  };

  const toggleMatGeneral = () => {
    setMatForm((f) => (f.isGeneral ? { ...f, isGeneral: false } : { ...f, isGeneral: true, examTypes: [] }));
  };

  const toggleMatExam = (name: string) => {
    setMatForm((f) => ({
      ...f,
      isGeneral: false,
      examTypes: f.examTypes.includes(name)
        ? f.examTypes.filter((x) => x !== name)
        : [...f.examTypes, name],
    }));
  };

  const saveMat = async () => {
    setMatFormErr('');
    if (!matForm.topic.trim()) { setMatFormErr('Topic is required. It is the name students see on the material.'); return; }
    if (!matForm.subject) { setMatFormErr('Choose a subject.'); return; }
    if (!matForm.isGeneral && !matForm.examTypes.length) { setMatFormErr('Tag this material: pick General, or at least one exam type.'); return; }
    if (matForm.materialType === 'video' && !parseYoutubeId(matForm.videoUrl)) {
      setMatFormErr('Paste a YouTube video link, like https://www.youtube.com/watch?v=...');
      return;
    }
    setMatBusy(true);
    try {
      // New files upload first, one by one, with a plain progress note; a
      // failure aborts the save and nothing has been written server-side.
      const uploaded: Array<{ url: string; name: string; sizeLabel?: string }> = [];
      if (matForm.materialType !== 'video') {
        for (let i = 0; i < matPicked.length; i++) {
          setMatUploadNote(`Uploading file ${i + 1} of ${matPicked.length}…`);
          uploaded.push(await uploadTosMaterialFile(matPicked[i]));
        }
      }
      setMatUploadNote('');
      const files = matForm.materialType === 'video' ? [] : [...matSaved, ...uploaded];
      const body: any = { ...matForm, files };
      if (matForm.materialType === 'video') body.videoUrl = matForm.videoUrl; else delete body.videoUrl;
      if (matEditing) {
        await api(`/api/tos/tos-materials/${matEditing.id}`, { method: 'PATCH', body });
        setMaterials((l) => l.map((m) => (m.id === matEditing.id
          ? { ...m, ...body, title: matForm.topic, files: files.length ? files : m.files }
          : m)));
      } else {
        const d: any = await api('/api/tos/tos-materials', { method: 'POST', body });
        if (d?.material) setMaterials((l) => [d.material, ...l]);
      }
      setMatFormOpen(false);
      setMatEditing(null);
      setMatForm(emptyMatForm);
      setMatPicked([]);
      setMatSaved([]);
    } catch (e: any) {
      setMatFormErr(e?.message || 'Saving the material failed.');
    } finally {
      setMatBusy(false);
      setMatUploadNote('');
    }
  };

  const removeMat = async (m: TosMaterial) => {
    setMatFormErr('');
    setMatBusy(true);
    try {
      await api(`/api/tos/tos-materials/${m.id}`, { method: 'DELETE' });
      setMaterials((l) => l.filter((x) => x.id !== m.id));
      setMatConfirmId('');
    } catch (e: any) {
      setMatFormErr(e?.message || 'Deleting the material failed.');
    } finally {
      setMatBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar: refresh + add on the left, the Exams registry button in the
          top-right corner of the section. */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={view === 'materials' ? openMatAdd : openAdd}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" /> {view === 'materials' ? 'Add material' : view === 'shorts' ? 'Add short' : 'Add video'}
        </button>
        {/* Batch 937: these three no longer unmount on a tab switch; they hide
            with CSS instead. React's deletion pass crashed with NotFoundError
            whenever the switch removed them one by one from the toolbar
            (leaving Resources unmounts the whole toolbar in one piece and was
            always clean), so a view switch must not take them out of the DOM. */}
        <div className={view === 'videos' ? 'contents' : 'hidden'}>
        <select
          value={importSubject}
          onChange={(e) => setImportSubject(e.target.value)}
          className="h-10 rounded-xl border border-white/15 bg-slate-900 px-3 text-sm font-bold text-slate-200 outline-none focus:border-orange-500/60"
          aria-label="Starter pack subject"
        >
          <option value="Mathematics">Mathematics</option>
          {SCIENCE_SUBJECTS.map((subj) => (
            <option key={subj} value={subj}>{subj}</option>
          ))}
          {COMMERCIAL_SUBJECTS.map((subj) => (
            <option key={subj} value={subj}>{subj}</option>
          ))}
          {ENGLISH_SUBJECTS.map((subj) => (
            <option key={subj} value={subj}>{subj}</option>
          ))}
          {CIVIC_SUBJECTS.map((subj) => (
            <option key={subj} value={subj}>{subj}</option>
          ))}
          {ART_SUBJECTS.map((subj) => (
            <option key={subj} value={subj}>{subj}</option>
          ))}
        </select>
        <button
          onClick={runImportDry}
          disabled={importBusy}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-orange-500/60 text-sm font-extrabold text-orange-300 hover:bg-orange-500/10 transition-colors disabled:opacity-50"
        >
          <Download className="w-4 h-4" /> {importSubject === 'Mathematics' ? 'Import math starter pack' : `Import ${importSubject} videos`}
        </button>
        <button
          onClick={runDurationsDry}
          disabled={durBusy}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-white/15 text-sm font-extrabold text-slate-300 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50"
        >
          <Clock className="w-4 h-4" /> Add video durations
        </button>
        </div>
        <p className="text-xs text-slate-500 ml-auto">
          {loading
            ? 'Loading…'
            : view === 'materials'
              ? `${materials.length} material${materials.length === 1 ? '' : 's'} · ${matSubjects.length || 0} categor${matSubjects.length === 1 ? 'y' : 'ies'}`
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
            <p className="text-sm font-extrabold text-white">Dry-run for {importSubject}: {importPlan.toAdd} video{importPlan.toAdd === 1 ? '' : 's'} would be added</p>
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
          <button onClick={view === 'materials' ? loadMaterials : load} className="underline underline-offset-2 hover:text-white">Retry</button>
        </div>
      )}

      {view === 'materials' ? (
        /* Study materials (batch 210): the platform's own materials. Only
           students ever see them, filtered to their registered exam type
           and subject, and every one of them is labelled TOS on the student
           side, never a person's name. */
        <div className="space-y-4">
          {!loading && !err && materials.length > 0 && (
            <div className="space-y-3">
              <div className="flex gap-1.5 flex-wrap">
                {['All', 'General', ...exams.map((e) => e.name)].map((name) => (
                  <button
                    key={name}
                    onClick={() => setMatExamFilter(name)}
                    className={`inline-flex items-center gap-1 h-8 px-3.5 rounded-full text-xs font-bold transition-colors border ${
                      matExamFilter === name
                        ? 'bg-orange-500 text-white border-transparent'
                        : 'text-slate-300 border-white/10 bg-white/5 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {name === 'General' ? <BookOpen className={`w-3.5 h-3.5 ${matExamFilter === name ? 'text-white' : 'text-orange-400'}`} /> : <GraduationCap className={`w-3.5 h-3.5 ${matExamFilter === name ? 'text-white' : 'text-orange-400'}`} />}
                    {name}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {['All', ...matSubjects].map((s) => (
                  <button
                    key={s}
                    onClick={() => setMatSubjectFilter(s)}
                    className={`h-8 px-3.5 rounded-full text-xs font-bold transition-colors border ${
                      matSubjectFilter === s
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
                  value={matQuery}
                  onChange={(e) => setMatQuery(e.target.value)}
                  placeholder="Search by topic, subject or exam"
                  className={`${inputCls} pl-9`}
                  aria-label="Search study materials"
                />
              </div>
            </div>
          )}

          {loading && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
                  <div className="h-3.5 w-3/4 rounded bg-white/5" />
                  <div className="h-3 w-1/3 rounded bg-white/5" />
                  <div className="h-3 w-1/2 rounded bg-white/5" />
                </div>
              ))}
            </div>
          )}

          {!loading && !err && materials.length === 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-500/15 border border-orange-500/30 grid place-items-center mb-4">
                <BookOpen className="w-6 h-6 text-orange-400" />
              </div>
              <h3 className="text-sm font-bold text-white mb-1">No study materials yet</h3>
              <p className="text-xs text-slate-400 mb-5 max-w-sm mx-auto">
                Add the platform's first material. Students see only what matches the exam type and subject they registered for, and every material carries the TOS label.
              </p>
              <button
                onClick={openMatAdd}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors"
              >
                <Plus className="w-4 h-4" /> Add the first material
              </button>
            </div>
          )}

          {!loading && matShown.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {matShown.map((m) => (
                <div key={m.id} onClick={() => { setViewing(m); setViewStart(0); }} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex flex-col gap-2 hover:border-white/20 transition-colors cursor-pointer">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center h-6 px-2 rounded-full bg-orange-500/10 border border-orange-500/25 text-[10px] font-extrabold text-orange-300">
                      <BookOpen className="w-3 h-3 mr-1" /> {subjectLabel(m.subject)}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-slate-300">
                        {matTypeLabel(m) === 'Video link' ? <Play className="w-3 h-3" /> : matTypeLabel(m) === 'Image' ? <ImageIcon className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                        {matTypeLabel(m)}
                        {m.files && m.files.length > 1 ? ` · ${m.files.length}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setMatDetails(m); }}
                        aria-label="Material details and edit"
                        className="w-6 h-6 rounded-full grid place-items-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-white leading-snug line-clamp-2">{m.topic || m.title}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {m.isGeneral ? (
                      <span className="inline-flex items-center h-5 px-2 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-extrabold text-emerald-300">
                        <BookOpen className="w-3 h-3 mr-1" /> General · every student
                      </span>
                    ) : (m.examTypes || []).map((t) => (
                      <span key={t} className="inline-flex items-center h-5 px-2 rounded-full bg-orange-500/10 border border-orange-500/25 text-[10px] font-extrabold text-orange-300">
                        <GraduationCap className="w-3 h-3 mr-1" /> {t}
                      </span>
                    ))}
                  </div>
                  {m.description && <p className="text-[11px] text-slate-500 line-clamp-2">{m.description}</p>}
                  <p className="text-[11px] text-slate-500 truncate">
                    {m.files && m.files.length ? m.files.map((f) => f.name).join(', ') : ''}Added {fmtDate(m.uploadedAt)}
                  </p>
                  <div className="mt-auto flex items-center gap-2 pt-2" onClick={(e) => e.stopPropagation()}>
                    {m.materialType === 'video' && m.videoUrl ? (
                      <a
                        href={m.videoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-orange-500/15 border border-orange-500/30 text-xs font-bold text-orange-300 hover:bg-orange-500/25 transition-colors"
                      >
                        <Link2 className="w-3.5 h-3.5" /> Open
                      </a>
                    ) : null}
                    <button
                      onClick={() => openMatEdit(m)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-xs font-semibold text-slate-300 hover:bg-white/10 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                    {matConfirmId === m.id ? (
                      <span className="ml-auto inline-flex items-center gap-1.5">
                        <button
                          onClick={() => removeMat(m)}
                          disabled={matBusy}
                          className="h-8 px-3 rounded-lg bg-rose-600 text-xs font-bold text-white hover:bg-rose-500 transition-colors disabled:opacity-50"
                        >
                          Delete for good
                        </button>
                        <button
                          onClick={() => setMatConfirmId('')}
                          className="h-8 px-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
                        >
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setMatConfirmId(m.id)}
                        title="Delete this material"
                        className="ml-auto inline-flex items-center justify-center w-8 h-8 rounded-lg border border-white/10 bg-white/5 text-slate-500 hover:text-rose-300 hover:border-rose-500/40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && !err && materials.length > 0 && matShown.length === 0 && (
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
              <p className="text-sm font-bold text-white">No materials match</p>
              <p className="text-xs text-slate-400 mt-1">Try another subject, exam or clear the search.</p>
            </div>
          )}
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
        <div className={view === 'videos' ? 'contents' : 'hidden'}>
<div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Play className="w-4 h-4 text-orange-400" /> Video performance
            </h3>
            <button
              onClick={loadPerf}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-xs font-semibold text-slate-300 hover:bg-white/10 transition-colors"
            >
              Refresh
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">
            Best performers first, the order students see. Watch-through counts most, completions next, views least; brand-new videos stay visible while they gather their first viewers.
          </p>
          {perfErr ? (
            <p className="text-xs text-rose-300">{perfErr}</p>
          ) : !perfLoaded ? (
            <p className="text-xs text-slate-500">Loading…</p>
          ) : perfRows.length === 0 ? (
            <p className="text-xs text-slate-500">No videos on the registry yet.</p>
          ) : (
            <div className="space-y-1.5">
              <div className="grid grid-cols-[1.4rem_1fr_5.5rem_4rem_5rem_5rem] gap-2 px-2 text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                <span>#</span><span>Lesson</span><span>Subject</span><span className="text-right">Views</span><span className="text-right">Watch</span><span className="text-right">Done</span>
              </div>
              {perfRows.slice(0, 40).map((r: any, i: number) => (
                <div key={r.id || i} className="grid grid-cols-[1.4rem_1fr_5.5rem_4rem_5rem_5rem] gap-2 px-2 py-2 rounded-lg bg-white/[0.02] border border-white/5 items-center">
                  <span className="text-xs font-extrabold text-slate-500">{i + 1}</span>
                  <span className="text-xs font-bold text-white truncate" title={r.topic}>{r.topic || 'Untitled'}</span>
                  <span className="text-[11px] text-slate-400 truncate">{subjectLabel(String(r.subject || ''))}</span>
                  <span className="text-[11px] text-slate-300 text-right">{Number(r.views) || 0}</span>
                  <span className={`text-[11px] text-right ${Number(r.avgWatchPct) >= 60 ? 'text-emerald-300' : Number(r.avgWatchPct) >= 30 ? 'text-amber-300' : 'text-rose-300'}`}>{Number(r.avgWatchPct) || 0}%</span>
                  <span className={`text-[11px] text-right ${Number(r.completionPct) >= 30 ? 'text-emerald-300' : Number(r.completionPct) >= 10 ? 'text-amber-300' : 'text-rose-300'}`}>{Number(r.completionPct) || 0}%</span>
                </div>
              ))}
              {perfRows.length > 40 && (
                <p className="text-[11px] text-slate-500 px-2 pt-1">Showing the top 40 of {perfRows.length} videos.</p>
              )}
            </div>
          )}
        </div>
        </div>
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

      {/* Material details (batch 293): the whole record in one sheet — subject,
          type, exam reach, the full description and every file with its own
          open link — so the console can review exactly what students receive.
          The row's buttons keep their own handlers. */}
      {matDetails && (
        <div className="fixed inset-0 z-[70] flex justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain" onClick={() => setMatDetails(null)}>
          <div className="m-auto w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-orange-400 shrink-0" />
                <span className="truncate">{matDetails.topic || matDetails.title}</span>
              </h3>
              <button onClick={() => setMatDetails(null)} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 shrink-0" aria-label="Close details">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex flex-wrap gap-1.5">
                <span className="inline-flex items-center h-6 px-2 rounded-full bg-orange-500/10 border border-orange-500/25 text-[10px] font-extrabold text-orange-300">
                  <BookOpen className="w-3 h-3 mr-1" /> {subjectLabel(matDetails.subject)}
                </span>
                <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-slate-300">
                  {matTypeLabel(matDetails) === 'Video link' ? <Play className="w-3 h-3" /> : matTypeLabel(matDetails) === 'Image' ? <ImageIcon className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                  {matTypeLabel(matDetails)}
                </span>
                {matDetails.isGeneral ? (
                  <span className="inline-flex items-center h-6 px-2 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[10px] font-extrabold text-emerald-300">General · every student</span>
                ) : (matDetails.examTypes || []).map((t) => (
                  <span key={t} className="inline-flex items-center h-6 px-2 rounded-full bg-orange-500/10 border border-orange-500/25 text-[10px] font-extrabold text-orange-300">
                    <GraduationCap className="w-3 h-3 mr-1" /> {t}
                  </span>
                ))}
              </div>
              {matDetails.description && (
                <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap">{matDetails.description}</p>
              )}
              {matDetails.materialType === 'video' && matDetails.videoUrl ? (
                <div>
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide mb-1.5">Video link</p>
                  <button
                    onClick={() => { const m = matDetails; setMatDetails(null); setViewing(m); setViewStart(0); }}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-orange-500/15 border border-orange-500/30 text-xs font-bold text-orange-300 hover:bg-orange-500/25 transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" /> Play in the viewer
                  </button>
                </div>
              ) : null}
              {matDetails.files && matDetails.files.length > 0 ? (
                <div>
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide mb-1.5">Files · {matDetails.files.length}</p>
                  <div className="space-y-1.5">
                    {matDetails.files.map((f, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                        <span className="text-xs text-slate-200 truncate">{f.name}</span>
                        <button
                          onClick={() => { const m = matDetails; setMatDetails(null); setViewing(m); setViewStart(i); }}
                          aria-label={`Open ${f.name} in the viewer`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-orange-300 hover:text-orange-200 shrink-0 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" /> View
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              <p className="text-[11px] text-slate-500">Added {fmtDate(matDetails.uploadedAt)}</p>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-white/5">
              <button
                onClick={() => { const m = matDetails; setMatDetails(null); openMatEdit(m); }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-white/10 bg-white/5 text-xs font-semibold text-slate-300 hover:bg-white/10 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" /> Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch 294: the inline viewer, the same system the portals read
          materials with. PDFs render on canvas, images fill the screen and
          videos play under the shield; nothing leaves the app. */}
      {viewing && (
        <MaterialViewer
          material={{ ...viewing, type: viewing.materialType || viewing.type } as unknown as StudyMaterial}
          startFileIndex={viewStart}
          onClose={() => { setViewing(null); setViewStart(0); }}
        />
      )}

      {/* Study-material form (batch 210): material kind, visibility (General
          or exam chips), subject, topic, description, then the files or the
          YouTube link. Nothing is written until the save click, and file
          uploads run first so a failed upload never writes a half material. */}
      {matFormOpen && (
        <div className="fixed inset-0 z-[70] flex justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto overscroll-contain" onClick={() => !matBusy && setMatFormOpen(false)}>
          <div className="m-auto w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-orange-400" />
                {matEditing ? 'Edit material' : 'Add a material'}
              </h3>
              <button onClick={() => !matBusy && setMatFormOpen(false)} className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5" aria-label="Close form">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Material kind</label>
                <div className="flex gap-1.5">
                  {([['pdf', 'PDF', <FileText key="f" className="w-3.5 h-3.5" />], ['image', 'Image', <ImageIcon key="i" className="w-3.5 h-3.5" />], ['video', 'Video link', <Link2 key="v" className="w-3.5 h-3.5" />]] as const).map(([kind, label, icon]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setMatForm((f) => ({ ...f, materialType: kind }))}
                      className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-xs font-extrabold transition-all border ${
                        matForm.materialType === kind
                          ? 'bg-orange-500 text-white border-orange-400'
                          : 'text-slate-300 border-white/10 bg-white/5 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {icon} {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Who sees it</label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={toggleMatGeneral}
                    className={`inline-flex items-center gap-1 h-9 px-3.5 rounded-xl text-xs font-extrabold transition-all border ${
                      matForm.isGeneral
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'text-slate-300 border-white/10 bg-white/5 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {matForm.isGeneral && <Check className="w-3.5 h-3.5" />} General
                  </button>
                  {exams.map((ex) => {
                    const on = matForm.examTypes.includes(ex.name);
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => toggleMatExam(ex.name)}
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
                <p className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                  General shows the material to every student. Exam types show it only to students registered for that exam AND this subject.
                </p>
                {!exams.length && (
                  <p className="mt-1.5 text-[11px] text-amber-300">
                    The exam list could not load or is empty. Register exams first, or tag this material General.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Subject</label>
                  <div className="relative">
                    <GraduationCap className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
                    <select
                      value={matForm.subject}
                      onChange={(e) => setMatForm((f) => ({ ...f, subject: e.target.value }))}
                      className={`${inputCls} pl-9`}
                    >
                      {SUBJECTS.map((s) => <option key={s} value={s}>{subjectLabel(s)}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">Topic (required)</label>
                  <input
                    value={matForm.topic}
                    onChange={(e) => setMatForm((f) => ({ ...f, topic: e.target.value }))}
                    placeholder="e.g. Photosynthesis handout"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                  Short description <span className="text-slate-600">({matForm.description.length}/280)</span>
                </label>
                <textarea
                  value={matForm.description}
                  onChange={(e) => setMatForm((f) => ({ ...f, description: e.target.value.slice(0, 280) }))}
                  placeholder="One line students read before they open it"
                  className={`${inputCls} min-h-[72px] resize-none`}
                />
              </div>

              {matForm.materialType === 'video' ? (
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">YouTube link</label>
                  <input
                    value={matForm.videoUrl}
                    onChange={(e) => setMatForm((f) => ({ ...f, videoUrl: e.target.value }))}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className={inputCls}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {matForm.videoUrl.trim() && !parseYoutubeId(matForm.videoUrl) && (
                    <p className="mt-1.5 text-[11px] text-amber-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Not a single YouTube video link yet. watch?v= links, youtu.be links and Shorts all work.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                    {matForm.materialType === 'pdf' ? 'PDF files' : 'Image files'}
                  </label>
                  <input
                    type="file"
                    multiple
                    accept={matForm.materialType === 'pdf' ? 'application/pdf,.pdf' : 'image/*'}
                    onChange={(e) => setMatPicked(Array.from(e.target.files || []))}
                    className="block w-full text-xs text-slate-300 file:mr-3 file:h-9 file:px-4 file:rounded-xl file:border-0 file:bg-orange-500 file:text-white file:text-xs file:font-extrabold file:cursor-pointer cursor-pointer"
                  />
                  {(matSaved.length > 0 || matPicked.length > 0) && (
                    <div className="mt-2 space-y-1.5">
                      {matSaved.map((f, i) => (
                        <div key={`s${i}`} className="flex items-center gap-2 text-[11px] text-slate-300 bg-white/5 border border-white/10 rounded-lg px-2.5 h-8">
                          <FileText className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                          <span className="truncate flex-1">{f.name}{f.sizeLabel ? ` · ${f.sizeLabel}` : ''}</span>
                          <button type="button" onClick={() => setMatSaved((l) => l.filter((_, j) => j !== i))} className="text-slate-500 hover:text-rose-300 shrink-0" aria-label={`Remove ${f.name}`}>
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      {matPicked.map((f, i) => (
                        <div key={`p${i}`} className="flex items-center gap-2 text-[11px] text-orange-300 bg-orange-500/5 border border-orange-500/20 rounded-lg px-2.5 h-8">
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate flex-1">{f.name}</span>
                          <button type="button" onClick={() => setMatPicked((l) => l.filter((_, j) => j !== i))} className="text-orange-400 hover:text-rose-300 shrink-0" aria-label={`Remove ${f.name}`}>
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {matUploadNote && <p className="mt-2 text-[11px] text-amber-300">{matUploadNote}</p>}
                </div>
              )}

              {matFormErr && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-100">{matFormErr}</div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  onClick={() => setMatFormOpen(false)}
                  disabled={matBusy}
                  className="h-10 px-4 rounded-xl border border-white/10 bg-white/5 text-sm font-semibold text-slate-300 hover:bg-white/10 transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={saveMat}
                  disabled={matBusy || !matForm.topic.trim() || (!matForm.isGeneral && !matForm.examTypes.length)}
                  className="h-10 px-5 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {matBusy ? (matUploadNote ? 'Uploading…' : 'Saving…') : matEditing ? 'Save changes' : 'Add material'}
                </button>
              </div>
            </div>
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
                      className="w-full h-full pointer-events-none"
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

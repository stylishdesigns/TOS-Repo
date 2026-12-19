import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getAuth } from 'firebase/auth';
import {
  Search,
  BookOpen,
  User,
  X,
  WifiOff,
  PlayCircle,
  Star,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { Student, StudyMaterial } from '../../../../types';
import { useApp } from '../../../../context/AppContext';
import { MaterialViewer } from '../../../common/MaterialViewer';
import { subjectKey } from '../../../../lib/subjectFamilies';
import { groupSubjectRows, topicDiffersFromTitle, type SubjectSummary } from '../../../../lib/materialGroups';

export { groupSubjectRows, topicDiffersFromTitle };
export type { SubjectSummary };

/**
 * Batch 931: the section opens on SUBJECT CARDS, one card per subject that
 * holds materials on the shown side. Tapping a card opens the taller
 * bottom-sheet splash for that subject, which carries the familiar material
 * cards and the server pagination inside it (a subject can hold 20-40
 * materials, so the pager moved in here and the endless scroll is gone).
 *
 * The splash-return rule: opening a material from the splash shows the
 * centred popup ON TOP of the splash; closing it lands back on the splash
 * with its page still held. The splash only closes when the student closes
 * it themselves.
 *
 * The two sides look different on purpose: Personal cards take the
 * facility's subject palette and its tutors' names, Library cards are orange
 * (the colour set aside for TOS's own things) and carry a small Library chip.
 * The platform's name still never renders on a facility surface; the chip
 * and the colour carry the difference.
 *
 * One title system on both sides: the topic line shows only when the topic
 * says something the title does not, so the Library stops printing the same
 * name twice.
 */

/** One small type label per file on a material (batch 43, fixed in batch
 *  45). The type is read from each saved file's extension: first from the
 *  file name, then from the upload URL (some uploads kept a name without an
 *  extension, so the URL is what usually answers), and only then from the
 *  material's stamped type and the tutor's category. Cloudinary strips the
 *  extension from stored names, which is why name-only matching mislabelled
 *  image-only materials as Notes and mixed materials as PDF-only. */
const FILE_TYPES: Record<string, string> = {
  pdf: 'PDF', doc: 'DOCX', docx: 'DOCX', ppt: 'Slides', pptx: 'Slides',
  jpg: 'Image', jpeg: 'Image', png: 'Image', webp: 'Image', gif: 'Image',
  mp4: 'Video', webm: 'Video', mov: 'Video', mkv: 'Video', avi: 'Video',
};

const extOf = (raw: string): string => {
  const s = String(raw || '').split(/[?#]/)[0];
  const m = s.match(/\.([a-zA-Z0-9]{1,5})$/);
  return m ? m[1].toLowerCase() : '';
};

const typeOfFile = (name: string, url: string, fallback: string): string => {
  const ext = extOf(name) || extOf(url);
  return FILE_TYPES[ext] || fallback;
};

const typeLabelOfMaterial = (m: StudyMaterial): string => {
  if (m.type === 'video') return 'Video link';
  if (m.type === 'image') return 'Image';
  if (m.type === 'pdf') return 'PDF';
  return m.fileType || 'File';
};

export const materialTypes = (m: StudyMaterial): string[] => {
  const out = new Set<string>();
  const byType = typeLabelOfMaterial(m);
  if (Array.isArray(m.files) && m.files.length) {
    m.files.forEach((f) => out.add(typeOfFile(f.name, f.url, byType)));
  } else {
    out.add(byType);
  }
  // Batch 178: a pasted video link rides along with the files, so it gets its
  // own tag here whether or not the material also carries PDFs and images.
  if (m.videoUrl) out.add('Video link');
  return Array.from(out);
};

export const SUBJECT_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  Mathematics: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  Physics: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  'English Language': { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  Chemistry: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  Biology: { bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' },
  'Further Mathematics': { bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' },
  General: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
};

/** One cached page per subject: what the server sent for one subject at one
 *  page number, plus whether a next page exists and how many the subject
 *  holds. Pagination stays decided on the server (batch 45). The library
 *  side holds its whole filtered list, so the browser slices its pages. */
interface SubjectPage { page: number; materials: StudyMaterial[]; hasMore: boolean; total: number; }
interface MaterialCache { centreId: string; subjects: SubjectSummary[]; tosMaterials: StudyMaterial[]; pages: Record<string, SubjectPage>; }
let cache: MaterialCache | null = null;
const PAGE_SIZE = 10;

interface StudyMaterialsSectionProps {
  student: Student;
  initialSubject?: string | null;
  onSwitchToTimetable?: () => void;
  /** Retired in batch 931: the subject cards are the picker now, so the
   *  shared dropdown prop stays accepted for the parent's signature but the
   *  section no longer renders or consumes it. Video classes keeps its own
   *  subject dropdown. */
  subject?: string;
  onSubjectChange?: (next: string) => void;
  /** Retired with the dropdown; the Library's subject gating happens on the
   *  server against the student's own registration. */
  registeredSubjects?: string[];
}

export const StudyMaterialsSection: React.FC<StudyMaterialsSectionProps> = ({
  student,
  onSwitchToTimetable,
}) => {
  const { addToast, activeCentreId } = useApp() as any;

  // Batch 293: the module cache paints a re-entry instantly and the silent
  // refresh behind it keeps the lists honest.
  const [subjects, setSubjects] = useState<SubjectSummary[]>(cache && cache.centreId === String(student.centreId || activeCentreId || '') ? cache.subjects : []);
  const [tosMaterials, setTosMaterials] = useState<StudyMaterial[]>(cache && cache.centreId === String(student.centreId || activeCentreId || '') ? cache.tosMaterials : []);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<StudyMaterial[] | null>(null);
  const [readingMaterial, setReadingMaterial] = useState<StudyMaterial | null>(null);
  const [viewing, setViewing] = useState<StudyMaterial | null>(null);
  const [loading, setLoading] = useState(!(cache && cache.centreId === String(student.centreId || activeCentreId || '')));
  const [err, setErr] = useState('');
  // Batch 290: a student's own favourites for study materials, loaded once
  // from the server and toggled optimistically with a toast both ways.
  const [favMaterials, setFavMaterials] = useState<Set<string>>(new Set());
  const [favsOpen, setFavsOpen] = useState(false);
  // Batch 321: newest/oldest inside the favourites popup.
  const [favSort, setFavSort] = useState<'newest' | 'oldest'>('newest');
  // Batch 929: the Personal | Library toggle.
  const [sourceView, setSourceView] = useState<'personal' | 'library'>('personal');
  // Batch 931: the open subject splash and its page. The splash is the
  // subject's bottom sheet; it stays mounted under the centred material
  // popups so closing one lands back here.
  const [splashSubject, setSplashSubject] = useState<string | null>(null);
  const [splashPage, setSplashPage] = useState<SubjectPage | null>(null);
  const [libPage, setLibPage] = useState(1);
  const [paging, setPaging] = useState(false);

  const centreId = String(student.centreId || activeCentreId || '');

  const fetchSubjects = useCallback(async (mode: 'full' | 'silent') => {
    const user = getAuth().currentUser;
    if (!user) {
      setErr('You are signed out. Sign in again to continue.');
      if (mode === 'full') setLoading(false);
      return;
    }
    if (mode === 'full') { setLoading(true); setErr(''); }
    try {
      const token = await user.getIdToken();
      const r = await fetch(`/api/student/study-materials/subjects?centreId=${encodeURIComponent(centreId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error('Could not load the study materials. Pull down to retry.');
      const d: any = await r.json().catch(() => null);
      const list: SubjectSummary[] = Array.isArray(d?.subjects) ? d.subjects : [];
      setSubjects(list);
      cache = { centreId, subjects: list, tosMaterials: (cache && cache.centreId === centreId ? cache.tosMaterials : []), pages: (cache && cache.centreId === centreId ? cache.pages : {}) };
      setErr('');
    } catch (e: any) {
      if (mode !== 'silent') setErr(e?.message || 'Could not load the study materials. Pull down to retry.');
    } finally {
      if (mode === 'full') setLoading(false);
    }
  }, [centreId]);

  // The Library list arrives whole (the server filters it to this student's
  // programmes and registration), so the browser groups and pages it itself.
  const fetchTos = useCallback(async (mode: 'full' | 'silent') => {
    const user = getAuth().currentUser;
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const r = await fetch('/api/student/tos-materials', { headers: { Authorization: `Bearer ${token}` } });
      const d: any = r.ok ? await r.json().catch(() => null) : null;
      const list = Array.isArray(d?.materials) ? d.materials : [];
      setTosMaterials(list);
      if (cache && cache.centreId === centreId) cache = { ...cache, tosMaterials: list };
    } catch { /* the Library half stays quiet when it fails */ }
  }, [centreId]);

  // First open: paint the cached lists instantly, then refresh silently.
  // A cold open runs the full load so the first paint has data to show.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      const warm = cache && cache.centreId === centreId;
      void Promise.all([fetchSubjects(warm ? 'silent' : 'full'), fetchTos('silent')]);
    }
  }, [centreId, fetchSubjects, fetchTos]);

  // One subject's page from the server. The splash paints the cached page
  // first and this refreshes the same page behind it, so a re-open never
  // flashes empty.
  const fetchSubjectPage = useCallback(async (subject: string, nextPage: number, mode: 'full' | 'page' | 'silent') => {
    const user = getAuth().currentUser;
    if (!user) {
      setErr('You are signed out. Sign in again to continue.');
      setPaging(false);
      return;
    }
    if (mode === 'page') setPaging(true);
    try {
      const token = await user.getIdToken();
      const qs = new URLSearchParams({ centreId, page: String(nextPage), limit: String(PAGE_SIZE), subject });
      const r = await fetch(`/api/student/study-materials?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error('Could not load the study materials. Pull down to retry.');
      const data: any = await r.json().catch(() => null);
      const list = Array.isArray(data?.materials) ? data.materials : [];
      const next: SubjectPage = { page: nextPage, materials: list, hasMore: !!data?.hasMore, total: Number(data?.total || list.length) };
      setSplashPage(next);
      if (cache && cache.centreId === centreId) cache = { ...cache, pages: { ...cache.pages, [subject]: next } };
      setErr('');
    } catch (e: any) {
      if (mode !== 'silent') setErr(e?.message || 'Could not load the study materials. Pull down to retry.');
    } finally {
      if (mode === 'page') setPaging(false);
    }
  }, [centreId]);

  // Search: the Library filters its own list; the centre's side asks the
  // server (batch 931), which hands back matches instead of a page, so a
  // match can never sit behind pagination. Quiet while it waits.
  const searchTimer = useRef<number | null>(null);
  useEffect(() => {
    const q = searchQuery.trim();
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    if (!q) { setSearchResults(null); return; }
    if (sourceView === 'library') { setSearchResults(null); return; }
    searchTimer.current = window.setTimeout(async () => {
      const user = getAuth().currentUser;
      if (!user) return;
      try {
        const token = await user.getIdToken();
        const qs = new URLSearchParams({ centreId, q, page: '1', limit: '50' });
        const r = await fetch(`/api/student/study-materials?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const d: any = r.ok ? await r.json().catch(() => null) : null;
        setSearchResults(Array.isArray(d?.materials) ? d.materials : []);
      } catch { setSearchResults([]); }
      finally { /* quiet */ }
    }, 300);
    return () => { if (searchTimer.current) window.clearTimeout(searchTimer.current); };
  }, [searchQuery, sourceView, centreId]);

  // The card grid for the shown side. Personal comes grouped from the server;
  // the Library groups its own list here with the same family key.
  const sideSubjects = useMemo(() => (
    sourceView === 'personal'
      ? subjects
      : groupSubjectRows(tosMaterials)
  ), [sourceView, subjects, tosMaterials]);

  const librarySearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || sourceView !== 'library') return null;
    return tosMaterials.filter((m) => [m.title, m.topic, m.tutorName, m.description, m.subject]
      .some((v) => String(v || '').toLowerCase().includes(q)));
  }, [searchQuery, sourceView, tosMaterials]);

  const searchHits: StudyMaterial[] | null = sourceView === 'library' ? librarySearch : searchResults;

  // The open splash's materials. Personal: the server page for the subject.
  // Library: a client slice of the library list.
  const splashLibraryAll = useMemo(() => (
    splashSubject && sourceView === 'library'
      ? tosMaterials.filter((m) => subjectKey(m.subject) === subjectKey(splashSubject))
      : []
  ), [splashSubject, sourceView, tosMaterials]);
  const splashMaterials: StudyMaterial[] = sourceView === 'personal'
    ? (splashPage?.materials || [])
    : splashLibraryAll.slice((libPage - 1) * PAGE_SIZE, libPage * PAGE_SIZE);
  const splashHasMore = sourceView === 'personal'
    ? !!splashPage?.hasMore
    : libPage * PAGE_SIZE < splashLibraryAll.length;
  const splashPageNum = sourceView === 'personal' ? (splashPage?.page || 1) : libPage;
  const splashPagesTotal = sourceView === 'personal'
    ? Math.max(1, Math.ceil((splashPage?.total || 0) / PAGE_SIZE))
    : Math.max(1, Math.ceil(splashLibraryAll.length / PAGE_SIZE));
  const splashCount = sourceView === 'personal'
    ? (splashPage?.total ?? splashMaterials.length)
    : splashLibraryAll.length;

  const openSplash = (subject: string) => {
    setSplashSubject(subject);
    setLibPage(1);
    if (sourceView === 'personal') {
      const cached = cache && cache.centreId === centreId ? cache.pages[subject] : null;
      setSplashPage(cached || { page: 1, materials: [], hasMore: false, total: 0 });
      void fetchSubjectPage(subject, cached?.page || 1, 'silent');
    } else {
      setSplashPage(null);
    }
  };

  const closeSplash = () => {
    setSplashSubject(null);
    setSplashPage(null);
    setLibPage(1);
  };

  const goSplashPage = (next: number) => {
    if (!splashSubject || paging) return;
    if (next < 1) return;
    if (sourceView === 'personal') void fetchSubjectPage(splashSubject, next, 'page');
    else setLibPage(next);
  };

  // One list for the favourites popup: everything the section has shown,
  // library always complete, centre's side from the splash pages and search.
  const mergedMaterials = useMemo(() => {
    const seen = new Set<string>();
    const all: StudyMaterial[] = [];
    for (const m of [...(splashPage?.materials || []), ...splashLibraryAll, ...(searchResults || []), ...tosMaterials]) {
      const id = String(m.id || '');
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      all.push(m);
    }
    all.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
    return all;
  }, [splashPage, splashLibraryAll, searchResults, tosMaterials]);

  // Batch 290: the saved list, drawn from what the section has loaded.
  const favouriteMaterials = useMemo(
    () => mergedMaterials.filter((m) => favMaterials.has(String(m.id || ''))),
    [mergedMaterials, favMaterials],
  );

  // Batch 321: the favourites popup honours the newest/oldest pick.
  const shownFavouriteMaterials = useMemo(
    () => (favSort === 'newest' ? favouriteMaterials : [...favouriteMaterials].reverse()),
    [favouriteMaterials, favSort],
  );

  const loadFavourites = useCallback(async () => {
    const user = getAuth().currentUser;
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const r = await fetch('/api/student/favourites', { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const d: any = await r.json().catch(() => null);
      setFavMaterials(new Set((Array.isArray(d?.materials) ? d.materials : []).map(String)));
    } catch { /* the list still works without favourites */ }
  }, []);

  useEffect(() => { void loadFavourites(); }, [loadFavourites]);

  const toggleMaterialFavourite = async (material: StudyMaterial) => {
    const id = String(material.id || '');
    if (!id) return;
    const saved = !favMaterials.has(id);
    setFavMaterials((prev) => {
      const next = new Set(prev);
      if (saved) next.add(id); else next.delete(id);
      return next;
    });
    addToast({
      type: 'success',
      title: saved ? 'Saved to favourites' : 'Removed from favourites',
      description: material.title || 'Study material',
    });
    try {
      const user = getAuth().currentUser;
      if (!user) throw new Error('You are signed out.');
      const token = await user.getIdToken();
      const r = await fetch('/api/student/favourites', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'material', id, saved }),
      });
      if (!r.ok) throw new Error('save failed');
    } catch {
      setFavMaterials((prev) => {
        const next = new Set(prev);
        if (saved) next.delete(id); else next.add(id);
        return next;
      });
      addToast({
        type: 'error',
        title: 'Could not update favourites',
        description: 'Check your connection and try again.',
      });
    }
  };

  const handleDownload = (material: StudyMaterial, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const target = material.type === 'video' ? material.videoUrl : material.downloadUrl;
    if (target) {
      setViewing(material);
    } else {
      addToast({
        type: 'info',
        title: 'No file yet',
        description: 'This material has no file attached yet.',
      });
    }
  };

  const formatUploadedDate = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      }
    } catch {}
    return 'Recently';
  };

  const shortUploadedDate = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      }
    } catch {}
    return '';
  };

  const cardBg = 'bg-white border-[#E2E8F0]';
  const textMain = 'text-[#0F172A]';
  const textSub = 'text-[#64748B]';
  const isLibrary = sourceView === 'library';
  const openBtnClass = 'bg-[var(--brand,#0F172A)] hover:brightness-110';
  const accentText = 'text-[var(--brand,#0F172A)]';

  /** Batch 931: the familiar material card, now shared by the splash and the
   *  search results, with the side's identity on it. */
  const renderMaterialCard = (material: StudyMaterial) => {
    const style = SUBJECT_COLORS[material.subject] || { bg: 'bg-slate-50', text: 'text-slate-700', border: 'border-slate-200' };
    const showTopic = topicDiffersFromTitle(material.title, material.topic || '');
    return (
      <div
        key={material.id}
        onClick={() => setReadingMaterial(material)}
        className="bg-white rounded-[20px] p-4.5 border border-[#E2E8F0] shadow-2xs hover:border-slate-300 transition-all cursor-pointer space-y-3 group active:scale-[0.99]"
      >
        {/* Top Row: Subject Badge (+ Library chip) + Type chips */}
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${style.bg} ${style.text} ${style.border}`}
            >
              {material.subject}
            </span>
            {isLibrary && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-orange-100 text-orange-700 border border-orange-200">
                Library
              </span>
            )}
          </span>

          {/* One small chip per type on the material, read from each file's
              real extension (batch 45 fix). */}
          <span className="flex flex-wrap gap-1 justify-end shrink-0">
            {materialTypes(material).map((t) => (
              <span key={t} className="text-[10px] font-black uppercase tracking-wider text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/60">
                {t}
              </span>
            ))}
          </span>
        </div>

        {/* Title & Topic: one title system. The topic only shows when it
            says something the title does not. */}
        <div className="space-y-1">
          <h3 className={`text-[15px] font-black text-[#0F172A] tracking-tight transition-colors leading-snug group-hover:text-[var(--brand,#EA580C)]`}>
            {material.title}
          </h3>
          {showTopic && (
            <p className={`text-xs font-extrabold ${accentText}`}>
              Topic: {material.topic}
            </p>
          )}
          {material.description && (
            <p className="text-xs text-slate-500 font-medium line-clamp-2 leading-relaxed">
              {material.description}
            </p>
          )}
        </div>

        {/* Footer Row: Tutor info & Action buttons */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center space-x-1.5 text-slate-500 font-medium truncate">
            {!isLibrary ? (
              <>
                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{material.tutorName || 'Course Tutor'}</span>
                <span className="text-slate-300">·</span>
              </>
            ) : (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-orange-100 text-orange-700 border border-orange-200 shrink-0">Library</span>
            )}
            <span className="text-[11px] text-slate-400 shrink-0">
              {formatUploadedDate(material.uploadedAt)}
            </span>
          </div>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={(e) => handleDownload(material, e)}
              className={`px-3 py-1.5 rounded-lg text-white font-extrabold text-[11px] shadow-2xs cursor-pointer transition-all active:scale-95 ${openBtnClass}`}
            >
              <span>Open</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`rounded-[20px] border p-3.5 ${cardBg} animate-pulse`}>
            <div className="h-5 w-24 rounded-md" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.15))' }} />
            <div className="mt-3 space-y-2">
              <div className="h-3.5 w-3/4 rounded" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.15))' }} />
              <div className="h-2.5 w-1/3 rounded" style={{ background: 'var(--brand-soft, rgba(100,116,139,0.15))' }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* Error state */}
      {err && (
        <div className={`rounded-[20px] border px-4 py-6 text-center ${cardBg}`}>
          <WifiOff className={`w-5 h-5 mx-auto mb-2 ${textSub}`} />
          <p className={`text-xs font-bold ${textMain}`}>{err}</p>
          <button
            type="button"
            onClick={() => { void fetchSubjects('full'); void fetchTos('silent'); }}
            className={`mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-xs font-extrabold cursor-pointer`}
          >
            Try again
          </button>
        </div>
      )}

      {/* Search Bar + Favourites (batch 290): the search field gives a
          little width to a star button that opens the saved materials. */}
      {!err && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by topic, keyword, or tutor name..."
            className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#f8fafc] border border-[#E2E8F0] text-xs font-semibold text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[var(--brand,#94a3b8)] shadow-2xs transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-md"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          </div>
          <button
            type="button"
            onClick={() => setFavsOpen(true)}
            aria-label="Open saved materials"
            className="w-11 h-11 shrink-0 rounded-xl bg-white border border-[#E2E8F0] text-slate-500 flex items-center justify-center cursor-pointer hover:border-slate-300 hover:text-slate-700 transition-colors"
          >
            <Star className="w-4.5 h-4.5" />
          </button>
        </div>
      )}

      {/* Batch 929/931: the Personal | Library toggle is the white knob: a
          white active segment with dark text on a quiet slate track, on both
          sides. The two sides never differ by colour; they differ by
          structure, the way video lessons and shorts do. */}
      {!err && (
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#f1f5f9] border border-[#E2E8F0]">
          {([['personal', 'Personal'], ['library', 'Library']] as const).map(([seg, label]) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSourceView(seg)}
              aria-pressed={sourceView === seg}
              className={`flex-1 h-9 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${sourceView === seg
                ? 'bg-white border border-black/5 text-[#0F172A] shadow-md'
                : 'text-slate-500 hover:text-slate-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Subject cards (batch 931): one card per subject that holds
          materials on the shown side. Tapping one opens the splash. */}
      {!err && !searchHits && (
        sideSubjects.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-2xl border border-slate-200/90 p-6 space-y-3">
            <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${'bg-[var(--brand-soft,#f1f5f9)] border-[var(--brand-border,#e2e8f0)] text-[var(--brand,#64748B)]'}`}>
              <BookOpen className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-black text-slate-900">
              {searchQuery ? 'No Materials Found' : isLibrary ? 'No Library Materials Yet' : 'No Study Materials Yet'}
            </h4>
            <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed font-medium">
              {searchQuery
                ? `No materials matched "${searchQuery}". Try a different keyword.`
                : isLibrary
                  ? 'Materials that come with the system will appear here, grouped by subject. Check back soon.'
                  : 'Materials your centre\u2019s tutors upload will appear here, grouped by subject. Check back soon.'}
            </p>
            {!isLibrary && !searchQuery && onSwitchToTimetable && (
              <button
                type="button"
                onClick={onSwitchToTimetable}
                className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] font-extrabold text-xs shadow-sm hover:brightness-110 transition-all cursor-pointer"
              >
                <span>View Timetable</span>
              </button>
            )}
          </div>
        ) : (
          isLibrary ? (
            /* Batch 931: the Library side reads as a shelf — compact portrait
               covers in two columns with a count and the small Library chip;
               no person's name renders anywhere on this side. */
            <div className="grid grid-cols-2 gap-3">
              {sideSubjects.map((s) => {
                const initial = (s.subject || '?').trim().charAt(0).toUpperCase() || '?';
                return (
                  <button
                    key={s.subject}
                    type="button"
                    onClick={() => openSplash(s.subject)}
                    className="text-left bg-white rounded-[18px] border border-[#E2E8F0] shadow-2xs active:scale-[0.98] hover:border-slate-300 transition-all cursor-pointer overflow-hidden flex flex-col"
                  >
                    <span className="h-20 flex items-center justify-center bg-slate-100 text-3xl font-black text-slate-400 tracking-tight shrink-0">
                      {initial}
                    </span>
                    <span className="p-3 space-y-1 flex-1 flex flex-col">
                      <span className="text-[13px] font-black text-[#0F172A] tracking-tight leading-tight">{s.subject}</span>
                      <span className="text-[11px] font-bold text-slate-500">{s.count} material{s.count === 1 ? '' : 's'}</span>
                      <span className="inline-flex items-center self-start px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-orange-100 text-orange-700 border border-orange-200">Library</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            /* The Personal side reads as handouts: one full-width landscape
               card per subject — who shared it, how many sit inside, and the
               two most recent titles right on the card. */
            <div className="space-y-3">
              {sideSubjects.map((s) => {
                const initial = (s.subject || '?').trim().charAt(0).toUpperCase() || '?';
                const initials = String(s.tutor || '').split(/\s+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase()).slice(0, 2).join('');
                return (
                  <button
                    key={s.subject}
                    type="button"
                    onClick={() => openSplash(s.subject)}
                    className="w-full text-left bg-white rounded-[18px] p-4 border border-[#E2E8F0] shadow-2xs active:scale-[0.98] hover:border-slate-300 transition-all cursor-pointer flex items-start gap-3.5"
                  >
                    <span className="w-12 h-12 rounded-2xl flex items-center justify-center text-lg font-black shrink-0 bg-[var(--brand-soft,#f1f5f9)] text-[var(--brand,#0F172A)]">{initial}</span>
                    <span className="min-w-0 flex-1 space-y-1.5">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[15px] font-black text-[#0F172A] tracking-tight truncate">{s.subject}</span>
                        <span className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600 border border-slate-200/70">
                          {s.count} material{s.count === 1 ? '' : 's'}
                        </span>
                      </span>
                      {s.tutor ? (
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 min-w-0">
                          <span className="w-4.5 h-4.5 rounded-full bg-slate-200 text-slate-600 text-[8px] font-black flex items-center justify-center shrink-0">{initials || '?'}</span>
                          <span className="truncate">{s.tutor}</span>
                          {s.latestAt && <span className="text-slate-400 shrink-0">· {shortUploadedDate(s.latestAt)}</span>}
                        </span>
                      ) : (s.latestAt ? (
                        <span className="block text-[11px] font-bold text-slate-400">Updated {shortUploadedDate(s.latestAt)}</span>
                      ) : null)}
                      {(s.recent || []).slice(0, 2).map((r, i) => (
                        <span key={i} className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 min-w-0">
                          <span className="shrink-0 text-slate-400">{r.type === 'video' ? '\u25B6' : '\u25A4'}</span>
                          <span className="truncate">{r.title}</span>
                        </span>
                      ))}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0 self-center" />
                  </button>
                );
              })}
            </div>
          )
        )
      )}

      {/* Search results (batch 931): typing shows matching material cards
          across every subject on the shown side. */}
      {!err && searchHits && (
        <div className="space-y-3">
          {searchHits.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-slate-200/90 p-6 space-y-3">
              <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${'bg-[var(--brand-soft,#f1f5f9)] border-[var(--brand-border,#e2e8f0)] text-[var(--brand,#64748B)]'}`}>
                <BookOpen className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-black text-slate-900">No Materials Found</h4>
              <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed font-medium">
                {`No materials matched "${searchQuery}". Try a different keyword.`}
              </p>
            </div>
          ) : searchHits.map((m) => renderMaterialCard(m))}
        </div>
      )}

      {/* Subject splash (batch 931): the taller bottom sheet holding one
          subject's materials and its pagination. The centred material popups
          render above it, so closing one lands back here with the page
          still held; only the student closing it ends it. */}
      {splashSubject && (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-950/45" onClick={closeSplash} />
          <div className="absolute left-0 right-0 bottom-0 h-[86%] bg-[#f8fafc] rounded-t-[24px] shadow-[0_-12px_40px_rgba(15,23,42,0.3)] flex flex-col animate-in slide-in-from-bottom duration-300">
            <div className="px-4 pt-2.5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto" />
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-3 shrink-0 bg-white border-b border-[#E2E8F0]">
              <div className="min-w-0">
                <div className="text-base font-black tracking-tight truncate text-[#0F172A]">{splashSubject}</div>
                <div className="text-[11px] font-bold text-slate-500">
                  {splashCount} material{splashCount === 1 ? '' : 's'}
                </div>
              </div>
              <button
                type="button"
                onClick={closeSplash}
                aria-label="Close"
                className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center cursor-pointer shrink-0 transition-colors hover:bg-slate-200 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
              {splashMaterials.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-10 font-medium">
                  No materials here yet.
                </p>
              ) : splashMaterials.map((m) => renderMaterialCard(m))}
            </div>
            <div className="px-4 py-3 border-t border-[#E2E8F0] flex items-center justify-between gap-3 shrink-0 bg-[#f8fafc] rounded-b-none">
              <button
                type="button"
                onClick={() => goSplashPage(splashPageNum - 1)}
                disabled={splashPageNum <= 1 || paging}
                className="h-9 px-3.5 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] text-[11px] font-extrabold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className={`text-[11px] font-extrabold ${textSub}`}>
                {paging ? 'Loading' : `Page ${splashPageNum} of ${splashPagesTotal}`}
              </span>
              <button
                type="button"
                onClick={() => goSplashPage(splashPageNum + 1)}
                disabled={!splashHasMore || paging}
                className="h-9 px-3.5 rounded-xl border border-[#E2E8F0] bg-white text-[#0F172A] text-[11px] font-extrabold transition-all cursor-pointer inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reading Handout Modal: renders above the splash (z-50), so closing
          it returns to the splash underneath (batch 931 rule). */}
      {readingMaterial && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={readingMaterial.title}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setReadingMaterial(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col relative"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-black uppercase text-orange-700 tracking-wider block">
                  {readingMaterial.subject}
                  {topicDiffersFromTitle(readingMaterial.title, readingMaterial.topic || '') ? ` · ${readingMaterial.topic}` : ''}
                </span>
                <h3 className="text-base font-black text-slate-900 tracking-tight leading-snug mt-0.5">
                  {readingMaterial.title}
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                  {String((readingMaterial as any).source || '') === 'tos'
                    ? (readingMaterial.pages ? `${readingMaterial.pages} pages` : '')
                    : `Uploaded by ${readingMaterial.tutorName}${readingMaterial.pages ? ` · ${readingMaterial.pages} pages` : ''}`}
                </p>
              </div>

              <div className="flex flex-col gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setReadingMaterial(null)}
                  aria-label="Close"
                  className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleMaterialFavourite(readingMaterial)}
                  aria-label={favMaterials.has(String(readingMaterial.id || '')) ? 'Remove from favourites' : 'Save to favourites'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer transition-colors ${favMaterials.has(String(readingMaterial.id || '')) ? 'bg-amber-50 border border-amber-200 text-amber-500' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  <Star className={`w-4 h-4 ${favMaterials.has(String(readingMaterial.id || '')) ? 'fill-amber-400 text-amber-500' : ''}`} />
                </button>
              </div>
            </div>

            {/* Modal Content Scroll */}
            <div className="flex-1 overflow-y-auto py-4 space-y-4 text-xs text-slate-700 leading-relaxed font-medium">
              <div className="p-3.5 bg-orange-50/60 rounded-2xl border border-orange-100 space-y-1">
                <h4 className="text-xs font-black text-orange-700 uppercase tracking-wider flex items-center gap-1.5">
                  <span>Overview &amp; Objectives</span>
                </h4>
                <p className="text-slate-600">
                  {readingMaterial.description || 'The tutor has not added a description for this material yet.'}
                </p>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setReadingMaterial(null)}
                className="h-11 px-4 rounded-xl text-slate-600 hover:text-slate-900 font-extrabold text-xs transition-colors cursor-pointer"
              >
                Close Preview
              </button>

              <button
                type="button"
                onClick={() => handleDownload(readingMaterial)}
                className="h-11 px-5 rounded-xl bg-orange-700 hover:bg-orange-600 text-white font-extrabold text-xs flex items-center space-x-2 shadow-sm transition-all cursor-pointer active:scale-95"
              >
                {readingMaterial.type === 'video' ? (
                  <PlayCircle className="w-4 h-4" />
                ) : (
                  <BookOpen className="w-4 h-4" />
                )}
                <span>{readingMaterial.type === 'video' ? 'Watch video' : readingMaterial.type === 'image' ? 'View image' : 'Open file'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Favourites modal (batch 290): the star beside the search bar opens
          the materials the student saved, reusing the same cards. */}
      {favsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Saved materials"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setFavsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Star className="w-4.5 h-4.5 fill-amber-400 text-amber-400" />
                <h3 className="text-base font-black text-slate-900 tracking-tight">Favourites</h3>
                <span className="text-xs font-extrabold text-slate-500">({favouriteMaterials.length})</span>
              </div>
              <button
                type="button"
                onClick={() => setFavsOpen(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {favouriteMaterials.length > 1 && (
              <div className="flex items-center gap-2 py-3 border-b border-slate-100 shrink-0">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Sort</span>
                <button
                  type="button"
                  onClick={() => setFavSort('newest')}
                  aria-pressed={favSort === 'newest'}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer ${favSort === 'newest' ? 'bg-orange-700 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  Newest
                </button>
                <button
                  type="button"
                  onClick={() => setFavSort('oldest')}
                  aria-pressed={favSort === 'oldest'}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold transition-colors cursor-pointer ${favSort === 'oldest' ? 'bg-orange-700 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  Oldest
                </button>
              </div>
            )}
            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {favouriteMaterials.length === 0 ? (
                <div className="text-center py-10 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-orange-50 border border-orange-100 text-orange-500 flex items-center justify-center mx-auto">
                    <Star className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-black text-slate-900">No favourites yet</h4>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed font-medium">
                    Tap the star on any study material to save it here for next time.
                  </p>
                </div>
              ) : shownFavouriteMaterials.map((material) => {
                const style = SUBJECT_COLORS[material.subject] || {
                  bg: 'bg-slate-50',
                  text: 'text-slate-700',
                  border: 'border-slate-200',
                };
                return (
                  <div
                    key={material.id}
                    onClick={() => { setFavsOpen(false); setReadingMaterial(material); }}
                    className="bg-white rounded-[20px] p-4 border border-[#E2E8F0] shadow-2xs hover:border-slate-300 transition-all cursor-pointer space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${style.bg} ${style.text} ${style.border}`}>
                        {material.subject}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); toggleMaterialFavourite(material); }}
                        aria-label="Remove from favourites"
                        className="p-1 text-amber-500 cursor-pointer"
                      >
                        <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                      </button>
                    </div>
                    <h3 className="text-[15px] font-black text-[#0F172A] tracking-tight leading-snug">{material.title}</h3>
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center space-x-1.5 text-slate-500 font-medium truncate">
                        {String((material as any).source || '') !== 'tos' ? (
                          <>
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{material.tutorName || 'Course Tutor'}</span>
                          </>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setFavsOpen(false); setReadingMaterial(material); }}
                        className="px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-600 text-white font-extrabold text-[11px] shadow-2xs cursor-pointer transition-all active:scale-95"
                      >
                        Open
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <MaterialViewer
        material={viewing}
        onClose={() => setViewing(null)}
        isFavourite={viewing ? favMaterials.has(String(viewing.id || '')) : false}
        onToggleFavourite={viewing ? () => toggleMaterialFavourite(viewing) : undefined}
      />
    </div>
  );
};

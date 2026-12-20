import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Image as ImageIcon,
  PlayCircle,
  Search,
  Plus,
  X,
  BookOpen,
  UploadCloud,
  Link2,
  Info,
  Pencil,
  Trash2,
  User,
} from 'lucide-react';
import { Tutor, TimetableSlot, StudyMaterial } from '../../../types';
import { useApp } from '../../../context/AppContext';
import { useScrollLock } from '../../../hooks/useScrollLock';
import { uploadStudyMaterialFile } from '../../../lib/studyMaterialUpload';
import { MaterialViewer, PdfDocumentView, toEmbedUrl } from '../../common/MaterialViewer';
import { ShieldedVideoPlayer } from '../../common/ShieldedVideoPlayer';
import { ModernSelect } from '../../ui/ModernSelect';
import { SubjectDropdown } from '../../student-portal/tabs/classes/SubjectDropdown';
import { SUBJECT_COLORS, materialTypes } from '../../student-portal/tabs/classes/StudyMaterialsSection';
import { groupSubjectRows, type SubjectSummary } from '../../../lib/materialGroups';

type MaterialType = 'pdf' | 'image' | 'video';

interface TutorMaterialsSectionProps {
  tutor: Tutor;
  // Subjects the tutor takes, including ones picked up from the timetable.
  subjects?: string[];
  // When set, the add sheet opens straight away for this scheduled class.
  addForClass?: TimetableSlot | null;
  onClassHandled?: () => void;
}

const TYPE_LABEL: Record<MaterialType, string> = {
  pdf: 'PDF document',
  image: 'Image',
  video: 'Video link',
};

const formatDay = (iso: string) => {
  try {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    }
  } catch {}
  return iso;
};

const formatUploaded = (iso: string) => {
  try {
    const d = new Date(iso);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }
  } catch {}
  return 'Recently';
};

export const TutorMaterialsSection: React.FC<TutorMaterialsSectionProps> = ({
  tutor,
  subjects: subjectsProp,
  addForClass,
  onClassHandled,
}) => {
  const { studyMaterials = [], addStudyMaterial, updateStudyMaterial, deleteStudyMaterial, activeCentreId, activeUser } = useApp();

  // Batch 181: study-material privacy. A tutor sees only the materials they
  // uploaded themselves; admins and owners see everything, and students keep
  // seeing everything in the student portal. Legacy uploads that carry only
  // the uploader's name stay visible to that tutor by name match.
  const isTutorView = String((activeUser as any)?.role || '') === 'Tutor';
  const visibleMaterials = useMemo(() => {
    if (!isTutorView) return studyMaterials;
    const myId = String((activeUser as any)?.id || '');
    const myName = String((tutor as any)?.name || '').trim().toLowerCase();
    return studyMaterials.filter((m) => String((m as any).tutorId || '') === myId
      || (!String((m as any).tutorId || '') && myName && String(m.tutorName || '').trim().toLowerCase() === myName));
  }, [isTutorView, studyMaterials, activeUser, tutor]);

  const [searchQuery, setSearchQuery] = useState('');
  // Subject filter under the search bar; '' shows every subject. The subject
  // picked at upload automatically becomes the active filter.
  const [subjectFilter, setSubjectFilter] = useState('');

  // Add-material sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [materialType, setMaterialType] = useState<MaterialType>('pdf');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState('');
  const [viewing, setViewing] = useState<StudyMaterial | null>(null);
  const [uploadProgress, setUploadProgress] = useState('');

  // Material details (info) sheet state
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Edit reuses the upload form with the material prefilled, so saved files
  // can be dropped or replaced one by one exactly like a fresh upload.
  const [editId, setEditId] = useState<string | null>(null);
  const [existingFiles, setExistingFiles] = useState<Array<{ url: string; name?: string; sizeLabel?: string }>>([]);

  // Live thumbnails for the picked files (object URLs, revoked when they change).
  const previews = useMemo(
    () => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')),
    [files],
  );
  useEffect(() => () => { previews.forEach((u) => u && URL.revokeObjectURL(u)); }, [previews]);

  const classCtx = addForClass || null;
  const subjects: string[] =
    subjectsProp && subjectsProp.length > 0
      ? subjectsProp
      : Array.isArray(tutor.subjects)
        ? tutor.subjects
        : [];

  // Opened straight from a scheduled class: the material is topic-bound.
  useEffect(() => {
    if (classCtx) {
      setSheetOpen(true);
      setMaterialType('pdf');
      setSubject(classCtx.subject || '');
      setTitle('');
      setDescription('');
      setFiles([]);
      setVideoUrl('');
      setFormError('');
      setEditId(null);
      setExistingFiles([]);
    }
  }, [classCtx?.id]);

  useScrollLock(sheetOpen || !!detailsId || !!viewing);

  const closeSheet = () => {
    setEditId(null);
    setExistingFiles([]);
    setSheetOpen(false);
    if (classCtx) onClassHandled?.();
  };

  const openFresh = () => {
    setSheetOpen(true);
    setMaterialType('pdf');
    setTitle('');
    setSubject('');
    setDescription('');
    setFiles([]);
    setVideoUrl('');
    setFormError('');
  };


  const filterBy = (list: StudyMaterial[]) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) =>
      [m.title, m.subject, m.topic, m.tutorName, m.description]
        .some((v) => (v || '').toLowerCase().includes(q)),
    );
  };

  const filterSubjects = useMemo(
    () => Array.from(new Set<string>(visibleMaterials.map((m) => String(m.subject || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b)),
    [visibleMaterials, isTutorView],
  );

  const shownMaterials = useMemo(
    () => filterBy(visibleMaterials)
      .filter((m) => !subjectFilter || (m.subject || '').trim() === subjectFilter)
      .sort(
        (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime(),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleMaterials, searchQuery, subjectFilter],
  );

  // Batch 1002: the admin's side of this section opens grouped the way the
  // students' study materials section does (batch 931's shared grouping):
  // one card per subject family, most materials first, the newest uploader
  // and the two most recent titles riding the card. Tapping a card filters
  // the list below to that subject, so every admin power on the rows stays
  // reachable; the subject dropdown at the top of the list returns to All.
  // The tutor's own list keeps its flat shape.
  const adminSubjects = useMemo<SubjectSummary[]>(
    () => (isTutorView ? [] : groupSubjectRows(visibleMaterials as Array<Record<string, any>>)),
    [isTutorView, visibleMaterials],
  );
  const showSubjectCards = !isTutorView
    && !searchQuery.trim()
    && !subjectFilter
    && visibleMaterials.length > 0;

  const handleSubmit = async () => {
    setFormError('');
    if (editId) return handleEditSubmit();
    if (!title.trim()) return setFormError('Give the material a title.');
    if (!subject.trim()) return setFormError('Pick the subject this material belongs to.');
    if (materialType === 'video') {
      if (!/^https?:\/\//i.test(videoUrl.trim())) {
        return setFormError('Paste the full video link, starting with https://');
      }
    } else if (files.length === 0) {
      return setFormError(`Choose at least one ${materialType === 'pdf' ? 'PDF' : 'image'} to upload.`);
    }
    setUploading(true);
    try {
      let url = videoUrl.trim();
      let fileName = '';
      let sizeLabel: string | undefined;
      let uploadedFiles: Array<{ url: string; name: string; sizeLabel?: string }> | undefined;
      if (materialType !== 'video' && files.length > 0) {
        const results: Array<{ url: string; name: string; sizeLabel?: string }> = [];
        let bytes = 0;
        for (let i = 0; i < files.length; i++) {
          setUploadProgress(`${i + 1} of ${files.length}`);
          const up = await uploadStudyMaterialFile(files[i], activeCentreId);
          results.push({ url: up.url, name: up.name, sizeLabel: up.sizeLabel });
          bytes += files[i].size;
        }
        setUploadProgress('');
        uploadedFiles = results;
        url = results[0].url;
        fileName = results.length > 1 ? `${results.length} files` : results[0].name;
        sizeLabel = bytes > 0 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : undefined;
      }
      await addStudyMaterial({
        title: title.trim(),
        subject: subject.trim(),
        description: description.trim() || undefined,
        tutorName: tutor.name,
        tutorId: tutor.id,
        fileType: materialType === 'pdf' ? 'PDF' : 'NOTES',
        fileSize: sizeLabel,
        downloadUrl: url,
        files: uploadedFiles,
        type: materialType,
        videoUrl: materialType === 'video' ? videoUrl.trim() : undefined,
        fileName: fileName || undefined,
        classId: classCtx?.id,
        classDate: classCtx?.date,
        classTime: classCtx?.time,
      } as any);
      // The subject picked at upload becomes the active filter, so the new
      // material is what you see first.
      setSubjectFilter(subject.trim());
      closeSheet();
    } catch (err: any) {
      setFormError(err?.message || 'The material could not be added. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const renderMaterial = (m: StudyMaterial) => {
    const isVideo = m.type === 'video';
    const target = isVideo ? m.videoUrl : m.downloadUrl;
    const style = SUBJECT_COLORS[m.subject] || { bg: 'bg-slate-50', text: 'text-slate-700', border: 'border-slate-200' };
    return (
      <div
        key={m.id}
        onClick={() => openDetails(m)}
        className="bg-white rounded-[20px] p-4.5 border border-[#E2E8F0] shadow-2xs hover:border-slate-300 transition-all cursor-pointer space-y-3 group active:scale-[0.99]"
      >
        {/* Top row: subject badge + type chips, the same shape as the
            student portal's study materials cards. */}
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${style.bg} ${style.text} ${style.border}`}>
              {m.subject || 'General'}
            </span>
            {m.classDate && <span className="text-[10px] font-bold text-slate-400 shrink-0">{formatDay(m.classDate)}</span>}
          </span>

          {/* One small chip per type on the material, read from each file's
              real extension, exactly like the student view. */}
          <span className="flex flex-wrap gap-1 justify-end shrink-0">
            {materialTypes(m).map((t) => (
              <span key={t} className="text-[10px] font-black uppercase tracking-wider text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/60">
                {t}
              </span>
            ))}
          </span>
        </div>

        {/* Title, topic and description */}
        <div className="space-y-1">
          <h3 className="text-[15px] font-black text-[#0F172A] tracking-tight group-hover:text-[var(--brand,#EA580C)] transition-colors leading-snug">
            {m.title}
          </h3>
          {m.topic && (
            <p className="text-xs text-orange-600 font-extrabold">Topic: {m.topic}</p>
          )}
          {m.description && (
            <p className="text-xs text-slate-500 font-medium line-clamp-2 leading-relaxed">{m.description}</p>
          )}
        </div>

        {/* Footer: uploader info and actions. The details button keeps the
            tutor's edit/delete sheet; Open shows the file like the student's. */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center space-x-1.5 text-slate-500 font-medium truncate">
            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">{m.tutorName || 'Course Tutor'}</span>
            <span className="text-slate-300">·</span>
            <span className="text-[11px] text-slate-400 shrink-0">{formatUploaded(m.uploadedAt)}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Material details"
              onClick={(e) => { e.stopPropagation(); openDetails(m); }}
              className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center hover:bg-slate-200 transition-all cursor-pointer"
            >
              <Info className="w-4 h-4" />
            </button>
            {target ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setViewing(m); }}
                className="px-3 py-1.5 rounded-lg bg-orange-700 hover:bg-orange-600 text-white font-extrabold text-[11px] shadow-2xs cursor-pointer transition-all active:scale-95"
              >
                <span>Open</span>
              </button>
            ) : (
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 bg-slate-50 px-2 py-1.5 rounded-lg border border-slate-200/60">
                No file
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Details (info) sheet: shows the material, its details, an edit mode and
  // a delete action at the bottom.
  const detailsMaterial = useMemo(
    () => visibleMaterials.find((m) => m.id === detailsId) || null,
    [visibleMaterials, detailsId],
  );
  const detailFiles: Array<{ url: string; name?: string }> = detailsMaterial
    ? detailsMaterial.files && detailsMaterial.files.length > 0
      ? detailsMaterial.files.map((f) => ({ url: f.url, name: f.name }))
      : detailsMaterial.downloadUrl
        ? [{ url: detailsMaterial.downloadUrl, name: detailsMaterial.fileName }]
        : []
    : [];
  const detailFirst = detailFiles[0];
  const detailIsVideo = !!detailsMaterial?.videoUrl && detailsMaterial.type === 'video';
  const detailIsImage = !!detailFirst && (detailsMaterial?.type === 'image' || /\.(png|jpe?g|gif|webp)(\?|$)/i.test(detailFirst.url));

  const openDetails = (m: StudyMaterial) => {
    setDetailsId(m.id);
    setConfirmDelete(false);
  };
  const closeDetails = () => {
    setDetailsId(null);
    setConfirmDelete(false);
  };

  // Edit opens the same form used for uploading, prefilled with the saved
  // material. Files show in the same tile grid, each removable, and newly
  // picked files upload on save.
  const editingMaterial = useMemo(
    () => (editId ? visibleMaterials.find((m) => m.id === editId) || null : null),
    [visibleMaterials, editId],
  );
  const openEdit = (m: StudyMaterial) => {
    setDetailsId(null);
    setEditId(m.id);
    setMaterialType((m.type as MaterialType) || 'pdf');
    setTitle(m.title || '');
    setSubject(m.subject || '');
    setDescription(m.description || '');
    // Batch 206: video links belong to video materials only now, so a file
    // material's legacy link never preloads the form and an edit-save clears
    // it (the edit flow already sends an empty string to clear).
    setVideoUrl(m.type === 'video' ? (m.videoUrl || '') : '');
    setFiles([]);
    setExistingFiles(
      m.files && m.files.length > 0
        ? m.files.map((f) => ({ url: f.url, name: f.name, sizeLabel: (f as any).sizeLabel }))
        : m.downloadUrl
          ? [{ url: m.downloadUrl, name: m.fileName }]
          : [],
    );
    setFormError('');
    setSheetOpen(true);
  };
  const handleEditSubmit = async () => {
    const original = editingMaterial;
    if (!editId || !original) return setFormError('This material could not be found. Close this form and try again.');
    if (!title.trim()) return setFormError('Give the material a title.');
    if (!subject.trim()) return setFormError('Pick the subject this material belongs to.');
    if (materialType === 'video' && !/^https?:\/\//i.test(videoUrl.trim())) {
      return setFormError('Paste the full video link, starting with https://');
    }
    if (materialType !== 'video' && files.length === 0 && existingFiles.length === 0) {
      return setFormError('Keep at least one file on this material. Delete the material instead if it should go away.');
    }
    setUploading(true);
    try {
      if (materialType === 'video') {
        await updateStudyMaterial(editId, {
          title: title.trim(),
          subject: subject.trim(),
          description: description.trim() || undefined,
          type: 'video',
          videoUrl: videoUrl.trim(),
          downloadUrl: videoUrl.trim(),
        } as any);
      } else {
        const results: Array<{ url: string; name: string; sizeLabel?: string }> = [];
        let newBytes = 0;
        for (let i = 0; i < files.length; i++) {
          setUploadProgress(`${i + 1} of ${files.length}`);
          const up = await uploadStudyMaterialFile(files[i], activeCentreId);
          results.push({ url: up.url, name: up.name, sizeLabel: up.sizeLabel });
          newBytes += files[i].size;
        }
        setUploadProgress('');
        const combined = [...existingFiles, ...results];
        const hasPdf = combined.some((f) => (f.name || '').toLowerCase().endsWith('.pdf') || f.url.toLowerCase().includes('.pdf'));
        const originalUrls = original.files && original.files.length > 0
          ? original.files.map((f) => f.url)
          : original.downloadUrl ? [original.downloadUrl] : [];
        const sameFiles = JSON.stringify(originalUrls) === JSON.stringify(combined.map((f) => f.url));
        let fileSize: string | undefined;
        if (sameFiles) {
          fileSize = original.fileSize;
        } else {
          let parsed = true;
          let total = newBytes;
          for (const f of existingFiles) {
            const m = /([\d.]+)\s*(KB|MB|GB)/i.exec(f.sizeLabel || '');
            if (!m) { parsed = false; break; }
            total += parseFloat(m[1]) * (m[2].toUpperCase() === 'KB' ? 1024 : m[2].toUpperCase() === 'GB' ? 1024 * 1024 * 1024 : 1024 * 1024);
          }
          fileSize = parsed && total > 0 ? `${(total / (1024 * 1024)).toFixed(1)} MB` : `${combined.length} files`;
        }
        await updateStudyMaterial(editId, {
          title: title.trim(),
          subject: subject.trim(),
          description: description.trim() || undefined,
          type: hasPdf ? 'pdf' : 'image',
          fileType: hasPdf ? 'PDF' : 'NOTES',
          files: combined.map((f) => ({ url: f.url, name: f.name || 'file' })) as any,
          downloadUrl: combined[0].url,
          fileName: combined.length > 1 ? `${combined.length} files` : (combined[0].name || 'file'),
          fileSize,
          // Batch 178: an empty string clears a previously saved link.
          videoUrl: videoUrl.trim(),
        } as any);
      }
      // Keep the edited material visible if the active filter no longer matches.
      const savedSubject = subject.trim();
      if (subjectFilter && subjectFilter !== savedSubject) setSubjectFilter('');
      closeSheet();
    } catch (err: any) {
      setFormError(err?.message || 'The material could not be updated. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const doDelete = async () => {
    if (!detailsMaterial) return;
    setDeleting(true);
    try {
      await deleteStudyMaterial(detailsMaterial.id);
      setDetailsId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-5 pt-3 space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <MaterialViewer material={viewing} onClose={() => setViewing(null)} />
      {/* 1. Heading + add button (compact plus, top right) */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-[#0F172A] tracking-tight">Study Materials</h2>
          <p className="text-xs text-[#64748B] font-medium mt-0.5">
            Upload PDFs and images, or share lesson video links. Materials show on your students' portal.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openFresh()}
          aria-label="Upload Material"
          className="shrink-0 w-10 h-10 rounded-full bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] flex items-center justify-center shadow-lg shadow-slate-200 hover:opacity-95 active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="w-5 h-5" />
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search by topic, keyword, or tutor name..."
          className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#f8fafc] border border-[#E2E8F0] text-xs font-semibold text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-orange-500 shadow-2xs transition-all"
        />
      </div>

      {/* 4. Admin opening: subject cards while nothing is searched or
          filtered; the flat list returns for a search or a picked subject. */}
      {showSubjectCards ? (
        <div className="space-y-3">
          {adminSubjects.map((s) => {
            const initial = (s.subject || '?').trim().charAt(0).toUpperCase() || '?';
            return (
              <button
                key={s.subject}
                type="button"
                onClick={() => setSubjectFilter(s.subject)}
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
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
                    <User className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{s.tutor || 'Course Tutor'}</span>
                  </span>
                  {(s.recent || []).filter((r) => r.title).slice(0, 2).map((r) => (
                    <span key={r.title} className="block text-[11px] font-semibold text-slate-400 truncate">• {r.title}</span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <>
      {/* Subject filter, keyed to what uploads carry */}
      {filterSubjects.length > 0 && (
        <SubjectDropdown
          dark={false}
          subjects={filterSubjects}
          value={subjectFilter || 'All'}
          onChange={(next: string) => setSubjectFilter(next === 'All' ? '' : next)}
        />
      )}

      {/* 4. List */}
      <div className="space-y-3">
        {shownMaterials.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-2xl border border-slate-200/90 p-6 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto">
              <BookOpen className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-black text-slate-900">{subjectFilter ? `No ${subjectFilter} materials found` : 'No materials found'}</h4>
            <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed font-medium">
              {subjectFilter
                ? 'Nothing has been uploaded for this subject yet. Pick All to see every material.'
                : 'Upload PDFs, images or lesson video links and they show up here.'}
            </p>
          </div>
        ) : (
          shownMaterials.map(renderMaterial)
        )}
      </div>
        </>
      )}

      {/* 5. Add-material sheet */}
      {sheetOpen && (
        <div className="fixed inset-0 z-[110] overflow-y-auto p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="min-h-full flex items-center justify-center py-8">
            <div className="w-full max-w-sm bg-white rounded-[32px] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 flex flex-col relative">
              {/* Header */}
              <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--brand,#EA580C)]/10 text-[var(--brand,#EA580C)] flex items-center justify-center">
                    <UploadCloud className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 leading-tight">{editId ? 'Edit Material' : 'Upload Material'}</h3>
                  </div>
                </div>
                <button onClick={closeSheet} className="p-2 hover:bg-slate-50 rounded-xl transition-all" aria-label="Close">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* Class context banner */}
                {classCtx && (
                  <div className="p-3 rounded-2xl bg-slate-900 text-white flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-white/70 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-black truncate">{classCtx.subject}</p>
                      <p className="text-[9px] font-bold text-slate-300 uppercase tracking-widest">
                        {classCtx.day || formatDay(classCtx.date)} · {classCtx.time}
                      </p>
                    </div>
                  </div>
                )}

                {/* Type picker */}
                <div className="grid grid-cols-3 gap-2">
                  {(['pdf', 'image', 'video'] as MaterialType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => { setMaterialType(t); setFormError(''); if (editId) setExistingFiles([]); }}
                      className={`py-3 rounded-xl border-2 text-[10px] font-black uppercase tracking-widest flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        materialType === t
                          ? 'border-[var(--brand,#EA580C)] bg-[var(--brand,#EA580C)]/5 text-[var(--brand,#EA580C)]'
                          : 'border-slate-100 bg-white text-slate-400 hover:border-slate-200'
                      }`}
                    >
                      {t === 'pdf' ? <FileText className="w-4 h-4" /> : t === 'image' ? <ImageIcon className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
                      {TYPE_LABEL[t]}
                    </button>
                  ))}
                </div>

                {/* Upload or link input */}
                {materialType === 'video' ? (
                  <div>
                    <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                      Video link <span className="text-slate-300 normal-case font-bold">(YouTube or any video URL)</span>
                    </label>
                    <div className="relative">
                      <Link2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={videoUrl}
                        onChange={(e) => setVideoUrl(e.target.value)}
                        placeholder="https://youtube.com/watch?v=..."
                        className="w-full h-11 pl-10 pr-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-[var(--brand,#EA580C)]"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 font-medium mt-1.5">
                      Videos are shared as links only. Students tap and watch on the video site.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                      Upload {editId ? 'files' : materialType === 'pdf' ? 'PDFs' : 'images'} <span className="text-slate-300 normal-case font-bold">(you can pick several)</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {editId && existingFiles.map((f, i) => (
                        <div key={`saved-${i}`} className="relative aspect-square rounded-xl border border-slate-200 bg-white overflow-hidden">
                          {/\.(png|jpe?g|gif|webp|avif|heic|heif)(\?|$)/i.test(f.url) ? (
                            <img src={f.url} alt={f.name || 'file'} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-1">
                              <FileText className="w-5 h-5 text-slate-400 shrink-0" />
                              <p className="text-[8px] font-bold text-slate-500 text-center leading-tight line-clamp-2 break-all">{f.name || 'file'}</p>
                            </div>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${f.name || 'file'}`}
                            onClick={() => setExistingFiles(existingFiles.filter((_, j) => j !== i))}
                            className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-slate-900 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      {files.map((f, i) => (
                        <div key={`${f.name}-${i}`} className="relative aspect-square rounded-xl border border-slate-200 bg-white overflow-hidden group">
                          {previews[i] ? (
                            <img src={previews[i]} alt={f.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center gap-1 px-1">
                              <FileText className="w-5 h-5 text-slate-400 shrink-0" />
                              <p className="text-[8px] font-bold text-slate-500 text-center leading-tight line-clamp-2 break-all">{f.name}</p>
                            </div>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${f.name}`}
                            onClick={() => { setFiles(files.filter((_, j) => j !== i)); setFormError(''); }}
                            className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-slate-900 transition-colors cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <div className="absolute inset-x-0 bottom-0 bg-slate-950/60 px-1.5 py-0.5">
                            <p className="text-[8px] font-bold text-white truncate">{(f.size / (1024 * 1024)).toFixed(1)} MB</p>
                          </div>
                        </div>
                      ))}
                      <label className="aspect-square rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 flex flex-col items-center justify-center gap-1 cursor-pointer hover:border-[var(--brand,#EA580C)] transition-all">
                        <Plus className="w-5 h-5 text-slate-400" />
                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">Add</span>
                        <UploadCloud className="w-4 h-4 text-slate-300" />
                        {/* Batch 175: the picker follows the material type, so a PDF
                            material opens the picker straight on PDF files and an
                            image material on images - no more mixed picker that
                            opens on the photo gallery. */}
                        <input
                          type="file"
                          multiple
                          accept={materialType === 'pdf' ? 'application/pdf,.pdf' : '.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif'}
                          className="hidden"
                          onChange={(e) => {
                            const picked = Array.from(e.target.files || []);
                            if (picked.length > 0) setFiles((prev) => [...prev, ...picked]);
                            e.target.value = '';
                            setFormError('');
                          }}
                        />
                      </label>
                    </div>
                    <p className="text-[10px] text-slate-400 font-medium mt-1.5">
                      {editId ? 'Tap X to remove a file. Saved files are dropped when you save.' : 'Tap X on a file to remove it before uploading.'}
                    </p>
                  </div>
                )}

                {/* Title */}
                <div>
                  <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Title</label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={materialType === 'video' ? 'e.g. Simultaneous equations lesson video' : 'e.g. Week 4 summary handout'}
                    className="w-full h-11 px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-[var(--brand,#EA580C)]"
                  />
                </div>

                {/* Subject */}
                <div>
                  <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Subject</label>
                  {subjects.length > 0 ? (
                    <ModernSelect
                      value={subject}
                      onChange={(v: string) => setSubject(v)}
                      options={subjects.map((s) => ({ value: s, label: s }))}
                      placeholder="Choose subject"
                    />
                  ) : (
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Subject name"
                      className="w-full h-11 px-4 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-[var(--brand,#EA580C)]"
                    />
                  )}
                </div>

                {/* Description */}
                <div>
                  <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">
                    Description <span className="text-slate-300 normal-case font-bold">(optional)</span>
                  </label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What is inside this material?"
                    className="w-full h-20 p-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-[var(--brand,#EA580C)]"
                  />
                </div>

                {formError && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-100">
                    <Info className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                    <p className="text-xs font-bold text-rose-700">{formError}</p>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="p-5 border-t border-slate-100 shrink-0">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={handleSubmit}
                  className="w-full h-12 rounded-2xl bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] text-[11px] font-black uppercase tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-slate-200 disabled:opacity-60 cursor-pointer"
                >
                  {uploading ? (uploadProgress ? `Uploading ${uploadProgress}...` : 'Uploading...') : editId ? 'Save Changes' : materialType === 'video' ? 'Add Video Link' : 'Upload Material'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. Material details (info) sheet */}
      {detailsMaterial && createPortal(
        <div className="fixed inset-0 z-[120] overflow-y-auto p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="min-h-full flex items-center justify-center py-8">
            <div className="w-full max-w-sm bg-white rounded-[32px] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 flex flex-col max-h-[92vh]">
              {/* Header */}
              <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
                <div className="flex items-center space-x-3 min-w-0">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    detailIsVideo ? 'bg-rose-50 text-rose-500' : detailIsImage ? 'bg-sky-50 text-sky-500' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {detailIsVideo ? <PlayCircle className="w-5 h-5" /> : detailIsImage ? <ImageIcon className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-black text-slate-900 leading-tight truncate">{detailsMaterial.title}</h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Material details</p>
                  </div>
                </div>
                <button onClick={closeDetails} className="p-2 hover:bg-slate-50 rounded-xl transition-all" aria-label="Close">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto min-h-0 p-5 space-y-4">
                {/* Preview of the material itself */}
                {/* Batch 175: an embeddable video plays here with the shield,
                    like the video-resources player - never out to the video
                    site. */}
                {/* Batch 178: any material with a video link shows the video, files or not. */}
                {detailsMaterial.videoUrl && (toEmbedUrl(detailsMaterial.videoUrl) ? (
                  <ShieldedVideoPlayer embedUrl={toEmbedUrl(detailsMaterial.videoUrl) || ''} title={detailsMaterial.title} />
                ) : (
                  <a
                    href={detailsMaterial.videoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-2 h-24 rounded-2xl bg-slate-50 border border-slate-100 text-xs font-black uppercase tracking-widest text-[var(--brand,#EA580C)] cursor-pointer"
                  >
                    <PlayCircle className="w-4 h-4" /> Open video link
                  </a>
                ))}
                {detailIsImage && detailFirst && (
                  <img src={detailFirst.url} alt={detailFirst.name || detailsMaterial.title} className="w-full max-h-56 object-contain rounded-2xl bg-slate-50 border border-slate-100" />
                )}
                {!detailIsVideo && detailFirst && !detailIsImage && (
                  <div className="h-56 rounded-2xl border border-slate-100 overflow-hidden bg-white">
                    <PdfDocumentView url={detailFirst.url} name={detailFirst.name || detailsMaterial.title} />
                  </div>
                )}

                  <>
                    {/* Details list */}
                    <div className="space-y-2.5">
                      {([
                        ['Subject', detailsMaterial.subject],
                        ['Uploaded by', detailsMaterial.tutorName],
                        ['Uploaded on', formatUploaded(detailsMaterial.uploadedAt)],
                        ['Files', detailFiles.length > 1 ? `${detailFiles.length} files` : detailFirst?.name || (detailIsVideo ? 'Video link' : '')],
                        detailsMaterial.fileSize ? ['Size', detailsMaterial.fileSize] : null,
                      ] as Array<[string, string] | null>).filter(Boolean).map(([label, value]) => (
                        <div key={label as string} className="flex items-start justify-between gap-3">
                          <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest shrink-0 pt-0.5">{label}</span>
                          <span className="text-xs font-bold text-slate-900 text-right break-words min-w-0">{value}</span>
                        </div>
                      ))}
                      {detailsMaterial.description && (
                        <div className="pt-1">
                          <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Description</p>
                          <p className="text-xs font-semibold text-slate-700 leading-relaxed">{detailsMaterial.description}</p>
                        </div>
                      )}
                    </div>
                  </>

              </div>

              {/* Footer: edit + delete */}
              <div className="p-5 border-t border-slate-100 shrink-0">
                {confirmDelete ? (
                  <div className="space-y-2">
                    <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-100">
                      <Trash2 className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      <p className="text-xs font-bold text-rose-700">
                        Delete "{detailsMaterial.title}"? Students lose access to it and this cannot be undone.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="h-11 rounded-2xl bg-slate-100 text-slate-700 text-[10px] font-black uppercase tracking-widest hover:bg-slate-200 transition-all cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={doDelete}
                        className="h-11 rounded-2xl bg-rose-600 text-white text-[10px] font-black uppercase tracking-widest hover:brightness-110 transition-all disabled:opacity-60 cursor-pointer"
                      >
                        {deleting ? 'Deleting...' : 'Delete'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => detailsMaterial && openEdit(detailsMaterial)}
                      className="h-11 rounded-2xl bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)] text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 hover:brightness-110 transition-all cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit Material
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="h-11 rounded-2xl bg-white border-2 border-rose-100 text-rose-600 text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 hover:border-rose-300 transition-all cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};

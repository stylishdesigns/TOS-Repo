// Batch 930: chat reference cards for study materials. A staff message can
// carry a reference to a study material (the facility's own or the Library
// that came with the system); the thread shows a compact card, and tapping
// it opens the same material viewer every other surface uses. The card
// carries a server-written snapshot of the material, never a client payload,
// and never shows the platform's own label on a facility surface.

import React from 'react';
import { BookOpen, Loader2 } from 'lucide-react';
import type { StudyMaterial } from '../../types';

export interface MaterialRef {
  id: string;
  title: string;
  subject: string;
  topic?: string;
  description?: string;
  type?: string;
  videoUrl?: string;
  downloadUrl?: string;
  fileName?: string;
  files?: Array<{ url: string; name: string; sizeLabel?: string }>;
  uploadedAt?: string;
  // 'centre' is the facility's own upload, 'tos' the Library that came with
  // the system. The card reads this only to label nothing: no platform name
  // ever renders on a facility surface.
  source: 'centre' | 'tos';
}

// The chat's snapshot becomes the shape the material viewer already knows,
// so a tap opens the same reading experience the study materials section
// uses, whatever surface posted the reference.
export function refToStudyMaterial(ref: MaterialRef): StudyMaterial {
  return {
    id: ref.id,
    centreId: '',
    title: ref.title || 'Study material',
    subject: ref.subject || 'General',
    topic: ref.topic || '',
    tutorName: '',
    fileType: (ref.type as StudyMaterial['fileType']) || 'PDF',
    uploadedAt: ref.uploadedAt || new Date().toISOString(),
    description: ref.description || '',
    downloadUrl: ref.downloadUrl,
    files: ref.files,
    ...(ref.type === 'video' && ref.videoUrl ? { videoUrl: ref.videoUrl } : {}),
  } as StudyMaterial;
}

const typeLabelOfRef = (m: MaterialRef): string => {
  if (m.type === 'video') return 'Video link';
  if (m.type === 'image') return 'Image';
  if (m.type === 'pdf') return 'PDF';
  return m.type || 'File';
};

const dateOfRef = (m: MaterialRef): string => {
  const t = Date.parse(m.uploadedAt || '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

const dateOf = (uploadedAt: unknown): string => {
  const t = Date.parse(String(uploadedAt || ''));
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
};

// The picker card in the composer needs the same snapshot the server writes,
// built from the material the staff member picked locally.
export function studyMaterialToRef(m: StudyMaterial, source: 'centre' | 'tos' = 'centre'): MaterialRef {
  return {
    id: String(m.id || ''),
    title: m.title || 'Study material',
    subject: m.subject || 'General',
    topic: m.topic || '',
    description: m.description || '',
    type: m.type || '',
    videoUrl: m.videoUrl || '',
    downloadUrl: m.downloadUrl || '',
    fileName: m.fileName || '',
    files: Array.isArray(m.files) ? m.files.slice(0, 20) : [],
    uploadedAt: m.uploadedAt || '',
    source,
  };
}

export const MaterialRefCard: React.FC<{
  mat: MaterialRef;
  mine: boolean;
  pending?: boolean;
  onOpen: () => void;
  pressAttrs?: Record<string, unknown>;
}> = ({ mat, mine, pending, onOpen, pressAttrs }) => (
  <button
    type="button"
    {...(pressAttrs || {})}
    onClick={onOpen}
    className={`block text-left w-[248px] rounded-xl px-3 py-2.5 border transition ${mine ? 'bg-[var(--brand,#EA580C)] border-transparent' : 'bg-white border-slate-200 shadow-sm'} ${pending ? 'opacity-70' : 'cursor-pointer'}`}
    disabled={pending}
  >
    <span className="flex items-center gap-2.5">
      <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${mine ? 'bg-white/20 text-white' : 'bg-orange-50 text-orange-600 border border-orange-100'}`}>
        <BookOpen className="w-4 h-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[12.5px] font-bold truncate ${mine ? 'text-white' : 'text-slate-800'}`}>{mat.title || 'Study material'}</span>
        <span className={`block text-[10px] font-bold uppercase tracking-wide truncate ${mine ? 'text-white/70' : 'text-slate-400'}`}>{[mat.subject, typeLabelOfRef(mat)].filter(Boolean).join(' · ')}</span>
      </span>
    </span>
    <span className={`mt-1.5 pt-1.5 border-t flex items-center justify-between ${mine ? 'border-white/20' : 'border-slate-100'}`}>
      <span className={`text-[9px] font-black uppercase tracking-wider ${mine ? 'text-white/90' : 'text-orange-600'}`}>{!pending ? 'Tap to open' : <Loader2 className="w-3 h-3 animate-spin inline" />}</span>
      <span className={`text-[9px] font-medium ${mine ? 'text-white/70' : 'text-slate-400'}`}>{dateOfRef(mat)}</span>
    </span>
  </button>
);

// The picker a staff member opens from the chat composer's plus menu: the
// facility's materials (or the Library), newest first, last 30 days, capped
// so the sheet never runs long. dark gives it the console's dark look.
export const MaterialPickerSheet: React.FC<{
  open: boolean;
  items: StudyMaterial[];
  emptyNote: string;
  dark?: boolean;
  onPick: (m: StudyMaterial) => void;
  onClose: () => void;
}> = ({ open, items, emptyNote, dark, onPick, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border shadow-2xl animate-in slide-in-from-bottom-4 duration-200 max-h-[80vh] flex flex-col ${dark ? 'bg-slate-950 border-white/10' : 'bg-white border-slate-200'}`}
      >
        <div className={`px-4 pt-4 pb-3 border-b ${dark ? 'border-white/10' : 'border-slate-100'}`}>
          <div className={`mx-auto mb-2.5 h-1.5 w-10 rounded-full sm:hidden ${dark ? 'bg-white/20' : 'bg-slate-200'}`} />
          <h3 className={`text-sm font-black tracking-tight ${dark ? 'text-slate-100' : 'text-slate-900'}`}>Share a study material</h3>
          <p className={`text-[11px] font-medium mt-0.5 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>Last 30 days, newest first. Pick one to attach.</p>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {items.length === 0 ? (
            <p className={`text-xs font-medium text-center py-8 px-6 ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{emptyNote}</p>
          ) : (
            items.map((m) => (
              <button
                key={String(m.id || '')}
                type="button"
                onClick={() => onPick(m)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left border transition active:scale-[0.99] cursor-pointer ${dark ? 'bg-white/5 border-white/10 hover:border-white/25' : 'bg-slate-50 border-slate-100 hover:border-slate-200'}`}
              >
                <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${dark ? 'bg-orange-500/15 text-orange-300' : 'bg-orange-50 text-orange-600'}`}>
                  <BookOpen className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[12.5px] font-bold truncate ${dark ? 'text-slate-100' : 'text-slate-800'}`}>{m.title || 'Study material'}</span>
                  <span className={`block text-[10px] font-medium truncate ${dark ? 'text-slate-400' : 'text-slate-400'}`}>{[m.subject, m.topic, dateOf(m.uploadedAt)].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))
          )}
        </div>
        <div className={`p-3 border-t ${dark ? 'border-white/10' : 'border-slate-100'}`}>
          <button
            type="button"
            onClick={onClose}
            className={`w-full h-10 rounded-xl text-xs font-extrabold cursor-pointer transition ${dark ? 'bg-white/10 text-slate-200 hover:bg-white/15' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

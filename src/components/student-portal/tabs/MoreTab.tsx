import React, { useEffect, useMemo, useRef, useState } from 'react';
import { subjectDepartments, subjectTagLabel, programmeSubjectMinimum, subjectShortfallNote } from '../../../lib/examSubjects';
import { createPortal } from 'react-dom';
import { initialsAvatar } from '../../../lib/avatar';
import { nextPaymentDue, formatDateLong } from '../../../lib/paymentDates';
import { useApp } from '../../../context/AppContext';
import { resolveStudentFee, studentProgrammeCount, studentProgrammeSet } from '../../../lib/fees';
import { programmePicksOf, liveProgrammePicks } from '../../../lib/programmeGate';
import { DEFAULT_FACILITY_POLICY, policyBlocks } from '../../../lib/facilityPolicy';
import { useProgrammePackages } from '../../../lib/programmePackages';
import { getAuth, signInWithEmailAndPassword, updatePassword } from 'firebase/auth';
import { api, Json } from '../../tos/tosShared';
import { Student } from '../../../types';
import { ModernSelect } from '../../ui/ModernSelect';
import { brandVars } from '../../../lib/brand';
import {
  User,
  GraduationCap,
  CreditCard,
  Receipt,
  KeyRound,
  Palette,
  Camera,
  HelpCircle,
  FileText,
  LogOut,
  ChevronRight,
  CheckCircle2,
  Copy,
  Phone,
  Mail,
  MapPin,
  Globe,
  MessageSquare,
  X,
  Sun,
  Moon,
  Laptop,
  ShieldCheck,
  Check,
  AlertCircle,
  Calendar,
  DollarSign,
  Delete,
  Eye,
  EyeOff,
  Building2,
  Banknote,
  BookOpen,
  Upload,
  Image as ImageIcon,
} from 'lucide-react';

/** A real profile picture, never the placeholder stock avatars the demo
 *  data shipped with. Empty string means "show the initials circle". */
function realAvatar(url?: string): string {
  if (!url) return '';
  if (url.includes('photo-1534528741775') || url.includes('photo-1517841905240')) return '';
  return url;
}

/** Shrinks a phone photo in the browser before upload, so a weak connection
 *  is never asked to carry a full camera shot. */
async function shrinkImage(file: File, maxEdge: number): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('The picture could not be read.'));
    fr.readAsDataURL(file);
  });
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(raw); return; }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(raw);
      }
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}

function cardEsc(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** The ID card, drawn as an SVG: a simple portrait card, the photo centred at
 *  the top and every word in white and gold on the deep navy, with no student
 *  number and no barcode. The same design is shown in the popup and downloaded
 *  as a picture, so the saved copy always matches what the student sees. Every
 *  word comes from the student's own record. */
function buildCardSvg(opts: {
  centreName: string;
  name: string;
  programme: string;
  department: string;
  session: string;
  groups: Array<{ programme: string; subjects: string[] }>;
  avatarDataUrl: string | null;
  initials: string;
  status: string;
}): { svg: string; height: number } {
  const { centreName, name, programme, department, session, groups, avatarDataUrl, initials, status } = opts;
  const GOLD = '#EAB308';
  const GOLD_SOFT = '#FDE68A';
  // Batch 108 (thickened batch 113): the facility name wraps into two balanced centred lines when
  // it is long (the same rule the rest of the app uses), so it reads big and
  // white instead of shrinking into a thin, washed-out line.
  const centreUpper = centreName.toUpperCase();
  const centreLines: string[] = [];
  if (centreUpper.length > 22) {
    const words = centreUpper.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      let best = 1;
      let bestDiff = Infinity;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(' ');
        const b = words.slice(i).join(' ');
        if (Math.abs(a.length - b.length) < bestDiff) { bestDiff = Math.abs(a.length - b.length); best = i; }
      }
      centreLines.push(words.slice(0, best).join(' '), words.slice(best).join(' '));
    } else {
      centreLines.push(centreUpper);
    }
  } else {
    centreLines.push(centreUpper);
  }
  const centreLineLen = Math.max(...centreLines.map((l) => l.length), 1);
  const centreSize = centreLines.length > 1 ? (centreLineLen > 18 ? 14 : 16) : 17;
  const centreSubtitleY = centreLines.length > 1 ? 96 : 84;
  const nameSize = name.length > 22 ? 15 : name.length > 16 ? 18 : 21;
  const statusWord = `${String(status).toUpperCase()}${session ? ` \u00b7 ${session}` : ''}`;
  const photo = avatarDataUrl
    ? `<image x="132" y="122" width="176" height="176" preserveAspectRatio="xMidYMid slice" clip-path="url(#photoRound)" href="${avatarDataUrl}"/>`
    : `<circle cx="220" cy="210" r="88" fill="#263449"/><text x="220" y="222" font-family="Arial, sans-serif" font-size="34" font-weight="bold" fill="#CBD5E1" text-anchor="middle">${cardEsc(initials)}</text>`;
  // Batch 323: registered subjects sit in full under each exam programme the
  // student registered for. One programme reads as one list; two or more put
  // the programme's name above its own subjects. No name is shortened and no
  // "+n more" chip exists, so the card simply grows to hold every subject at
  // its full length in a slightly smaller font.
  const LINE_H = 13.5;
  const subjGroups = (groups || []).filter((g) => g.subjects.length > 0);
  const blocks: string[] = [];
  let subjY = 622;
  subjGroups.forEach((g) => {
    const many = subjGroups.length > 1;
    if (many && g.programme) {
      blocks.push(`<text x="40" y="${subjY.toFixed(1)}" font-family="Arial, sans-serif" font-size="10" font-weight="900" fill="#FFFFFF" letter-spacing="1">${cardEsc(g.programme)}</text>`);
      subjY += LINE_H;
    }
    g.subjects.forEach((s) => {
      blocks.push(`<circle cx="45" cy="${(subjY - 3).toFixed(1)}" r="1.6" fill="${GOLD}"/><text x="54" y="${subjY.toFixed(1)}" font-family="Arial, sans-serif" font-size="9.5" font-weight="bold" fill="${GOLD_SOFT}">${cardEsc(s)}</text>`);
      subjY += LINE_H;
    });
    if (many) subjY += 4;
  });
  const sepY = subjGroups.length === 0 ? 662 : subjY + 6;
  const footerY = sepY + 22;
  const cardH = Math.max(700, Math.ceil(footerY + 16));
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="${cardH}" viewBox="0 0 440 ${cardH}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0A1020"/><stop offset="0.55" stop-color="#111C33"/><stop offset="1" stop-color="#1B2540"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0" r="0.8">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="0.18"/><stop offset="0.55" stop-color="${GOLD}" stop-opacity="0.05"/><stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="round"><rect x="8" y="8" width="424" height="${cardH - 16}" rx="28"/></clipPath>
    <clipPath id="photoRound"><circle cx="220" cy="210" r="86"/></clipPath>
  </defs>
  <g clip-path="url(#round)">
    <rect x="0" y="0" width="440" height="${cardH}" fill="url(#bg)"/>
    <rect x="0" y="0" width="440" height="${cardH}" fill="url(#glow)"/>
    ${centreLines.length > 1
      ? `<text x="220" y="52" font-family="Arial, sans-serif" font-size="${centreSize}" font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.7" paint-order="stroke" letter-spacing="1.2" text-anchor="middle">${cardEsc(centreLines[0])}</text><text x="220" y="74" font-family="Arial, sans-serif" font-size="${centreSize}" font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.7" paint-order="stroke" letter-spacing="1.2" text-anchor="middle">${cardEsc(centreLines[1])}</text>`
      : `<text x="220" y="62" font-family="Arial, sans-serif" font-size="${centreSize}" font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.7" paint-order="stroke" letter-spacing="1.2" text-anchor="middle">${cardEsc(centreLines[0])}</text>`}
    <text x="220" y="${centreSubtitleY}" font-family="Arial, sans-serif" font-size="9.5" fill="${GOLD_SOFT}" letter-spacing="3" text-anchor="middle">STUDENT IDENTITY CARD</text>
    ${photo}
    <circle cx="220" cy="210" r="88" fill="none" stroke="${GOLD}" stroke-width="3.5"/>
    <text x="220" y="338" font-family="Arial, sans-serif" font-size="${nameSize}" font-weight="bold" fill="#FFFFFF" text-anchor="middle">${cardEsc(name)}</text>
    <text x="220" y="364" font-family="Arial, sans-serif" font-size="11" font-weight="bold" fill="${GOLD_SOFT}" letter-spacing="1.5" text-anchor="middle">${cardEsc(statusWord)}</text>
    <rect x="40" y="390" width="360" height="1" fill="${GOLD}" fill-opacity="0.35"/>
    <text x="40" y="422" font-family="Arial, sans-serif" font-size="9.5" fill="${GOLD}" letter-spacing="2">PROGRAMME</text>
    <text x="40" y="444" font-family="Arial, sans-serif" font-size="15" font-weight="bold" fill="#FFFFFF">${cardEsc(programme || '\u2014')}</text>
    <text x="40" y="480" font-family="Arial, sans-serif" font-size="9.5" fill="${GOLD}" letter-spacing="2">DEPARTMENT</text>
    <text x="40" y="502" font-family="Arial, sans-serif" font-size="15" font-weight="bold" fill="#FFFFFF">${cardEsc(department || '\u2014')}</text>
    <text x="40" y="538" font-family="Arial, sans-serif" font-size="9.5" fill="${GOLD}" letter-spacing="2">SESSION</text>
    <text x="40" y="560" font-family="Arial, sans-serif" font-size="15" font-weight="bold" fill="#FFFFFF">${cardEsc(session || '\u2014')}</text>
    <text x="40" y="600" font-family="Arial, sans-serif" font-size="9.5" fill="${GOLD}" letter-spacing="2">REGISTERED SUBJECTS</text>
    ${subjGroups.length === 0 ? `<text x="40" y="626" font-family="Arial, sans-serif" font-size="11" fill="#94A3B8">None registered yet</text>` : blocks.join('')}
    <rect x="40" y="${sepY.toFixed(1)}" width="360" height="1" fill="#FFFFFF" fill-opacity="0.08"/>
    <text x="220" y="${footerY.toFixed(1)}" font-family="Arial, sans-serif" font-size="10" font-weight="900" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="0.5" paint-order="stroke" text-anchor="middle">Issued by the facility</text>
  </g>
  <rect x="8" y="8" width="424" height="${cardH - 16}" rx="28" fill="none" stroke="${GOLD}" stroke-opacity="0.55" stroke-width="2"/>
</svg>`, height: cardH };
}

// Batch 128: the ID card mirrors the student's live registration. Academic
// picks are saved on the student as programmes ({programmeId, programmeName,
// subjects}); the legacy single programmeName/subjects fields stay as the
// fallback so old records keep their card. Picks naming a programme the
// facility has since deleted are filtered out against the live list when
// that list is loaded.
function cardProgrammeOf(student: any, liveNames: string[]): { programme: string; subjects: string[] } {
  const names = (liveNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean);
  const picks = (Array.isArray(student?.programmes) ? student.programmes : []).filter((p: any) =>
    names.length === 0 || names.includes(String(p?.programmeName || '').trim().toLowerCase())
  );
  const programme = picks
    .map((p: any) => String(p?.programmeName || '').trim())
    .filter(Boolean)
    .join(' · ');
  const subjects: string[] = [];
  picks.forEach((p: any) =>
    (Array.isArray(p?.subjects) ? p.subjects : []).forEach((s: any) => {
      const v = String(s).trim();
      if (v && !subjects.includes(v)) subjects.push(v);
    })
  );
  return {
    programme: programme || String(student?.programmeName || '').trim(),
    subjects: subjects.length > 0 ? subjects : (Array.isArray(student?.subjects) ? student.subjects : []),
  };
}

/** Batch 323: the exam programmes the student registered for, each carrying
 *  its own subjects in full. The ID card lists every programme's subjects
 *  under that programme, so a two-programme student reads one list per
 *  programme and no subject is ever shortened or folded into a "+n more"
 *  chip. The legacy single-programme fields stay as the fallback. */
function cardProgrammeGroups(student: any, liveNames: string[]): Array<{ programme: string; subjects: string[] }> {
  const names = (liveNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean);
  const picks = (Array.isArray(student?.programmes) ? student.programmes : []).filter((p: any) =>
    names.length === 0 || names.includes(String(p?.programmeName || '').trim().toLowerCase())
  );
  const groups = picks
    .map((p: any) => ({
      programme: String(p?.programmeName || '').trim(),
      subjects: (Array.isArray(p?.subjects) ? p.subjects : []).map((s: any) => String(s).trim()).filter(Boolean),
    }))
    .filter((g) => g.programme || g.subjects.length > 0);
  if (groups.length === 0) {
    const legacy = (Array.isArray(student?.subjects) ? student.subjects : []).map((s: any) => String(s).trim()).filter(Boolean);
    if (legacy.length > 0) groups.push({ programme: String(student?.programmeName || '').trim(), subjects: legacy });
  }
  return groups;
}

/** A read-only details row: the label and the saved value, nothing to edit. */
function ReadOnlyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
      <span className="text-[10px] text-slate-400 font-semibold block uppercase mb-1">{label}</span>
      <span className="font-bold text-slate-900 block leading-tight break-words">{value || '\u2014'}</span>
    </div>
  );
}

/** Dates saved as YYYY-MM-DD, shown the way people read them. */
function fmtDob(v: string): string {
  if (!v) return '';
  const d = new Date(`${v}T00:00:00`);
  return isNaN(d.getTime()) ? v : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface MoreTabProps {
  student: Student;
}

type ModalType =
  | 'personal_details'
  | 'academic_details'
  | 'id_card'
  | 'tuition_statement'
  | 'change_password'
  | 'theme_settings'
  | 'help_support'
  | 'exam_policy'
  | 'logout'
  | null;

// Batch 126: evidence photos come in big from phone cameras. Downscale in the
// browser (long edge capped at 2000px, JPEG) so a 15MB camera snap still
// previews crisply and submits as a light data URL. PDFs pass through raw.
const downscaleEvidenceImage = (dataUrl: string): Promise<string> =>
  new Promise((resolve) => {
    if (!/^data:image\//.test(dataUrl)) { resolve(dataUrl); return; }
    const img = new Image();
    img.onload = () => {
      const longEdge = Math.max(img.width || 1, img.height || 1);
      if (dataUrl.length < 1_500_000 && longEdge <= 2000) { resolve(dataUrl); return; }
      const scale = Math.min(1, 2000 / longEdge);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
      canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(dataUrl); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });

/**
 * Batch 244: which subjects a student sees when picking. The department a
 * subject belongs to decides: General subjects (and subjects with no
 * department on file) are open to every department — USE OF ENGLISH among
 * them — while Science, Commercial and Arts subjects show only to a student
 * whose department matches. The active department is the editor's live draft
 * while the student is editing, the saved department otherwise, so changing
 * the dropdown reshapes the lists straight away.
 */
const departmentAllows = (department: unknown, activeDept: string): boolean => {
  // Batch 301: a subject's tag list (economics = Commercial + Arts) opens
  // it to every department on the list; General still opens it to everyone.
  const list = (Array.isArray(department) ? department : [department]).map((d) => String(d ?? '').trim()).filter(Boolean);
  if (!list.length) return true;
  if (list.some((d) => ['general', 'other'].includes(d.toLowerCase()))) return true;
  const active = String(activeDept || '').trim().toLowerCase();
  return !!active && list.some((d) => d.toLowerCase() === active);
};

export const MoreTab: React.FC<MoreTabProps> = ({ student }) => {
  const {
    activeCentre,
    settings,
    payments,
    recordPayment,
    updateStudent,
    addToast,
    setViewMode,
    setAdminSection,
    bgTheme,
    setBgTheme,
    isAdmin,
    logout,
    brandAccent,
    centreName,
    subjects,
    programmes,
  } = useApp();
  const dark = bgTheme === 'dark';

  // Fee read live from the student's programme, so an admin fee change lands here at once.
  // BATCH 116: the facility's fee packages price a multi-programme student.
  const packages = useProgrammePackages(student.centreId);
  const programmeCount = studentProgrammeCount(student);
  const liveFee = resolveStudentFee(student, programmes, packages);
  const liveBalance = Math.max(0, liveFee - Number(student.paidAmount || 0));

  // Active bottom splash-up modal
  const [activeModal, setActiveModal] = useState<ModalType>(null);

  // My subjects: view and edit the student's registered subjects from the centre's own list
  // Batch 117: the "finish your subjects" nudges on practice and mocks land
  // on the academic details editor itself, where subjects are picked on the
  // Registered Subjects card. The legacy subjects popup stays only for
  // facilities that never set up exam programmes.
  const [showSubjectsEditor, setShowSubjectsEditor] = useState<boolean>(() => {
    try {
      if (
        sessionStorage.getItem('EXCELLENCE_open_subject_editor') === '1' ||
        sessionStorage.getItem('EXCELLENCE_open_academic_details') === '1'
      ) {
        sessionStorage.removeItem('EXCELLENCE_open_subject_editor');
        sessionStorage.removeItem('EXCELLENCE_open_academic_details');
        setTimeout(() => { setActiveModal('academic_details'); setAcadEditing(true); }, 0);
      }
    } catch {}
    return false;
  });
  const [subjectSearch, setSubjectSearch] = useState('');
  const [draftSubjects, setDraftSubjects] = useState<Set<string>>(() => new Set<string>());
  const [savingSubjects, setSavingSubjects] = useState(false);

  // Only this centre's subjects, never another centre's.
  const centreSubjects = subjects.filter(
    (sub) => !student.centreId || !sub.centreId || sub.centreId === student.centreId
  );
  const registeredNames = useMemo(
    () => (student.subjects || []).map((n) => String(n).trim()).filter(Boolean),
    [student]
  );
  const departmentOf = (name: string): string => {
    const found = centreSubjects.find((sub) => sub.name.trim().toLowerCase() === name.trim().toLowerCase());
    return found ? subjectDepartments(found)[0] || 'Other' : 'Other';
  };
  const groupOrder = ['General', 'Science', 'Commercial', 'Arts', 'Other'];
  const groupedRegistered = useMemo(() => {
    const acc: Record<string, string[]> = {};
    registeredNames.forEach((name) => {
      const dept = departmentOf(name);
      (acc[dept] = acc[dept] || []).push(name);
    });
    return acc;
  }, [registeredNames, centreSubjects]);

  // Batch 120: the view side of the Registered Subjects card. Each programme
  // the student sits is a toggle chip; the one tapped shows that programme's
  // own registered subjects beneath it, before any editing.
  const viewProgrammes = useMemo(
    () => studentProgrammeSet(student).map((p) => p.programmeName).filter(Boolean),
    [student]
  );
  const [viewTrack, setViewTrack] = useState<string>('');
  // When adding subjects the student sees General subjects plus the ones for
  // their own department; everything comes from the facility's registered
  // subjects, never a hardcoded list.
  const selectableCentreSubjects = centreSubjects.filter(
    (sub) => departmentAllows(sub.departments || sub.department, student.department || '')
  );
  const filteredCentreSubjects = selectableCentreSubjects.filter(
    (sub) => sub.name.toLowerCase().includes(subjectSearch.trim().toLowerCase())
  );

  const openSubjectsEditor = () => {
    // The draft starts from this facility's own subject list: names that are
    // not registered facility subjects (old demo data such as Economics) are
    // dropped here, so saving writes only real subjects back to the record.
    const canonical = new Map(
      centreSubjects.map((sub) => [sub.name.trim().toLowerCase(), sub.name.trim()])
    );
    setDraftSubjects(
      new Set(
        registeredNames
          .map((n) => canonical.get(n.trim().toLowerCase()))
          .filter((n): n is string => !!n)
      )
    );
    setSubjectSearch('');
    setShowSubjectsEditor(true);
  };
  const toggleDraftSubject = (name: string) => {
    setDraftSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };
  const saveSubjects = async () => {
    setSavingSubjects(true);
    try {
      // BATCH 1011: a saved subject can no longer ride in from another
      // department. The picker only offers General subjects and the
      // student's own department's; anything else the record carried drops
      // here instead of being written straight back.
      const cleanedSubjects = Array.from(draftSubjects as Set<string>)
        .filter((s) => {
          const found = centreSubjects.find(
            (sub) => sub.name.trim().toLowerCase() === String(s).trim().toLowerCase()
          );
          if (!found) return true;
          return departmentAllows(found.departments || found.department, student.department || '');
        })
        .sort((a, b) => a.localeCompare(b));
      await updateStudent(
        student.id,
        { subjects: cleanedSubjects },
        { silent: true }
      );
      addToast({
        type: 'success',
        title: 'Registered Subjects Updated',
        description: `${cleanedSubjects.length} subject${cleanedSubjects.length === 1 ? '' : 's'} saved to your record.`,
      });
      setShowSubjectsEditor(false);
    } catch (e) {
      console.error(e);
    } finally {
      setSavingSubjects(false);
    }
  };

  // Subject picker as a popup: the single button on the Registered Subjects
  // card opens it, the picker lists only the facility's registered subjects,
  // and Save writes the ticked ones back. Rendered through a portal so it
  // sits above the Academic details modal on every screen size.
  const subjectsModal = showSubjectsEditor
    ? createPortal(
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center"
          style={brandVars(brandAccent)}
          onClick={() => setShowSubjectsEditor(false)}
        >
          <div
            className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-100 max-h-[85vh] flex flex-col animate-in fade-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-black text-slate-900">Registered subjects</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pick from your facility's registered subjects. General subjects are open to everyone; your department's subjects show once you pick it.
                </p>
              </div>
              <button
                onClick={() => setShowSubjectsEditor(false)}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
              {selectableCentreSubjects.length === 0 ? (
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                  {centreSubjects.length === 0
                    ? "Your facility hasn't set up its subject list yet. Please ask your facility to add subjects."
                    : 'Choose your department in Academic details to see department subjects.'}
                </p>
              ) : (
                <>
                  <input
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder="Search your facility's subjects"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-600/30"
                  />
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-100 bg-white divide-y divide-slate-100">
                    {filteredCentreSubjects.map((sub) => {
                      const checked = draftSubjects.has(sub.name);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => toggleDraftSubject(sub.name)}
                          className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left"
                        >
                          <div className="flex items-center space-x-2.5 min-w-0">
                            <span
                              className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 ${
                                checked ? 'bg-orange-600 border-orange-600 text-white' : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked ? <Check className="w-3 h-3" /> : null}
                            </span>
                            <span className="text-xs font-semibold text-slate-800 truncate">{sub.name}</span>
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 shrink-0 ml-2">{subjectTagLabel(sub)}</span>
                        </button>
                      );
                    })}
                    {filteredCentreSubjects.length === 0 ? (
                      <div className="px-3 py-2.5 text-xs text-slate-400 font-medium">No subjects match your search.</div>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-500">{draftSubjects.size} selected</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSubjectsEditor(false)}
                        className="h-10 px-4 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingSubjects}
                        onClick={saveSubjects}
                        className="h-10 px-4 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {savingSubjects ? 'Saving...' : 'Save subjects'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  // The facility's registered exam programmes, so the Programme Track tile in
  // Academic details shows the facility's own programme name (a legacy stored
  // name resolves to it when it matches, case-insensitively).
  const [centreProgrammeNames, setCentreProgrammeNames] = useState<string[]>([]);
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get('centre');
    if (!slug) return;
    let alive = true;
    fetch(`/api/public/programmes?centreId=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no'))))
      .then((d: any) => {
        if (alive && Array.isArray(d.programmes)) {
          setCentreProgrammeNames(d.programmes.map((p: any) => String(p?.name || '')).filter(Boolean));
          setCentreProgrammeObjs(
            d.programmes
              .map((p: any) => ({ name: String(p?.name || ''), subjects: Array.isArray(p?.subjects) ? p.subjects.map(String) : [] }))
              .filter((p: any) => p.name),
          );
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  // Batch 115: the exam registry's subject caps, so each programme's subject
  // picker stops at the exam's TOS maximum (0 = no cap).
  const [centreProgrammeObjs, setCentreProgrammeObjs] = useState<Array<{ name: string; subjects: string[] }>>([]);
  const [examCaps, setExamCaps] = useState<Record<string, { minSubjects: number; maxSubjects: number }>>({});
  // Batch 245: each exam's registry subjects with their departments, so the
  // academic-details editor lists subjects from the registry itself instead
  // of the facility's stored programme snapshot.
  const [examRegistrySubjects, setExamRegistrySubjects] = useState<Record<string, Array<{ name: string; department: string }>>>({});
  useEffect(() => {
    let alive = true;
    fetch('/api/public/exam-registry')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no'))))
      .then((d: any) => {
        if (!alive || !Array.isArray(d.exams)) return;
        const map: Record<string, { minSubjects: number; maxSubjects: number }> = {};
        for (const e of d.exams) map[String(e.name || '').trim().toUpperCase()] = { minSubjects: Number(e.minSubjects) || 0, maxSubjects: Number(e.maxSubjects) || 0 };
        setExamCaps(map);
        // Batch 245: carry each exam's subjects and their departments into
        // the editor, keyed by uppercase exam name.
        const subjMap: Record<string, Array<{ name: string; department: string; departments?: string[]; compulsory?: boolean }>> = {};
        for (const e of d.exams) {
          subjMap[String(e.name || '').trim().toUpperCase()] = Array.isArray(e.subjects)
            ? e.subjects.map((s: any) => ({ name: String(s?.name || ''), department: String(s?.department || ''), departments: Array.isArray(s?.departments) ? s.departments : undefined, compulsory: s?.compulsory === true }))
            : [];
        }
        setExamRegistrySubjects(subjMap);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const capForExam = (name: string) => examCaps[String(name || '').trim().toUpperCase()]?.maxSubjects || 0;
  // Batch 307: the exam registry's pinned compulsory names for one exam,
  // matched to a student's subjects by uppercased name everywhere below.
  const compulsoryForExam = (name: string) =>
    (examRegistrySubjects[String(name || '').trim().toUpperCase()] || [])
      .filter((s: any) => s?.compulsory === true)
      .map((s: any) => String(s?.name || ''))
      .filter(Boolean);
  const isCompulsorySubject = (examName: string, sub: string) =>
    compulsoryForExam(examName).some((n: string) => n.trim().toUpperCase() === String(sub || '').trim().toUpperCase());

  const programmeTrackLabel = useMemo(() => {
    const wanted = (student.programmeName || '').trim().toLowerCase();
    if (!wanted) return '';
    // BATCH 123: in a facility with exam programmes, a stored track name that
    // no longer matches a live programme was deleted, so stop showing it.
    if (centreProgrammeNames.length > 0) {
      return centreProgrammeNames.find((n) => String(n || '').trim().toLowerCase() === wanted) || '';
    }
    return student.programmeName || '';
  }, [student.programmeName, centreProgrammeNames]);
  // Academic details holds a draft of the department and the programme track
  // until the student saves. Saving both together is what switches the fee:
  // when the track is one of the facility's programmes, that programme's
  // approved fee becomes the student's fee, applied by the server so the
  // balance and status stay consistent.
  const [acadDeptDraft, setAcadDeptDraft] = useState<string>(student.department || '');
  const [acadTrackDraft, setAcadTrackDraft] = useState<string>(programmeTrackLabel || '');
  // Batch 115: the multi-programme picks. Seeded from the student's own
  // programmes when present, else from the legacy single programme track.
  const [acadPicks, setAcadPicks] = useState<Array<{ programmeId: string; programmeName: string; subjects: string[] }>>([]);
  const [acadPicksBase, setAcadPicksBase] = useState<string>('[]');
  const acadPicksJson = JSON.stringify(acadPicks);
  const toggleAcadProgramme = (name: string) => {
    setAcadPicks((prev) => {
      const k = name.toLowerCase();
      if (prev.some((x) => x.programmeName.toLowerCase() === k)) {
        return prev.filter((x) => x.programmeName.toLowerCase() !== k);
      }
      return [...prev, { programmeId: '', programmeName: name, subjects: compulsoryForExam(name) }];
    });
  };
  // Extra ticks past the exam's cap are ignored (0 = no cap).
  // Batch 308: a true toggle — tap a picked subject to remove it, tap an
  // unpicked one to add it. A pinned compulsory subject still cannot be
  // unticked, and the exam's cap still blocks extra picks (0 = no cap).
  const toggleAcadSubject = (name: string, sub: string, cap: number) => {
    setAcadPicks((prev) => prev.map((x) => {
      if (x.programmeName.toLowerCase() !== name.toLowerCase()) return x;
      const has = x.subjects.includes(sub);
      if (has && isCompulsorySubject(name, sub)) return x;
      if (has) return { ...x, subjects: x.subjects.filter((s) => s !== sub) };
      // BATCH 1017: the cap counts the subjects that survive the save's
      // cleanup, never the raw picks, so a chip that shows checked but drops
      // from the shortfall count can no longer silently eat the exam's last
      // slot and dead-end the student.
      const keptCount = keptAcadSubjects(name, x.subjects).length;
      if (cap > 0 && keptCount >= cap) return x;
      return { ...x, subjects: [...x.subjects, sub] };
    }));
  };
  // Batch 939: changing department resets the subject picks. The picks on
  // file came from the previous department, so leaving them in place filled
  // the exam's subject cap with subjects the student no longer sits and
  // made the new department's subjects hard to add. The moment the
  // department changes, every non-compulsory pick drops and only the
  // compulsory subjects stay, so the student starts the new combination
  // fresh instead of fighting the old one.
  const changeAcadDept = (val: string) => {
    if (val === acadDeptDraft) { setAcadDeptDraft(val); return; }
    setAcadDeptDraft(val);
    setAcadPicks((prev) => prev.map((x) => {
      const kept = x.subjects.filter((s) => isCompulsorySubject(x.programmeName, s));
      // BATCH 1017: the registry's compulsory names are re-added here, so the
      // reset is deterministic even when the registry landed after the picks
      // were made and the old filter would have stripped everything.
      const missing = compulsoryForExam(x.programmeName).filter((c) => !kept.some((k) => String(k).trim().toUpperCase() === String(c).trim().toUpperCase()));
      return { ...x, subjects: [...kept, ...missing] };
    }));
  };
  // BATCH 1011: the combination a save writes can no longer carry a previous
  // department's subjects. Every pick keeps its compulsory subjects and the
  // subjects the department being saved allows; anything else drops. Names
  // outside the facility's subject registry stay untouched.
  const allowedUnderAcadDept = (name: string): boolean => {
    const found = centreSubjects.find(
      (sub) => sub.name.trim().toLowerCase() === String(name).trim().toLowerCase()
    );
    if (!found) return true;
    return departmentAllows(found.departments || found.department, String(acadDeptDraft || '').trim());
  };
  // BATCH 1017: the exam registry is what the picker lists subjects from, so
  // a subject the registry allows under the department being saved survives
  // the save's cleanup even when the facility's stored record for that name
  // says otherwise. Before this, one picked subject could sit checked in the
  // picker yet drop out of the shortfall count, and with the cap counting raw
  // picks the student was stuck: a full-looking combination and a note still
  // demanding one more, with no tap able to fix it.
  const registryAllowsUnderDraft = (programmeName: string, sub: string): boolean => {
    const list = examRegistrySubjects[String(programmeName || '').trim().toUpperCase()] || [];
    const found = list.find((s: any) => String(s?.name || '').trim().toUpperCase() === String(sub || '').trim().toUpperCase());
    if (!found) return false;
    return departmentAllows(found.departments || found.department, String(acadDeptDraft || '').trim());
  };
  // The subjects of a pick that survive the save's cleanup: compulsory,
  // allowed by the facility's own record, or allowed by the exam registry —
  // the same set the picker lets the student tap. The cap, the selected
  // counter and the shortfall note all read this set, so what the student
  // sees and what the count says can never split apart again.
  const keptAcadSubjects = (programmeName: string, subjects: string[]): string[] =>
    (subjects || []).filter((s) => isCompulsorySubject(programmeName, s) || allowedUnderAcadDept(s) || registryAllowsUnderDraft(programmeName, s));
  const sanitizeAcadPicks = (picks: typeof acadPicks) =>
    picks.map((x) => ({ ...x, subjects: keptAcadSubjects(x.programmeName, x.subjects) }));
  // BATCH 1017: the registry's compulsory subjects must actually sit in the
  // pick, not just light the chip. A programme ticked before the registry
  // loaded seeded none, so the compulsory chip rendered checked (compulsory
  // chips always render on) while the count missed it — the student saw every
  // subject ticked and the note still demanding one more, and the chip can
  // never be unticked. Sync them in whenever the registry lands; a
  // compulsory subject can never be unticked, so this only ever adds what
  // was missing.
  useEffect(() => {
    setAcadPicks((prev) => prev.map((x) => {
      const comp = compulsoryForExam(x.programmeName);
      if (comp.length === 0) return x;
      const missing = comp.filter((c) => !x.subjects.some((sub) => String(sub).trim().toUpperCase() === String(c).trim().toUpperCase()));
      return missing.length === 0 ? x : { ...x, subjects: [...x.subjects, ...missing] };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examRegistrySubjects]);
  const [savingAcad, setSavingAcad] = useState(false);
  // Batch 107: academic details are read-only until Edit, the same pattern as
  // personal details.
  const [acadEditing, setAcadEditing] = useState(false);
  // Batch 244: the department ruling the subject lists right now — the
  // editor's live draft while editing, the saved department otherwise.
  const acadActiveDept = String((acadEditing ? acadDeptDraft : student.department) || '').trim();
  // Batch 175: a ticked programme's subjects are listed out under it, so the
  // old open-dropdown state is gone.
  // Batch 120: the first programme track is selected by default when the
  // academic details modal opens, so the view always shows a subject list.
  useEffect(() => {
    if (activeModal === 'academic_details' && !acadEditing && viewProgrammes.length > 0) {
      setViewTrack((cur) =>
        cur && viewProgrammes.some((n) => n.trim().toLowerCase() === cur.trim().toLowerCase())
          ? cur
          : viewProgrammes[0]
      );
    }
  }, [activeModal, acadEditing, viewProgrammes]);
  // The editor's seed: the stored record, with ghost picks pruned (BATCH 123).
  const baseAcadPicks = () => {
    const multi = Array.isArray(student.programmes) && student.programmes.length
      ? (student.programmes as any[])
          .map((p: any) => ({
            programmeId: String(p?.programmeId || ''),
            programmeName: String(p?.programmeName || ''),
            subjects: Array.isArray(p?.subjects) ? p.subjects.map(String) : [],
          }))
          .filter((p: any) => p.programmeName)
      : [];
    // BATCH 123: a programme deleted after the student registered leaves a
    // ghost pick in the stored array; the editor seeds only picks that still
    // match a live facility programme, so the deleted name never shows here.
    const pruned = centreProgrammeNames.length > 0 ? liveProgrammePicks(multi, centreProgrammeNames) : multi;
    return pruned.length > 0
      ? pruned
      : programmeTrackLabel
        ? [{ programmeId: '', programmeName: programmeTrackLabel, subjects: (student.subjects || []).map(String) }]
        : [];
  };
  // BATCH 1011: a live student update no longer clobbers an edit in progress.
  // The students list streams, so any write to any student record hands this
  // effect a fresh programmes/subjects reference; the effect then re-seeded
  // the editor straight from the saved record, silently undoing
  // changeAcadDept's reset mid-edit and bringing the previous department's
  // subjects back while the student was still choosing. While the editor is
  // open in edit mode the draft stands; the modal-close reset (batch 127)
  // and the save path below keep the draft honest.
  useEffect(() => {
    if (acadEditing) return;
    setAcadDeptDraft(student.department || '');
    setAcadTrackDraft(programmeTrackLabel || '');
    const picks = baseAcadPicks();
    setAcadPicks(picks);
    setAcadPicksBase(JSON.stringify(picks));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id, student.department, student.programmeName, student.programmes, student.subjects, centreProgrammeNames, acadEditing]);
  // BATCH 127: leaving the academic details modal without saving discards the
  // whole edit session: edit mode closes and every draft resets to the
  // stored record, so reopening always shows
  // the read-only view exactly as it was before the edit began.
  const prevAcadModalRef = useRef(activeModal);
  useEffect(() => {
    if (prevAcadModalRef.current === 'academic_details' && activeModal !== 'academic_details') {
      setAcadEditing(false);
      setAcadDeptDraft(student.department || '');
      setAcadTrackDraft(programmeTrackLabel || '');
      const picks = baseAcadPicks();
      setAcadPicks(picks);
      setAcadPicksBase(JSON.stringify(picks));
    }
    prevAcadModalRef.current = activeModal;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeModal]);
  // BATCH 1011: a stored combination carrying a previous department's
  // subjects lights the Save button too. Saving is what cleans it, so a
  // legacy carry-over clears on the next save even when nothing else changed.
  const sanitizedAcadPicks = useMemo(
    () => sanitizeAcadPicks(acadPicks),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [acadPicks, centreSubjects, acadDeptDraft]
  );
  // Batch 1014: a subject combination short of its programme's minimum holds
  // the save. JAMB needs 4 subjects, WAEC and NECO need 9; every short
  // programme is listed so the student knows exactly what to add. When the
  // facility has no registered subjects to pick from the save stands instead
  // of trapping the student (the batch 1011 relaxation).
  const academicShortfalls = useMemo(
    () => (sanitizedAcadPicks || [])
      .map((x: any) => ({ name: String(x.programmeName || ''), note: subjectShortfallNote(x.programmeName, (x.subjects || []).length) }))
      .filter((x: any) => x.note),
    [sanitizedAcadPicks]
  );
  const academicShortfallNotes =
    selectableCentreSubjects.length === 0 ? [] : academicShortfalls.map((x: any) => x.note);
  const academicDirty =
    (acadDeptDraft || '') !== (student.department || '') ||
    (acadTrackDraft || '') !== (programmeTrackLabel || '') ||
    acadPicksJson !== acadPicksBase ||
    JSON.stringify(sanitizedAcadPicks) !== acadPicksJson;
  const handleSaveAcademic = async () => {
    if (savingAcad || !academicDirty) return;
    // BATCH 1011: a department change refuses to save until the student has
    // picked at least one subject for the new department. Batch 939's reset
    // leaves only the compulsory set, and saving straight away would store
    // exactly that half-state. When the department has no registered
    // subjects to pick from, the save stands instead of trapping the
    // student.
    const deptChanged = String(acadDeptDraft || '') !== String(student.department || '');
    const cleaned = sanitizedAcadPicks;
    if (
      deptChanged &&
      selectableCentreSubjects.length > 0 &&
      cleaned.some((x) => x.subjects.every((s) => isCompulsorySubject(x.programmeName, s)))
    ) {
      setAcadPicks(cleaned);
      addToast({
        type: 'error',
        title: 'Pick Your New Subjects',
        description: 'You changed your department. Pick the subjects for it, then save.',
      });
      return;
    }
    // Batch 1014: the save refuses a subject combination below the
    // programme's minimum and says why, so the student adds the missing
    // subjects instead of saving a combination the exam cannot use.
    if (academicShortfallNotes.length > 0) {
      addToast({
        type: 'error',
        title: 'Add More Subjects',
        description: academicShortfallNotes[0],
      });
      return;
    }
    setSavingAcad(true);
    try {
      const d: any = await api('/api/student/programme-fee', {
        method: 'POST',
        body: { department: acadDeptDraft, programmes: cleaned },
      });
      const patch: any = {
        department: (d.department || acadDeptDraft) as any,
        programmeName: d.programmeName || acadTrackDraft,
      };
      // Batch 115: carry the multi-programme picks and the legacy fields the
      // server kept in sync (primary programme id/name/exam, subject union).
      if (Array.isArray(d.programmes)) {
        patch.programmes = d.programmes;
        const primary: any = d.programmes[0] || null;
        if (primary && primary.programmeId) patch.programmeId = primary.programmeId;
        if (primary && primary.programmeName) patch.examToRegister = primary.programmeName;
        const union = Array.from(new Set(d.programmes.flatMap((p: any) => p.subjects || [])));
        if (union.length > 0) patch.subjects = union;
      }
      if (d.feeApplied) {
        patch.totalFee = d.totalFee;
        patch.outstandingBalance = d.outstandingBalance;
        patch.paymentStatus = d.paymentStatus;
      }
      await updateStudent(student.id, patch, { silent: true });
      // BATCH 1011: the draft now equals what was saved. The streamed record
      // no longer re-seeds a live edit, so the dirty pair syncs here and the
      // Save button settles instead of staying lit for a second post.
      setAcadPicks(cleaned);
      setAcadPicksBase(JSON.stringify(cleaned));
      const removedCount = acadPicks.reduce(
        (n, x, i) => n + Math.max(0, x.subjects.length - (cleaned[i]?.subjects.length ?? x.subjects.length)),
        0
      );
      addToast({
        type: 'success',
        title: 'Academic Details Saved',
        description:
          (d.feeApplied
            ? `Programme track set. Your fee is now ${settings.currencySymbol}${Number(d.totalFee || 0).toLocaleString()} for this track.`
            : 'Your department and programme track are saved.') +
          (removedCount > 0
            ? ` ${removedCount} subject${removedCount === 1 ? '' : 's'} from the other department were removed.`
            : ''),
      });
    } catch (err: any) {
      addToast({ type: 'error', title: 'Not Saved', description: err?.message || 'Could not save your academic details.' });
    } finally {
      setSavingAcad(false);
    }
  };

  // CH1 Step 1: username lives in Profile. One claim per student, set here,
  // shown on chat and the mock leaderboard, changeable once every 30 days.
  const [usernameInfo, setUsernameInfo] = useState<{
    username: string;
    lastChangedAt: string | null;
    canChangeAt: string | null;
    canChange: boolean;
    mine: boolean;
  } | null>(null);
  const [usernameDraft, setUsernameDraft] = useState('');
  const [usernameCheck, setUsernameCheck] = useState<Json | null>(null);
  const [usernameError, setUsernameError] = useState('');

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const r = await api('/api/student/profile/username');
        if (dead) return;
        const mine = Boolean(r?.studentId) && r.studentId === student.id;
        setUsernameInfo({
          username: String(r?.username || ''),
          lastChangedAt: r?.lastChangedAt || null,
          canChangeAt: r?.canChangeAt || null,
          canChange: Boolean(r?.canChange),
          mine,
        });
        setUsernameDraft(mine ? String(r?.username || '') : '');
      } catch {
        if (!dead) setUsernameInfo({ username: '', lastChangedAt: null, canChangeAt: null, canChange: false, mine: false });
      }
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student.id]);

  useEffect(() => {
    const trimmed = usernameDraft.trim();
    if (!usernameInfo?.mine || trimmed === usernameInfo.username || trimmed.length < 4) {
      setUsernameCheck(null);
      return undefined;
    }
    const t = setTimeout(async () => {
      try {
        const r = await api(`/api/student/profile/username/check?name=${encodeURIComponent(trimmed)}`);
        setUsernameCheck(r);
      } catch { setUsernameCheck(null); }
    }, 400);
    return () => clearTimeout(t);
  }, [usernameDraft, usernameInfo?.mine, usernameInfo?.username]);


  // Theme selection state ('system' | 'light' | 'dark')
  const [selectedTheme, setSelectedTheme] = useState<'system' | 'light' | 'dark'>(() => (bgTheme === 'dark' ? 'dark' : 'light'));

  // Copy indicator state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Personal Details form state
  const [firstName, setFirstName] = useState(student.name.split(' ')[0] || 'John');
  const [lastName, setLastName] = useState(student.name.split(' ').slice(1).join(' ') || 'Ade');
  const [phone, setPhone] = useState(student.phone || '+234 812 345 6789');
  // Batch 109: email, sex and date of birth are read-only everywhere, so
  // they no longer carry change handlers.
  const [email] = useState(student.email || '');
  const [gender] = useState(student.gender || 'Male');
  const [dob] = useState(student.dob || '2008-04-12');
  const [address, setAddress] = useState(student.address || '12 Admiralty Way, Lekki Phase 1, Lagos');
  // Guardian details live under personal details, not academic details.
  const [parentName, setParentName] = useState(student.parentName || '');
  const [parentWhatsapp, setParentWhatsapp] = useState(student.parentWhatsApp || '');

  // Batch 108: personal details are read-only until Edit, and Edit never
  // unlocks the email address, sex or date of birth. The email is the sign-in
  // itself, so nobody changes it here; sex and date of birth belong to the
  // record the facility enrols with.
  const [personalEditing, setPersonalEditing] = useState(false);

  // Password fields state
  const [savingPw, setSavingPw] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  // Tuition Payment state
  // Keep the raw text so the field clears fully; the number is read on submit.
  // Batch 126: the amount starts empty; the student enters what they are
  // paying, part or full. The Pay Full Balance chip fills it on tap.
  const [payAmount, setPayAmount] = useState<string>('');
  const payNum = Number(payAmount) || 0;
  const [paymentMode, setPaymentMode] = useState<'Bank Transfer' | 'Cash'>('Bank Transfer');
  const [paymentNote, setPaymentNote] = useState('');
  const [evidenceDataUrl, setEvidenceDataUrl] = useState<string | null>(null);
  const [evidenceFileName, setEvidenceFileName] = useState<string>('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [activePaymentSubView, setActivePaymentSubView] = useState<'statement' | 'make_payment'>('statement');
  const [previewEvidenceUrl, setPreviewEvidenceUrl] = useState<string | null>(null);
  // BATCH 1054: the history shows the five newest payments until More is tapped.
  const [showAllPayments, setShowAllPayments] = useState(false);

  // Filter payments for this candidate
  const studentPayments = payments.filter(
    (p) => p.studentId === student.id || p.studentName === student.name
  );
  const nextDueISO = nextPaymentDue(studentPayments);

  // Handle personal details save
  // Profile picture: chosen and uploaded right here with the personal
  // details. The server hands out the media host details after checking the
  // signed-in student; nothing is hardcoded in this screen.
  const photoInputRef = React.useRef<HTMLInputElement>(null);
  const [avatarPreview, setAvatarPreview] = useState<string>(() => realAvatar(student.avatar));
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const uploadAvatar = async (file: File) => {
    setPhotoError('');
    if (!file.type.startsWith('image/')) {
      setPhotoError('Choose an image file.');
      return;
    }
    setPhotoBusy(true);
    try {
      const cfg: any = await api('/api/student/profile/upload-config', { method: 'POST' });
      if (!cfg?.ok || !cfg?.cloud || !cfg?.preset) throw new Error('Picture hosting is not set up on this deployment yet.');
      const dataUrl = await shrinkImage(file, 640);
      const form = new FormData();
      form.append('file', dataUrl);
      form.append('upload_preset', String(cfg.preset));
      form.append('folder', String(cfg.folder || 'tos/avatar'));
      const up = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(String(cfg.cloud))}/image/upload`, { method: 'POST', body: form });
      const j: any = await up.json().catch(() => null);
      if (!j?.secure_url) throw new Error(String(j?.error?.message || 'The picture could not be uploaded. Try again.'));
      await updateStudent(student.id, { avatar: String(j.secure_url) });
      setAvatarPreview(String(j.secure_url));
      student.avatar = String(j.secure_url);
    } catch (e: any) {
      setPhotoError(String(e?.message || 'The picture could not be uploaded. Try again.'));
    } finally {
      setPhotoBusy(false);
    }
  };

  // ID card download: the card is drawn as a picture (the student's own
  // photo embedded when they have one) and saved straight to the device.
  const [cardBusy, setCardBusy] = useState(false);
  const downloadIdCard = async () => {
    setCardBusy(true);
    try {
      let photo: string | null = null;
      const av = realAvatar(student.avatar);
      if (av) {
        try {
          const r = await fetch(av, { mode: 'cors' });
          const blob = await r.blob();
          photo = await new Promise<string>((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result));
            fr.onerror = () => reject(new Error('read failed'));
            fr.readAsDataURL(blob);
          });
        } catch {
          photo = null; // The card falls back to the initials mark.
        }
      }
      const initials =
        student.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || '?';
      const cardInfo = cardProgrammeOf(student, centreProgrammeObjs.map((p) => p.name));
      const { svg, height } = buildCardSvg({
        centreName: centreName || 'Education facility',
        name: student.name,
        programme: cardInfo.programme,
        department: student.department || '',
        session: settings.academicSession || '',
        groups: cardProgrammeGroups(student, centreProgrammeObjs.map((p) => p.name)),
        avatarDataUrl: photo,
        initials,
        status: student.status || 'Active',
      });
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('The card could not be rendered. Try again.'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 880;
      canvas.height = height * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Your browser could not render the card. Try again.');
      ctx.drawImage(img, 0, 0, 880, height * 2);
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${student.name} - ID card.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      addToast({ type: 'success', title: 'ID Card Saved', description: 'The ID card picture was downloaded to your device.' });
    } catch (e: any) {
      addToast({ type: 'error', title: 'Download Failed', description: String(e?.message || 'The card could not be downloaded. Try again.') });
    } finally {
      setCardBusy(false);
    }
  };

  const handleSavePersonalDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const newUsername = usernameDraft.trim();
    if (usernameInfo?.mine && newUsername && newUsername !== usernameInfo.username) {
      try {
        const r = await api('/api/student/profile/username', { method: 'POST', body: { name: newUsername } });
        setUsernameInfo({ username: String(r?.username || ''), lastChangedAt: new Date().toISOString(), canChangeAt: null, canChange: true, mine: true });
        setUsernameCheck(null);
      } catch (err: any) {
        setUsernameError(err.message || 'Could not save that username.');
        addToast({ type: 'error', title: 'Username Not Saved', description: err.message || 'Fix the username, then save again.' });
        return;
      }
    }
    const updatedFullName = `${firstName} ${lastName}`.trim();
    updateStudent(
      student.id,
      {
        name: updatedFullName,
        phone,
        address,
        parentName,
        parentWhatsApp: parentWhatsapp,
      },
      { silent: true }
    );
    student.name = updatedFullName;
    student.phone = phone;
    student.address = address;
    student.parentName = parentName;
    student.parentWhatsApp = parentWhatsapp;

    addToast({
      type: 'success',
      title: 'Profile Updated',
      description: 'Candidate personal details have been updated successfully.',
    });
    setPersonalEditing(false);
    setActiveModal(null);
  };

  // Handle password update
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      addToast({
        type: 'error',
        title: 'Missing Fields',
        description: 'Please fill in both current and new password.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      addToast({
        type: 'error',
        title: 'Passwords Do Not Match',
        description: 'New password and confirmation must match.',
      });
      return;
    }
    setSavingPw(true);
    try {
      const auth = getAuth();
      const user = auth.currentUser;
      if (!user || !user.email) throw new Error('You are signed out.');
      // Confirming the current password first is what lets Firebase allow the change.
      await signInWithEmailAndPassword(auth, user.email, currentPassword);
      await updatePassword(user, newPassword);
      addToast({
        type: 'success',
        title: 'Password Changed',
        description: 'Your portal login password was successfully changed.',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setActiveModal(null);
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = code.includes('wrong-password') || code.includes('invalid-credential')
        ? 'Your current password is not correct.'
        : code.includes('weak-password')
        ? 'The new password is too weak; use at least 6 characters.'
        : code.includes('too-many-requests')
        ? 'Too many attempts. Try again in a few minutes.'
        : err?.message || 'Could not change the password.';
      addToast({ type: 'error', title: 'Change Failed', description: msg });
    } finally {
      setSavingPw(false);
    }
  };

  const handleEvidenceFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Batch 126: receipts snapped on a phone camera arrive big. Batch 138
    // (the user's rule): images of ANY size are accepted, no restriction.
    // The downscaler below shrinks every image in the browser before it is
    // saved, so even a 30MB camera snap submits as a light data URL. PDFs
    // are stored as-is, so only they keep a size cap.
    if (!file.type.startsWith('image/') && file.size > 15 * 1024 * 1024) {
      addToast({
        type: 'error',
        title: 'File Too Large',
        description: 'Please upload a PDF receipt up to 15MB.',
      });
      return;
    }

    setEvidenceFileName(file.name);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const raw = event.target?.result as string;
      setEvidenceDataUrl(await downscaleEvidenceImage(raw));
    };
    reader.readAsDataURL(file);
  };

  // Handle Tuition Payment
  const handleCompletePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(payNum > 0)) {
      addToast({
        type: 'error',
        title: 'Invalid Amount',
        description: 'Please enter a valid tuition payment amount.',
      });
      return;
    }

    if (payNum < 1000) {
      addToast({
        type: 'error',
        title: 'Amount Too Small',
        description: `The smallest amount you can pay is ${settings.currencySymbol}1,000.`,
      });
      return;
    }

    if (paymentMode !== 'Cash' && !evidenceDataUrl) {
      addToast({
        type: 'error',
        title: 'Payment Evidence Required',
        description: `Please upload your payment receipt or transfer screenshot evidence to proceed with ${paymentMode}.`,
      });
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const result = await recordPayment({
        studentId: student.id,
        amountPaid: payNum,
        method: paymentMode,
        evidenceUrl: evidenceDataUrl || undefined,
        evidenceName: evidenceFileName || undefined,
        note: paymentNote.trim() || undefined,
      });
      if (!result) return; // The payment helper already explained the failure.

      addToast({
        type: 'success',
        title: result.pending ? 'Payment Sent for Confirmation' : 'Payment Submitted',
        description: result.pending
          ? `Your payment of ${settings.currencySymbol}${payNum.toLocaleString()} via ${paymentMode} was sent to the facility. Your balance updates once the facility confirms it.`
          : `Your payment of ${settings.currencySymbol}${payNum.toLocaleString()} via ${paymentMode} has been recorded. Receipt ${result.receiptNumber}.`,
      });

      setEvidenceDataUrl(null);
      setEvidenceFileName('');
      setPaymentNote('');
      setActivePaymentSubView('statement');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  // Copy helper
  const handleCopy = (text: string, key: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    addToast({
      type: 'success',
      title: 'Copied to Clipboard',
      description: `${text} copied.`,
    });
    setTimeout(() => {
      setCopiedKey(null);
    }, 2000);
  };

  // No uploaded photo: the student's initials, never a placeholder portrait
  const studentAvatar =
    realAvatar(student.avatar) || initialsAvatar(student.name);

  return (
    <div className={`min-h-full ${dark ? 'bg-transparent' : 'bg-slate-50/70'} pb-16 px-4 pt-6 max-w-lg mx-auto`}>
      {/* 1. Centered Profile Header (Exact Layout from reference video) */}
      <div className="flex flex-col items-center justify-center text-center">
        <div className="relative">
          <img
            src={studentAvatar}
            alt={student.name}
            className="w-24 h-24 rounded-full object-cover border-4 border-white shadow-md ring-2 ring-orange-500/20"
          />
          <span className="absolute bottom-1 right-1 w-5 h-5 bg-emerald-500 border-2 border-white rounded-full flex items-center justify-center shadow-xs">
            <span className="w-2 h-2 bg-white rounded-full" />
          </span>
        </div>

        <h2 className="text-xl font-bold text-slate-900 mt-3.5 tracking-tight">
          {student.name}
        </h2>
      </div>

      {/* 2. SECTION: Account */}
      <div className="mt-7">
        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1 mb-2">
          Account
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 shadow-2xs overflow-hidden">
          {/* Item 1: Personal Details */}
          <button
            onClick={() => setActiveModal('personal_details')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center shrink-0">
                <User className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">Personal Details</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
          </button>

          {/* Item 2: Academic Details */}
          <button
            onClick={() => setActiveModal('academic_details')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                <GraduationCap className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">
                Academic Details
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
          </button>

          {/* Item 3: ID Card */}
          <button
            onClick={() => setActiveModal('id_card')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <CreditCard className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">
                ID Card
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                Verified
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
            </div>
          </button>

          {/* Item 4: Fees and Payments */}
          <button
            onClick={() => setActiveModal('tuition_statement')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Receipt className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">
                Fees and Payments
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                  liveBalance > 0
                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                }`}
              >
                {liveBalance > 0
                  ? `${settings.currencySymbol}${liveBalance.toLocaleString()}`
                  : 'Cleared'}
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
            </div>
          </button>
        </div>
      </div>

      {/* 3. SECTION: Security & Preferences */}
      <div className="mt-6">
        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1 mb-2">
          Security & Preferences
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 shadow-2xs overflow-hidden">
          {/* Item 1: Change Password */}
          <button
            onClick={() => setActiveModal('change_password')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                <KeyRound className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">Change Password</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
          </button>

          {/* Item 4: Appearance */}
          <button
            onClick={() => setActiveModal('theme_settings')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                <Palette className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">Appearance</span>
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-xs text-slate-500 font-medium capitalize">
                {selectedTheme}
              </span>
              <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
            </div>
          </button>
        </div>
      </div>

      {/* 4. SECTION: Others */}
      <div className="mt-6">
        <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1 mb-2">
          Others
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 divide-y divide-slate-100 shadow-2xs overflow-hidden">
          {/* Item 1: Help & Support */}
          <button
            onClick={() => setActiveModal('help_support')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <HelpCircle className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">Help & Support</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
          </button>

          {/* Item 2: Centre Policy */}
          <button
            onClick={() => setActiveModal('exam_policy')}
            className="w-full flex items-center justify-between p-3.5 hover:bg-slate-50/80 active:bg-slate-100/80 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <FileText className="w-4.5 h-4.5" />
              </div>
              <span className="text-sm font-semibold text-slate-800">
                Facility Policy
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-slate-600 transition-colors" />
          </button>

          {/* Item 3: Log out / Switch User */}
          <button
            onClick={() => {
              if (isAdmin) {
                setViewMode('portal');
              } else {
                setActiveModal('logout');
              }
            }}
            className="w-full flex items-center justify-between p-3.5 hover:bg-rose-50/50 active:bg-rose-100/50 transition-colors text-left group"
          >
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                {isAdmin ? <ShieldCheck className="w-4.5 h-4.5" /> : <LogOut className="w-4.5 h-4.5" />}
              </div>
              <span className="text-sm font-semibold text-rose-600">
                {isAdmin ? 'Switch to Admin' : 'Log out'}
              </span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-rose-500 transition-colors" />
          </button>
        </div>
      </div>

      {/* 5. Version Footer (Exact look from video) */}
      <div className="text-center pt-6 pb-4 text-slate-400 text-xs font-medium">
        {centreName} • Version 1.0.0 (2026)
      </div>

      {/* =========================================================================
          THE BOTTOM SPLASH-UP MODAL ENGINE
          (Slides up smoothly from the bottom with handle bar, title, subtitle & content)
         ========================================================================= */}
      {activeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 transition-opacity">
          {/* Backdrop dismissal */}
          <div
            className="absolute inset-0"
            onClick={() => setActiveModal(null)}
          />

          {/* Modal Container */}
          <div className="relative z-10 w-full max-w-lg bg-white rounded-t-[32px] sm:rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom duration-300">
            {/* Top Drag Handle Bar (The splash-up signature from video) */}
            <div
              className="w-12 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-1 cursor-pointer shrink-0 hover:bg-slate-400 transition-colors"
              onClick={() => setActiveModal(null)}
            />

            {/* MODAL 1: Personal Details (Video 00:00) */}
            {activeModal === 'personal_details' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Personal Details</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Complete your candidate personal information
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Profile picture: view it and change it right here, centred. */}
                <div className="flex flex-col items-center text-center pb-1">
                  <div className="relative">
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="" className="w-24 h-24 rounded-full object-cover border-2 border-orange-600" />
                    ) : (
                      <div className="w-24 h-24 rounded-full bg-orange-50 border-2 border-orange-600 flex items-center justify-center text-orange-700 text-xl font-black">
                        {student.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || '?'}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      disabled={photoBusy}
                      className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-orange-600 text-white flex items-center justify-center shadow-md active:scale-95 transition disabled:opacity-60 cursor-pointer"
                      aria-label="Change profile picture"
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-sm font-black text-slate-900 mt-2">Profile picture</p>
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={photoBusy}
                    className="text-xs font-bold text-orange-600 cursor-pointer disabled:opacity-60"
                  >
                    {photoBusy ? 'Uploading…' : avatarPreview ? 'Change picture' : 'Add a picture'}
                  </button>
                  {photoError ? <p className="text-xs font-bold text-rose-600 mt-0.5">{photoError}</p> : null}
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadAvatar(f);
                      e.target.value = '';
                    }}
                  />
                </div>

                <form onSubmit={handleSavePersonalDetails} className="space-y-3.5 pt-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {personalEditing ? (
                      <>
                        <div>
                          <label className="text-xs font-bold text-slate-700 block mb-1">
                            First Name
                          </label>
                          <input
                            type="text"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            required
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:border-orange-500 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-slate-700 block mb-1">
                            Last Name
                          </label>
                          <input
                            type="text"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            required
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:border-orange-500 outline-none"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                          <label className="text-xs font-bold text-slate-700 block mb-1">Username</label>
                          <input
                            value={usernameDraft}
                            onChange={(e) => { setUsernameDraft(e.target.value); setUsernameError(''); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                            maxLength={16}
                            placeholder="e.g. swift_lion"
                            autoComplete="off"
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:border-orange-500 outline-none"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <ReadOnlyRow label="First Name" value={firstName} />
                        <ReadOnlyRow label="Last Name" value={lastName} />
                        <ReadOnlyRow label="Username" value={usernameInfo?.username || 'Not set yet'} />
                      </>
                    )}
                  </div>
                  {personalEditing && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-slate-500 font-medium">
                        Shown on chat and the mock leaderboard. Never your real name.
                      </p>
                      {usernameInfo && !usernameInfo.mine ? (
                        <p className="text-xs text-slate-400 font-medium leading-relaxed">
                          Usernames are set by each student from their own profile.
                        </p>
                      ) : (
                        <>
                          {usernameDraft.trim().length >= 4 && usernameCheck && (
                            <p className={`text-xs font-bold ${usernameCheck.valid && usernameCheck.available ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {usernameCheck.valid
                                ? (usernameCheck.available ? `${usernameDraft.trim()} is available.` : (usernameCheck.reason || 'That username is taken.'))
                                : (usernameCheck.reason || 'Not a valid username.')}
                            </p>
                          )}
                          {usernameDraft.trim().length > 0 && usernameDraft.trim().length < 4 && (
                            <p className="text-xs text-slate-400 font-medium">
                              At least 4 characters: letters, numbers, underscores or dashes.
                            </p>
                          )}
                          {usernameError && <p className="text-xs font-bold text-rose-600">{usernameError}</p>}
                        </>
                      )}
                    </div>
                  )}

                  {/* Batch 108: the email address never changes, edit mode
                      included. It is the sign-in itself. */}
                  <ReadOnlyRow label="Email Address" value={email} />

                  {personalEditing ? (
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Phone Number
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        required
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:border-orange-500 outline-none"
                      />
                    </div>
                  ) : (
                    <ReadOnlyRow label="Phone Number" value={phone} />
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    {/* Batch 108: sex and date of birth stay read-only, edit
                        mode included. */}
                    <ReadOnlyRow label="Sex" value={gender} />
                    <ReadOnlyRow label="Date of Birth" value={fmtDob(dob)} />
                  </div>

                  <p className="text-[10px] text-slate-400 font-medium">
                    Edit unlocks everything except your email address, sex and date of birth.
                  </p>

                  {personalEditing ? (
                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1">
                        Residential Address
                      </label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:border-orange-500 outline-none"
                      />
                    </div>
                  ) : (
                    <ReadOnlyRow label="Residential Address" value={address} />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {personalEditing ? (
                      <>
                        <div>
                          <label className="text-xs font-bold text-slate-700 block mb-1">
                            Parent / Guardian Name
                          </label>
                          <input
                            type="text"
                            value={parentName}
                            onChange={(e) => setParentName(e.target.value)}
                            placeholder="Mrs Ngozi Okafor"
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:border-orange-500 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-slate-700 block mb-1">
                            Parent / Guardian WhatsApp Number
                          </label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            value={parentWhatsapp}
                            onChange={(e) => setParentWhatsapp(e.target.value.replace(/\D/g, '').slice(0, 11))}
                            placeholder="08012345678"
                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:border-orange-500 outline-none"
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <ReadOnlyRow label="Parent / Guardian Name" value={parentName} />
                        <ReadOnlyRow label="Parent / Guardian WhatsApp Number" value={parentWhatsapp} />
                      </>
                    )}
                  </div>

                  <div className="pt-3">
                    <button
                      type="submit"
                      onClick={(e) => { if (!personalEditing) { e.preventDefault(); setPersonalEditing(true); } }}
                      className="w-full py-3.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md active:scale-98 transition-all"
                    >
                      {personalEditing ? 'Save Changes' : 'Edit Details'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* MODAL 2: Academic Details - everything here reads the student's own
                record, so rows without data simply do not appear. */}
            {activeModal === 'academic_details' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      Academic Details
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Programme, session, branch and registered subjects
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Batch 244: the department pick leads the editor. The
                    department the student chooses here decides which subjects
                    the programme cards below list: General subjects always
                    show, the chosen department's subjects join them, and the
                    other departments' subjects stay out entirely. */}
                {acadEditing && centreProgrammeObjs.length > 0 ? (
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1">
                    <span className="text-[10px] text-slate-400 font-semibold block uppercase">Department</span>
                    <ModernSelect
                      value={acadDeptDraft}
                      onChange={(val: string) => changeAcadDept(val)}
                      options={[
                        { value: '', label: 'Not set yet' },
                        { value: 'Science', label: 'Science' },
                        { value: 'Commercial', label: 'Commercial' },
                        { value: 'Arts', label: 'Arts' },
                      ]}
                      placeholder="Select department"
                    />
                  </div>
                ) : null}

                {/* Batch 175: the exam-programmes card leads the editor. Each
                    ticked programme now LISTS ITS SUBJECTS OUT beneath the
                    checkbox row (no dropdown): the student taps the subjects
                    they sit straight from the visible list. Save stays pinned
                    at the bottom. */}
                {acadEditing && centreProgrammeObjs.length > 0 ? (
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                    <span className="text-[10px] text-slate-400 font-semibold block uppercase mb-1">Exam Programmes</span>
                    <p className="text-[10px] text-slate-400 mb-2">Tick each programme you sit, then tap its subjects: tap once to pick, tap again to remove. General subjects always show; the rest follow your department. Compulsory subjects stay locked.</p>
                    <div className="space-y-2">
                      {centreProgrammeObjs.map((p) => {
                        const keyName = p.name.toLowerCase();
                        const ticked = acadPicks.some((x) => x.programmeName.toLowerCase() === keyName);
                        const cap = capForExam(p.name);
                        const pick = acadPicks.find((x) => x.programmeName.toLowerCase() === keyName);
                        const programmeSubjects: string[] = Array.isArray((p as any).subjects) ? (p as any).subjects : [];
                        // Batch 245: the pool comes from the exam registry for
                        // this exam (each subject carrying its department), not
                        // the facility's stored programme snapshot, whose old
                        // seed kept stale names like English Language under
                        // JAMB. When the registry has no subjects for this
                        // exam, the stored list serves and each name's
                        // department resolves from the facility's own records.
                        const registryForExam = examRegistrySubjects[String(p.name || '').trim().toUpperCase()];
                        const poolSubjects: Array<{ name: string; department: string; departments?: string[] }> =
                          registryForExam && registryForExam.length > 0
                            ? registryForExam
                            : programmeSubjects.map((sub: string) => ({ name: sub, department: departmentOf(sub), departments: [departmentOf(sub)] }));
                        return (
                          <div key={p.name} className="bg-white rounded-lg border border-slate-200 p-2">
                            <label className="flex items-center space-x-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ticked}
                                onChange={() => { toggleAcadProgramme(p.name); }}
                                className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                              />
                              <span className="font-bold text-slate-900 leading-tight">
                                {p.name}
                                {cap > 0 ? <span className="text-[10px] text-slate-400 font-normal"> · up to {cap} subjects</span> : null}
                              </span>
                            </label>
                            {ticked ? (
                              poolSubjects.length === 0 ? (
                                <p className="text-[10px] text-slate-400 italic mt-1.5 ml-6">No subjects listed for this programme yet.</p>
                              ) : (
                                <div className="mt-2 ml-6">
                                  <div className="flex items-center justify-between mb-1.5">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">Pick your subjects</span>
                                    <span className="text-[10px] font-bold text-slate-400 shrink-0">
                                      {cap > 0 ? `${pick ? keptAcadSubjects(p.name, pick.subjects).length : 0} / ${cap} selected` : `${pick ? keptAcadSubjects(p.name, pick.subjects).length : 0} selected`}
                                    </span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {poolSubjects
                                      .filter((s) => departmentAllows(s.departments || s.department, acadActiveDept) || compulsoryForExam(p.name).some((n: string) => n.trim().toUpperCase() === String(s.name || '').trim().toUpperCase()))
                                      .map((s) => {
                                      const sub = s.name;
                                      const isComp = compulsoryForExam(p.name).some((n: string) => n.trim().toUpperCase() === String(sub || '').trim().toUpperCase());
                                      const on = Boolean(pick && pick.subjects.includes(sub)) || isComp;
                                      return (
                                        <button
                                          key={sub}
                                          type="button"
                                          onClick={() => { if (!isComp) toggleAcadSubject(p.name, sub, cap); }}
                                          className={`px-2 py-1 rounded-full text-[11px] font-semibold border flex items-center gap-1 transition-colors ${isComp ? 'bg-orange-50 border-orange-300 text-orange-700 cursor-not-allowed' : on ? 'cursor-pointer bg-emerald-50 border-emerald-300 text-emerald-800' : 'cursor-pointer bg-white border-slate-200 text-slate-700 hover:border-slate-400'}`}
                                        >
                                          {on ? <Check className="w-3 h-3 text-emerald-600" /> : null}{sub}{isComp ? <span className="text-[9px] font-black uppercase tracking-wide">Compulsory</span> : null}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Batch 308: the Registered Subjects card is gone from the
                    exam-programmes flow. The exam-programmes picker above is
                    the only surface that adds or removes subjects: tap a
                    subject to pick it, tap again to remove it, compulsory
                    subjects stay locked. While editing nothing renders below;
                    in view mode the saved picks still show beneath the
                    programme chips. Facilities without exam programmes keep
                    the legacy subject popup. */}
                {acadEditing && centreProgrammeObjs.length > 0 ? null : centreProgrammeObjs.length > 0 && viewProgrammes.length > 0 ? (
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 space-y-2.5">
                    {/* Batch 120 view: the programme tracks sit above their
                        subject registries. Tapping a track shows the subjects
                        the student registered for it; facilities without exam
                        programmes keep the flat list below. */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {viewProgrammes.map((name) => {
                          const on = viewTrack.trim().toLowerCase() === name.trim().toLowerCase();
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => setViewTrack(name)}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border flex items-center gap-1 cursor-pointer transition-colors ${on ? 'bg-orange-600 border-orange-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-orange-300'}`}
                            >
                              {on ? <Check className="w-3 h-3" /> : null}{name}
                            </button>
                          );
                        })}
                      </div>
                      {(() => {
                        const trackPicks = programmePicksOf(student, viewTrack);
                        const trackProg = centreProgrammeObjs.find((p: any) => String(p.name).toLowerCase() === viewTrack.trim().toLowerCase());
                        const trackCap = trackProg ? capForExam(trackProg.name) : 0;
                        return trackPicks.length === 0 ? (
                          <p className="text-xs text-slate-500 font-medium leading-relaxed">
                            No subjects registered for {viewTrack || 'this programme'} yet.
                          </p>
                        ) : (
                          <>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              {trackCap > 0 ? `${trackPicks.length} / ${trackCap} selected` : `${trackPicks.length} selected`}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {trackPicks.map((sub) => (
                                <span key={sub} className="px-2 py-1 rounded-full bg-white text-[11px] font-semibold text-slate-700 border border-slate-200">{sub}</span>
                              ))}
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  ) : (
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 space-y-2.5">
                    <div>
                      <p className="text-sm font-black text-slate-900">Registered Subjects</p>
                      <p className="text-[11px] text-slate-500 font-medium">
                        {registeredNames.length === 0 ? 'None registered yet' : `${registeredNames.length} registered`}
                      </p>
                    </div>
                    <>
                      {acadEditing && selectableCentreSubjects.length > 0 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={openSubjectsEditor}
                            className="h-9 px-3.5 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                          >
                            Add or remove
                          </button>
                        </div>
                      )}
                      {registeredNames.length === 0 ? (
                        <p className="text-xs text-slate-500 font-medium leading-relaxed">
                          You have no registered subjects yet. Choose from your facility's list below.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {groupOrder.map((dept) =>
                            groupedRegistered[dept] ? (
                              <div key={dept}>
                                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">{dept}</div>
                                <div className="flex flex-wrap gap-1.5">
                                  {groupedRegistered[dept].map((n) => (
                                    <span key={n} className="px-2 py-1 rounded-full bg-white text-[11px] font-semibold text-slate-700 border border-slate-200">{n}</span>
                                  ))}
                                </div>
                              </div>
                            ) : null
                          )}
                        </div>
                      )}
                    </>
                  </div>
                )}

                {subjectsModal}

                <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
                  {acadEditing && centreProgrammeObjs.length > 0 ? (
                    // Batch 125: the exam-programmes card moved above the
                    // Registered Subjects card, where each ticked programme
                    // now carries its own subject dropdown.
                    null
                                    ) : centreProgrammeNames.length > 0 ? (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase mb-1">Programme Track</span>
                      {acadEditing ? (
                        <ModernSelect
                          value={acadTrackDraft}
                          onChange={(val: string) => setAcadTrackDraft(val)}
                          options={[
                            { value: '', label: 'Not set yet' },
                            ...centreProgrammeNames.map((n) => ({ value: n, label: n })),
                          ]}
                          placeholder="Select programme track"
                        />
                      ) : (
                        <span className="font-bold text-slate-900 block leading-tight">{(acadPicks.map((pk) => pk.programmeName).filter(Boolean).join(' · ') || programmeTrackLabel) || '\u2014'}</span>
                      )}
                    </div>
                  ) : (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Programme Track</span>
                      <span className="font-bold text-slate-900 block leading-tight">{programmeTrackLabel || '—'}</span>
                    </div>
                  )}
                  {settings.academicSession ? (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Academic Session</span>
                      <span className="font-bold text-slate-900 block">{settings.academicSession}</span>
                    </div>
                  ) : null}
                  {student.branchName ? (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-0.5 col-span-2">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Assigned Branch</span>
                      <span className="font-bold text-slate-900 block">{student.branchName}</span>
                    </div>
                  ) : null}
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1 col-span-2">
                    <span className="text-[10px] text-slate-400 font-semibold block uppercase">Department</span>
                    {acadEditing && centreProgrammeObjs.length === 0 ? (
                      <>
                        <ModernSelect
                          value={acadDeptDraft}
                          onChange={(val: string) => changeAcadDept(val)}
                          options={[
                            { value: '', label: 'Not set yet' },
                            { value: 'Science', label: 'Science' },
                            { value: 'Commercial', label: 'Commercial' },
                            { value: 'Arts', label: 'Arts' },
                          ]}
                          placeholder="Select department"
                        />
                        <p className="text-[10px] text-slate-400 font-medium">
                          General subjects are open to everyone; your department's subjects show once you pick it.
                        </p>
                      </>
                    ) : acadEditing ? (
                      <span className="font-bold text-slate-900 block leading-tight">{acadDeptDraft || '\u2014'}</span>
                    ) : (
                      <span className="font-bold text-slate-900 block leading-tight">{student.department || '\u2014'}</span>
                    )}
                  </div>
                  {student.registrationDate ? (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-0.5">
                      <span className="text-[10px] text-slate-400 font-semibold block uppercase">Registered On</span>
                      <span className="font-bold text-slate-900 block">
                        {new Date(student.registrationDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>
                    </div>
                  ) : null}
                </div>

                {acadEditing && academicShortfallNotes.length > 0 && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-1">
                    {academicShortfallNotes.map((note: string, i: number) => (
                      <p key={i} className="text-xs font-bold text-rose-700 leading-relaxed">{note}</p>
                    ))}
                  </div>
                )}
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={savingAcad || (acadEditing && academicShortfallNotes.length > 0)}
                    onClick={() => {
                      if (!acadEditing) { setAcadEditing(true); return; }
                      handleSaveAcademic().then(() => setAcadEditing(false));
                    }}
                    className="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {savingAcad ? 'Saving…' : acadEditing ? 'Save Changes' : 'Edit Details'}
                  </button>
                </div>

              </div>
            )}

            {/* MODAL 3: ID Card - the student's real record, their own photo
                when they have one, and a Download button that saves the card
                as a picture. */}
            {activeModal === 'id_card' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">ID Card</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Your facility's official student card, from your own record
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {(() => {
                  const studentInitials = student.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('') || '?';
                  const cardPhoto = realAvatar(student.avatar);
                  const cardInfo = cardProgrammeOf(student, centreProgrammeObjs.map((p) => p.name));
                  const cardGroups = cardProgrammeGroups(student, centreProgrammeObjs.map((p) => p.name));
                  const session = settings.academicSession || '';
                  return (
                    <div
                      className="rounded-3xl overflow-hidden shadow-xl text-white mx-auto"
                      style={{ background: 'linear-gradient(160deg,#0A1020 0%,#111C33 55%,#1B2540 100%)', border: '2px solid rgba(234,179,8,0.55)', maxWidth: 340 }}
                    >
                      <div className="p-6 text-center">
                        <p className="text-[15px] font-black text-white tracking-wide leading-tight break-words">{centreName}</p>
                        <p className="text-[9px] text-[#FDE68A] tracking-[0.3em] mt-1">STUDENT IDENTITY CARD</p>

                        <div className="mt-5 flex justify-center">
                          <div className="w-32 h-32 rounded-full overflow-hidden bg-[#263449] flex items-center justify-center shrink-0" style={{ border: '3px solid #EAB308' }}>
                            {cardPhoto ? (
                              <img src={cardPhoto} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-3xl font-black text-slate-300">{studentInitials}</span>
                            )}
                          </div>
                        </div>

                        <p className="text-xl font-black text-white mt-4 leading-tight break-words px-1">{student.name}</p>
                        <p className="text-[10px] font-bold text-[#FDE68A] tracking-widest mt-1">
                          {String(student.status || 'Active').toUpperCase()}{session ? ` \u00b7 ${session}` : ''}
                        </p>

                        <div className="mt-4 pt-3 border-t border-[#EAB308]/30 space-y-2.5 text-left px-1">
                          <div>
                            <p className="text-[9px] text-[#EAB308] tracking-[0.15em] font-semibold">PROGRAMME</p>
                            <p className="text-[13px] font-bold text-white truncate">{cardInfo.programme || '\u2014'}</p>
                          </div>
                          <div>
                            <p className="text-[9px] text-[#EAB308] tracking-[0.15em] font-semibold">DEPARTMENT</p>
                            <p className="text-[13px] font-bold text-white truncate">{student.department || '\u2014'}</p>
                          </div>
                          <div>
                            <p className="text-[9px] text-[#EAB308] tracking-[0.15em] font-semibold">SESSION</p>
                            <p className="text-[13px] font-bold text-white truncate">{session || '\u2014'}</p>
                          </div>
                        </div>

                        {cardGroups.some((g) => g.subjects.length > 0) && (
                          <div className="mt-3">
                            <p className="text-[9px] text-[#EAB308] tracking-[0.15em] font-semibold mb-1.5 text-left px-1">REGISTERED SUBJECTS</p>
                            <div className="space-y-2">
                              {cardGroups.filter((g) => g.subjects.length > 0).map((g) => (
                                <div key={g.programme || g.subjects[0]}>
                                  {cardGroups.filter((h) => h.subjects.length > 0).length > 1 && g.programme && (
                                    <p className="text-[9px] font-black text-white/95 text-left px-1 mb-1">{g.programme}</p>
                                  )}
                                  <div className="flex flex-wrap justify-center gap-1">
                                    {g.subjects.map((sub) => (
                                      <span key={sub} className="px-2 py-0.5 rounded-full bg-[#EAB308]/15 text-[9px] font-bold text-[#FDE68A]">{sub}</span>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="mt-4 pt-3 border-t border-white/10">
                          <p className="text-[10px] font-bold text-white tracking-wide">Issued by the facility</p>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <button
                  type="button"
                  onClick={downloadIdCard}
                  disabled={cardBusy}
                  className="w-full py-3.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md active:scale-98 transition-all cursor-pointer disabled:opacity-60"
                >
                  {cardBusy ? 'Preparing the picture…' : 'Download ID Card'}
                </button>
              </div>
            )}

                        {/* MODAL 4: Fees and Payments */}
            {activeModal === 'tuition_statement' && (
              <div className="p-6 overflow-y-auto space-y-4 max-h-[85vh]">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      Fees and Payments
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {student.registrationDate ? `Enrolled: ${new Date(student.registrationDate).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} • ` : ''}{student.programmeName}{programmeCount > 1 ? ` • ${programmeCount} exam programmes` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Metrics */}
                <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                      Total Tuition
                    </span>
                    <span className="text-sm font-black text-slate-900">
                      {settings.currencySymbol}
                      {liveFee.toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                      Total Paid
                    </span>
                    <span className="text-sm font-black text-emerald-700">
                      {settings.currencySymbol}
                      {(student.paidAmount || 0).toLocaleString()}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                      Balance Due
                    </span>
                    <span className="text-sm font-black text-rose-700">
                      {settings.currencySymbol}
                      {liveBalance.toLocaleString()}
                    </span>
                  </div>
                </div>
                <p className="text-center text-[11px] font-bold mt-2">
                  {liveFee <= 0 ? (
                    <span className="text-slate-500">Fee not set yet — your facility will confirm what you owe</span>
                  ) : liveBalance <= 0 ? (
                    <span className="text-emerald-700">Fully paid</span>
                  ) : (
                    <span className="text-amber-700">
                      Balance {settings.currencySymbol}{liveBalance.toLocaleString()} of {settings.currencySymbol}{liveFee.toLocaleString()} remaining
                    </span>
                  )}
                </p>

                {/* Navigation sub-tabs */}
                <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setActivePaymentSubView('statement')}
                    className={`flex-1 py-2 rounded-lg transition-all cursor-pointer ${
                      activePaymentSubView === 'statement'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Payment History ({studentPayments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePaymentSubView('make_payment')}
                    className={`flex-1 py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      activePaymentSubView === 'make_payment'
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'text-orange-600 hover:bg-orange-50'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Make Payment</span>
                  </button>
                </div>

                {/* VIEW 1: Make Payment Flow */}
                {activePaymentSubView === 'make_payment' && (
                  <form onSubmit={handleCompletePayment} className="space-y-3.5 pt-1 text-xs">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold text-slate-700">
                          Amount to Pay ({settings.currencySymbol}) *
                        </label>
                        {liveBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => setPayAmount(String(liveBalance))}
                            className="text-[10px] font-bold text-orange-600 hover:underline"
                          >
                            Pay Full Balance ({settings.currencySymbol}{liveBalance.toLocaleString()})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        placeholder="Enter the amount you are paying"
                        className="w-full p-2.5 rounded-xl border border-slate-300 font-bold text-sm bg-white outline-none focus:border-orange-500"
                      />
                    </div>

                    {/* Mode of Payment Choices */}
                    <div>
                      <label className="font-bold text-slate-700 block mb-1.5">
                        Select Mode of Payment *
                      </label>
                      <div className="grid grid-cols-2 gap-4">
                        {[
                          { mode: 'Bank Transfer' as const, label: 'Bank Transfer', icon: Building2 },
                          { mode: 'Cash' as const, label: 'Cash Payment', icon: Banknote },
                        ].map(({ mode, label, icon: ModeIcon }) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setPaymentMode(mode)}
                            className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                              paymentMode === mode
                                ? 'bg-orange-50 border-orange-500 text-orange-950 font-bold shadow-xs'
                                : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-600 font-medium'
                            }`}
                          >
                            <ModeIcon className={`w-4 h-4 ${paymentMode === mode ? 'text-orange-600' : 'text-slate-400'}`} />
                            <span className="text-[11px]">{label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Conditional Box: Bank Transfer */}
                    {paymentMode === 'Bank Transfer' && (
                      <div className="space-y-3">
                        {/* Center Account Details */}
                        <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-xl space-y-2">
                          <div className="flex items-center justify-between text-blue-900 font-bold">
                            <span className="text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                              <Building2 className="w-3.5 h-3.5 text-blue-600" />
                              Official Facility Account Details
                            </span>
                            <span className="text-[10px] font-semibold text-blue-600">Verified</span>
                          </div>
                          
                          <div className="bg-white/90 p-2.5 rounded-lg border border-blue-100 space-y-1">
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-500 font-medium">Bank Name:</span>
                              <span className="font-bold text-slate-900">{settings.bankName || 'Not provided yet'}</span>
                            </div>
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-500 font-medium">Account Number:</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-black text-slate-900 tracking-wider">
                                  {settings.bankAccountNumber || 'Not provided yet'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(settings.bankAccountNumber || '', 'acc_num')}
                                  disabled={!settings.bankAccountNumber}
                                  className={`p-1 rounded text-blue-700 ${settings.bankAccountNumber ? 'bg-blue-50 hover:bg-blue-100 cursor-pointer' : 'bg-slate-100 text-slate-300 cursor-not-allowed'}`}
                                  title="Copy Account Number"
                                >
                                  {copiedKey === 'acc_num' ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            </div>
                            <div className="flex justify-between items-center text-xs">
                              <span className="text-slate-500 font-medium">Account Name:</span>
                              <span className="font-bold text-slate-900 truncate max-w-[180px]">
                                {settings.bankAccountName || 'Not provided yet'}
                              </span>
                            </div>
                          </div>

                          <p className="text-[10px] text-blue-700 leading-relaxed font-medium">
                            Please make payment of <strong>{settings.currencySymbol}{payNum.toLocaleString()}</strong> to the facility account above, then upload your transaction receipt/screenshot below.
                          </p>
                        </div>

                        {/* Upload Evidence of Payment (Mandatory) */}
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">
                            Upload Payment Evidence / Receipt *
                          </label>
                          {evidenceDataUrl ? (
                            <div className="p-2.5 rounded-xl border border-emerald-300 bg-emerald-50/50 flex items-center justify-between">
                              <div className="flex items-center gap-2 overflow-hidden">
                                <img
                                  src={evidenceDataUrl}
                                  alt="Receipt thumbnail"
                                  className="w-10 h-10 object-cover rounded-lg border border-emerald-200 shrink-0 bg-white"
                                />
                                <div className="truncate">
                                  <p className="font-bold text-slate-900 text-xs truncate">{evidenceFileName || 'Payment_Proof.jpg'}</p>
                                  <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1">
                                    <Check className="w-3 h-3" /> Ready to submit
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEvidenceDataUrl(null);
                                  setEvidenceFileName('');
                                }}
                                className="text-[10px] font-bold text-rose-600 hover:text-rose-700 px-2 py-1 bg-white rounded-lg border border-rose-200 shrink-0 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          ) : (
                            <label className="border-2 border-dashed border-slate-300 hover:border-orange-500 rounded-xl p-3.5 flex flex-col items-center justify-center text-center cursor-pointer bg-slate-50 hover:bg-orange-50/40 transition-colors">
                              <Upload className="w-5 h-5 text-slate-400 mb-1" />
                              <span className="text-xs font-bold text-slate-700">Click to upload payment receipt</span>
                              <span className="text-[10px] text-slate-400 mt-0.5">JPG, PNG, WebP or PDF receipt screenshot (any image size)</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleEvidenceFileChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>

                        {/* Short Note Field */}
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">
                            Short Note / Payment Reference (Optional)
                          </label>
                          <input
                            type="text"
                            value={paymentNote}
                            onChange={(e) => setPaymentNote(e.target.value)}
                            placeholder="e.g. Transfer from GTBank by parent Mr. Ade / Ref ID"
                            className="w-full p-2.5 rounded-xl border border-slate-300 text-xs bg-white outline-none focus:border-orange-500 font-medium"
                          />
                        </div>
                      </div>
                    )}

                    {/* Conditional Box: Cash */}
                    {paymentMode === 'Cash' && (
                      <div className="space-y-3">
                        {/* Cash Info Guide provided in settings */}
                        <div className="p-3.5 bg-amber-50/80 border border-amber-300 rounded-xl space-y-2">
                          <div className="flex items-center gap-2 text-amber-950 font-bold text-xs">
                            <Banknote className="w-4 h-4 text-amber-600" />
                            <span>Cash Payment Instructions</span>
                          </div>
                          <div className="p-2.5 bg-white/90 rounded-lg border border-amber-200 text-xs text-slate-800 leading-relaxed font-medium">
                            {settings.cashPaymentGuide ||
                              'Please proceed in person to the Facility Accounts Bursar, Mr. Adeleke, at the Admin Office (Reception Block A, 1st Floor). Always collect an official stamped paper receipt upon payment.'}
                          </div>
                          <p className="text-[10px] text-amber-800 font-semibold">
                            Notice: Cash must be paid directly to the authorized bursary desk. Keep your paper receipt safely.
                          </p>
                        </div>

                        {/* Short Note Field */}
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">
                            Cash Payment Short Note / Statement *
                          </label>
                          <input
                            type="text"
                            required
                            value={paymentNote}
                            onChange={(e) => setPaymentNote(e.target.value)}
                            placeholder="e.g. Handed cash to Bursar Mr. Adeleke at reception / Paper Receipt #1024"
                            className="w-full p-2.5 rounded-xl border border-slate-300 text-xs bg-white outline-none focus:border-orange-500 font-medium"
                          />
                        </div>

                        {/* Optional Evidence for Cash */}
                        <div>
                          <label className="font-semibold text-slate-600 block mb-1 text-[11px]">
                            Attach Photo of Paper Cash Receipt (Optional)
                          </label>
                          {evidenceDataUrl ? (
                            <div className="p-2.5 rounded-xl border border-emerald-300 bg-emerald-50/50 flex items-center justify-between">
                              <div className="flex items-center gap-2 overflow-hidden">
                                <img
                                  src={evidenceDataUrl}
                                  alt="Cash receipt thumbnail"
                                  className="w-10 h-10 object-cover rounded-lg border border-emerald-200 shrink-0 bg-white"
                                />
                                <div className="truncate">
                                  <p className="font-bold text-slate-900 text-xs truncate">{evidenceFileName || 'Cash_Receipt.jpg'}</p>
                                  <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1">
                                    <Check className="w-3 h-3" /> Ready to submit
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEvidenceDataUrl(null);
                                  setEvidenceFileName('');
                                }}
                                className="text-[10px] font-bold text-rose-600 hover:text-rose-700 px-2 py-1 bg-white rounded-lg border border-rose-200 shrink-0 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          ) : (
                            <label className="border border-slate-200 rounded-lg p-2 flex items-center justify-center gap-1.5 text-slate-500 hover:text-slate-700 cursor-pointer text-xs bg-white">
                              <Upload className="w-3.5 h-3.5" />
                              <span>Attach paper receipt photo</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleEvidenceFileChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Submit Button */}
                    <div className="pt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setActivePaymentSubView('statement')}
                        className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSubmittingPayment}
                        className="flex-2 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isSubmittingPayment ? (
                          <>
                            <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin inline-block" />
                            <span>Submitting your payment...</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4" />
                            <span>Confirm & Submit Payment{payNum > 0 ? ` (${settings.currencySymbol}${payNum.toLocaleString()})` : ''}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}

                {/* VIEW 2: Payment History & Statements (from enrollment month) */}
                {activePaymentSubView === 'statement' && (
                  <div className="space-y-3 pt-1">
                    {/* Outstanding alert banner */}
                    {liveBalance > 0 && (
                      <div className="p-3 bg-orange-50/80 border border-orange-200 rounded-xl flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-orange-950">Tuition Balance Outstanding</p>
                          <p className="text-[10px] text-orange-800">
                            {settings.currencySymbol}{liveBalance.toLocaleString()} pending payment
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPayAmount(String(liveBalance));
                            setActivePaymentSubView('make_payment');
                          }}
                          className="px-3 py-1.5 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-2xs transition-all shrink-0 cursor-pointer"
                        >
                          Pay Now
                        </button>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-slate-500">
                      <span className="text-[11px] font-bold uppercase tracking-wider">
                        Payment History{student.registrationDate ? ` since ${new Date(student.registrationDate).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}` : ''}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 flex items-center gap-3">
                        {nextDueISO && (
                          <span className="text-emerald-700">
                            Next due {formatDateLong(nextDueISO)}
                          </span>
                        )}
                        {studentPayments.length} records
                      </span>
                    </div>

                    {studentPayments.length > 0 ? (
                      <div className="space-y-2.5">
                        {[...studentPayments]
                          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                          .slice(0, showAllPayments ? undefined : 5)
                          .map((p) => (
                            <div
                              key={p.id}
                              className="p-3.5 rounded-xl bg-slate-50 hover:bg-white border border-slate-200 transition-all space-y-2 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-extrabold text-slate-900 text-sm">
                                      {settings.currencySymbol}{(p.amountPaid || 0).toLocaleString()}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                      p.status === 'Paid'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : p.status === 'Pending'
                                        ? 'bg-blue-100 text-blue-800'
                                        : p.status === 'Rejected'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}>
                                      {p.status === 'Pending' ? 'Awaiting confirmation' : p.status}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    {p.date ? formatDateLong(p.date) : ''}
                                  </p>
                                  {p.status === 'Rejected' && p.rejectionReason && (
                                    <p className="text-[10px] text-rose-700 mt-0.5">Reason: {p.rejectionReason}</p>
                                  )}
                                </div>

                                {p.evidenceUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewEvidenceUrl(p.evidenceUrl!)}
                                    className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold border border-blue-200 flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                                  >
                                    <ImageIcon className="w-3 h-3" />
                                    <span>View Proof</span>
                                  </button>
                                )}
                              </div>

                              {/* Short Note Statement */}
                              {p.note && (
                                <div className="p-2 bg-white rounded-lg border border-slate-200 text-[11px] text-slate-700 italic">
                                  <span className="font-bold text-slate-500 not-italic block text-[9px] uppercase tracking-wider mb-0.5">
                                    {p.method === 'Cash' ? 'Bursary Cash Statement / Note' : 'Payment Statement / Note'}
                                  </span>
                                  "{p.note}"
                                </div>
                              )}
                            </div>
                          ))}
                        {studentPayments.length > 5 && (
                          <button
                            type="button"
                            onClick={() => setShowAllPayments((v) => !v)}
                            className="w-full py-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all cursor-pointer"
                          >
                            {showAllPayments ? 'Show less' : `More (${studentPayments.length - 5} earlier payments)`}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                        <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                        <p className="text-xs font-bold text-slate-700">No Payment History Yet</p>
                        <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                          No payments logged yet.
                        </p>
                        <button
                          type="button"
                          onClick={() => setActivePaymentSubView('make_payment')}
                          className="mt-2 px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-2xs transition-all inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Make Tuition Payment</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Evidence Preview Modal for Student */}
            {previewEvidenceUrl && (
              <div className="fixed inset-0 bg-black/80 z-[70] flex items-center justify-center p-4 backdrop-blur-xs animate-in fade-in duration-200">
                <div className="bg-white rounded-2xl max-w-md w-full p-4 shadow-2xl relative flex flex-col max-h-[85vh]">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <h4 className="font-bold text-slate-900 text-xs">Payment Evidence / Receipt</h4>
                    <button
                      onClick={() => setPreviewEvidenceUrl(null)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="py-2 flex-1 overflow-auto flex items-center justify-center bg-slate-950/5 rounded-xl mt-2">
                    <img
                      src={previewEvidenceUrl}
                      alt="Uploaded Payment Evidence"
                      className="max-h-[65vh] w-auto max-w-full object-contain rounded-lg shadow-sm"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* MODAL 5: Change Account PIN (Exact Match to video 00:05!) */}
            {activeModal === 'change_password' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Change Password</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Update your student portal login password
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleUpdatePassword} className="space-y-3.5 pt-2">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Current Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPasswords ? "text" : "password"}
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        required
                        placeholder="••••••••"
                        className="w-full px-3 py-2.5 pr-10 rounded-xl border border-slate-200 text-sm focus:border-orange-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswords(!showPasswords)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPasswords ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        placeholder="At least 6 characters"
                        className="w-full px-3 py-2.5 pr-10 rounded-xl border border-slate-200 text-sm focus:border-orange-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswords(!showPasswords)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPasswords ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        required
                        placeholder="Re-type new password"
                        className="w-full px-3 py-2.5 pr-10 rounded-xl border border-slate-200 text-sm focus:border-orange-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasswords(!showPasswords)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="pt-3">
                    <button
                      type="submit"
                      disabled={savingPw}
                      className="w-full py-3.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm shadow-md active:scale-98 transition-all disabled:opacity-60"
                    >
                      {savingPw ? 'Updating...' : 'Update Password'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* MODAL 7: Appearance (Exact Match to video 00:08!) */}
            {activeModal === 'theme_settings' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Appearance</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select your preferred display appearance
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2 pt-2">
                  {[
                    { id: 'system', label: 'System', icon: Laptop, desc: 'Match device system settings' },
                    { id: 'light', label: 'Light', icon: Sun, desc: 'Clean bright layout' },
                    { id: 'dark', label: 'Dark', icon: Moon, desc: 'Eye-friendly dim display' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const id = item.id as 'system' | 'light' | 'dark';
                        setSelectedTheme(id);
                        const deviceDark =
                          typeof window !== 'undefined' &&
                          window.matchMedia &&
                          window.matchMedia('(prefers-color-scheme: dark)').matches;
                        setBgTheme(id === 'system' ? (deviceDark ? 'dark' : 'light') : id);
                        // Batch 76: picking a look closes the sheet at once;
                        // no Cancel tap needed.
                        setActiveModal(null);
                        addToast({
                          type: 'success',
                          title: 'Theme Updated',
                          description: `Display theme set to ${item.label}.`,
                        });
                      }}
                      className={`w-full p-4 rounded-2xl border flex items-center justify-between transition-all ${
                        selectedTheme === item.id
                          ? 'bg-orange-50/80 border-orange-400 shadow-xs'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center space-x-3 text-left">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            selectedTheme === item.id
                              ? 'bg-orange-600 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <item.icon className="w-4.5 h-4.5" />
                        </div>
                        <div>
                          <span className="text-sm font-bold text-slate-900 block">
                            {item.label}
                          </span>
                          <span className="text-xs text-slate-500">{item.desc}</span>
                        </div>
                      </div>

                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          selectedTheme === item.id
                            ? 'border-orange-600 bg-orange-600 text-white'
                            : 'border-slate-300'
                        }`}
                      >
                        {selectedTheme === item.id && <Check className="w-3 h-3 stroke-3" />}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* MODAL 8: Help & Support (Exact Match to video 00:10!) */}
            {activeModal === 'help_support' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">Help & Support</h3>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      Our team is here for candidate registration, mock exams, and academic guidance.
                      Reach us using any of the channels below.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 shrink-0 ml-2"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="pt-2 space-y-2.5">
                  <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Contact us
                  </div>

                  {/* Channel 1: Support Email */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center shrink-0">
                        <Mail className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 font-semibold block uppercase">
                          Support Email
                        </span>
                        <span className={`text-xs font-bold truncate block ${settings.email ? 'text-slate-800' : 'text-slate-400'}`}>
                          {settings.email || 'Not provided yet'}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => settings.email && handleCopy(settings.email, 'email')}
                      disabled={!settings.email}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 flex items-center space-x-1 shrink-0 ml-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white"
                    >
                      {copiedKey === 'email' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Channel 3: Phone Hotline */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <Phone className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 font-semibold block uppercase">
                          Phone Helpline
                        </span>
                        <span className={`text-xs font-bold truncate block ${settings.phone ? 'text-slate-800' : 'text-slate-400'}`}>
                          {settings.phone || 'Not provided yet'}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => settings.phone && handleCopy(settings.phone, 'phone')}
                      disabled={!settings.phone}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 flex items-center space-x-1 shrink-0 ml-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white"
                    >
                      {copiedKey === 'phone' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Channel 4: WhatsApp Chat */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <MessageSquare className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 font-semibold block uppercase">
                          WhatsApp Support
                        </span>
                        <span className={`text-xs font-bold truncate block ${(settings.whatsappNumber || settings.whatsapp) ? 'text-slate-800' : 'text-slate-400'}`}>
                          {settings.whatsappNumber || settings.whatsapp || 'Not provided yet'}
                        </span>
                      </div>
                    </div>
                    {settings.whatsappNumber || settings.whatsapp ? (
                      <a
                        href={`https://wa.me/${(settings.whatsappNumber || settings.whatsapp).replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 flex items-center space-x-1 shrink-0 ml-2 shadow-2xs"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </a>
                    ) : (
                      <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-400 text-xs font-bold flex items-center space-x-1 shrink-0 ml-2">
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </span>
                    )}
                  </div>

                  {/* Channel 5: Campus Address */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between bg-slate-50/50">
                    <div className="flex items-center space-x-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                        <MapPin className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-400 font-semibold block uppercase">
                          Main Campus Facility
                        </span>
                        <span className={`text-xs font-bold line-clamp-1 block ${settings.address ? 'text-slate-800' : 'text-slate-400'}`}>
                          {settings.address || 'Not provided yet'}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => settings.address && handleCopy(settings.address, 'address')}
                      disabled={!settings.address}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 flex items-center space-x-1 shrink-0 ml-2 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white"
                    >
                      {copiedKey === 'address' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* MODAL 9: Centre Policy (Video 00:13) */}
            {activeModal === 'exam_policy' && (
              <div className="p-6 overflow-y-auto space-y-4">
                <div className="sticky top-0 z-20 bg-white flex items-start justify-between pb-2">
                  <div>
                    <h3 className="text-lg font-black text-slate-900">
                      Facility Policy
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Your facility’s guidelines and code of conduct
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3.5 text-xs text-slate-700 pt-2 leading-relaxed">
                  {policyBlocks(activeCentre?.facilityPolicy || DEFAULT_FACILITY_POLICY).map((block, bi) => (
                    <div key={bi} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                      {block.split('\n').map((line, li) => (
                        <p key={li} className={li === 0 ? 'font-bold text-slate-900' : 'mt-1'}>
                          {line}
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MODAL 10: Log Out */}
            {activeModal === 'logout' && (
              <div className="p-6 overflow-y-auto space-y-4 text-center">
                <div
                  className="w-14 h-14 rounded-full flex items-center justify-center mx-auto"
                  style={{ background: 'color-mix(in srgb, var(--brand, #EA580C) 10%, white)', color: 'var(--brand, #EA580C)' }}
                >
                  <LogOut className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">Log out</h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    Are you sure you want to log out?
                  </p>
                </div>

                <div className="pt-3 space-y-2">
                  <button
                    onClick={async () => {
                      setActiveModal(null);
                      try {
                        await logout();
                        addToast({
                          type: 'success',
                          title: 'Logged Out',
                          description: 'You have been successfully signed out of the portal.',
                        });
                      } catch (e) {
                        console.error(e);
                      }
                    }}
                    className="w-full py-3.5 rounded-xl bg-[var(--brand,#EA580C)] hover:opacity-90 text-white font-bold text-sm shadow-md active:scale-98 transition-all"
                  >
                    Log out
                  </button>
                  <button
                    onClick={() => setActiveModal(null)}
                    className="w-full py-3 rounded-xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50"
                  >
                    Stay signed in
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

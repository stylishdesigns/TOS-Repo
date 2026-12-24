import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext';
import { useFirebase } from '../../../context/FirebaseContext';
import type { Student, QuizQuestion } from '../../../types';
import { programmePicksOf } from '../../../lib/programmeGate';
import { examMatchesStudent, examKeyOf } from './classes/utils/practice';
import { fetchPublishedBankPayload } from '../../../lib/bankLoader';
import { ModernSelect } from '../../ui/ModernSelect';
import type { PracticeReviewRequest } from './practiceReview';
import { gradeAllEssays, type EssayGrade } from '../../../utils/essayGrading';
import { buildEssayQuestionFromBlock } from '../../../utils/essay';
import { EssayQuestion } from '../../common/EssayQuestion';
import { MathText } from './MathText';
import { QbTable, type QbTableData } from '../../common/QbTable';
import { PracticeCalculator, isCalculationSubject } from './practiceCalculator';
import { ALL_TOPICS_PASSAGE_MIN, allTopicsMix, allTopicsServeMax, drawSessionPick, isPassageFamilyRow, passageFamilyTopicOf, passageServeStepOf, passageKeyOf, readingTextPoolTitleOf, readingTextRunsOf, splitPassageGroup, passageTopicOf, clozeStemAtPosition, clozePassageAtOffset, PASSAGE_TOPICS } from '../../../lib/qbPassages';
import {
  PRACTISE_NOW_KEY,
  buildSummaryPayload,
  flushPendingPracticeSummaries,
  sendPracticeSummary,
} from '../practiceSummaryClient';

// Batch 340: split a session's passage groups once. Each comprehension or
// cloze question carries its own copy of the passage inside its own text, so
// the practice room shows the passage pinned above its questions and each
// member renders only its own stem. A group with a single member here (a
// trimmed review list) stays unsplit and renders the old way.
interface PassagePanelInfo {
  passage: string;
  stems: Record<string, string>;
  topicLabel: string;
  year: string;
  difficulty: string;
  first: number;
  last: number;
}

function buildPassageSplits(rows: BankQuestion[]): Map<string, PassagePanelInfo> {
  const out = new Map<string, PassagePanelInfo>();
  const groups = new Map<string, BankQuestion[]>();
  for (const row of rows) {
    const key = passageKeyOf(row);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  groups.forEach((members, key) => {
    const split = splitPassageGroup(members);
    if (!split) return;
    const firstIdx = rows.findIndex((row) => passageKeyOf(row) === key);
    const lastIdx = rows.length - 1 - [...rows].reverse().findIndex((row) => passageKeyOf(row) === key);
    const head = members[0];
    // Batch 984: a cloze passage's gaps renumber to the session's own
    // question numbers, so a passage sitting on questions 31 to 40 reads
    // gaps 31 to 40, never the bank's 1 to 10.
    const isCloze = passageTopicOf(head.topic) === 'cloze passage';
    const posOf = new Map<string, number>();
    rows.forEach((row, i) => { if (passageKeyOf(row) === key) posOf.set(String(row.id ?? ''), i); });
    const stems: Record<string, string> = { ...split.stems };
    if (isCloze) {
      for (const m of members) {
        const stem = stems[String(m.id ?? '')];
        const pos = posOf.get(String(m.id ?? ''));
        if (stem && pos != null) stems[String(m.id ?? '')] = clozeStemAtPosition(stem, pos + 1);
      }
    }
    out.set(key, {
      passage: isCloze ? clozePassageAtOffset(split.passage, firstIdx, members.length) : split.passage,
      stems,
      topicLabel: PASSAGE_TOPICS[passageTopicOf(head.topic)] || String(head.topic || ''),
      year: head.year ? String(head.year) : '',
      difficulty: String(head.difficulty || '').trim(),
      first: firstIdx + 1,
      last: lastIdx + 1,
    });
  });
  return out;
}

// The review shape of one passage member: header chips, the shared passage and
// the member's own stem, keyed by question id.
function passageReviewMapOf(splits: Map<string, PassagePanelInfo>): Map<string, { topicLabel: string; year: string; difficulty: string; passage: string; stem: string }> {
  const out = new Map<string, { topicLabel: string; year: string; difficulty: string; passage: string; stem: string }>();
  splits.forEach((info) => {
    Object.entries(info.stems).forEach(([qid, stem]) => {
      out.set(qid, { topicLabel: info.topicLabel, year: info.year, difficulty: info.difficulty, passage: info.passage, stem });
    });
  });
  return out;
}

interface BankQuestion {
  id: string;
  examType: string;
  subject: string;
  klass: string;
  topic: string;
  year: number | null;
  difficulty: string;
  text: string;
  options: Record<string, string>;
  correct: string;
  explanation: string;
  imageLink: string;
  /** Batch 288: essay rows carry the stamp, their whole block in text and no
   * options; marks is the per-question total the library composer saved. */
  type?: string;
  marks?: number | null;
  /** Batch 339: the optional data table (extract, T-account, schedule) and
   * the combined-stem group id a session keeps together. */
  table?: QbTableData | null;
  stemGroup?: string;
}

interface BankPayload {
  format: string;
  kind: string;
  version: number;
  publishedAt: string;
  count: number;
  subjects: Record<string, number>;
  questions: BankQuestion[];
}

// Batch 288: essays ride the practice bank (use both) with their whole block
// in text and no options. Rows without the stamp stay objective questions.
const isEssayRow = (q: { type?: string }) => String(q.type || '').trim().toLowerCase() === 'essay';
// Practice essays are marked by AI out of a flat 10 each; the library's own
// marks field overrides it when it is set.
const PRACTICE_ESSAY_MARKS = 10;
// Batch 1037: one source for an essay's worth - the question's own stored marks,
// falling back to the flat 10 only when the row carries none.
// Batch 1039: every essay is worth the flat 10 (the user's ruling), so the
// stored totals no longer decide anything and the marker, the header and the
// summary all read the same 10.
const essayMarksOfRow = (_sq?: any): number => PRACTICE_ESSAY_MARKS;

interface Pointer {
  version: number;
  fileUrl?: string;
  files?: Record<string, string> | null;
  publishedAt?: string;
  liveCount?: number;
  subjects?: Record<string, number>;
}

type Screen = 'loading' | 'noBank' | 'error' | 'home' | 'session' | 'done' | 'review';

// Batch 1032: the cache key gains a salt so every device re-reads the bank
// once after the subject-fold fix instead of serving a pre-fold v56 copy.
const CACHE_KEY = 'TOS_practice_bank_cache_b1032';
/** Centre-named key from the first build; cleaned up on the next load. */
const LEGACY_CACHE_KEY = 'EXCELLENCE_practice_bank_cache';

/** Display name for the two exam pipelines; anything unknown falls back to caps. */
function pipelineLabel(examType: string): string {
  if (examType === 'jamb') return 'JAMB';
  if (examType === 'waec_neco') return 'WAEC / NECO';
  return examType.toUpperCase();
}

// Batch 1040 (user ruled): the student never sees the bank's shared WAEC/NECO
// tag. The row and question headers carry the programme the practice ran
// under; under All, a shared-bank question shows no programme at all.
function rowProgrammeLabel(examType: string, programme: string): string {
  if (programme && programme !== 'all') return pipelineLabel(programme);
  if (examType === 'waec_neco') return '';
  return pipelineLabel(examType);
}

// Batch 1032: the published bank carried the same subject under two
// spellings (an old generated run wrote its subjects in block capitals,
// the real banks use Title Case), so the practice picker listed both and
// the stale single-topic run served beside the real bank. Every subject
// now folds onto the variant carrying the most questions (the real bank
// always wins), and a question whose own subject string is an all-capitals
// variant of another spelling is dropped from student practice entirely:
// the old generated run stops serving without touching any stored data.
// An all-caps subject with no other spelling keeps serving, since it is
// the only content that subject has (FRENCH, BOOK KEEPING and the like).
const isAllCapsSubject = (name: string): boolean =>
  name.length > 2 && name === name.toUpperCase() && /[A-Z]/.test(name);

function foldSubjectVariants(rows: BankQuestion[]): BankQuestion[] {
  const groups = new Map<string, BankQuestion[]>();
  rows.forEach((row) => {
    const key = String(row.subject || '').trim().toLowerCase();
    if (!key) return;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  });
  const out: BankQuestion[] = [];
  groups.forEach((list) => {
    const counts = new Map<string, number>();
    list.forEach((row) => {
      const s = String(row.subject || '').trim();
      counts.set(s, (counts.get(s) || 0) + 1);
    });
    const variants = Array.from(counts.entries());
    if (variants.length <= 1) { out.push(...list); return; }
    const real = variants.filter(([name]) => !isAllCapsSubject(name)).sort((a, b) => b[1] - a[1])[0];
    const biggest = variants.slice().sort((a, b) => b[1] - a[1])[0];
    const canonical = (real || biggest)[0];
    list.forEach((row) => {
      const s = String(row.subject || '').trim();
      if (s === canonical) out.push(row);
      else if (isAllCapsSubject(s)) return;
      else { row.subject = canonical; out.push(row); }
    });
  });
  return out;
}


function readCache(version: number): BankPayload | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.version === version && parsed?.bank?.format === 'tos-questionbank' && Array.isArray(parsed.bank.questions)) {
      return parsed.bank as BankPayload;
    }
  } catch {
    /* ignore broken cache, re-download */
  }
  return null;
}

function writeCache(bank: BankPayload) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ version: bank.version, savedAt: Date.now(), bank }));
  } catch {
    /* storage full or unavailable: practice still works for this visit */
  }
}

// Last setup (Prompt P4a): the student's choices from their last visit on
// this device, so the next visit is one tap. Wrapped in try/catch because
// storage can be unavailable in private modes.
const LAST_SETUP_KEY = 'TOS_practice_last_setup';
interface LastSetup {
  examType: string;
  subject: string;
  topic: string;
  year: string;
  difficulty: string;
  length: string;
  mode: 'instant' | 'end';
  lastSubject?: string;
  lastTopic?: string;
  practisedAt?: number;
}

function readLastSetup(): LastSetup | null {
  try {
    const raw = localStorage.getItem(LAST_SETUP_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    return v as LastSetup;
  } catch { return null; }
}

function writeLastSetup(v: LastSetup) {
  try { localStorage.setItem(LAST_SETUP_KEY, JSON.stringify(v)); } catch { /* ignore */ }
}

// Written by the in-progress session saver (Prompt P4c). A record here means
// the student left a session unfinished on this device.
const RESUME_KEY = 'TOS_practice_resume';

interface ResumeSession {
  questionIds: string[];
  answers: Record<string, string>;
  qIndex: number;
  mode: 'instant' | 'end';
  subject: string;
  topic: string;
  examType: string;
  savedAt: number;
}

function readResume(): ResumeSession | null {
  try {
    const raw = localStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as ResumeSession;
    if (!v || !Array.isArray(v.questionIds)) return null;
    return v;
  } catch { return null; }
}

function writeResume(v: ResumeSession) {
  try { localStorage.setItem(RESUME_KEY, JSON.stringify(v)); } catch { /* ignore */ }
}

function clearResume() {
  try { localStorage.removeItem(RESUME_KEY); } catch { /* ignore */ }
}

interface StudentPracticeProps {
  student: Student;
  // Batch 965: true while the practice view is the visible one in the
  // CBT wrapper; the Analytics "Practise this" handoff re-arms on it.
  active?: boolean;
  // Batch 125: the session stands the bottom nav down (and holds the PWA
  // reload) and tells the CBT wrapper to hide the Practice | Analytics toggle.
  onHideBottomNav?: (hide: boolean) => void;
  onSessionActiveChange?: (active: boolean) => void;
  // Batch 168: a Review tap in Analytics hands the stored session over and
  // opens it on the review screen here.
  reviewRequest?: PracticeReviewRequest | null;
  onReviewOpened?: () => void;
  // Batch 1042: the review page's back button hands the student back to
  // Analytics, and the review state rides up so the Practice | Analytics
  // toggle stands down while the review is open.
  onExitReview?: () => void;
  onReviewActiveChange?: (active: boolean) => void;
  // Batch 1014: a FocusCard practice button hands the subject in view over,
  // so the practice setup opens with that subject already picked.
  initialSubject?: string | null;
  // Batch 970: the done screen's top action restarts the session, matching
  // the bottom button, so the analytics flip prop is gone.
}

// Batch 1035 (user ruled Tue 22 Dec 2026): marking gets a live card instead of
// a static chip. Three rotating stages tell the student the wait is real work:
// grading, collating, then preparing the feedback.
const MARKING_STAGES = [
  { title: 'Grading your essay', sub: 'Reading every part of your answer', width: '35%' },
  { title: 'Collating your marks', sub: 'Adding up how each part scored', width: '68%' },
  { title: 'Preparing your feedback', sub: 'Almost there', width: '92%' },
];
const EssayMarkingCard: React.FC = () => {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStage((s) => (s + 1) % MARKING_STAGES.length), 2600);
    return () => clearInterval(t);
  }, []);
  const s = MARKING_STAGES[stage];
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 px-4 py-4 text-center">
      <div className="mx-auto mb-2.5 h-9 w-9 rounded-full border-[3.5px] border-slate-200 animate-spin" style={{ borderTopColor: 'var(--brand,#2563eb)' }} />
      <p className="text-sm font-extrabold text-slate-800">{s.title}
        <span className="animate-pulse">.</span><span className="animate-pulse" style={{ animationDelay: '150ms' }}>.</span><span className="animate-pulse" style={{ animationDelay: '300ms' }}>.</span>
      </p>
      <p className="mt-0.5 text-xs font-bold text-slate-500">{s.sub}</p>
      <div className="mx-auto mt-3 h-1.5 w-4/5 rounded-full bg-slate-200/80 overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700" style={{ width: s.width, background: 'var(--brand,#2563eb)' }} />
      </div>
    </div>
  );
};

// Batch 168: one review row, shared by the done screen and the reopened
// review screen so both always look the same.
// Batch 288: the post-submit review row for an essay: what the student
// wrote, and the AI marks once marking lands. Essays are never labelled
// wrong; until marking returns the row just says Essay.
// Batch 1040 (user ruled): the label reads Explanation and each part reads
// as one group - the student's answer, then the AI's explanation for that
// part directly under it, in part order, so the correction is easy to
// follow. Before the marks land the answers still show as plain lines.
const EssayDoneRow: React.FC<{ sq: any; i: number; answer: Record<string, string>; grade?: EssayGrade; marking: boolean; marksEach: number; programme?: string }> = ({ sq, i, answer, grade, marking, marksEach, programme }) => {
  const stem = String(sq.text || '').split('\n')[0];
  const answerTextFor = (k: string) => String((answer || {})[k] || '').trim();
  const label = rowProgrammeLabel(String(sq.examType || ''), String(programme || ''));
  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-400">
          #{i + 1}{label ? ` · ${label}` : ''} · {sq.subject}
        </span>
        <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-extrabold ${
          marking ? 'bg-slate-100 text-slate-500 animate-pulse' : grade ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'
        }`}>
          {marking ? 'Marking…' : grade ? `${grade.got}/${grade.max || marksEach} marks` : 'Essay'}
        </span>
      </div>
      <MathText text={stem} className="text-sm font-bold text-slate-900 leading-relaxed" />
      {grade && Array.isArray(grade.leaves) && grade.leaves.length > 0 ? (
        <div className="space-y-2.5">
          {grade.leaves.map((l, li) => l ? (
            <div key={String(l.key) || li} className="space-y-1.5">
              <p className="text-xs text-slate-600 font-medium whitespace-pre-wrap">
                <span className="font-black text-slate-400 uppercase">{String(l.key)}) </span>
                {answerTextFor(String(l.key)) || 'Not answered'}
              </p>
              {l.feedback ? (
                <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Explanation</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                      Number(l.got) >= Number(l.max) && Number(l.max) > 0 ? 'bg-emerald-100 text-emerald-700' : Number(l.got) <= 0 ? 'bg-rose-100 text-rose-700' : 'bg-orange-100 text-orange-700'
                    }`}>{Number(l.got)}/{Number(l.max)} marks</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed font-medium whitespace-pre-wrap">{l.feedback}</p>
                </div>
              ) : null}
            </div>
          ) : null)}
        </div>
      ) : (
        <div className="space-y-1">
          {Object.entries(answer || {}).filter(([, t]) => String(t || '').trim().length > 0).length > 0 ? Object.entries(answer || {}).filter(([, t]) => String(t || '').trim().length > 0).map(([k, t]) => (
            <p key={k} className="text-xs text-slate-600 font-medium whitespace-pre-wrap">
              <span className="font-black text-slate-400 uppercase">{String(k)}) </span>{String(t)}
            </p>
          )) : <p className="text-xs text-slate-400 font-medium">Not answered</p>}
        </div>
      )}
    </div>
  );
};

const PracticeReviewRow: React.FC<{ sq: any; i: number; given: string; ok: boolean; passage?: { topicLabel: string; year: string; difficulty: string; passage: string; stem: string }; programme?: string }> = ({ sq, i, given, ok, passage, programme }) => {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-2.5">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-bold text-slate-400">
        #{i + 1}{rowProgrammeLabel(String(sq.examType || ''), String(programme || '')) ? ` · ${rowProgrammeLabel(String(sq.examType || ''), String(programme || ''))}` : ''} · {sq.subject}{sq.year ? ` · ${sq.year}` : ''}
      </span>
      <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-extrabold ${
        ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
      }`}>
        {ok ? 'Correct' : given ? 'Wrong' : 'Not answered'}
      </span>
    </div>
    {/* Batch 340: a passage question shows its passage above its own stem. */}
    {passage ? (
      <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3 space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-600 text-[10px] font-extrabold uppercase tracking-wide">{passage.topicLabel}</span>
          {passage.year ? <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-600 text-[10px] font-extrabold">Year {passage.year}</span> : null}
          {passage.difficulty ? <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-600 text-[10px] font-extrabold capitalize">{passage.difficulty}</span> : null}
        </div>
        <div className="max-h-56 overflow-y-auto rounded-xl bg-white border border-slate-100 p-2.5">
          <MathText text={passage.passage} className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap" />
        </div>
      </div>
    ) : null}
    {/* Batch 1065: the review draws the diagram above the question too. */}
    {sq.imageLink ? (
      <img
        src={sq.imageLink}
        alt="Question illustration"
        loading="lazy"
        className="mb-2 w-full max-h-48 object-contain rounded-xl border border-slate-100 bg-slate-50"
        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
      />
    ) : null}
    <MathText text={passage ? passage.stem : sq.text} className="text-sm font-bold text-slate-900 leading-snug whitespace-pre-wrap" />
    {/* Batch 339: the review keeps the stem's table with the question. */}
    {sq.table ? <QbTable table={sq.table} /> : null}
    <div className="space-y-1 text-xs font-semibold">
      <MathText
        as="p"
        className={ok ? 'text-slate-600' : 'text-red-700'}
        text={given ? `Your answer: ${given}. ${sq.options[given] || ''}` : 'Your answer: Not answered'}
      />
      {!ok ? (
        <MathText
          as="p"
          className="text-emerald-700"
          text={`Correct answer: ${sq.correct}. ${sq.options[sq.correct] || ''}`}
        />
      ) : null}
    </div>
    {sq.explanation ? (
      <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5 space-y-1">
        <p className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Solution</p>
        <MathText text={sq.explanation} className="text-xs text-slate-600 leading-relaxed font-medium whitespace-pre-wrap" />
      </div>
    ) : null}
  </div>
  );
};

export const StudentPractice: React.FC<StudentPracticeProps> = ({ student, active, onHideBottomNav, onSessionActiveChange, reviewRequest, onReviewOpened, onExitReview, onReviewActiveChange, initialSubject }) => {
  const { activeCentre } = useApp();
  const { user } = useFirebase();
  const [screen, setScreen] = useState<Screen>('loading');
  const [bank, setBank] = useState<BankPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [pointerInfo, setPointerInfo] = useState<Pointer | null>(null);

  // Filters
  const [pipeline, setPipeline] = useState<string>('all');
  // Batch 1014: the FocusCard handoff preselects the subject; a later
  // handoff with a different subject re-picks it while the screen stays mounted.
  const [subject, setSubject] = useState<string>(initialSubject || 'all');
  const [year, setYear] = useState<string>('all');
  const [topic, setTopic] = useState<string>('all');
  const [difficulty, setDifficulty] = useState<string>('all');
  // Batch 1032: the MCQ/Essay pick the agreed design called for. It appears
  // only AFTER the subject is picked, above the topic search, and only for
  // exam programmes that offer both MCQ and essay (the WAEC/NECO family;
  // JAMB stays objective-only). Switching the pick clears the topic.
  const [qKind, setQKind] = useState<'mcq' | 'essay'>('mcq');
  // Batch 1033: the MCQ/Essay choice is a pop-up, not a static toggle. The
  // student picks the topic first, then the pop-up asks which kind to take;
  // kindPick holds the topic whose pick is still pending.
  const [kindPick, setKindPick] = useState<string | null>(null);
  const offersBothKinds = pipeline !== 'all' && ['waec', 'neco', 'waec_neco'].includes(pipeline);
  useEffect(() => {
    if (initialSubject) setSubject(initialSubject);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSubject]);
  const [length, setLength] = useState<string>('10');
  const [feedbackMode, setFeedbackMode] = useState<'instant' | 'end'>('instant');
  // Batch 288: essays in practice. The written parts live per question id,
  // the AI marks land once marking finishes, and marking is a background step
  // the results screen shows without waiting for it.
  const [essayAnswers, setEssayAnswers] = useState<Record<string, Record<string, string>>>({});
  const [essayGrades, setEssayGrades] = useState<Record<string, EssayGrade>>({});
  const [essayMarking, setEssayMarking] = useState(false);

  // Batch 168: a Review tap in Analytics lands here with the stored session.
  // Keyed on the session id so a repeat tap on the same review still reopens
  // it after the student backs out (the key ref clears on close).
  const lastReviewKeyRef = useRef('');
  useEffect(() => {
    if (!reviewRequest) return;
    const key = `${reviewRequest.sessionId}__${reviewRequest.at || 0}`;
    if (key === lastReviewKeyRef.current) return;
    lastReviewKeyRef.current = key;
    setScreen('review');
  }, [reviewRequest]);

  // Batch 1042: the Practice | Analytics toggle stands down while the review
  // page is open, the same stand-down a live session gets.
  useEffect(() => {
    onReviewActiveChange?.(screen === 'review' && !!reviewRequest);
  }, [screen, reviewRequest]);

  // Guided setup state (Prompt P4a): which step of the flow is on screen.
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [topicSearch, setTopicSearch] = useState('');
  const [showMore, setShowMore] = useState(false);

  // Session state
  const [session, setSession] = useState<BankQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  // Set by the close (X) button; the dialog asks before leaving a session.
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Batch 125: the floating question dropdown (progress + jump) and the
  // submit-early confirmation.
  const [qJump, setQJump] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setScreen('loading');
    setErrorMsg('');
    try { localStorage.removeItem(LEGACY_CACHE_KEY); } catch { /* ignore */ }
    try {
      const resp = await fetch('/api/public/questionbank/current?kind=practice');
      if (!resp.ok) throw new Error(`pointer ${resp.status}`);
      const pointer = (await resp.json()) as Pointer;
      setPointerInfo(pointer);
      if (!pointer.version || !pointer.fileUrl) {
        setBank(null);
        setScreen('noBank');
        return;
      }
      const cached = readCache(pointer.version);
      if (cached) {
        setBank(cached);
        setScreen('home');
        return;
      }
      const payload = await fetchPublishedBankPayload(pointer);
      if (!payload) throw new Error('unexpected bank payload');
      const clean = payload as unknown as BankPayload;
      clean.questions = foldSubjectVariants(clean.questions);
      writeCache(clean);
      setBank(clean);
      setScreen('home');
    } catch (e: any) {
      setErrorMsg(e?.message || 'Something went wrong.');
      setScreen('error');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const questions = bank?.questions ?? [];

  // Batch 121: practice is always open. The active registered programme
  // scopes the subject list to what the student picked for it (their union as
  // the fallback); there is no completeness check and no lock, so one picked
  // subject or ten both practise the same way.
  const programmeNames = useMemo(() => {
    const out: string[] = [];
    const push = (v: unknown) => { const t = String(v ?? '').trim(); if (t && !out.some((n) => n.toLowerCase() === t.toLowerCase())) out.push(t); };
    ((student as any).programmes || []).forEach((p: any) => push(p?.programmeName));
    push(student.examToRegister);
    push(student.programmeName);
    return out;
  }, [student]);
  const [activeProgramme, setActiveProgramme] = useState<string>('');
  useEffect(() => {
    if (programmeNames.length === 0) return;
    if (!activeProgramme || !programmeNames.some((n) => n.toLowerCase() === activeProgramme.toLowerCase())) {
      setActiveProgramme(programmeNames[0]);
    }
  }, [programmeNames, activeProgramme]);
  const programmePicks = useMemo(
    () => (activeProgramme ? programmePicksOf(student, activeProgramme) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeProgramme, student]
  );
  const registeredSubjects = useMemo(() => {
    // The active programme's picks scope practice; the student's whole union
    // stays as the fallback when a programme has no picks recorded yet.
    const base = programmePicks.length > 0 ? programmePicks : (student?.subjects || []);
    return base.map((sub) => String(sub).trim().toLowerCase()).filter(Boolean);
  }, [programmePicks, student]);
  const bankSubjects = useMemo(() => {
    const set = new Set<string>();
    questions.forEach((q) => { if (q.subject) set.add(q.subject); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [questions]);
  // BATCH 128: matched subjects are scoped to the picked programme's bank
  // section, so a WAEC student on a JAMB-only bank gets the honest
  // not-available card instead of another exam's subjects.
  const matchedSubjects = useMemo(
    () => bankSubjects.filter((sub) => registeredSubjects.includes(sub.trim().toLowerCase())
      && questions.some((q) => String(q.subject) === sub && (pipeline === 'all' || examMatchesStudent(q.examType, pipeline)))),
    [bankSubjects, registeredSubjects, questions, pipeline]
  );
  const subjectsBlocked = registeredSubjects.length === 0 || matchedSubjects.length === 0;

  // Guided flow (P4a): subjects the bank carries, most recently practised first.
  const subjectChoices = useMemo(() => {
    const lastSub = readLastSetup()?.lastSubject || '';
    return [...matchedSubjects].sort((a, b) =>
      a === lastSub ? -1 : b === lastSub ? 1 : a.localeCompare(b));
  }, [matchedSubjects]);

  // Exam types the centre enables (audience types). With BATCH 128 the
  // practice picker lists the student's own exam programmes, never the bank's
  // contents: a WAEC student sees WAEC and, when that programme's bank
  // section is empty, the honest not-available card instead of another
  // exam's questions. A student with no programme recorded yet (older
  // setups) keeps the bank-derived picker so the step is never empty.
  const centreExamTypes = useMemo(() => {
    const list = ((activeCentre?.audienceTypes || []) as string[]).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
    return list.length > 0 ? list : null;
  }, [activeCentre]);
  const examChoices = useMemo(() => {
    const mine = Array.from(new Set(programmeNames.map((n) => examKeyOf(n)).filter(Boolean)));
    if (mine.length === 0) {
      const inBank = Array.from(new Set<string>(questions.map((q) => String(q.examType || 'jamb')))).sort((a, b) => a.localeCompare(b));
      const matched = centreExamTypes ? inBank.filter((et) => centreExamTypes.includes(et)) : inBank;
      return matched.length > 0 ? matched : inBank;
    }
    const allowed = centreExamTypes ? mine.filter((et) => centreExamTypes.includes(et)) : mine;
    return allowed.length > 0 ? allowed : mine;
  }, [programmeNames, questions, centreExamTypes]);
  // The chips carry the student's own programme names.
  const examLabels = useMemo(() => {
    const m: Record<string, string> = {};
    programmeNames.forEach((n) => { const k = examKeyOf(n); if (k && !m[k]) m[k] = n; });
    return m;
  }, [programmeNames]);
  // BATCH 1034: the exam programme the student taps must also switch the
  // programme the subject list reads from. The picks stayed pinned to the
  // first programme on the record, so the WAEC/NECO screen listed the
  // first programme's subjects that also exist in the shared pool.
  const programmeNameForExam = (et: string): string => examLabels[et] || '';

  // Registered subjects the bank does not have yet (spelling differences, new subjects).
  const unmatchedRegistered = useMemo(() => {
    const bankLower = new Set(bankSubjects.map((sub) => sub.trim().toLowerCase()));
    return (student?.subjects || [])
      .map((sub) => String(sub).trim())
      .filter((sub) => Boolean(sub) && !bankLower.has(sub.toLowerCase()));
  }, [bankSubjects, student]);

  // Batch 117: the nudge lands on the academic details editor, where subjects
  // are picked on the Registered Subjects card.
  const openProfileSubjects = () => {
    try { sessionStorage.setItem('EXCELLENCE_open_academic_details', '1'); } catch {}
    try { window.location.hash = 'student/more'; } catch {}
  };

  // Batch 1033: a topic tap opens the MCQ/Essay pop-up when both kinds exist
  // for it, or goes straight to the only kind it carries.
  const pickTopic = (t: string) => {
    if (offersBothKinds && subjectPoolKinds.essays > 0 && subjectPoolKinds.mcqs > 0) {
      const counts = topicKindCounts.get(t);
      if (!counts || (counts.mcq > 0 && counts.essay > 0)) { setKindPick(t); return; }
      setQKind(counts.essay > 0 ? 'essay' : 'mcq');
    }
    setTopic(t);
    setStep(4);
  };
  const chooseKind = (kind: 'mcq' | 'essay') => {
    if (kindPick === null) return;
    setQKind(kind);
    setTopic(kindPick);
    setKindPick(null);
    setStep(4);
  };

  const yearOptions = useMemo(() => {
    const set = new Set<number>();
    questions.forEach((q) => { if (q.year) set.add(q.year); });
    return [{ value: 'all', label: 'All years' }, ...Array.from(set).sort((a, b) => b - a).map((y) => ({ value: String(y), label: String(y) }))];
  }, [questions]);

  // Batch 1032: what the picked subject's pool carries, kind-agnostic, so
  // the MCQ/Essay chips read availability from the whole pool and never
  // hide themselves once a kind is picked.
  const subjectPoolKinds = useMemo(() => {
    let essays = 0, mcqs = 0;
    questions.forEach((row) => {
      if (subject !== 'all' && row.subject !== subject) return;
      if (pipeline !== 'all' && !examMatchesStudent(row.examType, pipeline)) return;
      if (isEssayRow(row)) essays++; else mcqs++;
    });
    return { essays, mcqs };
  }, [questions, subject, pipeline]);

  // Batch 1033: per-topic kind counts over the same pool, so the pop-up only
  // opens for a topic that carries both kinds; a single-kind topic goes
  // straight to the only kind it has, no pop-up.
  const topicKindCounts = useMemo(() => {
    const map = new Map<string, { mcq: number; essay: number }>();
    questions.forEach((row) => {
      if (!row.topic) return;
      if (subject !== 'all' && row.subject !== subject) return;
      if (pipeline !== 'all' && !examMatchesStudent(row.examType, pipeline)) return;
      const counts = map.get(row.topic) || { mcq: 0, essay: 0 };
      if (isEssayRow(row)) counts.essay += 1; else counts.mcq += 1;
      map.set(row.topic, counts);
    });
    return map;
  }, [questions, subject, pipeline]);

  // Batch 1033: the topic list is kind-agnostic. The kind is chosen in the
  // pop-up after a topic is picked, so the list never hides an essay-only or
  // MCQ-only topic behind whichever kind happens to be active.
  const topicChoices = useMemo(() => {
    const set = new Set<string>();
    questions.forEach((q) => {
      if (!q.topic) return;
      if (q.subject !== subject) return;
      if (pipeline !== 'all' && !examMatchesStudent(q.examType, pipeline)) return;
      set.add(q.topic);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [questions, subject, pipeline]);

  const difficultyOptions = useMemo(() => {
    const set = new Set<string>();
    questions.forEach((q) => { if (q.difficulty) set.add(q.difficulty); });
    return [{ value: 'all', label: 'Any difficulty' }, ...Array.from(set).sort((a, b) => a.localeCompare(b)).map((d) => ({ value: d, label: d.charAt(0).toUpperCase() + d.slice(1) }))];
  }, [questions]);

  const filtered = useMemo(() => questions.filter((q) => {
    if (registeredSubjects.length > 0 && !registeredSubjects.includes(String(q.subject).trim().toLowerCase())) return false;
    if (pipeline !== 'all' && !examMatchesStudent(q.examType, pipeline)) return false;
    if (subject !== 'all' && q.subject !== subject) return false;
    if (year !== 'all' && String(q.year) !== year) return false;
    if (topic !== 'all' && q.topic !== topic) return false;
    if (difficulty !== 'all' && q.difficulty !== difficulty) return false;
    if (qKind === 'essay' && !isEssayRow(q)) return false;
    if (qKind === 'mcq' && isEssayRow(q)) return false;
    return true;
  }), [questions, pipeline, subject, year, topic, difficulty, qKind]);

  // Batch 344 -> 962: a passage topic picked on its own still runs whole
  // passages only, and it opens at its whole bank; the count dropdown is
  // back, and a picked number trims whole passages, never splitting one.
  const passageTopicPick = topic !== 'all' && passageFamilyTopicOf(topic) !== '';
  // Batch 962: the greatest common passage size of the picked topic's pool
  // (five questions per comprehension passage, ten per cloze or reading-text
  // block). Zero outside a passage topic, so ordinary topics keep the
  // adaptive ladder and the selector never offers a count the draw cannot
  // serve in whole passages.
  const passageStep = useMemo(() => (passageTopicPick ? passageServeStepOf(filtered as BankQuestion[]) : 0), [filtered, passageTopicPick]);

  // Batch 340: the pinned passages of the active session, split once per
  // session from the questions themselves.
  const passageSplits = useMemo(() => buildPassageSplits(session as BankQuestion[]), [session]);

  // Batch 343: the approved reading text pins its title the way a passage
  // panel pins its passage. The session's reading-text questions group into
  // consecutive runs; a run's title is read from the bank's own questions,
  // never hard-coded, and the strip below stays on screen while the run's
  // questions are up. Batch 344: the title is read from the whole bank's
  // reading-text rows, so a run with no naming question still shows the
  // book's name.
  const readingRuns = useMemo(() => readingTextRunsOf(session as BankQuestion[], readingTextPoolTitleOf(questions)), [session, questions]);

  // Batch 166: the old "All questions" chip becomes a dropdown of adaptive
  // sizes bounded by the pool the current choices can fill. The step tracks
  // about a tenth of the pool snapped to a clean ladder (100 -> tens, 500 ->
  // fifties, 1000 -> hundreds) and the last entry is always the full pool.
  const lengthDropdownOptions = useMemo(() => {
    // Batch 341: the pool itself bounds the length, the approved reading
    // text included (practice serves the whole topic; only mocks draw 10).
    // Batch 960: all topics bounds by what the once-each rule can fill, so
    // the selector never offers a number the draw cannot serve.
    const available = topic === 'all' ? allTopicsServeMax(filtered as BankQuestion[]) : filtered.length;
    if (available <= 0) return [] as number[];
    if (passageStep > 0) {
      // Batch 962: a passage topic's options are the counts whole passages
      // fill exactly, so the draw never has to split or shortchange one.
      const opts: number[] = [];
      for (const n of [10, 20, 25, 40, 50, 60, 80, 100, 150, 200, 250, 500, 1000, 2000]) {
        if (n <= available && n % passageStep === 0 && !opts.includes(n)) opts.push(n);
      }
      if (opts[opts.length - 1] !== available) opts.push(available);
      return opts;
    }
    const ladder = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    let step = 10;
    for (const s of ladder) { if (s <= Math.max(10, Math.floor(available / 10))) step = s; }
    const build = (s: number) => {
      const out: number[] = [];
      for (let n = s; n <= available; n += s) out.push(n);
      if (out[out.length - 1] !== available) out.push(available);
      return out;
    };
    let opts = build(step);
    while (opts.length > 12) { step *= 2; opts = build(step); }
    return opts;
  }, [filtered.length, topic, passageStep]);

  // Session length (P4a + batch 166): chips 10/20/40 plus the adaptive
  // dropdown; a choice the current pool cannot fill is simply disabled.
  // Batch 960: the clamp reads the same bound the dropdown offers, so a
  // stale length never survives a pool that cannot fill it.
  // Batch 962: a passage topic opens at its whole bank (the user's
  // whole-bank ruling stands as the default); a number the student picks
  // holds until the pool can no longer fill it, then falls back to the
  // whole bank. Switching topics clears the pick.
  const lengthPickedRef = useRef(false);
  const lengthTopicRef = useRef(topic);
  useEffect(() => {
    if (lengthTopicRef.current !== topic) { lengthTopicRef.current = topic; lengthPickedRef.current = false; }
    const serveMax = topic === 'all' ? allTopicsServeMax(filtered as BankQuestion[]) : filtered.length;
    // Batch 963: the chips and the dropdown mark a real pick in
    // lengthPickedRef before it lands; only an unpicked topic opens at its
    // whole bank, so a chosen count holds instead of clamping straight back.
    if (passageTopicPick) {
      if (!lengthPickedRef.current && length !== String(serveMax)) setLength(String(serveMax));
      else if (length !== 'all' && serveMax < Number(length)) setLength(String(serveMax));
      return;
    }
    if (length !== 'all' && serveMax < Number(length)) setLength('10');
  }, [length, filtered.length, topic, passageTopicPick]);

  // Quiet refresh (P4a): while the student sits on the setup screen, re-check
  // the published pointer every few minutes and on returning to the tab. The
  // cache logic is unchanged and nothing appears on screen; an active session
  // is never disturbed.
  useEffect(() => {
    if (screen !== 'home') return;
    let alive = true;
    const check = async () => {
      try {
        const resp = await fetch('/api/public/questionbank/current?kind=practice');
        if (!resp.ok) return;
        const pointer = (await resp.json()) as Pointer;
        if (!pointer.version || !pointer.fileUrl || pointer.version === bank?.version) return;
        const payload = await fetchPublishedBankPayload(pointer);
        if (!payload) return;
        const clean = payload as unknown as BankPayload;
      clean.questions = foldSubjectVariants(clean.questions);
        writeCache(clean);
        if (!alive) return;
        setBank(clean);
        setPointerInfo(pointer);
      } catch { /* silent: never disturb the student */ }
    };
    const t = window.setInterval(check, 4 * 60 * 1000);
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; window.clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [screen, bank?.version]);

  // Pre-fill from the student's last choices (P4a): runs once per entry to
  // BATCH 127: the exam programme step always shows, so the student picks
  // the programme they want to practise from before anything else, even when
  // only one exists (it comes preselected and one tap starts it).
  const prefillDone = useRef(false);
  useEffect(() => {
    if (screen !== 'home' || prefillDone.current) return;
    prefillDone.current = true;
    const last = readLastSetup();
    const exams = examChoices;
    if (last) {
      if (last.examType && exams.includes(last.examType)) { const pn = programmeNameForExam(last.examType); if (pn) setActiveProgramme(pn); setPipeline(last.examType); }
      else if (exams.length === 1) { const pn = programmeNameForExam(exams[0]); if (pn) setActiveProgramme(pn); setPipeline(exams[0]); }
      if (last.subject && matchedSubjects.includes(last.subject)) setSubject(last.subject);
      if (last.topic) setTopic(last.topic);
      // Batch 960: the year and difficulty never restore from the last
      // setup; they always open at All years and Any difficulty.
      if (last.length) { lengthPickedRef.current = true; setLength(last.length === 'all' ? String(filtered.length) : last.length); }
      if (last.mode === 'instant' || last.mode === 'end') setFeedbackMode(last.mode);
      setStep(1);
    } else if (exams.length === 1) {
      const pn = programmeNameForExam(exams[0]);
      if (pn) setActiveProgramme(pn);
      setPipeline(exams[0]);
      setStep(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  // Analytics "Practise this" handoff (P5b). Batch 965 (user ruled Fri 18
  // Dec 2026): the handoff re-arms every time the practice view becomes the
  // visible one. The old one-shot gate only ever fired on the first mount,
  // and since batch 168 keeps both views mounted, every later click just
  // flipped the toggle and dropped the subject. The destination is now the
  // topic list of the chosen subject (step 3), not the ready screen: the
  // student picks the topic there.
  useEffect(() => {
    if (!active) return;
    if (screen !== 'home') return;
    if (!bank) return; // wait until the bank has loaded
    let now: { examType?: string; subject?: string; topic?: string } | null = null;
    try {
      const raw = localStorage.getItem(PRACTISE_NOW_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') now = parsed;
      }
      localStorage.removeItem(PRACTISE_NOW_KEY);
    } catch { /* ignore */ }
    if (!now) return;
    if (now.subject && matchedSubjects.includes(now.subject)) {
      const exams = examChoices;
      if (now.examType && exams.includes(now.examType)) setPipeline(now.examType);
      else if (exams.length === 1) { const pn = programmeNameForExam(exams[0]); if (pn) setActiveProgramme(pn); setPipeline(exams[0]); }
      setSubject(now.subject);
      setTopic('all');
      setStep(3);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, screen, bank]);

  // In-progress session saver (P4c): every answer updates the local resume
  // record, so a closed tab or lost connection can pick up where it stopped.
  useEffect(() => {
    if (screen !== 'session' || session.length === 0) return;
    // Batch 288: essay answers serialize into the same record as JSON per
    // question id, so a closed tab resumes mid-essay exactly where it stopped.
    const merged: Record<string, string> = { ...answers };
    Object.entries(essayAnswers).forEach(([qid, parts]) => {
      if (Object.values(parts || {}).some((t) => String(t || '').trim().length > 0)) {
        merged[qid] = JSON.stringify(parts);
      }
    });
    writeResume({
      questionIds: session.map((sq) => sq.id),
      answers: merged,
      qIndex,
      mode: feedbackMode,
      subject,
      topic,
      examType: pipeline,
      savedAt: Date.now(),
    });
  }, [screen, session, answers, essayAnswers, qIndex, feedbackMode, subject, topic, pipeline]);

  // Batch 125: while a practice session is on screen, the bottom nav and the
  // Practice | Analytics toggle stand down so nothing pulls the student out
  // mid-session. The PWA auto-reload holds too, same as the mock screens.
  const hideNavRef = useRef(onHideBottomNav);
  hideNavRef.current = onHideBottomNav;
  const sessionActiveRef = useRef(onSessionActiveChange);
  sessionActiveRef.current = onSessionActiveChange;
  useEffect(() => {
    const active = screen === 'session';
    if (active) {
      try { sessionStorage.setItem('tos:defer-pwa-reload', '1'); } catch { /* ignore */ }
      hideNavRef.current?.(true);
      sessionActiveRef.current?.(true);
    }
    return () => {
      if (active) {
        try { sessionStorage.setItem('tos:defer-pwa-reload', '0'); } catch { /* ignore */ }
        hideNavRef.current?.(false);
        sessionActiveRef.current?.(false);
      }
    };
  }, [screen]);

  // Quietly send any summary that went unsent last time (P5a), once per mount.
  useEffect(() => {
    if (!user) return;
    void flushPendingPracticeSummaries(() => user.getIdToken()).catch(() => { /* ignore */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Fire-and-forget summary send: the results screen never waits for it.
  // Batch 288: the essays the student wrote ride the summary as JSON per
  // question id, and the AI marks join them once marking lands.
  const sendSessionSummary = (essayResult?: { marks: Record<string, number>; max: number; grades?: Record<string, EssayGrade> } | null, gradesOverride?: Record<string, EssayGrade> | null) => {
    if (!user) return;
    const essayOut: Record<string, string> = {};
    Object.entries(essayAnswers).forEach(([qid, parts]) => {
      if (Object.values(parts || {}).some((t) => String(t || '').trim().length > 0)) {
        essayOut[qid] = JSON.stringify(parts);
      }
    });
    // Batch 1040: the AI's per-part grades ride the summary too, so the
    // analytics review shows each part's explanation under its answer.
    // Batch 1046: the grades arrive as a parameter now - the state read was
    // stale (marking had only just set it), so the stored summary never
    // carried them and the review page showed no explanations.
    const gradeOut: Record<string, { got: number; max: number; leaves: Array<{ key: string; got: number; max: number; feedback: string }> }> = {};
    (Object.entries(gradesOverride || essayGrades) as Array<[string, EssayGrade | undefined]>).forEach(([qid, g]) => {
      if (!g) return;
      gradeOut[qid] = {
        got: Number(g.got) || 0,
        max: Number(g.max) || 0,
        leaves: (g.leaves || []).slice(0, 12).map((l) => ({
          key: String(l.key || '').slice(0, 12),
          got: Number(l.got) || 0,
          max: Number(l.max) || 0,
          feedback: String(l.feedback || '').slice(0, 1200),
        })),
      };
    });
    const payload = buildSummaryPayload({
      centreId: activeCentre?.id || '',
      examType: pipeline,
      subject,
      topic,
      mode: feedbackMode,
      questions: session,
      answers,
      essayAnswers: essayOut,
      essayMarks: essayResult?.marks,
      essayMaxMarks: essayResult?.max,
      essayGrades: gradeOut,
    });
    if (!payload) return;
    void sendPracticeSummary(payload, () => user.getIdToken());
  };

  // Batch 288: essay rows rebuild through the same block parser the paste
  // flow uses, keyed by the bank question's own id so answers and marks stay
  // attached to the row the student saw.
  const essayQuizById = useMemo(() => {
    const m = new Map<string, QuizQuestion>();
    session.forEach((sq) => {
      if (!isEssayRow(sq)) return;
      try {
        const built = buildEssayQuestionFromBlock(sq.text);
        m.set(sq.id, { ...built, id: sq.id });
      } catch { /* a block that cannot parse renders as plain text */ }
    });
    return m;
  }, [session]);

  const essayHasAnswer = (qid: string) =>
    Object.values(essayAnswers[qid] || {}).some((t) => String(t || '').trim().length > 0);
  const hasAnswer = (sq: BankQuestion): boolean =>
    isEssayRow(sq) ? essayHasAnswer(sq.id) : Boolean(answers[sq.id]);

  // Batch 288: AI marks every essay attempt in practice too. The essays are
  // graded out of a flat 10 each, marking runs in the background, and a
  // failure still sends the summary with the written answers intact.
  const gradeSessionEssays = async (): Promise<{ marks: Record<string, number>; max: number; grades: Record<string, EssayGrade> } | null> => {
    const essayRows = session.filter(isEssayRow);
    if (essayRows.length === 0) return null;
    setEssayMarking(true);
    try {
      const quizQs: QuizQuestion[] = [];
      const partAnswers: Record<number, Record<string, string>> = {};
      essayRows.forEach((sq) => {
        const built = essayQuizById.get(sq.id);
        if (!built) return;
        partAnswers[quizQs.length] = essayAnswers[sq.id] || {};
        quizQs.push(built);
      });
      if (quizQs.length === 0) { setEssayMarking(false); return null; }
      const marks: Record<string, number> = {};
      // Batch 1039: the marking request carries the flat 10 per essay; the
      // marker divides each essay's 10 across its parts.
      const exam = {
        questions: quizQs,
        essayMarksPerQuestion: PRACTICE_ESSAY_MARKS,
        totalEssayMarks: PRACTICE_ESSAY_MARKS * quizQs.length,
      };
      const res = await gradeAllEssays(exam as any, partAnswers, {});
      const grades: Record<string, EssayGrade> = {};
      quizQs.forEach((_, i) => {
        const g = (res.grades as Record<number, EssayGrade>)[i];
        const row = essayRows[i];
        if (g && row) { grades[row.id] = g; marks[row.id] = g.got; }
      });
      setEssayGrades(grades);
      setEssayMarking(false);
      return { marks, max: essayRows.reduce((sum, sq) => sum + essayMarksOfRow(sq), 0), grades };
    } catch {
      setEssayMarking(false);
      return null;
    }
  };

  // Batch 288: finishing a session marks the essays first, then sends the
  // summary so the AI marks ride with it. The results screen never waits.
  const finishSession = () => {
    // Batch 960: the year and difficulty always fall back to All years and
    // Any difficulty once a session ends, so a stale filter never rides
    // into the next setup unnoticed.
    setYear('all');
    setDifficulty('all');
    setConfirmSubmit(false);
    clearResume();
    setScreen('done');
    void (async () => {
      const essayResult = await gradeSessionEssays();
      sendSessionSummary(essayResult, essayResult?.grades || null);
    })();
  };

  const startSession = () => {
    if (filtered.length === 0) return;
    clearResume();
    // Batch 340/341: the length the student picked is honoured (batch 337
    // accidentally fixed every normal session at three), and the draw works
    // on atomic blocks: a passage group (five comprehension questions or ten
    // cloze questions) and a combined stem enter whole or not at all, so a
    // passage is never split across the length cut. The approved reading text
    // rides the pool like any topic: practice serves the whole bank (the
    // user's Fri 18 Dec ruling), only mocks draw a random 10.
    // Batch 344 -> 962: a passage topic picked on its own opens at its
    // whole bank; a picked count trims whole passages, never splitting one. All
    // topics below the passage cutoff never carry the passage family:
    // comprehension, cloze passage and reading text stay out of the draw,
    // which fills from the other topics only. At the cutoff and above they
    // return.
    const poolAll = filtered as BankQuestion[];
    const requested = length === 'all' ? poolAll.length : Math.min(Number(length) || poolAll.length, poolAll.length);
    const stemGroupOf = (row: BankQuestion) => String(row.stemGroup || '');
    let picked: BankQuestion[];
    if (passageTopicPick) {
      // Batch 344 -> 962: a passage topic opens at its whole bank, and a
      // count the student picks trims whole passages, never splitting one.
      picked = drawSessionPick<BankQuestion>(poolAll, requested, { stemGroupOf });
    } else if (topic === 'all' && requested >= ALL_TOPICS_PASSAGE_MIN) {
      // Batch 960: at the cutoff and above the mix carries each passage
      // family exactly once: one comprehension passage, one cloze passage,
      // one reading-text stretch of ten. The rest fills from the other
      // topics, and no family ever repeats inside one session.
      picked = allTopicsMix<BankQuestion>(poolAll, requested, { stemGroupOf });
    } else if (topic === 'all') {
      // Batch 344: below the cutoff the passage family stays out of the
      // draw entirely; the session fills from the other topics only.
      const slim = poolAll.filter((sq) => !isPassageFamilyRow(sq));
      picked = slim.length > 0
        ? drawSessionPick<BankQuestion>(slim, Math.min(requested, slim.length), { stemGroupOf })
        : drawSessionPick<BankQuestion>(poolAll, requested, { stemGroupOf });
    } else {
      picked = drawSessionPick<BankQuestion>(poolAll, requested, { stemGroupOf });
    }

    setSession(picked);
    setQIndex(0);
    setPicked(null);
    setAnswers({});
    setEssayAnswers({});
    setEssayGrades({});
    setEssayMarking(false);
    // Remember the choices on this device (P4a) so the next visit is one tap.
    writeLastSetup({
      examType: pipeline, subject, topic, year, difficulty, length, mode: feedbackMode,
      lastSubject: subject, lastTopic: topic, practisedAt: Date.now(),
    });
    setScreen('session');
  };

  const q = session[qIndex];

  const choose = (key: string) => {
    if (!q || isEssayRow(q)) return;
    if (feedbackMode === 'instant') {
      if (picked) return;
      setPicked(key);
    }
    setAnswers((prev) => ({ ...prev, [q.id]: key }));
  };

  const back = () => {
    if (qIndex === 0) return;
    setQIndex((i) => i - 1);
    setPicked(null);
  };

  const next = () => {
    if (qIndex + 1 >= session.length) {
      // Batch 288: finishing marks the essays before the summary leaves.
      finishSession();
    } else {
      setQIndex((i) => i + 1);
      setPicked(null);
    }
  };

  // Batch 288: the score counts objective questions only; essays are marked
  // by AI and shown on their own card, never as wrong answers.
  const objectiveRows = useMemo(() => session.filter((sq) => !isEssayRow(sq)), [session]);
  const essayRowsAll = useMemo(() => session.filter(isEssayRow), [session]);
  const score = useMemo(() => {
    let correct = 0;
    objectiveRows.forEach((sq) => {
      if (answers[sq.id] && answers[sq.id] === sq.correct) correct += 1;
    });
    return { correct, total: objectiveRows.length };
  }, [objectiveRows, answers]);

  const resetFilters = () => {
    setPipeline('all'); setSubject('all'); setYear('all'); setTopic('all'); setDifficulty('all'); setLength('10');
  };

  // ------------------------------------------------------------------ loading
  if (screen === 'loading') {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <RefreshCw className="w-8 h-8 animate-spin" />
        </div>
        <p className="text-xs text-slate-500 font-medium">Loading your practice bank...</p>
      </div>
    );
  }

  // -------------------------------------------------------------------- error
  if (screen === 'error') {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-red-50 border border-red-100 text-red-600 flex items-center justify-center mx-auto shadow-sm">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <div className="space-y-1.5 max-w-xs mx-auto">
          <h3 className="text-lg font-black text-slate-900 tracking-tight">Practice could not load</h3>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            The question bank could not be reached. Check your connection and try again.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 h-11 px-5 rounded-full bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] text-xs font-extrabold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" /> Try again
        </button>
      </div>
    );
  }

  // ------------------------------------------------------------------- noBank
  if (screen === 'noBank') {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <BookOpen className="w-8 h-8" />
        </div>
        <div className="space-y-1.5 max-w-xs mx-auto">
          <h3 className="text-lg font-black text-slate-900 tracking-tight">CBT Practice</h3>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            Practice questions are not available yet. Check back soon.
          </p>
        </div>
      </div>
    );
  }

  // ----------------------------------------------- no subjects picked at all
  if (screen === 'home' && registeredSubjects.length === 0) {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <BookOpen className="w-8 h-8" />
        </div>
        <div className="space-y-1.5 max-w-xs mx-auto">
          <h3 className="text-lg font-black text-slate-900 tracking-tight">CBT Practice</h3>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            Pick your subjects to start practising.
          </p>
        </div>
        <p className="text-[11px] text-slate-500 font-medium leading-relaxed max-w-xs mx-auto">
          You have not registered any subjects yet. Pick your subjects in Academic details.
        </p>
        <button
          type="button"
          onClick={openProfileSubjects}
          className="w-full max-w-xs mx-auto h-11 rounded-2xl bg-orange-600 text-white text-xs font-extrabold hover:bg-orange-700 transition-colors cursor-pointer"
        >
          Pick your subjects in Academic details
        </button>
      </div>
    );
  }

  // ------------------------- subjects picked, but the bank carries none of them yet
  if (screen === 'home' && subjectsBlocked) {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <BookOpen className="w-8 h-8" />
        </div>
        <div className="space-y-1.5 max-w-xs mx-auto">
          <h3 className="text-lg font-black text-slate-900 tracking-tight">CBT Practice</h3>
          <p className="text-xs text-slate-500 leading-relaxed font-medium">
            Practice questions aren&apos;t available yet.
          </p>
        </div>
        <p className="text-[11px] text-slate-500 font-medium leading-relaxed max-w-xs mx-auto">
          Your subjects are all set. Questions for them haven&apos;t been added to the
          practice bank yet. Check back soon.
        </p>
      </div>
    );
  }

  // ------------------------------------------------------------------ session
  if (screen === 'session' && q) {
    const endMode = feedbackMode === 'end';
    // Batch 170: calculation subjects carry a floating calculator during the
    // session, so maths questions never need scratch paper for powers.
    const sessionCalc = session.length > 0 && session.every((sq) => isCalculationSubject(sq.subject));
    const isEssayQ = isEssayRow(q);
    const essayQuiz = isEssayQ ? essayQuizById.get(q.id) : null;
    const selected = endMode ? (answers[q.id] || null) : picked;
    const isCorrect = !endMode && picked !== null && picked === q.correct;
    const optionKeys = Object.keys(q.options).sort();
    const isLast = qIndex + 1 >= session.length;
    // Batch 340: this question's pinned passage, when it rides one.
    const passageInfo = passageSplits.get(passageKeyOf(q));
    // Batch 343: this question's reading-text run, when it rides one.
    const readingInfo = readingRuns.get(q.id);
    // Batch 288: essays are typed, not picked, so they never block Next.
    const nextBlocked = isEssayQ ? false : (endMode ? selected === null : picked === null);
    return (
      <div className="space-y-4">
        {sessionCalc ? <PracticeCalculator /> : null}
        {/* Progress */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/90 shadow-sm">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                aria-label="Back to practice home"
                onClick={() => setConfirmLeave(true)}
                className="shrink-0 w-9 h-9 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center hover:bg-slate-200 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <span className="text-sm font-extrabold text-slate-900 block leading-tight">Question {qIndex + 1} of {session.length}</span>
                <span className="text-xs font-semibold text-slate-400 truncate block">
                  {rowProgrammeLabel(String(q.examType || ''), pipeline) ? `${rowProgrammeLabel(String(q.examType || ''), pipeline)} · ` : ''}{q.subject}
                </span>
              </div>
            </div>
          </div>
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-orange-600 transition-all duration-300"
              style={{ width: `${((qIndex + ((selected || (isEssayQ && essayHasAnswer(q.id))) ? 1 : 0)) / session.length) * 100}%` }}
            />
          </div>
        </div>

        {/* Batch 340: the passage of a comprehension or cloze question pins
            above its questions the way JAMB presents a passage: it stays on
            screen while the questions under it run one after another. */}
        {passageInfo ? (
          <div className="sticky top-2 z-20">
            <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-4 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wide">{passageInfo.topicLabel}</span>
                {passageInfo.year ? <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold">Year {passageInfo.year}</span> : null}
                {passageInfo.difficulty ? <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold capitalize">{passageInfo.difficulty}</span> : null}
              </div>
              <p className="text-[11px] font-semibold text-slate-400 leading-snug">
                Answer questions {passageInfo.first} to {passageInfo.last} from this passage. It stays on screen while you work through them.
              </p>
              <div className="max-h-[38vh] overflow-y-auto rounded-2xl bg-slate-50 border border-slate-100 p-3">
                <MathText text={passageInfo.passage} className="text-[13px] text-slate-700 leading-relaxed whitespace-pre-wrap" />
              </div>
            </div>
          </div>
        ) : readingInfo ? (
          <div className="sticky top-2 z-20">
            <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-4 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold uppercase tracking-wide">Reading text</span>
                <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 text-[10px] font-extrabold">{readingInfo.title}</span>
                {q.difficulty ? <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold capitalize">{String(q.difficulty)}</span> : null}
              </div>
              <p className="text-[11px] font-semibold text-slate-400 leading-snug">
                {readingInfo.first === readingInfo.last
                  ? `Question ${readingInfo.first} comes from this text.`
                  : `Answer questions ${readingInfo.first} to ${readingInfo.last} from this text. It stays on screen while you work through them.`}
              </p>
            </div>
          </div>
        ) : null}

        {/* Question */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-4">
          {/* Batch 1031: the question carries its own number. Batch 1055:
              the question's year rides beside it, where the student reads it.
              Batch 1061: the question's easy/hard tag rides beside them too
              on questions that carry no passage or reading panel above. */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-block px-2.5 py-1 rounded-lg bg-orange-600 text-white text-[11px] font-black">Q {qIndex + 1}</span>
            {q.year ? <span className="text-[11px] font-black text-slate-400 tracking-wide">Year {String(q.year)}</span> : null}
            {/* Batch 1061: the easy/hard tag sits beside the year, the same
                chip the passage and reading panels already carry, so every
                question in the session shows its own level. */}
            {!passageInfo && !readingInfo && q.difficulty ? <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-extrabold capitalize">{String(q.difficulty)}</span> : null}
          </div>
          {/* Batch 1065: the diagram rides ABOVE the question text, never below it. */}
          {q.imageLink ? (
            <img
              src={q.imageLink}
              alt="Question illustration"
              loading="lazy"
              className="mb-2 w-full max-h-64 object-contain rounded-xl border border-slate-100 bg-slate-50"
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          ) : null}
          <MathText text={passageInfo ? (passageInfo.stems[q.id] || q.text) : q.text} className="text-sm font-bold text-slate-900 leading-relaxed whitespace-pre-wrap" />
          {/* Batch 339: the question's own table renders under its text, a
              real table never a text paste. */}
          {q.table ? <QbTable table={q.table} /> : null}
        </div>

        {/* Options; essays (batch 288) render their parts with text boxes
            instead of a picker, through the same essay component the exams
            use. Instant feedback never fires for essays. */}
        {isEssayQ && essayQuiz ? (
          <EssayQuestion
            question={essayQuiz}
            mode="attempt"
            answers={essayAnswers[q.id] || {}}
            onChange={(partKey, text) =>
              setEssayAnswers((prev) => ({ ...prev, [q.id]: { ...(prev[q.id] || {}), [partKey]: text } }))}
            calc={isCalculationSubject(q.subject)}
          />
        ) : (
          <div className="space-y-2.5">
          {optionKeys.map((key) => {
            const chosen = selected === key;
            const isAnswer = key === q.correct;
            let cls = 'bg-white border-[#E2E8F0] text-[#0F172A]';
            if (endMode) {
              if (chosen) cls = 'bg-orange-50/70 border-orange-600 text-[#0F172A]';
            } else {
              const showState = picked !== null;
              if (showState && isAnswer) cls = 'bg-emerald-50 border-emerald-300 text-emerald-900';
              else if (showState && chosen && !isAnswer) cls = 'bg-red-50 border-red-300 text-red-900';
              else if (showState) cls = 'bg-white border-[#E2E8F0] text-slate-400';
            }
            const keyCls = endMode
              ? (chosen ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-600')
              : ((picked !== null && isAnswer) ? 'bg-emerald-500 text-white' : (picked !== null && chosen) ? 'bg-red-500 text-white' : 'bg-slate-100 text-slate-600');
            return (
              <button
                key={key}
                type="button"
                disabled={!endMode && picked !== null}
                onClick={() => choose(key)}
                className={`w-full min-h-[56px] rounded-2xl border p-4 text-left flex items-start gap-3 transition-all cursor-pointer disabled:cursor-default ${cls}`}
              >
                <span className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black ${keyCls}`}>
                  {key}
                </span>
                <span className="text-[15px] font-semibold leading-snug pt-0.5"><MathText as="span" text={q.options[key] || ''} /></span>
                {!endMode && picked !== null && isAnswer ? <CheckCircle2 className="w-5 h-5 ml-auto shrink-0 text-emerald-500" /> : null}
                {!endMode && picked !== null && chosen && !isAnswer ? <XCircle className="w-5 h-5 ml-auto shrink-0 text-red-500" /> : null}
                {endMode && chosen ? <CheckCircle2 className="w-5 h-5 ml-auto shrink-0 text-orange-600" /> : null}
              </button>
            );
          })}
          </div>
        )}

        {/* Feedback (instant mode only) */}
        {!endMode && picked !== null ? (
          <div className={`rounded-2xl border p-4 space-y-2 ${isCorrect ? 'bg-emerald-50/70 border-emerald-200' : 'bg-red-50/70 border-red-200'}`}>
            <div className={`flex items-center gap-2 text-xs font-extrabold ${isCorrect ? 'text-emerald-700' : 'text-red-700'}`}>
              {isCorrect ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
              {isCorrect ? 'Correct!' : `Not quite. The answer is ${q.correct}.`}
            </div>
            {q.explanation ? (
              <MathText text={q.explanation} className="text-xs text-slate-600 leading-relaxed font-medium whitespace-pre-wrap" />
            ) : null}
          </div>
        ) : null}

        {/* Navigation (batch 125): Previous at the left edge, the floating
            question dropdown in the middle, Next at the right edge. The
            dropdown lists every question number with its answered state. */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={qIndex === 0}
            onClick={back}
            className={`shrink-0 h-12 px-4 rounded-2xl flex items-center justify-center gap-1.5 text-sm font-extrabold transition-all ${
              qIndex === 0 ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : 'bg-white border border-[#E2E8F0] text-[#0F172A] hover:border-[#CBD5E1] cursor-pointer'
            }`}
          >
            <ChevronLeft className="w-4 h-4" /> Previous
          </button>
          <div className="relative flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setQJump((v) => !v)}
              className="w-full h-12 rounded-2xl bg-white border border-[#E2E8F0] px-3 flex items-center justify-center gap-1.5 text-sm font-extrabold text-[#0F172A] hover:border-[#CBD5E1] cursor-pointer"
            >
              <span className="truncate">Q {qIndex + 1} of {session.length}</span>
              <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${qJump ? 'rotate-90' : '-rotate-90'}`} />
            </button>
            {qJump ? (
              <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-60 max-h-72 overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-xl p-1.5 z-30">
                {session.map((sq, i) => {
                  // Batch 288: essays answer through text, not a picked key.
                  const answered = hasAnswer(sq);
                  const current = i === qIndex;
                  // Batch 1031: an answered question always carries its
                  // green tag, so the list tells answered from unanswered.
                  return (
                    <button
                      key={sq.id}
                      type="button"
                      onClick={() => { setPicked(null); setQJump(false); setQIndex(i); }}
                      className={`w-full h-9 px-2 rounded-xl flex items-center gap-2 text-xs font-bold cursor-pointer transition-colors ${
                        current
                          ? 'bg-[var(--brand,#0f172a)] text-[var(--on-brand,#fff)]'
                          : answered
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-50 text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${current ? 'bg-white/25' : answered ? 'bg-emerald-600' : 'border border-slate-300 bg-white'}`}>
                        {answered ? <CheckCircle2 className={`w-3.5 h-3.5 ${current ? '' : 'text-white'}`} /> : null}
                      </span>
                      <span className="truncate">Question {i + 1}{answered ? '' : ' · not answered'}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            disabled={nextBlocked}
            onClick={next}
            className={`shrink-0 h-12 px-4 rounded-2xl flex items-center justify-center gap-1.5 text-sm font-extrabold transition-all ${
              nextBlocked
                ? 'bg-slate-100 text-slate-300 cursor-not-allowed'
                : 'bg-orange-600 text-white shadow-sm hover:bg-orange-700 cursor-pointer'
            }`}
          >
            {isLast ? 'Finish' : 'Next'} <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Submit (batch 166): moved from the header to the bottom of the
            page so it sits with the question the student is on. Batch 343:
            the button hugs its own text instead of stretching the full
            width, so the floating calculator stays clear of it. Batch 965:
            the button is centred instead of hugging the left edge. */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setConfirmSubmit(true)}
            className="inline-flex h-12 items-center justify-center px-8 rounded-2xl bg-orange-600 text-white text-base font-extrabold shadow-sm hover:bg-orange-700 cursor-pointer"
          >
            Submit
          </button>
        </div>

                {confirmLeave ? (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-5 w-full max-w-sm space-y-4 shadow-xl">
              <h3 className="text-lg font-black text-slate-900">Leave practice?</h3>
              <p className="text-sm text-slate-500 font-medium">Your progress will be saved.</p>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => { setConfirmLeave(false); setScreen('home'); }}
                  className="flex-1 h-12 rounded-2xl bg-orange-600 text-white text-sm font-extrabold hover:bg-orange-700 cursor-pointer"
                >
                  Leave
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="flex-1 h-12 rounded-2xl bg-slate-100 text-[#0F172A] text-sm font-extrabold hover:bg-slate-200 cursor-pointer"
                >
                  Keep going
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {confirmSubmit ? (
          <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-5 w-full max-w-sm space-y-4 shadow-xl">
              <h3 className="text-lg font-black text-slate-900">Submit practice?</h3>
              <p className="text-sm text-slate-500 font-medium">
                You have answered {session.filter(hasAnswer).length} of {session.length}. Anything unanswered won&apos;t count.
              </p>
              {essayRowsAll.length > 0 ? (
                <p className="text-xs text-slate-500 font-medium">
                  {essayRowsAll.length} essay{essayRowsAll.length === 1 ? '' : 's'} in this session {essayRowsAll.length === 1 ? 'is' : 'are'} marked by AI right after you submit.
                </p>
              ) : null}
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={finishSession}
                  className="flex-1 h-12 rounded-2xl bg-orange-600 text-white text-sm font-extrabold hover:bg-orange-700 cursor-pointer"
                >
                  Submit practice
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(false)}
                  className="flex-1 h-12 rounded-2xl bg-slate-100 text-[#0F172A] text-sm font-extrabold hover:bg-slate-200 cursor-pointer"
                >
                  Keep going
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // -------------------------------------------------------------------- done
  if (screen === 'done') {
    const pct = score.total ? Math.round((score.correct / score.total) * 100) : 0;
    // Batch 1044 (user-ruled): the review reads in question order. Essays
    // no longer sort after the objective rows; every row sits at its own
    // number.
    const reviewRows = session
      .map((sq, i) => {
        const essay = isEssayRow(sq);
        return {
          q: sq,
          i,
          essay,
          given: essay ? JSON.stringify(essayAnswers[sq.id] || {}) : (answers[sq.id] || ''),
          ok: essay ? null : (Boolean(answers[sq.id]) && answers[sq.id] === sq.correct),
        };
      })
      .sort((a, b) => a.i - b.i);
    // Batch 963: the done screen always shows the full review list;
    // batch 1042 took the wrong-only filter away and batch 1044 put the
    // rows in question order.
    const visibleRows = reviewRows;
    // Batch 340: passage questions in the review show their pinned passage.
    const passageById = passageReviewMapOf(passageSplits);
    const essayEarned = essayRowsAll.reduce((sum, sq) => sum + (essayGrades[sq.id]?.got || 0), 0);
    // Batch 1039: the header counts the flat 10 per essay, the same source the
    // marker reads, so the two can never disagree.
    const essayMaxAll = essayRowsAll.reduce((sum, sq) => sum + essayMarksOfRow(sq), 0);
    const essayUniformMarks = essayRowsAll.length > 0 && essayRowsAll.every((sq) => essayMarksOfRow(sq) === essayMarksOfRow(essayRowsAll[0]));
    return (
      <div className="space-y-4">
        {/* Batch 970: the top action restarts the session, matching the
            bottom button. The review wrong answers button stays removed (batch 963). */}
        <button
          type="button"
          onClick={startSession}
          className="w-full h-11 rounded-2xl bg-white border border-[#E2E8F0] text-[#0F172A] text-sm font-extrabold active:scale-[0.98] transition-transform cursor-pointer hover:border-[#CBD5E1]"
        >
          Practise again
        </button>
        <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-2">
          {score.total > 0 ? (
            <>
              <p className={`text-5xl font-black tracking-tight ${
                pct >= 70 ? 'text-emerald-600' : pct >= 50 ? 'text-orange-600' : 'text-red-600'
              }`}>{score.correct}</p>
              <p className="text-sm font-bold text-slate-500">{score.correct} of {score.total} objective correct</p>
            </>
          ) : (
            <>
              <p className={`text-5xl font-black tracking-tight ${
                essayMarking ? 'text-slate-400' : (essayMaxAll ? (essayEarned / essayMaxAll >= 0.7 ? 'text-emerald-600' : essayEarned / essayMaxAll >= 0.5 ? 'text-orange-600' : 'text-red-600') : 'text-slate-400')
              }`}>{essayMarking ? '...' : essayEarned}</p>
              <p className="text-sm font-bold text-slate-500">
                {essayMarking ? 'Marking your essays...' : `${essayEarned} of ${essayMaxAll} essay marks`}
              </p>
            </>
          )}
        </div>

        {essayRowsAll.length > 0 && score.total > 0 ? (
          <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-2">
            <p className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Essays · marked by AI</p>
            {essayMarking ? (
              <p className="text-xs text-slate-500 font-medium">Marking your {essayRowsAll.length === 1 ? 'essay' : `${essayRowsAll.length} essays`}...</p>
            ) : (
              <p className="text-sm font-extrabold text-slate-900">
                {essayEarned} of {essayMaxAll} marks
                <span className="text-xs font-bold text-slate-400"> · {essayUniformMarks
                  ? `${essayRowsAll.length} essay${essayRowsAll.length === 1 ? '' : 's'} at ${essayMarksOfRow(essayRowsAll[0])} marks each`
                  : `${essayRowsAll.length} essay${essayRowsAll.length === 1 ? '' : 's'} · ${essayMaxAll} marks in total`}</span>
              </p>
            )}
          </div>
        ) : null}

        {/* Batch 963: the review header stands alone. The wrong-only filter
            button is gone with the review-wrong-answers button above; the
            analytics review screen keeps its own. */}
        <div id="practice-review" className="flex items-center gap-3 scroll-mt-4">
          <h4 className="text-xs font-extrabold text-slate-400">Review your answers</h4>
        </div>

        {/* Batch 1035 (user ruled): while marking runs the card takes the marks' slot with rotating stages */}
        {essayMarking ? <EssayMarkingCard /> : null}

        {/* Review rows: question order */}
        <div className="space-y-2.5">
          {visibleRows.map(({ q: sq, i, essay }) => essay ? (
            <EssayDoneRow key={sq.id} sq={sq} i={i} answer={essayAnswers[sq.id] || {}} grade={essayGrades[sq.id]} marking={essayMarking} marksEach={PRACTICE_ESSAY_MARKS} programme={pipeline} />
          ) : (
            <PracticeReviewRow key={sq.id} sq={sq} i={i} given={answers[sq.id] || ''} ok={Boolean(answers[sq.id]) && answers[sq.id] === sq.correct} passage={passageById.get(sq.id)} programme={pipeline} />
          ))}
          {visibleRows.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-6 text-center">
              <p className="text-xs font-bold text-emerald-700">Nothing wrong in this session. Well done!</p>
            </div>
          ) : null}
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={startSession}
            className="w-full h-14 rounded-2xl bg-orange-600 text-white text-base font-extrabold shadow-sm hover:bg-orange-700 cursor-pointer"
          >
            Practise again
          </button>
          <button
            type="button"
            onClick={() => { setTopic('all'); setStep(3); setScreen('home'); }}
            className="w-full h-14 rounded-2xl bg-white border border-[#E2E8F0] text-[#0F172A] text-base font-extrabold hover:border-[#CBD5E1] cursor-pointer"
          >
            Choose another topic
          </button>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------------------- review
  // Batch 168: the review page for a past practice, opened from the Analytics
  // Review button. The stored session carries the question ids and the
  // student's answers; the bank supplies the question bodies. Sessions saved
  // before this feature carry no answers and say so honestly.
  if (screen === 'review' && reviewRequest) {
    const rec = reviewRequest;
    const stored: Record<string, string> = rec.answers && typeof rec.answers === 'object' ? rec.answers : {};
    // Batch 1042: the session's full question list drives the review, so the
    // questions the student never answered show too. Sessions stored before
    // this carry no list and fall back to the answered keys.
    const sessionIds: string[] = Array.isArray(rec.questionIds) && rec.questionIds.length > 0
      ? rec.questionIds.map((v) => String(v || '').trim()).filter(Boolean)
      : Object.keys(stored);
    const hasAnything = sessionIds.length > 0 || Object.keys(rec.essayAnswers || {}).length > 0;
    const byId = new Map<string, any>(questions.map((q) => [String(q.id), q]));
    const rows: Array<{ q: any; i: number; given: string; ok: boolean; missing: boolean; unanswered: boolean }> = sessionIds.map((qid, idx) => {
      const q = byId.get(qid);
      const given = stored[qid] || '';
      return q
        ? { q, i: idx, given, ok: !!given && given === q.correct, missing: false, unanswered: !given }
        : { q: null, i: idx, given, ok: false, missing: true, unanswered: !given };
    });
    const foundRows = rows.filter((r) => !r.missing);
    const missingCount = rows.length - foundRows.length;
    // Batch 1044 (user-ruled): the review reads in question order, not
    // wrong-first.
    const ordered = [...foundRows].sort((a, b) => a.i - b.i);
    const visibleRows = ordered;
    // Batch 340: passage questions in the stored review show their passage.
    const passageById = passageReviewMapOf(buildPassageSplits(foundRows.map((r) => r.q) as BankQuestion[]));
    // Batch 288: essays written in this session, stored as JSON per question
    // id with the AI marks. They show after the objective rows and never
    // count as wrong.
    const essayReviewRows = Object.entries(rec.essayAnswers || {}).map(([qid, json], idx) => {
      const q = byId.get(qid);
      let parts: Record<string, string> = {};
      try {
        const parsed = JSON.parse(String(json || '{}'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) parts = parsed;
      } catch { /* an unparsable stored answer still shows its raw text */ }
      return { q, qid, parts, marks: rec.essayMarks ? rec.essayMarks[qid] : undefined, grade: rec.essayGrades ? rec.essayGrades[qid] : undefined, max: rec.essayMaxMarks, idx };
    });
    // Batch 1044 (user-ruled): a pure essay session's top card carries the
    // total mark the AI actually awarded, not a question count.
    const essayOnly = essayReviewRows.length > 0 && Object.keys(stored).length === 0;
    const essayAwarded = essayReviewRows.reduce((sum, r) => sum + (typeof r.marks === 'number' ? r.marks : 0), 0);
    const essayMaxTotal = essayReviewRows.length * (Number(rec.essayMaxMarks) || 10);
    const essayPct = essayMaxTotal ? Math.round((essayAwarded / essayMaxTotal) * 100) : 0;
    const shownCorrect = typeof rec.correct === 'number' ? rec.correct : foundRows.filter((r) => r.ok).length;
    const shownAnswered = typeof rec.answered === 'number' ? rec.answered : rows.length;
    const pctShown = shownAnswered ? Math.round((shownCorrect / shownAnswered) * 100) : 0;
    const closeReview = () => {
      setScreen('home');
      onReviewOpened?.();
      // Batch 1042: the review's back button leads back to Analytics, not the
      // practice home.
      onExitReview?.();
      lastReviewKeyRef.current = '';
    };
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={closeReview}
            aria-label="Back to analytics"
            className="shrink-0 w-10 h-10 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center cursor-pointer hover:border-[#CBD5E1]"
          >
            <ArrowLeft className="w-5 h-5 text-[#0F172A]" />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[#0F172A] truncate">Review</p>
            <p className="text-xs text-slate-500 font-medium truncate">
              {rec.subject}{rec.topic && rec.topic !== 'All topics' ? ` · ${rec.topic}` : ''}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-2">
          {essayOnly ? (
            <>
              <p className={`text-5xl font-black tracking-tight ${
                essayMaxTotal ? (essayPct >= 70 ? 'text-emerald-600' : essayPct >= 50 ? 'text-orange-600' : 'text-red-600') : 'text-slate-400'
              }`}>{essayAwarded}</p>
              <p className="text-sm font-bold text-slate-500">marks awarded</p>
            </>
          ) : (
            <>
              <p className={`text-5xl font-black tracking-tight ${
                pctShown >= 70 ? 'text-emerald-600' : pctShown >= 50 ? 'text-orange-600' : 'text-red-600'
              }`}>{shownCorrect}</p>
              <p className="text-sm font-bold text-slate-500">{shownCorrect} of {shownAnswered} correct</p>
            </>
          )}
        </div>

        {!hasAnything ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-6 text-center">
            <p className="text-xs font-bold text-slate-500">
              Questions for this practice weren&apos;t saved, so it can&apos;t be reviewed. Your next practices will review fine.
            </p>
          </div>
        ) : (
          <>
            {missingCount > 0 ? (
              <p className="text-xs text-slate-500 font-medium px-1">
                {missingCount} question{missingCount === 1 ? '' : 's'} from this practice {missingCount === 1 ? 'is' : 'are'} no longer in the bank.
              </p>
            ) : null}
            {/* Batch 1042: the wrong-only filter is gone, user-ruled. The
                review always shows every question of the session. */}
            <div id="practice-review" className="scroll-mt-4">
              <h4 className="text-xs font-extrabold text-slate-400">Review your answers</h4>
            </div>
            <div className="space-y-2.5">
              {visibleRows.map((r) => (
                <PracticeReviewRow key={r.q.id} sq={r.q} i={r.i} given={r.given} ok={r.ok} passage={passageById.get(r.q.id)} programme={String(rec.examType || '')} />
              ))}
              {visibleRows.length === 0 && essayReviewRows.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-6 text-center">
                  <p className="text-xs font-bold text-emerald-700">Nothing wrong in this practice. Well done!</p>
                </div>
              ) : null}
            </div>
            {essayReviewRows.length > 0 ? (
              <div className="space-y-2.5">
                {essayReviewRows.map(({ q, qid, parts, marks, grade, max, idx }) => (
                  <div key={qid} className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-400">
                        #{idx + 1}{q && rowProgrammeLabel(String(q.examType || ''), String(rec.examType || '')) ? ` · ${rowProgrammeLabel(String(q.examType || ''), String(rec.examType || ''))}` : ''}{q ? ` · ${q.subject}` : ''}
                      </span>
                      <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-extrabold ${
                        typeof marks === 'number' ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'
                      }`}>
                        {typeof marks === 'number' ? `${marks}/${max || 10} marks` : 'Essay'}
                      </span>
                    </div>
                    {q ? <MathText text={String(q.text || '').split('\n')[0]} className="text-sm font-bold text-slate-900 leading-relaxed" /> : null}
                    {/* Batch 1040: with stored grades each part reads as one
                        group - the answer, then its explanation under it. */}
                    {grade && Array.isArray(grade.leaves) && grade.leaves.length > 0 ? (
                      <div className="space-y-2.5">
                        {grade.leaves.map((l, li) => l ? (
                          <div key={String(l.key) || li} className="space-y-1.5">
                            <p className="text-xs text-slate-600 font-medium whitespace-pre-wrap">
                              <span className="font-black text-slate-400 uppercase">{String(l.key)}) </span>
                              {String(parts[String(l.key)] || '').trim() || 'Not answered'}
                            </p>
                            {l.feedback ? (
                              <div className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2.5 space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Explanation</span>
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                    Number(l.got) >= Number(l.max) && Number(l.max) > 0 ? 'bg-emerald-100 text-emerald-700' : Number(l.got) <= 0 ? 'bg-rose-100 text-rose-700' : 'bg-orange-100 text-orange-700'
                                  }`}>{Number(l.got)}/{Number(l.max)} marks</span>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed font-medium whitespace-pre-wrap">{l.feedback}</p>
                              </div>
                            ) : null}
                          </div>
                        ) : null)}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {Object.entries(parts).length > 0 ? Object.entries(parts).map(([k, t]) => (
                          <p key={k} className="text-xs text-slate-600 font-medium whitespace-pre-wrap">
                            <span className="font-black text-slate-400 uppercase">{String(k)}) </span>{String(t)}
                          </p>
                        )) : <p className="text-xs text-slate-400 font-medium">Not answered</p>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              onClick={closeReview}
              className="w-full h-14 rounded-2xl bg-white border border-[#E2E8F0] text-[#0F172A] text-base font-extrabold hover:border-[#CBD5E1] cursor-pointer"
            >
              Back to analytics
            </button>
          </>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------------- home
  // Guided setup (Prompt P4a): one choice per step, back arrow, thin progress
  // bar. Student language only, main text 14px+, helpers 12px, no bank jargon.
  const examSkipped = examChoices.length <= 1;
  const stepTotal = examSkipped ? 3 : 4;
  const stepPos = examSkipped ? step - 1 : step;
  const progressPct = Math.max(8, Math.min(100, Math.round((stepPos / stepTotal) * 100)));
  const lastSetup = readLastSetup();
  const quickCard = lastSetup?.lastSubject
    ? {
        subject: lastSetup.lastSubject,
        topic: lastSetup.lastTopic && lastSetup.lastTopic !== 'all' ? lastSetup.lastTopic : 'All topics',
      }
    : null;
  const quickStart = () => {
    if (!lastSetup) return;
    if (lastSetup.examType && examChoices.includes(lastSetup.examType)) {
      const pn = programmeNameForExam(lastSetup.examType);
      if (pn) setActiveProgramme(pn);
      setPipeline(lastSetup.examType);
    }
    if (lastSetup.subject && matchedSubjects.includes(lastSetup.subject)) setSubject(lastSetup.subject);
    setTopic(lastSetup.topic || 'all');
    // Batch 960: the year and difficulty never ride back from the last
    // setup; they always open at All years and Any difficulty.
    setYear('all');
    setDifficulty('all');
    setLength(lastSetup.length === 'all' ? String(filtered.length) : (lastSetup.length || '10'));
    lengthPickedRef.current = true;
    if (lastSetup.mode === 'instant' || lastSetup.mode === 'end') setFeedbackMode(lastSetup.mode);
    setStep(4);
  };

  // Interrupted session on this device (P4c): questions must still exist in the
  // current bank for the card to appear.
  const resumeData = (() => {
    const rec = readResume();
    if (!rec || !Array.isArray(rec.questionIds) || rec.questionIds.length === 0) return null;
    const byId = new Map<string, BankQuestion>(questions.map((qq) => [qq.id, qq]));
    const qs = rec.questionIds.map((id) => byId.get(id)).filter((x): x is BankQuestion => Boolean(x));
    if (qs.length === 0) return null;
    const savedAnswers: Record<string, string> = {};
    // Batch 288: essay answers resume as JSON per question id; the letters
    // stay in the same map they were saved with.
    const savedEssays: Record<string, Record<string, string>> = {};
    Object.entries(rec.answers || {}).forEach(([k, v]) => {
      if (typeof v !== 'string') return;
      if (v.startsWith('{')) {
        try {
          const parsed = JSON.parse(v);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) savedEssays[k] = parsed;
          else savedAnswers[k] = v;
        } catch { savedAnswers[k] = v; }
      } else savedAnswers[k] = v;
    });
    return {
      essays: savedEssays,
      questions: qs,
      answers: savedAnswers,
      qIndex: Math.max(0, Math.min(Number(rec.qIndex) || 0, qs.length - 1)),
      mode: rec.mode === 'end' ? ('end' as const) : ('instant' as const),
      subject: String(rec.subject || 'all'),
      topic: String(rec.topic || 'all'),
      examType: String(rec.examType || 'jamb'),
    };
  })();
  const resumeStart = () => {
    if (!resumeData) return;
    setSession(resumeData.questions);
    setAnswers(resumeData.answers);
    setEssayAnswers(resumeData.essays);
    setEssayGrades({});
    setEssayMarking(false);
    setQIndex(resumeData.qIndex);
    setPicked(null);
    setFeedbackMode(resumeData.mode);
    setScreen('session');
  };

  const stepHeader = (title: string, sub: string, onBack: (() => void) | null) => (
    <div className="flex items-start gap-3">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back a step"
          className="shrink-0 w-11 h-11 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      ) : null}
      <div className="min-w-0 pt-0.5">
        <h3 className="text-lg font-black text-slate-900 tracking-tight">{title}</h3>
        <p className="text-sm text-slate-500 font-medium mt-0.5">{sub}</p>
      </div>
    </div>
  );

  const progressBar = (
    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
      <div className="h-full rounded-full bg-orange-600 transition-all duration-300" style={{ width: `${progressPct}%` }} />
    </div>
  );

  // Empty bank: a friendly state, no bank jargon.
  if (questions.length === 0) {
    return (
      <div className="bg-white rounded-3xl p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-orange-50 border border-orange-100 text-orange-600 flex items-center justify-center mx-auto shadow-sm">
          <BookOpen className="w-8 h-8" />
        </div>
        <h3 className="text-lg font-black text-slate-900 tracking-tight">CBT Practice</h3>
        <p className="text-sm text-slate-500 leading-relaxed font-medium max-w-xs mx-auto">
          No practice questions are available yet. Check back soon.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-2">
      {/* Step 1: choose your exam */}
      {step === 1 ? (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-4">
          {stepHeader('Practice', 'Choose your exam programme to start.', null)}
          {progressBar}
          {resumeData ? (
            <button
              type="button"
              onClick={resumeStart}
              className="w-full min-h-[60px] rounded-2xl border-2 border-[#0F172A] bg-[#0F172A] px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <span className="min-w-0">
                <span className="block text-base font-extrabold text-white">Continue where you left off</span>
                <span className="block text-xs text-slate-300 font-semibold mt-0.5 truncate">
                  {resumeData.subject === 'all' ? 'All my subjects' : resumeData.subject} · {resumeData.topic === 'all' ? 'All topics' : resumeData.topic} · question {resumeData.qIndex + 1} of {resumeData.questions.length}
                </span>
              </span>
              <ChevronRight className="w-5 h-5 text-white shrink-0" />
            </button>
          ) : null}
          {quickCard ? (
            <button
              type="button"
              onClick={quickStart}
              className="w-full min-h-[56px] rounded-2xl border-2 border-orange-600/40 bg-orange-50/60 px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:border-orange-600 transition-all cursor-pointer"
            >
              <span className="min-w-0">
                <span className="block text-base font-extrabold text-[#0F172A]">Practise again</span>
                <span className="block text-xs text-slate-500 font-semibold mt-0.5 truncate">{quickCard.subject} · {quickCard.topic}</span>
              </span>
              <ChevronRight className="w-5 h-5 text-orange-600 shrink-0" />
            </button>
          ) : null}
          <div className="space-y-2.5">
            {examChoices.map((et) => (
              <button
                key={et}
                type="button"
                onClick={() => { const pn = programmeNameForExam(et); if (pn) setActiveProgramme(pn); setPipeline(et); setTopic('all'); setStep(2); }}
                className="w-full min-h-[60px] rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-4 flex items-center justify-between text-left hover:border-orange-600 transition-all cursor-pointer"
              >
                <span className="text-base font-extrabold text-[#0F172A]">{examLabels[et] || pipelineLabel(et)}</span>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
            ))}
            {examChoices.length === 0 ? (
              <p className="text-sm text-slate-500 font-medium">No practice questions are available for your facility's exams yet. Check back soon.</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Step 2: choose a subject */}
      {step === 2 ? (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-4">
          {stepHeader('Choose a subject', 'Pick what you want to practise today.', () => setStep(1))}
          {progressBar}
          {examSkipped && pipeline !== 'all' ? (
            <p className="text-xs font-bold text-slate-400">{pipelineLabel(pipeline)}</p>
          ) : null}
          <div className="space-y-2.5">
            {subjectChoices.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => { setSubject(sub); setTopic('all'); setQKind('mcq'); setStep(3); }}
                className="w-full min-h-[60px] rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-4 flex items-center justify-between text-left hover:border-orange-600 transition-all cursor-pointer"
              >
                <span className="text-base font-extrabold text-[#0F172A]">{sub}</span>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
            ))}
            {unmatchedRegistered.map((sub) => (
              <div key={sub} className="w-full min-h-[56px] rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 px-4 py-4 flex items-center justify-between">
                <span className="text-base font-bold text-slate-400">{sub}</span>
                <span className="text-xs font-bold text-slate-400">Coming soon</span>
              </div>
            ))}
            {subjectChoices.length === 0 && unmatchedRegistered.length === 0 ? (
              <p className="text-sm text-slate-500 font-medium">No subjects to practise yet.</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Step 3: choose a topic */}
      {step === 3 ? (
        <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-4">
          {stepHeader('Choose a topic', subject === 'all' ? 'What do you want to practise?' : subject, () => setStep(2))}
          {progressBar}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={topicSearch}
              onChange={(e) => setTopicSearch(e.target.value)}
              placeholder="Search topics"
              className="w-full h-12 rounded-2xl border border-[#E2E8F0] bg-white pl-10 pr-3 text-[15px] font-semibold text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-600/30 focus:border-orange-600"
            />
          </div>
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => pickTopic('all')}
              className="w-full min-h-[56px] rounded-2xl border-2 border-orange-600 bg-orange-50/60 px-4 py-4 flex items-center justify-between text-left cursor-pointer"
            >
              <span className="text-base font-extrabold text-[#0F172A]">All topics (mixed)</span>
              <ChevronRight className="w-5 h-5 text-orange-600 shrink-0" />
            </button>
            {topicChoices
              .filter((t) => t.toLowerCase().includes(topicSearch.trim().toLowerCase()))
              .map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => pickTopic(t)}
                  className="w-full min-h-[56px] rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 py-4 flex items-center justify-between text-left hover:border-orange-600 transition-all cursor-pointer"
                >
                  <span className="text-base font-extrabold text-[#0F172A]">{t}</span>
                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </button>
              ))}
            {topicChoices.length === 0 ? (
              <p className="text-sm text-slate-500 font-medium">No topics here yet. Try another subject.</p>
            ) : topicSearch.trim() && topicChoices.every((t) => !t.toLowerCase().includes(topicSearch.trim().toLowerCase())) ? (
              <p className="text-sm text-slate-500 font-medium">No topic matches that search. Try All topics instead.</p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Step 4: ready */}
      {step === 4 ? (
        <>
          <div className="bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm space-y-4">
            {stepHeader('Ready to practise', 'Two quick choices and you are off.', () => setStep(3))}
            {progressBar}
            <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
              <p className="text-base font-extrabold text-[#0F172A]">
                {subject === 'all' ? 'All my subjects' : subject} · {topic === 'all' ? 'All topics' : topic} · {pipelineLabel(pipeline)}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-extrabold text-[#0F172A]">How many questions?</p>
              <div className="flex flex-wrap gap-2 items-start">
                {['10', '20', '40'].map((v) => {
                  const disabled = filtered.length < Number(v) || (passageStep > 0 && Number(v) % passageStep !== 0);
                  return (
                    <button
                      key={v}
                      type="button"
                      disabled={disabled}
                      onClick={() => { lengthPickedRef.current = true; setLength(v); }}
                      className={`h-11 px-4 rounded-full text-sm font-extrabold border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        length === v ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] border-[#0F172A]' : 'bg-white text-[#475569] border-[#E2E8F0] hover:border-[#CBD5E1]'
                      }`}
                    >
                      {v}
                    </button>
                  );
                })}
                {/* Batch 168: sits beside the chips on the same row; keeps
                    the wrap as the fallback on very narrow screens. */}
                <div className="w-[150px] shrink-0">
                  <ModernSelect
                    value={['10', '20', '40'].includes(length) ? '' : length}
                    onChange={(v) => { lengthPickedRef.current = true; setLength(String(v)); }}
                    options={lengthDropdownOptions.map((n) => ({ value: String(n), label: String(n) }))}
                    placeholder="More questions"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-extrabold text-[#0F172A]">How do you want to practise?</p>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setFeedbackMode('instant')}
                  className={`w-full min-h-[64px] rounded-2xl border-2 p-3.5 text-left transition-all cursor-pointer ${
                    feedbackMode === 'instant' ? 'bg-orange-50/60 border-orange-600' : 'bg-white border-[#E2E8F0] hover:border-[#CBD5E1]'
                  }`}
                >
                  <span className="block text-base font-extrabold text-[#0F172A]">Learn</span>
                  <span className="block text-xs text-slate-500 font-semibold mt-0.5">See the answer after each question</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackMode('end')}
                  className={`w-full min-h-[64px] rounded-2xl border-2 p-3.5 text-left transition-all cursor-pointer ${
                    feedbackMode === 'end' ? 'bg-orange-50/60 border-orange-600' : 'bg-white border-[#E2E8F0] hover:border-[#CBD5E1]'
                  }`}
                >
                  <span className="block text-base font-extrabold text-[#0F172A]">Test</span>
                  <span className="block text-xs text-slate-500 font-semibold mt-0.5">See all answers at the end</span>
                </button>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="text-sm font-bold text-orange-700 underline underline-offset-2 cursor-pointer"
              >
                {showMore ? 'Hide more options' : 'More options'}
              </button>
              {showMore ? (
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div>
                    <span className="block text-xs font-bold text-slate-500 mb-1.5">Year</span>
                    <ModernSelect
                      value={year}
                      onChange={(v) => setYear(String(v))}
                      options={yearOptions}
                      placeholder="All years"
                    />
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-slate-500 mb-1.5">Difficulty</span>
                    <ModernSelect
                      value={difficulty}
                      onChange={(v) => setDifficulty(String(v))}
                      options={difficultyOptions}
                      placeholder="Any difficulty"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="sticky bottom-3 z-10">
            <div className="bg-white/95 backdrop-blur rounded-2xl border border-slate-200/90 shadow-lg p-3">
              {filtered.length === 0 ? (
                <div className="text-center space-y-2.5 py-1">
                  <p className="text-sm text-slate-500 font-medium px-2">No questions match these choices yet. Try All topics or any year.</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTopic('all')}
                      className="flex-1 h-11 rounded-xl bg-slate-100 text-sm font-extrabold text-[#0F172A] cursor-pointer"
                    >
                      Use All topics
                    </button>
                    <button
                      type="button"
                      onClick={() => setYear('all')}
                      className="flex-1 h-11 rounded-xl bg-slate-100 text-sm font-extrabold text-[#0F172A] cursor-pointer"
                    >
                      Use any year
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={startSession}
                  className="w-full h-14 rounded-2xl bg-orange-600 text-white text-base font-extrabold shadow-sm hover:bg-orange-700 cursor-pointer"
                >
                  Start practice
                </button>
              )}
            </div>
          </div>
        </>
      ) : null}
      {/* Batch 1033: the MCQ/Essay pop-up. Opens on a topic tap when both
          kinds exist for that topic; the pick sets the kind and carries the
          topic straight into the ready step. Backdrop tap or Cancel closes. */}
      {kindPick !== null ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-4" onClick={() => setKindPick(null)}>
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 border border-slate-200/90 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="space-y-1 text-center">
              <h3 className="text-lg font-black text-slate-900 tracking-tight">MCQ or Essay?</h3>
              <p className="text-xs text-slate-500 font-medium">
                How do you want to practise {kindPick === 'all' ? 'all topics' : kindPick}?
              </p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => chooseKind('mcq')}
                className="w-full min-h-[56px] rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 flex items-center justify-between text-left hover:border-orange-600 transition-all cursor-pointer"
              >
                <span className="text-base font-extrabold text-[#0F172A]">MCQ</span>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => chooseKind('essay')}
                className="w-full min-h-[56px] rounded-2xl border-2 border-[#E2E8F0] bg-white px-4 flex items-center justify-between text-left hover:border-orange-600 transition-all cursor-pointer"
              >
                <span className="text-base font-extrabold text-[#0F172A]">Essay</span>
                <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setKindPick(null)}
              className="w-full h-10 rounded-2xl bg-slate-100 text-sm font-extrabold text-[#0F172A] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

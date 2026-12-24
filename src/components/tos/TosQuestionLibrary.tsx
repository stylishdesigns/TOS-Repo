import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Batch 1057: bank maths renders as maths everywhere it shows, not as raw LaTeX.
import { MathText } from '../student-portal/tabs/MathText';
import { Loader2, Search, X, ChevronRight, Check, Pencil, Trash2 } from 'lucide-react';
import { api, Json, Card, inputCls, btnPrimary, btnGhost, fmtDate } from './tosShared';
import { BANK_YEARS } from '../../data/seniorSubjects';
import { collapseWaecNecoChips } from '../../lib/examRegistryClient';
import { parseBankPaste } from '../../utils/questionParsing';

/**
 * New question bank library (Prompt L, piece L3).
 *
 * Built on the paged L2 backend: 50 rows per page, one read per page, tree
 * counts from the counter documents, search across the whole stream with a
 * 400 ms debounce, and a quick-edit panel. No screen here reads the whole
 * collection; the old full-scan Authoring screen stays untouched.
 *
 * Status tabs mirror the counters. The tree scope is one branch at a time
 * (subject, topic or year) and search runs across the whole stream, so
 * typing a search clears the tree scope exactly as the server requires.
 */

const STATUS_TABS: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'draft', label: 'Drafts' },
  { id: 'published', label: 'Published' },
  { id: 'changed', label: 'Changed' },
  { id: 'removed', label: 'Removed' },
];

const DIFF_LABELS: Record<string, string> = { easy: 'Easy', hard: 'Hard' };

// BATCH 128: exam keys are the registry's normalised exam names, the same
// keys the bank tab persists, so both halves of Question Bank follow one
// programme on this device.
const examKeyOf = (raw: unknown): string =>
  String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

// BATCH 1058: the topic screen's programme chips match the way the student's
// own list matches: only the legacy combined WAEC/NECO tag bridges both
// exams, a specific tag serves only its own exam.
const examCandidateKeysOf = (key: string): string[] => {
  const k = examKeyOf(key);
  if (k === 'waec_neco') return ['waec', 'neco', 'waec_neco'];
  return [k];
};
const examCovers = (chipKey: string, topicByExam: unknown): boolean => {
  if (!chipKey) return true;
  const chipKeys = examCandidateKeysOf(chipKey);
  return Object.keys((topicByExam || {}) as Record<string, unknown>).some((k) =>
    examCandidateKeysOf(k).some((tk) => chipKeys.includes(tk)));
};

const qTypeLabel = (t: string): string =>
  t === 'mcq' ? 'MCQ only' : t === 'theory' ? 'Essay only' : 'MCQ + essay';

type Scope = { type: 'subject' | 'topic' | 'year'; key: string; label: string; subjectKey?: string; subjectLabel?: string } | null;

export const QuestionLibraryTab: React.FC<{ refreshKey: number; kind?: 'practice' | 'mock'; onKindChange?: (k: 'practice' | 'mock') => void }> = ({ refreshKey, kind: kindProp, onKindChange }) => {
  // U1: the stream is chosen once in the shared Question Bank header; the
  // prop wins when the shell passes it, and the remembered local state only
  // serves the rare case where no shell is above this screen.
  const [kindState, setKindState] = useState<'practice' | 'mock'>(() => {
    try { return localStorage.getItem('TOS_qb_stream') === 'mock' ? 'mock' : 'practice'; } catch { return 'practice'; }
  });
  const kind = kindProp ?? kindState;
  const setKind = (k: 'practice' | 'mock') => {
    setKindState(k);
    try { localStorage.setItem('TOS_qb_stream', k); } catch { /* storage unavailable */ }
    onKindChange?.(k);
  };
  // BATCH 128: the exam programme pick, shared with the bank tab via the
  // same remembered key. Nothing in the library opens until it is set.
  const [exams, setExams] = useState<{ id: string; name: string; questionType: string }[]>([]);
  const [examPick, setExamPick] = useState<string>(() => {
    try { return localStorage.getItem('TOS_qb_exam') || ''; } catch { return ''; }
  });
  const pickExam = (key: string) => {
    setExamPick(key);
    try { localStorage.setItem('TOS_qb_exam', key); } catch { /* storage unavailable */ }
  };

  const [tree, setTree] = useState<Json | null>(null);
  const [tab, setTab] = useState('all');
  const [scope, setScope] = useState<Scope>(null);
  const [difficulty, setDifficulty] = useState('');
  const [sort, setSort] = useState('updated');
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');

  const [items, setItems] = useState<any[]>([]);
  const [tabs, setTabs] = useState<Json>({});
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const listReq = useRef(0);
  const [loadingMore, setLoadingMore] = useState(false);

  // U2 subject shelf: the shelf replaces the old Browse panel. activeSubject
  // opens the subject screen (topics, years, breadcrumbs), built entirely from
  // the tree counts already in memory, so opening it costs no extra reads.
  const [activeSubject, setActiveSubject] = useState<string | null>(null);
  // BATCH 1058: the programme chip picked inside the topic screen; '' = all.
  const [topicExamPick, setTopicExamPick] = useState<string>('');
  const [openTopicsInScreen, setOpenTopicsInScreen] = useState<Set<string>>(new Set());
  const [listOpen, setListOpen] = useState(false); // kept: the imports tab still toggles it

  const [editor, setEditor] = useState<Json | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Bulk actions (L4): select, bulk remove, empty removed, manage topics.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkMsg, setBulkMsg] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkRemove, setConfirmBulkRemove] = useState(false);
  const [bulkUse, setBulkUse] = useState('');
  const [emptyPreview, setEmptyPreview] = useState<Json | null>(null);
  const [emptyTyped, setEmptyTyped] = useState('');
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [topicSubject, setTopicSubject] = useState('');
  const [topicFrom, setTopicFrom] = useState('');
  const [topicMode, setTopicMode] = useState<'rename' | 'merge'>('rename');
  const [topicNewName, setTopicNewName] = useState('');
  const [topicInto, setTopicInto] = useState('');
  const [topicPreview, setTopicPreview] = useState<Json | null>(null);
  const [topicMsg, setTopicMsg] = useState('');
  // Batch 275: the MCQ/essay split in the topic view, plus the add-essay form.
  const [essayView, setEssayView] = useState<'mcq' | 'essay'>('mcq');
  const [essayAddOpen, setEssayAddOpen] = useState(false);
  const [essayAddBusy, setEssayAddBusy] = useState(false);
  const [essayAddMsg, setEssayAddMsg] = useState('');
  const [essayForm, setEssayForm] = useState<{ subject: string; topic: string; text: string; markingGuide: string; marks: string; difficulty: string; use: string }>({ subject: '', topic: '', text: '', markingGuide: '', marks: '10', difficulty: 'easy', use: 'both' });

  // Imports register (L5)
  const [imports, setImports] = useState<Json[] | null>(null);
  const [importsCursor, setImportsCursor] = useState<string | null>(null);
  const [importsHasMore, setImportsHasMore] = useState(false);
  const [importsLoading, setImportsLoading] = useState(false);
  const [importsMsg, setImportsMsg] = useState('');
  const [batchFilter, setBatchFilter] = useState<string | null>(null);
  const [undoPreview, setUndoPreview] = useState<Json | null>(null);

  // One-time setup + counter repair (U1): the banner carries the same
  // preview-then-confirm buttons the Import & edit screen has, so the steps
  // can be run from right here. While the banner is up the screens hide the
  // numbers instead of showing zeros and partial counts.
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupMsg, setSetupMsg] = useState('');
  const [setupPreview, setSetupPreview] = useState<Json | null>(null);
  // Batch 331: the answer-spread repair and the legacy-subject purge live on
  // the Library screen. Dry run first, confirm-gated real run second.
  const [fixSubjects, setFixSubjects] = useState('');
  const [purgeSubject, setPurgeSubject] = useState('');
  const [fixBusy, setFixBusy] = useState<'' | 'shuffle' | 'purge'>('');
  const [fixMsg, setFixMsg] = useState('');
  const [setupStage, setSetupStage] = useState<'backfill' | 'recount' | null>(null);
  const setupNeeded = Boolean(tree?.setupNeeded || tree?.repairNeeded);
  const countsHidden = setupNeeded;

  // Debounced search: 400 ms after the last keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 400);
    return () => clearTimeout(t);
  }, [q]);

  // Search covers the whole stream, so it and the tree scope never mix.
  useEffect(() => {
    if (qDebounced.length >= 2 && scope) setScope(null);
    if (qDebounced.length >= 2 && activeSubject) setActiveSubject(null);
  }, [qDebounced]); // eslint-disable-line react-hooks/exhaustive-deps

  // A stream switch from the shared header clears the tree scope, exactly as
  // the old in-tab toggle did.
  useEffect(() => { setScope(null); setActiveSubject(null); setTopicExamPick(''); setDifficulty(''); setEssayView('mcq'); if (sort === 'year') setSort('updated'); }, [kind, examPick]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadTree = useCallback(async () => {
    const examQ = examPick ? `&exam=${encodeURIComponent(examPick)}` : '';
    try { setTree(await api(`/api/tos/questionbank/tree?kind=${kind}${examQ}`)); } catch { setTree(null); }
  }, [kind, examPick]);

  const loadExams = useCallback(async () => {
    try {
      const r = await api('/api/tos/exam-types') as any;
      setExams(((r.exams || []) as any[]).map((e: any) => ({ id: String(e.id), name: String(e.name), questionType: String(e.questionType || 'both') })));
    } catch { /* the gate lists nothing until the registry answers */ }
  }, []);
  useEffect(() => { loadExams(); }, [loadExams, refreshKey]);

  const loadList = useCallback(async (mode: 'replace' | 'more') => {
    if (tab === 'imports') return;
    const seq = ++listReq.current;
    if (mode === 'replace') setLoading(true); else setLoadingMore(true);
    if (mode === 'replace') setListError('');
    try {
      const p = new URLSearchParams({ kind, status: tab, sort, limit: '50' });
      // BATCH 128: the picked exam programme scopes every page and search.
      if (examPick) p.set('exam', examPick);
      if (batchFilter) p.set('batchId', batchFilter);
      else if (scope) p.set(scope.type === 'subject' ? 'subject' : scope.type === 'topic' ? 'topic' : 'year', scope.key);
      if (difficulty) p.set('difficulty', difficulty);
      if (qDebounced.length >= 2) p.set('q', qDebounced);
      if (mode === 'more' && nextCursor) p.set('cursor', nextCursor);
      const r = await api(`/api/tos/questionbank/list?${p.toString()}`);
      if (seq !== listReq.current) return;
      setItems((prev) => (mode === 'more' ? [...prev, ...(r.items || [])] : r.items || []));
      setTabs(r.tabs || {});
      setHasMore(Boolean(r.hasMore));
      setNextCursor(r.nextCursor || null);
      setTree((prev) => (prev ? { ...prev, setupNeeded: r.setupNeeded, repairNeeded: r.repairNeeded } : prev));
    } catch (e: any) {
      if (seq === listReq.current) setListError(e.message || 'Failed to load questions.');
    }
    if (seq === listReq.current) {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [kind, tab, scope, difficulty, qDebounced, sort, nextCursor, batchFilter, examPick]);

  useEffect(() => { loadTree(); }, [loadTree, refreshKey]);
  useEffect(() => { loadList('replace'); }, [loadList, refreshKey]); // loadList changes with filters

  const openSetupPreview = async (stage: 'backfill' | 'recount') => {
    setSetupBusy(true); setSetupMsg('');
    try {
      setSetupPreview(await api(`/api/tos/questionbank/${stage === 'backfill' ? 'backfill-preview' : 'recount-preview'}?kind=${kind}`));
      setSetupStage(stage);
    } catch (e: any) { setSetupMsg(e.message); }
    setSetupBusy(false);
  };

  const runSetupStage = async (stage: 'backfill' | 'recount') => {
    setSetupBusy(true); setSetupMsg('');
    try {
      if (stage === 'backfill') {
        let cursor: string | null = null;
        let updated = 0;
        for (;;) {
          const r: Json = await api('/api/tos/questionbank/backfill', { method: 'POST', body: { confirm: 'BACKFILL', kind, cursor, maxDocs: 400 } });
          updated += Number(r.updated) || 0;
          setSetupMsg(`Backfill running: ${updated} questions keyed so far...`);
          if (r.done) break;
          cursor = r.nextCursor || null;
          if (!cursor) break;
        }
        setSetupMsg(`Backfill done: ${updated} questions now carry search keys. Next step: Recount.`);
      } else {
        const r: Json = await api('/api/tos/questionbank/recount', { method: 'POST', body: { confirm: 'RECOUNT', kind } });
        setSetupMsg(`Recount done: ${r.total} live questions counted across ${r.subjects} subjects.`);
      }
      setSetupPreview(null); setSetupStage(null);
      await loadTree();
      await loadList('replace');
    } catch (e: any) { setSetupMsg(e.message); }
    setSetupBusy(false);
  };

  const summariseSubjectRows = (rows: Json[]): string =>
    (rows || []).map((r) => {
      const before = (r.before || {}) as Json;
      const after = (r.after || {}) as Json;
      const n = (v: unknown) => Number(v) || 0;
      const extra = (n(r.skippedSelfRef) || n(r.skippedShape))
        ? ` (left alone: ${n(r.skippedSelfRef)} self-referencing, ${n(r.skippedShape)} unusable)`
        : '';
      return `${String(r.subject)}: ${n(r.total)} questions, answers A${n(before.A)}/B${n(before.B)}/C${n(before.C)}/D${n(before.D)} -> A${n(after.A)}/B${n(after.B)}/C${n(after.C)}/D${n(after.D)}${extra}`;
    }).join('\n');

  const runShuffle = async (dryRun: boolean) => {
    setFixBusy('shuffle'); setFixMsg('');
    try {
      const subjects = fixSubjects.split(',').map((s) => s.trim()).filter(Boolean);
      const r: Json = await api('/api/tos/questionbank/shuffle-options', {
        method: 'POST',
        body: { kind, subjects, dryRun, ...(dryRun ? {} : { confirm: 'SHUFFLE-OPTIONS' }) },
      });
      setFixMsg(`${dryRun ? 'Dry run: nothing written.' : 'Done: shuffled.'} ${Number(r.planned) || 0} questions ${dryRun ? 'would change' : 'changed'}.\n${summariseSubjectRows((r.subjects || []) as Json[])}`);
      if (!dryRun) { await loadTree(); await loadList('replace'); }
    } catch (e: any) { setFixMsg(e.message); }
    setFixBusy('');
  };

  const runPurge = async (dryRun: boolean) => {
    setFixBusy('purge'); setFixMsg('');
    try {
      const subject = purgeSubject.trim();
      const r: Json = await api('/api/tos/questionbank/purge-subject', {
        method: 'POST',
        body: { kind, subject, dryRun, ...(dryRun ? {} : { confirm: 'PURGE-SUBJECT' }) },
      });
      const st = (r.byStatus || {}) as Json;
      setFixMsg(`${dryRun ? 'Dry run: nothing written.' : 'Done: retired.'} ${Number(r.found) || 0} questions under "${subject}" ${dryRun ? 'would move to the removed bin' : 'moved to the removed bin'} (drafts ${Number(st.draft) || 0}, published ${Number(st.published) || 0}).`);
      if (!dryRun) { await loadTree(); await loadList('replace'); }
    } catch (e: any) { setFixMsg(e.message); }
    setFixBusy('');
  };

  const openEditor = async (id: string) => {
    setEditorLoading(true); setEditorError(''); setConfirmRemove(false);
    try { setEditor(await api(`/api/tos/questionbank/item/${id}`)); }
    catch (e: any) { setEditorError(e.message); }
    setEditorLoading(false);
  };

  const saveEditor = async () => {
    if (!editor?.item) return;
    setSaving(true); setEditorError('');
    try {
      const it = editor.item;
      await api(`/api/tos/questionbank/questions/${it.id}`, {
        method: 'POST',
        body: {
          kind: it.kind, examType: it.examType, subject: it.subject, klass: it.klass,
          topic: it.topic,
          // Mock questions carry no year and no difficulty; the server enforces it.
          year: kind === 'mock' ? null : (it.year || ''), difficulty: kind === 'mock' ? null : it.difficulty,
          text: it.text, options: (it.options || []).map((o: any) => ({ key: o.key, text: o.text })),
          correct: it.correct, explanation: it.explanation, imageLink: it.imageLink || '',
          use: it.use || 'both',
          type: String(it.type || 'mcq'), markingGuide: String(it.markingGuide || ''), marks: it.marks ?? null,
        },
      });
      setEditor(null);
      loadList('replace');
      loadTree();
    } catch (e: any) { setEditorError(e.message || 'Failed to save.'); }
    setSaving(false);
  };

  const removeQuestion = async () => {
    if (!editor?.item) return;
    setSaving(true); setEditorError('');
    try {
      await api(`/api/tos/questionbank/questions/${editor.item.id}`, { method: 'DELETE' });
      setEditor(null);
      loadList('replace');
      loadTree();
    } catch (e: any) { setEditorError(e.message || 'Failed to remove.'); }
    setSaving(false);
  };

  const openEssayAdd = (subjectLabel: string, topicLabel: string) => {
    setEssayForm({ subject: subjectLabel, topic: topicLabel, text: '', markingGuide: '', marks: '10', difficulty: 'easy', use: 'both' });
    setEssayAddMsg('');
    setEssayAddOpen(true);
  };

  const saveNewEssay = async () => {
    if (!essayForm.text.trim()) { setEssayAddMsg('Write the essay question first.'); return; }
    if (!essayForm.markingGuide.trim()) { setEssayAddMsg('Add the marking guide: what a complete answer covers.'); return; }
    const m = Number(essayForm.marks);
    if (!Number.isInteger(m) || m < 1 || m > 100) { setEssayAddMsg('Marks must be a whole number between 1 and 100.'); return; }
    setEssayAddBusy(true); setEssayAddMsg('');
    try {
      await api('/api/tos/questionbank/questions', {
        method: 'POST',
        body: {
          // Batch 408: the essay form writes into the shelf it is open in,
          // so the mock bank can hold its own essay questions.
          kind, type: 'essay', examType: examPick,
          subject: essayForm.subject, klass: '', topic: essayForm.topic,
          year: null, difficulty: kind === 'mock' ? '' : essayForm.difficulty,
          text: essayForm.text, options: [], correct: '', explanation: '',
          markingGuide: essayForm.markingGuide, marks: m,
          use: essayForm.use,
        },
      });
      setEssayAddOpen(false);
      fetchTopicQuestions();
      loadTree();
      loadList('replace');
    } catch (e: any) { setEssayAddMsg(e.message || 'Failed to save.'); }
    setEssayAddBusy(false);
  };

  // ---- Bulk actions -------------------------------------------------------

  const bulkStats = useMemo(() => {
    const stats = { drafts: 0, published: 0, other: 0 };
    items.forEach((it) => {
      if (!selected.has(it.id)) return;
      if (it.status === 'draft') stats.drafts += 1;
      else if (it.status === 'published') stats.published += 1;
      else stats.other += 1;
    });
    return stats;
  }, [items, selected]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const runBulkRemove = async () => {
    setBulkBusy(true); setBulkMsg('');
    try {
      const r: Json = await api('/api/tos/questionbank/bulk-remove', {
        method: 'POST',
        body: { confirm: 'BULK-REMOVE', kind, ids: Array.from(selected) },
      });
      setBulkMsg(`Moved ${r.softRemoved} to the trash.${r.skipped ? ` Skipped ${r.skipped}.` : ''}`);
      setConfirmBulkRemove(false);
      setSelected(new Set());
      setSelectMode(false);
      loadList('replace');
      loadTree();
    } catch (e: any) { setBulkMsg(e.message); }
    setBulkBusy(false);
  };

  // Batch 235: flip where a selection may serve from the Library bulk bar.
  const runBulkUse = async () => {
    if (!bulkUse) return;
    setBulkBusy(true); setBulkMsg('');
    try {
      const r: Json = await api('/api/tos/questionbank/bulk-use', {
        method: 'POST',
        body: { kind, ids: Array.from(selected), use: bulkUse },
      });
      setBulkMsg(`Use updated on ${r.changed} questions.${r.skipped ? ` Skipped ${r.skipped}.` : ''}`);
      setSelected(new Set());
      loadList('replace');
    } catch (e: any) { setBulkMsg(e.message); }
    setBulkBusy(false);
  };

  const openEmptyPreview = async () => {
    setBulkBusy(true); setBulkMsg(''); setEmptyTyped('');
    try { setEmptyPreview(await api(`/api/tos/questionbank/empty-removed-preview?kind=${kind}`)); }
    catch (e: any) { setBulkMsg(e.message); }
    setBulkBusy(false);
  };

  const runEmpty = async () => {
    setBulkBusy(true); setBulkMsg('');
    try {
      let deleted = 0;
      for (;;) {
        const r: Json = await api('/api/tos/questionbank/empty-removed', {
          method: 'POST',
          body: { confirm: emptyTyped.trim(), kind },
        });
        deleted += Number(r.deleted) || 0;
        setBulkMsg(`Emptying: ${deleted} deleted so far...`);
        if (r.done) break;
      }
      setBulkMsg(`Removed bin emptied: ${deleted} permanently deleted.`);
      setEmptyPreview(null);
      setEmptyTyped('');
      loadList('replace');
      loadTree();
    } catch (e: any) { setBulkMsg(e.message); }
    setBulkBusy(false);
  };

  const openTopics = () => {
    setTopicsOpen(true);
    setTopicMsg('');
    setTopicPreview(null);
    setTopicNewName('');
    setTopicInto('');
    setTopicFrom('');
    setTopicSubject((tree?.subjects || [])[0]?.key || '');
  };

  const runTopicPreview = async () => {
    setBulkBusy(true); setTopicMsg(''); setTopicPreview(null);
    try {
      const p = new URLSearchParams({ kind, subjectKey: topicSubject, topicKey: topicFrom, mode: topicMode });
      if (topicMode === 'rename') p.set('toTopic', topicNewName); else p.set('intoTopicKey', topicInto);
      setTopicPreview(await api(`/api/tos/questionbank/topic-preview?${p.toString()}`));
    } catch (e: any) { setTopicMsg(e.message); }
    setBulkBusy(false);
  };

  const runTopicChange = async () => {
    setBulkBusy(true); setTopicMsg('');
    try {
      let updated = 0;
      for (;;) {
        const r: Json = await api('/api/tos/questionbank/topic-change', {
          method: 'POST',
          body: {
            confirm: topicMode === 'rename' ? 'TOPIC-RENAME' : 'TOPIC-MERGE',
            kind, subjectKey: topicSubject, topicKey: topicFrom, mode: topicMode,
            toTopic: topicNewName, intoTopicKey: topicInto,
          },
        });
        updated += Number(r.updated) || 0;
        setTopicMsg(`Working: ${updated} questions moved so far...`);
        if (r.done) break;
      }
      setTopicPreview(null);
      setTopicsOpen(false);
      setBulkMsg(`Done: ${updated} questions updated.`);
      loadList('replace');
      loadTree();
    } catch (e: any) { setTopicMsg(e.message); }
    setBulkBusy(false);
  };

  // ---- Imports register + undo --------------------------------------------

  const loadImports = useCallback(async (mode: 'replace' | 'more') => {
    setImportsLoading(true);
    try {
      const p = new URLSearchParams({ limit: '20' });
      if (mode === 'more' && importsCursor) p.set('cursor', importsCursor);
      const r: Json = await api(`/api/tos/questionbank/imports?${p.toString()}`);
      setImports((prev) => (mode === 'more' ? [...(prev || []), ...(r.items || [])] : r.items || []));
      setImportsCursor(r.nextCursor || null);
      setImportsHasMore(Boolean(r.hasMore));
    } catch (e: any) { setImportsMsg(e.message); }
    setImportsLoading(false);
  }, [importsCursor]);

  useEffect(() => { if (tab === 'imports') loadImports('replace'); }, [tab, loadImports]); // fresh list on each visit

  const openUndoPreview = async (batchId: string) => {
    setBulkBusy(true); setBulkMsg('');
    try { setUndoPreview(await api(`/api/tos/questionbank/undo-batch-preview?batchId=${encodeURIComponent(batchId)}`)); }
    catch (e: any) { setBulkMsg(e.message); }
    setBulkBusy(false);
  };

  const runUndo = async () => {
    setBulkBusy(true); setBulkMsg('');
    try {
      let deleted = 0;
      for (;;) {
        const r: Json = await api('/api/tos/questionbank/undo-batch', {
          method: 'POST',
          body: { confirm: 'UNDO-IMPORT', batchId: undoPreview?.batch?.batchId },
        });
        deleted += Number(r.deleted) || 0;
        setBulkMsg(`Undoing: ${deleted} drafts deleted so far...`);
        if (r.done) break;
      }
      setBulkMsg(`Batch undone: ${deleted} drafts deleted.`);
      setUndoPreview(null);
      setImports(null);
      await loadImports('replace');
      loadList('replace');
    } catch (e: any) { setBulkMsg(e.message); }
    setBulkBusy(false);
  };

  const setEditorField = (field: string, value: any) => {
    setEditor((prev) => (prev ? { ...prev, item: { ...prev.item, [field]: value } } : prev));
  };

  // U2 shelf helpers: no fetches here, everything reads the tree in memory.
  const openSubjectScreen = (sKey: string) => {
    setActiveSubject(sKey);
    setOpenTopicsInScreen(new Set());
    setTopicExamPick('');
  };

  const pickFromScreen = (type: 'subject' | 'topic' | 'year', key: string, label: string, subjectKey?: string, subjectLabel?: string) => {
    setActiveSubject(null);
    pickScope(type, key, label, subjectKey, subjectLabel);
  };

  // ---- Subject drawer + topic preview + mass actions ------------------------
  // Clicking a subject opens a right-side drawer listing every topic; clicking
  // a topic opens a full preview of its questions with answers and
  // explanations, and the two mass actions (edit all together, delete all).
  const [topicModal, setTopicModal] = useState<{ sKey: string; sLabel: string; tKey: string; tLabel: string; total: number } | null>(null);
  const [topicQuestions, setTopicQuestions] = useState<any[] | null>(null);
  // Batch 279: AI essay seeding. The bulk bar seeds every WAEC/NECO topic
  // that has no essays yet; the topic view seeds the one open topic.
  const [seedState, setSeedState] = useState<'idle' | 'running' | 'done'>('idle');
  const [seedTotal, setSeedTotal] = useState(0);
  const [seedDone, setSeedDone] = useState(0);
  const [seedCurrent, setSeedCurrent] = useState('');
  const [seedMsg, setSeedMsg] = useState('');
  // Batch 977: the bulk bar seeds essays or MCQs; the confirm panel and the
  // loop read the mode.
  const [seedMode, setSeedMode] = useState<'essay' | 'mcq'>('essay');
  const [topicMcqSeeding, setTopicMcqSeeding] = useState(false);
  const [topicMcqSeedMsg, setTopicMcqSeedMsg] = useState('');
  const [seedConfirm, setSeedConfirm] = useState(false);
  const seedCancelRef = useRef(false);
  const [topicSeeding, setTopicSeeding] = useState(false);
  const [topicSeedMsg, setTopicSeedMsg] = useState('');
  const [topicQState, setTopicQState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [topicQError, setTopicQError] = useState('');
  const [topicQCapped, setTopicQCapped] = useState(false);
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [bulkEditText, setBulkEditText] = useState('');
  const [bulkParseInfo, setBulkParseInfo] = useState<{ parsed: number; essay: number; empty: number } | null>(null);
  const [bulkEditBusy, setBulkEditBusy] = useState(false);
  const [bulkEditMsg, setBulkEditMsg] = useState('');
  const [confirmTopicDelete, setConfirmTopicDelete] = useState(false);
  const [topicDeleteBusy, setTopicDeleteBusy] = useState(false);
  const [topicDeleteMsg, setTopicDeleteMsg] = useState('');

  const openTopicPreview = (t: any) => {
    const subject = screenSubject;
    if (!subject) return;
    setTopicModal({ sKey: subject.key, sLabel: subject.label, tKey: t.key, tLabel: t.label, total: Number(t.total) || 0 });
    setTopicQuestions(null);
    setTopicQState('loading');
    setTopicQError('');
    setBulkEditMode(false);
    setBulkEditText('');
    setBulkParseInfo(null);
    setBulkEditMsg('');
    setConfirmTopicDelete(false);
    setTopicDeleteMsg('');
  };

  const closeTopicPreview = () => {
    if (bulkEditBusy || topicDeleteBusy) return;
    setTopicModal(null);
    setTopicQuestions(null);
    setBulkEditMode(false);
    setBulkParseInfo(null);
  };

  const formatQuestionsForEdit = (items: any[]) => {
    const blocks: string[] = [];
    items.forEach((q: any, i: number) => {
      const lines: string[] = [`${i + 1}. ${String(q.text || '')}`];
      (q.options || []).forEach((o: any) => lines.push(`${o.key}: ${String(o.text || '')}`));
      lines.push(`Answer: ${String(q.correct || '')}`);
      if (kind !== 'mock' && q.year != null) lines.push(`Year: ${q.year}`);
      if (String(q.explanation || '')) lines.push(`Explanation: ${String(q.explanation)}`);
      blocks.push(lines.join('\n'));
    });
    return blocks.join('\n\n') + '\n';
  };

  const fetchTopicQuestions = useCallback(async () => {
    if (!topicModal) return;
    try {
      setTopicQState('loading');
      setTopicQError('');
      const r = await api(`/api/tos/questionbank/topic-questions?kind=${kind}&subjectKey=${encodeURIComponent(topicModal.sKey)}&topicKey=${encodeURIComponent(topicModal.tKey)}`) as any;
      const qs = Array.isArray(r?.questions) ? r.questions : [];
      setTopicQuestions(qs);
      setTopicQCapped(Boolean(r?.capped));
      setTopicModal((prev) => (prev ? { ...prev, total: Number(r?.total) || qs.length } : prev));
      setTopicQState('ready');
    } catch (e: any) {
      setTopicQState('error');
      setTopicQError(String(e?.message || 'Could not load the questions.'));
    }
  }, [topicModal, kind]);

  useEffect(() => { if (topicModal) fetchTopicQuestions(); }, [topicModal?.sKey, topicModal?.tKey]);

  const startBulkEdit = () => {
    if (!topicQuestions) return;
    setBulkEditText(formatQuestionsForEdit(topicQuestions));
    setBulkParseInfo(null);
    setBulkEditMsg('');
    setBulkEditMode(true);
  };

  const parseBulkEdit = () => {
    try {
      const r = parseBankPaste(bulkEditText);
      setBulkParseInfo({ parsed: r.questions.length, essay: r.skippedEssay, empty: r.skippedEmpty });
      setBulkEditMsg('');
    } catch {
      setBulkParseInfo(null);
      setBulkEditMsg('That paste did not parse. Check the format and try again.');
    }
  };

  const applyBulkEdit = async () => {
    if (!topicModal || !topicQuestions || !bulkParseInfo) return;
    if (bulkParseInfo.parsed !== topicQuestions.length) {
      setBulkEditMsg(`The topic holds ${topicQuestions.length} questions but the box parsed ${bulkParseInfo.parsed}. Keep the numbered blocks 1 to ${topicQuestions.length}.`);
      return;
    }
    setBulkEditBusy(true);
    setBulkEditMsg('');
    try {
      const parsed = parseBankPaste(bulkEditText);
      await api('/api/tos/questionbank/topic-bulk-edit', {
        method: 'POST',
        body: { confirm: 'TOPIC-EDIT', kind, subjectKey: topicModal.sKey, topicKey: topicModal.tKey, questions: parsed.questions },
      });
      setBulkEditBusy(false);
      setBulkEditMode(false);
      setBulkParseInfo(null);
      setBulkEditText('');
      setTopicModal((prev) => (prev ? { ...prev, total: topicQuestions.length } : prev));
      await Promise.all([fetchTopicQuestions(), loadTree()]);
      setTopicDeleteMsg(`All ${topicQuestions.length} questions saved.`);
    } catch (e: any) {
      setBulkEditBusy(false);
      setBulkEditMsg(String(e?.message || 'The bulk edit failed.'));
    }
  };

  const applyTopicDelete = async () => {
    if (!topicModal) return;
    setTopicDeleteBusy(true);
    setTopicDeleteMsg('');
    try {
      const r = await api('/api/tos/questionbank/topic-bulk-delete', {
        method: 'POST',
        body: { confirm: 'TOPIC-DELETE', kind, subjectKey: topicModal.sKey, topicKey: topicModal.tKey },
      }) as any;
      setTopicDeleteBusy(false);
      setConfirmTopicDelete(false);
      setTopicModal(null);
      setTopicQuestions(null);
      await loadTree();
      if (listViewActive) loadList('replace');
      setTopicDeleteMsg(`Cleared "${topicModal.tLabel}": ${Number(r?.hardDeleted) || 0} drafts deleted, ${Number(r?.softRemoved) || 0} published marked removed.`);
    } catch (e: any) {
      setTopicDeleteBusy(false);
      setTopicDeleteMsg(String(e?.message || 'The bulk delete failed.'));
    }
  };

  const toggleScreenTopic = (tKey: string) => {
    setOpenTopicsInScreen((prev) => {
      const next = new Set(prev);
      if (next.has(tKey)) next.delete(tKey); else next.add(tKey);
      return next;
    });
  };

  const pickScope = (type: 'subject' | 'topic' | 'year', key: string, label: string, subjectKey?: string, subjectLabel?: string) => {
    setScope({ type, key, label, subjectKey, subjectLabel });
    setQ('');
    setQDebounced('');
    setActiveSubject(null);
  };

  const scopeParamActive = Boolean(scope) || qDebounced.length >= 2 || Boolean(difficulty);
  // U3 level-3 view: the question table renders only once you have drilled in
  // (a subject, topic or year, a search, one import batch, a difficulty filter
  // or a status tab). With nothing active the shelf is the whole screen.
  const listViewActive = listOpen || Boolean(scope) || qDebounced.length >= 2 || Boolean(batchFilter) || Boolean(difficulty) || tab !== 'all';

  // BATCH 275: the MCQ/essay split. The toggle lives in the topic view and
  // appears only when the active programme serves BOTH modes; an MCQ-only
  // programme shows no toggle and an essay-only programme has no MCQ list.
  // The merged WAEC/NECO chip has no registry row of its own, so the pool is
  // essay-capable unless every exam in it is MCQ-only.
  const activeExamQType = useMemo(() => {
    const pick = examKeyOf(examPick);
    if (pick === 'waec_neco') {
      const pool = exams.filter((e) => ['waec', 'neco'].includes(examKeyOf(e.name)));
      if (pool.length === 0) return 'both';
      return pool.every((e) => String(e.questionType || 'both') === 'mcq') ? 'mcq' : 'both';
    }
    const found = exams.find((e) => examKeyOf(e.name) === pick);
    return String(found?.questionType || 'both');
  }, [exams, examPick]);
  // Batch 279: the bulk AI seeding loop. Topics come straight from the tree,
  // one topic per call, sequential, stoppable between topics.
  const seedTopicCount = ((tree?.subjects || []) as any[]).reduce((n: number, s: any) => n + ((s.topics || []).length), 0);
  const runSeedAll = async () => {
    const mode = seedMode;
    if (seedState === 'running') return;
    const topics: { subject: string; topic: string }[] = [];
    for (const s of (tree?.subjects || []) as any[]) {
      for (const t of (s.topics || [])) topics.push({ subject: String(s.label || ''), topic: String(t.label || '') });
    }
    if (topics.length === 0) { setSeedMsg('No topics in this pool yet.'); return; }
    seedCancelRef.current = false;
    setSeedConfirm(false);
    setSeedState('running');
    setSeedTotal(topics.length);
    setSeedDone(0);
    setSeedCurrent('');
    setSeedMsg('');
    let created = 0;
    let skipped = 0;
    let failed = 0;
    for (const item of topics) {
      if (seedCancelRef.current) break;
      setSeedCurrent(`${item.subject} · ${item.topic}`);
      try {
        const r = await api(mode === 'mcq' ? '/api/tos/questionbank/mcq-seed' : '/api/tos/questionbank/essay-seed', { method: 'POST', body: { examType: 'waec_neco', subject: item.subject, topic: item.topic, skipExisting: true } }) as any;
        created += Number(r?.created) || 0;
        if (r?.skipped) skipped += 1;
      } catch {
        failed += 1;
      }
      setSeedDone((d) => d + 1);
    }
    setSeedState('done');
    setSeedMsg(seedCancelRef.current
      ? `Stopped. ${created} ${mode === 'mcq' ? 'MCQ' : 'essay'} questions created so far, ${skipped} topics already had questions.`
      : `Seeding finished: ${created} ${mode === 'mcq' ? 'MCQ' : 'essay'} questions created, ${skipped} topics already had questions${failed ? `, ${failed} topics failed` : ''}.`);
    loadTree();
  };

  const seedTopicMcqWithAI = async () => {
    if (!topicModal || topicMcqSeeding) return;
    setTopicMcqSeeding(true);
    setTopicMcqSeedMsg('');
    try {
      const r = await api('/api/tos/questionbank/mcq-seed', { method: 'POST', body: { examType: 'waec_neco', subject: String(topicModal.sLabel || ''), topic: String(topicModal.tLabel || ''), skipExisting: true } }) as any;
      const n = Number(r?.created) || 0;
      setTopicMcqSeedMsg(n ? `Added ${n} MCQ${n === 1 ? '' : 's'} to this topic.` : 'The generator returned no usable MCQs. Try again.');
      if (n) { await fetchTopicQuestions(); loadTree(); }
    } catch (e: any) {
      setTopicMcqSeedMsg(String(e?.message || 'MCQ seeding failed.'));
    } finally {
      setTopicMcqSeeding(false);
    }
  };

  const seedTopicWithAI = async () => {
    if (!topicModal || topicSeeding) return;
    setTopicSeeding(true);
    setTopicSeedMsg('');
    try {
      const r = await api('/api/tos/questionbank/essay-seed', { method: 'POST', body: { examType: 'waec_neco', subject: String(topicModal.sLabel || ''), topic: String(topicModal.tLabel || ''), skipExisting: false } }) as any;
      const n = Number(r?.created) || 0;
      setTopicSeedMsg(n ? `Added ${n} essay question${n === 1 ? '' : 's'} to this topic.` : 'The generator returned no usable essays. Try again.');
      if (n) { await fetchTopicQuestions(); loadTree(); }
    } catch (e: any) {
      setTopicSeedMsg(String(e?.message || 'Essay seeding failed.'));
    } finally {
      setTopicSeeding(false);
    }
  };

  const essayAllowed = kind === 'practice' && activeExamQType !== 'mcq';
  const activeEssayView: 'mcq' | 'essay' = activeExamQType === 'theory' ? 'essay' : essayAllowed ? essayView : 'mcq';
  const shownTopicQs = useMemo(
    () => (topicQuestions || []).filter((q: any) => activeEssayView === 'essay' ? String(q.type || 'mcq') === 'essay' : String(q.type || 'mcq') !== 'essay'),
    [topicQuestions, activeEssayView]
  );

  // BATCH 1062: the passage shows once. Cloze and comprehension questions
  // each carry the passage on their own text, so the topic screen used to
  // repeat it on every card. Questions now group into passage families: the
  // passage renders once and the family's questions follow underneath.
  // Grouping is display-only: stemGroup is the exact key when an import
  // carries one; otherwise a family forms when every member shares a long
  // verbatim leading block (the passage itself). Nothing in storage moves.
  const PASSAGE_MIN_CHARS = 80;
  const longestCommonPrefix = (texts: string[]): string => {
    if (!texts.length) return '';
    let p = texts[0];
    for (let k = 1; k < texts.length; k += 1) {
      const t = texts[k];
      let i = 0;
      const n = Math.min(p.length, t.length);
      while (i < n && p[i] === t[i]) i += 1;
      p = p.slice(0, i);
      if (!p) break;
    }
    return p;
  };
  const [passageHidden, setPassageHidden] = useState<string[]>([]);
  const togglePassage = (id: string) => setPassageHidden((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const topicPassageGroups = useMemo(() => {
    const qs = shownTopicQs as any[];
    const keyed = new Map<string, number[]>();
    qs.forEach((q: any, i: number) => {
      const sg = String(q.stemGroup || '').trim();
      const key = sg ? `sg:${sg}` : `pre:${String(q.text || '').replace(/\s+/g, ' ').slice(0, 100)}`;
      const arr = keyed.get(key);
      if (arr) arr.push(i); else keyed.set(key, [i]);
    });
    const fams = new Map<number, { id: string; passage: string; members: number[] }>();
    keyed.forEach((idxs, key) => {
      if (idxs.length < 2) return;
      const bySg = key.startsWith('sg:');
      const passage = longestCommonPrefix(idxs.map((i) => String(qs[i].text || ''))).replace(/\s+$/, '');
      if (!bySg && passage.length < PASSAGE_MIN_CHARS) return;
      fams.set(idxs[0], { id: key, passage, members: idxs });
    });
    const out: { id: string; kind: 'family' | 'one'; passage: string; members: any[] }[] = [];
    const consumed = new Set<number>();
    qs.forEach((q: any, i: number) => {
      if (consumed.has(i)) return;
      const f = fams.get(i);
      if (f) {
        f.members.forEach((j) => consumed.add(j));
        out.push({
          id: f.id, kind: 'family', passage: f.passage,
          members: f.members.map((j) => {
            const rest = String(qs[j].text || '').slice(f.passage.length).replace(/^\s+/, '');
            return { q: qs[j], idx: j, stem: rest.length < 5 ? String(qs[j].text || '') : rest };
          }),
        });
      } else {
        out.push({ id: `one-${q.id || i}`, kind: 'one', passage: '', members: [{ q, idx: i, stem: '' }] });
      }
    });
    return out;
  }, [shownTopicQs]);
  const renderTopicQuestionCard = (q: any, idx: number, stemText: string, nested: boolean, keyId?: string) => (
    <div key={keyId || q.id} className={nested ? 'rounded-xl border border-slate-700/40 bg-slate-950/40 p-3 space-y-2' : 'rounded-2xl border border-slate-700/50 bg-slate-900/40 p-4 space-y-2'}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-slate-100"><span className="text-orange-300 font-bold mr-1">Q{idx + 1}.</span><MathText as="span" text={stemText || q.text} /></p>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${q.status === 'published' ? 'bg-emerald-500/15 text-emerald-300' : q.status === 'draft' ? 'bg-sky-500/15 text-sky-300' : 'bg-amber-500/15 text-amber-300'}`}>{q.status}</span>
      </div>
      {/* Batch 1064: a question's diagram rides its card, the image the bank stored with it. */}
      {q.imageLink ? <img src={q.imageLink} alt="Question diagram" loading="lazy" className="max-w-[320px] rounded-lg border border-slate-700/60 bg-white" /> : null}
      {String(q.type || 'mcq') === 'essay' ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300">Essay</span>
            {q.marks != null && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">{q.marks} marks</span>}
            {kind !== 'mock' && q.difficulty && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">{DIFF_LABELS[q.difficulty] || q.difficulty}</span>}
          </div>
          {String(q.markingGuide || '') && (
            <p className="text-xs text-slate-400 leading-relaxed"><span className="font-bold text-slate-500">Marking guide: </span><MathText as="span" text={q.markingGuide} /></p>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {(q.options || []).map((o: any) => {
              const good = o.key === q.correct;
              return (
                <div key={o.key} className={`flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1.5 border ${good ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200 font-semibold' : 'border-slate-700/60 text-slate-300'}`}>
                  <span className="font-bold shrink-0">{o.key}.</span><MathText as="span" text={o.text} />
                  {good && <Check className="w-3.5 h-3.5 ml-auto shrink-0" />}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] font-bold text-emerald-300">Answer: {q.correct}</p>
          {String(q.explanation || '') && (
            <p className="text-xs text-slate-400 leading-relaxed"><span className="font-bold text-slate-500">Explanation: </span><MathText as="span" text={q.explanation} /></p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5 items-center">
        {kind !== 'mock' && q.year != null && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">{q.year}</span>}
        {kind !== 'mock' && q.difficulty && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">{DIFF_LABELS[q.difficulty] || q.difficulty}</span>}
        <button onClick={() => openEditor(q.id)} className="ml-auto text-[11px] font-semibold text-orange-300/90 hover:text-orange-200 flex items-center gap-1">
          <Pencil className="w-3 h-3" /> Edit alone
        </button>
      </div>
    </div>
  );
  const showingLine = scopeParamActive
    ? `Showing ${items.length}${hasMore ? ' (more available)' : ''}`
    : countsHidden
      ? `Showing ${items.length}`
      : `Showing ${items.length} of ${Number(tabs.total) || 0}`;

  // BATCH 128: the active programme is always visible and switchable.
  const examChipsRow = (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 mr-1">Exam programme</span>
        {collapseWaecNecoChips(exams as any).map((e: any) => {
          // Batch 249: WAEC and NECO are one shared pool, so one chip covers
          // both; the waec_neco key expands to the whole pool on the server.
          const merged = String(e.name).toUpperCase() === 'WAEC & NECO';
          const chipKey = merged ? 'waec_neco' : examKeyOf(e.name);
          return (
          <button key={e.id} type="button" onClick={() => pickExam(chipKey)}
            className={`px-4 py-2.5 rounded-xl text-sm font-bold border transition-colors min-h-[44px] ${examPick === chipKey ? 'bg-orange-500 text-white border-orange-500' : 'border-slate-700/60 text-slate-300 hover:text-white'}`}
          >
            {e.name}
          </button>
          );
        })}
      </div>
      {examPick === 'waec_neco' && kind === 'practice' && (
        <div className="mt-3 pt-3 border-t border-slate-700/40">
          {seedState === 'running' ? (
            <div className="space-y-2">
              <p className="text-xs font-bold text-orange-400">Seeding {seedMode === 'mcq' ? 'MCQ' : 'essay'} questions…</p>
              <p className="text-xs text-slate-400">{seedCurrent || 'Starting…'} ({seedDone}/{seedTotal})</p>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-orange-500 transition-all" style={{ width: seedTotal ? `${Math.round((seedDone * 100) / seedTotal)}%` : '0%' }} />
              </div>
              <button onClick={() => { seedCancelRef.current = true; }} className="px-3 py-2 rounded-xl border border-slate-700/60 text-xs font-bold text-slate-300 hover:text-white min-h-[44px]">Stop</button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <p className="text-xs text-slate-500 flex-1">Every WAEC/NECO topic can get about 10 AI-written essay questions and a 20-question MCQ set (one per year 2007-2026, 10 easy, 10 hard) with marking guides.</p>
              <button onClick={() => { setSeedMode('essay'); setSeedConfirm(true); }} className="px-3 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold min-h-[44px]">Seed essay questions with AI</button>
              <button onClick={() => { setSeedMode('mcq'); setSeedConfirm(true); }} className="px-3 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold min-h-[44px]">Seed MCQs with AI</button>
            </div>
          )}
          {seedMsg && <p className="text-xs text-slate-400 mt-2">{seedMsg}</p>}
        </div>
      )}
    </Card>
  );

  const shelfSubjects = (tree?.subjects || []) as any[];
  const activeSubjectData = activeSubject
    ? (shelfSubjects.find((sh: any) => sh.key === activeSubject) || null)
    : null;
  // The screen only renders when its subject still exists in the tree; if a
  // refresh dropped it, the shelf shows again instead of a blank page.
  const screenSubject = activeSubject ? activeSubjectData : null;

  // BATCH 1058: the topic screen carries the same programme chips the
  // student's own list has. The chips come from the exam tags the counter
  // tree already holds for this subject, so switching chips costs no read.
  // The chips stay hidden until the counter recount has filled the
  // per-topic exam maps: an empty map would read as "no topics" and lie.
  const topicExamCountsReady = ((screenSubject?.topics || []) as any[]).length > 0
    && ((screenSubject?.topics || []) as any[]).every((t: any) => Object.keys(t.byExamType || {}).length > 0);
  // BATCH 1058 follow-up: the same gap seen from the shelf. When any topic's
  // counter still lacks its exam map, the topic screen's chips stay hidden
  // everywhere, so the shelf says so and offers the recount that fills them.
  // The maps ride the tree the drawer already reads: no extra read.
  const topicExamMapsMissing = ((tree?.subjects || []) as any[]).some((s: any) =>
    ((s.topics || []) as any[]).some((t: any) => Object.keys(t.byExamType || {}).length === 0));
  const drawerExamChips = (() => {
    if (!screenSubject || !topicExamCountsReady) return [] as { key: string; label: string; total: number }[];
    const byExam = (screenSubject.byExamType || {}) as Record<string, any>;
    return Object.keys(byExam)
      .filter((k) => (Number(byExam[k]?.total) || 0) > 0)
      .map((k) => {
        const found = (exams as any[]).find((e: any) => examKeyOf(e.name) === k);
        const label = k === 'waec_neco' ? 'WAEC / NECO' : (found ? String(found.name) : k.toUpperCase());
        return { key: k, label, total: Number(byExam[k]?.total) || 0 };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  })();
  const drawerTopics = (() => {
    const all = (screenSubject?.topics || []) as any[];
    if (!topicExamPick) return all;
    return all.filter((t: any) => examCovers(topicExamPick, t.byExamType));
  })();
  // Under a chip the row shows that programme's own count, never the
  // subject-wide total, so the numbers read like the student's list.
  const drawerTopicCountOf = (t: any): number => {
    if (!topicExamPick) return Number(t.total) || 0;
    const m = (t.byExamType || {}) as Record<string, any>;
    const pick = examKeyOf(topicExamPick);
    return Object.keys(m).reduce((n: number, k: string) => (examCandidateKeysOf(k).includes(pick) ? n + (Number(m[k]?.total) || 0) : n), 0);
  };
  const drawerQuestionTotal = (() => {
    if (!topicExamPick) return 0;
    return (drawerTopics as any[]).reduce((n: number, t: any) => n + drawerTopicCountOf(t), 0);
  })();
  const drawerChipLabel = drawerExamChips.find((c) => c.key === topicExamPick)?.label || '';

  const subjectShelf = (
    <Card title="Subjects">
      <p className="text-xs text-slate-500 mb-3">Tap a subject to open its topics and questions.</p>
      {shelfSubjects.length === 0 ? (
        <p className="text-sm text-slate-500 py-4">
          {setupNeeded
            ? 'The counter setup has not finished for this stream yet; the banner above has the steps.'
            : `No questions in this stream yet. Go to the ${kind === 'mock' ? 'Import' : 'Import & edit'} tab to add some.`}
        </p>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {shelfSubjects.map((s: any) => (
            <button key={s.key} onClick={() => openSubjectScreen(s.key)}
              className="text-left rounded-2xl border border-slate-700/50 bg-slate-900/40 hover:border-orange-500/40 p-3.5 min-h-[76px] flex flex-col justify-between gap-2">
              <span className="text-sm font-bold text-slate-100 line-clamp-2">{s.label}</span>
              <span className="text-xs text-slate-500">{countsHidden ? '–' : `${Number(s.total) || 0} question${Number(s.total) === 1 ? '' : 's'}`}</span>
            </button>
          ))}
        </div>
      )}
      <button onClick={openTopics} className="w-full mt-3 px-3 py-2.5 rounded-xl border border-slate-700/60 text-xs font-bold text-slate-300 hover:text-white min-h-[44px]">
        Manage topics (rename or merge)
      </button>
    </Card>
  );



  // U3: the level-3 screen. The first crumb is always the stream and always
  // leads back to the shelf; the rest show the drill-in path. Difficulty and
  // sort moved here from the old top filter stack, beside the Select toggle.
  // Imports tab (L5): every recorded paste, newest first, with undo.
  // BATCH 128: the exam programme gate. Every subject shelf, question list,
  // search and import record below is scoped to the picked programme; the
  // server already accepts the exam param, so the counts are scoped too.
  if (examPick === '') {
    return (
      <Card title="Choose an exam programme">
        <p className="text-sm text-slate-400 mb-4">
          The library is split by exam programme, because different exams do not share questions. Pick one below to open its subjects and questions; the pick is remembered with the rest of the Question Bank.
        </p>
        <div className="flex flex-wrap gap-2.5">
          {collapseWaecNecoChips(exams as any).map((e: any) => {
          const merged = String(e.name).toUpperCase() === 'WAEC & NECO';
          const chipKey = merged ? 'waec_neco' : examKeyOf(e.name);
          return (
          <button key={e.id} type="button" onClick={() => pickExam(chipKey)}
              className="min-h-[64px] px-5 py-3 rounded-2xl border border-slate-700/50 bg-slate-900/40 text-left hover:border-orange-500/40 transition-colors">
              <span className="block text-sm font-extrabold text-slate-100">{e.name}</span>
              <span className="block text-[11px] font-semibold text-slate-500 mt-0.5">{qTypeLabel(e.questionType)}</span>
            </button>
          );
        })}
          {exams.length === 0 && <span className="text-xs text-slate-500 py-3">Loading exams...</span>}
        </div>
      </Card>
    );
  }

  if (tab === 'imports') {
    return (
      <div className="space-y-4">
        {examChipsRow}
        <Card title="Imports">
          <p className="text-xs text-slate-400 mb-3">Every paste imported since this update went live, newest first. Undo a batch to delete the drafts it added; questions you already published stay live.</p>
          <div className="flex flex-wrap gap-2 mb-3">
            <button onClick={() => setTab('all')} className={btnGhost}>Back to the question list</button>
            <button onClick={() => loadImports('replace')} disabled={importsLoading} className={btnGhost}>{importsLoading ? 'Refreshing...' : 'Refresh'}</button>
          </div>
          {importsMsg && <p className="text-sm text-orange-300 mb-2">{importsMsg}</p>}
          {importsLoading && !imports && <p className="text-sm text-slate-400">Loading...</p>}
          {imports && imports.length === 0 && (
            <p className="text-sm text-slate-400">No import batches recorded yet. Batches imported before this update are not listed here.</p>
          )}
          <div className="space-y-2">
            {(imports || []).map((b: any) => (
              <div key={b.id} className="rounded-2xl border border-slate-700/50 bg-slate-900/40 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-200">{b.subject} · {b.topic}{b.year ? ` · ${b.year}` : ''}</p>
                  <p className="text-xs text-slate-500">{fmtDate(b.importedAt)} · {b.count} question{b.count === 1 ? '' : 's'} · {b.examType} · {b.importedByEmail || 'TOS admin'}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {String(b.status) === 'undone' ? (
                    <span className="px-3 py-1.5 rounded-full text-xs font-bold border border-slate-700 text-slate-500">Undone</span>
                  ) : (
                    <>
                      
                      <button className={`${btnGhost} text-xs`} disabled={bulkBusy} onClick={() => openUndoPreview(b.batchId)}>Undo this batch</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          {importsHasMore && (
            <button onClick={() => loadImports('more')} disabled={importsLoading} className={`${btnGhost} mt-3`}>
              {importsLoading ? <Loader2 className="w-4 h-4 animate-spin inline" /> : null} Load 20 more
            </button>
          )}
        </Card>

        {undoPreview && (
          <div className="fixed inset-0 z-50 bg-slate-950/90 overflow-y-auto p-4" onClick={() => { if (!bulkBusy) setUndoPreview(null); }}>
            <div className="max-w-md mx-auto mt-16 rounded-2xl border border-amber-500/40 bg-slate-900 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
              <p className="font-bold text-white">Undo this batch</p>
              <p className="text-sm text-slate-300">{undoPreview.note}</p>
              <p className="text-xs text-slate-500">
                Batch: {undoPreview.batch?.subject} · {undoPreview.batch?.topic}{undoPreview.batch?.year ? ` · ${undoPreview.batch?.year}` : ''} · {undoPreview.batch?.count} questions · imported {fmtDate(undoPreview.batch?.importedAt)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button className={btnPrimary} disabled={bulkBusy || undoPreview.alreadyUndone} onClick={runUndo}>{bulkBusy ? 'Working...' : 'Confirm undo'}</button>
                <button className={btnGhost} disabled={bulkBusy} onClick={() => setUndoPreview(null)}>Cancel</button>
              </div>
              {bulkMsg && <p className="text-sm text-orange-200">{bulkMsg}</p>}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {examChipsRow}
      {setupNeeded && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200 space-y-3">
          <p className="font-bold text-amber-100">Setup needed before the library can count your questions</p>
          <p className="text-amber-200/90">
            {tree?.repairNeeded
              ? 'The counters behind the numbers on this page were saved in a form the screens cannot read, so every count here is out of date until a recount rebuilds it from the questions themselves. Your questions and published files are untouched.'
              : 'This stream has not had its one-time setup yet: Backfill (adds search keys to existing questions) then Recount (builds the counts). Nothing is written until you confirm each step, and existing questions only appear in search after the backfill finishes.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {!tree?.setup?.backfilled && (
              <button onClick={() => openSetupPreview('backfill')} disabled={setupBusy} className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-bold min-h-[44px]">
                {setupBusy ? 'Working...' : 'Preview backfill'}
              </button>
            )}
            <button onClick={() => openSetupPreview('recount')} disabled={setupBusy} className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-bold min-h-[44px]">
              {setupBusy ? 'Working...' : 'Preview recount'}
            </button>
          </div>
          {setupMsg && <p className="text-amber-100">{setupMsg}</p>}
        </div>
      )}

      {!setupNeeded && topicExamMapsMissing && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200 space-y-3">
          <p className="font-bold text-amber-100">One recount switches the topic screens programme chips on</p>
          <p className="text-amber-200/90">
            The chips filter topics by exam programme, and the counters do not yet say which programme each topic serves.
            A recount rebuilds the counter documents from the questions themselves; your questions and published files are untouched.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => openSetupPreview('recount')} disabled={setupBusy} className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-bold min-h-[44px]">
              {setupBusy ? 'Working...' : 'Preview recount'}
            </button>
          </div>
          {setupMsg && <p className="text-amber-100">{setupMsg}</p>}
        </div>
      )}

      <Card>
        <p className="text-sm font-bold text-slate-200 mb-1">Answer spread &amp; legacy cleanup</p>
        <p className="text-xs text-slate-400 mb-3">Repair tools for this bank. The dry run writes nothing; the real run asks for its confirm afterwards. Retired questions keep the 30-day restore window.</p>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input value={fixSubjects} onChange={(e) => setFixSubjects(e.target.value)} placeholder="Subjects to shuffle, comma separated. Blank = the whole stream" className={`${inputCls} flex-1 min-w-[220px]`} />
            <button onClick={() => runShuffle(true)} disabled={fixBusy !== ''} className="px-4 py-2.5 rounded-xl border border-slate-600 text-slate-200 text-sm font-bold disabled:opacity-50">Dry run shuffle</button>
            <button onClick={() => runShuffle(false)} disabled={fixBusy !== ''} className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-bold">{fixBusy === 'shuffle' ? 'Working...' : 'Shuffle for real'}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input value={purgeSubject} onChange={(e) => setPurgeSubject(e.target.value)} placeholder="Legacy subject to retire, exact spelling" className={`${inputCls} flex-1 min-w-[220px]`} />
            <button onClick={() => runPurge(true)} disabled={fixBusy !== ''} className="px-4 py-2.5 rounded-xl border border-slate-600 text-slate-200 text-sm font-bold disabled:opacity-50">Dry run purge</button>
            <button onClick={() => runPurge(false)} disabled={fixBusy !== ''} className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white text-sm font-bold">{fixBusy === 'purge' ? 'Working...' : 'Retire for real'}</button>
          </div>
          {fixMsg && <pre className="text-xs text-slate-300 whitespace-pre-wrap max-h-48 overflow-auto bg-slate-900/60 rounded-xl p-3">{fixMsg}</pre>}
        </div>
      </Card>
      <Card>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((t) => (
            <span key={t.id}
              className="px-3 py-1.5 rounded-full text-xs font-bold border border-slate-700/60 text-slate-400"
            >
              {t.label}{!countsHidden && t.id === 'all' && ` (${Number(tabs.total) || 0})`}
              {!countsHidden && t.id === 'draft' && ` (${Number(tabs.draft) || 0})`}
              {!countsHidden && t.id === 'published' && ` (${Number(tabs.published) || 0})`}
              {!countsHidden && t.id === 'changed' && ` (${Number(tabs.changed) || 0})`}
              {!countsHidden && t.id === 'removed' && ` (${Number(tabs.removed) || 0})`}
            </span>
          ))}
          <button onClick={() => setTab('imports')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border min-h-[36px] ${tab === 'imports' ? 'bg-orange-500 text-white border-orange-500' : 'border-slate-700/60 text-slate-400 hover:text-white'}`}
          >
            Imports
          </button>
        </div>
        {(Number(tabs.removed) || 0) > 0 && (
          <button onClick={openEmptyPreview} disabled={bulkBusy} className={`${btnGhost} mt-2`}>
            <Trash2 className="w-4 h-4" /> Empty removed bin
          </button>
        )}
        <p className="text-[11px] text-slate-500 mt-2">
          Tap a subject on the shelf to open its topics and questions.
        </p>
      </Card>

      {selected.size > 0 && (
        <div className="rounded-2xl border border-orange-500/40 bg-orange-500/10 p-3.5 text-sm text-orange-100 space-y-2">
          <p>{selected.size} selected: {bulkStats.drafts} drafts, {bulkStats.published} published, {bulkStats.other} other.</p>
          {confirmBulkRemove ? (
            <div className="space-y-2">
              <p className="text-orange-200/90">Everything removed moves to the Trash (drafts included): it waits 30 days there, then is deleted for good. Up to 200 per action.</p>
              <div className="flex flex-wrap gap-2">
                <button className={btnPrimary} disabled={bulkBusy || selected.size > 200} onClick={runBulkRemove}>{bulkBusy ? 'Working...' : 'Confirm remove'}</button>
                <button className={btnGhost} disabled={bulkBusy} onClick={() => setConfirmBulkRemove(false)}>Back</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary} disabled={bulkBusy || selected.size > 200} onClick={() => setConfirmBulkRemove(true)}>{selected.size > 200 ? 'Over the 200 cap' : 'Remove selected'}</button>
              <select value={bulkUse} onChange={(e) => setBulkUse(e.target.value)} className="text-[11px] bg-slate-800 border border-slate-600 rounded-lg px-2 py-1.5 text-white">
                <option value="">Change use...</option>
                <option value="both">Serve everywhere (both)</option>
                <option value="practice">Practice only</option>
                <option value="assessment">Assessments only</option>
              </select>
              <button className={btnGhost} disabled={bulkBusy || !bulkUse || selected.size === 0 || selected.size > 200} onClick={runBulkUse}>Apply use</button>
              <button className={btnGhost} disabled={bulkBusy} onClick={() => { setSelected(new Set()); setSelectMode(false); setConfirmBulkRemove(false); }}>Clear</button>
            </div>
          )}
          {bulkMsg && <p className="font-semibold">{bulkMsg}</p>}
        </div>
      )}
      {listError && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">{listError}</div>
      )}
      {topicDeleteMsg && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-sm text-emerald-200">{topicDeleteMsg}</div>
      )}

      {activeSubject && screenSubject && (
        <div className="fixed inset-0 z-40 bg-slate-950/70" onClick={() => setActiveSubject(null)}>
          <div className="absolute right-0 top-0 h-full w-full sm:max-w-[430px] bg-slate-950 border-l border-slate-800 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{kind === 'mock' ? 'Mock bank' : 'Practice bank'}</p>
                  <h3 className="text-lg font-extrabold text-white">{screenSubject.label}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {countsHidden ? '–' : topicExamPick
                      ? `${drawerQuestionTotal} question${drawerQuestionTotal === 1 ? '' : 's'} · ${drawerTopics.length} topic${drawerTopics.length === 1 ? '' : 's'} under ${drawerChipLabel}`
                      : `${Number(screenSubject.total) || 0} question${Number(screenSubject.total) === 1 ? '' : 's'} · ${(screenSubject.topics || []).length} topic${(screenSubject.topics || []).length === 1 ? '' : 's'}`}
                  </p>
                </div>
                <button onClick={() => setActiveSubject(null)} className="p-2 rounded-lg text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              
              {drawerExamChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setTopicExamPick('')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors min-h-[38px] ${!topicExamPick ? 'bg-orange-500 text-white border-orange-500' : 'border-slate-700/60 text-slate-300 hover:text-white'}`}>
                    All programmes
                  </button>
                  {drawerExamChips.map((c) => (
                    <button key={c.key} type="button" onClick={() => setTopicExamPick(c.key)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors min-h-[38px] ${topicExamPick === c.key ? 'bg-orange-500 text-white border-orange-500' : 'border-slate-700/60 text-slate-300 hover:text-white'}`}>
                      {c.label}
                    </button>
                  ))}
                </div>
              )}
              {drawerTopics.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{topicExamPick ? `${drawerChipLabel} topics` : 'Topics'}</p>
                  {drawerTopics.map((t: any) => (
                    <button key={t.key} onClick={() => openTopicPreview(t)}
                      className="w-full flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl border border-slate-700/50 bg-slate-900/40 hover:border-orange-500/40 text-left min-h-[52px]">
                      <span className="text-sm font-semibold text-slate-200 truncate">{t.label}</span>
                      <span className="text-xs text-slate-500 shrink-0">{countsHidden ? '–' : drawerTopicCountOf(t)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">{topicExamPick ? `No ${drawerChipLabel} topics in this subject yet.` : 'No topics here yet.'}</p>
              )}
              <button onClick={() => { openTopics(); setTopicSubject(screenSubject.key); }} className="w-full px-3 py-2.5 rounded-xl border border-slate-700/60 text-xs font-bold text-slate-300 hover:text-white min-h-[44px]">
                Manage topics (rename or merge)
              </button>
            </div>
          </div>
        </div>
      )}

            {!screenSubject && subjectShelf}


      {seedConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setSeedConfirm(false)}>
          <div className="max-w-sm w-full rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <p className="font-bold text-white">Seed {seedMode === 'mcq' ? 'MCQ' : 'essay'} questions with AI</p>
            <p className="text-sm text-slate-400">
              The AI writes {seedMode === 'mcq' ? 'a 20-question MCQ set (one question per year 2007-2026, ten easy then ten hard)' : 'about 10 essay questions'} for every WAEC/NECO topic that has none yet ({seedTopicCount} topics). Each topic takes a few seconds. The new questions land as drafts; you review and publish them from this library.
            </p>
            <div className="flex gap-2">
              <button onClick={runSeedAll} className="flex-1 px-3 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold min-h-[44px]">Start seeding</button>
              <button onClick={() => setSeedConfirm(false)} className="flex-1 px-3 py-2.5 rounded-xl border border-slate-700/60 text-slate-300 text-sm font-bold min-h-[44px]">Cancel</button>
            </div>
          </div>
        </div>
      )}
      {topicModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 overflow-y-auto p-4" onClick={closeTopicPreview}>
          <div className="max-w-3xl mx-auto my-6 rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{topicModal.sLabel}</p>
                <h3 className="text-lg font-extrabold text-white">{topicModal.tLabel}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {essayAllowed
                    ? `${shownTopicQs.length} ${activeEssayView === 'essay' ? 'essay' : 'MCQ'} question${shownTopicQs.length === 1 ? '' : 's'} of ${topicModal.total}${topicQCapped ? ' · showing the first 800' : ''}`
                    : `${topicModal.total} question${topicModal.total === 1 ? '' : 's'}${topicQCapped ? ' · showing the first 800' : ''}`}
                </p>
              </div>
              <button onClick={closeTopicPreview} className="p-2 rounded-lg text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            {examPick === 'waec_neco' && essayAllowed && topicQState === 'ready' && !(topicQuestions || []).some((q: any) => String(q.type || 'mcq') === 'essay') && (
              <div className="rounded-2xl border border-orange-500/30 bg-orange-500/10 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <p className="text-xs text-orange-200 flex-1">No essay questions in this topic yet.</p>
                <button onClick={seedTopicWithAI} disabled={topicSeeding} className="px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold min-h-[44px] disabled:opacity-60">
                  {topicSeeding ? 'Generating…' : 'Generate 10 with AI'}
                </button>
              </div>
            )}
            {topicSeedMsg && <p className="text-xs text-slate-400">{topicSeedMsg}</p>}
            {topicMcqSeedMsg && <p className="text-xs text-slate-400">{topicMcqSeedMsg}</p>}
            {examPick === 'waec_neco' && kind === 'practice' && activeExamQType !== 'theory' && topicQState === 'ready' && (topicQuestions || []).filter((q: any) => String(q.type || 'mcq') !== 'essay').length < 20 && (
              <div className="rounded-2xl border border-orange-500/30 bg-orange-500/10 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <p className="text-xs text-orange-200 flex-1">This topic has fewer than 20 MCQs. The AI writes the JAMB-pattern set: one question per year 2007-2026, ten easy then ten hard.</p>
                <button onClick={seedTopicMcqWithAI} disabled={topicMcqSeeding} className="px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold min-h-[44px] disabled:opacity-60">
                  {topicMcqSeeding ? 'Generating…' : 'Seed 20 MCQs with AI'}
                </button>
              </div>
            )}
            {essayAllowed && (
              <div className="flex flex-wrap gap-2 items-center">
                <div className="flex rounded-xl border border-slate-700/60 p-1 gap-1 bg-slate-950/60">
                  <button type="button" onClick={() => setEssayView('mcq')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${activeEssayView === 'mcq' ? 'bg-orange-500 text-white' : 'text-slate-300 hover:text-white'}`}>
                    MCQ
                  </button>
                  <button type="button" onClick={() => setEssayView('essay')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${activeEssayView === 'essay' ? 'bg-orange-500 text-white' : 'text-slate-300 hover:text-white'}`}>
                    Essay
                  </button>
                </div>
                {activeEssayView === 'essay' && topicModal && (
                  <button onClick={() => openEssayAdd(topicModal.sLabel, topicModal.tLabel)} className={btnPrimary}>Add essay question</button>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button onClick={startBulkEdit} disabled={topicQState !== 'ready' || activeEssayView === 'essay' || !topicQuestions || topicQuestions.length === 0} className={btnPrimary}>Edit all together</button>
              <button onClick={() => setConfirmTopicDelete(true)} disabled={topicQState !== 'ready' || activeEssayView === 'essay' || !topicQuestions || topicQuestions.length === 0}
                className="px-4 py-2.5 rounded-xl border border-red-500/50 text-red-200 text-sm font-bold min-h-[44px] hover:bg-red-500/10">
                Delete all
              </button>
            </div>
            {confirmTopicDelete && (
              <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 space-y-2">
                <p className="font-bold text-white">Delete all {topicModal.total} questions in {topicModal.tLabel}?</p>
                <p className="text-sm text-red-200">Everything removed moves to the Trash, drafts included, and waits 30 days there before permanent deletion. Restore it any time from the Trash section.</p>
                <div className="flex flex-wrap gap-2">
                  <button onClick={applyTopicDelete} disabled={topicDeleteBusy}
                    className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold min-h-[44px] disabled:opacity-50">
                    {topicDeleteBusy ? 'Deleting...' : 'Yes, delete all'}
                  </button>
                  <button onClick={() => setConfirmTopicDelete(false)} disabled={topicDeleteBusy} className={btnGhost}>Keep them</button>
                </div>
                {topicDeleteMsg && <p className="text-sm text-orange-200">{topicDeleteMsg}</p>}
              </div>
            )}
            {bulkEditMode ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Every question in this topic is in the box below, in the same format the import uses. Edit anything you like, keep the numbered blocks, then parse and apply. The count must stay at {topicModal.total}.
                </p>
                <textarea value={bulkEditText} onChange={(e) => setBulkEditText(e.target.value)} rows={18} className={`${inputCls} font-mono text-xs`} />
                <div className="flex flex-wrap gap-2">
                  <button onClick={parseBulkEdit} className={btnGhost}>Parse & preview</button>
                  <button onClick={applyBulkEdit} disabled={bulkEditBusy || !bulkParseInfo} className={btnPrimary}>
                    {bulkEditBusy ? 'Saving...' : `Apply changes to all ${topicModal.total}`}
                  </button>
                  <button onClick={() => setBulkEditMode(false)} disabled={bulkEditBusy} className={btnGhost}>Back to the questions</button>
                </div>
                {bulkParseInfo && (
                  <p className={`text-sm ${bulkParseInfo.parsed === topicModal.total ? 'text-emerald-300' : 'text-amber-300'}`}>
                    Parsed {bulkParseInfo.parsed} of {topicModal.total}.{bulkParseInfo.essay ? ` ${bulkParseInfo.essay} essay-style blocks skipped.` : ''}{bulkParseInfo.empty ? ` ${bulkParseInfo.empty} empty blocks skipped.` : ''}
                    {bulkParseInfo.parsed !== topicModal.total ? ' The counts must match before you can apply.' : ' Looks good; apply when ready.'}
                  </p>
                )}
                {bulkEditMsg && <p className="text-sm text-orange-200">{bulkEditMsg}</p>}
              </div>
            ) : (
              <div className="space-y-2">
                {topicQState === 'loading' && <p className="text-sm text-slate-400">Loading questions...</p>}
                {topicQState === 'error' && <p className="text-sm text-red-300">{topicQError}</p>}
                {topicQState === 'ready' && topicQuestions && topicQuestions.length === 0 && (
                  <p className="text-sm text-slate-500">No live questions in this topic; the shelf count may be stale. Refresh the page and try again.</p>
                )}
                {topicQState === 'ready' && topicQuestions && topicQuestions.length > 0 && shownTopicQs.length === 0 && (
                  <div className="rounded-2xl border border-slate-700/50 bg-slate-900/40 p-4 space-y-2 text-center">
                    <p className="text-sm text-slate-400">{activeEssayView === 'essay' ? 'No essay questions in this topic yet.' : 'No MCQ questions in this topic.'}</p>
                    {activeEssayView === 'essay' && topicModal && (
                      <button onClick={() => openEssayAdd(topicModal.sLabel, topicModal.tLabel)} className={btnPrimary}>Add essay question</button>
                    )}
                  </div>
                )}
                {topicQState === 'ready' && topicPassageGroups.map((g: any) => (
                  g.kind === 'family' ? (
                    <div key={`passage-${g.id}`} className="rounded-2xl border border-orange-500/25 bg-slate-900/40 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-300 shrink-0">Passage · {g.members.length} question{g.members.length === 1 ? '' : 's'}</span>
                        <button onClick={() => togglePassage(g.id)} className="text-[11px] font-semibold text-slate-400 hover:text-white shrink-0">{passageHidden.includes(g.id) ? 'Show questions' : 'Hide questions'}</button>
                      </div>
                      <div className="rounded-xl border border-slate-700/40 bg-slate-950/50 p-3">
                        <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap"><MathText as="span" text={g.passage} /></p>
                      </div>
                      {!passageHidden.includes(g.id) && (
                        <div className="space-y-2">
                          {g.members.map((m: any) => renderTopicQuestionCard(m.q, m.idx, m.stem, true, m.q.id))}
                        </div>
                      )}
                    </div>
                  ) : (
                    renderTopicQuestionCard(g.members[0].q, g.members[0].idx, '', false)
                  )
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {essayAddOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 overflow-y-auto p-4" onClick={() => { if (!essayAddBusy) setEssayAddOpen(false); }}>
          <div className="max-w-2xl mx-auto my-6 rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Add essay question</p>
                <h3 className="text-lg font-extrabold text-white">{essayForm.subject} · {essayForm.topic}</h3>
                <p className="text-xs text-slate-500 mt-0.5">Essays serve practice and assessments. AI marks every attempt against the marking guide.</p>
              </div>
              <button onClick={() => setEssayAddOpen(false)} disabled={essayAddBusy} className="p-2 rounded-lg text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <textarea value={essayForm.text} onChange={(e) => setEssayForm((f) => ({ ...f, text: e.target.value }))} rows={4} placeholder="The essay question, including any extracts or prompts..." className={inputCls} />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Marking guide (the model answer the marker expects)</p>
              <textarea value={essayForm.markingGuide} onChange={(e) => setEssayForm((f) => ({ ...f, markingGuide: e.target.value }))} rows={6} placeholder="List what a complete, correct answer must cover..." className={inputCls} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input type="number" min={1} max={100} value={essayForm.marks} onChange={(e) => setEssayForm((f) => ({ ...f, marks: e.target.value }))} placeholder="Marks" className={inputCls} />
              <select value={essayForm.difficulty} onChange={(e) => setEssayForm((f) => ({ ...f, difficulty: e.target.value }))} className={inputCls}>
                <option value="easy">Easy</option>
                <option value="hard">Hard</option>
              </select>
              <select value={essayForm.use} onChange={(e) => setEssayForm((f) => ({ ...f, use: e.target.value }))} className={inputCls}>
                <option value="both">Practice and assessments</option>
                <option value="practice">Practice only</option>
                <option value="assessment">Assessments only</option>
              </select>
            </div>
            {essayAddMsg && <p className="text-sm text-orange-200">{essayAddMsg}</p>}
            <div className="flex flex-wrap gap-2">
              <button onClick={saveNewEssay} disabled={essayAddBusy} className={btnPrimary}>{essayAddBusy ? 'Saving...' : 'Save essay question'}</button>
              <button onClick={() => setEssayAddOpen(false)} disabled={essayAddBusy} className={btnGhost}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {(editor || editorLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-950 lg:bg-slate-950/80 lg:flex lg:justify-end" onClick={() => { if (!saving) setEditor(null); }}>
          <div className="w-full lg:max-w-[520px] h-full bg-slate-950 border-l border-slate-800 overflow-y-auto p-4 lg:p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-white">Quick edit</p>
              <button onClick={() => setEditor(null)} disabled={saving} className="p-2 rounded-lg text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            {editorLoading && <p className="text-sm text-slate-500">Loading question...</p>}
            {editor?.item && (
              <>
                <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                  <span className="font-bold px-2 py-0.5 rounded-full bg-slate-800">{editor.item.subject}</span>
                  <span className="font-bold px-2 py-0.5 rounded-full bg-slate-800">{editor.item.topic}</span>
                  <span className="font-bold px-2 py-0.5 rounded-full bg-slate-800">{editor.item.klass}</span>
                  <span className="font-bold px-2 py-0.5 rounded-full bg-slate-800">{editor.item.examType}</span>
                </div>
                <p className="text-[11px] text-slate-500">Subject, topic and class are edited on the Import & edit tab, where the guides live.</p>
                <textarea value={editor.item.text} onChange={(e) => setEditorField('text', e.target.value)} rows={4} className={inputCls} />
                {String(editor.item.type || 'mcq') === 'essay' ? (
                  <>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Marking guide (what a complete answer covers)</p>
                      <textarea value={editor.item.markingGuide || ''} onChange={(e) => setEditorField('markingGuide', e.target.value)} rows={6} className={inputCls} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Marks</p>
                        <input type="number" min={1} max={100} value={String(editor.item.marks ?? '')} onChange={(e) => setEditorField('marks', e.target.value === '' ? null : Number(e.target.value))} className={inputCls} />
                      </div>
                      {kind !== 'mock' && (
                      <select value={String(editor.item.difficulty)} onChange={(e) => setEditorField('difficulty', e.target.value)} className={inputCls}>
                        <option value="easy">Easy</option>
                        <option value="hard">Hard</option>
                      </select>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 self-center">Status: {editor.item.status}</p>
                  </>
                ) : (
                  <>
                    {['A', 'B', 'C', 'D'].map((k) => {
                      const opt = (editor.item.options || []).find((o: any) => o.key === k);
                      return (
                        <div key={k} className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-500 w-4">{k}</span>
                          <input
                            value={opt?.text || ''}
                            onChange={(e) => setEditorField('options', (editor.item.options || []).map((o: any) => (o.key === k ? { ...o, text: e.target.value } : o)))}
                            className={inputCls}
                          />
                        </div>
                      );
                    })}
                    <div className="grid grid-cols-2 gap-2">
                      <select value={editor.item.correct} onChange={(e) => setEditorField('correct', e.target.value)} className={inputCls}>
                        {['A', 'B', 'C', 'D'].map((k) => <option key={k} value={k}>Correct: {k}</option>)}
                      </select>
                      {kind !== 'mock' && (
                      <select value={String(editor.item.difficulty)} onChange={(e) => setEditorField('difficulty', e.target.value)} className={inputCls}>
                        <option value="easy">Easy</option>
                        <option value="hard">Hard</option>
                      </select>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {kind !== 'mock' && (
                      <select value={String(editor.item.year ?? '')} onChange={(e) => setEditorField('year', e.target.value === '' ? '' : Number(e.target.value))} className={inputCls}>
                        <option value="">No year</option>
                        {BANK_YEARS.map((y: number) => <option key={y} value={y}>{y}</option>)}
                      </select>
                      )}
                      <p className="text-[11px] text-slate-500 self-center">Status: {editor.item.status}</p>
                    </div>
                  </>
                )}
                <select value={editor.item.use || 'both'} onChange={(e) => setEditorField('use', e.target.value)} className={inputCls}>
                  <option value="both">Serves: practice and assessments</option>
                  <option value="practice">Practice only</option>
                  <option value="assessment">Assessments only</option>
                </select>
                {String(editor.item.type || 'mcq') !== 'essay' && (
                  <textarea value={editor.item.explanation || ''} onChange={(e) => setEditorField('explanation', e.target.value)} rows={3} placeholder="Explanation (optional)" className={inputCls} />
                )}
                {editorError && <p className="text-sm text-red-300">{editorError}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button onClick={saveEditor} disabled={saving} className={btnPrimary}>{saving ? 'Saving...' : 'Save changes'}</button>
                  {confirmRemove ? (
                    <button onClick={removeQuestion} disabled={saving} className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold min-h-[44px]">Confirm remove</button>
                  ) : (
                    <button onClick={() => setConfirmRemove(true)} disabled={saving} className={btnGhost}>
                      <Trash2 className="w-4 h-4" /> Remove
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">Saving a published question marks it as a change the next publish picks up.</p>
              </>
            )}
          </div>
        </div>
      )}

      {emptyPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 overflow-y-auto p-4" onClick={() => { if (!bulkBusy) setEmptyPreview(null); }}>
          <div className="max-w-md mx-auto mt-16 rounded-2xl border border-red-500/40 bg-slate-900 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <p className="font-bold text-white">Empty the removed bin</p>
            <p className="text-sm text-red-200">{emptyPreview.note}</p>
            <p className="text-sm text-slate-300">{emptyPreview.total} questions will be permanently deleted.</p>
            {(emptyPreview.samples || []).length > 0 && (
              <ul className="text-xs text-slate-500 space-y-1">
                {(emptyPreview.samples as string[]).map((t, i) => <li key={i} className="truncate">- {t}</li>)}
              </ul>
            )}
            <input value={emptyTyped} onChange={(e) => setEmptyTyped(e.target.value)} placeholder="Type EMPTY REMOVED" className={inputCls} />
            <div className="flex flex-wrap gap-2">
              <button className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold min-h-[44px] disabled:opacity-50"
                disabled={bulkBusy || emptyTyped.trim() !== 'EMPTY REMOVED'} onClick={runEmpty}>
                {bulkBusy ? 'Deleting...' : 'Permanently delete'}
              </button>
              <button className={btnGhost} disabled={bulkBusy} onClick={() => setEmptyPreview(null)}>Cancel</button>
            </div>
            {bulkMsg && <p className="text-sm text-orange-200">{bulkMsg}</p>}
          </div>
        </div>
      )}

      {topicsOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 overflow-y-auto p-4" onClick={() => { if (!bulkBusy) setTopicsOpen(false); }}>
          <div className="max-w-md mx-auto mt-16 rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <p className="font-bold text-white">Manage topics</p>
            <select value={topicSubject} onChange={(e) => { setTopicSubject(e.target.value); setTopicFrom(''); setTopicPreview(null); }} className={inputCls}>
              {(tree?.subjects || []).map((s: any) => <option key={s.key} value={s.key}>{s.label} ({s.total})</option>)}
            </select>
            <select value={topicFrom} onChange={(e) => { setTopicFrom(e.target.value); setTopicPreview(null); }} className={inputCls}>
              <option value="">Choose the topic to change</option>
              {(((tree?.subjects || []).find((s: any) => s.key === topicSubject)?.topics) || []).map((t: any) => (
                <option key={t.key} value={t.key}>{t.label} ({t.total})</option>
              ))}
            </select>
            <div className="flex gap-2 text-sm">
              <button onClick={() => { setTopicMode('rename'); setTopicPreview(null); }}
                className={`flex-1 px-3 py-2 rounded-xl border font-semibold ${topicMode === 'rename' ? 'border-orange-500/50 bg-orange-500/15 text-orange-200' : 'border-slate-700 text-slate-400'}`}>Rename</button>
              <button onClick={() => { setTopicMode('merge'); setTopicPreview(null); }}
                className={`flex-1 px-3 py-2 rounded-xl border font-semibold ${topicMode === 'merge' ? 'border-orange-500/50 bg-orange-500/15 text-orange-200' : 'border-slate-700 text-slate-400'}`}>Merge into another</button>
            </div>
            {topicMode === 'rename' ? (
              <input value={topicNewName} onChange={(e) => setTopicNewName(e.target.value)} placeholder="New topic name" className={inputCls} />
            ) : (
              <select value={topicInto} onChange={(e) => { setTopicInto(e.target.value); setTopicPreview(null); }} className={inputCls}>
                <option value="">Merge into</option>
                {(((tree?.subjects || []).find((s: any) => s.key === topicSubject)?.topics) || []).filter((t: any) => t.key !== topicFrom).map((t: any) => (
                  <option key={t.key} value={t.key}>{t.label} ({t.total})</option>
                ))}
              </select>
            )}
            <div className="flex flex-wrap gap-2">
              <button className={btnGhost} disabled={bulkBusy || !topicFrom || (topicMode === 'rename' ? !topicNewName.trim() : !topicInto)} onClick={runTopicPreview}>Preview</button>
              {topicPreview && (
                <button className={btnPrimary} disabled={bulkBusy} onClick={runTopicChange}>{bulkBusy ? 'Working...' : 'Confirm'}</button>
              )}
              <button className={btnGhost} disabled={bulkBusy} onClick={() => setTopicsOpen(false)}>Close</button>
            </div>
            {topicPreview && (
              <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-sm text-slate-300 space-y-1">
                <p>{topicPreview.note}</p>
                <p className="text-xs text-slate-500">Runs in chunks of 200 so big topics cannot hit a time limit.</p>
              </div>
            )}
            {topicMsg && <p className="text-sm text-orange-200">{topicMsg}</p>}
          </div>
        </div>
      )}

      {setupPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 overflow-y-auto p-4" onClick={() => { if (!setupBusy) setSetupPreview(null); }}>
          <div className="max-w-md mx-auto mt-16 rounded-2xl border border-amber-500/40 bg-slate-900 p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <p className="font-bold text-white">{setupStage === 'backfill' ? 'Backfill preview' : 'Recount preview'}</p>
            <p className="text-sm text-slate-300">{String(setupPreview.note || '')}</p>
            {setupStage === 'backfill' && (
              <p className="text-sm text-slate-300">
                {Number(setupPreview.total) || 0} questions in this stream, {Number(setupPreview.needing) || 0} need search keys.
                {Number(setupPreview.dupGroups) || 0} duplicate group{Number(setupPreview.dupGroups) === 1 ? '' : 's'} in the whole stream.
              </p>
            )}
            {setupStage === 'recount' && (
              <div className="text-xs text-slate-400 space-y-1">
                {((setupPreview.diffs || []) as string[]).length === 0
                  ? <p>No differences found; the recount just rebuilds and refreshes the counters.</p>
                  : ((setupPreview.diffs || []) as string[]).map((d, i) => <p key={i}>- {d}</p>)}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary} disabled={setupBusy} onClick={() => runSetupStage(setupStage || 'recount')}>
                {setupBusy ? 'Working...' : 'Confirm'}
              </button>
              <button className={btnGhost} disabled={setupBusy} onClick={() => setSetupPreview(null)}>Cancel</button>
            </div>
            {setupMsg && <p className="text-sm text-orange-200">{setupMsg}</p>}
          </div>
        </div>
      )}
    </div>
  );
};

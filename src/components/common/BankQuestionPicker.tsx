// Batch 235: the question-bank picker inside the assessment composer. Reads
// only assessment-or-both bank questions the composer already fetched; the
// tutor ticks rows or taps auto-pick for a balanced random draw.
import React from 'react';
import { Library, Loader2, RefreshCw } from 'lucide-react';
import { autoPickFromBank, toQuizQuestions, type BankSourceQuestion } from '../../utils/bankPick';
import type { QuizQuestion } from '../../types';

interface Props {
  subjectName: string;
  questions: BankSourceQuestion[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  topicFilter: string;
  questionCount: number;
  usedTexts: string[];
  onAdd: (qs: QuizQuestion[]) => void;
}

export const BankQuestionPicker: React.FC<Props> = ({ subjectName, questions, loading, error, onRetry, topicFilter, questionCount, usedTexts, onAdd }) => {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [examFilter, setExamFilter] = React.useState('');
  const examOptions = React.useMemo(() => {
    const seen: string[] = [];
    questions.forEach((q) => { const e = (q.examType || '').trim(); if (e && !seen.includes(e)) seen.push(e); });
    return seen;
  }, [questions]);
  const list = React.useMemo(() => {
    let out = examFilter ? questions.filter((q) => (q.examType || '').trim() === examFilter) : questions;
    if (topicFilter) out = out.filter((q) => (q.topic || 'General') === topicFilter);
    return out;
  }, [questions, examFilter, topicFilter]);
  const shown = list.slice(0, 60);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const addSelected = () => {
    if (selected.size === 0) return;
    const picked = questions.filter((q) => selected.has(q.id));
    onAdd(toQuizQuestions(picked) as QuizQuestion[]);
    setSelected(new Set());
  };

  const autoPick = () => {
    const picked = autoPickFromBank(list, questionCount || 10, usedTexts);
    if (picked.length === 0) return;
    onAdd(toQuizQuestions(picked) as QuizQuestion[]);
    setSelected(new Set());
  };

  if (!subjectName) {
    return (
      <div className="p-5 bg-slate-50 border border-slate-100 rounded-2xl">
        <p className="text-[11px] font-bold text-slate-500">Pick a subject above to browse the question bank.</p>
      </div>
    );
  }

  return (
    <div className="p-5 bg-slate-50 border border-slate-100 rounded-2xl space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Library className="w-4 h-4 text-slate-500" />
          <span className="font-black text-slate-700 uppercase tracking-widest text-[10px]">Question bank · {subjectName}</span>
        </div>
        {topicFilter && <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">{topicFilter}</span>}
      </div>
      {examOptions.length > 0 && (
        <div className="flex items-center gap-2">
          <select
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            className="text-[11px] font-bold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5"
          >
            <option value="">All exams</option>
            {examOptions.map((e) => (
              <option key={e} value={e}>{e === 'jamb' ? 'JAMB' : e === 'waec_neco' ? 'WAEC & NECO' : e}</option>
            ))}
          </select>
          <span className="text-[10px] font-bold text-slate-400">{list.length} question{list.length === 1 ? '' : 's'}</span>
        </div>
      )}
      {loading && (
        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-bold"><Loader2 className="w-4 h-4 animate-spin" /> Loading the bank...</div>
      )}
      {!loading && error && (
        <div className="flex items-center gap-2">
          <p className="text-[11px] text-red-500 font-bold">{error}</p>
          <button type="button" onClick={onRetry} className="text-[10px] font-black uppercase text-slate-600 hover:underline flex items-center gap-1"><RefreshCw className="w-3 h-3" /> Retry</button>
        </div>
      )}
      {!loading && !error && questions.length === 0 && (
        <p className="text-[11px] text-slate-500 font-bold">No questions in the bank for {subjectName} yet.</p>
      )}
      {!loading && !error && questions.length > 0 && list.length === 0 && (
        <p className="text-[11px] text-slate-500 font-bold">No bank questions under "{topicFilter}".</p>
      )}
      {shown.length > 0 && (
        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {shown.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => toggle(q.id)}
              className={`w-full text-left px-3 py-2.5 rounded-xl border-2 flex items-start gap-2.5 transition-all ${selected.has(q.id) ? 'border-orange-500 bg-orange-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
            >
              <span className={`mt-0.5 w-4 h-4 shrink-0 rounded-md border-2 flex items-center justify-center ${selected.has(q.id) ? 'bg-orange-500 border-orange-500' : 'border-slate-300 bg-white'}`}>
                {selected.has(q.id) && <span className="text-white text-[9px] font-black">✓</span>}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[12px] font-semibold text-slate-800 leading-snug">{q.text.length > 140 ? `${q.text.slice(0, 140)}…` : q.text}</span>
                <span className="block text-[9px] font-black uppercase tracking-widest text-slate-400 mt-0.5">{q.topic || 'General'}</span>
              </span>
            </button>
          ))}
          {list.length > shown.length && (
            <p className="text-[10px] font-bold text-slate-400 pt-1">Showing the first 60. Narrow by topic above to see the rest.</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={selected.size === 0} onClick={addSelected} className={`px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${selected.size === 0 ? 'bg-slate-100 text-slate-400' : 'bg-orange-600 text-white hover:bg-orange-700'}`}>
          Add selected ({selected.size})
        </button>
        <button type="button" disabled={list.length === 0} onClick={autoPick} className={`px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${list.length === 0 ? 'bg-slate-100 text-slate-400' : 'bg-slate-800 text-white hover:bg-slate-700'}`}>
          Auto-pick {questionCount || 10}
        </button>
      </div>
    </div>
  );
};

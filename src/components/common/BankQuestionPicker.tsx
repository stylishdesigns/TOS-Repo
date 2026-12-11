// Batch 238: the question-bank fetcher inside the assessment composer. Reads
// only assessment-or-both bank questions the composer already fetched; the
// question list is never shown. The tutor picks subject, topic and question
// count, then taps Fetch: a random draw from the bank lands straight in the
// preview section. Batch 287: the bank holds essay questions too, and essay
// rows rebuild through the same block parser the paste flow uses. Batch 901:
// the All / Objective / Essay pills and the combined count line are gone -
// the assessment mode toggle above (MCQ / Essay / Both) is the only kind
// control: MCQ draws objective questions only, Essay draws essays only, Both
// mixes. Fetch Another Set redraws, avoiding the set just fetched while the
// fresh pool lasts (the centre's already-used texts stay avoided first, same
// as before).
import React from 'react';
import { Library, Loader2, RefreshCw, X } from 'lucide-react';
import { autoPickFromBank, toComposerQuestions, type BankSourceQuestion } from '../../utils/bankPick';
import { buildEssayQuestionFromBlock } from '../../utils/essay';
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
  onFetch: (qs: QuizQuestion[]) => void;
  // Batch 243: clearing a fetched set empties the composer's preview, so a new
  // draw starts clean.
  onClear?: () => void;
  // Batch 901: the kind the assessment mode toggle above selected. 'mcq'
  // draws objective questions only, 'essay' draws essays only, 'both' mixes.
  kind: 'mcq' | 'essay' | 'both';
}

export const BankQuestionFetcher: React.FC<Props> = ({ subjectName, questions, loading, error, onRetry, topicFilter, questionCount, usedTexts, onFetch, onClear, kind }) => {
  const [lastDrawn, setLastDrawn] = React.useState<string[]>([]);
  // Batch 269: a Fetch press that draws nothing must say so. The old bare
  // return left the form silent, which read as a broken page.
  const [noFresh, setNoFresh] = React.useState(false);
  React.useEffect(() => { setNoFresh(false); }, [subjectName, topicFilter, kind]);

  const isEssayRow = (q: BankSourceQuestion) => String(q.type || 'mcq').trim().toLowerCase() === 'essay';

  const pool = React.useMemo(() => {
    let rows = questions;
    if (topicFilter) rows = rows.filter((q) => (q.topic || 'General') === topicFilter);
    if (kind === 'essay') rows = rows.filter(isEssayRow);
    else if (kind === 'mcq') rows = rows.filter((q) => !isEssayRow(q));
    return rows;
  }, [questions, topicFilter, kind]);

  const drawCount = Math.max(1, Math.min(questionCount || 10, pool.length));

  const fetchSet = () => {
    if (loading || pool.length === 0) return;
    const picked = autoPickFromBank(pool, questionCount || 10, [...usedTexts, ...lastDrawn]);
    if (picked.length === 0) { setNoFresh(true); return; }
    setNoFresh(false);
    setLastDrawn(picked.map((q) => String(q.text || '').trim()));
    onFetch(toComposerQuestions(picked, buildEssayQuestionFromBlock));
  };

  const clearSet = () => {
    onClear?.();
    setLastDrawn([]);
    setNoFresh(false);
  };

  if (!subjectName) {
    return (
      <div className="p-5 bg-slate-50 border border-slate-100 rounded-2xl">
        <p className="text-[11px] font-bold text-slate-500">Pick a subject above to draw from the question bank.</p>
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
      {!loading && !error && questions.length > 0 && pool.length === 0 && (
        <p className="text-[11px] text-slate-500 font-bold">
          No {kind === 'essay' ? 'essay' : kind === 'mcq' ? 'objective' : ''} questions in the bank{topicFilter ? ` under "${topicFilter}"` : ` for ${subjectName}`} yet.
        </p>
      )}
      {!loading && !error && noFresh && pool.length > 0 && (
        <p className="text-[11px] text-slate-500 font-bold">
          Every bank question for {subjectName} is already drawn. Clear the fetched set or pick another subject.
        </p>
      )}
      {!loading && !error && !noFresh && pool.length > 0 && (
        <>
          <button
            type="button"
            onClick={fetchSet}
            disabled={loading}
            className="w-full py-3 rounded-xl bg-orange-500 text-white font-black uppercase tracking-widest text-[10px] shadow-md hover:bg-orange-600 transition-all disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {lastDrawn.length > 0 ? `Fetch Another ${drawCount} Question${drawCount === 1 ? '' : 's'}` : `Fetch ${drawCount} Question${drawCount === 1 ? '' : 's'}`}
          </button>
          {lastDrawn.length > 0 && onClear && (
            <button
              type="button"
              onClick={clearSet}
              className="w-full py-2 rounded-xl bg-white text-slate-600 border border-slate-200 font-black uppercase tracking-widest text-[10px] hover:bg-slate-100 transition-all flex items-center justify-center gap-2"
            >
              <X className="w-3.5 h-3.5" />
              Clear fetched questions
            </button>
          )}
        </>
      )}
    </div>
  );
};

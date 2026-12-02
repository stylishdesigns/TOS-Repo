import React, { useState } from 'react';
import { Archive, RotateCcw } from 'lucide-react';
import { useApp } from '../../context/AppContext';

/**
 * Archived exam programs (batch 117): when a facility archives a program
 * (its status in the edit form), the program moves here with its real
 * numbers instead of vanishing. Archived programs stay on every student
 * already enrolled in them, but they disappear from every enrolment picker,
 * so new students can no longer see or add themselves to them. Restore
 * returns the program to the active list.
 */
export const ArchivedProgrammesTab: React.FC = () => {
  const { programmes, updateProgramme, addToast } = useApp();
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const archived = programmes.filter((p) => p.status === 'Archived');

  const restore = async (p: { id: string; name: string }) => {
    setRestoringId(p.id);
    try {
      await updateProgramme(p.id, { status: 'Active' });
      addToast({ type: 'success', title: `${p.name} restored to the active programs.` });
    } catch {
      addToast({ type: 'error', title: 'Restoring the program failed. Try again.' });
    } finally {
      setRestoringId(null);
    }
  };

  if (archived.length === 0) {
    return (
      <div className="bg-white p-12 rounded-xl border border-slate-200/90 text-center space-y-3 animate-in fade-in duration-200">
        <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mx-auto">
          <Archive className="w-6 h-6" />
        </div>
        <h3 className="font-bold text-slate-800 text-base">No Archived Exam Programs Yet</h3>
        <p className="text-[13px] text-slate-700 max-w-md mx-auto">
          When an exam program closes, it is archived here with its real numbers: candidates enrolled, session and archive date.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500 max-w-2xl">
        Archived programs are kept away from new students: no new student can see or add them. Students already
        enrolled keep the program, their fees and their subjects exactly as they are.
      </p>
      {archived.map((p) => (
        <div key={p.id} className="bg-white p-4 rounded-xl border border-slate-200/90 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-bold text-slate-900 text-sm truncate">{p.name}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {p.category}
              {' \u00b7 '}
              {p.enrolledStudents} candidate{p.enrolledStudents === 1 ? '' : 's'} enrolled
              {p.startDate ? ` \u00b7 from ${p.startDate}` : ''}
              {p.endDate ? ` to ${p.endDate}` : ''}
            </p>
          </div>
          <button
            onClick={() => restore(p)}
            disabled={restoringId === p.id}
            className="shrink-0 px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center space-x-1.5 cursor-pointer transition-all disabled:opacity-60"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{restoringId === p.id ? 'Restoring\u2026' : 'Restore'}</span>
          </button>
        </div>
      ))}
    </div>
  );
};

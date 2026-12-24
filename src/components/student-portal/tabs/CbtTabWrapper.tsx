import React, { useEffect, useState } from 'react';
import { Student, StudentResult } from '../../../types';
import { StudentPractice } from './StudentPractice';
import { PracticeAnalytics } from './PracticeAnalytics';
import { StudentMockTab } from './StudentMockTab';
import { useApp } from '../../../context/AppContext';
import type { PracticeReviewRequest } from './practiceReview';

interface CbtTabWrapperProps {
  // Batch 1056: the mock result page hides the facility name in the portal
  // header; the tab signals when it opens and closes.
  onMockReviewActive?: (active: boolean) => void;
  student: Student;
  subPage: 'mock' | 'practice';
  onSubPageChange: (subPage: 'mock' | 'practice') => void;
  mockView: 'mock' | 'leaderboard';
  onMockViewChange: (view: 'mock' | 'leaderboard') => void;
  practiceView: 'practice' | 'analytics';
  onPracticeViewChange: (view: 'practice' | 'analytics') => void;
  onHideBottomNav?: (hide: boolean) => void;
  cbtSubjectFilter?: string | null;
  cbtReviewTarget?: {
    result: StudentResult;
    source: 'performance_assessment';
  } | null;
  onExitReview?: () => void;
  onGoToProfile?: () => void;
}

export const CbtTabWrapper: React.FC<CbtTabWrapperProps> = ({
  student,
  subPage,
  onSubPageChange,
  mockView,
  onMockViewChange,
  practiceView,
  onPracticeViewChange,
  onHideBottomNav,
  cbtSubjectFilter,
  cbtReviewTarget,
  onExitReview,
  onGoToProfile,
  onMockReviewActive,
}) => {
  const { bgTheme } = useApp();
  const dark = bgTheme === 'dark';

  // Batch 125: the Practice | Analytics toggle stands down while a practice
  // session is live, so nothing can pull the student out mid-session.
  const [practiceSessionActive, setPracticeSessionActive] = useState(false);
  // Batch 1042: the toggle stands down while the review page is open too.
  const [practiceReviewOpen, setPracticeReviewOpen] = useState(false);
  // Batch 916: the Mock | Leaderboard toggle stands down while a mock
  // session is live, so nothing can pull the student out mid-exam. The
  // facility name above stays. Batch 320: the result page stands it down
  // too, so a student reading their outcome reads it without the toggle.
  const [mockSessionActive, setMockSessionActive] = useState(false);
  // Batch 168: both screens stay mounted once visited, so the screen a
  // student leaves is exactly the screen they come back to. Analytics mounts
  // lazily on its first visit so its summary fetch never runs before the
  // student opens it.
  const [analyticsMounted, setAnalyticsMounted] = useState(false);
  // A Review tap in Analytics hands the stored session over; switching to the
  // practice view renders it on the review screen.
  const [reviewRequest, setReviewRequest] = useState<PracticeReviewRequest | null>(null);

  useEffect(() => {
    if (practiceView === 'analytics') setAnalyticsMounted(true);
  }, [practiceView]);

  if (subPage === 'mock') {
    return (
      <div className="space-y-3">
        {/* Top Segmented Control: Mock | Leaderboard (hidden while a mock
            session or the result page is up) */}
        {!mockSessionActive && <div className="px-4 pt-3 max-w-lg mx-auto">
          <div className={`${dark ? 'bg-slate-800/90 p-1 border border-slate-700 shadow-2xs grid grid-cols-2 gap-1' : 'bg-white rounded-[14px] p-1 border border-[#E2E8F0] shadow-2xs grid grid-cols-2 gap-1'}`}>
            <button
              type="button"
              onClick={() => onMockViewChange('mock')}
              className={`h-10 rounded-[10px] text-xs font-extrabold transition-all flex items-center justify-center cursor-pointer ${
                mockView === 'mock'
                  ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-xs'
                  : dark ? 'text-slate-300' : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Mock
            </button>
            <button
              type="button"
              onClick={() => onMockViewChange('leaderboard')}
              className={`h-10 rounded-[10px] text-xs font-extrabold transition-all flex items-center justify-center cursor-pointer ${
                mockView === 'leaderboard'
                  ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-xs'
                  : dark ? 'text-slate-300' : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Leaderboard
            </button>
          </div>
        </div>}

        <StudentMockTab
          key={mockView}
          initialTab={mockView === 'leaderboard' ? 'board' : 'today'}
          onGoToProfile={onGoToProfile}
          student={student}
          onHideBottomNav={(hide) => {
            // Hold the PWA auto-reload while an exam screen is up.
            try { sessionStorage.setItem('tos:defer-pwa-reload', hide ? '1' : '0'); } catch {}
            onHideBottomNav?.(hide);
          }}
          onSessionActiveChange={setMockSessionActive}
          onReviewActiveChange={onMockReviewActive}
        />
      </div>
    );
  }

  // Practice sub-page with Practice | Analytics toggle
  return (
    <div className="space-y-3">
      {/* Top Segmented Control: Practice | Analytics (hidden while a
          practice session is live) */}
      {!practiceSessionActive && !practiceReviewOpen ? (
      <div className="px-4 pt-3 max-w-lg mx-auto">
        <div className={`${dark ? 'bg-slate-800/90 p-1 border border-slate-700 shadow-2xs grid grid-cols-2 gap-1' : 'bg-white rounded-[14px] p-1 border border-[#E2E8F0] shadow-2xs grid grid-cols-2 gap-1'}`}>
          <button
            type="button"
            onClick={() => onPracticeViewChange('practice')}
            className={`h-10 rounded-[10px] text-xs font-extrabold transition-all flex items-center justify-center cursor-pointer ${
              practiceView === 'practice'
                ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-xs'
                : dark ? 'text-slate-300' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Practice
          </button>
          <button
            type="button"
            onClick={() => onPracticeViewChange('analytics')}
            className={`h-10 rounded-[10px] text-xs font-extrabold transition-all flex items-center justify-center cursor-pointer ${
              practiceView === 'analytics'
                ? 'bg-[var(--brand,#0F172A)] text-[var(--on-brand,#fff)] shadow-xs'
                : dark ? 'text-slate-300' : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Analytics
          </button>
        </div>
      </div>
      ) : null}

      <div className="p-4 sm:p-5 max-w-lg mx-auto space-y-4">
        {/* Batch 168: the inactive screen hides instead of unmounting, so
            setup choices, an open dropdown and the current step all survive
            the trip to Analytics and back. */}
        <div className={practiceView === 'practice' ? 'animate-in fade-in duration-300' : 'hidden'}>
          <StudentPractice
            student={student}
            active={practiceView === 'practice'}
            initialSubject={cbtSubjectFilter}
            onHideBottomNav={(hide) => {
              // Hold the PWA auto-reload while a practice session is up.
              try { sessionStorage.setItem('tos:defer-pwa-reload', hide ? '1' : '0'); } catch {}
              onHideBottomNav?.(hide);
            }}
            onSessionActiveChange={setPracticeSessionActive}
            reviewRequest={reviewRequest}
            onReviewOpened={() => setReviewRequest(null)}
            onReviewActiveChange={setPracticeReviewOpen}
            onExitReview={() => {
              // Batch 1042: the review's back button leads back to Analytics.
              setPracticeReviewOpen(false);
              onPracticeViewChange('analytics');
            }}
          />
        </div>
        {analyticsMounted ? (
          <div className={practiceView === 'analytics' ? 'animate-in fade-in duration-300' : 'hidden'}>
            <PracticeAnalytics
              student={student}
              active={practiceView === 'analytics'}
              onStartPractice={() => onPracticeViewChange('practice')}
              onReviewPractice={(record) => {
                setReviewRequest(record);
                onPracticeViewChange('practice');
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
};

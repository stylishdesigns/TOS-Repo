import React, { useEffect, useRef, useState } from 'react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { WifiOff } from 'lucide-react';

// Brief offline notice (batch 212): the moment the data connection drops the
// toast slides in, says only "Offline Mode", and clears itself a few seconds
// later. Nothing stays pinned to the screen while offline, and there is no
// cached-data line is gone. Opening the app already offline flashes it once.
const SHOW_MS = 3500;
const EXIT_MS = 240;

type Phase = 'hidden' | 'in' | 'out';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [phase, setPhase] = useState<Phase>('hidden');
  const prevOnline = useRef<boolean | null>(null);

  useEffect(() => {
    const firstRead = prevOnline.current === null;
    const dropped = prevOnline.current === true && isOnline === false;
    prevOnline.current = isOnline;
    if (!isOnline && (dropped || firstRead)) {
      setPhase('in');
      const t1 = setTimeout(() => setPhase('out'), SHOW_MS);
      const t2 = setTimeout(() => setPhase('hidden'), SHOW_MS + EXIT_MS);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
  }, [isOnline]);

  if (isOnline || phase === 'hidden') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 sm:bottom-4 left-1/2 z-[70]"
    >
      <style>{`@keyframes tosOfflineIn { from { opacity: 0; transform: translate(-50%, 14px); } to { opacity: 1; transform: translate(-50%, 0); } } @keyframes tosOfflineOut { from { opacity: 1; transform: translate(-50%, 0); } to { opacity: 0; transform: translate(-50%, 10px); } }`}</style>
      <div
        className="flex items-center gap-2.5 rounded-2xl bg-slate-900/95 text-white px-4 py-2.5 shadow-2xl border border-amber-500/40 backdrop-blur-md"
        style={{
          animation:
            phase === 'in'
              ? 'tosOfflineIn .24s ease-out both'
              : 'tosOfflineOut .24s ease-in both',
        }}
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500" />
        </span>
        <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="text-xs font-bold text-slate-100 whitespace-nowrap">
          Offline Mode
        </span>
      </div>
    </div>
  );
};

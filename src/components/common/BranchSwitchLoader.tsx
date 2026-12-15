import React from 'react';
import { Loader2 } from 'lucide-react';

// Batch 328: the branch switch loader. A switch is a real reload, so this
// covers the screen with the name of the branch being entered while the app
// rebuilds inside it. It carries the branch's own colour, never the
// platform's, and disappears once the fresh app holds its roster again.
export const BranchSwitchLoader: React.FC<{ name: string | null; accent?: string }> = ({ name, accent }) => {
  if (!name) return null;
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white" role="status" aria-live="polite">
      <Loader2 className="w-8 h-8 animate-spin" style={{ color: accent || '#334155' }} />
      <p className="mt-4 text-sm font-semibold text-slate-700">Switching to {name}…</p>
    </div>
  );
};

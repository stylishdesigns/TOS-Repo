import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useScrollLock } from '../../hooks/useScrollLock';

interface ProofViewerProps {
  url: string;
  onClose: () => void;
  title?: string;
}

// Batch 209: payment proofs are read inside the app, never as a jump out to
// the media host. A full-screen overlay renders the stored proof image with
// a close control; a proof that will not render (a PDF or a missing file)
// says so instead of leaving a blank screen.
export const ProofViewer: React.FC<ProofViewerProps> = ({ url, onClose, title = 'Proof of payment' }) => {
  useScrollLock(true);
  const [failed, setFailed] = useState(false);
  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/95 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between p-4 shrink-0" onClick={(e) => e.stopPropagation()}>
        <p className="text-[11px] font-black uppercase tracking-widest text-white/80">{title}</p>
        <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white" aria-label="Close proof">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-auto p-4 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {failed ? (
          <p className="text-xs font-bold text-white/80 text-center max-w-xs">
            This proof could not be shown here. It may be a PDF or no longer available.
          </p>
        ) : (
          <img src={url} alt="Payment proof" className="max-w-full max-h-full rounded-xl object-contain" onError={() => setFailed(true)} />
        )}
      </div>
    </div>
  );
};

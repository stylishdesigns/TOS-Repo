import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, RotateCcw, Loader2, RefreshCw, Check } from 'lucide-react';
import { api, Card } from './tosShared';

interface TrashItem {
  id: string;
  subject: string;
  topic: string;
  examType: string;
  prevStatus: string;
  text: string;
  removedAt: string;
  ageDays: number;
  daysLeft: number;
}

const KINDS = [
  { id: 'practice', label: 'Practice' },
  { id: 'mock', label: 'Mock' },
] as const;

/**
 * Batch 145: the question trash bin. Every question removed from a bank,
 * drafts included, waits here for 30 days with a one-tap restore; anything
 * older than 30 days is purged for good. The purge runs whenever this bin
 * opens (up to 200 per pass), so a large bin empties itself over repeated
 * opens. Nothing in here is gone before its 30 days are up.
 */
export const TosTrash: React.FC = () => {
  const [kind, setKind] = useState<'practice' | 'mock'>('practice');
  const [items, setItems] = useState<TrashItem[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const d: any = await api(`/api/tos/questionbank/trash?kind=${kind}`);
      setItems(Array.isArray(d?.items) ? d.items : []);
      setPicked(new Set());
      if (Number(d?.purged) > 0) setMsg(`Purged ${d.purged} question${Number(d.purged) === 1 ? '' : 's'} past the 30 days.`);
      else setMsg('');
    } catch (e: any) {
      setErr(e?.message || 'Loading the trash failed.');
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => { load(); }, [load]);

  const toggle = (id: string) => {
    setPicked((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const restore = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy('restore');
    setErr('');
    try {
      const d: any = await api('/api/tos/questionbank/trash/restore', { method: 'POST', body: { kind, ids } });
      await load();
      setMsg(`Restored ${d?.restored ?? ids.length} question${(d?.restored ?? ids.length) === 1 ? '' : 's'} back to the library.`);
    } catch (e: any) {
      setErr(e?.message || 'Restore failed.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Card title="Question trash bin">
      <div className="space-y-3">
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Every question deleted from a bank waits here 30 days, then is deleted for good. Restore with one tap at any point before that. The purge runs each time this bin opens.
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          {KINDS.map((k) => (
            <button
              key={k.id}
              onClick={() => setKind(k.id)}
              className={`h-8 px-3 rounded-lg text-[11px] font-bold transition-colors ${kind === k.id ? 'bg-orange-600 text-white' : 'border border-white/10 bg-white/5 text-slate-300 hover:text-white'}`}
            >
              {k.label}
            </button>
          ))}
          <button
            onClick={load}
            title="Open the trash again: the purge for anything past 30 days runs on every open"
            className="ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-[11px] font-bold text-slate-300 hover:text-white hover:bg-white/10"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {picked.size > 0 && (
            <button
              onClick={() => restore(Array.from(picked))}
              disabled={busy === 'restore'}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy === 'restore' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              Restore selected ({picked.size})
            </button>
          )}
        </div>
        {msg && <p className="text-[11px] text-emerald-300">{msg}</p>}
        {err && <p className="text-[11px] text-rose-300">{err}</p>}
        <div className="space-y-1.5 max-h-[60vh] overflow-y-auto">
          {loading && <p className="text-xs text-slate-500 py-2">Loading the trash…</p>}
          {!loading && !items.length && (
            <p className="text-xs text-slate-500 py-2 flex items-center gap-1.5">
              <Trash2 className="w-3.5 h-3.5" /> The bin is empty. Nothing is waiting to be restored or purged.
            </p>
          )}
          {!loading && items.map((q) => (
            <button
              key={q.id}
              onClick={() => toggle(q.id)}
              className={`w-full text-left rounded-xl border px-3 py-2 transition-colors ${picked.has(q.id) ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-4 h-4 rounded-md border shrink-0 grid place-items-center ${picked.has(q.id) ? 'bg-emerald-500 border-emerald-400' : 'border-white/25'}`}
                  aria-hidden="true"
                >
                  {picked.has(q.id) && <Check className="w-3 h-3 text-white" />}
                </span>
                <span className="text-xs font-bold text-white flex-1 truncate">
                  {q.subject}{q.topic ? ` · ${q.topic}` : ''}
                </span>
                {q.prevStatus === 'draft' && (
                  <span className="shrink-0 rounded-full bg-sky-500/15 border border-sky-500/30 px-1.5 h-5 inline-flex items-center text-[9px] font-black text-sky-300">WAS DRAFT</span>
                )}
                <span className="shrink-0 text-[10px] font-bold text-slate-300">
                  {q.daysLeft === 0 ? 'purges on next open' : `${q.daysLeft} day${q.daysLeft === 1 ? '' : 's'} left`}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 truncate pl-6">{q.text || '(no text)'}</p>
              <p className="text-[10px] text-slate-500 mt-0.5 pl-6">
                {q.examType.toUpperCase() || '—'}{q.removedAt ? ` · removed ${new Date(q.removedAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}` : ''}
              </p>
            </button>
          ))}
        </div>
        {!loading && items.length > 0 && (
          <p className="text-[10px] text-slate-500">
            Tap a question to select it, then Restore selected. Drafts used to be deleted outright; since this batch they wait here too, and a restore puts them back as drafts.
          </p>
        )}
      </div>
    </Card>
  );
};

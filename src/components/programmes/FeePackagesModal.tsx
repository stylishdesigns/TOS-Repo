import React, { useEffect, useState } from 'react';
import { Programme, ProgrammePackage } from '../../types';
import { X, Tag, Check, Pencil, Trash2, Plus } from 'lucide-react';

const naira = (n: number) => '\u20A6' + Math.floor(Number(n || 0)).toLocaleString('en-NG');

interface FeePackagesModalProps {
  open: boolean;
  onClose: () => void;
  programmes: Programme[];
  centreId?: string | null;
  onToast: (toast: { type: 'success' | 'error' | 'info'; title: string; message?: string }) => void;
}

// BATCH 116: the facility's fee packages. A package is a bundle price for
// students who sit an exact set of two or more exam programmes together: the
// admin ticks the programmes, sees their fee total, and sets the discounted
// price those students pay instead. Everything lives as data on the
// programmePackages collection through the /api/centre routes, never
// hard-coded, so an edit reaches every portal at once.
export const FeePackagesModal: React.FC<FeePackagesModalProps> = ({ open, onClose, programmes, centreId, onToast }) => {
  const [packages, setPackages] = useState<ProgrammePackage[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const activeProgrammes = programmes.filter((p) => p.status === 'Active');

  const load = React.useCallback(async () => {
    if (!centreId) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/centre/programme-packages?centreId=${encodeURIComponent(centreId)}`);
      const d = await r.json().catch(() => null);
      if (d && d.ok && Array.isArray(d.packages)) setPackages(d.packages as ProgrammePackage[]);
    } catch {
      // The list stays as-is; the next open retries.
    } finally {
      setLoading(false);
    }
  }, [centreId]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const startAdd = () => {
    setAdding(true);
    setEditingId(null);
    setPicked([]);
    setPrice('');
  };

  const startEdit = (pkg: ProgrammePackage) => {
    setAdding(true);
    setEditingId(pkg.id);
    setPicked(Array.isArray(pkg.programmeIds) ? [...pkg.programmeIds] : []);
    setPrice(String(pkg.packagePrice || ''));
  };

  const resetForm = () => {
    setAdding(false);
    setEditingId(null);
    setPicked([]);
    setPrice('');
  };

  const togglePick = (id: string) => {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // The running total of the ticked programmes' fees, shown live as the
  // admin ticks, before they type the discounted price underneath it.
  const runningTotal = activeProgrammes
    .filter((p) => picked.includes(p.id))
    .reduce((sum, p) => sum + (Number(p.fee) || 0), 0);

  const save = async () => {
    if (!centreId) return;
    if (picked.length < 2) {
      onToast({ type: 'error', title: 'Tick at least two exam programmes.' });
      return;
    }
    const parsed = Math.floor(Number(price));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      onToast({ type: 'error', title: 'Type the package price students will pay.' });
      return;
    }
    if (runningTotal > 0 && parsed >= runningTotal) {
      onToast({ type: 'error', title: 'The package price must be below the total fee of the ticked programmes.' });
      return;
    }
    setSaving(true);
    try {
      const url = editingId
        ? `/api/centre/programme-packages/${encodeURIComponent(editingId)}`
        : '/api/centre/programme-packages';
      const r = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ centreId, programmeIds: picked, packagePrice: parsed }),
      });
      const d = await r.json().catch(() => null);
      if (d && d.ok) {
        onToast({ type: 'success', title: editingId ? 'Fee package updated.' : 'Fee package saved.' });
        resetForm();
        await load();
      } else {
        onToast({ type: 'error', title: (d && d.error) || 'Saving the fee package failed.' });
      }
    } catch {
      onToast({ type: 'error', title: 'Saving the fee package failed.' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (pkg: ProgrammePackage) => {
    if (!centreId || !pkg.id) return;
    setSaving(true);
    try {
      const r = await fetch(`/api/centre/programme-packages/${encodeURIComponent(pkg.id)}`, { method: 'DELETE' });
      const d = await r.json().catch(() => null);
      if (d && d.ok) {
        onToast({ type: 'success', title: 'Fee package removed.' });
        if (editingId === pkg.id) resetForm();
        await load();
      } else {
        onToast({ type: 'error', title: (d && d.error) || 'Removing the fee package failed.' });
      }
    } catch {
      onToast({ type: 'error', title: 'Removing the fee package failed.' });
    } finally {
      setSaving(false);
      setConfirmId(null);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 max-h-[85vh] flex flex-col">
        <div className="flex items-start justify-between p-5 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-black text-slate-900 flex items-center space-x-2">
              <Tag className="w-5 h-5 text-orange-600" />
              <span>Fee Packages</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              A discounted tuition for students who sit two or more exam programmes together.
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer" aria-label="Close fee packages">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {!adding && (
            <button
              onClick={startAdd}
              className="w-full py-2.5 px-4 rounded-xl border-2 border-dashed border-orange-200 bg-orange-50/50 hover:bg-orange-50 text-orange-700 font-bold text-xs flex items-center justify-center space-x-2 cursor-pointer transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>New package</span>
            </button>
          )}

          {adding && (
            <div className="p-4 rounded-xl border border-orange-200 bg-orange-50/40 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                  {editingId ? 'Edit package' : 'New package'}
                </span>
                <button onClick={resetForm} className="text-[11px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer">
                  Cancel
                </button>
              </div>

              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {activeProgrammes.length === 0 && (
                  <p className="text-xs text-slate-500 py-3 text-center">No active exam programmes yet. Add programmes first.</p>
                )}
                {activeProgrammes.map((p) => {
                  const on = picked.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      onClick={() => togglePick(p.id)}
                      className={`w-full flex items-center justify-between p-2.5 rounded-lg border text-left cursor-pointer transition-all ${on ? 'border-orange-300 bg-white shadow-xs' : 'border-slate-200 bg-white/60 hover:bg-white'}`}
                    >
                      <span className="flex items-center space-x-2 min-w-0">
                        <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${on ? 'bg-orange-600 border-orange-600' : 'border-slate-300 bg-white'}`}>
                          {on && <Check className="w-3.5 h-3.5 text-white" />}
                        </span>
                        <span className="text-xs font-bold text-slate-800 truncate">{p.name}</span>
                      </span>
                      <span className="text-xs font-bold text-slate-600 shrink-0 ml-2">{naira(p.fee)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total tuition</span>
                <span className="text-sm font-black text-slate-900">{naira(runningTotal)}</span>
              </div>

              <label className="block">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Package price students pay
                </span>
                <input
                  value={price}
                  onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))}
                  inputMode="numeric"
                  placeholder={runningTotal > 0 ? `e.g. ${Math.max(0, Math.floor(runningTotal * 0.8))}` : 'e.g. 12000'}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-200"
                />
              </label>

              <button
                onClick={save}
                disabled={saving}
                className="w-full py-2.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-sm cursor-pointer transition-all disabled:opacity-60 flex items-center justify-center space-x-2"
              >
                <span>{saving ? 'Saving\u2026' : editingId ? 'Save changes' : 'Save package'}</span>
              </button>
            </div>
          )}

          <div className="space-y-2">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Saved packages {packages.length > 0 ? `(${packages.length})` : ''}
            </span>
            {loading && <p className="text-xs text-slate-500">Loading packages\u2026</p>}
            {!loading && packages.length === 0 && !adding && (
              <p className="text-xs text-slate-500 py-3 text-center">
                No packages yet. Students on two or more programmes currently pay the sum of their programmes&apos; fees.
              </p>
            )}
            {packages.map((pkg) => (
              <div key={pkg.id} className="p-3 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {(pkg.programmeNames || []).map((n, i) => (
                      <span key={i} className="text-[10px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full">
                        {n}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">
                    Total <span className="line-through">{naira(pkg.totalFee)}</span>{' '}
                    <span className="text-slate-900 font-black">{naira(pkg.packagePrice)}</span> for students on this set
                  </p>
                </div>
                <div className="flex items-center space-x-1 shrink-0">
                  <button onClick={() => startEdit(pkg)} className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer" aria-label="Edit package">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {confirmId === pkg.id ? (
                    <button onClick={() => remove(pkg)} disabled={saving} className="px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer">
                      Confirm
                    </button>
                  ) : (
                    <button onClick={() => setConfirmId(pkg.id)} className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-600 cursor-pointer" aria-label="Remove package">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

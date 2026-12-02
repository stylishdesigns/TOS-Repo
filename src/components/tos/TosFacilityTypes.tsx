import React, { useCallback, useEffect, useState } from 'react';
import { Check, ListPlus, Loader2, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { api, inputCls } from './tosShared';
import { legacyExamsOf, normExamName, toggleExamPick } from './facilityTypeExams';

/**
 * FACILITY TYPE REGISTRY (batch 54, exam picker in batch 119). The kinds of
 * education facility TOS serves and the exam programmes each one prepares
 * students for. Platform staff manage the list here; the signup flow's
 * Type-of-facility dropdown and its exam pre-selection read it live through
 * /api/public/facility-types, so an edit here changes what new owners see
 * the next time the form opens. The first read seeds the six launch kinds,
 * so the list is never empty. Server-only collection (facilityTypes);
 * nothing on the facility side reads it directly, so no Firestore rules
 * release is needed.
 * Batch 119: exam programmes are no longer typed. Both the add form and the
 * edit form pick from the exam registry (/api/tos/exam-types, the same
 * library the video lessons tag against), one tap each way. Exams saved on
 * a kind before this picker that the registry does not know stay visible
 * as dashed chips and can be removed with a tap, so an edit never drops
 * them silently.
 */

interface FacilityType { id: string; name: string; exams: string[]; addedAt?: string; }

// Mirrors the server's cap in sanitizeFacilityExams; the server truncates
// silently past it, so the picker stops the 9th pick with a message instead.
const EXAM_CAP = 8;

const ExamChipPicker: React.FC<{
  picked: string[];
  registry: string[];
  regLoading: boolean;
  regErr: string;
  onToggle: (name: string) => void;
  onRetry: () => void;
}> = ({ picked, registry, regLoading, regErr, onToggle, onRetry }) => {
  if (regLoading) {
    return (
      <p className="text-xs text-slate-400 flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading the exam registry…
      </p>
    );
  }
  if (regErr) {
    return (
      <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-100 flex items-center justify-between gap-3">
        <span>The exam registry could not load{regErr ? `: ${regErr}` : ''}</span>
        <button onClick={onRetry} className="underline underline-offset-2 hover:text-white">Retry</button>
      </div>
    );
  }
  if (!registry.length) {
    return <p className="text-xs text-slate-400">The exam registry is empty. Register the examinations in Learning Resources first, then pick them here.</p>;
  }
  const legacy = legacyExamsOf(picked, registry);
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {registry.map((x) => {
          const on = picked.includes(x);
          return on ? (
            <button key={x} type="button" onClick={() => onToggle(x)} title={`Remove ${x}`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-orange-500 text-xs font-extrabold text-white hover:bg-orange-400 transition-colors">
              <Check className="w-3.5 h-3.5" /> {x}
            </button>
          ) : (
            <button key={x} type="button" onClick={() => onToggle(x)} title={`Add ${x}`}
              className="inline-flex items-center h-8 px-3 rounded-full border border-white/10 bg-white/5 text-xs font-bold text-slate-300 hover:text-white hover:bg-white/10 transition-colors">
              {x}
            </button>
          );
        })}
      </div>
      {legacy.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {legacy.map((x) => (
            <button key={x} type="button" onClick={() => onToggle(x)} title="Not in the exam registry. Tap to remove."
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-dashed border-amber-500/50 bg-amber-500/10 text-xs font-bold text-amber-200 hover:bg-amber-500/20 transition-colors">
              <X className="w-3.5 h-3.5" /> {x}
            </button>
          ))}
          <span className="text-[10px] text-amber-300/80">Not in the exam registry. Tap to remove.</span>
        </div>
      )}
      <p className="text-[10px] text-slate-500">Tap an exam to add it, tap again to remove. Up to {EXAM_CAP} per kind.</p>
    </div>
  );
};

export const TosFacilityTypes = ({ refreshKey }: { refreshKey: number }) => {
  const [types, setTypes] = useState<FacilityType[]>([]);
  const [registry, setRegistry] = useState<string[]>([]);
  const [regLoading, setRegLoading] = useState(true);
  const [regErr, setRegErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [formErr, setFormErr] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [editId, setEditId] = useState('');
  const [editName, setEditName] = useState('');
  const [editPicked, setEditPicked] = useState<string[]>([]);
  const [confirmId, setConfirmId] = useState('');

  const loadRegistry = useCallback(async () => {
    setRegErr(''); setRegLoading(true);
    try {
      const d: any = await api('/api/tos/exam-types');
      const names = (Array.isArray(d?.exams) ? d.exams : [])
        .map((e: any) => normExamName(e?.name || e?.id?.replace(/^exam-/, '')))
        .filter(Boolean);
      setRegistry(Array.from(new Set<string>(names)).sort((a, b) => a.localeCompare(b)));
    } catch (e: any) {
      setRegErr(e?.message || 'Exam list failed.');
    } finally { setRegLoading(false); }
  }, []);

  const load = useCallback(async () => {
    setErr(''); setLoading(true);
    try {
      const d: any = await api('/api/tos/facility-types');
      if (d && Array.isArray(d?.types)) setTypes(d.types);
    } catch (e: any) {
      setErr(e?.message || 'The facility type list could not load.');
    } finally { setLoading(false); }
  }, []);

  // refreshKey bumps when the console reloads its data; the tab itself only
  // loads when it opens or the Refresh button is pressed. No auto-refresh.
  useEffect(() => { load(); loadRegistry(); }, [refreshKey, load, loadRegistry]);

  const toggle = (which: 'add' | 'edit') => (exam: string) => {
    setFormErr('');
    const apply = (list: string[], set: (v: string[]) => void) => {
      const { next, err: capErr } = toggleExamPick(list, exam, registry, EXAM_CAP);
      if (capErr) { setFormErr(capErr); return; }
      set(next);
    };
    if (which === 'add') apply(picked, setPicked);
    else apply(editPicked, setEditPicked);
  };

  const add = async () => {
    setFormErr('');
    const nm = name.trim();
    if (!nm) { setFormErr('Type the facility kind to add.'); return; }
    setBusy(true);
    try {
      const d: any = await api('/api/tos/facility-types', { method: 'POST', body: { name: nm, exams: picked.join(', ') } });
      if (d?.type) setTypes((list) => [...list, d.type].sort((a, b) => String(a.name).localeCompare(String(b.name))));
      setName(''); setPicked([]); setAdding(false);
    } catch (e: any) {
      setFormErr(e?.message || 'Adding the facility kind failed.');
    } finally { setBusy(false); }
  };

  const saveEdit = async () => {
    setFormErr('');
    const nm = editName.trim();
    if (!nm) { setFormErr('Type the facility kind name.'); return; }
    setBusy(true);
    try {
      const d: any = await api(`/api/tos/facility-types/${editId}`, { method: 'PATCH', body: { name: nm, exams: editPicked.join(', ') } });
      if (d?.type) setTypes((list) => list.map((t) => (t.id === editId ? { ...t, ...d.type } : t)).sort((a, b) => String(a.name).localeCompare(String(b.name))));
      setEditId(''); setEditName(''); setEditPicked([]);
    } catch (e: any) {
      setFormErr(e?.message || 'Saving the facility kind failed.');
    } finally { setBusy(false); }
  };

  const remove = async (t: FacilityType) => {
    setFormErr(''); setBusy(true);
    try {
      await api(`/api/tos/facility-types/${t.id}`, { method: 'DELETE' });
      setTypes((list) => list.filter((x) => x.id !== t.id));
      setConfirmId('');
    } catch (e: any) {
      setFormErr(e?.message || 'Removing the facility kind failed.');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => { setFormErr(''); setAdding((v) => !v); }}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" /> Add facility kind
        </button>
        <p className="text-xs text-slate-500 ml-auto">
          {loading ? 'Loading…' : `${types.length} kind${types.length === 1 ? '' : 's'}`}
        </p>
        <button
          onClick={load}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
          title="Reload the facility type list"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4 text-orange-400" />} Refresh
        </button>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-100 flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={load} className="underline underline-offset-2 hover:text-white">Retry</button>
        </div>
      )}

      <p className="text-xs text-slate-400">
        The signup form's Type of facility dropdown and the exams it pre-selects read this list live. Add a kind,
        pick the exam programmes it prepares students for from the exam registry, and new owners see it the next
        time the form opens. Exams are stored in capitals, up to {EXAM_CAP} per kind.
      </p>

      {adding && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <label className="block">
            <span className="block text-xs font-bold text-slate-300 mb-1.5">Facility kind</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Vocational centre" className={inputCls} maxLength={60} />
          </label>
          <div>
            <span className="block text-xs font-bold text-slate-300 mb-1.5">Exam programmes</span>
            <ExamChipPicker picked={picked} registry={registry} regLoading={regLoading} regErr={regErr} onToggle={toggle('add')} onRetry={loadRegistry} />
          </div>
          <div className="flex items-center gap-3">
            <button onClick={add} disabled={busy} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors disabled:opacity-60">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListPlus className="w-4 h-4" />} Save kind
            </button>
            <button onClick={() => { setAdding(false); setFormErr(''); }} className="h-10 px-4 rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-slate-300 hover:text-white transition-colors">Cancel</button>
            {formErr && <span className="text-xs text-rose-300">{formErr}</span>}
          </div>
        </div>
      )}

      {formErr && !adding && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-100">{formErr}</div>
      )}

      {!loading && !err && types.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-500/15 border border-orange-500/30 grid place-items-center mb-4">
            <ListPlus className="w-6 h-6 text-orange-400" />
          </div>
          <h3 className="text-sm font-bold text-white mb-1">No facility kinds yet</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">Add the first kind and pick the exam programmes it prepares students for.</p>
        </div>
      )}

      <div className="space-y-3">
        {types.map((t) => (
          <div key={t.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            {editId === t.id ? (
              <div className="space-y-3">
                <label className="block">
                  <span className="block text-xs font-bold text-slate-300 mb-1.5">Facility kind</span>
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} className={inputCls} maxLength={60} />
                </label>
                <div>
                  <span className="block text-xs font-bold text-slate-300 mb-1.5">Exam programmes</span>
                  <ExamChipPicker picked={editPicked} registry={registry} regLoading={regLoading} regErr={regErr} onToggle={toggle('edit')} onRetry={loadRegistry} />
                </div>
                <div className="flex items-center gap-3">
                  <button onClick={saveEdit} disabled={busy} className="h-10 px-4 rounded-xl bg-orange-500 text-sm font-extrabold text-white hover:bg-orange-400 transition-colors disabled:opacity-60">Save</button>
                  <button onClick={() => { setEditId(''); setFormErr(''); }} className="h-10 px-4 rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-slate-300 hover:text-white transition-colors">Cancel</button>
                  {formErr && <span className="text-xs text-rose-300">{formErr}</span>}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">{t.name}</span>
                <span className="flex flex-wrap gap-1.5 ml-1">
                  {(t.exams || []).map((x) => (
                    <span key={x} className="inline-flex items-center h-6 px-2 rounded-full bg-orange-500/15 border border-orange-500/30 text-[10px] font-extrabold text-orange-300">{x}</span>
                  ))}
                </span>
                <span className="ml-auto flex items-center gap-1.5">
                  <button
                    onClick={() => { setEditId(t.id); setEditName(t.name); setEditPicked((t.exams || []).map(normExamName)); setFormErr(''); }}
                    className="h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-xs font-bold text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    Edit
                  </button>
                  {confirmId === t.id ? (
                    <span className="flex items-center gap-1.5">
                      <button onClick={() => remove(t)} disabled={busy} className="h-8 px-3 rounded-lg bg-rose-500 text-xs font-extrabold text-white hover:bg-rose-400 transition-colors disabled:opacity-60">Delete</button>
                      <button onClick={() => setConfirmId('')} className="h-8 px-2 rounded-lg border border-white/10 bg-white/5 text-xs font-bold text-slate-300 hover:text-white transition-colors" title="Keep it"><X className="w-3.5 h-3.5" /></button>
                    </span>
                  ) : (
                    <button onClick={() => setConfirmId(t.id)} className="h-8 px-3 rounded-lg border border-white/10 bg-white/5 text-xs font-bold text-slate-300 hover:text-rose-300 hover:bg-rose-500/10 transition-colors" title="Remove this facility kind">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

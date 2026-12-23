import React, { useCallback, useEffect, useState } from 'react';
import { loadLastGood, saveLastGood } from '../../lib/lastGood';
import {
  Loader2, ChevronLeft, AlertTriangle, Send, Ban, RefreshCw,
  Copy, Wallet, CheckCircle2, Plus, Trash2, Globe, Mail, X, Upload, Paperclip,
} from 'lucide-react';
import {
  api, money, fmtDate, fmtDateTime, STATUS_LABELS, Json,
  StatusPill, Card, Field, inputCls, btnPrimary, btnGhost, CredentialsModal,
} from './tosShared';
import { CentrePeople } from './TosDirectory';
import { AddCentreModal } from './TosAddCentre';

// Batch 1006: the facilities list speaks the plan vocabulary: Unpaid,
// Standard or Premium. The payment date is evidence only, never a status.
const planWord = (planId: any): string => {
  const p = String(planId || '');
  if (p.includes('standard')) return 'Standard';
  if (p.includes('plus') || p.includes('premium')) return 'Premium';
  return 'Unpaid';
};


// NOTE: this module was split out of TosPortal.tsx mechanically; code is
// moved verbatim with no behavior change. TosPortal.tsx imports it back.

// ---------------------------------------------------------------------------
// CENTRES
// ---------------------------------------------------------------------------
export const CentreDetail: React.FC<{ centreId: string; onBack: () => void; onDataChanged: () => void; backLabel?: string }> = ({ centreId, onBack, onDataChanged, backLabel = 'All facilities' }) => {
  const [data, setData] = useState<Json | null>(() => loadLastGood<Json>(`tos:centre:${centreId}`));
  const [plans, setPlans] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [credentials, setCredentials] = useState<any | null>(null);
  const [ownerNote, setOwnerNote] = useState('');
  const [confirmCode, setConfirmCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteName, setDeleteName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [confirmStatus, setConfirmStatus] = useState<'' | 'suspend' | 'reactivate'>('');
  const [reason, setReason] = useState('');
  // Batch 1001: every recorded payment names the plan it pays for.
  const [payment, setPayment] = useState({ amount: '', periodEnd: '', seats: '', method: '', reference: '', note: '', planId: '' });
  // Batch 60: the receipt for a payment the console records, so the facility
  // sees the proof in its own payment history like any direct payment.
  const [paymentReceipt, setPaymentReceipt] = useState<{ name: string; data: string } | null>(null);
  const [seatEdits, setSeatEdits] = useState({ seatCap: '', billedSeatsMinimum: '', planId: '', freeSeatsCustom: '' });

  const load = useCallback(async () => {
    setError('');
    try {
      const [d, p] = await Promise.all([api(`/api/tos/centres/${centreId}`), api('/api/tos/plans')]);
      setData(d);
      saveLastGood(`tos:centre:${centreId}`, d);
      setPlans(p.plans || []);
      setSeatEdits({
        seatCap: d.billing?.seatCap != null ? String(d.billing.seatCap) : '',
        billedSeatsMinimum: d.billing?.billedSeatsMinimum != null ? String(d.billing.billedSeatsMinimum) : '',
        freeSeatsCustom: d.billing?.freeSeatsCustom != null ? String(d.billing.freeSeatsCustom) : '',
        planId: d.billing?.planId || 'centre_standard',
      });
    } catch (e: any) {
      setError(e.message);
    }
  }, [centreId]);

  useEffect(() => { load(); }, [load]);

  const doAction = async (type: string, body: any = {}, onDone?: (r: any) => void) => {
    setBusy(type);
    setActionError('');
    try {
      const r = await api(`/api/tos/centres/${centreId}/action`, { method: 'POST', body: { type, ...body } });
      onDone?.(r);
      await load();
      onDataChanged();
    } catch (e: any) {
      setActionError(e.message);
    } finally {
      setBusy('');
    }
  };

  // Centre deletion: platform-only action, confirmed by typing the centre
  // name and giving a reason. The whole centre leaves the platform.
  const deleteCentreNow = async () => {
    setBusy('delete-centre');
    setActionError('');
    try {
      await api(`/api/tos/centres/${centreId}/action`, { method: 'POST', body: { type: 'delete-centre', reason: deleteReason } });
      setConfirmDelete(false);
      onDataChanged();
      onBack();
    } catch (e: any) {
      setActionError(e.message || 'Could not delete the facility.');
    } finally {
      setBusy('');
    }
  };

  if (error) return <div><button onClick={onBack} className="text-orange-300 text-sm mb-3 inline-flex items-center gap-1.5"><ChevronLeft className="w-4 h-4" /> {backLabel}</button><p className="text-rose-300 text-sm">{error}</p></div>;
  if (!data) return <div className="flex items-center gap-2 text-slate-400 text-sm py-10 justify-center"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>;

  const { centre, billing, payments } = data;
  // Batch 1052: the facility's name history, logged on the centre document on
  // every rename, shown newest first.
  const nameHistory: any[] = Array.isArray(centre.nameHistory) ? centre.nameHistory : [];
  // Batch 1006: a legacy stored mirror (overdue, awaiting payment) reads
  // active; the paid-through clock no longer exists.
  const rawStatus = centre.billingStatus || centre.status;
  const status = rawStatus === 'overdue' || rawStatus === 'pending_payment' || rawStatus === 'trial' ? 'active' : rawStatus;

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="text-orange-300 text-sm inline-flex items-center gap-1.5 hover:text-orange-200"><ChevronLeft className="w-4 h-4" /> {backLabel}</button>

      <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-black text-white">{centre.name}</h2>
              <StatusPill status={status} />
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Owner: {centre.ownerName || '—'} · {centre.ownerEmail || '—'} · {centre.ownerPhone || '—'}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Created {fmtDate(centre.createdAt)}
              {centre.contact?.state ? ` · ${centre.contact.city || ''}${centre.contact.city ? ', ' : ''}${centre.contact.state}` : ''}
              {(centre.audienceTypes || []).length ? ` · ${(centre.audienceTypes || []).join(', ')}` : ''}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <a
                href={`/c/${centreId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-orange-300 hover:text-orange-200 inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5" /> Landing page
              </a>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}/c/${centreId}`).then(() => {
                    setCopiedLink(true);
                    window.setTimeout(() => setCopiedLink(false), 2000);
                  }).catch(() => {});
                }}
                className="text-slate-400 hover:text-orange-300 inline-flex items-center gap-1.5"
                title="Copy landing page link"
                aria-label="Copy landing page link"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedLink && <span className="text-[11px] text-orange-300 font-semibold">Copied!</span>}
              </button>
            </div>
          </div>
        </div>
        {centre.credentialsNotDelivered && (
          <div className="mt-4 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
              <p className="text-amber-200 text-xs leading-relaxed">Login email could not be delivered for this facility (no email provider configured when it was created). Resend the credentials to hand them over.</p>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={() => doAction('resend-credentials', {}, (r) => {
              if (r.tempPassword) {
                setCredentials({ centreName: centre.name, email: centre.ownerEmail, password: r.tempPassword, accessCode: centre.accessCode });
              } else {
                setOwnerNote('A new temporary password was sent to the owner by email.');
              }
            })}
            disabled={busy === 'resend-credentials'}
            className={btnGhost}
          >
            {busy === 'resend-credentials' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Reset owner password
          </button>
          {/* Batch 58: hand the login details over again without resetting
              the password while the owner has not signed in yet. */}
          <button
            onClick={() => doAction('resend-login-details', {}, (r) => {
              if (r.alreadyActive) {
                setOwnerNote('The owner has already signed in, so the temporary password is gone. Use Reset owner password to send a new one.');
              } else if (r.delivered) {
                setOwnerNote('The login details were sent to the owner by email again.');
              } else if (r.tempPassword) {
                setCredentials({ centreName: centre.name, email: centre.ownerEmail, password: r.tempPassword, accessCode: centre.accessCode });
                setOwnerNote('Email could not be delivered; the details are on screen.');
              }
            })}
            disabled={busy === 'resend-login-details'}
            className={btnGhost}
          >
            {busy === 'resend-login-details' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Resend login details
          </button>
          {ownerNote && <p className="text-xs text-emerald-300">{ownerNote}</p>}
        </div>
        {centre.suspendedReason && (
          <p className="mt-3 text-xs text-rose-300/80">Suspension note: {centre.suspendedReason}</p>
        )}
        {actionError && <p className="mt-3 text-xs text-rose-300">{actionError}</p>}
      </div>

      {/* Batch 1052: the facility's name history, logged automatically on
          every rename, so the platform sees how the name has moved. */}
      <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-5">
        <h3 className="text-sm font-bold text-white">Name history</h3>
        {nameHistory.length === 0 ? (
          <p className="text-xs text-slate-400 mt-2">No name changes recorded yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {nameHistory.slice().reverse().map((h: any, i: number) => (
              <li key={i} className="text-xs text-slate-300 leading-relaxed">
                <span className="text-slate-500">{fmtDate(h?.at)}</span> · {String(h?.from || '—')} → {String(h?.to || '—')}
                <span className="text-slate-500"> · {String(h?.byName || 'Facility admin')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        <Card title="Plan and seats">
          <div className="space-y-4">
            <Field label="Plan">
              <select value={seatEdits.planId} onChange={(e) => setSeatEdits((s) => ({ ...s, planId: e.target.value }))} className={inputCls}>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.price)}/seat/month</option>)}
              </select>
            </Field>
            <Field label="Minimum billed seats">
              <input type="number" min="0" value={seatEdits.billedSeatsMinimum} onChange={(e) => setSeatEdits((s) => ({ ...s, billedSeatsMinimum: e.target.value }))} className={inputCls} />
            </Field>
            <Field label="Free seats override (blank = platform default)">
              <input type="number" min="0" value={seatEdits.freeSeatsCustom} onChange={(e) => setSeatEdits((s) => ({ ...s, freeSeatsCustom: e.target.value }))} className={inputCls} />
            </Field>
            <button
              onClick={() => doAction('set-free-seats', { freeSeatsCustom: seatEdits.freeSeatsCustom === '' ? null : Number(seatEdits.freeSeatsCustom) })}
              disabled={busy !== ''}
              className={btnGhost}
            >
              {busy === 'set-free-seats' ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save free seats
            </button>
            <button
              onClick={() => doAction('set-plan', { planId: seatEdits.planId })}
              disabled={busy !== ''}
              className={btnPrimary}
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save plan
            </button>
            {billing && (
              <div className="text-xs text-slate-400 space-y-1 pt-2 border-t border-white/5">
                <p>Seat pool: <span className="text-white font-bold">{(data as any)?.seatPool?.active ?? billing.activeStudentCount ?? 0}</span> active · <span className="text-white font-bold">{(data as any)?.seatPool?.available ?? 0}</span> available · <span className="text-white font-bold">{(data as any)?.seatPool?.locked ?? 0}</span> locked · <span className="text-white font-bold">{(data as any)?.seatPool?.free ?? 0}</span> free</p>
                <p>Banked days across free seats: <span className="text-white font-bold">{(data as any)?.seatPool?.bankedDays ?? 0}</span> · a seat runs 30 days once switched on</p>
                <p>Billable seats this month: <span className="text-white font-bold">{Math.max(billing.billedSeatsMinimum || 0, (data as any)?.seatPool?.active ?? billing.activeStudentCount ?? 0)}</span> × {money((plans.find((p) => p.id === billing.planId) || {}).price)}</p>
              </div>
            )}
          </div>
        </Card>

        <Card title="Status and tier">
          <div className="space-y-4">
            <div className="text-xs text-slate-400 space-y-1">
              <p>Tier <span className="text-white font-bold">{billing?.tier === 'facility' ? 'Facility (upgraded)' : 'Lead'}</span></p>
              {billing?.tier === 'lead' && <p className="text-amber-300">Lead: running on the platform free seats. Paying for the minimum seats upgrades this facility.</p>}
              {billing?.upgradedAt && <p>Upgraded <span className="text-white font-bold">{fmtDate(billing.upgradedAt)}</span></p>}
            </div>
            <div className="pt-2 border-t border-white/5 flex flex-wrap gap-2">
              {status === 'suspended' ? (
                <button onClick={() => { setConfirmStatus('reactivate'); setReason(''); }} className={btnPrimary}>
                  <CheckCircle2 className="w-4 h-4" /> Reactivate facility
                </button>
              ) : (
                <button onClick={() => { setConfirmStatus('suspend'); setReason(''); }} className={btnGhost}>
                  <Ban className="w-4 h-4 text-rose-400" /> Suspend facility
                </button>
              )}
            </div>
              <button onClick={() => { setConfirmDelete(true); setDeleteName(''); setDeleteReason(''); }} disabled={busy !== ''} className={btnGhost}>
                <Trash2 className="w-4 h-4 text-rose-400" /> Delete facility
              </button>
          </div>
        </Card>

        {/* Batch 325/327: branch creation is granted per facility by the TOS
            admin, on the facility's request, now as a toggle. On: the Branches
            section shows on their dashboard the moment it is granted. Off: the
            facility returns to its main branch — extra branches go inactive
            (never deleted), their members cannot sign in, and everything comes
            back when the toggle returns. The flag is written server-side on
            the centre record. */}
        <Card title="Branch creation">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-64">
              <p className="text-sm text-slate-300">Grant this facility the power to create branches.</p>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                On, the Branches section appears on their dashboard right away. Off, the facility returns to its main
                branch: any other branch goes inactive and its students and tutors cannot sign in until it is turned
                back on. Nothing is deleted — everything comes back the moment the toggle returns.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className={"text-xs font-bold " + (centre.branchCreation ? 'text-emerald-400' : 'text-slate-400')}>
                {busy === 'set-branch-creation' ? '…' : centre.branchCreation ? 'On' : 'Off'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={!!centre.branchCreation}
                onClick={() => doAction('set-branch-creation', { branchCreation: !(centre as any).branchCreation })}
                disabled={busy === 'set-branch-creation'}
                className={"relative w-12 h-7 rounded-full transition-colors duration-200 shrink-0 " + (centre.branchCreation ? 'bg-emerald-500' : 'bg-slate-600') + (busy === 'set-branch-creation' ? ' opacity-60 cursor-wait' : '')}
              >
                <span className={"absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 " + (centre.branchCreation ? 'translate-x-5' : 'translate-x-0')} />
              </button>
            </div>
          </div>
        </Card>
        <Card title="Access code">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <p className="text-2xl font-black text-white font-mono tracking-[0.2em]">{centre.accessCode || '—'}</p>
              <button onClick={() => navigator.clipboard?.writeText(centre.accessCode || '').catch(() => {})} className="text-slate-400 hover:text-orange-300" title="Copy"><Copy className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-500">Staff and students join with this code. Regenerating invalidates the old code immediately; existing members stay signed in, and the owner is notified.</p>
            <button onClick={() => setConfirmCode(true)} disabled={busy !== ''} className={btnGhost}><RefreshCw className="w-4 h-4" /> Generate a new code</button>
            <p className="text-[11px] text-slate-500">Codes are system-generated only, so there is never a mix-up between facilities.</p>
          </div>
        </Card>

        <Card title="Record a payment">
          <div className="space-y-3">
            <Field label="Plan this payment is for">
              <select
                value={payment.planId || billing?.planId || ''}
                onChange={(e) => setPayment((p) => ({ ...p, planId: e.target.value }))}
                className={inputCls}
              >
                {(plans || []).map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name}{Number(p.price) > 0 ? ` · ${money(p.price)} per seat` : ''}</option>
                ))}
              </select>
            </Field>
            <p className="text-xs text-slate-400">A payment is always recorded against a plan, and the plan you pick here becomes the facility's plan above. A facility on the Free plan cannot have a payment recorded against it: pay it onto Standard or Premium here and it moves off Free.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (₦)">
                <input type="number" min="0" value={payment.amount} onChange={(e) => setPayment((p) => ({ ...p, amount: e.target.value }))} className={inputCls} placeholder="e.g. 30000" />
              </Field>
              <Field label="Period covered (until)">
                <input type="date" value={payment.periodEnd} onChange={(e) => setPayment((p) => ({ ...p, periodEnd: e.target.value }))} className={inputCls} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Method">
                <input value={payment.method} onChange={(e) => setPayment((p) => ({ ...p, method: e.target.value }))} className={inputCls} placeholder="Transfer, cash, POS…" />
              </Field>
              <Field label="Reference">
                <input value={payment.reference} onChange={(e) => setPayment((p) => ({ ...p, reference: e.target.value }))} className={inputCls} placeholder="Bank reference" />
              </Field>
            </div>
            <Field label="Seats this payment buys">
              <input type="number" min="0" value={payment.seats} onChange={(e) => setPayment((p) => ({ ...p, seats: e.target.value }))} className={inputCls} placeholder="e.g. 10" />
            </Field>
            <p className="text-xs text-slate-400">A payment tops the facility's seat pool: locked seats reopen with a fresh 30 days first, then new seats join. A seat counts only while a student is on it, and free seats never expire.</p>
            <Field label="Note">
              <input value={payment.note} onChange={(e) => setPayment((p) => ({ ...p, note: e.target.value }))} className={inputCls} />
            </Field>
            <Field label="Payment receipt (optional)">
              {paymentReceipt ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                  <span className="text-xs text-white truncate flex items-center gap-2"><Paperclip className="w-3.5 h-3.5 text-orange-300 shrink-0" />{paymentReceipt.name}</span>
                  <button onClick={() => setPaymentReceipt(null)} disabled={busy !== ''} className="text-slate-400 hover:text-white shrink-0" title="Remove the receipt"><X className="w-4 h-4" /></button>
                </div>
              ) : (
                <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer hover:text-white transition-colors">
                  <Upload className="w-4 h-4 shrink-0" /> Attach a receipt (PNG, JPG, WebP or PDF, up to 4 MB)
                  <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden" onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    if (file.size > 4 * 1024 * 1024) { setActionError('The receipt can be up to 4 MB.'); return; }
                    const reader = new FileReader();
                    reader.onload = () => setPaymentReceipt({ name: file.name, data: String(reader.result || '') });
                    reader.readAsDataURL(file);
                  }} />
                </label>
              )}
            </Field>
            <p className="text-xs text-slate-400">Recording a payment notifies the facility immediately: its dashboard updates and its admins get an in-app, push and email notice. A receipt you attach shows in their seat payment history, the same as payments they make themselves.</p>
            <button
              onClick={() => doAction('record-payment', { amount: Number(payment.amount), periodEnd: payment.periodEnd, seats: Number(payment.seats) || 0, method: payment.method, reference: payment.reference, note: payment.note, planId: payment.planId || billing?.planId || '', ...(paymentReceipt ? { receiptData: paymentReceipt.data } : {}) }, (r: any) => {
                setPayment({ amount: '', periodEnd: '', seats: '', method: '', reference: '', note: '', planId: '' });
                setPaymentReceipt(null);
                if (r?.seats?.capped) setOwnerNote(r.seats.message || 'Only some seats could be added: the facility is at its seat cap.');
              })}
              disabled={busy !== '' || !payment.amount || !payment.periodEnd || !(payment.planId || billing?.planId) || (payment.planId || billing?.planId || '') === 'centre_free'}
              className={btnPrimary}
            >
              {busy === 'record-payment' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />} Record payment
            </button>
            {(payments || []).length > 0 && (
              <div className="pt-3 border-t border-white/5 space-y-1.5">
                {payments.map((p: any) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-white font-bold">{money(p.amount)}</span>
                    <span className="text-slate-400 truncate">covers to {fmtDate(p.periodCoveredUntil)} · {p.method || '—'}{p.planName ? ` · ${p.planName}` : ''} · {fmtDateTime(p.at)}{p.receiptUrl ? <> · <a href={p.receiptUrl} target="_blank" rel="noreferrer" className="text-orange-300 underline">receipt</a></> : null}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card title="People">
        <CentrePeople centreId={centreId} />
      </Card>

      {credentials && <CredentialsModal details={credentials} onClose={() => setCredentials(null)} />}

      {confirmCode && (
        <ConfirmModal
          title="Generate a new access code?"
          body="The current code stops working immediately. Anyone joining with the old code will need the new one."
          confirmLabel="Generate new code"
          busy={busy === 'regenerate-access-code'}
          onCancel={() => setConfirmCode(false)}
          onConfirm={async () => { await doAction('regenerate-access-code'); setConfirmCode(false); }}
        />
      )}
      {confirmStatus !== '' && (
        <ConfirmModal
          title={confirmStatus === 'suspend' ? `Suspend ${centre.name}?` : `Reactivate ${centre.name}?`}
          body={confirmStatus === 'suspend'
            ? 'Suspended facilities cannot be entered by anyone except the owner, who sees payment instructions. Add the reason for the record.'
            : 'The facility becomes active again right away. Add the reason for the record.'}
          confirmLabel={confirmStatus === 'suspend' ? 'Suspend' : 'Reactivate'}
          busy={busy === 'suspend' || busy === 'reactivate'}
          requireReason
          reason={reason}
          onReasonChange={setReason}
          onCancel={() => setConfirmStatus('')}
          onConfirm={async () => {
            await doAction(confirmStatus, { reason });
            setConfirmStatus('');
          }}
        />
      )}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setConfirmDelete(false)}>
          <div className="bg-slate-900 border border-rose-500/30 rounded-3xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3 mb-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0"><AlertTriangle className="w-4.5 h-4.5 text-rose-400" /></div>
              <h3 className="text-white font-bold pt-1">Delete {centre.name}?</h3>
            </div>
            <p className="text-slate-400 text-xs leading-relaxed">
              The facility, its people records, exams, timetable, results, attendance, ratings, programmes, subjects, billing, payments, settings and access codes are all removed. This cannot be undone. Type the facility name to confirm, and add a reason for the record.
            </p>
            <div className="mt-3 space-y-2">
              <Field label="Type the facility name to confirm">
                <input value={deleteName} onChange={(e) => setDeleteName(e.target.value)} className={inputCls} placeholder={centre.name} />
              </Field>
              <Field label="Reason">
                <input value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} className={inputCls} />
              </Field>
            </div>
            {actionError && <p className="text-rose-300 text-xs mt-2">{actionError}</p>}
            <div className="flex gap-2 mt-5">
              <button onClick={() => setConfirmDelete(false)} className={`${btnGhost} flex-1`}>Cancel</button>
              <button
                onClick={deleteCentreNow}
                disabled={busy !== '' || deleteName !== centre.name || !deleteReason.trim()}
                className="flex-1 inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-sm"
              >
                {busy === 'delete-centre' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Right-hand side panel for facility details: clicking a row anywhere in the
// console slides this in from the right instead of replacing the page.
export const CentreSlideOver: React.FC<{ onClose: () => void; children: React.ReactNode }> = ({ onClose, children }) => (
  <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end" onClick={onClose}>
    <style>{'@keyframes tos-slide-in { from { transform: translateX(30px); opacity: 0; } to { transform: translateX(0); opacity: 1; } }'}</style>
    <div
      className="h-full w-full sm:max-w-2xl bg-[#020617] border-l border-white/10 shadow-2xl overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
      style={{ animation: 'tos-slide-in .22s ease-out' }}
    >
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  </div>
);

// Confirmation for permanent multi-delete. The warning spells out that
// nothing is kept, because the deletion removes every record and sign-in
// account tied to the selection.
export const ConfirmBulkDelete: React.FC<{ count: number; label: string; busy: boolean; onCancel: () => void; onConfirm: () => void }> = ({ count, label, busy, onCancel, onConfirm }) => (
  <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onCancel}>
    <div className="bg-slate-900 border border-rose-500/30 rounded-3xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-start gap-3 mb-3">
        <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0"><AlertTriangle className="w-4.5 h-4.5 text-rose-400" /></div>
        <h3 className="text-white font-bold pt-1">Delete {count} {label} permanently?</h3>
      </div>
      <p className="text-slate-400 text-xs leading-relaxed">
        Every record for the {count === 1 ? 'selected item' : 'selected items'} is removed for good: the facility, its people, students, tutors, chats, exams, results, landing page, enquiries, billing, access codes and every sign-in account tied to it. Nothing is kept and this cannot be undone.
      </p>
      <div className="flex gap-2 mt-5">
        <button onClick={onCancel} className={`${btnGhost} flex-1`}>Cancel</button>
        <button onClick={onConfirm} disabled={busy} className="flex-1 inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-sm">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Delete permanently'}
        </button>
      </div>
    </div>
  </div>
);

const ConfirmModal: React.FC<{
  title: string; body: string; confirmLabel: string; busy: boolean; requireReason?: boolean;
  reason?: string; onReasonChange?: (v: string) => void; onCancel: () => void; onConfirm: () => void;
}> = ({ title, body, confirmLabel, busy, requireReason, reason, onReasonChange, onCancel, onConfirm }) => (
  <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={onCancel}>
    <div className="bg-slate-900 border border-white/10 rounded-3xl p-6 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-start gap-3 mb-3">
        <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0"><AlertTriangle className="w-4.5 h-4.5 text-rose-400" /></div>
        <h3 className="text-white font-bold pt-1">{title}</h3>
      </div>
      <p className="text-slate-400 text-xs leading-relaxed">{body}</p>
      {requireReason && (
        <div className="mt-3">
          <Field label="Reason"><input value={reason} onChange={(e) => onReasonChange?.(e.target.value)} className={inputCls} /></Field>
        </div>
      )}
      <div className="flex gap-2 mt-5">
        <button onClick={onCancel} className={`${btnGhost} flex-1`}>Cancel</button>
        <button onClick={onConfirm} disabled={busy || (requireReason && !(reason || '').trim())} className="flex-1 inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-bold text-sm">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : confirmLabel}
        </button>
      </div>
    </div>
  </div>
);

export const CentresTab: React.FC<{ refreshKey: number; openCentreId: string; onClearOpenCentre: () => void; onDataChanged: () => void }> = ({ refreshKey, openCentreId, onClearOpenCentre, onDataChanged }) => {
  const [centres, setCentres] = useState<any[]>([]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<string | null>(openCentreId || null);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => { if (openCentreId) setSelected(openCentreId); }, [openCentreId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const d = await api('/api/tos/centres');
      setCentres(d.centres || []);
      setPicked(new Set());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  // Facilities: centres whose owner set their own password and fully
  // onboarded. Everyone else sits under Leads until they do.
  const facilities = centres.filter((c: any) => c.ownerOnboarded);

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allPicked = facilities.length > 0 && facilities.every((c: any) => picked.has(c.id));
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(facilities.map((c: any) => c.id)));

  const bulkDeleteNow = async () => {
    setDeleting(true);
    setActionError('');
    try {
      const r = await api('/api/tos/centres/bulk-delete', { method: 'POST', body: { ids: Array.from(picked) } });
      const failed = (r.results || []).filter((x: any) => !x.ok);
      setActionError(failed.length ? `${failed.length} could not be deleted: ${failed.map((f: any) => f.error).join('; ')}` : '');
      setConfirming(false);
      await load();
    } catch (e: any) {
      setActionError(e.message);
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  };

  const shown = facilities.filter((c) => {
    if (status && c.billingStatus !== status) return false;
    if (query && !`${c.name} ${c.ownerEmail}`.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Search name or owner email…" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} max-w-52`}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button onClick={load} className={btnGhost}><RefreshCw className="w-4 h-4" /> Refresh</button>
        <button onClick={() => setAdding(true)} className={btnPrimary}><Plus className="w-4 h-4" /> Add facility</button>
      </div>
      {adding && (
        <AddCentreModal
          onClose={() => setAdding(false)}
          onCreated={(centreId) => { setAdding(false); load(); setSelected(centreId); onDataChanged(); }}
        />
      )}
      {error && <p className="text-rose-300 text-sm">{error}</p>}
      {loading ? (
        <div className="flex items-center gap-2 text-slate-400 text-sm py-10 justify-center"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : shown.length === 0 ? (
        <Card><p className="text-slate-400 text-sm">No facilities match. New facilities appear here the moment they are provisioned.</p></Card>
      ) : (
        <div className="bg-slate-900/70 border border-white/10 rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500">
                <th className="px-3 py-3"><input type="checkbox" checked={allPicked} onChange={toggleAll} aria-label="Select all facilities" className="w-4 h-4 accent-orange-500" /></th>
                <th className="px-3 py-3 font-bold">#</th>
                <th className="px-4 py-3 font-bold">Facility</th>
                <th className="px-4 py-3 font-bold">Status</th>
                <th className="px-4 py-3 font-bold">Plan</th>
                <th className="px-4 py-3 font-bold">Seats</th>
                <th className="px-4 py-3 font-bold">Created</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c, i) => (
                <tr key={c.id} onClick={() => setSelected(c.id)} className="border-t border-white/5 hover:bg-white/[0.03] cursor-pointer transition-colors">
                  <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.name}`} className="w-4 h-4 accent-orange-500" />
                  </td>
                  <td className="px-3 py-3 text-xs font-black text-orange-300">{i + 1}</td>
                  <td className="px-4 py-3">
                    <p className="text-white font-bold">{c.name}</p>
                    <p className="text-xs text-slate-500">{c.ownerEmail || 'no owner email'}</p>
                    {c.credentialsNotDelivered && <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 mt-0.5"><AlertTriangle className="w-3 h-3" /> credentials undelivered</span>}
                  </td>
                  <td className="px-4 py-3"><StatusPill status={c.billingStatus} /></td>
                  <td className="px-4 py-3 text-xs text-slate-300">{planWord(c.planId)}{c.tier === 'lead' ? <span className="block text-amber-300 font-semibold">Lead · free seats</span> : null}</td>
                  <td className="px-4 py-3 text-xs text-slate-300">{c.seatsUsed ?? 0} / {c.seatCap ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{c.createdAt ? fmtDate(c.createdAt) : '—'}</td>
                  <td className="px-4 py-3 text-right"><span className="text-[11px] font-bold text-orange-300">Open →</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {actionError && <p className="text-rose-300 text-sm">{actionError}</p>}

      {picked.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 bg-slate-900 border border-white/10 rounded-2xl shadow-2xl px-4 py-3 flex items-center gap-3">
          <span className="text-sm text-white font-bold whitespace-nowrap">{picked.size} selected</span>
          <button onClick={() => setPicked(new Set())} className={btnGhost}>Clear</button>
          <button onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm">
            <Trash2 className="w-4 h-4" /> Delete permanently
          </button>
        </div>
      )}

      {confirming && (
        <ConfirmBulkDelete
          count={picked.size}
          label={picked.size === 1 ? 'facility' : 'facilities'}
          busy={deleting}
          onCancel={() => setConfirming(false)}
          onConfirm={bulkDeleteNow}
        />
      )}

      {selected ? (
        <CentreSlideOver onClose={() => { setSelected(null); onClearOpenCentre(); }}>
          <CentreDetail centreId={selected} onBack={() => { setSelected(null); onClearOpenCentre(); }} onDataChanged={onDataChanged} />
        </CentreSlideOver>
      ) : null}
    </div>
  );
};

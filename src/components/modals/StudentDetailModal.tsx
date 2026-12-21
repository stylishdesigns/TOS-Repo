import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useStudentPayments } from '../../lib/centrePages';
import { resolveStudentFee, studentProgrammeCount, resolveStudentProgrammeNames } from '../../lib/fees';
import { useProgrammePackages } from '../../lib/programmePackages';
import { todayISO } from '../../lib/paymentDates';
import { ModernSelect } from '../ui/ModernSelect';
import {
  X,
  User,
  Phone,
  Mail,
  School,
  Building2,
  Calendar,
  CheckCircle,
  CreditCard,
  Clock,
  Edit2,
  Save,
  Trash2,
} from 'lucide-react';
import { uploadPaymentProof } from '../../lib/paymentProof';
import { ProofOfPaymentUpload } from '../ui/ProofOfPaymentUpload';
import { BrandDatePicker } from '../ui/BrandDatePicker';

export const StudentDetailModal: React.FC = () => {
  const {
    brandAccent,
    selectedStudent,
    setSelectedStudent,
    deleteStudentPermanently,
    settings,
    updateStudent,
    setStudentTotalFee,
    recordPayment,
    user,
    addToast,
    programmes,
  } = useApp();

  // Fee read live from the student's programme, so an admin fee change lands here at once.
  // BATCH 116: the facility's fee packages price a multi-programme student.
  const packages = useProgrammePackages(selectedStudent?.centreId);
  const programmeCount = selectedStudent ? studentProgrammeCount(selectedStudent) : 0;
  const liveFee = resolveStudentFee(selectedStudent, programmes, packages);
  const liveBalance = Math.max(0, liveFee - Number(selectedStudent?.paidAmount || 0));

  const [isEditing, setIsEditing] = useState(false);
  // Batch 99: permanent delete, gated behind an explicit in-modal confirm.
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const handleDeleteStudent = async () => {
    if (deleting || !selectedStudent) return;
    setDeleting(true);
    try {
      const uid = String(selectedStudent.uid || selectedStudent.id || '');
      if (!uid) throw new Error('That student record has no login account to delete.');
      const result = await deleteStudentPermanently(uid);
      addToast({
        type: 'success',
        title: 'Student deleted',
        description: `${selectedStudent.name} was removed from the facility permanently${result.accountDeleted ? ', and their login account is gone' : ''}.`,
      });
      setSelectedStudent(null);
    } catch (e: any) {
      addToast({ type: 'error', title: 'Could not delete', description: e?.message || 'Please try again.' });
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [showFeeForm, setShowFeeForm] = useState(false);
  const [feeAmount, setFeeAmount] = useState('');
  const [feeSaving, setFeeSaving] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'Bank Transfer' | 'Cash'>('Bank Transfer');
  const [paymentFrom, setPaymentFrom] = useState('');
  const [paymentTo, setPaymentTo] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofName, setProofName] = useState('');
  const [proofBusy, setProofBusy] = useState(false);

  // Batch 224: this panel reads one student's payment history from the
  // server instead of the facility's whole payment book.
  const studentPaymentHistory = useStudentPayments(selectedStudent?.centreId, selectedStudent?.id || '', user);

  if (!selectedStudent) return null;

  const studentPayments = studentPaymentHistory.payments;

  const handleProofPick = async (file: File | null) => {
    if (!file) return;
    setProofBusy(true);
    try {
      const res = await uploadPaymentProof(file);
      setProofUrl(res.url);
      setProofName(res.name);
    } catch (err) {
      addToast({ type: 'error', title: 'Proof Upload Failed', description: err instanceof Error ? err.message : 'The proof image could not be uploaded.' });
    } finally {
      setProofBusy(false);
    }
  };

  const handleRecordInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(paymentAmount);
    if (!amount || amount <= 0) return;
    if (paymentFrom && paymentTo && paymentTo < paymentFrom) {
      addToast({ type: 'error', title: 'Invalid Payment Window', description: 'The expiry date must come after the start date.' });
      return;
    }

    const result = await recordPayment({
      studentId: selectedStudent.id,
      studentName: selectedStudent.name,
      programmeName: selectedStudent.programmeName,
      amountPaid: amount,
      totalFee: selectedStudent.totalFee,
      balance: Math.max(0, liveBalance - amount),
      status: amount >= liveBalance ? 'Paid' : 'Partial',
      method: paymentMethod,
      evidenceUrl: proofUrl || undefined,
      evidenceName: proofName || undefined,
      effectiveFrom: paymentFrom || undefined,
      expiresAt: paymentTo || undefined,
    });

    // Batch 966: the server's fresh numbers mirror into the open modal and
    // the student's row in the directory right away, the same read-back the
    // set-fee flow already does, so the student section never keeps showing
    // the old record after a payment made here.
    if (result && !result.pending) {
      const patch: any = {};
      if (typeof result.paidAmount === 'number') patch.paidAmount = result.paidAmount;
      if (typeof result.outstandingBalance === 'number') patch.outstandingBalance = result.outstandingBalance;
      if (result.paymentStatus) patch.paymentStatus = result.paymentStatus;
      if (Object.keys(patch).length) {
        updateStudent(selectedStudent.id, patch);
        setSelectedStudent({ ...selectedStudent, ...patch } as any);
      }
    }

    setShowPaymentForm(false);
    setPaymentAmount('');
    setPaymentFrom('');
    setPaymentTo('');
    setProofUrl('');
    setProofName('');
  };

  // The admin decides what the student owes. The server recomputes the
  // balance and status from the fee; the client only reads back the numbers
  // it wrote and mirrors them into the open modal.
  const handleSetFee = async (e: React.FormEvent) => {
    e.preventDefault();
    const fee = Number(feeAmount);
    if (!Number.isFinite(fee) || fee < 0) return;
    setFeeSaving(true);
    const result = await setStudentTotalFee({ studentId: selectedStudent.id, totalFee: fee });
    setFeeSaving(false);
    if (result) {
      const patch = {
        totalFee: result.totalFee,
        outstandingBalance: result.outstandingBalance,
        paymentStatus: result.paymentStatus,
      } as any;
      updateStudent(selectedStudent.id, patch);
      setSelectedStudent({ ...selectedStudent, ...patch } as any);
      setShowFeeForm(false);
      setFeeAmount('');
    }
  };

  return (
    <div
      id="student-detail-modal-backdrop"
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 my-6 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center space-x-3.5">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 font-extrabold text-base flex items-center justify-center">
              {selectedStudent.name.split(' ').map((n) => n[0]).join('').substring(0, 2)}
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-lg font-extrabold text-slate-900">
                  {selectedStudent.name}
                </h3>
                <span className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800">
                  {selectedStudent.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {/* BATCH 121: every programme the student belongs to that still exists, so a deleted programme never keeps showing in the student's name. */}
                {resolveStudentProgrammeNames(selectedStudent, programmes).join(' · ') || '—'} • {selectedStudent.branchName}
              </p>
            </div>
          </div>

          <button
            id="close-student-detail-btn"
            onClick={() => setSelectedStudent(null)}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="py-4 space-y-6">
          {/* Key Metrics row */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Attendance Rate
              </span>
              <span className="text-xl font-extrabold text-slate-900 mt-0.5 block">
                {selectedStudent.attendancePercent}%
              </span>
              <span className="text-[10px] text-emerald-600 font-bold">Good Standing</span>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-[11px] font-semibold text-slate-500 block">Total Tuition</span>
              <span className="text-xl font-extrabold text-slate-900 mt-0.5 block">
                {settings.currencySymbol}
                {liveFee.toLocaleString()}
              </span>
              <span className="text-[10px] text-slate-500 font-medium block">
                Paid: {settings.currencySymbol}{(selectedStudent.paidAmount || 0).toLocaleString()}
              </span>
              {programmeCount > 1 && (
                <span className="text-[10px] text-orange-700 font-bold block">
                  {programmeCount} exam programmes priced together
                </span>
              )}
              <button
                onClick={() => {
                  setShowFeeForm(true);
                  setFeeAmount(selectedStudent.totalFee ? String(selectedStudent.totalFee) : '');
                }}
                className="text-[10px] text-slate-600 font-bold underline hover:text-slate-800"
              >
                Set total fee
              </button>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-[11px] font-semibold text-slate-500 block">
                Outstanding Balance
              </span>
              <span
                className={`text-xl font-extrabold mt-0.5 block ${
                  (liveBalance || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'
                }`}
              >
                {settings.currencySymbol}
                {(liveBalance || 0).toLocaleString()}
              </span>
              {(liveBalance || 0) > 0 ? (
                <button
                  onClick={() => {
                  setPaymentFrom(todayISO());
                  setPaymentTo('');
                  setShowPaymentForm(true);
                }}
                  className="text-[10px] text-amber-700 font-bold underline hover:text-amber-800"
                >
                  + Record Payment
                </button>
              ) : (
                <span className="text-[10px] text-emerald-600 font-bold">Cleared</span>
              )}
            </div>
          </div>

          {/* Payment Form (if triggered) */}
          {showPaymentForm && (
            <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-amber-900">
                  Record Fee Payment for {selectedStudent.name}
                </h4>
                <button
                  onClick={() => setShowPaymentForm(false)}
                  className="text-xs text-amber-700 hover:text-amber-900"
                >
                  Cancel
                </button>
              </div>

              <form onSubmit={handleRecordInstallment} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Amount ({settings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    required
                    max={liveBalance}
                    placeholder={`Max ${liveBalance}`}
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-white text-slate-900 placeholder:text-slate-400 border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <ModernSelect
                    label="Payment Method"
                    value={paymentMethod}
                    onChange={(val) => setPaymentMethod(val as any)}
                    options={[
                      { value: 'Bank Transfer', label: 'Bank Transfer' },
                      { value: 'Cash', label: 'Cash' }
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Takes effect from</label>
<BrandDatePicker
                    value={paymentFrom}
                    onChange={setPaymentFrom}
                    accent={brandAccent || '#ea580c'}
                    placeholder="Pick date"
                    ariaLabel="Manual payment takes effect from"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Expires on</label>
<BrandDatePicker
                    value={paymentTo}
                    onChange={setPaymentTo}
                    accent={brandAccent || '#ea580c'}
                    placeholder="Pick date"
                    ariaLabel="Manual payment expires on"
                  />
                </div>

                <div className="sm:col-span-3">
                  <ProofOfPaymentUpload
                    url={proofUrl}
                    name={proofName}
                    busy={proofBusy}
                    onPick={handleProofPick}
                    onClear={() => { setProofUrl(''); setProofName(''); }}
                  />
                </div>

                <div className="sm:col-span-3 flex items-end">
                  <button
                    type="submit"
                    className="w-full px-4 py-2 text-xs font-bold text-[var(--on-brand,#fff)] bg-[var(--brand,#0f172a)] hover:brightness-110 rounded-lg shadow-sm"
                  >
                    Record Payment
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Total Fee Form (if triggered) */}
          {showFeeForm && (
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-800">
                  Set Total Fee for {selectedStudent.name}
                </h4>
                <button
                  onClick={() => setShowFeeForm(false)}
                  className="text-xs text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                The total this student owes. The outstanding balance and payment status update from it automatically.
              </p>
              <form onSubmit={handleSetFee} className="flex items-end space-x-3">
                <div className="flex-1">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Total fee ({settings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="e.g. 50000"
                    value={feeAmount}
                    onChange={(e) => setFeeAmount(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-white text-slate-900 placeholder:text-slate-400 border border-slate-200 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={feeSaving}
                  className="px-4 py-2 text-xs font-bold text-[var(--on-brand,#fff)] bg-[var(--brand,#0f172a)] hover:brightness-110 rounded-lg shadow-sm disabled:opacity-60"
                >
                  {feeSaving ? 'Saving...' : 'Save Fee'}
                </button>
              </form>
            </div>
          )}

          {/* Student Profile Info Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-slate-50/70 rounded-xl border border-slate-100 space-y-2.5">
              <h4 className="font-extrabold text-slate-800 text-[11px] uppercase tracking-wider">
                Candidate Details
              </h4>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Phone:</span>
                <span className="font-semibold text-slate-800">{selectedStudent.phone}</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Email:</span>
                <span className="font-semibold text-slate-800">{selectedStudent.email}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-500">Residential Address:</span>
                <span className="font-semibold text-slate-800 truncate max-w-[180px]">
                  {selectedStudent.address}
                </span>
              </div>
            </div>

            <div className="p-4 bg-slate-50/70 rounded-xl border border-slate-100 space-y-2.5">
              <h4 className="font-extrabold text-slate-800 text-[11px] uppercase tracking-wider">
                Parent / Guardian Contact
              </h4>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Parent Name:</span>
                <span className="font-semibold text-slate-800">{selectedStudent.parentName}</span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Parent WhatsApp:</span>
                <span className="font-semibold text-slate-800">{selectedStudent.parentWhatsApp}</span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-500">Enrolment Date:</span>
                <span className="font-semibold text-slate-800">
                  {selectedStudent.registrationDate}
                </span>
              </div>
            </div>
          </div>

        </div>

        <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
          {confirmDelete ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1.5">
                Delete {selectedStudent.name} from the facility permanently? This cannot be undone.
              </span>
              <button
                onClick={handleDeleteStudent}
                disabled={deleting}
                className="px-3 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {deleting ? (
                  <>
                    <span className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete permanently</span>
                  </>
                )}
              </button>
              <button
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className="px-3 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(true)}
              className="px-3 py-2 text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete student
            </button>
          )}
          <button
            onClick={() => setSelectedStudent(null)}
            className="px-4 py-2 text-xs font-semibold text-[var(--on-brand,#fff)] bg-[var(--brand,#0f172a)] hover:brightness-110 rounded-lg"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

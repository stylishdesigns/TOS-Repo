import React, { useState } from 'react';
import { initialsAvatar } from '../../../lib/avatar';
import { useApp } from '../../../context/AppContext';
import { resolveStudentFee, studentProgrammeCount } from '../../../lib/fees';
import { useProgrammePackages } from '../../../lib/programmePackages';
import { Student } from '../../../types';
import studentHeroAvatar from '../../../assets/images/regenerated_image_1789369642757.jpg';
import { ModernSelect } from '../../ui/ModernSelect';
import {
  Award,
  CreditCard,
  CheckCircle2,
  Clock,
  Phone,
  MapPin,
  QrCode,
  Shield,
  RotateCcw,
  Users,
  ChevronRight,
} from 'lucide-react';

interface ProfileTabProps {
  student: Student;
  onSelectStudent: (id: string) => void;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({ student, onSelectStudent }) => {
  const { students, settings, payments, recordPayment, addToast, centreName, programmes, activeCentre } = useApp();
  // Batch 273: the ID card header shows the facility's own logo, not a
  // hardcoded 'EX' tile; without a logo it falls back to the facility's
  // own initials.
  const centreLogo = String(activeCentre?.logoUrl || activeCentre?.branding?.logo || activeCentre?.branding?.logoUrl || '');
  const centreInitials = (centreName || '').trim().split(/\s+/).slice(0, 2).map((w) => (w[0] || '')).join('').toUpperCase();

  // Fee read live from the student's programme, so an admin fee change lands here at once.
  // BATCH 116: the facility's fee packages price a multi-programme student.
  const packages = useProgrammePackages(student.centreId);
  const programmeCount = studentProgrammeCount(student);
  const liveFee = resolveStudentFee(student, programmes, packages);
  const liveBalance = Math.max(0, liveFee - Number(student.paidAmount || 0));

  const [showPayModal, setShowPayModal] = useState(false);
  // Batch 270: the field starts empty; the student enters what they are
  // paying. The outstanding balance shows under the field for reference.
  const [payAmount, setPayAmount] = useState<number | ''>('');

  // Student payments
  const studentPayments = payments.filter((p) => p.studentId === student.id);

  const resolvedAvatar =
    studentHeroAvatar ||
    (student.avatar &&
    !student.avatar.includes('photo-1534528741775') &&
    !student.avatar.includes('photo-1517841905240')
      ? student.avatar
      : initialsAvatar(student.name));

  // Simulate payment
  const handleCompletePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number(payAmount)) return;

    const result = await recordPayment({
      studentId: student.id,
      amountPaid: Number(payAmount),
      method: 'Card',
    });
    if (!result) return; // The payment helper already explained the failure.

    setShowPayModal(false);
    addToast({
      type: 'success',
      title: result.pending ? 'Payment Sent for Confirmation' : 'Payment Successful',
      description: result.pending
        ? `Your payment of ${settings.currencySymbol}${(Number(payAmount) || 0).toLocaleString()} was sent to the facility. Your balance updates once the facility confirms it.`
        : `Payment of ${settings.currencySymbol}${(Number(payAmount) || 0).toLocaleString()} confirmed. Receipt ${result.receiptNumber} issued.`,
    });
  };

  return (
    <div className="space-y-4 px-4 py-3">
      {/* Header with Switcher */}
      <div className="flex items-center justify-between">
        <div>
          <span className="text-[10px] font-extrabold uppercase text-orange-600 tracking-wider">
            Student Identification
          </span>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">
            Digital ID & Account
          </h2>
        </div>

        {/* Quick Student Switcher */}
        <div className="flex items-center space-x-1.5 min-w-[140px]">
          <ModernSelect
            value={student.id}
            onChange={(val) => onSelectStudent(val)}
            options={students.map((s) => ({
              value: s.id,
              label: s.name
            }))}
            className="w-full text-xs"
          />
        </div>
      </div>

      {/* 1. Digital Student ID Card (PVC Card simulation) */}
      <div className="relative rounded-3xl overflow-hidden shadow-xl border border-slate-700 bg-gradient-to-br from-slate-950 via-[#070F1E] to-slate-900 text-white p-5 space-y-4">
        {/* Glow ambient */}
        <div className="absolute top-0 right-0 w-48 h-48 bg-orange-500/15 rounded-full blur-3xl pointer-events-none" />

        {/* Card Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3 relative z-10">
          <div className="flex items-center space-x-2">
            <div className="w-7 h-7 rounded-lg bg-orange-600 text-white flex items-center justify-center font-black text-xs overflow-hidden">
              {centreLogo ? (
                <img src={centreLogo} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                centreInitials
              )}
            </div>
            <div>
              <span className="text-xs font-black tracking-wider uppercase block leading-none">
                {centreName}
              </span>
              <span className="text-[9px] text-orange-400 font-semibold tracking-wider uppercase">
                Official Student Identity Card
              </span>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
            Active 2026
          </span>
        </div>

        {/* Card Body with Passport Photo & Details */}
        <div className="flex items-start gap-4 relative z-10">
          <div className="relative shrink-0">
            <img
              src={resolvedAvatar}
              alt={student.name}
              className="w-20 h-24 rounded-2xl object-cover border-2 border-orange-500/60 shadow-lg"
            />
            <span className="absolute -bottom-1 -right-1 px-1.5 py-0.2 bg-slate-900 text-orange-300 font-mono text-[8px] font-bold rounded border border-orange-500/40">
              ID PASS
            </span>
          </div>

          <div className="space-y-1.5 flex-1 min-w-0">
            <div>
              <span className="text-[9px] text-slate-400 uppercase font-semibold block">Full Name</span>
              <h3 className="text-sm font-black text-white truncate">{student.name}</h3>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-[9px] text-slate-400 uppercase font-semibold block">Campus</span>
                <span className="font-semibold text-slate-200 text-[11px]">Ikeja Main</span>
              </div>
            </div>

            <div>
              <span className="text-[9px] text-slate-400 uppercase font-semibold block">Cohort Programme</span>
              <span className="text-[11px] font-medium text-slate-300 line-clamp-1">
                {student.programmeName}
              </span>
            </div>
          </div>
        </div>

        {/* Card Footer with Gate Access Barcode */}
        <div className="pt-3 border-t border-slate-800 flex items-center justify-between relative z-10">
          <div className="space-y-0.5">
            <span className="text-[8px] text-slate-400 uppercase font-mono tracking-wider block">
              Gate Barcode Check-in
            </span>
            {/* Simulated Barcode */}
            <div className="flex items-center space-x-0.5 h-6 opacity-85">
              {[3, 1, 2, 4, 1, 3, 2, 1, 4, 2, 1, 3, 4, 1, 2, 3, 1, 2, 4, 1, 3, 2].map((w, i) => (
                <span
                  key={i}
                  style={{ width: `${w}px` }}
                  className="h-full bg-slate-200 inline-block"
                />
              ))}
            </div>
          </div>

          <div className="text-right">
            <span className="text-[9px] font-mono text-slate-400 block">Valid Academic Session</span>
            <span className="text-[10px] font-bold text-white">{settings.academicSession}</span>
          </div>
        </div>
      </div>

      {/* 2. Tuition Account & Payments */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CreditCard className="w-4 h-4 text-orange-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Tuition & Programme Fees
            </h3>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
              liveBalance > 0
                ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-100 text-emerald-800'
            }`}
          >
            {liveBalance > 0 ? 'Balance Due' : 'Fully Cleared'}
          </span>
        </div>

        {/* Fee Statistics */}
        <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 p-3 rounded-xl border border-slate-200/70">
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-semibold block">Total Tuition</span>
            <span className="text-xs font-bold text-slate-900">
              {settings.currencySymbol}
              {liveFee.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-semibold block">Total Paid</span>
            <span className="text-xs font-bold text-emerald-700">
              {settings.currencySymbol}
              {(student.paidAmount || 0).toLocaleString()}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-semibold block">Outstanding</span>
            <span className="text-xs font-bold text-rose-700">
              {settings.currencySymbol}
              {(liveBalance || 0).toLocaleString()}
            </span>
          </div>
        </div>

        {programmeCount > 1 && (
          <p className="text-center text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Tuition covers {programmeCount} exam programmes
          </p>
        )}

        {/* Pay Button if balance exists */}
        {liveBalance > 0 ? (
          <button
            onClick={() => setShowPayModal(true)}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white font-bold text-xs shadow-xs active:scale-98 transition-all flex items-center justify-center space-x-2"
          >
            <CreditCard className="w-4 h-4" />
            <span>
              Pay Outstanding Balance ({settings.currencySymbol}
              {(liveBalance || 0).toLocaleString()})
            </span>
          </button>
        ) : (
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 text-xs font-bold flex items-center justify-center space-x-2 border border-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>All Tuition Fees Cleared for Current Session</span>
          </div>
        )}

        {/* Payment History List */}
        {studentPayments.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              Payment Receipts ({studentPayments.length})
            </span>
            {studentPayments.map((p) => (
              <div
                key={p.id}
                className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-bold text-slate-800">
                    {settings.currencySymbol}
                    {(p.amountPaid || 0).toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono">
                    {p.status === 'Pending'
                      ? 'Awaiting confirmation'
                      : p.status === 'Rejected'
                      ? 'Rejected'
                      : p.receiptNumber} • {p.date}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Attendance Log Summary */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Clock className="w-4 h-4 text-emerald-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Attendance Summary
            </h3>
          </div>
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
            {student.attendancePercent}% Present
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100">
            <span className="text-[10px] text-slate-400 block font-semibold">Classes</span>
            <span className="font-bold text-slate-900 text-sm">37</span>
          </div>
          <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-100">
            <span className="text-[10px] text-emerald-600 block font-semibold">Present</span>
            <span className="font-bold text-emerald-800 text-sm">34</span>
          </div>
          <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-100">
            <span className="text-[10px] text-amber-600 block font-semibold">Late</span>
            <span className="font-bold text-amber-800 text-sm">2</span>
          </div>
          <div className="bg-rose-50 p-2.5 rounded-xl border border-rose-100">
            <span className="text-[10px] text-rose-600 block font-semibold">Excused</span>
            <span className="font-bold text-rose-800 text-sm">1</span>
          </div>
        </div>
      </div>

      {/* 4. Campus Contact & Support */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
          Campus Coordination & Help Desk
        </h3>

        <div className="space-y-2 text-xs text-slate-600">
          <div className="flex items-center space-x-2">
            <MapPin className="w-4 h-4 text-orange-600 shrink-0" />
            <span>{settings.address}</span>
          </div>
          <div className="flex items-center space-x-2">
            <Phone className="w-4 h-4 text-slate-400 shrink-0" />
            <span>{settings.phone}</span>
          </div>
        </div>

      </div>

      {/* Payment Gateway Modal (Simulation) */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-extrabold uppercase text-orange-600">
                  Direct Payment Gateway
                </span>
              </div>
              <button
                onClick={() => setShowPayModal(false)}
                className="text-xs font-bold text-slate-400 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCompletePayment} className="space-y-3">
              {programmeCount > 1 && (
                <p className="text-[11px] font-bold text-slate-600">
                  Paying for {programmeCount} exam programmes
                </p>
              )}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Tuition Fee Payment Amount ({settings.currencySymbol})
                </label>
                <input
                  type="number"
                  min="1000"
                  max={liveBalance}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full p-2.5 rounded-xl border border-slate-300 font-mono font-bold text-sm outline-none focus:border-orange-500"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Outstanding balance: {settings.currencySymbol}
                  {(liveBalance || 0).toLocaleString()}
                </span>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl text-xs space-y-1 text-slate-600 border border-slate-200/80">
                <div className="flex justify-between">
                  <span>Student:</span>
                  <span className="font-bold text-slate-800">{student.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>Channel:</span>
                  <span className="font-bold text-emerald-700">Online Card / Transfer</span>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowPayModal(false)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
                >
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

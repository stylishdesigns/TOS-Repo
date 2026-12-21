import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { registryDepartmentMap, subjectDepartments, subjectShortfallNote } from '../../lib/examSubjects';
import {  resolveStudentFee, resolveStudentBalance, isFeeCleared, seatFeeBalance, studentMatchesProgramme, resolveStudentProgrammeNames } from '../../lib/fees';
import { useProgrammePackages } from '../../lib/programmePackages';
import { Student } from '../../types';
import { ModernSelect } from '../ui/ModernSelect';
import { BrandDatePicker } from '../ui/BrandDatePicker';
import { COURSES, NIGERIAN_STATES, UNIVERSITIES } from '../../data/academicLists';
import {
  Users,
  Search,
  Plus,
  ChevronDown,
  X,
  GraduationCap,
  Percent,
  CreditCard,
  Building2,
  Calendar,
  Phone,
  Mail,
  UserCheck,
  Eye,
} from 'lucide-react';
import { useStudentsPageData } from '../../lib/studentPages';
import { SeatsManagementPanel } from './SeatsManagementPanel';
import { SeatPaymentsHistoryPanel } from './SeatPaymentsHistoryPanel';

export const StudentsList: React.FC = () => {
  const { students, programmes, branches, subjects, seatsSummary, refreshSeatsSummary, activeCentreId, setSelectedStudent, addToast, activeUser, user, brandAccent, inviteStudent } = useApp();
  // Batch 255: the exam registry's subject departments are the master. The
  // picker reads them live, so one registry change reaches every facility's
  // subject list without editing stored subject rows.
  const [registryExams, setRegistryExams] = useState<any[]>([]);
  useEffect(() => {
    let alive = true;
    fetch('/api/public/exam-registry')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('registry load failed'))))
      .then((d) => { if (alive && d?.ok && Array.isArray(d.exams)) setRegistryExams(d.exams); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const registryDept = useMemo(() => registryDepartmentMap(registryExams), [registryExams]);
  // Batch 307: each exam's registry-pinned compulsory subject names, keyed by
  // uppercased exam name; student pickers match subjects by uppercased name.
  const registryCompulsory = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const e of registryExams) {
      const names = (Array.isArray(e?.subjects) ? e.subjects : [])
        .filter((sub: any) => sub?.compulsory === true)
        .map((sub: any) => String(sub?.name || '').trim())
        .filter(Boolean);
      map.set(String(e?.name || '').trim().toUpperCase(), names);
    }
    return map;
  }, [registryExams]);
  const compulsoryForProgramme = (name: string) => registryCompulsory.get(String(name || '').trim().toUpperCase()) || [];
  const isCompulsorySubject = (examName: string, sub: string) =>
    compulsoryForProgramme(examName).some((n: string) => n.toUpperCase() === String(sub || '').trim().toUpperCase());
  // BATCH 1017: the registry's compulsory subjects must actually sit in the
  // pick, not just light the chip. A programme ticked before the registry
  // loaded seeded none, so the compulsory chip showed checked while the
  // shortfall count missed it and the save refused with a note the student
  // could not satisfy. Sync them in whenever the registry lands; a
  // compulsory subject can never be unticked, so this only ever adds what
  // was missing.
  useEffect(() => {
    setProgrammePicks((prev) => prev.map((x) => {
      const comp = compulsoryForProgramme(x.programmeName);
      if (comp.length === 0) return x;
      const missing = comp.filter((c) => !x.subjects.some((sub) => String(sub).trim().toUpperCase() === String(c).trim().toUpperCase()));
      return missing.length === 0 ? x : { ...x, subjects: [...x.subjects, ...missing] };
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registryCompulsory]);
  // BATCH 116: the facility's fee packages price a multi-programme student.
  const packages = useProgrammePackages(activeCentreId);
  // Batch 94: the enrolment form matches the sign-up flow's branded controls,
  // so the admin picks the date of birth on the same calendar they see at the door.
  const todayIso = new Date().toISOString().slice(0, 10);
  // Batch 83: the seat control room is the owner's area. Any other role sees
  // a blank space here, and the server refuses them anyway.
  const seatAreaAllowed = activeUser?.role === 'Super Admin';
  // BATCH 222: the directory renders from bounded server pages (25 records at
  // a time, cursor held by the server), not from the whole streamed collection.
  const {
    students: pagedStudents,
    nextCursor: studentsNextCursor,
    summary: studentsSummary,
    loading: studentsLoading,
    loadingMore: studentsLoadingMore,
    error: studentsError,
    loaded: studentsLoaded,
    loadMore: loadMoreStudentPage,
    reload: reloadStudentPages,
  } = useStudentsPageData(activeCentreId, user);

  const [activeViewTab, setActiveViewTab] = useState<'directory' | 'seats' | 'payments'>('directory');
  const [programmeFilter, setProgrammeFilter] = useState('All Programmes');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  // Batch 99: the Enroll Student button shows a busy state so the admin
  // sees the enrolment working instead of a dead click.
  const [enrolling, setEnrolling] = useState(false);

  // Form states for new student. The fields mirror the facility's public
  // sign-up form one for one, so an admin-enrolled record carries exactly
  // what a self-enrolled record carries (same field names, same rules).
  // Batch 97: after a successful enrolment the modal confirms the enrolment
  // by name only. The login details are private to the student and arrive in
  // their email, so the admin never sees the email, password or access code.
  const [minted, setMinted] = useState<{ name: string } | null>(null);
  const closeMintedPanel = () => {
    setMinted(null);
    setShowAddModal(false);
  };
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    username: '',
    dob: '',
    gender: 'Male' as 'Male' | 'Female',
    state: '',
    phone: '',
    email: '',
    address: '',
    parentName: '',
    parentWhatsApp: '',
    programmeId: programmes[0]?.id || '',
    branchId: branches[0]?.id || 'branch-1',
    department: 'Science' as 'Science' | 'Commercial' | 'Arts',
    subjects: [] as string[],
    courseOfStudy: '',
    universityChoice: '',
  });

  // Batch 115: a student can sit more than one exam programme. Each ticked
  // programme carries its own subject picks; the first tick is the primary
  // programme and drives the fee. The legacy single-programme fields in
  // formData stay in sync from these picks.
  const [programmePicks, setProgrammePicks] = useState<Array<{ programmeId: string; programmeName: string; subjects: string[] }>>([]);
  const [examCaps, setExamCaps] = useState<Record<string, { minSubjects: number; maxSubjects: number }>>({});
  useEffect(() => {
    let dead = false;
    fetch('/api/public/exam-registry')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no'))))
      .then((d: any) => {
        if (dead || !Array.isArray(d.exams)) return;
        const map: Record<string, { minSubjects: number; maxSubjects: number }> = {};
        for (const e of d.exams) map[String(e.name || '').trim().toUpperCase()] = { minSubjects: Number(e.minSubjects) || 0, maxSubjects: Number(e.maxSubjects) || 0 };
        setExamCaps(map);
      })
      .catch(() => {});
    return () => { dead = true; };
  }, []);
  const capForProgramme = (name: string) => examCaps[String(name || '').trim().toUpperCase()]?.maxSubjects || 0;
  const toggleProgramme = (p: any) => {
    setProgrammePicks((prev) => {
      if (prev.some((x) => x.programmeId === p.id)) return prev.filter((x) => x.programmeId !== p.id);
      return [...prev, { programmeId: String(p.id || ''), programmeName: String(p.name || ''), subjects: compulsoryForProgramme(String(p.name || '')) }];
    });
  };
  // Extra ticks past the exam's cap are ignored (0 = no cap).
  const togglePickSubject = (programmeId: string, sub: string, cap: number) => {
    setProgrammePicks((prev) => prev.map((x) => {
      if (x.programmeId !== programmeId) return x;
      // Batch 307: a pinned compulsory subject cannot be unticked.
      if (x.subjects.includes(sub) && isCompulsorySubject(x.programmeName, sub)) return x;
      if (x.subjects.includes(sub)) return { ...x, subjects: x.subjects.filter((sm) => sm !== sub) };
      if (cap > 0 && x.subjects.length >= cap) return x;
      return { ...x, subjects: [...x.subjects, sub] };
    }));
  };
  // Keep the legacy single-programme fields aligned with the first tick and
  // the subject union with every tick, so validation and save read one shape.
  useEffect(() => {
    setFormData((f) => ({
      ...f,
      programmeId: programmePicks[0]?.programmeId || '',
      subjects: Array.from(new Set(programmePicks.flatMap((pk) => pk.subjects))),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programmePicks]);

  // Username mirrors the sign-up form: suggested from the student's name,
  // editable, and checked live against the same availability endpoint.
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'ok' | 'taken'>('idle');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const suggestUsername = (first: string, last: string) =>
    `${first}${last}`.toLowerCase().replace(/[^a-z0-9_]/g, '');
  useEffect(() => {
    const u = formData.username.trim().toLowerCase();
    if (u.length < 3) { setUsernameStatus('idle'); return; }
    let dead = false;
    setUsernameStatus('checking');
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/public/username-check?u=${encodeURIComponent(u)}`);
        const d = await r.json().catch(() => ({}));
        if (!dead) setUsernameStatus(d && d.available === false ? 'taken' : 'ok');
      } catch { if (!dead) setUsernameStatus('idle'); }
    }, 500);
    return () => { dead = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.username]);

  // The access switch reflects the live seat pool, so refresh it on entry.
  useEffect(() => {
    refreshSeatsSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCentreId]);

  const filteredStudents = (pagedStudents || []).filter((s) => {
    // BATCH 121: the filter matches however the registration was recorded
    // (multi-programme array picks included), and the row shows every
    // programme the student belongs to that still exists, so a deleted
    // programme's name never keeps showing in a student's row.
    const matchesProgramme =
      programmeFilter === 'All Programmes' ||
      studentMatchesProgramme(s, programmes.find((p) => p.name === programmeFilter));
    const matchesStatus = statusFilter === 'All Status' || s.status === statusFilter;
    const matchesSearch =
      !search ||
      s.name.toLowerCase().includes(search.toLowerCase());
    return matchesProgramme && matchesStatus && matchesSearch;
  });

  // Batch 99: the facility's fee balance counts only students holding a
  // seat; while the seat pool is still loading, show a dash, not a total
  // that would wrongly count seatless students as owing.
  const feeBalanceValue = seatsSummary
    ? seatFeeBalance(students, programmes as any, seatsSummary.seats)
    : NaN;
  // BATCH 222: the count-only summary drives the total; the average still
  // rides the centre list until per-page aggregation lands in firebase-admin.
  const avgAttendance = (students || []).length
    ? Math.round((students || []).reduce((sum, s) => sum + (s.attendancePercent || 0), 0) / (students || []).length)
    : 0;
  // The subject list mirrors the sign-up form: only the facility's own
  // registered subjects, filtered to the chosen department (General subjects
  // always show). Falls back to programme subjects when none are recorded.
  const subjectsFor = (dept: string) =>
    (subjects || [])
      .filter((s: any) => {
        // Batch 255: the department reads the exam registry (the master) at
        // render, so a registry change reaches the picker without a data edit.
        const eff = registryDept.get(String(s?.name || '').trim().toUpperCase()) || subjectDepartments(s);
        return eff.includes('General') || (!!dept && eff.includes(dept));
      })
      .map((s: any) => String(s?.name || ''))
      .filter(Boolean)
      .sort();
  const selectableSubjects = subjectsFor(formData.department);
  const subjectOptions = selectableSubjects.length > 0
    ? selectableSubjects
    : Array.from(new Set((programmes || []).flatMap((p: any) => p.subjects || []).map(String))).sort();
  // Access state comes from the live seat pool when it is loaded; the legacy
  // student status is the fallback.
  const isAccessOn = (st: Student) => {
    const accessUid = st.uid || st.id;
    const accessData = seatsSummary?.studentAccess?.[accessUid];
    return accessData ? accessData.status === 'active' : st.status !== 'Suspended';
  };

  const handleAddStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fail = (description: string) => addToast({ type: 'error', title: 'Missing details', description });
    if (!formData.firstName.trim() || !formData.lastName.trim()) { fail("Enter the student's first and last name."); return; }
    if (usernameStatus === 'taken') { fail('That username is already taken. Choose another one.'); return; }
    if (usernameStatus === 'checking') { fail('Still checking that username. Try again in a second.'); return; }
    if (!formData.email.trim() || !formData.email.includes('@')) { fail('Enter a valid email address. The student signs in with it.'); return; }
    if (!formData.dob) { fail("Enter the student's date of birth."); return; }
    if (!formData.state) { fail("Choose the student's state."); return; }
    if (formData.phone.replace(/\D/g, '').length !== 11) { fail('The phone number must be exactly 11 digits.'); return; }
    if (!formData.parentName.trim()) { fail('Enter the parent or guardian name.'); return; }
    if (formData.parentWhatsApp.replace(/\D/g, '').length !== 11) { fail("The parent's WhatsApp number must be exactly 11 digits."); return; }
    // Batch 115: at least one programme ticked, and every ticked programme
    // needs at least one of its subjects picked.
    if (programmePicks.length === 0) { fail('Tick at least one exam programme.'); return; }
    if (programmePicks.some((pk) => pk.subjects.length === 0)) { fail('Pick at least one subject for every ticked programme.'); return; }
    // Batch 1014: every ticked programme holds its minimum subject
    // combination (JAMB 4, WAEC and NECO 9). A short combination refuses
    // the save and says exactly what to add.
    for (const pk of programmePicks) {
      const note = subjectShortfallNote(pk.programmeName, pk.subjects.length);
      if (note) { fail(note); return; }
    }
    if (!formData.courseOfStudy) { fail('Choose the intended course.'); return; }
    if (enrolling) return;
    setEnrolling(true);

    const prog = programmes.find((p) => p.id === formData.programmeId) || programmes[0];
    const branch = branches.find((b) => b.id === formData.branchId) || branches[0];

    // Same field names the sign-up flow's saveRecord writes, so the two
    // enrollment paths produce identical records in the students collection.
    try {
      // Batch 96: enrolling mints the student's login the way staff invites
      // do. The server creates the account with a temporary password, emails
      // the credentials, and leaves the student seat-less until the seats
      // panel assigns one.
      await inviteStudent(activeCentreId, {
        ...formData,
        name: `${formData.firstName.trim()} ${formData.lastName.trim()}`.trim(),
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        username: formData.username.trim().toLowerCase(),
        dob: formData.dob,
        state: formData.state,
        email: formData.email.trim(),
        parentEmail: formData.email.trim(),
        programmeId: formData.programmeId,
        programmeName: prog?.name || 'JAMB Intensive',
        examToRegister: prog?.name || '',
        programmes: programmePicks,
        subjects: Array.from(new Set(programmePicks.flatMap((pk) => pk.subjects))),
        branchName: branch?.name || 'Main Campus',
        emailVerified: false,
        avatar: '',
        attendancePercent: 0,
        totalFee: prog?.fee || 50000,
        paidAmount: 0,
        outstandingBalance: prog?.fee || 50000,
        paymentStatus: 'Pending',
        status: 'Invited',
      });
      setMinted({
        name: `${formData.firstName.trim()} ${formData.lastName.trim()}`.trim(),
      });
    } catch {
      // The server's real reason was already shown as a toast. Keep the form
      // open so everything the admin typed is still there to correct.
      setEnrolling(false);
      return;
    }

    // Reset the form behind the confirmation panel so the next enrolment
    // starts clean; the modal stays open showing the confirmation.
    setFormData({
      firstName: '',
      lastName: '',
      username: '',
      dob: '',
      gender: 'Male',
      state: '',
      phone: '',
      email: '',
      address: '',
      parentName: '',
      parentWhatsApp: '',
      programmeId: programmes[0]?.id || '',
      branchId: branches[0]?.id || 'branch-1',
      department: 'Science',
      subjects: [] as string[],
      courseOfStudy: '',
      universityChoice: '',
    });
    setProgrammePicks([]);
    setUsernameTouched(false);
    setUsernameStatus('idle');
    setEnrolling(false);
  };

  return (
    <div id="students-management-page" className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Students</h2>
          <p className="text-sm sm:text-[15px] font-bold text-slate-900 mt-1">
            Complete student directory with parent contacts, assigned cohort, attendance and fee balances.
          </p>
        </div>

        <div className="flex items-center space-x-4">
          <button
            onClick={() => setShowAddModal(true)}
            className="px-4 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm transition-all flex items-center space-x-1.5 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Enroll New Student</span>
          </button>
        </div>
      </div>

      {/* Stat cards: enrollment, attendance and fees sit above the switcher and its filter */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs">
          <div className="flex items-center space-x-2 text-slate-600">
            <Users className="w-4 h-4 text-blue-500 shrink-0" />
            <span className="text-[11px] sm:text-xs font-semibold text-slate-600">Total Enrolled</span>
          </div>
          <p className="text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1 sm:mt-2">
            {(students || []).length}
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs">
          <div className="flex items-center space-x-2 text-indigo-600">
            <Percent className="w-4 h-4 text-indigo-600 shrink-0" />
            <span className="text-[11px] sm:text-xs font-semibold text-indigo-600">Avg Attendance</span>
          </div>
          <p className="text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1 sm:mt-2">
            {avgAttendance}%
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs">
          <div className="flex items-center space-x-2 text-emerald-600">
            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="text-[11px] sm:text-xs font-semibold text-emerald-600">Fees Cleared</span>
          </div>
          <p className="text-xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mt-1 sm:mt-2">
            {(students || []).filter((s) => isFeeCleared(s, programmes)).length}
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200/90 shadow-xs">
          <div className="flex items-center space-x-2 text-amber-600">
            <CreditCard className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-[11px] sm:text-xs font-semibold text-amber-600">Fee Balance</span>
          </div>
          <p className="text-base sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-1 sm:mt-2 truncate">
            {Number.isNaN(feeBalanceValue) ? '—' : `₦${feeBalanceValue.toLocaleString()}`}
          </p>
        </div>
      </div>
      {/* Filter toolbar: shown above the switcher in the directory view */}
      {activeViewTab === 'directory' && (
      <div className="bg-white p-3 md:p-4 rounded-xl border border-slate-200/90 shadow-xs space-y-3 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-3">
        {/* Search: on mobile appears above the filters */}
        <div className="flex items-center gap-2.5 w-full sm:w-auto sm:order-2">
          <div className="relative flex items-center bg-slate-50/80 border border-slate-200 rounded-lg px-2.5 py-2 flex-1 sm:w-64 focus-within:bg-white focus-within:border-orange-500 transition-all shadow-2xs">
            <Search className="w-3.5 h-3.5 text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
              placeholder="Search student..." 
              className="bg-transparent text-xs outline-none w-full text-slate-800 placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* Dropdown Filters: All Programmes and All Status placed SIDE BY SIDE on mobile */}
        <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center sm:gap-2.5 sm:order-1">
          {/* Programme filter */}
          <ModernSelect
            value={programmeFilter}
            onChange={(val) => {
              setProgrammeFilter(val);
            }}
            options={[
              { value: 'All Programmes', label: 'All Programmes' },
              ...programmes.map(p => ({ value: p.name, label: p.name }))
            ]}
            className="w-full sm:w-48"
          />

          {/* Status filter */}
          <ModernSelect
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
            }}
            options={[
              { value: 'All Status', label: 'All Status' },
              { value: 'Active', label: 'Active' },
              { value: 'Invited', label: 'Invited' },
              { value: 'Suspended', label: 'Inactive' },
              { value: 'Idle', label: 'Idle' },
              { value: 'Graduated', label: 'Graduated' }
            ]}
            className="w-full sm:w-40"
          />
        </div>
      </div>

      )}

      {/* Sub-header View Switcher: Directory vs Seats Panel vs Seat Payment
          History. The white thumb slides to the active side so it reads as a
          toggle at a glance. */}
      <div className="relative grid grid-cols-3 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl w-full" role="tablist">
        <span
          aria-hidden="true"
          className={`absolute top-1 bottom-1 left-1 w-[calc(33.333%-0.333rem)] rounded-xl bg-white dark:bg-slate-700 shadow-sm transition-transform duration-300 ease-out ${
            activeViewTab === 'seats'
              ? 'translate-x-full'
              : activeViewTab === 'payments'
                ? 'translate-x-[200%]'
                : 'translate-x-0'
          }`}
        />
        <button
          type="button"
          role="tab"
          aria-selected={activeViewTab === 'directory'}
          onClick={() => setActiveViewTab('directory')}
          className={`relative z-10 px-3 py-2.5 rounded-xl text-base sm:text-lg font-bold text-center transition-colors cursor-pointer ${
            activeViewTab === 'directory'
              ? 'text-slate-900 dark:text-white'
              : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Students Directory
        </button>
        {seatAreaAllowed && (<><button
          type="button"
          role="tab"
          aria-selected={activeViewTab === 'seats'}
          onClick={() => setActiveViewTab('seats')}
          className={`relative z-10 px-3 py-2.5 rounded-xl text-base sm:text-lg font-bold text-center transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
            activeViewTab === 'seats'
              ? 'text-orange-600 dark:text-orange-400'
              : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <span>Seats &amp; Access Limits</span>
          <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeViewTab === 'payments'}
          onClick={() => setActiveViewTab('payments')}
          className={`relative z-10 px-3 py-2.5 rounded-xl text-base sm:text-lg font-bold text-center transition-colors cursor-pointer ${
            activeViewTab === 'payments'
              ? 'text-orange-600 dark:text-orange-400'
              : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Seat Payment History
        </button></>)}
      </div>

      {seatAreaAllowed && activeViewTab === 'seats' ? (
        <SeatsManagementPanel students={students || []} />
      ) : seatAreaAllowed && activeViewTab === 'payments' ? (
        <SeatPaymentsHistoryPanel />
      ) : !seatAreaAllowed ? (
        null
      ) : (
        <>
      {/* Students Data Table (matches video 00:23 - 00:26) */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs">
        <div className="overflow-x-auto rounded-t-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-5">Student</th>
                <th className="py-3 px-5">Programme</th>
                <th className="py-3 px-5">Department</th>
                <th className="py-3 px-5">Fee Balance</th>
                <th className="py-3 px-5">Status</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredStudents.map((st) => {
                const initials = st.name
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();

                return (
                  <tr
                    key={st.id}
                    onClick={() => setSelectedStudent(st)}
                    className="hover:bg-slate-50/60 cursor-pointer transition-colors"
                  >
                    {/* Student Info */}
                    <td className="py-3.5 px-5">
                      <div className="flex items-center space-x-3">
                        <div className="w-8 h-8 rounded-lg bg-orange-50 text-orange-600 font-bold text-xs flex items-center justify-center shrink-0 border border-orange-200/60">
                          {initials}
                        </div>
                        <div>
                          <p className="font-bold text-slate-900">{st.name}</p>
                        </div>
                      </div>
                    </td>

                    {/* Programme */}
                    <td className="py-3.5 px-5 font-medium text-slate-700">
                      {resolveStudentProgrammeNames(st, programmes).join(' · ') || '—'}
                    </td>

                    {/* Department (replaces Attendance) */}
                    <td className="py-3.5 px-5">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          st.department === 'Commercial'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : st.department === 'Arts'
                            ? 'bg-purple-50 text-purple-700 border border-purple-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}
                      >
                        {st.department || 'Science'}
                      </span>
                    </td>

                    {/* Fee Status */}
                    <td className="py-3.5 px-5">
                      {(() => {
                        const { fee, paid, balance } = resolveStudentBalance(st, programmes, packages);
                        if (fee <= 0) {
                          return (
                            <span className="inline-flex items-center space-x-1 text-slate-600 font-semibold bg-slate-100 px-2 py-0.5 rounded-full text-[11px]">
                              <span>No fee set</span>
                            </span>
                          );
                        }
                        if (balance === 0) {
                          return (
                            <span className="inline-flex items-center space-x-1 text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full text-[11px]">
                              <span>Paid Full</span>
                            </span>
                          );
                        }
                        return (
                          <div>
                            <span className="text-amber-700 font-bold">
                              ₦{balance.toLocaleString()}
                            </span>
                            <span className="text-slate-400 text-[10px] block">
                              {paid > 0
                                ? `paid ₦${paid.toLocaleString()} of ₦${fee.toLocaleString()}`
                                : `unpaid of ₦${fee.toLocaleString()}`}
                            </span>
                          </div>
                        );
                      })()}
                    </td>

                    {/* Status */}
                    <td className="py-3.5 px-5">
                      {/* Batch 30: the directory status is seat-based. A student
                          holding a seat reads Active; a student without one reads
                          Inactive, never "Suspended", which read as a punishment. */}
                      {!isAccessOn(st) ? (
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          <span>Inactive</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span>Active</span>
                        </span>
                      )}
                    </td>

                    {/* Action column: details only. The access switch lives on
                        the seat, in the Seats & Access Limits panel. */}
                    <td className="py-3.5 px-5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setSelectedStudent(st)}
                          className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center space-x-1.5"
                          title="View student profile details"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-500" />
                          <span>View Details</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* BATCH 222: the server holds the pages, so the client shows what is
            loaded and asks for the next slice instead of a page grid. */}
        <div className="p-4 border-t border-slate-100 rounded-b-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            {studentsLoading
              ? 'Loading students...'
              : `Loaded ${pagedStudents.length}${studentsSummary ? ` of ${studentsSummary.total}` : ''} students${filteredStudents.length !== pagedStudents.length ? ` · ${filteredStudents.length} matching` : ''}`}
          </div>
          <div className="flex items-center space-x-2">
            {studentsError ? (
              <button
                type="button"
                onClick={reloadStudentPages}
                className="px-3 py-1.5 rounded-lg text-xs font-bold text-red-700 bg-red-50 hover:bg-red-100 transition-colors"
              >
                Retry
              </button>
            ) : null}
            {studentsNextCursor ? (
              <button
                type="button"
                onClick={loadMoreStudentPage}
                disabled={studentsLoadingMore}
                className="px-4 py-1.5 rounded-lg text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-60"
                style={{ backgroundColor: brandAccent || '#f97316' }}
              >
                {studentsLoadingMore ? 'Loading more...' : 'Load more students'}
              </button>
            ) : studentsLoaded && !studentsLoading && pagedStudents.length > 0 ? (
              <span>All students loaded</span>
            ) : null}
          </div>
        </div>
      </div>
      </>
      )}

      {/* Modal: Enroll New Student */}

      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-base text-slate-900">Enroll Student</h3>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            {minted && (
              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="font-black text-emerald-800">{minted.name} is enrolled</p>
                  <p className="text-emerald-700 mt-1">
                    Their sign-in details go to their email, the same way a staff invite works.
                  </p>
                </div>
                <p className="text-slate-500 leading-relaxed">
                  The student signs in, sets their own password, and sees a screen asking {`their facility`} for a seat until
                  you add them to one in the Seats panel.
                </p>
                <div className="flex justify-end pt-1">
                  <button
                    onClick={closeMintedPanel}
                    className="px-4 py-2 font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
            {!minted && (
            <form onSubmit={handleAddStudentSubmit} className="mt-4 space-y-3.5 text-xs">
              {/* Field-for-field match of the facility sign-up form, so the two
                  enrollment paths collect and save exactly the same details. */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">First Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Oluwaseun"
                    value={formData.firstName}
                    onChange={(e) => { const v = e.target.value; setFormData((f) => ({ ...f, firstName: v, username: usernameTouched ? f.username : suggestUsername(v, f.lastName) })); }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Last Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Adeleke"
                    value={formData.lastName}
                    onChange={(e) => { const v = e.target.value; setFormData((f) => ({ ...f, lastName: v, username: usernameTouched ? f.username : suggestUsername(f.firstName, v) })); }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Username * (their sign-in name, like the online form)</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. oluwaseunadeleke"
                  value={formData.username}
                  onChange={(e) => { setUsernameTouched(true); setFormData({ ...formData, username: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') }); }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
                {usernameStatus === 'checking' && <p className="text-[10px] text-slate-400 mt-1">Checking that username.</p>}
                {usernameStatus === 'ok' && <p className="text-[10px] text-emerald-600 font-semibold mt-1">That username is available.</p>}
                {usernameStatus === 'taken' && <p className="text-[10px] text-rose-600 font-semibold mt-1">That username is taken. Choose another.</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date of Birth *</label>
                  <BrandDatePicker
                    value={formData.dob}
                    onChange={(v: string) => setFormData({ ...formData, dob: v })}
                    accent={brandAccent || '#ea580c'}
                    maxDate={todayIso}
                    placeholder="Pick date of birth"
                    ariaLabel="Date of birth"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Gender *</label>
                  <ModernSelect
                    value={formData.gender}
                    onChange={(val) => setFormData({ ...formData, gender: val as 'Male' | 'Female' })}
                    options={[
                      { value: 'Male', label: 'Male' },
                      { value: 'Female', label: 'Female' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">State *</label>
                <ModernSelect
                  value={formData.state}
                  onChange={(val) => setFormData({ ...formData, state: val })}
                  options={[
                    { value: '', label: 'Select state' },
                    ...NIGERIAN_STATES.map((st) => ({ value: st, label: st })),
                  ]}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone Number (11 digits)</label>
                  <input
                    type="tel"
                    maxLength={11}
                    placeholder="08030001122"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value.replace(/\D/g, '') })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    placeholder="student@email.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Residential Address</label>
                <input
                  type="text"
                  placeholder="Street, area, city"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Parent / Guardian Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="Mr. Adeleke"
                    value={formData.parentName}
                    onChange={(e) => setFormData({ ...formData, parentName: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Parent WhatsApp (11 digits) *</label>
                  <input
                    type="tel"
                    required
                    maxLength={11}
                    placeholder="08023456789"
                    value={formData.parentWhatsApp}
                    onChange={(e) => setFormData({ ...formData, parentWhatsApp: e.target.value.replace(/\D/g, '') })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-900 focus:bg-white focus:border-orange-500 outline-none"
                  />
                </div>
              </div>

              {/* Batch 115: a student can sit more than one exam programme. Tick every
                  programme the student is sitting; each ticked programme shows
                  its own subject list to pick from. The first tick is the
                  primary programme and drives the fee. */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Exam Programmes *</label>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-44 overflow-y-auto space-y-2">
                  {/* Batch 117: archived programs stay away from new students. */}
                  {programmes.filter((p: any) => p.status !== 'Archived').map((p: any) => {
                    const ticked = programmePicks.some((x) => x.programmeId === p.id);
                    const cap = capForProgramme(p.name);
                    // Batch 307: pinned compulsory names join the pool even
                    // when the facility's list does not carry them yet.
                    const pool = Array.from(new Set([...((Array.isArray(p.subjects) && p.subjects.length ? p.subjects : subjectOptions).map(String)), ...compulsoryForProgramme(String(p.name || ''))]));
                    const pick = programmePicks.find((x) => x.programmeId === p.id);
                    return (
                      <div key={p.id}>
                        <label className="flex items-center space-x-2 cursor-pointer group">
                          <input
                            type="checkbox"
                            checked={ticked}
                            onChange={() => toggleProgramme(p)}
                            className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                          />
                          <span className="text-xs font-semibold text-slate-700 group-hover:text-slate-900">
                            {`${p.name} (\u20A6${(p.fee || 0).toLocaleString()})${cap > 0 ? ` \u00B7 up to ${cap} subjects` : ''}`}
                          </span>
                        </label>
                        {ticked && (
                          <div className="mt-1 ml-6 bg-white border border-slate-200 rounded-lg p-2 max-h-32 overflow-y-auto space-y-1.5">
                            {pool.map((sub: string) => {
                              const isComp = isCompulsorySubject(String(p.name || ''), sub);
                              return (
                              <label key={sub} className={`flex items-center space-x-2 group ${isComp ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                                <input
                                  type="checkbox"
                                  checked={!!pick?.subjects.includes(sub) || isComp}
                                  onChange={() => togglePickSubject(String(p.id), sub, cap)}
                                  disabled={isComp}
                                  className="w-4 h-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                                />
                                <span className="text-xs text-slate-700 group-hover:text-slate-900">{sub}{isComp ? <span className="ml-1 text-[9px] font-black uppercase tracking-wide text-orange-500">Compulsory</span> : null}</span>
                              </label>
                              );
                            })}
                            {pool.length === 0 && (
                              <p className="text-[10px] text-slate-400 italic">No exam subjects registered yet. Add them in the Subjects section first.</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {(programmes || []).length === 0 && (
                    <p className="text-[10px] text-slate-400 italic">No exam programmes yet. Add them in Programmes first.</p>
                  )}
                </div>
              </div>

              <ModernSelect
                label="Department *"
                value={formData.department}
                onChange={(val) => {
                  setFormData((f) => ({ ...f, department: val as 'Science' | 'Commercial' | 'Arts' }));
                  // BATCH 1011: switching department resets the subject picks
                  // to the compulsory set, the same rule the student's own
                  // editor follows (batch 939). The old filter over
                  // formData.subjects was a no-op: the picks array owns the
                  // subjects and the sync effect rewrites the flat list from
                  // it, so the previous department's subjects rode into the
                  // new department untouched.
                  setProgrammePicks((prev) => prev.map((x) => ({ ...x, subjects: x.subjects.filter((s) => isCompulsorySubject(x.programmeName, s)) })));
                }}
                options={[
                  { value: 'Science', label: 'Science' },
                  { value: 'Commercial', label: 'Commercial' },
                  { value: 'Arts', label: 'Arts' }
                ]}
              />

              

              <div className="grid grid-cols-2 gap-3">
                <ModernSelect
                  label="Intended Course *"
                  value={formData.courseOfStudy}
                  onChange={(val) => setFormData((f) => ({ ...f, courseOfStudy: val }))}
                  options={COURSES.map((c) => ({ value: c, label: c }))}
                />
                <ModernSelect
                  label="Target University (optional)"
                  value={formData.universityChoice}
                  onChange={(val) => setFormData((f) => ({ ...f, universityChoice: val }))}
                  options={[{ value: '', label: 'Not decided yet' }, ...UNIVERSITIES.map((u) => ({ value: u, label: u }))]}
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={enrolling}
                  className="px-4 py-2 font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-sm inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {enrolling ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      <span>Enrolling...</span>
                    </>
                  ) : (
                    'Enroll Student'
                  )}
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

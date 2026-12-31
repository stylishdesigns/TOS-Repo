import { allowedSectionsFor, isSectionInList } from '../lib/roleAccess';
import { tosFacility, tosIdentify, tosReset } from '../lib/posthog';
import { warmStudentOfflineCache } from '../lib/offlineWarmup';
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { initialsAvatar } from '../lib/avatar';
import { api } from '../components/tos/tosShared';
import { resolveStudentFee, resolveStudentPaid, studentProgrammeSet } from '../lib/fees';
import { useProgrammePackages } from '../lib/programmePackages';
// BATCH 222: student changes drop the directory's server-page cache so the
// paged list re-asks the server instead of showing a stale record.
import { invalidateStudentsPageCache } from '../lib/studentPages';
import {
  invalidateAttendanceDay,
  invalidateExamResults,
  invalidatePayments,
} from '../lib/centrePages';
import {
  TenantSettings,
  Branch,
  CMSContent,
  Student,
  AdmissionApplication,
  Tutor,
  Programme,
  TimetableSlot,
  StudentResult,
  CBTQuestion,
  PaymentRecord,
  RecordPaymentResult,
  Announcement,
  AdminUser,
  ActivityLog,
  CBTExam,
  Classroom,
  SubjectEntry,
  AttendanceSettings,
  AttendanceLog,
  ClassRating,
  TutorRatingStats,
  ClassRatingStats,
  StudyMaterial,
  Centre,
  CentreEntitlements,
  CentreSeatsSummary,
  CentreUserRole,
  PlannerActivity,
} from '../types';

export const SWITCH_REQUIRES_CODE = false;

import {
  INITIAL_SETTINGS,
  INITIAL_BRANCHES,
  INITIAL_CMS,
  INITIAL_PROGRAMMES,
  INITIAL_TUTORS,
  INITIAL_STUDENTS,
  INITIAL_ADMISSIONS,
  INITIAL_TIMETABLE,
  INITIAL_RESULTS,
  INITIAL_PAYMENTS,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_ADMINS,
  INITIAL_CLASSROOMS,
  INITIAL_ATTENDANCE_SETTINGS,
  INITIAL_SUBJECTS,
} from '../initialData';

import { 
  collection, 
  doc, 
  onSnapshot, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  getDoc,
  getDocs,
  query,
  where,
  addDoc,
  getDocFromServer,
  arrayUnion,
  arrayRemove,
  orderBy,
  limit,
  documentId
} from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut,
  onAuthStateChanged,
  User,
  getAuth,
  createUserWithEmailAndPassword
} from 'firebase/auth';
import { db, auth as firebaseAuth, firebaseConfigValues } from '../firebase';
import { setThemeColor } from '../lib/brand';
import { setLastGoodOwner, clearAllLastGood } from '../lib/lastGood';
import { signOutAndReset } from '../lib/authReset';
import { deviceKey } from '../lib/sessions';
import { applyAccentToRoot, rememberLaunchBrand, rememberAccent, rememberDoorBrand, doorSlug } from '../lib/brandCache';

// -------------------------------------------------------------------------
// CONSTANTS
// -------------------------------------------------------------------------
const toastDedupe = { sig: '', at: 0 };

const ROLE_MAP: Record<string, string> = {
  'Super Administrator': 'Super Admin',
  'Facility Administrator': 'Facility Admin',
  'Admission Officer': 'Admin Secretary',
  'Accountant': 'Finance Admin',
  'Reviewer': 'Facility Admin',
};

// -------------------------------------------------------------------------
// FIRESTORE ERROR HANDLING (Skill requirement)
// -------------------------------------------------------------------------
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  }
}

// Batch 221: key-sorted JSON so an unchanged record can never look new just
// because a snapshot listed its fields in a different order.
function stableStringify(v: any): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

function handleFirestoreError(error: any, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // Optional: throw error if you want to block UI, or just log and return
}

export type AdminSection =
  | 'dashboard'
  | 'students'
  | 'subjects'
  | 'admissions'
  | 'tutors'
  | 'programmes'
  | 'timetable'
  | 'attendance'
  | 'results'
  | 'cbt'
  | 'cbt-mock'
  | 'resources'
  | 'payments'
  | 'announcements'
  | 'chat'
  | 'website'
  | 'cms-editor'
  | 'branches'
  | 'settings'
  | 'account'
  | 'staff-roles'
  | 'staff-pay'
  | 'parent-portal'
  | 'student-portal'
  | 'tutor-portal';

/** The facility-admin website item was renamed to 'website' (Nov 16); saved
 * hash and localStorage values from before the rename map forward. */
const SECTION_ALIASES: Record<string, AdminSection> = {
  'website-enquiries': 'website',
};

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface AppContextType {
  settings: TenantSettings;
  updateSettings: (newSettings: Partial<TenantSettings>, opts?: { silent?: boolean }) => void;
  renameActiveCentre: (name: string) => void;
  resetToDefaults: () => void;

  branches: Branch[];
  addBranch: (branch: Omit<Branch, 'id' | 'studentCount'>) => void;
  /** Batch 325: the TOS admin's per-facility grant, read live from the centre record. */
  centreBranchCreation: boolean;
  /** Batch 325: activating branch creation turns the facility's current setup into branch one. */
  activateBranches: () => Promise<void>;
  updateBranch: (id: string, branch: Partial<Branch>) => void;
  /** Batch 328: the branch switcher. The roster is the server-filtered list
   *  of branches this caller may move between; the loader name covers the
   *  screen while a real reload rebuilds the app inside the target branch. */
  switchableBranches: Branch[];
  activeBranchId: string;
  canAddBranches: boolean;
  branchLoaderName: string | null;
  fetchBranches: () => Promise<void>;
  switchBranch: (branchId: string) => Promise<void>;

  cms: CMSContent;
  updateCMS: (newCms: Partial<CMSContent>) => void;

  students: Student[];
  addStudent: (student: Omit<Student, 'id' | 'registrationDate'>) => void;
  inviteStudent: (centreId: string, payload: Record<string, unknown>) => Promise<{ tempPassword: string; accessCode?: string }>;
  updateStudent: (id: string, student: Partial<Student>) => void;
  deleteStudent: (id: string) => void;
  toggleStudentSuspend: (id: string) => void;

  admissions: AdmissionApplication[];
  submitAdmissionApplication: (application: Omit<AdmissionApplication, 'id' | 'status' | 'appliedDate'>) => void;
  approveAdmission: (id: string) => void;
  rejectAdmission: (id: string) => void;

  tutors: Tutor[];
  addTutor: (tutor: Omit<Tutor, 'id'>) => void;
  updateTutor: (id: string, tutor: Partial<Tutor>, options?: { silent?: boolean }) => void;
  deleteTutor: (id: string) => void;
  toggleTutorSuspend: (id: string) => void;

  subjects: SubjectEntry[];
  addSubject: (subject: Omit<SubjectEntry, 'id'>, opts?: { silent?: boolean }) => void;
  updateSubject: (id: string, subject: Partial<SubjectEntry>, opts?: { silent?: boolean }) => void;
  deleteSubject: (id: string, opts?: { silent?: boolean }) => void;

  classrooms: Classroom[];
  addClassroom: (classroom: Omit<Classroom, 'id'>) => void;
  updateClassroom: (id: string, classroom: Partial<Classroom>) => void;
  deleteClassroom: (id: string) => void;

  programmes: Programme[];
  addProgramme: (programme: Omit<Programme, 'id' | 'enrolledStudents'>) => void;
  updateProgramme: (id: string, programme: Partial<Programme>) => void;

  timetable: TimetableSlot[];
  addTimetableSlot: (slot: Omit<TimetableSlot, 'id'>) => Promise<void>;
  addMultipleTimetableSlots: (slots: Omit<TimetableSlot, 'id'>[]) => Promise<void>;
  updateTimetableSlot: (id: string, slot: Partial<TimetableSlot>) => Promise<void>;
  deleteTimetableSlot: (id: string) => Promise<void>;
  consentToTimetableSlot: (id: string) => Promise<void>;
  requestTimetablePostponement: (id: string, reason: string, proposedDate: string, proposedTime: string, prevStatus?: string) => Promise<void>;
  rejectTimetableSlot: (id: string, reason: string, prevStatus?: string) => Promise<void>;
  approveTimetableReschedule: (slot: TimetableSlot) => Promise<void>;
  declineTimetableReschedule: (slot: TimetableSlot) => Promise<void>;
  notifySchedule: (kind: string, slotId: string, extra?: Record<string, unknown>) => void;

  classRatings: ClassRating[];
  addClassRating: (rating: Omit<ClassRating, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  getTutorRatingStats: (tutorIdOrName: string) => TutorRatingStats;
  getClassRatingStats: (slotId: string) => ClassRatingStats;

  studyMaterials: StudyMaterial[];
  addStudyMaterial: (material: Omit<StudyMaterial, 'id' | 'uploadedAt'>) => Promise<void>;
  updateStudyMaterial: (id: string, patch: Partial<StudyMaterial>) => Promise<void>;
  deleteStudyMaterial: (id: string) => Promise<void>;

  attendanceSettings: AttendanceSettings;
  updateAttendanceSettings: (settings: Partial<AttendanceSettings>) => void;

  attendanceLogs: AttendanceLog[];
  clockIn: (studentId: string) => Promise<void>;
  plannerReminders: PlannerActivity[];
  addPlannerReminder: (input: { date: string; time: string; title: string; kind: 'practice' | 'mock' | 'custom' }) => Promise<boolean>;
  removePlannerReminder: (id: string) => Promise<boolean>;
  updatePlannerReminder: (id: string, input: { date: string; time: string; title: string; kind: 'practice' | 'mock' | 'custom' }) => Promise<boolean>;
  clockOut: (studentId: string) => Promise<void>;

  results: StudentResult[];
  addResult: (result: Omit<StudentResult, 'id'>) => void;

  addCBTQuestion: (question: Omit<CBTQuestion, 'id'>) => void;

  payments: PaymentRecord[];
  recordPayment: (payment: { studentId: string; amountPaid: number; programmeId?: string; method?: 'Card' | 'Bank Transfer' | 'Cash'; note?: string; evidenceUrl?: string; evidenceName?: string; effectiveFrom?: string; expiresAt?: string }) => Promise<RecordPaymentResult | void>;
  setStudentTotalFee: (input: { studentId: string; totalFee: number }) => Promise<{ totalFee: number; outstandingBalance: number; paymentStatus: string } | void>;
  confirmPayment: (paymentId: string, action: 'confirm' | 'reject', reason?: string, dates?: { effectiveFrom?: string; expiresAt?: string }) => Promise<boolean>;
  /** Admin-only: run the automated payment reminder sweep for this facility right now. */
  runPaymentReminders: () => Promise<{ ok: boolean; emailed?: number; pushed?: number; chatted?: number; locked?: number; reasons?: string[]; pushReason?: string; error?: string }>;

  announcements: Announcement[];
  addAnnouncement: (announcement: Omit<Announcement, 'id' | 'date'>) => void;
  deleteAnnouncement: (id: string) => void;

  admins: AdminUser[];
  addAdmin: (admin: Omit<AdminUser, 'id'>) => void;
  updateAdmin: (id: string, admin: Partial<AdminUser>) => void;
  uploadCentreImage: (data: string, kind: 'profile' | 'facility') => Promise<string>;
  getCentreLogo: () => Promise<string>;
  saveCentreLogo: (data: string) => Promise<string>;
  getCentreWelcomeImage: () => Promise<string>;
  saveCentreWelcomeImage: (data: string) => Promise<string>;
  getCentreSessions: () => Promise<Array<{ id: string; device: string; ip: string; loginAt: number; lastActiveAt: number; current: boolean; revoked: boolean }>>;
  revokeCentreSession: (id: string) => Promise<void>;
  deleteAdmin: (id: string) => void;
  toggleAdminSuspend: (id: string) => void;

  testimonials: CMSContent['testimonials'];
  addTestimonial: (testimonial: Omit<CMSContent['testimonials'][0], 'id'>) => void;
  deleteTestimonial: (id: string) => void;

  activities: ActivityLog[];
  logActivity: (activity: Omit<ActivityLog, 'id' | 'timeAgo'>) => void;

  exams: CBTExam[];

  // Navigation & View mode
  viewMode: 'portal' | 'website' | 'student' | 'tutor';
  brandAccent: string;
  applyBrandAccent: (accent: string) => void;
  setViewMode: (mode: 'portal' | 'website' | 'student' | 'tutor') => void;
  adminSection: AdminSection;
  setAdminSection: (section: AdminSection) => void;
  adminAllowedSections: string[];
  globalSearch: string;
  setGlobalSearch: (query: string) => void;

  // Active Tutor (for Tutor Portal view)
  activeTutor: Tutor | null;
  setActiveTutor: (tutor: Tutor | null) => void;

  // Background Theme (App background alone)
  bgTheme: 'light' | 'dark';
  setBgTheme: (theme: 'light' | 'dark') => void;
  toggleBgTheme: () => void;

  // Active User
  activeUser: AdminUser;
  setActiveUser: (user: AdminUser) => void;
  authMethod: 'google' | 'password' | null;

  // Toast
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'> | string, kind?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;

  // Firebase Auth
  login: () => Promise<void>;
  logout: () => Promise<void>;
  currentUser: any;
  isAdmin: boolean;
  isAuthLoading: boolean;

  // Selected student for quick view/drawer
  selectedStudent: Student | null;
  setSelectedStudent: (student: Student | null) => void;

  // Multi-Tenant Architecture (Prompt 3)
  activeCentreId: string | null;
  activeCentre: Centre | null;
  centreName: string;
  userCentres: CentreUserRole[];
  entitlements: CentreEntitlements;
  seatsSummary: CentreSeatsSummary | null;
  planCaps: { planId: string; planName: string; whatsappNotifications: boolean } | null;
  hasCheckedActiveCentre: boolean;
  passwordChangePending: boolean;
  setPasswordChangePending: (v: boolean) => void;
  // Batch 81: the owner's permanent-password screen takes over for staff too.
  // Set the moment a tutor or centre admin signs in with their temporary
  // password and the server stamps their first-login claim.
  staffFirstLoginPending: boolean;
  setStaffFirstLoginPending: (v: boolean) => void;
  // Batch 82: raised at the login click, released once the first-login
  // check settles, so the app never paints a portal before it knows
  // whether a permanent password must be set first.
  loginHandoffPending: boolean;
  setLoginHandoffPending: (v: boolean) => void;
  enterCentreByCode: (code: string, centreId?: string) => Promise<{ success: boolean; centreId?: string; error?: string }>;
  resumeCentreSession: (centreId: string) => Promise<void>;
  enterSoleCentre: () => Promise<{ entered: boolean; count: number; error?: string; whatsapp?: string }>;
  fetchMyCentreIds: () => Promise<string[]>;
  joinCentreByCode: (code: string) => Promise<{ status: 'active' | 'pending'; centreName: string; centreId: string }>;
  switchCentre: (centreId: string) => Promise<void>;
  refreshSeatsSummary: () => Promise<void>;
  toggleStudentAccess: (studentUid: string, active: boolean) => Promise<void>;
  deleteStudentPermanently: (studentUid: string) => Promise<{ success: boolean; seatsReleased: number; accountDeleted: boolean }>;
  setSeatSwitch: (seatId: string, active: boolean) => Promise<void>;
  assignStudentToSeat: (seatId: string, studentUid: string) => Promise<void>;
  activateStudentMembership: (studentUid: string) => Promise<{ success: boolean; used: number; cap: number }>;
}


const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEY = 'EXCELLENCE_TUTORIAL_DATA_V1';

/** Batch 58: the admin portal's dark-by-default rule keys off this exact
 *  key: no saved preference means the role default applies. */
// Batch 76: the display theme follows the person, not the device. Each
// signed-in account keeps its own choice under its own key, and an account
// without a choice starts light unless it is a platform admin (admins open
// dark). The old single device-wide key let an admin's dark choice leak to
// every student and tutor who signed in on the same device.
export const bgThemeStorageKey = (uid?: string) => `${STORAGE_KEY}_bgTheme_${uid || 'anon'}`;

// Batch 204 brake on the study-materials self-heal read (batch 178's
// backfill): it fired once per snapshot error and once per effect re-run with
// no shared guard, so a failing stream (an expired token, a denied rules
// release) triggered hundreds of overlapping reads in minutes, drowned the
// phone's browser with ERR_INSUFFICIENT_RESOURCES and took the tutor portal
// down right after a timetable save. One read in flight, and at most one
// attempt per 30 seconds, no matter how many error callbacks or re-mounts
// arrive; the live snapshot listener stays the everyday data path.
const STUDY_MATERIALS_BACKFILL_COOLDOWN_MS = 30_000;
let studyMaterialsBackfillInFlight = false;
let studyMaterialsBackfillLastAttempt = 0;

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Tenant-scoped cache keys: each centre's cached records live under their
  // own key, so one centre's dashboard never hydrates another centre's data.
  const centreScopeSuffix = () => {
    try {
      return sessionStorage.getItem('tos_activeCentreId') || 'none';
    } catch {
      return 'none';
    }
  };
  const scopedKey = (name: string) => `${STORAGE_KEY}_${centreScopeSuffix()}_${name}`;
  // Load from localStorage or defaults
  const [settings, setSettingsState] = useState<TenantSettings>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('settings'));
      if (saved) {
        const parsed = JSON.parse(saved);
        const resolvedWhatsapp = parsed.whatsappNumber || parsed.whatsapp || parsed.phone || INITIAL_SETTINGS.whatsapp;
        return {
          ...INITIAL_SETTINGS,
          ...parsed,
          whatsapp: resolvedWhatsapp,
          whatsappNumber: resolvedWhatsapp,
        };
      }
      return INITIAL_SETTINGS;
    } catch {
      return INITIAL_SETTINGS;
    }
  });

  const [branches, setBranches] = useState<Branch[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('branches'));
      return saved ? JSON.parse(saved) : INITIAL_BRANCHES;
    } catch {
      return INITIAL_BRANCHES;
    }
  });

  // Batch 328: the branch switcher. The roster comes from the server (which
  // filters it by membership and by the batch 327 open-branch rule), the
  // active branch is remembered on this device, and a switch is a real
  // reload behind a loader that names the branch being entered.
  const [switchableBranches, setSwitchableBranches] = useState<Branch[]>([]);
  const [canAddBranches, setCanAddBranches] = useState(false);
  const [activeBranchId, setActiveBranchIdState] = useState<string>(() => {
    try { return localStorage.getItem(scopedKey('activeBranch')) || ''; } catch { return ''; }
  });
  const [branchLoaderName, setBranchLoaderName] = useState<string | null>(() => {
    try { return sessionStorage.getItem('tos_branchSwitchPending') || null; } catch { return null; }
  });
  // Batch 330: the facility id the current branch roster belongs to, so a
  // switch made from inside a branch still remembers the branch with its
  // facility.
  const branchFacilityIdRef = useRef<string>('');

  const [cms, setCmsState] = useState<CMSContent>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('cms'));
      return saved ? JSON.parse(saved) : INITIAL_CMS;
    } catch {
      return INITIAL_CMS;
    }
  });

  const [students, setStudents] = useState<Student[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('students'));
      if (saved) {
        const parsed: Student[] = JSON.parse(saved);
        // No profile picture uploaded: the student's own initials, never a
        // stock-photo placeholder.
        return parsed.map((s) => {
          if (!s.avatar || s.avatar.includes('photo-1534528741775') || s.avatar.includes('photo-1517841905240')) {
            return { ...s, avatar: initialsAvatar(s.name) };
          }
          return s;
        });
      }
      return INITIAL_STUDENTS;
    } catch {
      return INITIAL_STUDENTS;
    }
  });

  const [admissions, setAdmissions] = useState<AdmissionApplication[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('admissions'));
      return saved ? JSON.parse(saved) : INITIAL_ADMISSIONS;
    } catch {
      return INITIAL_ADMISSIONS;
    }
  });

  const [tutors, setTutors] = useState<Tutor[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('tutors'));
      return saved ? JSON.parse(saved) : INITIAL_TUTORS;
    } catch {
      return INITIAL_TUTORS;
    }
  });

  const [subjects, setSubjects] = useState<SubjectEntry[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('subjects'));
      return saved ? JSON.parse(saved) : INITIAL_SUBJECTS;
    } catch {
      return INITIAL_SUBJECTS;
    }
  });

  const [activeTutor, setActiveTutor] = useState<Tutor | null>(() => {
    return INITIAL_TUTORS[0] || null;
  });

  const [classrooms, setClassrooms] = useState<Classroom[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('classrooms'));
      return saved ? JSON.parse(saved) : INITIAL_CLASSROOMS;
    } catch {
      return INITIAL_CLASSROOMS;
    }
  });

  const [attendanceSettings, setAttendanceSettings] = useState<AttendanceSettings>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('attendanceSettings'));
      return saved ? { ...INITIAL_ATTENDANCE_SETTINGS, ...JSON.parse(saved) } : INITIAL_ATTENDANCE_SETTINGS;
    } catch {
      return INITIAL_ATTENDANCE_SETTINGS;
    }
  });

  const [programmes, setProgrammes] = useState<Programme[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('programmes'));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [timetable, setTimetable] = useState<TimetableSlot[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('timetable'));
      return saved ? JSON.parse(saved) : INITIAL_TIMETABLE;
    } catch {
      return INITIAL_TIMETABLE;
    }
  });

  const [results, setResults] = useState<StudentResult[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('results'));
      return saved ? JSON.parse(saved) : INITIAL_RESULTS;
    } catch {
      return INITIAL_RESULTS;
    }
  });

  // Batch 224: the centre question bank state is gone. Nothing in the
  // portals read it through the context (exam questions load on demand),
  // so the whole-collection listener behind it was pure read cost.

  const [payments, setPayments] = useState<PaymentRecord[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('payments'));
      return saved ? JSON.parse(saved) : INITIAL_PAYMENTS;
    } catch {
      return INITIAL_PAYMENTS;
    }
  });

  const [announcements, setAnnouncements] = useState<Announcement[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('announcements'));
      return saved ? JSON.parse(saved) : INITIAL_ANNOUNCEMENTS;
    } catch {
      return INITIAL_ANNOUNCEMENTS;
    }
  });

  const [admins, setAdmins] = useState<AdminUser[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('admins'));
      return saved ? JSON.parse(saved) : INITIAL_ADMINS;
    } catch {
      return INITIAL_ADMINS;
    }
  });

  const [testimonials, setTestimonials] = useState<CMSContent['testimonials']>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('testimonials'));
      return saved ? JSON.parse(saved) : INITIAL_CMS.testimonials;
    } catch {
      return INITIAL_CMS.testimonials;
    }
  });

  // Recent activities come only from the live Firestore stream; no sample
  // data and no local cache, so the panel never shows invented logs.
  const [activities, setActivities] = useState<ActivityLog[]>([]);

  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLog[]>([]);
  const [exams, setExams] = useState<CBTExam[]>([]);
  const [classRatings, setClassRatings] = useState<ClassRating[]>([]);
  const [studyMaterials, setStudyMaterials] = useState<StudyMaterial[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('studyMaterials'));
      if (!saved) return [];
      const parsed: StudyMaterial[] = JSON.parse(saved);
      // Drop the old demo placeholder materials (mat-1..mat-6) cached from earlier builds.
      // Batch 105 (facility isolation): a cached list may only hold the ACTIVE
      // facility's own documents. Anything stamped for a different centre (or
      // never stamped) must never render, so a sign-in switch in the same tab
      // or a suffix that has not settled yet cannot surface another facility's
      // materials while the real snapshot is on its way.
      const centre = (() => { try { return sessionStorage.getItem('tos_activeCentreId') || ''; } catch { return ''; } })();
      if (!centre) return [];
      return parsed.filter((m) => !/^mat-\d{1,6}$/.test(m.id) && (m as any).centreId === centre);
    } catch {
      return [];
    }
  });

  // Materials the user just deleted on the server, id -> delete time (ms).
  // A reconnecting Firestore snapshot can re-deliver a just-deleted doc from
  // its cache; these are hidden until the stream itself drops them.
  const recentlyDeletedMaterialsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    try {
      localStorage.setItem(scopedKey('studyMaterials'), JSON.stringify(studyMaterials));
    } catch (e) {
      console.warn('Failed to save study materials locally:', e);
    }
  }, [studyMaterials]);

  // -------------------------------------------------------------------------
  // MULTI-TENANT STATE (Prompt 3)
  // -------------------------------------------------------------------------
  const [activeCentreId, setActiveCentreId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('tos_activeCentreId');
    } catch {
      return null;
    }
  });

  const [activeCentre, setActiveCentre] = useState<Centre | null>(null);
  // Stamp every new tenant document with the active centre so tenant-scoped
  // reads (and later Firestore rules) can keep centres apart.
  const tenantWrite = (data: Record<string, any>): Record<string, any> =>
    activeCentreId ? { ...data, centreId: activeCentreId } : data;
  const [userCentres, setUserCentres] = useState<CentreUserRole[]>([]);
  const [entitlements, setEntitlements] = useState<CentreEntitlements>({
    chat: false,
    whatsappParentNotifications: true,
    aiQuestionGeneration: true,
    aiPerformanceAnalysis: true,
  });
  const [seatsSummary, setSeatsSummary] = useState<CentreSeatsSummary | null>(null);
  // Plan capabilities for the active facility (WhatsApp reminders are Facility Plus only).
  const [planCaps, setPlanCaps] = useState<{ planId: string; planName: string; whatsappNotifications: boolean } | null>(null);
  const [hasCheckedActiveCentre, setHasCheckedActiveCentre] = useState(false);
  // True while a staff or tutor account is mid-way through its first-login
  // password change: the whole app holds on that one screen until it is done.
  const [passwordChangePending, setPasswordChangePending] = useState(false);
  // Batch 81: the owner's permanent-password screen takes over for staff too.
  // Set the moment a tutor or centre admin signs in with their temporary
  // password and the server stamps their first-login claim.
  const [staffFirstLoginPending, setStaffFirstLoginPending] = useState(false);
  // Batch 82: the login hand-off hold (see the interface note above).
  const [loginHandoffPending, setLoginHandoffPending] = useState(false);



  const addStudyMaterial = async (materialData: Omit<StudyMaterial, 'id' | 'uploadedAt'>) => {
    try {
      const newId = `mat-${Date.now()}`;
      const newMaterial: StudyMaterial = {
        ...materialData,
        id: newId,
        uploadedAt: new Date().toISOString(),
        updatedAt: Date.now(),
      };
      // Batch 181: stamp the uploader's uid on tutor uploads so the
      // tutor-only visibility filter holds on the direct-write fallback
      // path too (the server route already stamps it on the main path).
      if (String((activeUser as any)?.role || '') === 'Tutor' && activeUser?.id && !String((newMaterial as any).tutorId || '')) {
        (newMaterial as any).tutorId = activeUser.id;
      }
      setStudyMaterials((prev) => [newMaterial, ...prev]);

      try {
        // The server route writes through the Admin SDK, so the upload reaches
        // every student of the centre even when the deployed Firestore rules
        // release is older than the app. The direct write stays as fallback.
        let saved = false;
        try {
          await api(`/api/centre/study-materials?centreId=${encodeURIComponent(activeCentreId || '')}`, {
            method: 'POST',
            body: { centreId: activeCentreId, material: newMaterial },
          });
          saved = true;
        } catch (serverErr: any) {
          console.warn('Study material server save failed, trying direct write:', serverErr?.message || serverErr);
        }
        if (!saved) {
          // Firestore rejects `undefined` values (an unset topic/description on
          // general materials): strip them so the save writes only real fields.
          const payload = JSON.parse(JSON.stringify(tenantWrite(newMaterial)));
          await setDoc(doc(db, 'studyMaterials', newId), payload);
        }
        // Students taking this subject get a notification about the upload.
        const typeLabel = newMaterial.type === 'video' ? 'Video link' : newMaterial.type === 'image' ? 'Image' : (newMaterial.fileType || 'PDF');
        void api('/api/notifications/push', { method: 'POST', body: {
          centreId: (newMaterial as any).centreId || activeCentreId,
          type: 'material',
          title: 'New study material',
          body: `${newMaterial.title} (${newMaterial.subject}, ${typeLabel})`,
          subjects: [newMaterial.subject],
        } }).catch(() => {});
      } catch (err) {
        console.warn('Firestore studyMaterial save (using local):', err);
      }

      addToast({
        type: 'success',
        title: 'Material Uploaded',
        description: `"${newMaterial.title}" is now available for students.`,
      });
    } catch (e) {
      console.error('Error adding study material:', e);
    }
  };

  // Edit an existing study material: update the local list at once, then
  // replace the Firestore document with the merged copy (undefined fields
  // stripped, same as the add path).
  const updateStudyMaterial = async (id: string, patch: Partial<StudyMaterial>) => {
    try {
      const current = studyMaterials.find((m) => m.id === id);
      if (!current) return;
      // The server rejects undefined field values, and a general material's
      // edit patch used to carry one (topic: undefined), which silently
      // failed the whole save. Drop undefined keys before anything leaves.
      const editStamp = Date.now();
      const cleanPatch = JSON.parse(JSON.stringify({ ...patch, updatedAt: editStamp })) as Partial<StudyMaterial>;
      const merged: StudyMaterial = { ...current, ...cleanPatch };
      setStudyMaterials((prev) => prev.map((m) => (m.id === id ? merged : m)));
      let saved = false;
      try {
        await api(`/api/centre/study-materials/${encodeURIComponent(id)}?centreId=${encodeURIComponent(activeCentreId || '')}`, {
          method: 'PATCH',
          body: { centreId: activeCentreId, patch: cleanPatch },
        });
        saved = true;
      } catch (serverErr: any) {
        console.warn('Study material server update failed, trying direct write:', serverErr?.message || serverErr);
      }
      try {
        if (!saved) {
          const payload = JSON.parse(JSON.stringify(tenantWrite(merged)));
          await setDoc(doc(db, 'studyMaterials', id), payload);
        }
        addToast({
          type: 'success',
          title: 'Material Updated',
          description: `"${merged.title}" was saved.`,
        });
      } catch (err) {
        console.warn('Firestore studyMaterial update (local only):', err);
        addToast({
          type: 'error',
          title: 'Not Saved',
          description: 'The change could not be saved. Please try again.',
        });
      }
    } catch (e) {
      console.error('Error updating study material:', e);
    }
  };

  // Delete runs on the server (ownership + centre isolation checked there, via
  // the Admin SDK) so it cannot be blocked by a stale rules release. The local
  // list updates first; on failure the material is put back.
  const deleteStudyMaterial = async (id: string) => {
    try {
      const removed = studyMaterials.find((m) => m.id === id);
      setStudyMaterials((prev) => prev.filter((m) => m.id !== id));
      try {
        await api(`/api/centre/study-materials/${encodeURIComponent(id)}?centreId=${encodeURIComponent(activeCentreId || '')}`, { method: 'DELETE' });
        recentlyDeletedMaterialsRef.current.set(id, Date.now());
        addToast({
          type: 'success',
          title: 'Material Deleted',
          description: removed ? `"${removed.title}" was removed.` : 'The material was removed.',
        });
      } catch (err: any) {
        console.warn('Study material delete failed:', err);
        if (removed) setStudyMaterials((prev) => [removed, ...prev]);
        addToast({
          type: 'error',
          title: 'Not Deleted',
          description: err?.message || 'The material could not be deleted. Please try again.',
        });
      }
    } catch (e) {
      console.error('Error deleting study material:', e);
    }
  };

  const clockIn = async (studentId: string) => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const nowISO = now.toISOString();
      
      // Determine status based on lateArrivalTime
      let status: AttendanceLog['status'] = 'Present';
      const parseTime = (timeStr: string) => {
        if (!timeStr) return 0;
        const [time, modifier] = timeStr.split(' ');
        let [hours, minutes] = time.split(':').map(Number);
        if (modifier === 'PM' && hours < 12) hours += 12;
        if (modifier === 'AM' && hours === 12) hours = 0;
        return hours * 60 + minutes;
      };

      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const lateThresholdMinutes = parseTime(attendanceSettings.lateArrivalTime);
      
      if (currentMinutes > lateThresholdMinutes) {
        status = 'Late';
      }

      const logId = `attn-${studentId}-${today}`;
      const newLog: AttendanceLog = {
        id: logId,
        studentId,
        date: today,
        clockInAt: nowISO,
        status
      };

      await setDoc(doc(db, 'attendance_logs', logId), tenantWrite(newLog));
      invalidateAttendanceDay(today);
      
      // Update student total count
      const student = students.find(s => s.id === studentId);
      if (student) {
        const currentCount = student.totalAttendanceCount || 0;
        await updateDoc(doc(db, 'students', studentId), {
          totalAttendanceCount: currentCount + 1
        });
      }

      addToast({
        type: 'success',
        title: 'Clocked In',
        description: `Successfully clocked in at ${timeStr}. Status: ${status}`
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Clock-in Failed', description: 'Firebase sync error.' });
    }
  };

  const clockOut = async (studentId: string) => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
      const nowISO = now.toISOString();
      
      const logId = `attn-${studentId}-${today}`;
      const logDoc = await getDoc(doc(db, 'attendance_logs', logId));
      
      if (logDoc.exists()) {
        const logData = logDoc.data() as AttendanceLog;
        
        const parseTime = (timeStr: string) => {
          if (!timeStr) return 0;
          const [time, modifier] = timeStr.split(' ');
          let [hours, minutes] = time.split(':').map(Number);
          if (modifier === 'PM' && hours < 12) hours += 12;
          if (modifier === 'AM' && hours === 12) hours = 0;
          return hours * 60 + minutes;
        };

        const clockInDate = new Date(logData.clockInAt);
        const clockInMinutes = clockInDate.getHours() * 60 + clockInDate.getMinutes();
        const lateThresholdMinutes = parseTime(attendanceSettings.lateArrivalTime);
        
        const finalStatus = clockInMinutes > lateThresholdMinutes ? 'Late' : 'Present';

        await updateDoc(doc(db, 'attendance_logs', logId), {
          clockOutAt: nowISO,
          status: finalStatus
        });
        invalidateAttendanceDay(today);
        addToast({
          type: 'success',
          title: 'Clocked Out',
          description: `Successfully clocked out at ${timeStr}.`
        });
      } else {
        addToast({
          type: 'error',
          title: 'Not Clocked In',
          description: 'You must clock in before you can clock out.'
        });
      }
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Clock-out Failed', description: 'Firebase sync error.' });
    }
  };

  // Persistent navigation parsing from URL hash and localStorage
  const parseInitialNavigation = (): {
    viewMode: 'portal' | 'website' | 'student' | 'tutor';
    adminSection: AdminSection;
  } => {
    const validSections: AdminSection[] = [
      'dashboard',
      'students',
      'admissions',
      'tutors',
      'programmes',
      'timetable',
      'attendance',
      'results',
      'cbt',
      'cbt-mock',
      'payments',
      'announcements',
      'cms-editor',
      'branches',
      'settings',
      'account',
      'staff-roles',
      // Batch 161: the sections the refresh restore used to drop back to the
      // overview. Every admin section must restore from the hash and the
      // saved section, so a refresh in Subjects or Chat stays there.
      'subjects',
      'resources',
      'website',
      'staff-pay',
      'chat',
      'parent-portal',
      'student-portal',
      'tutor-portal',
    ];

    try {
      // 1. Check URL hash first (highest priority for refreshes and deep links)
      const hash = window.location.hash.toLowerCase();
      if (hash) {
        if (hash.startsWith('#student')) {
          return { viewMode: 'student', adminSection: 'dashboard' };
        }
        if (hash.startsWith('#tutor')) {
          return { viewMode: 'tutor', adminSection: 'dashboard' };
        }
        if (hash.startsWith('#website')) {
          return { viewMode: 'website', adminSection: 'dashboard' };
        }
        if (hash.startsWith('#admin/')) {
          const rawSection = hash.replace('#admin/', '') as AdminSection;
          if (validSections.includes((SECTION_ALIASES as Record<string, AdminSection>)[rawSection] || rawSection)) {
            return { viewMode: 'portal', adminSection: rawSection };
          }
        }
        if (hash === '#admin') {
          return { viewMode: 'portal', adminSection: 'dashboard' };
        }
      }

      // 2. Check localStorage if no explicit URL hash
      const savedViewMode = localStorage.getItem(`${STORAGE_KEY}_viewMode`) as
        | 'portal'
        | 'website'
        | 'student'
        | 'tutor'
        | null;
      const savedAdminSectionRaw = localStorage.getItem(
        `${STORAGE_KEY}_adminSection`
      ) as AdminSection | null;
      const savedAdminSection = savedAdminSectionRaw
        ? (SECTION_ALIASES as Record<string, AdminSection>)[savedAdminSectionRaw] || savedAdminSectionRaw
        : null;

      const viewMode =
        savedViewMode === 'portal' ||
        savedViewMode === 'website' ||
        savedViewMode === 'student' ||
        savedViewMode === 'tutor'
          ? savedViewMode
          : 'portal';

      const adminSection =
        savedAdminSection && validSections.includes(savedAdminSection)
          ? savedAdminSection
          : 'dashboard';

      return { viewMode, adminSection };
    } catch {
      return { viewMode: 'portal', adminSection: 'dashboard' };
    }
  };

  const initialNav = parseInitialNavigation();
  const [viewMode, setViewModeState] = useState<'portal' | 'website' | 'student' | 'tutor'>(initialNav.viewMode);

  // Facility brand accent: the colour the facility picked at signup, saved on
  // the centre and mirrored into its landing content. Served through the
  // public landing endpoint so every role (owner, tutor, student) gets the
  // same brand colour. TOS surfaces (staff console, TOS landing) keep orange.
  const [brandAccent, setBrandAccent] = useState<string>('');
  useEffect(() => {
    let dead = false;
    setBrandAccent('');
    setThemeColor('');
    if (!activeCentreId) return;
    fetch(`/api/public/landing/${encodeURIComponent(activeCentreId)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (dead || !d || !d.content) return;
        const a = String(d.content.accent || '').trim();
        if (/^#[0-9a-fA-F]{6}$/.test(a)) { setBrandAccent(a); setThemeColor(a); }
      })
      .catch(() => {});
    return () => { dead = true; };
  }, [activeCentreId]);

  // Batch 222: a colour saved in facility settings paints immediately. The
  // effect above only re-fetches when the centre changes, so a fresh accent
  // kept the old value until a page refresh; this setter pushes the new
  // colour into the same state every portal paints from, live.
  const applyBrandAccent = (accent: string) => {
    const a = String(accent || '').trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(a)) return;
    setBrandAccent(a);
    setThemeColor(a);
    // Batch 227: paint the shared surface variables (--brand, the orange
    // scale) in the same tick, so the change lands everywhere at once and the
    // remembered-accent paint below can never win back an older colour.
    if (typeof document !== 'undefined') { try { applyAccentToRoot(a); } catch { /* no DOM */ } }
  };

  // Batch 325: branch creation is granted per facility by the TOS admin on
  // the facility's request. The centre document carries the flag; the
  // listener below keeps it live, so the Branches section appears the moment
  // it is granted and disappears the moment it is removed.
  const [centreBranchCreation, setCentreBranchCreationState] = useState(false);

  // Batch 226: live brand accent on every portal. The facility settings save
  // writes accentColor straight onto the centre document, so a listener on that
  // document pushes every change into the same brandAccent state all portals
  // paint from. Tutors and students see the new colour the moment it is saved,
  // with no refresh, on any device.
  useEffect(() => {
    if (!activeCentreId) return;
    const centreDocRef = doc(db, 'centres', activeCentreId);
    const unsubAccent = onSnapshot(centreDocRef, (snap) => {
      const d = snap.data() as any;
      // Batch 1046: the facility's own name follows the live centre document
      // the same way the accent does, so a name saved in settings shows on
      // every signed-in device with no refresh.
      const liveName = String(d?.name || '').trim();
      if (liveName) setActiveCentre((c) => (c && c.id === activeCentreId && c.name !== liveName ? { ...c, name: liveName } : c));
      const a = String(d?.accentColor || '').trim();
      if (/^#[0-9a-fA-F]{6}$/.test(a)) {
        applyBrandAccent(a);
        // Batch 293: the device's own launch memory follows the live accent the
        // moment it lands, so the next cold start (and a sign-in redirect's
        // reload) paints the current colour from the first frame, never the
        // previous one first.
        try { rememberLaunchBrand({ centreId: snap.id, logo: String(d?.logoUrl || ''), name: String(d?.name || d?.centreName || ''), accent: a }); } catch { /* storage blocked */ }
        try { rememberAccent(doorSlug(), a); } catch { /* storage blocked */ }
        // Batch 998: the door's own brand memory follows the live record too.
        try { rememberDoorBrand(doorSlug(), { name: String(d?.name || d?.centreName || ''), logo: String(d?.logoUrl || ''), accent: a }); } catch { /* storage blocked */ }
      }
    }, (error: any) => console.warn('[brand] centre accent listener:', error?.message || error));
    return () => unsubAccent();
  }, [activeCentreId]);

  // Batch 326: the branch-creation grant lives on the centre document
  // (server-only truth), but the catch-all rule denies every client a direct
  // read of centres/{id}, so a facility dashboard could never hear the grant
  // there. The TOS admin's grant action also mirrors the flag onto
  // settings/{centreId}__branchCreation: publicly readable, never writable by
  // a client, so the mirror is a live read channel the facility cannot forge.
  // A missing doc reads as not granted.
  const branchFlagRef = activeCentreId ? doc(db, 'settings', `${activeCentreId}__branchCreation`) : null;
  useEffect(() => {
    if (!branchFlagRef) { setCentreBranchCreationState(false); return; }
    const unsubFlag = onSnapshot(branchFlagRef, (snap) => {
      setCentreBranchCreationState(snap.exists() && (snap.data() as any)?.granted === true);
    }, (error: any) => console.warn('[branch] grant flag listener:', error?.message || error));
    return () => unsubFlag();
  }, [branchFlagRef]);
  const [adminSection, setAdminSectionState] = useState<AdminSection>(initialNav.adminSection);
  const [adminAllowedSections, setAdminAllowedSections] = useState<string[]>([]);

  const setViewMode = (mode: 'portal' | 'website' | 'student' | 'tutor') => {
    setViewModeState(mode);
    try {
      localStorage.setItem(`${STORAGE_KEY}_viewMode`, mode);
      if (mode === 'student') {
        window.location.hash = `student/home`;
      } else if (mode === 'tutor') {
        window.location.hash = 'tutor/home';
      } else if (mode === 'website') {
        window.location.hash = 'website';
      } else {
        window.location.hash = `admin/${adminSection}`;
      }
    } catch (e) {
      console.error(e);
    }
  };

  const setAdminSection = (section: AdminSection) => {
    if (section === 'student-portal') {
      setViewMode('student');
      return;
    }
    if (section === 'tutor-portal') {
      setViewMode('tutor');
      return;
    }
    // Batch 83: a role may only open the sections the server listed for it.
    // The list comes from the staff record on the server; the role map fills
    // it at sign-in, so no legitimate admin is ever locked out.
    if (viewMode === 'portal' && !isSectionInList(adminAllowedSections, section)) {
      addToast({
        type: 'error',
        title: 'No access',
        description: `Your role doesn't include that section.`,
      });
      return;
    }
    setAdminSectionState(section);
    try {
      localStorage.setItem(`${STORAGE_KEY}_adminSection`, section);
      if (viewMode === 'portal') {
        window.location.hash = `admin/${section}`;
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Sync initial URL hash and listen for hash changes (browser back/forward & direct links)
  useEffect(() => {
    const validSections: AdminSection[] = [
      'dashboard',
      'students',
      'admissions',
      'tutors',
      'programmes',
      'timetable',
      'attendance',
      'results',
      'cbt',
      'cbt-mock',
      'payments',
      'announcements',
      'cms-editor',
      'branches',
      'settings',
      'account',
      'staff-roles',
      // Batch 161: the sections the refresh restore used to drop back to the
      // overview. Every admin section must restore from the hash and the
      // saved section, so a refresh in Subjects or Chat stays there.
      'subjects',
      'resources',
      'website',
      'staff-pay',
      'chat',
      'parent-portal',
      'student-portal',
      'tutor-portal',
    ];

    // Ensure URL hash reflects the current restored state if empty
    if (!window.location.hash) {
      if (viewMode === 'student') {
        const savedTab = localStorage.getItem(`${STORAGE_KEY}_studentTab`) || 'home';
        window.location.hash = `student/${savedTab}`;
      } else if (viewMode === 'tutor') {
        window.location.hash = 'tutor';
      } else if (viewMode === 'website') {
        window.location.hash = 'website';
      } else {
        window.location.hash = `admin/${adminSection}`;
      }
    }

    const handleHashChange = () => {
      const hash = window.location.hash.toLowerCase();
      if (!hash) return;
      if (hash.startsWith('#student')) {
        setViewModeState('student');
        try {
          localStorage.setItem(`${STORAGE_KEY}_viewMode`, 'student');
        } catch {}
      } else if (hash.startsWith('#tutor')) {
        setViewModeState('tutor');
        try {
          localStorage.setItem(`${STORAGE_KEY}_viewMode`, 'tutor');
        } catch {}
      } else if (hash.startsWith('#website')) {
        setViewModeState('website');
        try {
          localStorage.setItem(`${STORAGE_KEY}_viewMode`, 'website');
        } catch {}
      } else if (hash.startsWith('#admin/')) {
        const rawSection = hash.replace('#admin/', '') as AdminSection;
        if (validSections.includes((SECTION_ALIASES as Record<string, AdminSection>)[rawSection] || rawSection)) {
          setViewModeState('portal');
          setAdminSectionState(rawSection);
          try {
            localStorage.setItem(`${STORAGE_KEY}_viewMode`, 'portal');
            localStorage.setItem(`${STORAGE_KEY}_adminSection`, rawSection);
          } catch {}
        }
      } else if (hash === '#admin') {
        setViewModeState('portal');
        setAdminSectionState('dashboard');
        try {
          localStorage.setItem(`${STORAGE_KEY}_viewMode`, 'portal');
          localStorage.setItem(`${STORAGE_KEY}_adminSection`, 'dashboard');
        } catch {}
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [viewMode, adminSection]);

  const [globalSearch, setGlobalSearch] = useState('');
  const [activeUser, setActiveUser] = useState<AdminUser | null>(null);
  const [authMethod, setAuthMethod] = useState<'google' | 'password' | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [user, setUser] = useState<User | null>(firebaseAuth.currentUser);

  // Batch 1077: analytics identity. Sessions tie to the signed-in account
  // and the active facility, so usage reads per student per facility.
  // No emails, names or answers go out: only the uid, the role and the
  // facility. Fire-and-forget: analytics must never block the app.
  const tosRole = viewMode === 'student' ? 'student' : viewMode === 'tutor' ? 'tutor' : 'admin';
  useEffect(() => {
    const uid = user?.uid || '';
    if (!uid) { tosReset(); return; }
    tosIdentify(uid, { role: tosRole });
    tosFacility(activeCentreId, activeCentre?.name || undefined);
  }, [user?.uid, tosRole, activeCentreId, activeCentre?.name]);
  const [isAdmin, setIsAdmin] = useState(false);
  // Batch 1012: the signed-in account is TOS platform staff (the server-stamped
  // `tos` claim). Facility staff-directory listeners and the admins email
  // fallback never apply to this account, so they are skipped instead of
  // firing reads the security rules refuse.
  const [platformStaff, setPlatformStaff] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // Safety timeout for auth loading to prevent stuck loading screen in case of connectivity issues.
  // A saved facility session on this device means an account is signed in here:
  // its restore is local and normally instant, so a slow start must wait for it
  // instead of treating the account as signed out and showing the access-code
  // gate and login again. Without a saved session the 6-second guard still applies.
  useEffect(() => {
    if (!isAuthLoading) return;
    const deviceHasSavedSession = () => {
      try { return Object.keys(localStorage).some((k) => k.startsWith('tos_tenant:')); } catch { return false; }
    };
    const proceedAsSignedOut = () => {
      console.warn("Auth initialization timed out, proceeding with default state.");
      setIsAuthLoading(false);
    };
    let lateTimer: ReturnType<typeof setTimeout> | undefined;
    const earlyTimer = setTimeout(() => {
      if (deviceHasSavedSession()) {
        lateTimer = setTimeout(proceedAsSignedOut, 30000);
      } else {
        proceedAsSignedOut();
      }
    }, 6000);
    return () => { clearTimeout(earlyTimer); if (lateTimer) clearTimeout(lateTimer); };
  }, [isAuthLoading]);

  // Auth State Listener & Admin Verification
  useEffect(() => {
    // Batch 94: every identity read below is bounded, so a slow or stalled
    // connection can never hold the login loading screen forever. A timed-out
    // read falls into the same offline path the listener already handles.
    const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> =>
      Promise.race([
        p,
        new Promise<T>((_, reject) => setTimeout(() => reject(new Error('auth-read-timeout')), ms)),
      ]);

    const unsub = onAuthStateChanged(firebaseAuth, async (u) => {
      setUser(u);
      // Prompt PF2: the last-good copies live on this device per person.
      // Tie them to the signed-in uid (and wipe them on sign-out or account
      // switch) so a shared phone or computer never shows another account's data.
      setLastGoodOwner(u ? u.uid : null);
      if (u) {
        // Determine Auth Method
        const isGoogle = u.providerData.some(p => p.providerId === 'google.com');
        setAuthMethod(isGoogle ? 'google' : 'password');

        try {
          // Batch 1014: the `tos` claim is read BEFORE the admins/{uid}
          // document, so a platform login never touches that document at
          // all: its access rides the claim, and the read that could only
          // come back denied is gone. Centre-admin access still comes from
          // the admins/{uid} document only (Prompt D); the old hard-coded
          // platform-email shortcut stays gone.
          let platformStaff = false;
          try {
            const idResult = await withTimeout(u.getIdTokenResult(), 12000);
            platformStaff = idResult.claims?.tos === true;
          } catch {
            /* a failed claim read changes nothing: the checks below still run */
          }
          setPlatformStaff(platformStaff);

          const adminDoc = platformStaff ? null : await withTimeout(getDoc(doc(db, 'admins', u.uid)), 12000);
          let isAdminUser = Boolean(adminDoc?.exists());
          let adminData = adminDoc && adminDoc.exists() ? adminDoc.data() : null;

          if (!isAdminUser && u.email && !platformStaff) {
            try {
              const qAdmin = query(collection(db, 'admins'), where('email', '==', u.email));
              const adminSnap = await withTimeout(getDocs(qAdmin), 12000);
              if (!adminSnap.empty) {
                isAdminUser = true;
                adminData = adminSnap.docs[0].data();
              }
            } catch {
              /* Batch 1012: denied or unreachable — this account has no admins
                 record reachable this way, so the answer is simply "not a
                 facility admin"; the console stays quiet. */
            }
          }

          setIsAdmin(isAdminUser);
          
          if (isAdminUser) {
            const adminProfile: AdminUser = {
              id: u.uid,
              name: u.displayName || adminData?.name || 'Administrator',
              email: u.email || '',
              phone: u.phoneNumber || '',
              role: ROLE_MAP[adminData?.role] || adminData?.role || 'Facility Admin',
              status: 'Active',
              department: 'Management',
              jobTitle: adminData?.jobTitle || 'Admin Staff',
              hasChangedPassword: true
            };

            setActiveUser(adminProfile);
            
            // Batch 83: the server decides what this role may open, reading
            // the staff record itself. The role map is the offline fallback,
            // so the portal still opens if the server is unreachable; the
            // Firestore rules and the API routes carry the hard enforcement.
            setAdminAllowedSections(allowedSectionsFor(adminProfile.role));
            try {
              const idToken = await u.getIdToken();
              const res = await withTimeout(fetch('/api/admin/permissions', {
                headers: { Authorization: `Bearer ${idToken}` },
              }), 8000);
              if (res.ok) {
                const perms = await res.json();
                if (Array.isArray(perms.allowedSections) && perms.allowedSections.length > 0) {
                  setAdminAllowedSections(perms.allowedSections);
                }
              }
            } catch {
              /* server unreachable: the role map stands */
            }

            // Determine initial view mode based on role and status
            let targetViewMode: 'portal' | 'tutor' | 'student' = 'portal';
            
            // Check if they are a tutor
            const qTutor = query(collection(db, 'tutors'), where('email', '==', u.email));
            const tutorSnap = await withTimeout(getDocs(qTutor), 12000);
            let foundTutor = null;
            if (!tutorSnap.empty) {
              foundTutor = { ...tutorSnap.docs[0].data(), id: tutorSnap.docs[0].id } as Tutor;
            } else {
              const tutorDoc = await withTimeout(getDoc(doc(db, 'tutors', u.uid)), 12000);
              if (tutorDoc.exists()) {
                foundTutor = { ...tutorDoc.data(), id: tutorDoc.id } as Tutor;
              }
            }

            if (foundTutor) {
              setActiveTutor(foundTutor);
              // Priority: 
              // 1. If explicit admin user, allow portal choice but default to portal if no preference
              // 2. If tutor only, force tutor portal
              if (isAdminUser) {
                targetViewMode = 'portal';
              } else {
                targetViewMode = 'tutor';
              }
            } else if (!isAdminUser) {
              targetViewMode = 'student';
            } else {
              targetViewMode = 'portal';
            }

            // NAVIGATION PERSISTENCE & OVERRIDE:
            // Check if we have a valid hash that already specifies a portal
            const hash = window.location.hash.toLowerCase();
            const isStudentHash = hash.startsWith('#student');
            const isTutorHash = hash.startsWith('#tutor');
            const isAdminHash = hash.startsWith('#admin');
            const isWebsiteHash = hash === '#website';

            // Respect existing hash if valid for the user's roles
            if (isTutorHash && foundTutor) {
              targetViewMode = 'tutor';
            } else if (isStudentHash && !isAdminUser && !foundTutor) {
              targetViewMode = 'student';
            } else if (isAdminHash && isAdminUser) {
              targetViewMode = 'portal';
            }

            const validHash = isStudentHash || isTutorHash || isAdminHash || isWebsiteHash;
            
            // Final safety check: if they are ONLY a student but trying to access admin/tutor
            if (!isAdminUser && !foundTutor && (isAdminHash || isTutorHash)) {
              targetViewMode = 'student';
            }
            
            // If they are ONLY a tutor but trying to access admin
            if (!isAdminUser && foundTutor && isAdminHash) {
              targetViewMode = 'tutor';
            }

            if (!validHash || hash === '#admin' || hash === '#portal' || hash === '#tutor' || hash === '#student') {
              setViewMode(targetViewMode);
              if (targetViewMode === 'portal') {
                setAdminSection('dashboard');
              }
            }
          } else {
            // Not an admin, check tutor or student
            const qTutor = query(collection(db, 'tutors'), where('email', '==', u.email));
            const tutorSnap = await withTimeout(getDocs(qTutor), 12000);
            let foundTutor = null;
            if (!tutorSnap.empty) {
              foundTutor = { ...tutorSnap.docs[0].data(), id: tutorSnap.docs[0].id } as Tutor;
            }

            if (foundTutor) {
              setActiveTutor(foundTutor);
              setViewMode('tutor');
            } else {
              setViewMode('student');
              // Batch 214: quietly prime this device's offline copy of the
              // practice bank while the connection is up. Fire-and-forget:
              // warm-up must never delay or break sign-in.
              warmStudentOfflineCache(u.uid).catch(() => {});
            }
          }
        } catch (e: any) {
          // If it's a connection/offline error, don't flood the logs, just fallback
          if (e.code !== 'unavailable' && !e.message?.includes('offline')) {
            console.error("Admin identity check failed:", e);
          }
          // Identity check failed (offline or a Firestore error): no verified
          // admin document, so no centre-admin access until it succeeds.
          setIsAdmin(false);
          setActiveUser({
            id: u.uid,
            name: u.displayName || 'Administrator',
            email: u.email || '',
            phone: u.phoneNumber || '',
            role: 'Administrator',
            status: 'Active',
            department: 'Management',
            jobTitle: 'Admin Staff',
          });
        } finally {
          setIsAuthLoading(false);
        }
      } else {
        setIsAdmin(false);
        setPlatformStaff(false);
        setAuthMethod(null);
        setIsAuthLoading(false);
      }
    });
    return () => unsub();
  }, []);

  // The uid the facility session state belongs to: a different account
  // signing in never inherits the previous account's facility.
  const lastAuthUidRef = useRef<string | null>(null);

  // -------------------------------------------------------------------------
  // MULTI-TENANT INITIALIZATION & REFRESH (Prompt 3)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!user) {
      setHasCheckedActiveCentre(true);
      return;
    }

    // A different account signing in must never inherit the previous
    // account's facility session, not even for the moment before its own
    // validation comes back: clear the previous facility first.
    if (lastAuthUidRef.current && lastAuthUidRef.current !== user.uid) {
      setActiveCentreId(null);
      setActiveCentre(null);
      setUserCentres([]);
      setSeatsSummary(null);
      try {
        sessionStorage.removeItem('tos_activeCentreId');
        sessionStorage.removeItem('tos_activeCentreOwner');
      } catch { /* storage unavailable */ }
    }
    lastAuthUidRef.current = user.uid;

    const initTenantSession = async () => {
      try {
        const token = await user.getIdToken();

        // 1. Session Claims Sync (Part A, point 1)
        fetch('/api/session/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
        }).catch((err) => console.warn('session/sync error:', err));

        // 2. Fetch User Centres for switching (Part A, point 6)
        fetch('/api/auth/my-centres', {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then((res) => res.json())
          .then((data) => {
            if (data.success && data.centres) {
              setUserCentres(data.centres);
            }
          })
          .catch((e) => console.warn('my-facilities error:', e));

        // 3. Check & Validate activeCentreId from sessionStorage (Part A, point 4)
        const savedCentreId = sessionStorage.getItem('tos_activeCentreId');
        const savedCentreOwner = sessionStorage.getItem('tos_activeCentreOwner');
        if (savedCentreId && savedCentreOwner && savedCentreOwner !== user.uid) {
          // The saved facility session belongs to a different account: drop
          // it before anything else, so no other user's facility can leak
          // into this one.
          sessionStorage.removeItem('tos_activeCentreId');
          sessionStorage.removeItem('tos_activeCentreOwner');
        } else if (savedCentreId) {
          const valRes = await fetch('/api/auth/validate-active-centre', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({ centreId: savedCentreId }),
          });
          const valData = await valRes.json();
          if (valRes.ok && valData.success) {
            setActiveCentreId(savedCentreId);
            setActiveCentre(valData.centre);
            if (valData.entitlements) setEntitlements(valData.entitlements);
            try { localStorage.setItem(`tos_tenant:${savedCentreId}`, savedCentreId); } catch { /* storage unavailable */ }

            // Fetch seats summary
            fetch(`/api/centre/seats-summary?centreId=${savedCentreId}`, {
              headers: { Authorization: `Bearer ${token}` },
            })
              .then((res) => res.json())
              .then((sData) => {
                if (sData.success && sData.summary) setSeatsSummary(sData.summary);
              })
              .catch((e) => console.warn('seats summary error:', e));
            fetchPlanCaps(savedCentreId);
          } else {
            sessionStorage.removeItem('tos_activeCentreId');
            setActiveCentreId(null);
            setActiveCentre(null);
          }
        }
      } catch (err) {
        console.warn('Tenant init error:', err);
      } finally {
        setHasCheckedActiveCentre(true);
      }
    };

    initTenantSession();
  }, [user]);

  // Restore a facility app's remembered tenant from this device: the same
  // server validation a page reload runs, so the dashboard comes back without
  // re-entry. A centre the account no longer belongs to is dropped from the
  // device (the mirror is cleared) and normal entry takes over.
  const resumeCentreSession = async (centreId: string) => {
    const u = firebaseAuth.currentUser;
    if (!u) throw new Error('You must be signed in.');
    const token = await u.getIdToken();
    const res = await fetch('/api/auth/validate-active-centre', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ centreId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      try { localStorage.removeItem(`tos_tenant:${centreId}`); } catch { /* ignore */ }
      throw new Error(data?.error || 'This facility session could not be restored.');
    }
    setActiveCentreId(centreId);
    setActiveCentre(data.centre);
    if (data.entitlements) setEntitlements(data.entitlements);
    sessionStorage.setItem('tos_activeCentreId', centreId);
    try { sessionStorage.setItem('tos_activeCentreOwner', firebaseAuth.currentUser?.uid || ''); } catch { /* storage unavailable */ }
    try { localStorage.setItem(`tos_tenant:${centreId}`, centreId); } catch { /* storage unavailable */ }
    fetch(`/api/centre/seats-summary?centreId=${centreId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((sData) => {
        if (sData.success && sData.summary) setSeatsSummary(sData.summary);
      })
      .catch((e) => console.warn('seats summary error:', e));
    fetchPlanCaps(centreId);
    fetch('/api/session/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  };

  const enterCentreByCode = async (code: string, centreId?: string) => {
    if (!user) throw new Error('You must be signed in.');
    const token = await user.getIdToken();
    const res = await fetch('/api/auth/enter-centre', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(centreId && !code.trim() ? { centreId } : { code }),
    });

    const data = await res.json();
    if (!res.ok) {
      // The HTTP status rides along so callers can tell a real "no account"
      // mismatch (400) from a lockout, suspension or server error.
      const e: any = new Error(data.error || 'That code did not match. Check it and try again.');
      e.status = res.status;
      e.whatsapp = data.whatsapp;
      throw e;
    }

    setActiveCentreId(data.centreId);
    setActiveCentre(data.centre);
    if (data.entitlements) setEntitlements(data.entitlements);
    sessionStorage.setItem('tos_activeCentreId', data.centreId);
    try { sessionStorage.setItem('tos_activeCentreOwner', firebaseAuth.currentUser?.uid || ''); } catch { /* storage unavailable */ }
    // Keep the tenant on this device per facility, so a facility app (and a
    // page refresh or relaunch) restores its own dashboard without asking for
    // anything. The value is always re-validated with the server before use.
    try { localStorage.setItem(`tos_tenant:${data.centreId}`, data.centreId); } catch { /* storage unavailable */ }

    // Refresh seats summary
    refreshSeatsSummary(data.centreId);

    // Sync session claims
    fetch('/api/session/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    }).catch(() => {});

    // Route by role
    if (data.role === 'student') {
      setViewMode('student');
    } else if (data.role === 'tutor') {
      setViewMode('tutor');
    } else {
      setViewMode('portal');
    }

    return { success: true, centreId: data.centreId };
  };

  const joinCentreByCode = async (code: string) => {
    if (!user) throw new Error('You must be signed in.');
    const token = await user.getIdToken();
    const res = await fetch('/api/auth/join-centre', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ code }),
    });

    const data = await res.json();
    if (!res.ok) {
      const err: any = new Error(data.message || data.error || 'That code did not match. Check it and try again.');
      err.code = data.code;
      err.centreName = data.centreName;
      throw err;
    }

    if (data.status === 'active') {
      setActiveCentreId(data.centreId);
      sessionStorage.setItem('tos_activeCentreId', data.centreId);
      try { sessionStorage.setItem('tos_activeCentreOwner', firebaseAuth.currentUser?.uid || ''); } catch { /* storage unavailable */ }
      setViewMode('student');
      addToast({
        type: 'success',
        title: 'Enrolled Successfully',
        description: `You have joined ${data.centreName}. Welcome!`,
      });
      // Sync claims
      fetch('/api/session/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }).catch(() => {});
    }

    return { status: data.status, centreName: data.centreName, centreId: data.centreId };
  };

  const switchCentre = async (targetCentreId: string) => {
    if (!user) return;
    if (SWITCH_REQUIRES_CODE) {
      sessionStorage.removeItem('tos_activeCentreId');
      setActiveCentreId(null);
      setActiveCentre(null);
      return;
    }

    const token = await user.getIdToken();
    // Batch 330: staff land in their last signed-in branch. A branch centre
    // remembered with this facility is validated first; a branch that no
    // longer validates falls back to the facility itself.
    let enterId = targetCentreId;
    let remembered = '';
    try { remembered = localStorage.getItem(`${STORAGE_KEY}_activeBranchCentre_${targetCentreId}`) || ''; } catch { /* storage unavailable */ }
    if (remembered && remembered !== targetCentreId) enterId = remembered;
    const valBody = (id: string) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ centreId: id }),
    });
    let res = await fetch('/api/auth/validate-active-centre', valBody(enterId));
    let data = await res.json();
    if ((!res.ok || !data.success) && enterId !== targetCentreId) {
      try { localStorage.removeItem(`${STORAGE_KEY}_activeBranchCentre_${targetCentreId}`); } catch { /* storage unavailable */ }
      enterId = targetCentreId;
      res = await fetch('/api/auth/validate-active-centre', valBody(enterId));
      data = await res.json();
    }
    if (res.ok && data.success) {
      setActiveCentreId(enterId);
      setActiveCentre(data.centre);
      if (data.entitlements) setEntitlements(data.entitlements);
      sessionStorage.setItem('tos_activeCentreId', enterId);
      try { sessionStorage.setItem('tos_activeCentreOwner', firebaseAuth.currentUser?.uid || ''); } catch { /* storage unavailable */ }
      if (remembered && enterId !== remembered) {
        try { localStorage.removeItem(`${STORAGE_KEY}_activeBranchCentre_${targetCentreId}`); } catch { /* storage unavailable */ }
      }
      addToast({
        type: 'success',
        title: 'Switched Facility',
        description: `Now viewing ${data.centre.name}.`,
      });
      refreshSeatsSummary(targetCentreId);
      if (data.role === 'student') setViewMode('student');
      else if (data.role === 'tutor') setViewMode('tutor');
      else setViewMode('portal');
    }
  };

  // Silent post-login entry: a signed-in user who belongs to exactly one
  // centre enters it with no code screen. Returns how many centres the user
  // belongs to so the caller can decide what to show when entry did not run.
  // Centre ids the signed-in user holds a membership in, for strict
  // centre-scoped login checks. Throws on network or server failure so a
  // caller never mistakes a failed lookup for "no memberships".
  const fetchMyCentreIds = async (): Promise<string[]> => {
    if (!user) return [];
    const token = await user.getIdToken();
    const res = await fetch('/api/auth/my-centres', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('Could not verify your facility memberships.');
    const data = await res.json().catch(() => ({}));
    const centres: any[] = (data && data.success && Array.isArray(data.centres)) ? data.centres : [];
    return centres.map((c: any) => String(c.centreId || '')).filter(Boolean);
  };

  const enterSoleCentre = async (): Promise<{ entered: boolean; count: number; error?: string; whatsapp?: string }> => {
    if (!user) return { entered: false, count: 0 };
    const token = await user.getIdToken();
    try {
      const res = await fetch('/api/auth/my-centres', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      const centres: CentreUserRole[] = (data && data.success && Array.isArray(data.centres)) ? data.centres : [];
      if (centres.length !== 1) {
        if (centres.length === 0) {
          const blockedList: any[] = (data && Array.isArray(data.blocked)) ? data.blocked : [];
          if (blockedList.length > 0) {
            const b = blockedList[0];
            return {
              entered: false,
              count: 1,
              error: `You cannot access ${b.centreName || 'your facility'} at the moment. Please contact your facility admin for help getting back in.`,
              whatsapp: b.whatsapp,
            };
          }
          return { entered: false, count: 1, error: 'No facility is linked to this account yet. Please contact your facility admin to be added.' };
        }
        return { entered: false, count: centres.length };
      }
      const target: any = centres[0];
      if (!target || !target.centreId) return { entered: false, count: 1 };
      // Batch 330: staff land in their last signed-in branch. A branch
      // centre remembered with this facility is validated first; a branch
      // that no longer validates falls back to the facility itself.
      let enterId = target.centreId;
      let remembered = '';
      try { remembered = localStorage.getItem(`${STORAGE_KEY}_activeBranchCentre_${target.centreId}`) || ''; } catch { /* storage unavailable */ }
      if (remembered && remembered !== target.centreId) enterId = remembered;
      const valBody = (id: string) => ({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ centreId: id }),
      });
      let valRes = await fetch('/api/auth/validate-active-centre', valBody(enterId));
      let valData = await valRes.json();
      if ((!valRes.ok || !valData.success) && enterId !== target.centreId) {
        try { localStorage.removeItem(`${STORAGE_KEY}_activeBranchCentre_${target.centreId}`); } catch { /* storage unavailable */ }
        enterId = target.centreId;
        valRes = await fetch('/api/auth/validate-active-centre', valBody(enterId));
        valData = await valRes.json();
      }
      if (!valRes.ok || !valData.success) {
        return { entered: false, count: 1, error: valData?.error, whatsapp: valData?.whatsapp };
      }
      setActiveCentreId(enterId);
      setActiveCentre(valData.centre);
      if (valData.entitlements) setEntitlements(valData.entitlements);
      sessionStorage.setItem('tos_activeCentreId', enterId);
      try { sessionStorage.setItem('tos_activeCentreOwner', firebaseAuth.currentUser?.uid || ''); } catch { /* storage unavailable */ }
      if (remembered && enterId !== remembered) {
        try { localStorage.removeItem(`${STORAGE_KEY}_activeBranchCentre_${target.centreId}`); } catch { /* storage unavailable */ }
      }
      refreshSeatsSummary(enterId);
      if (valData.role === 'student') setViewMode('student');
      else if (valData.role === 'tutor') setViewMode('tutor');
      else setViewMode('portal');
      return { entered: true, count: 1 };
    } catch (e) {
      return { entered: false, count: 1, error: 'Your facility could not be opened automatically. Please try again.' };
    }
  };

  // Plan capabilities gate notification methods: WhatsApp reminders are a
  // Facility Plus feature; Standard facilities never see WhatsApp options.
  const fetchPlanCaps = async (cId?: string) => {
    const centre = cId || activeCentreId;
    if (!centre || !user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/centre/plan?centreId=${encodeURIComponent(centre)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (data?.ok) setPlanCaps({ planId: data.planId, planName: data.planName, whatsappNotifications: data.whatsappNotifications === true });
      else setPlanCaps(null); // unknown plan: fail closed (no WhatsApp)
    } catch {
      setPlanCaps(null); // unknown plan: fail closed (no WhatsApp)
    }
  };

  const refreshSeatsSummary = async (targetId?: string) => {
    const cId = targetId || activeCentreId;
    if (!cId || !user) return;
    try {
      fetchPlanCaps(cId);
      const token = await user.getIdToken();
      const res = await fetch(`/api/centre/seats-summary?centreId=${cId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success && data.summary) {
        setSeatsSummary(data.summary);
      }
    } catch (e) {
      console.warn('Failed to refresh seats summary:', e);
    }
  };

  // Batch 99: permanent student removal. The server deletes the student's
  // facility records, releases their seat(s) banked, removes the membership,
  // and deletes the login account when this facility holds their last one.
  const deleteStudentPermanently = async (studentUid: string) => {
    if (!user) throw new Error('You must be signed in.');
    if (!activeCentreId) throw new Error('Select your facility first.');
    const token = await user.getIdToken();
    const res = await fetch('/api/centre/students/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ studentUid, centreId: activeCentreId }),
    });
    const data = await res.json().catch(() => ({}) as any);
    if (!res.ok || !data.success) throw new Error(data.error || 'Could not delete the student.');
    refreshSeatsSummary(activeCentreId);
    return data as { success: boolean; seatsReleased: number; accountDeleted: boolean };
  };

  const toggleStudentAccess = async (studentUid: string, active: boolean) => {
    if (!user) throw new Error('You must be signed in.');
    const token = await user.getIdToken();
    if (!activeCentreId) throw new Error('Select your facility first.');
    const cId = activeCentreId;
    const res = await fetch('/api/centre/students/toggle-access', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ studentUid, centreId: cId, active }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Failed to toggle student access.');
    }

    await refreshSeatsSummary(cId);

    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === studentUid || s.uid === studentUid) {
          return { ...s, status: active ? 'Active' : 'Suspended' };
        }
        return s;
      })
    );
    // BATCH 222: the paged directory re-reads this facility's first page.
    invalidateStudentsPageCache(cId);
  };

  const setSeatSwitch = async (seatId: string, active: boolean) => {
    if (!user) throw new Error('You must be signed in.');
    const token = await user.getIdToken();
    if (!activeCentreId) throw new Error('Select your facility first.');
    const cId = activeCentreId;
    const res = await fetch('/api/centre/seats/seat-switch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ centreId: cId, seatId, active }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Failed to switch the seat.');
    }

    await refreshSeatsSummary(cId);
  };

  const assignStudentToSeat = async (seatId: string, studentUid: string) => {
    if (!user) throw new Error('You must be signed in.');
    const token = await user.getIdToken();
    if (!activeCentreId) throw new Error('Select your facility first.');
    const cId = activeCentreId;
    const res = await fetch('/api/centre/seats/assign', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ centreId: cId, seatId, studentUid }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Failed to assign the student to the seat.');
    }

    await refreshSeatsSummary(cId);
  };

  const activateStudentMembership = async (studentUid: string) => {
    if (!user) throw new Error('You must be signed in.');
    const token = await user.getIdToken();
    if (!activeCentreId) throw new Error('Select your facility first.');
    const cId = activeCentreId;
    const res = await fetch('/api/centre/students/activate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ studentUid, centreId: cId }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Seat limit reached or server rejected request.');
    }

    await refreshSeatsSummary(cId);
    // BATCH 222: the paged directory re-reads this facility's first page.
    invalidateStudentsPageCache(cId);
    return data;
  };


  // Background Theme for the application canvas alone
  const [bgTheme, setBgThemeState] = useState<'light' | 'dark'>('light');

  const setBgTheme = (theme: 'light' | 'dark') => {
    setBgThemeState(theme);
    try {
      localStorage.setItem(bgThemeStorageKey(firebaseAuth.currentUser?.uid), theme);
    } catch (e) {
      console.error(e);
    }
  };

  const toggleBgTheme = () => {
    setBgTheme(bgTheme === 'light' ? 'dark' : 'light');
  };

  // Batch 76: when an account signs in it gets its own saved choice, or the
  // role default (admins open dark, students and tutors light) when it has
  // none. The guard reads the same key the setter writes, so an in-session
  // switch survives the role landing a moment later.
  const themedForRef = React.useRef<string>('');
  useEffect(() => {
    const uid = user?.uid || '';
    if (!uid) return;
    const stamp = `${uid}:${isAdmin ? 'admin' : 'member'}`;
    if (themedForRef.current === stamp) return;
    themedForRef.current = stamp;
    let saved: string | null = null;
    try { saved = localStorage.getItem(bgThemeStorageKey(uid)); } catch { /* storage unavailable */ }
    setBgThemeState(saved === 'dark' ? 'dark' : saved === 'light' ? 'light' : isAdmin ? 'dark' : 'light');
  }, [user?.uid, isAdmin]);

  // The dashboard brand follows the active centre, never a shared default.
  const centreName = activeCentre?.name || '';

  // Sync state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_settings`, JSON.stringify(settings));
      localStorage.setItem(scopedKey('branches'), JSON.stringify(branches));
      localStorage.setItem(`${STORAGE_KEY}_cms`, JSON.stringify(cms));
      localStorage.setItem(scopedKey('students'), JSON.stringify(students));
      localStorage.setItem(scopedKey('admissions'), JSON.stringify(admissions));
      localStorage.setItem(scopedKey('tutors'), JSON.stringify(tutors));
      localStorage.setItem(scopedKey('subjects'), JSON.stringify(subjects));
      localStorage.setItem(scopedKey('classrooms'), JSON.stringify(classrooms));
      localStorage.setItem(`${STORAGE_KEY}_attendanceSettings`, JSON.stringify(attendanceSettings));
      localStorage.setItem(scopedKey('programmes'), JSON.stringify(programmes));
      localStorage.setItem(scopedKey('timetable'), JSON.stringify(timetable));
      localStorage.setItem(scopedKey('results'), JSON.stringify(results));
      if (isAdmin) localStorage.setItem(scopedKey('payments'), JSON.stringify(payments)); // A student's device keeps no fee cache
      localStorage.setItem(scopedKey('announcements'), JSON.stringify(announcements));
      localStorage.setItem(scopedKey('admins'), JSON.stringify(admins));
      localStorage.setItem(`${STORAGE_KEY}_testimonials`, JSON.stringify(testimonials));
    } catch {
      // ignore storage quota errors in private browsing
    }
  }, [
    settings,
    branches,
    cms,
    students,
    admissions,
    tutors,
    classrooms,
    attendanceSettings,
    programmes,
    timetable,
    results,
    payments,
    announcements,
    admins,
    activities,
  ]);

  const addToast = (toast: Omit<ToastMessage, 'id'> | string, kind?: 'success' | 'error' | 'info') => {
    // Batch 992: the chat screens call addToast with a plain string (and the
    // kind as the second argument). A string used to fall through the
    // {type, title} shape and render an empty pop-up, so a failed save said
    // nothing. A string now becomes a real toast with the caller's kind.
    if (typeof toast === 'string') {
      toast = { type: kind === 'error' ? 'error' : kind === 'info' ? 'info' : 'success', title: toast };
    }
    // Batch 83: the same pop-up never repeats. One identical toast within
    // ten seconds is shown once; the rest are dropped, so a denied read can
    // never spam the admin.
    const sig = `${toast.type}|${toast.title}|${toast.description || ''}`;
    const now = Date.now();
    if (toastDedupe.sig === sig && now - toastDedupe.at < 10000) return;
    toastDedupe.sig = sig;
    toastDedupe.at = now;
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    const dwell = toast.type === 'error' ? 6000 : 4200;
    setTimeout(() => {
      removeToast(id);
    }, dwell);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const updateSettings = async (newSettings: Partial<TenantSettings>, opts?: { silent?: boolean }) => {
    try {
      const updated = { ...settings, ...newSettings };
      if (newSettings.whatsappNumber && !newSettings.whatsapp) {
        updated.whatsapp = newSettings.whatsappNumber;
      }
      if (newSettings.whatsapp && !newSettings.whatsappNumber) {
        updated.whatsappNumber = newSettings.whatsapp;
      }
      if (!activeCentreId) throw new Error('Select your facility before saving settings.');
      await setDoc(doc(db, 'centreSettings', `${activeCentreId}__global`), updated);
      setSettingsState(updated);
      // Name exactly what changed, never a generic "settings were updated".
      const changedSettings = (Object.keys(updated) as (keyof typeof updated)[])
        .filter((k) => {
          const before = (settings as any)[k];
          const after = (updated as any)[k];
          if (typeof before === 'object' || typeof after === 'object') {
            return JSON.stringify(before) !== JSON.stringify(after);
          }
          return before !== after;
        })
        .slice(0, 4)
        .map((k) => {
          const before = (settings as any)[k];
          const after = (updated as any)[k];
          const short = (v: any) => {
            const str = String(v ?? 'empty');
            return str.length > 40 ? `${str.slice(0, 40)}…` : str;
          };
          return `${String(k)}: ${short(before)} → ${short(after)}`;
        });
      // Screens with their own tailored message pass { silent: true } so the
      // action still shows exactly one toast.
      if (!opts?.silent) {
        addToast({
          type: 'success',
          title: 'Settings Updated',
          description: 'Education facility configuration updated successfully.',
        });
      }
      logActivity({
        title: changedSettings.length > 0
          ? `Settings Changed: ${changedSettings[0].split(':')[0]}`
          : 'Facility Settings Opened & Saved',
        subtitle: changedSettings.length > 0 ? changedSettings.join(' · ') : 'No field values changed',
        details: changedSettings.join('; '),
        category: 'CMS',
        type: 'info',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'your facility settings');
    }
  };

  // Batch 1046: the facility's name lives on the centre document. The
  // settings save applies it locally at once; the centre listener carries the
  // server-side truth to every other signed-in device.
  const renameActiveCentre = (name: string) => {
    const clean = String(name || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    setActiveCentre((c) => (c ? { ...c, name: clean } : c));
  };

  const resetToDefaults = () => {
    setSettingsState(INITIAL_SETTINGS);
    setBranches(INITIAL_BRANCHES);
    setCmsState(INITIAL_CMS);
    setStudents(INITIAL_STUDENTS);
    setAdmissions(INITIAL_ADMISSIONS);
    setTutors(INITIAL_TUTORS);
    setProgrammes(INITIAL_PROGRAMMES);
    setTimetable(INITIAL_TIMETABLE);
    setResults(INITIAL_RESULTS);
    setPayments(INITIAL_PAYMENTS);
    setAnnouncements(INITIAL_ANNOUNCEMENTS);
    setAdmins(INITIAL_ADMINS);
    setActivities([]);
    setClassrooms(INITIAL_CLASSROOMS);
    setAttendanceSettings(INITIAL_ATTENDANCE_SETTINGS);
    setActiveTutor(INITIAL_TUTORS[0] || null);
    localStorage.clear();
    addToast({
      type: 'info',
      title: 'Reset to Factory Defaults',
      description: 'All demo tutorial records restored.',
    });
  };

  const updateCMS = async (newCms: Partial<CMSContent>) => {
    try {
      const updated = { ...cms, ...newCms };
      if (!activeCentreId) throw new Error('Select your facility before saving website content.');
      await setDoc(doc(db, 'centreSettings', `${activeCentreId}__cms`), updated);
      setCmsState(updated);
      const changedCms = (Object.keys(newCms) as (keyof CMSContent)[])
        .filter((k) => JSON.stringify((cms as any)[k]) !== JSON.stringify((newCms as any)[k]))
        .map((k) => String(k));
      addToast({
        type: 'success',
        title: 'Website CMS Saved',
        description: 'Changes are now live on your public education facility website.',
      });
      logActivity({
        title: changedCms.length > 0
          ? `Website Content Published: ${changedCms.slice(0, 3).join(', ')}`
          : 'Website Content Saved',
        subtitle: changedCms.length > 0 ? `Updated ${changedCms.length} section${changedCms.length === 1 ? '' : 's'}` : 'No sections changed',
        details: changedCms.join(', '),
        category: 'CMS',
        type: 'success',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'your website content');
    }
  };

  // Batch 324: branches follow the owner's design: name, address, logo and
  // accent colour only, and every new branch starts on the free plan.
  // `state` rides along empty so the Firestore rules validator stays happy.
  // Batch 330: adding a branch is a server job now. The roster doc and the
  // branch's own centre document are created together, so the new branch is
  // a fully independent facility from its first switch.
  const addBranch = async (branchData: Omit<Branch, 'id'>) => {
    try {
      if (!activeCentreId) throw new Error('Select your facility before adding a branch.');
      const out = await authedFetch('/api/centre/add-branch', { method: 'POST', body: JSON.stringify({ centreId: activeCentreId, name: branchData.name, address: branchData.address || '', state: branchData.state || '', accent: branchData.accent || '', logoUrl: branchData.logoUrl || '' }) }) as any;
      const newBranch: Branch = {
        ...branchData,
        state: branchData.state || '',
        plan: String(out?.branch?.plan || 'free'),
        createdAt: Number(out?.branch?.createdAt) || Date.now(),
        branchCentreId: String(out?.branch?.branchCentreId || '') || undefined,
        id: String(out?.branch?.id || `branch-${Date.now()}`),
      };
      setBranches((prev) => (prev.some((b) => b.id === newBranch.id) ? prev : [...prev, newBranch]));
      fetchBranches();
      addToast({
        type: 'success',
        title: 'New Branch Created',
        description: `${newBranch.name} has been added to your multi-branch registry.`,
      });
      logActivity({
        title: `Branch Established: ${newBranch.name}`,
        subtitle: newBranch.address ? `Address: ${newBranch.address}` : 'New branch added',
        category: 'Schools',
        type: 'success',
      });
    } catch (e: any) {
      addToast({ type: 'error', title: 'Branch Not Added', description: e?.message || 'The branch could not be added. Please try again.' });
    }
  };

  // Batch 327: activation runs on the server now. The old client path read
  // centres/{id} directly, which the catch-all Firestore rule denies every
  // facility client, so the Activate button died silently on a permission
  // error and never responded. The server route reads the centre record,
  // creates branch one and backfills every existing student and tutor.
  const activateBranches = async () => {
    try {
      if (!activeCentreId) throw new Error('Select your facility before activating branches.');
      const out = await authedFetch('/api/centre/activate-branches', { method: 'POST', body: JSON.stringify({ centreId: activeCentreId }) }) as any;
      const branch: Branch | undefined = out?.branch;
      if (branch) setBranches((prev) => (prev.some((b) => b.id === branch.id) ? prev : [...prev, branch]));
      if (out?.already) {
        addToast({ type: 'info', title: 'Already active', description: 'Your facility setup is already branch one.' });
        return;
      }
      const tagged = Number(out?.tagged || 0);
      addToast({
        type: 'success',
        title: 'Branches Activated',
        description: tagged > 0
          ? `${branch?.name || 'Your facility'} is now branch one. ${tagged} existing record${tagged === 1 ? '' : 's'} tagged to it. You can add more branches.`
          : `${branch?.name || 'Your facility'} is now branch one. You can add more branches.`,
      });
      logActivity({
        title: 'Branches Activated',
        subtitle: 'Your facility setup is now branch one',
        category: 'Schools',
        type: 'success',
      });
    } catch (e: any) {
      addToast({ type: 'error', title: 'Activation Failed', description: e?.message || 'Branches could not be activated. Please try again.' });
    }
  };

  // Batch 328: the branch switcher. Fetch the caller's branch roster from
  // the server (owner and facility admins see every open branch, tutors only
  // the branches their own record tags them to, students never), remember
  // the active branch on this device, and keep the switch loader up until
  // the fresh app has its roster back.
  const fetchBranches = async () => {
    if (!activeCentreId) return;
    try {
      const data = await authedFetch(`/api/centre/branches?centreId=${encodeURIComponent(activeCentreId)}`) as any;
      if (!data?.success) return;
      const list: Branch[] = (Array.isArray(data.branches) ? data.branches : []).map((b: any) => ({
        id: String(b.id || ''),
        name: String(b.name || ''),
        address: String(b.address || ''),
        logoUrl: b.logoUrl || undefined,
        accent: b.accent || undefined,
        plan: b.plan || undefined,
        createdAt: Number(b.createdAt) || 0,
        branchCentreId: String(b.branchCentreId || '') || undefined,
      }));
      setSwitchableBranches(list);
      setCanAddBranches(Boolean(data.canAdd));
      // Batch 330: the roster lives with the facility even when the app is
      // standing inside a branch centre, so the facility id is kept for the
      // branch memory and the server resolves the current branch for this
      // centre.
      branchFacilityIdRef.current = String(data.facilityId || activeCentreId);
      const next = String(data.current || '');
      if (next && list.some((b) => b.id === next)) setActiveBranchIdState(next);
      // The switch loader clears once the fresh app holds the roster again.
      try {
        if (sessionStorage.getItem('tos_branchSwitchPending')) {
          sessionStorage.removeItem('tos_branchSwitchPending');
          setBranchLoaderName(null);
        }
      } catch { /* storage unavailable */ }
    } catch { /* no roster, no switcher; the screen stays as it is */ }
  };

  // Batch 330: a switch is a real facility hand-over, never a front-end-only
  // swap. The server hands back the branch's own centre id, the app re-enters
  // through it on reload, and every list, cache and screen rebuilds inside
  // the branch. The loader names the branch being entered.
  const switchBranch = async (branchId: string) => {
    const target = switchableBranches.find((b) => b.id === branchId) || null;
    const name = target?.name || 'the branch';
    setBranchLoaderName(name);
    try {
      if (!activeCentreId) throw new Error('Select your facility before switching branches.');
      const out = await authedFetch('/api/centre/switch-branch', { method: 'POST', body: JSON.stringify({ centreId: activeCentreId, branchId }) }) as any;
      const targetCentreId = String(out?.branchCentreId || '');
      if (!targetCentreId) throw new Error('That branch could not be opened. Please try again.');
      const facilityId = branchFacilityIdRef.current || activeCentreId;
      try {
        sessionStorage.setItem('tos_branchSwitchPending', name);
        sessionStorage.setItem('tos_activeCentreId', targetCentreId);
        // Staff land in their last signed-in branch: the branch centre is
        // remembered with its facility, and cleared when they switch back to
        // branch one (the facility itself).
        if (targetCentreId === facilityId) {
          localStorage.removeItem(`${STORAGE_KEY}_activeBranchCentre_${facilityId}`);
        } else {
          localStorage.setItem(`${STORAGE_KEY}_activeBranchCentre_${facilityId}`, targetCentreId);
        }
      } catch { /* storage unavailable */ }
      // Batch 330 fix: the launch splash paints from the brand the device
      // remembers, so the switch rebrands it to the branch being entered
      // before the reload, never the facility you are leaving.
      try {
        const rawBrand = localStorage.getItem('tos:launch-brand');
        const prev = rawBrand ? JSON.parse(rawBrand) : null;
        rememberLaunchBrand({
          centreId: targetCentreId,
          logo: String(out?.branch?.logoUrl || '') || String(prev?.logo || ''),
          name: String(out?.branch?.name || name),
          accent: /^#[0-9a-fA-F]{6}$/.test(String(out?.branch?.accent || '')) ? String(out.branch.accent) : String(prev?.accent || ''),
        });
      } catch { /* storage blocked: the splash paints what it already holds */ }
      window.location.reload();
    } catch (err: any) {
      setBranchLoaderName(null);
      try { sessionStorage.removeItem('tos_branchSwitchPending'); } catch { /* storage unavailable */ }
      addToast({ type: 'error', title: 'Switch Failed', description: err?.message || 'The branch could not be switched. Please try again.' });
    }
  };

    const addTestimonial = (data: Omit<CMSContent['testimonials'][0], 'id'>) => {
    const newTestimonial = { ...data, id: `t-${Date.now()}` };
    setTestimonials(prev => [...prev, newTestimonial]);
    addToast({ type: 'success', title: 'Testimonial Added', description: 'Success story saved.' });
  };

  const deleteTestimonial = (id: string) => {
    setTestimonials(prev => prev.filter(t => t.id !== id));
    addToast({ type: 'info', title: 'Testimonial Removed' });
  };

  const updateBranch = async (id: string, branchData: Partial<Branch>) => {
    try {
      await updateDoc(doc(db, 'branches', id), branchData);
      setBranches((prev) => prev.map((b) => (b.id === id ? { ...b, ...branchData } : b)));
      addToast({
        type: 'success',
        title: 'Branch Updated',
        description: 'Branch details have been saved.',
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Update Failed', description: 'Firebase sync error.' });
    }
  };

  // Shared helper for authenticated platform API calls.
  const authedFetch = async (path: string, init?: RequestInit) => {
    const token = await firebaseAuth.currentUser?.getIdToken();
    if (!token) throw new Error('You are signed out. Sign in again.');
    const resp = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init?.headers || {}) } });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error((data as any)?.error || 'Request failed. Please try again.');
    return data;
  };

  const uploadCentreImage = async (data: string, kind: 'profile' | 'facility'): Promise<string> => {
    const out = (await authedFetch('/api/centre/profile-image', { method: 'POST', body: JSON.stringify({ data, kind }) })) as any;
    return String(out?.url || '');
  };

  // Facility logo: one image on the centre document feeding the facility
  // landing page, the app manifest and the app install page. An empty string
  // removes the logo.
  const getCentreLogo = async (): Promise<string> => {
    const out = (await authedFetch(`/api/centre/branding-logo?centreId=${encodeURIComponent(activeCentreId || '')}`)) as any;
    return String(out?.logoUrl || '');
  };
  const saveCentreLogo = async (data: string): Promise<string> => {
    const out = (await authedFetch('/api/centre/profile-image', { method: 'POST', body: JSON.stringify({ data, kind: 'logo', centreId: activeCentreId, remove: !data }) })) as any;
    return String(out?.url || '');
  };
  const getCentreWelcomeImage = async (): Promise<string> => {
    const out = (await authedFetch(`/api/centre/branding-logo?centreId=${encodeURIComponent(activeCentreId || '')}`)) as any;
    return String(out?.welcomeImageUrl || '');
  };
  const saveCentreWelcomeImage = async (data: string): Promise<string> => {
    const out = (await authedFetch('/api/centre/profile-image', { method: 'POST', body: JSON.stringify({ data, kind: 'welcome-image', centreId: activeCentreId, remove: !data }) })) as any;
    return String(out?.url || '');
  };

  const getCentreSessions = async () => {
    const out = (await authedFetch(`/api/centre/sessions?device=${encodeURIComponent(deviceKey())}`)) as any;
    return Array.isArray(out?.sessions) ? out.sessions : [];
  };

  const revokeCentreSession = async (id: string) => {
    await authedFetch('/api/centre/sessions/revoke', { method: 'POST', body: JSON.stringify({ id }) });
  };

  // Real device session tracking: every signed-in admin device pings home and
  // the server decides expiry/revocation from this account's own setting.
  const sessionEndedRef = { current: '' };
  useEffect(() => {
    if (!activeUser?.id) return;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const freshKey = `tos:sess-fresh-${activeUser.id}`;
    const ping = async () => {
      try {
        const token = await firebaseAuth.currentUser?.getIdToken();
        if (!token) return;
        const fresh = !sessionStorage.getItem(freshKey);
        const resp = await fetch('/api/centre/session-ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ deviceKey: deviceKey(), fresh }),
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && fresh) { try { sessionStorage.setItem(freshKey, '1'); } catch { /* ignore */ } }
        if (alive && ((data as any).expired || (data as any).revoked) && sessionEndedRef.current !== activeUser.id) {
          sessionEndedRef.current = activeUser.id;
          addToast({
            type: 'error',
            title: 'Session Ended',
            description: (data as any).expired ? 'Your login session expired. Please sign in again.' : 'This device was signed out remotely.',
          });
          await logout();
        }
      } catch { /* offline: retry on the next tick */ }
    };
    ping();
    timer = setInterval(ping, 10 * 60 * 1000);
    return () => { alive = false; if (timer) clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUser?.id]);

  // Firestore Real-time Sync (Gated and Scoped)
  // Centre change: while the next centre's records load, per-centre screens
  // never show another centre's settings, website content or attendance times.
  useEffect(() => {
    setSettingsState(INITIAL_SETTINGS);
    setAttendanceSettings(INITIAL_ATTENDANCE_SETTINGS);
    setCmsState(INITIAL_CMS);
    setTestimonials(INITIAL_CMS.testimonials);
  }, [activeCentreId]);

  useEffect(() => {
    if (!user) {
      // Signed out: nothing centre-specific may linger on screen or in cache.
      setSettingsState(INITIAL_SETTINGS);
      setAttendanceSettings(INITIAL_ATTENDANCE_SETTINGS);
      setCmsState(INITIAL_CMS);
      setStudyMaterials([]);
      setTestimonials(INITIAL_CMS.testimonials);
      try {
        ['settings', 'cms', 'testimonials', 'attendanceSettings', 'studyMaterials'].forEach((name) => {
          localStorage.removeItem(`${STORAGE_KEY}_${name}`);
          const suffix = centreScopeSuffix();
          if (suffix !== 'none') localStorage.removeItem(`${STORAGE_KEY}_${suffix}_${name}`);
        });
      } catch { /* cache clearing is best-effort */ }
      return;
    }

    // Tenant scope: only the active centre's records render. Documents the
    // one-time import has not tagged with centreId yet stay hidden until the
    // backfill tags them, so one centre never sees another centre's records.
    const scopedDocs = (docs: any[]): any[] =>
      activeCentreId ? docs.filter((d: any) => d.centreId === activeCentreId) : [];

    // Centre-scoped reads: with the active centre known, the query itself asks
    // Firestore only for this centre's documents, so other centres' records
    // never leave the database. Without a centre the wide query stays, and
    // scopedDocs keeps filtering client-side.
    const centreQuery = (coll: string) =>
      activeCentreId
        ? query(collection(db, coll), where('centreId', '==', activeCentreId))
        : query(collection(db, coll));

    // Batch 105 (facility isolation): the moment this effect re-runs for a new
    // active centre, the previous centre's materials must not linger — drop
    // every document not stamped for the active centre. Locally-added uploads
    // carry the centre stamp they were written with, so the active centre's
    // own offline uploads survive while another centre's never do.
    setStudyMaterials((prev) => prev.filter((m: any) => (m as any).centreId === activeCentreId));

    // Students listener
    let qStudents = query(collection(db, 'students'));
    if (!isAdmin) {
      qStudents = query(collection(db, 'students'), where('uid', '==', user.uid));
    } else if (activeCentreId) {
      qStudents = centreQuery('students');
    }
    const unsubStudents = onSnapshot(qStudents, (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Student)));
      setStudents(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'students'));

    // Admissions listener
    let qAdmissions = query(collection(db, 'admissions'));
    let skipAdmissions = false;
    if (!isAdmin) {
      if (user.email) {
        qAdmissions = query(collection(db, 'admissions'), where('email', '==', user.email));
      } else {
        skipAdmissions = true;
      }
    } else if (activeCentreId) {
      qAdmissions = centreQuery('admissions');
    }
    const unsubAdmissions = !skipAdmissions ? onSnapshot(qAdmissions, (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as AdmissionApplication)));
      setAdmissions(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'admissions')) : () => {};

    // Tutors listener
    // Batch 1012: platform staff never use the facility staff directory, and
    // a wide tutors read can only come back denied for an account with no
    // facility record, so the listener is not attached for them.
    const unsubTutors = platformStaff ? () => {} : onSnapshot(centreQuery('tutors'), (snapshot) => {
      // Batch 86: a staff record whose password was already settled shows as
      // Active in the directory, even when its stored status still reads
      // Invited (older records never had the status flipped at first login).
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Tutor)))
        .map((t: any) => (t.status === 'Invited' && t.hasChangedPassword === true ? { ...t, status: 'Active' } : t));
      setTutors(data);
      
      // Keep activeTutor in sync with real-time data
      if (user && !isAdmin) {
        const myTutorData = data.find(t => t.id === user.uid || t.email === user.email);
        if (myTutorData) {
          // Batch 221: only swap the record when its content actually changed.
          // Every snapshot built a fresh object, and because activeTutor sits
          // in the big listeners effect's dependency array, each identical
          // swap re-ran the effect and tore down and reopened every Firestore
          // listener in an endless resubscribe loop, so the tutor portal's
          // listener-fed screens (Classes, Assessment) never filled while
          // one-shot reads (greeting, Next Pay) kept working. Returning the
          // previous value makes React bail out of the state update, so the
          // listeners stay up.
          setActiveTutor((prev) =>
            prev && stableStringify(prev) === stableStringify(myTutorData)
              ? prev
              : myTutorData
          );
        }
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, 'tutors'));

    // Admins listener
    // Batch 1012: the staff-directory listener. Platform staff read admins
    // through the server routes, so attaching it here only produced the
    // "Missing or insufficient permissions" line in the console at load.
    const unsubAdmins = platformStaff ? () => {} : onSnapshot(centreQuery('admins'), (snapshot) => {
      const data = snapshot.docs.map(doc => {
        const raw = doc.data();
        return {
          ...raw,
          id: doc.id,
          role: ROLE_MAP[raw.role] || raw.role || 'Tutor'
        } as AdminUser;
      });
      // Tenant scope: only the active centre's admin records render.
      const scopedAdmins = (activeCentreId ? data.filter((a: any) => a.centreId === activeCentreId) : [])
        .map((a: any) => (a.status === 'Invited' && a.hasChangedPassword === true ? { ...a, status: 'Active' } : a));
      setAdmins(scopedAdmins);
      
      // Update activeUser if applicable
      if (user) {
        const currentAdmin = scopedAdmins.find(a => a.id === user.uid || a.email === user.email);
        
        if (currentAdmin) {
          setActiveUser(currentAdmin);
          setIsAdmin(true);
        }
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, 'admins'));

    // Settings listener — per centre: each centre owns its own record
    // (centreSettings/{centreId}__global). The shared settings/global doc is
    // no longer read for a centre; it remains only as a migration source.
    const settingsRef = activeCentreId ? doc(db, 'centreSettings', `${activeCentreId}__global`) : null;
    const unsubSettings = settingsRef ? onSnapshot(settingsRef, (snapshot) => {
      if (snapshot.exists()) {
        setSettingsState(snapshot.data() as TenantSettings);
      } else {
        // A centre with no settings yet starts from neutral defaults.
        setSettingsState(INITIAL_SETTINGS);
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, 'facility settings')) : () => {};

    const attendanceRef = activeCentreId ? doc(db, 'centreSettings', `${activeCentreId}__attendance`) : null;
    const unsubAttendanceSettings = attendanceRef ? onSnapshot(attendanceRef, (snapshot) => {
      if (snapshot.exists()) {
        setAttendanceSettings(snapshot.data() as AttendanceSettings);
      } else {
        setAttendanceSettings(INITIAL_ATTENDANCE_SETTINGS);
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, 'facility attendance settings')) : () => {};

    // Payments listener. Batch 224: the fees views no longer keep the
    // facility's whole payment book alive. A student's own fees still stream
    // live below, and staff views ask the server for summaries and
    // per-student history (see src/lib/centrePages.ts); every payment change
    // invalidates that cache.
    let unsubPayments = () => {};

    // Programmes listener
    const unsubProgrammes = onSnapshot(centreQuery('programmes'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Programme)));
      setProgrammes(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'programmes'));

    // Branches listener
    const unsubBranches = onSnapshot(centreQuery('branches'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Branch)));
      setBranches(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'branches'));

    // CMS listener — per centre website content (centreSettings/{centreId}__cms)
    const cmsRef = activeCentreId ? doc(db, 'centreSettings', `${activeCentreId}__cms`) : null;
    const unsubCMS = cmsRef ? onSnapshot(cmsRef, (snapshot) => {
      if (snapshot.exists()) {
        setCmsState(snapshot.data() as CMSContent);
      } else {
        // A centre with no website content yet starts from neutral defaults.
        setCmsState(INITIAL_CMS);
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, 'facility website content')) : () => {};

    // Attendance Logs listener. Batch 224: only a student's own clock-ins
    // stream live. The staff attendance views ask the server for one
    // attendance date at a time (see src/lib/centrePages.ts), so no session
    // keeps the facility's whole attendance history alive any more.
    const unsubAttendance = !user || isAdmin
      ? () => {}
      : onSnapshot(
          query(collection(db, 'attendance_logs'), where('studentId', '==', user.uid)),
          (snapshot) => {
            const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as AttendanceLog)));
            setAttendanceLogs(data);
          },
          (error) => handleFirestoreError(error, OperationType.GET, 'attendance_logs')
        );

    // Announcements listener
    const unsubAnnouncements = onSnapshot(centreQuery('announcements'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Announcement)));
      setAnnouncements(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'announcements'));

    // Subjects listener
    const unsubSubjects = onSnapshot(centreQuery('subjects'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as SubjectEntry)));
      setSubjects(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'subjects'));

    // Classrooms listener
    const unsubClassrooms = onSnapshot(centreQuery('classrooms'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Classroom)));
      setClassrooms(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'classrooms'));

    // Timetable listener
    const unsubTimetable = onSnapshot(centreQuery('timetable'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as TimetableSlot)));
      setTimetable(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'timetable'));

    // Results listener. Batch 227: nothing subscribes here any more. Staff
    // views fetch one exam's results at a time from the server
    // (src/lib/centrePages.ts), and a student's own results stream in the
    // dedicated effect below by their student-record id. Results are written
    // with the students-collection doc id, so batch 225's auth-uid query
    // matched nothing and the student Performance tab went empty.
    const unsubResults = () => {};

    // CBT Questions listener. Batch 224: nothing reads the centre question
    // bank through the context any more, so the whole-collection listener is
    // gone (exam questions load on demand where they are taken).
    const unsubCBT = () => {};

    // CBT Exams listener
    const unsubCBTExams = onSnapshot(centreQuery('cbt_exams'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as CBTExam)));
      setExams(data);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'cbt_exams'));

    // Activities listener. Batch 215: bounded to the newest 60 documents by
    // document id (ids are act-<ms>, so id order is time order); the dashboard
    // feed shows the latest handful, and the unbounded whole-centre read was
    // one of the heaviest costs of every admin portal load.
    const ACTIVITY_LISTEN_CAP = 60;
    const qActivities = query(
      centreQuery('activities'),
      orderBy(documentId(), 'desc'),
      limit(ACTIVITY_LISTEN_CAP)
    );
    const unsubActivities = isAdmin ? onSnapshot(qActivities, (snapshot) => {
      // Newest first, and every record carries the real moment it happened.
      // Older records hold the moment only inside their id (act-<ms>), so the
      // id backfills the stamp before the feed sorts.
      const data = scopedDocs(snapshot.docs.map(doc => {
        const act: ActivityLog = { ...(doc.data() as ActivityLog), id: doc.id };
        if (!act.createdAt) {
          const ms = Number(String(act.id).replace(/^act-/, ''));
          if (Number.isFinite(ms) && ms > 0) act.createdAt = ms;
        }
        return act;
      }));
      data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      setActivities(data);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'activities')) : () => {};

    // Class Ratings listener
    const unsubClassRatings = onSnapshot(centreQuery('classRatings'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as ClassRating)));
      setClassRatings(data);
    }, (error) => console.warn('classRatings snapshot error:', error));

    // Study Materials listener
    // While Firestore rules still deny studyMaterials reads/writes, an upload
    // only reaches local state (the write fails, so the server stream never
    // carries it) and an empty or reconnecting snapshot would wipe it, along
    // with the copy hydrated from localStorage. Merge the server view with
    // locally-added entries (mat- ids) until the server stream carries them;
    // once rules allow the write, the doc arrives in the stream and dedupes.
    // Server backfill (batch 178): one straight read of the centre's materials
    // through the staff route, so the tutor and admin lists self-heal from the
    // server whenever the live stream is slow or denied by an older rules
    // release. The student list already reads a server route.
    const backfillStudyMaterials = async () => {
      if (!activeCentreId) return;
      const now = Date.now();
      if (studyMaterialsBackfillInFlight) return;
      if (now - studyMaterialsBackfillLastAttempt < STUDY_MATERIALS_BACKFILL_COOLDOWN_MS) return;
      studyMaterialsBackfillInFlight = true;
      studyMaterialsBackfillLastAttempt = now;
      try {
        const res: any = await api(`/api/centre/study-materials?centreId=${encodeURIComponent(activeCentreId)}`);
        const docs: StudyMaterial[] = Array.isArray(res?.materials) ? res.materials : [];
        if (!docs.length) return;
        setStudyMaterials((prev) => {
          const deleted = recentlyDeletedMaterialsRef.current;
          const byId = new Map(prev.map((m) => [m.id, m] as const));
          for (const d of docs) {
            const del = deleted.get(d.id);
            if (del && ((d as any).updatedAt || 0) <= del) continue;
            const local = byId.get(d.id);
            if (!local || (((local as any).updatedAt || 0) <= ((d as any).updatedAt || 0))) byId.set(d.id, d);
          }
          return Array.from(byId.values()).sort((a, b) => String((b as any).uploadedAt || '').localeCompare(String((a as any).uploadedAt || '')));
        });
      } catch (e: any) {
        console.warn('Study material server backfill failed:', e?.message || e);
      } finally {
        studyMaterialsBackfillInFlight = false;
      }
    };
    void backfillStudyMaterials();

    const unsubStudyMaterials = !activeCentreId ? null : onSnapshot(centreQuery('studyMaterials'), (snapshot) => {
      const data = scopedDocs(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as StudyMaterial)));
      setStudyMaterials((prev) => {
        const serverIds = new Set(data.map(d => d.id));
        const deleted = recentlyDeletedMaterialsRef.current;
        for (const [k, t] of deleted) if (Date.now() - t > 120000) deleted.delete(k);
        // A snapshot that reconnects mid-save (or replays the local cache) can
        // carry a copy that predates the server write; a locally newer edit
        // (stamped at save time, same stamp the server stores) must win until
        // the stream itself carries the save.
        const guarded = data
          .filter((d) => {
            const del = deleted.get(d.id);
            return !(del && ((d as any).updatedAt || 0) <= del);
          })
          .map((d) => {
            const local = prev.find((m) => m.id === d.id);
            if (local && (((local as any).updatedAt || 0) > ((d as any).updatedAt || 0))) {
              return { ...d, ...local } as StudyMaterial;
            }
            return d;
          });
        const localOnly = prev.filter(m => !serverIds.has(m.id) && typeof m.id === 'string' && m.id.startsWith('mat-') && (m as any).centreId === activeCentreId);
        return [...localOnly, ...guarded];
      });
    }, (error) => {
      console.warn('studyMaterials snapshot error:', error);
      // The stream failed: heal the list from the server route instead.
      void backfillStudyMaterials();
    });

    return () => {
      unsubStudents();
      unsubAdmissions();
      unsubTutors();
      unsubAdmins();
      unsubSettings();
      unsubPayments();
      unsubProgrammes();
      unsubBranches();
      unsubCMS();
      unsubAttendance();
      unsubAttendanceSettings();
      unsubAnnouncements();
      unsubSubjects();
      unsubClassrooms();
      unsubTimetable();
      unsubResults();
      unsubCBT();
      unsubCBTExams();
      unsubActivities();
      unsubClassRatings();
      unsubStudyMaterials?.();
    };
  }, [user, isAdmin, activeTutor, activeCentreId, platformStaff]); // Re-subscribes per active centre so reads stay scoped to it

  // Non-admin fee records: a signed-in student loads only the payment records
  // attached to their own student record, never the centre's list.
  const ownStudentId = user && !isAdmin
    ? (students.find((s) => s.uid === user.uid)?.id ?? null)
    : null;

  useEffect(() => {
    if (!user || isAdmin) return;
    // A cached centre list from another session must never render for a student.
    setPayments([]);
    if (!ownStudentId) return;
    const qOwnPayments = query(collection(db, 'payments'), where('studentId', '==', ownStudentId));
    const unsubOwnPayments = onSnapshot(qOwnPayments, (snapshot) => {
      setPayments(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as PaymentRecord)));
    }, (error) => handleFirestoreError(error, OperationType.GET, 'payments'));
    return unsubOwnPayments;
  }, [user, isAdmin, ownStudentId]);

  // Batch 227: a signed-in student's own results stream live by their
  // student-record id (the students-collection doc id results are written
  // with), with the auth uid kept in the same 'in' query for older rows.
  // Staff keep no listener here; their assessment views read the server.
  useEffect(() => {
    if (!user || isAdmin) return;
    setResults([]);
    const ids = ownStudentId ? [ownStudentId, user.uid] : [user.uid];
    const qOwnResults = query(collection(db, 'results'), where('studentId', 'in', ids));
    const unsubOwnResults = onSnapshot(qOwnResults, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as StudentResult));
      setResults(activeCentreId ? docs.filter((d: any) => d.centreId === activeCentreId) : []);
    }, (error) => handleFirestoreError(error, OperationType.GET, 'results'));
    return unsubOwnResults;
  }, [user, isAdmin, ownStudentId]);

  const addStudent = async (studentData: Omit<Student, 'id' | 'registrationDate'>) => {
    try {
      const id = `stu-${Date.now()}`;
      if (!activeCentreId) throw new Error('Select your facility first.');
      const cId = activeCentreId;

      // Batch 94: the record saves FIRST. A manually enrolled student has no
      // seat membership yet (no login exists to hold one), and the old
      // pre-activation call failed for exactly that reason, so the record was
      // silently never written while the screen said success. Seat access is
      // assigned in the seats panel, the way the seat design already works.
      const newStudent = {
        ...studentData,
        id,
        centreId: cId,
        registrationDate: new Date().toISOString().split('T')[0],
        // Batch 96: the exact enrolment moment, so the notification feed can
        // start this member from fresh notifications only.
        createdAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'students', id), tenantWrite(newStudent));
      
      addToast({
        type: 'success',
        title: 'Student Enrolled',
        description: `${studentData.name} has been registered successfully.`,
      });
      refreshSeatsSummary(cId);
      logActivity({
        title: `Student Enrolled: ${studentData.name}`,
        subtitle: `${studentData.programmeName || 'Programme'} • Registered by ${activeUser?.name || 'Admin'}`,
        category: 'Students',
        type: 'success',
      });
    } catch (e: any) {
      console.error(e);
      addToast({ 
        type: 'error', 
        title: 'Enrollment Blocked', 
        description: e.message || 'Seat limit reached or server rejected request.' 
      });
      throw e;    }
  };

  // Batch 96: the admin enrolment form mints a student login like a staff
  // invite (temporary password + access code, emailed to the student).
  // Throws on failure so the form stays open; resolves with the credentials
  // the admin sees once.
  const inviteStudent = async (centreId: string, payload: Record<string, unknown>): Promise<{ tempPassword: string; accessCode?: string }> => {
    const idToken = await firebaseAuth.currentUser?.getIdToken();
    if (!idToken) throw new Error('Sign in again to enrol the student.');
    const res = await fetch('/api/centre/students/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ centreId, ...payload }),
    });
    const data = await res.json().catch(() => ({}) as any);
    if (!res.ok) throw new Error(data.error || 'Could not enrol the student.');
    refreshSeatsSummary(centreId);
    // BATCH 222: the paged directory re-reads this facility's first page.
    invalidateStudentsPageCache(centreId);
    logActivity({
      title: `Student Enrolled: ${(payload as any).name || 'New student'}`,
      subtitle: `${(payload as any).programmeName || 'Programme'} • Registered by ${activeUser?.name || 'Admin'} • Login created`,
      category: 'Students',
      type: 'success',
    });
    return { tempPassword: String(data.tempPassword || ''), accessCode: data.accessCode ? String(data.accessCode) : undefined };
  };

  const updateStudent = async (id: string, studentData: Partial<Student>, opts?: { silent?: boolean }) => {
    try {
      await updateDoc(doc(db, 'students', id), studentData);
      // Refresh the in-app copy too: the menu header, tabs and chat read this
      // list, so a saved change (a new profile picture, for instance) shows
      // everywhere at once instead of only after a reload.
      setStudents((prev) => prev.map((st) => (st.id === id ? { ...st, ...studentData } : st)));
      // BATCH 222: the paged directory re-reads this facility's first page.
      invalidateStudentsPageCache(activeCentreId);
      logActivity({
        title: `Student Record Updated: ${studentData.name || 'a student'}`,
        subtitle: `Changed ${(Object.keys(studentData) as string[]).slice(0, 3).join(', ') || 'profile details'} • By ${activeUser?.name || 'Admin'}`,
        category: 'Students',
        type: 'info',
      });
      // Screens with their own tailored message pass { silent: true } so the
      // action still shows exactly one toast.
      if (!opts?.silent) {
        addToast({
          type: 'success',
          title: 'Student Record Updated',
          description: 'Student profile details saved successfully.',
        });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const deleteStudent = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'students', id));
      // BATCH 222: the paged directory re-reads this facility's first page.
      invalidateStudentsPageCache(activeCentreId);
      addToast({
        type: 'info',
        title: 'Student Removed',
      });
      logActivity({
        title: 'Student Removed',
        subtitle: `Student record deleted • By ${activeUser?.name || 'Admin'}`,
        category: 'Students',
        type: 'danger',
      });
    } catch (e) {
      console.error(e);
    }
  };

  const toggleStudentSuspend = (id: string) => {
    setStudents((prev) =>
      prev.map((s) => {
        if (s.id === id) {
          const newStatus = s.status === 'Suspended' ? 'Active' : 'Suspended';
          addToast({
            type: newStatus === 'Suspended' ? 'info' : 'success',
            title: `Student ${newStatus}`,
            description: `${s.name} status changed to ${newStatus.toLowerCase()}.`,
          });
          return { ...s, status: newStatus };
        }
        return s;
      })
    );
  };

  const submitAdmissionApplication = async (
    data: Omit<AdmissionApplication, 'id' | 'status' | 'appliedDate'>
  ) => {
    try {
      const id = `adm-${Date.now()}`;
      const newApp: AdmissionApplication = {
        ...data,
        id,
        status: 'Pending',
        appliedDate: new Date().toISOString().split('T')[0],
      };
      await setDoc(doc(db, 'admissions', id), tenantWrite(newApp));
      
      addToast({
        type: 'success',
        title: 'Admission Application Received!',
        description: 'Our academic counsellor will review your credentials within 24 hours.',
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Submission Failed', description: 'Could not send application to server.' });
    }
  };

  const approveAdmission = async (id: string) => {
    try {
      const app = admissions.find((a) => a.id === id);
      if (!app) return;

      const studentId = `stu-${Date.now()}`;
      if (!activeCentreId) throw new Error('Select your facility first.');
      const cId = activeCentreId;

      // SERVER SEAT ENFORCEMENT: Verify cap in transaction and activate membership
      await activateStudentMembership(studentId);

      const prog = programmes.find((p) => p.id === app.programmeId) || programmes[0];
      const branch = branches.find((b) => b.id === app.branchId) || branches[0];

      // Create Firebase Auth account for the student with a one-time random
      // password (same alphabet as the centre and team flows). A fixed shared
      // password would let anyone who approves an admission into any account.
      const passAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
      const passBytes = new Uint8Array(12);
      crypto.getRandomValues(passBytes);
      const tempPass = Array.from(passBytes, (b) => passAlphabet[b % passAlphabet.length]).join('');
      const secondaryApp = initializeApp(firebaseConfigValues, `student-creation-${studentId}`);
      const secondaryAuth = getAuth(secondaryApp);
      let authCreated = false;
      try {
        await createUserWithEmailAndPassword(secondaryAuth, app.email, tempPass);
        console.log(`Auth account created for student: ${app.email}`);
        authCreated = true;
      } catch (authError: any) {
        console.error('Student Auth account creation failed:', authError);
      } finally {
        await deleteApp(secondaryApp);
      }


      const newStudent: Student = {
        id: studentId,
        name: app.applicantName,
        avatar: initialsAvatar(app.applicantName),
        phone: app.phone,
        email: app.email,
        gender: app.gender,
        dob: '2008-06-15',
        parentName: app.parentName,
        parentWhatsApp: app.parentWhatsApp,
        parentEmail: app.email,
        address: 'Lagos, Nigeria',
        programmeId: app.programmeId,
        programmeName: prog.name,
        branchId: app.branchId || 'branch-1',
        branchName: branch?.name || 'Main Education facility',
        subjects: app.subjects.length > 0 ? app.subjects : (prog?.subjects || []),
        notes: app.notes,
        registrationDate: new Date().toISOString().split('T')[0],
        createdAt: new Date().toISOString(),
        status: 'Active',
        attendancePercent: 100,
        totalFee: prog.fee,
        paidAmount: 0,
        outstandingBalance: prog.fee,
        paymentStatus: 'Pending',
      };

      await setDoc(doc(db, 'students', studentId), tenantWrite(newStudent));
      await updateDoc(doc(db, 'admissions', id), { status: 'Approved' });

      addToast({
        type: 'success',
        title: 'Applicant Approved & Enrolled!',
        description: authCreated
          ? `${app.applicantName} is now in the Student Directory. One-time password for ${app.email}: ${tempPass} (share it privately; ask them to change it after their first sign-in).`
          : `${app.applicantName} is now in the Student Directory.`,
      });
    } catch (e) {
      console.error(e);
    }
  };

  const rejectAdmission = async (id: string) => {
    try {
      await updateDoc(doc(db, 'admissions', id), { status: 'Rejected' });
      addToast({
        type: 'info',
        title: 'Application Rejected',
      });
    } catch (e) {
      console.error(e);
    }
  };

  const addTutor = async (tutorData: Omit<Tutor, 'id'>) => {
    try {
      let authUid = `tut-${Date.now()}`;
      
      // Robustly create Firebase Auth account for the tutor
      if (tutorData.temporaryPassword) {
        const secondaryApp = initializeApp(firebaseConfigValues, `tutor-creation-${Date.now()}`);
        const secondaryAuth = getAuth(secondaryApp);
        try {
          const cred = await createUserWithEmailAndPassword(secondaryAuth, tutorData.email, tutorData.temporaryPassword);
          authUid = cred.user.uid;
          console.log(`Auth account created for ${tutorData.email} with UID: ${authUid}`);
        } catch (authError: any) {
          console.error('Auth account creation failed:', authError);
          if (authError.code === 'auth/email-already-in-use') {
             throw new Error(`The email "${tutorData.email}" is already registered in the system. Please use a different email or update the existing record.`);
          }
          throw authError;
        } finally {
          await deleteApp(secondaryApp);
        }
      }

      const newTutor: Tutor = {
        ...tutorData,
        id: authUid,
        // Batch 96: the tutor's join moment anchors their notification feed.
        createdAt: new Date().toISOString(),
      };

      await setDoc(doc(db, 'tutors', authUid), tenantWrite(newTutor));
      
      addToast({
        type: 'success',
        title: 'Tutor Added',
        description: `${tutorData.name} has been enrolled in the faculty team.`,
      });
      logActivity({
        title: `Tutor Added: ${tutorData.name}`,
        subtitle: `${(tutorData.subjects || []).slice(0, 2).join(', ') || 'Faculty'} • Added by ${activeUser?.name || 'Admin'}`,
        category: 'Schools',
        type: 'success',
      });
    } catch (e: any) {
      console.error(e);
      addToast({ 
        type: 'error', 
        title: 'Registration Failed', 
        description: e.message || 'Error creating tutor record.' 
      });
    }
  };

  const updateTutor = async (id: string, tutorData: Partial<Tutor>, options?: { silent?: boolean }) => {
    try {
      await updateDoc(doc(db, 'tutors', id), tutorData);
      
      // Update local state immediately for better UX
      setTutors((prev) => prev.map((t) => (t.id === id ? { ...t, ...tutorData } : t)));
      if (activeTutor && activeTutor.id === id) {
        setActiveTutor(prev => prev ? { ...prev, ...tutorData } : null);
      }

      // Batch 262: a caller that raises its own toast (the tutor's profile
      // screen) passes { silent: true }, so the save no longer stacks a
      // second, differently-worded confirmation on top of its own.
      if (!options?.silent) {
        addToast({
          type: 'success',
          title: 'Tutor Profile Updated',
          description: 'Faculty details saved successfully.',
        });
      }
      logActivity({
        title: `Tutor Record Updated: ${tutorData.name || 'a tutor'}`,
        subtitle: `Changed ${(Object.keys(tutorData) as string[]).slice(0, 3).join(', ') || 'profile details'} • By ${activeUser?.name || 'Admin'}`,
        category: 'Schools',
        type: 'info',
      });
    } catch (e: any) {
      console.error(e);
      addToast({ type: 'error', title: 'Update Failed', description: 'Could not sync with database.' });
    }
  };

  const deleteTutor = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'tutors', id));
      setTutors((prev) => prev.filter((t) => t.id !== id));
      addToast({
        type: 'info',
        title: 'Tutor Removed',
        description: 'Tutor removed from faculty.',
      });
      logActivity({
        title: 'Tutor Removed',
        subtitle: `Tutor deleted from faculty • By ${activeUser?.name || 'Admin'}`,
        category: 'Schools',
        type: 'danger',
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Action Failed', description: 'Firebase delete error.' });
    }
  };

  const toggleTutorSuspend = (id: string) => {
    setTutors((prev) =>
      prev.map((t) => {
        if (t.id === id) {
          const newStatus = t.status === 'Suspended' ? 'Active' : 'Suspended';
          addToast({
            type: newStatus === 'Suspended' ? 'info' : 'success',
            title: `Tutor ${newStatus}`,
            description: `${t.name} has been ${newStatus.toLowerCase()}.`,
          });
          return { ...t, status: newStatus };
        }
        return t;
      })
    );
  };

  const addSubject = async (subjectData: Omit<SubjectEntry, 'id'>, opts?: { silent?: boolean }) => {
    try {
      const id = `sub-${Date.now()}`;
      const newSubject: SubjectEntry = {
        ...subjectData,
        id,
      };
      await setDoc(doc(db, 'subjects', id), tenantWrite(newSubject));
      // Batch 145: callers that show their own single summary pop-up pass
      // silent, so one action confirms once and never stacks toasts.
      if (!opts?.silent) addToast({
        type: 'success',
        title: 'Subject Added',
        description: `${subjectData.name} has been added to the master catalog.`,
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'subjects');
    }
  };

  const updateSubject = async (id: string, subjectData: Partial<SubjectEntry>, opts?: { silent?: boolean }) => {
    try {
      await updateDoc(doc(db, 'subjects', id), subjectData);
      if (!opts?.silent) addToast({
        type: 'success',
        title: 'Subject Updated',
        description: 'Subject details saved.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'subjects');
    }
  };

  const deleteSubject = async (id: string, opts?: { silent?: boolean }) => {
    try {
      await deleteDoc(doc(db, 'subjects', id));
      if (!opts?.silent) addToast({
        type: 'info',
        title: 'Subject Removed',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, 'subjects');
    }
  };

  const addClassroom = async (classroomData: Omit<Classroom, 'id'>) => {
    try {
      const id = `room-${Date.now()}`;
      const newRoom: Classroom = {
        ...classroomData,
        id,
      };
      await setDoc(doc(db, 'classrooms', id), tenantWrite(newRoom));
      addToast({
        type: 'success',
        title: 'Classroom Added',
        description: `${classroomData.name} has been added.`,
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'classrooms');
    }
  };

  const updateClassroom = async (id: string, classroomData: Partial<Classroom>) => {
    try {
      await updateDoc(doc(db, 'classrooms', id), classroomData);
      addToast({
        type: 'success',
        title: 'Classroom Updated',
        description: 'Classroom details saved.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'classrooms');
    }
  };

  const deleteClassroom = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'classrooms', id));
      addToast({
        type: 'info',
        title: 'Classroom Removed',
        description: 'Room has been removed.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, 'classrooms');
    }
  };

  const addProgramme = async (progData: Omit<Programme, 'id' | 'enrolledStudents'>) => {
    try {
      const id = `prog-${Date.now()}`;
      const newProg: Programme = {
        ...progData,
        id,
        enrolledStudents: 0,
      };
      await setDoc(doc(db, 'programmes', id), tenantWrite(newProg));
      logActivity({
        title: `Programme Created: ${progData.name}`,
        subtitle: `Fee ${progData.fee} • Created by ${activeUser?.name || 'Admin'}`,
        category: 'Schools',
        type: 'success',
      });
      // No toast here: every caller shows exactly one tailored toast for the
      // programme it just created.
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'programmes');
    }
  };

  // BATCH 120: the facility's fee packages in provider scope, so the
  // archive/restore fee rebase prices a student the same way every display does.
  const packages = useProgrammePackages(activeCentreId);

  const updateProgramme = async (id: string, progData: Partial<Programme>) => {
    try {
      await updateDoc(doc(db, 'programmes', id), progData);
      // Fee changed: pull every student registered on this exam programme to
      // the programme's new fee. The server keeps each paid amount and
      // recomputes the balance and payment status.
      if (typeof progData.fee === 'number' && progData.fee > 0) {
        {
          try {
            await api('/api/programme/sync-fee', { method: 'POST', body: { programmeId: id } });
          } catch (syncErr) {
            console.warn('Programme fee sync failed:', syncErr);
            addToast({
              type: 'error',
              title: 'Fee sync failed',
              description: 'The fee was saved, but student balances could not be updated. Open the exam programme and save the fee again.',
            });
          }
        }
      }
      // BATCH 120: archiving or restoring an exam programme changes what the
      // student owes. The programme's fee and its payments leave the balance
      // while it is archived and come straight back on restore, so rebase
      // every affected student's stored fee fields from the live rules and
      // nothing keeps counting a programme the facility paused.
      const prevProgramme = programmes.find((p) => p.id === id);
      const nextStatus = typeof progData.status === 'string' ? progData.status : '';
      const prevStatus = prevProgramme ? String((prevProgramme as any).status || '') : '';
      if (nextStatus && nextStatus !== prevStatus && (nextStatus === 'Archived' || prevStatus === 'Archived')) {
        try {
          const progAfter = { ...(prevProgramme || {}), ...progData, id } as Programme;
          const programmesForRebase = programmes.map((p) => (p.id === id ? progAfter : p));
          const progNameKey = String(progAfter.name || '').trim().toLowerCase();
          const affected = students.filter((st) =>
            studentProgrammeSet(st).some(
              (pick) =>
                (pick.programmeId && pick.programmeId === id) ||
                (!pick.programmeId && String(pick.programmeName || '').trim().toLowerCase() === progNameKey)
            )
          );
          for (const st of affected) {
            // A fee the admin set for this one student stands: no fee change,
            // so its payments must not be rebased either, or the balance
            // would move without the fee moving.
            if ((st as any).feeOverride) continue;
            const newPaid = resolveStudentPaid(st, payments, programmesForRebase);
            const newFee = (st as any).feeOverride
              ? Number(st.totalFee || 0)
              : resolveStudentFee(st, programmesForRebase, packages);
            const outstanding = Math.max(newFee - newPaid, 0);
            const paymentStatus = newFee <= 0 ? 'Pending' : outstanding <= 0 ? 'Paid' : newPaid > 0 ? 'Partial' : 'Pending';
            await updateStudent(
              st.id,
              { paidAmount: newPaid, totalFee: newFee, outstandingBalance: outstanding, paymentStatus } as any,
              { silent: true }
            );
          }
        } catch (rebaseErr) {
          console.warn('Programme archive/restore fee rebase failed:', rebaseErr);
        }
      }
      // No toast here: callers show exactly one tailored toast per action.
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'programmes');
    }
  };

  // Batch 176: schedule changes travel to the people they concern. The
  // timetable itself is already live (Firestore snapshots), so this only has
  // to wake the right people: an in-app bell note and a device push each.
  const notifySchedule = (kind: string, slotId: string, extra?: Record<string, unknown>) => {
    api('/api/schedule/notify', { method: 'POST', body: { centreId: activeCentreId, slotId, kind, ...(extra || {}) } }).then((res: any) => {
      if (res && res.ok === false) throw new Error('not sent');
      // Batch 191: a saved change whose alert reached nobody says why.
      if (res && res.ok && res.notified === 0 && res.deadEnd) {
        addToast({ type: 'info', title: 'Saved, but the alert could not be delivered', description: `The tutor was not notified: ${res.deadEnd}.` });
      }
    }).catch(() => {
      addToast({ type: 'error', title: 'Schedule alert not sent', description: 'The change was saved, but its notification could not be delivered.' });
    });
  };

  const addTimetableSlot = async (slotData: Omit<TimetableSlot, 'id'>) => {
    try {
      const id = `tt-${Date.now()}`;
      const newSlot: any = {
        ...slotData,
        id,
        status: slotData.status || 'pending_tutor_consent'
      };
      
      // Remove undefined fields for Firestore
      Object.keys(newSlot).forEach(key => newSlot[key] === undefined && delete newSlot[key]);

      await setDoc(doc(db, 'timetable', id), tenantWrite(newSlot));
      // Batch 176: the assigned tutor hears about the new class right away.
      if (newSlot.tutorId || newSlot.tutorName) notifySchedule('assigned', id);
      // Students taking this subject get a notification about the new class.
      void api('/api/notifications/push', { method: 'POST', body: {
        centreId: newSlot.centreId || activeCentreId,
        type: 'class',
        title: 'New class scheduled',
        body: `${newSlot.subject}${newSlot.topic ? ': ' + newSlot.topic : ''} - ${newSlot.day} ${newSlot.time}`,
        subjects: [newSlot.subject],
      } }).catch(() => {});
      addToast({
        type: 'success',
        title: 'Timetable Slot Added',
        description: `${slotData.subject} on ${slotData.day} at ${slotData.time}`,
      });
      logActivity({
        title: `Class Scheduled: ${slotData.subject}`,
        subtitle: `${slotData.day} ${slotData.time} • Tutor: ${slotData.tutorName || 'None'} • By ${activeUser?.name || 'Admin'}`,
        category: 'Timetable',
        type: 'success',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'timetable');
    }
  };

  const addMultipleTimetableSlots = async (slotsData: Omit<TimetableSlot, 'id'>[]) => {
    try {
      const createdIds: string[] = [];
      for (const slotData of slotsData) {
        const id = `tt-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
        const newSlot: any = {
          ...slotData,
          id,
        };

        // Remove undefined fields for Firestore
        Object.keys(newSlot).forEach(key => newSlot[key] === undefined && delete newSlot[key]);

        await setDoc(doc(db, 'timetable', id), tenantWrite(newSlot));
        createdIds.push(id);
      // Students taking this subject get a notification about the new class.
      void api('/api/notifications/push', { method: 'POST', body: {
        centreId: newSlot.centreId || activeCentreId,
        type: 'class',
        title: 'New class scheduled',
        body: `${newSlot.subject}${newSlot.topic ? ': ' + newSlot.topic : ''} - ${newSlot.day} ${newSlot.time}`,
        subjects: [newSlot.subject],
      } }).catch(() => {});
      }
      // Batch 176: one tutor wake-up for the whole batch, never one per slot.
      const firstSlot: any = slotsData[0] as any;
      if (createdIds[0] && firstSlot && (firstSlot.tutorId || firstSlot.tutorName)) notifySchedule('assigned', createdIds[0]);
      addToast({
        type: 'success',
        title: 'Multiple Classes Scheduled',
        description: `${slotsData.length} classes have been added to the timetable.`,
      });
      logActivity({
        title: `${slotsData.length} Classes Scheduled`,
        subtitle: `${slotsData[0]?.subject || 'Classes'} and more • By ${activeUser?.name || 'Admin'}`,
        category: 'Timetable',
        type: 'success',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'timetable');
    }
  };

  const consentToTimetableSlot = async (id: string, topic?: string) => {
    try {
      const updateData: any = { status: 'active' };
      if (topic) updateData.topic = topic;
      
      await updateDoc(doc(db, 'timetable', id), updateData);
      // Batch 176: the facility's admins hear the tutor approved the class.
      notifySchedule('accepted', id);
      addToast({
        type: 'success',
        title: 'Class Confirmed',
        description: 'You have successfully consented to this class.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'timetable');
    }
  };

  // Batch 176: the tutor asks to move a class instead of silently
  // postponing it. The slot parks as reschedule_requested and carries the
  // proposed date and time; the admins decide, and the tutor hears the
  // verdict either way.
  const requestTimetablePostponement = async (id: string, reason: string, proposedDate: string, proposedTime: string, prevStatus?: string) => {
    try {
      await updateDoc(doc(db, 'timetable', id), {
        status: 'reschedule_requested',
        changeRequestType: 'postponement',
        changeRequestReason: reason,
        proposedDate,
        proposedTime,
        prevStatus: (prevStatus || 'pending_tutor_consent') as TimetableSlot['status'],
      });
      notifySchedule('postponed_request', id, { reason, proposedDate, proposedTime });
      addToast({
        type: 'success',
        title: 'Postponement requested',
        description: 'The facility will confirm your proposed time.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'timetable');
    }
  };

  const rejectTimetableSlot = async (id: string, reason: string, prevStatus?: string) => {
    try {
      await updateDoc(doc(db, 'timetable', id), {
        status: 'rejected',
        rejectionReason: reason,
        prevStatus: (prevStatus || 'pending_tutor_consent') as TimetableSlot['status'],
      });
      notifySchedule('rejected', id, { reason });
      addToast({
        type: 'info',
        title: 'Class rejected',
        description: 'The facility has been notified.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'timetable');
    }
  };

  // The admin's verdict on a postponement request. Approving moves the class
  // to the proposed time; declining puts the slot back the way it was.
  const approveTimetableReschedule = async (slot: TimetableSlot) => {
    try {
      const date = String(slot.proposedDate || '');
      const time = String(slot.proposedTime || '');
      const parts = time.split(' - ').map((s) => s.trim());
      const start = parts[0] || '';
      const end = parts[1] || '';
      const day = date ? new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' }) : slot.day;
      const patch: any = { status: 'active' };
      if (date) { patch.date = date; patch.day = day; }
      if (start) patch.startTime = start;
      if (end) patch.endTime = end;
      if (start && end) patch.time = `${start} - ${end}`;
      patch.changeRequestType = undefined;
      patch.changeRequestReason = undefined;
      patch.proposedDate = undefined;
      patch.proposedTime = undefined;
      patch.prevStatus = undefined;
      patch.rejectionReason = undefined;
      await updateTimetableSlot(slot.id, patch);
      notifySchedule('postpone_approved', slot.id, { centreId: (slot as any).centreId || activeCentreId });
      addToast({
        type: 'success',
        title: 'Postponement approved',
        description: 'The class has been moved to the proposed time.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'timetable');
    }
  };

  const declineTimetableReschedule = async (slot: TimetableSlot) => {
    try {
      await updateTimetableSlot(slot.id, {
        status: (slot.prevStatus || 'pending_tutor_consent') as TimetableSlot['status'],
        changeRequestType: undefined,
        changeRequestReason: undefined,
        proposedDate: undefined,
        proposedTime: undefined,
        prevStatus: undefined,
      });
      notifySchedule('postpone_declined', slot.id, { centreId: (slot as any).centreId || activeCentreId });
      addToast({
        type: 'info',
        title: 'Postponement declined',
        description: 'The class keeps its original time.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'timetable');
    }
  };

  const deleteTimetableSlot = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'timetable', id));
      addToast({
        type: 'info',
        title: 'Timetable Slot Removed',
        description: 'Schedule slot removed.',
      });
      logActivity({
        title: 'Scheduled Class Deleted',
        subtitle: `Timetable slot removed • By ${activeUser?.name || 'Admin'}`,
        category: 'Timetable',
        type: 'danger',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, 'timetable');
    }
  };

  const updateTimetableSlot = async (id: string, slotData: Partial<TimetableSlot>) => {
    try {
      const slotRef = doc(db, 'timetable', id);
      
      // If admin is updating and it's not a status-only update, reset status to pending
      let finalData = { ...slotData };
      if (isAdmin && !slotData.status) {
        finalData.status = 'pending_tutor_consent';
        // Also clear previous rejection/postpone notes if any when editing
        finalData.postponedNote = undefined;
        finalData.cancellationReason = undefined;
      }

      // Remove undefined fields for Firestore
      const cleanData: any = { ...finalData };
      Object.keys(cleanData).forEach(key => cleanData[key] === undefined && delete cleanData[key]);

      await updateDoc(slotRef, cleanData);
      // Batch 176: an admin edit or an admin postponement reaches the
      // assigned tutor without them refreshing anything.
      if (isAdmin) {
        if (!slotData.status) {
          notifySchedule('updated', id);
        } else if (slotData.status === 'postponed') {
          notifySchedule('admin_postponed', id, { reason: slotData.postponedNote || '' });
        }
      }
      addToast({
        type: 'success',
        title: 'Timetable Updated',
        description: 'Class schedule updated successfully.',
      });
      logActivity({
        title: 'Class Schedule Modified',
        subtitle: `Changed ${(Object.keys(slotData) as string[]).filter((k) => k !== 'status').slice(0, 3).join(', ') || 'schedule details'} • By ${activeUser?.name || 'Admin'}`,
        category: 'Timetable',
        type: 'info',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, 'timetable');
    }
  };

  const addClassRating = async (ratingData: Omit<ClassRating, 'id' | 'createdAt' | 'updatedAt'>) => {
    try {
      const ratingDocId = `${ratingData.slotId}__${ratingData.studentId}`;
      const nowIso = new Date().toISOString();
      const existing = classRatings.find(r => r.slotId === ratingData.slotId && r.studentId === ratingData.studentId);
      const record: ClassRating = {
        ...ratingData,
        id: ratingDocId,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await setDoc(doc(db, 'classRatings', ratingDocId), tenantWrite(record));
      setClassRatings(prev => {
        const idx = prev.findIndex(r => r.slotId === ratingData.slotId && r.studentId === ratingData.studentId);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = record;
          return updated;
        }
        return [...prev, record];
      });
      addToast({
        type: 'success',
        title: 'Rating Submitted',
        description: 'Thank you for rating your class experience.',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, 'classRatings');
    }
  };

  const getTutorRatingStats = (tutorIdOrName: string): TutorRatingStats => {
    if (!tutorIdOrName) {
      return {
        averageRating: 0,
        totalRatings: 0,
        totalClassesRated: 0,
        distribution: {
          5: { count: 0, percent: 0 },
          4: { count: 0, percent: 0 },
          3: { count: 0, percent: 0 },
          2: { count: 0, percent: 0 },
          1: { count: 0, percent: 0 },
        },
        changeVsLastMonth: '+0.0',
      };
    }

    const tutorObj = tutors.find(t => t.id === tutorIdOrName || t.name.toLowerCase() === tutorIdOrName.toLowerCase());
    const tutorId = tutorObj?.id || tutorIdOrName;
    const tutorNameLower = (tutorObj?.name || tutorIdOrName).toLowerCase();

    // Find all timetable slots matching this tutor
    const tutorSlots = timetable.filter(s => 
      s.tutorId === tutorId || 
      (s.tutorName && s.tutorName.toLowerCase() === tutorNameLower)
    );
    const tutorSlotIds = new Set(tutorSlots.map(s => s.id));

    // Find all ratings for this tutor
    const matching = classRatings.filter(r => 
      (r.tutorId && r.tutorId === tutorId) || 
      (r.tutorName && r.tutorName.toLowerCase() === tutorNameLower) ||
      tutorSlotIds.has(r.slotId)
    );

    if (matching.length === 0) {
      return {
        averageRating: 0,
        totalRatings: 0,
        totalClassesRated: 0,
        distribution: {
          5: { count: 0, percent: 0 },
          4: { count: 0, percent: 0 },
          3: { count: 0, percent: 0 },
          2: { count: 0, percent: 0 },
          1: { count: 0, percent: 0 },
        },
        changeVsLastMonth: '+0.0',
      };
    }

    const totalRatings = matching.length;
    const sum = matching.reduce((acc, r) => acc + (Number(r.stars) || 0), 0);
    const averageRating = Number((sum / totalRatings).toFixed(1));
    const totalClassesRated = new Set(matching.map(r => r.slotId)).size;

    const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    matching.forEach(r => {
      const s = Math.round(Number(r.stars) || 0);
      if (s >= 1 && s <= 5) {
        counts[s]++;
      }
    });

    const distribution = {
      5: { count: counts[5], percent: Math.round((counts[5] / totalRatings) * 100) },
      4: { count: counts[4], percent: Math.round((counts[4] / totalRatings) * 100) },
      3: { count: counts[3], percent: Math.round((counts[3] / totalRatings) * 100) },
      2: { count: counts[2], percent: Math.round((counts[2] / totalRatings) * 100) },
      1: { count: counts[1], percent: Math.round((counts[1] / totalRatings) * 100) },
    };

    // Calculate month-over-month trend
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const recentRatings = matching.filter(r => new Date(r.createdAt).getTime() >= thirtyDaysAgo);
    const olderRatings = matching.filter(r => new Date(r.createdAt).getTime() < thirtyDaysAgo);

    let changeVsLastMonth = '+0.2';
    if (olderRatings.length > 0 && recentRatings.length > 0) {
      const recentAvg = recentRatings.reduce((acc, r) => acc + r.stars, 0) / recentRatings.length;
      const olderAvg = olderRatings.reduce((acc, r) => acc + r.stars, 0) / olderRatings.length;
      const diff = Number((recentAvg - olderAvg).toFixed(1));
      changeVsLastMonth = diff >= 0 ? `+${diff}` : `${diff}`;
    }

    return {
      averageRating,
      totalRatings,
      totalClassesRated,
      distribution,
      changeVsLastMonth,
    };
  };

  const getClassRatingStats = (slotId: string): ClassRatingStats => {
    const slotRatings = classRatings.filter(r => r.slotId === slotId);
    if (slotRatings.length === 0) {
      return { averageRating: 0, totalRatings: 0, hasEnoughRatings: false };
    }
    const sum = slotRatings.reduce((acc, r) => acc + (Number(r.stars) || 0), 0);
    const averageRating = Number((sum / slotRatings.length).toFixed(1));
    return {
      averageRating,
      totalRatings: slotRatings.length,
      hasEnoughRatings: slotRatings.length >= 3,
    };
  };

  const updateAttendanceSettings = async (timing: Partial<AttendanceSettings>) => {
    try {
      if (!activeCentreId) throw new Error('Select your facility before saving attendance times.');
      await setDoc(doc(db, 'centreSettings', `${activeCentreId}__attendance`), timing, { merge: true });
      setAttendanceSettings((prev) => ({ ...prev, ...timing }));
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, 'your attendance settings');
    }
  };

  const addResult = async (resultData: Omit<StudentResult, 'id'>) => {
    try {
      const id = `res-${Date.now()}`;
      
      const newResult: StudentResult = {
        ...JSON.parse(JSON.stringify(resultData)),
        id,
      };

      await setDoc(doc(db, 'results', id), tenantWrite(newResult));
      invalidateExamResults();
      addToast({
        type: 'success',
        title: 'Test Score Recorded',
        description: `Report card created for ${resultData.studentName}`,
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'results');
      throw e; // Re-throw to allow component-level handling
    }
  };

  const addCBTQuestion = async (qData: Omit<CBTQuestion, 'id'>) => {
    try {
      const id = `cbt-${Date.now()}`;
      const newQ: CBTQuestion = {
        ...qData,
        id,
      };
      await setDoc(doc(db, 'cbt_questions', id), tenantWrite(newQ));
      addToast({
        type: 'success',
        title: 'CBT Question Added',
        description: `Question added under ${qData.subject}`,
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'cbt_questions');
    }
  };

  const recordPayment = async (paymentData: {
    studentId: string;
    amountPaid: number;
    method?: 'Card' | 'Bank Transfer' | 'Cash';
    note?: string;
    evidenceUrl?: string;
    evidenceName?: string;
    effectiveFrom?: string;
    expiresAt?: string;
  }): Promise<RecordPaymentResult | void> => {
    // Payments go through the server payment route only. A student's call
    // stores a 'Pending' claim and changes no balance; an admin's call is
    // applied immediately. The server computes every fee number, so no
    // device ever sends fee numbers or mints its own payment record.
    try {
      const token = await firebaseAuth.currentUser?.getIdToken();
      if (!token) throw new Error('You are signed out, so the payment cannot be recorded. Sign in and try again.');
      const res = await fetch('/api/centre/students/payment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(paymentData),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'The payment could not be recorded. Please try again.');
      }
      // Batch 966: the payment lands on the student directory too. The
      // paged student-list cache clears here, so the student section shows
      // the fresh balance no matter which screen recorded the payment.
      invalidatePayments();
      invalidateStudentsPageCache();
      return {
        pending: data.pending === true,
        receiptNumber: data.payment?.receiptNumber || '',
        paidAmount: data.student?.paidAmount,
        outstandingBalance: data.student?.outstandingBalance,
        paymentStatus: data.student?.paymentStatus,
      };
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Payment Failed', description: (e as Error)?.message || 'Could not record the payment.' });
      return;
    }
  };
  // Admin-only: confirm or reject a student's pending payment claim. The server
  // applies the stored amount to the student's balance; the client sends no money.
  const confirmPayment = async (paymentId: string, action: 'confirm' | 'reject', reason?: string, dates?: { effectiveFrom?: string; expiresAt?: string }): Promise<boolean> => {
    try {
      const token = await firebaseAuth.currentUser?.getIdToken();
      if (!token) throw new Error('You are signed out. Sign in and try again.');
      const res = await fetch('/api/centre/payments/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ paymentId, action, reason, ...(dates || {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'The payment could not be updated. Please try again.');
      }
      invalidatePayments();
      addToast({
        type: action === 'confirm' ? 'success' : 'info',
        title: action === 'confirm' ? 'Payment Confirmed' : 'Payment Rejected',
        description: action === 'confirm'
          ? `Receipt ${data.receiptNumber} issued and the student's balance updated.`
          : 'The student has been shown the payment as rejected.',
      });
      logActivity({
        title: action === 'confirm' ? `Payment Confirmed: ${data.studentName || 'student payment'}` : 'Payment Claim Rejected',
        subtitle: action === 'confirm'
          ? `Receipt ${data.receiptNumber} issued${data.amount ? ` • ${settings.currencySymbol || '₦'}${Number(data.amount).toLocaleString()}` : ''} • By ${activeUser?.name || 'Admin'}`
          : `Reason: ${reason || 'not stated'} • By ${activeUser?.name || 'Admin'}`,
        category: 'Finance',
        type: action === 'confirm' ? 'success' : 'danger',
      });
      return true;
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Payment Not Updated', description: (e as Error)?.message || 'Could not update the payment.' });
      return false;
    }
  };

  // Admin-only: run the automated payment reminder sweep for this facility
  // right now (the "Run reminders now" button in Fees & Payments). The server
  // decides who is due and sends the configured channels; the client sends
  // nothing itself.
  const runPaymentReminders = async (): Promise<{ ok: boolean; emailed?: number; pushed?: number; chatted?: number; locked?: number; reasons?: string[]; pushReason?: string; error?: string }> => {
    try {
      const token = await firebaseAuth.currentUser?.getIdToken();
      if (!token) throw new Error('You are signed out. Sign in and try again.');
      const res = await fetch('/api/centre/reminders/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ centreId: activeCentreId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'The reminders could not run. Please try again.');
      }
      const r = data.reminders || {};
      return {
        ok: true,
        emailed: Number(r.emailed) || 0,
        pushed: Number(r.pushed) || 0,
        chatted: Number(r.chatted) || 0,
        locked: Number(r.locked) || 0,
        reasons: Array.isArray(r.reasons) ? r.reasons.map(String).slice(0, 4) : [],
        pushReason: String(data.push?.reason || ''),
      };
    } catch (e) {
      console.error(e);
      return { ok: false, error: (e as Error)?.message || 'Could not run the reminders.' };
    }
  };

  // Admin-only: set the student's total fee. The server recomputes the
  // outstanding balance and payment status, so no device ever sends balance
  // numbers; the client only reads back what the server wrote.
  const setStudentTotalFee = async (input: { studentId: string; totalFee: number }): Promise<{ totalFee: number; outstandingBalance: number; paymentStatus: string } | void> => {
    try {
      const token = await firebaseAuth.currentUser?.getIdToken();
      if (!token) throw new Error('You are signed out, so the fee cannot be set. Sign in and try again.');
      const res = await fetch('/api/centre/students/set-fee', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'The fee could not be set. Please try again.');
      }
      const s = data.student || {};
      addToast({
        type: 'success',
        title: 'Fee Updated',
        description: `Total fee set to ${settings.currencySymbol}${Number(input.totalFee).toLocaleString()}. The balance now reflects it.`,
      });
      return {
        totalFee: typeof s.totalFee === 'number' ? s.totalFee : input.totalFee,
        outstandingBalance: typeof s.outstandingBalance === 'number' ? s.outstandingBalance : 0,
        paymentStatus: typeof s.paymentStatus === 'string' ? s.paymentStatus : 'Pending',
      };
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Fee Not Updated', description: (e as Error)?.message || 'Could not set the fee.' });
      return;
    }
  };

  const login = async () => {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(firebaseAuth, provider);
  };

  const logout = async () => {
    // Prompt PF2: wipe every saved last-good copy before the session ends,
    // so nothing is left on the device after sign-out.
    clearAllLastGood();
    // The active facility's remembered session goes with it too, so a signed-out
    // account is signed out for good until the account holder signs in again.
    // Other facility apps on this device keep their own remembered sessions.
    if (activeCentreId) {
      try { localStorage.removeItem(`tos_tenant:${activeCentreId}`); } catch { /* ignore */ }
    }
    try { sessionStorage.removeItem('tos_activeCentreId'); } catch { /* ignore */ }
    try { sessionStorage.removeItem('tos_activeCentreOwner'); } catch { /* ignore */ }
    setPasswordChangePending(false);
    setStaffFirstLoginPending(false);
    // Batch 114: the sign-out ends with a page reload, so the NEXT sign-in
    // starts on a fresh auth initialisation. On some Android devices Firebase
    // Auth's persistence wedges once a session has lived on the page
    // (firebase-js-sdk#10339): the next sign-in's promise never settles even
    // though the server signed the account in, so the login button spun
    // forever until the app was killed and reopened. The reload is that fresh
    // start, automatic; the cap keeps a wedged sign-out from delaying it.
    await signOutAndReset(() => signOut(firebaseAuth), () => { try { window.location.reload(); } catch { /* ignore */ } });
  };


  const addAnnouncement = async (annData: Omit<Announcement, 'id' | 'date'>) => {
    try {
      const id = `ann-${Date.now()}`;
      const newAnn: Announcement = {
        ...annData,
        id,
        date: new Date().toISOString().split('T')[0],
      };
      await setDoc(doc(db, 'announcements', id), tenantWrite(newAnn));
      logActivity({
        title: `Announcement Published: ${annData.title || 'Notice'}`,
        subtitle: `To ${annData.target || 'the facility'} • By ${activeUser?.name || 'Admin'}`,
        category: 'CMS',
        type: 'success',
      });
      addToast({
        type: 'success',
        title: 'Announcement Published',
        description: `Broadcast to ${annData.target}`,
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, 'announcements');
    }
  };

  const deleteAnnouncement = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'announcements', id));
      addToast({
        type: 'info',
        title: 'Announcement Deleted',
      });
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, 'announcements');
    }
  };

  const addAdmin = async (adminData: Omit<AdminUser, 'id'>) => {
    try {
      let authUid = `adm-user-${Date.now()}`;

      // Create Firebase Auth account for the admin/staff
      if (adminData.temporaryPassword) {
        const secondaryApp = initializeApp(firebaseConfigValues, `admin-creation-${Date.now()}`);
        const secondaryAuth = getAuth(secondaryApp);
        try {
          const cred = await createUserWithEmailAndPassword(secondaryAuth, adminData.email, adminData.temporaryPassword);
          authUid = cred.user.uid;
          console.log(`Auth account created for staff: ${adminData.email} with UID: ${authUid}`);
        } catch (authError: any) {
          console.error('Staff Auth account creation failed:', authError);
          if (authError.code === 'auth/email-already-in-use') {
            throw new Error(`The email "${adminData.email}" is already registered in the system. Please use a different email or update the existing record.`);
          }
          throw authError;
        } finally {
          await deleteApp(secondaryApp);
        }
      }
      
      const newAdmin: AdminUser = {
        ...adminData,
        id: authUid,
      };

      await setDoc(doc(db, 'admins', authUid), tenantWrite(newAdmin));
      addToast({
        type: 'success',
        title: 'Staff Member Invited',
        description: `${adminData.name} added as ${adminData.role}`,
      });
    } catch (e: any) {
      console.error(e);
      addToast({ 
        type: 'error', 
        title: 'Invitation Failed', 
        description: e.message || 'Error creating staff record.' 
      });
    }
  };

  const updateAdmin = async (id: string, adminData: Partial<AdminUser>) => {
    try {
      await updateDoc(doc(db, 'admins', id), adminData);
      setAdmins((prev) => prev.map((a) => (a.id === id ? { ...a, ...adminData } : a)));
      if (activeUser && activeUser.id === id) {
        setActiveUser(prev => prev ? { ...prev, ...adminData } : null);
      }
      addToast({
        type: 'success',
        title: 'Admin Profile Updated',
        description: 'Changes saved successfully.',
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Update Failed', description: 'Firebase sync error.' });
    }
  };

  const deleteAdmin = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'admins', id));
      setAdmins((prev) => prev.filter((a) => a.id !== id));
      addToast({
        type: 'info',
        title: 'Staff Removed',
        description: 'Staff member removed from system.',
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Action Failed', description: 'Firebase delete error.' });
    }
  };

  // ---- Academic planner reminders (Nov 19) -------------------------------
  // Each member's own planner reminders live on their own portal record
  // (students/tutors/admins document) under plannerReminders, so no new
  // collection and no extra database reads: the records are already live
  // here. The shared calendar carries timetable classes plus these.
  const plannerUid = user?.uid || '';
  const ownAdminRecord = admins.find((a: any) => a.id === plannerUid);
  const ownTutorRecord = tutors.find((t: any) => t.uid === plannerUid || t.id === plannerUid);
  const ownStudentRecord = students.find((st: any) => st.uid === plannerUid || st.id === plannerUid);
  const plannerReminders = ((ownAdminRecord?.plannerReminders)
    ?? (ownTutorRecord?.plannerReminders)
    ?? (ownStudentRecord?.plannerReminders)
    ?? []) as PlannerActivity[];

  const plannerWriteTarget = (): { col: string; id: string } | null => {
    if (ownAdminRecord) return { col: 'admins', id: ownAdminRecord.id };
    // Tutors may only self-update the tutors document whose id is their uid.
    if (ownTutorRecord && ownTutorRecord.id === plannerUid) return { col: 'tutors', id: plannerUid };
    if (ownStudentRecord) return { col: 'students', id: ownStudentRecord.id };
    return null;
  };

  const addPlannerReminder = async (input: { date: string; time: string; title: string; kind: 'practice' | 'mock' | 'custom' }): Promise<boolean> => {
    const target = plannerWriteTarget();
    if (!target || !input.date || !input.title.trim()) return false;
    const item: PlannerActivity = {
      id: `pr_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      date: input.date,
      time: (input.time || '').trim(),
      title: input.title.trim().slice(0, 80),
      kind: input.kind,
      createdAt: Date.now(),
    };
    try {
      await updateDoc(doc(db, target.col, target.id), { plannerReminders: arrayUnion(item) });
      // Queue the web-push job for this reminder (server-side; fire and forget,
      // the reminder itself already saved so a queue miss is not fatal).
      void api('/api/push/queue', { method: 'POST', body: { reminder: item } }).catch(() => {});
      return true;
    } catch (e) {
      console.error('planner reminder save failed', e);
      return false;
    }
  };

  const removePlannerReminder = async (id: string): Promise<boolean> => {
    const target = plannerWriteTarget();
    const item = plannerReminders.find((r) => r.id === id);
    if (!target || !item) return false;
    try {
      await updateDoc(doc(db, target.col, target.id), { plannerReminders: arrayRemove(item) });
      // Drop the queued push job for this reminder, if one exists.
      void api('/api/push/unqueue', { method: 'POST', body: { id } }).catch(() => {});
      return true;
    } catch (e) {
      console.error('planner reminder removal failed', e);
      return false;
    }
  };

  // Editing a reminder keeps its id (and the queued push job id) and rewrites
  // the fields, so the planner and push sender see one reminder that moved.
  const updatePlannerReminder = async (id: string, input: { date: string; time: string; title: string; kind: 'practice' | 'mock' | 'custom' }): Promise<boolean> => {
    const target = plannerWriteTarget();
    const item = plannerReminders.find((r) => r.id === id);
    if (!target || !item || !input.date || !input.title.trim()) return false;
    const next: PlannerActivity = {
      ...item,
      date: input.date,
      time: (input.time || '').trim(),
      title: input.title.trim().slice(0, 80),
      kind: input.kind,
    };
    try {
      await updateDoc(doc(db, target.col, target.id), { plannerReminders: arrayRemove(item) });
      await updateDoc(doc(db, target.col, target.id), { plannerReminders: arrayUnion(next) });
      // Re-queue the push for the new time and drop the job for the old one.
      void api('/api/push/unqueue', { method: 'POST', body: { id } }).catch(() => {});
      void api('/api/push/queue', { method: 'POST', body: { reminder: next } }).catch(() => {});
      return true;
    } catch (e) {
      console.error('planner reminder update failed', e);
      return false;
    }
  };

  const toggleAdminSuspend = async (id: string) => {
    try {
      const admin = admins.find((a) => a.id === id);
      if (!admin) return;
      const newStatus = admin.status === 'Suspended' ? 'Active' : 'Suspended';
      await updateDoc(doc(db, 'admins', id), { status: newStatus });
      setAdmins((prev) => prev.map((a) => (a.id === id ? { ...a, status: newStatus } : a)));
      addToast({
        type: 'success',
        title: `Staff ${newStatus === 'Suspended' ? 'Suspended' : 'Reactivated'}`,
        description: `Access for ${admin.name} has been updated.`,
      });
    } catch (e) {
      console.error(e);
      addToast({ type: 'error', title: 'Update Failed', description: 'Firebase permission error.' });
    }
  };

  const logActivity = async (activityData: Omit<ActivityLog, 'id' | 'timeAgo'>) => {
    try {
      const id = `act-${Date.now()}`;
      // Admin actions carry who did them and the real moment, so the owner
      // sees every admin's work with the exact time attached. Portal actions
      // (students, tutors) stay out of the facility activity feed.
      const isAdminAction = viewMode === 'portal';
      const newAct: ActivityLog = {
        ...activityData,
        id,
        timeAgo: 'Just now',
        createdAt: Date.now(),
        ...(isAdminAction && activeUser
          ? { actorName: activeUser.name, actorRole: activeUser.role || 'admin' }
          : {}),
      };
      await setDoc(doc(db, 'activities', id), tenantWrite(newAct));
    } catch (e) {
      console.error('Failed to log activity:', e);
    }
  };

  return (
    <AppContext.Provider
      value={{
        settings,
        updateSettings,
        renameActiveCentre,
        resetToDefaults,
        branches,
        addBranch,
        centreBranchCreation,
        activateBranches,
        switchableBranches,
        activeBranchId,
        canAddBranches,
        branchLoaderName,
        fetchBranches,
        switchBranch,
        updateBranch,
        cms,
        updateCMS,
        students,
        addStudent,
        inviteStudent,
        updateStudent,
        deleteStudent,
        toggleStudentSuspend,
        admissions,
        submitAdmissionApplication,
        approveAdmission,
        rejectAdmission,
        tutors,
        addTutor,
        updateTutor,
        deleteTutor,
        toggleTutorSuspend,
        subjects,
        addSubject,
        updateSubject,
        deleteSubject,
        classrooms,
        addClassroom,
        updateClassroom,
        deleteClassroom,
        programmes,
        addProgramme,
        updateProgramme,
        timetable,
        addTimetableSlot,
        addMultipleTimetableSlots,
        updateTimetableSlot,
        deleteTimetableSlot,
        consentToTimetableSlot,
        requestTimetablePostponement,
        rejectTimetableSlot,
        approveTimetableReschedule,
        declineTimetableReschedule,
        notifySchedule,
        classRatings,
        addClassRating,
        getTutorRatingStats,
        getClassRatingStats,
        studyMaterials,
        addStudyMaterial,
        updateStudyMaterial,
        deleteStudyMaterial,
        attendanceSettings,
        updateAttendanceSettings,
        attendanceLogs,
        clockIn,
        plannerReminders,
        addPlannerReminder,
        removePlannerReminder,
        updatePlannerReminder,
        clockOut,
        results,
        addResult,
            addCBTQuestion,
        payments,
        recordPayment,
        setStudentTotalFee,
        confirmPayment,
        runPaymentReminders,
        announcements,
        addAnnouncement,
        deleteAnnouncement,
        admins,
        addAdmin,
        updateAdmin,
        uploadCentreImage,
        getCentreLogo,
        saveCentreLogo,
        getCentreWelcomeImage,
        saveCentreWelcomeImage,
        getCentreSessions,
        revokeCentreSession,
        deleteAdmin,
        toggleAdminSuspend,
        activities,
        logActivity,
        exams,
        viewMode,
        setViewMode,
        adminSection,
        adminAllowedSections,
        setAdminSection,
        globalSearch,
        setGlobalSearch,
        activeTutor,
        setActiveTutor,
        bgTheme,
        setBgTheme,
        toggleBgTheme,
        activeUser,
        setActiveUser,
        authMethod,
        toasts,
        addToast,
        removeToast,
        selectedStudent,
        setSelectedStudent,
        testimonials,
        addTestimonial,
        deleteTestimonial,
        login,
        logout,
        currentUser: user,
        // Batch 267: the batch 223/224/225 server-slice hooks (the fees page
        // and bell badge payment summary, the students directory page, the
        // dashboard summaries, attendance day, results summary and one
        // student's payment history) read user off this context, but the
        // value never carried it, so every one of those reads gated on
        // undefined and never fetched. Expose the signed-in auth user as
        // user too.
        user,
        isAdmin,
        isAuthLoading,
        activeCentreId,
        brandAccent,
        applyBrandAccent,
        activeCentre,
        centreName,
        userCentres,
        entitlements,
        seatsSummary,
        planCaps,
        hasCheckedActiveCentre,
        passwordChangePending,
        setPasswordChangePending,
        staffFirstLoginPending,
        setStaffFirstLoginPending,
        loginHandoffPending,
        setLoginHandoffPending,
        enterCentreByCode,
        enterSoleCentre,
        resumeCentreSession,
        fetchMyCentreIds,
        joinCentreByCode,
        switchCentre,
        refreshSeatsSummary,
        toggleStudentAccess,
        deleteStudentPermanently,
        setSeatSwitch,
        assignStudentToSeat,
        activateStudentMembership
      }}

    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};

export interface TenantSettings {
  centreId?: string;
  centreName: string;
  tagline: string;
  logoText: string;
  primaryColor: string; // hex
  secondaryColor: string;
  address: string;
  state: string;
  centrePhotos?: string[];
  phone: string;
  email: string;
  whatsapp: string;
  whatsappNumber?: string;
  accentColor?: string;
  currencySymbol: string;
  academicSession: string;
  activeBranchId: string;
  websiteDomain: string;
  maintenanceMode: boolean;
  allowPublicAdmissions: boolean;
  smsNotifications: boolean;
  emailNotifications: boolean;
  heroTitle?: string;
  heroSubtitle?: string;
  heroCtaText?: string;
  heroImageUrl?: string;
  announcementTicker?: string;
  statsSuccessRate?: string;
  statsTotalStudents?: string;
  statsTutors?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  cashPaymentGuide?: string;
  academicSessions?: string[];
  /** Automated payment reminder settings (Fees & Payments). */
  paymentReminders?: import('./lib/feeReminders').FeeReminderSettings | null;
}

// Batch 324: a branch follows the owner's 14 Dec 2026 design: its own name,
// address, logo and accent colour, and its own plan (every new branch starts
// on the free plan). Logo and accent are never inherited from the facility,
// so branding never mixes. Legacy fields stay optional: old documents and the
// public website still read them.
export interface Branch {
  id: string;
  centreId?: string;
  name: string;
  address: string;
  /** The branch's own logo (shrunk data URL). Never inherited. */
  logoUrl?: string;
  /** The branch's own accent colour. Never inherited. */
  accent?: string;
  /** The branch's own plan; every new branch starts on the free plan. */
  plan?: string;
  /** Batch 330: the branch's own facility id. A switch re-enters the app
   * through it, so every list, cache and screen rebuilds inside the branch. */
  branchCentreId?: string;
  createdAt?: number;
  // Legacy fields, kept optional for old documents and the public website.
  state?: string;
  city?: string;
  phone?: string;
  email?: string;
  code?: string;
  coordinator?: string;
  studentCount?: number;
}

export interface CMSContent {
  centreId?: string;
  hero: {
    badge: string;
    headline: string;
    subheadline: string;
    primaryCtaText: string;
    secondaryCtaText: string;
    bannerImage: string;
    statsHighlight: { label: string; value: string }[];
  };
  about: {
    title: string;
    description: string;
    highlights: string[];
    mission: string;
    vision: string;
  };
  faqs: { id: string; question: string; answer: string; category: string }[];
  testimonials: {
    id: string;
    studentName: string;
    programme: string;
    achievement: string;
    quote: string;
    score: string;
    avatar: string;
  }[];
  gallery: { id: string; title: string; category: string; imageUrl: string }[];
}

// One item on the academic schedule planner: a timetable class, or a
// reminder a member added to a day (practice, mock or custom). CalendarView
// renders every kind uniformly on the shared month grid.
export interface PlannerActivity {
  id: string;
  date: string; // YYYY-MM-DD
  time?: string; // display time, e.g. "09:00"
  title: string;
  kind: 'class' | 'mock' | 'practice' | 'custom';
  createdAt?: number;
  // Batch 194: detail fields the day-planner dropdown reveals. Classes carry
  // the timetable slot's extras; reminders just show what was set.
  endTime?: string;
  topic?: string;
  tutorName?: string;
  room?: string;
  programmeName?: string;
}

export interface Student {
  id: string;
  centreId?: string;
  uid?: string;
  /** Batch 96: the exact enrolment moment (ISO); anchors their notification feed. */
  createdAt?: string;
  name: string;
  avatar: string;
  phone: string;
  email: string;
  gender: 'Male' | 'Female';
  dob: string;
  parentName: string;
  parentWhatsApp: string;
  parentEmail: string;
  address: string;
  programmeId: string;
  programmeName: string;
  branchId: string;
  branchName: string;
  subjects: string[];
  notes?: string;
  // Sign-up form fields the admin add-student form now collects too, so
  // admin-enrolled and self-enrolled records carry the same information.
  firstName?: string;
  lastName?: string;
  username?: string;
  state?: string;
  courseOfStudy?: string;
  universityChoice?: string;
  examToRegister?: string;
  // Batch 115: every exam programme the student sits, each with its own
  // subject picks. The FIRST entry is the primary programme and drives the
  // fee; the legacy single-programme fields above stay in sync with it.
  programmes?: Array<{ programmeId: string; programmeName: string; subjects: string[] }>;
  studentId?: string;
  emailVerified?: boolean;
  registrationDate: string;
  status: 'Active' | 'Idle' | 'Suspended' | 'Completed';
  attendancePercent: number;
  totalFee: number;
  paidAmount: number;
  outstandingBalance: number;
  paymentStatus?: 'Pending' | 'Partial' | 'Paid';
  feeOverride?: boolean;
  department?: 'Science' | 'Commercial' | 'Arts';
  totalAttendanceCount?: number;
}

export interface AdmissionApplication {
  id: string;
  centreId?: string;
  applicantName: string;
  email: string;
  phone: string;
  gender: 'Male' | 'Female';
  programmeId: string;
  programmeName: string;
  branchId: string;
  parentName: string;
  parentWhatsApp: string;
  subjects: string[];
  status: 'Pending' | 'Approved' | 'Rejected';
  appliedDate: string;
  notes?: string;
}

export interface Tutor {
  plannerReminders?: PlannerActivity[];
  id: string;
  centreId?: string;
  name: string;
  avatar: string;
  bio: string;
  phone: string;
  email: string;
  subjects: string[];
  departments?: ('Science' | 'Commercial' | 'Arts')[];
  examTypes?: string[];
  qualifications?: string;
  classesAssigned?: string[];
  status: 'Active' | 'Suspended' | 'Invited';
  rating: number;
  ratePerHour?: number;
  totalClassesTaught?: number;
  programmeIds?: string[];
  payFrequency?: 'daily' | 'weekly' | 'monthly';
  payDay?: number;
  ratePerPeriod?: number;
  payAmount?: number;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  temporaryPassword?: string;
  hasChangedPassword?: boolean;
  photoUrl?: string;
  sessionExpiryDays?: number;
  /** Batch 96: when this tutor joined (ISO); anchors their notification feed. */
  createdAt?: string;
}

export interface Classroom {
  id: string;
  centreId?: string;
  name: string;
  code: string;
  capacity: number;
  building: string;
  features?: string[];
  isAvailable?: boolean;
}

export interface Programme {
  id: string;
  centreId?: string;
  name: string;
  code: string;
  description: string;
  subjects: string[];
  fee: number;
  duration: string;
  startDate: string;
  endDate: string;
  maxStudents?: number;
  enrolledStudents: number;
  status: 'Active' | 'Upcoming' | 'Archived';
  category: 'JAMB' | 'WAEC' | 'NECO' | 'A-Levels' | 'SAT / International';
}

// BATCH 116: a fee package is a facility-set bundle price for students who
// sit an exact set of two or more exam programmes together. The admin ticks
// the programmes, sees their fee total, and sets the price those students
// pay. Stored as data on the programmePackages collection, never hard-coded.
export interface ProgrammePackage {
  id: string;
  centreId?: string;
  programmeIds: string[];
  programmeNames: string[];
  totalFee: number;
  packagePrice: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface TimetableSlot {
  id: string;
  centreId?: string;
  date: string; // ISO date string (YYYY-MM-DD)
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday';
  time: string; // e.g. "09:00 - 11:00"
  startTime?: string; // "09:00"
  endTime?: string;   // "11:00"
  subject: string;
  topic?: string; // Optional
  tutorName: string;
  tutorId?: string;
  programmeId: string;
  programmeName?: string;
  room?: string; // Optional
  roomId?: string;
  status: 'pending_tutor_consent' | 'active' | 'reschedule_requested' | 'postponed' | 'rejected' | 'cancelled';
  changeRequestType?: 'reschedule' | 'postponement' | 'cancellation';
  changeRequestReason?: string;
  postponedNote?: string;
  cancellationReason?: string;
  rejectionReason?: string; // batch 176: why the tutor declined the class
  proposedDate?: string; // batch 176: the tutor's proposed new date (YYYY-MM-DD)
  proposedTime?: string; // batch 176: the tutor's proposed new time, "HH:MM - HH:MM"
  prevStatus?: TimetableSlot['status']; // batch 176: the status before a change request
  materials?: { id: string; title: string }[];
}

export interface StudyMaterial {
  id: string;
  centreId?: string;
  title: string;
  subject: string;
  topic?: string;
  tutorName: string;
  tutorId?: string;
  programmeId?: string;
  fileType: 'PDF' | 'DOCX' | 'SLIDES' | 'NOTES';
  fileSize?: string;
  pages?: number;
  uploadedAt: string;
  description?: string;
  contentSummary?: string;
  downloadUrl?: string;
  // Multi-file uploads: every file on one material lives here. downloadUrl
  // keeps the first file so older viewers (and old records) keep working.
  files?: Array<{ url: string; name: string; sizeLabel?: string }>;
  // Where the material lives: 'general' materials float free of the timetable;
  // 'topic' ones are attached to a scheduled class (topic + classId).
  kind?: 'general' | 'topic';
  // Real upload shape: pdf/image carry an uploaded file, video is link-only.
  type?: 'pdf' | 'image' | 'video';
  videoUrl?: string;
  fileName?: string;
  classId?: string;
  classDate?: string;
  classTime?: string;
  // ms epoch stamped at every local save; lets listeners tell a stale replay
  // from a fresh save.
  updatedAt?: number;
}

// VIDEO RESOURCES (batch 41): platform-level YouTube lesson videos. Written
// only by the TOS server routes; read everywhere (students see the same
// platform library under Resources > Video classes).
export interface VideoResource {
  id: string;
  // Batch 42: the title field is gone. A video is identified by its exam
  // types (from the TOS exam registry), subject and topic; the topic is the
  // name students see. examTypes must come from the TOS exam registry
  // (JAMB, WAEC, NECO, IJMB, JUPEB, or whatever the platform admin adds).
  subject: string;
  topic: string;
  description?: string;
  examTypes: string[];
  /** Batch 249: the slashed label for subjects exam bodies name two ways
   *  ("Financial Accounting / Principles of Accounts"); empty otherwise. */
  subjectLabel?: string;
  youtubeUrl: string;
  videoId: string;
  addedAt: string;
  addedBy?: string;
  updatedAt?: string;
  /** How the video plays. Missing (or 'youtube') means the original YouTube
   *  player everywhere; 'tiktok' is a record saved while TikTok intake was
   *  live (batch 192, removed again in batch 200): videoId carries the TikTok
   *  numeric video id and tiktokUrl the canonical TikTok link, and youtubeUrl
   *  holds that same TikTok link for display. New records are YouTube-only. */
  videoKind?: 'youtube' | 'tiktok';
  tiktokUrl?: string;
}

// The examinations TOS registers learning resources for, managed by the
// platform admin from the Resources tab (batch 42). Students never
// edit this list; they only match against it through their programme.
export interface TosExamType {
  id: string;
  name: string;
  addedAt?: string;
  addedBy?: string;
  /** BATCH 114: TOS-set caps on how many subjects a student may pick for this
   * exam. 0 (or missing) means no cap: minSubjects 0 = any number from one up,
   * maxSubjects 0 = unlimited. */
  minSubjects?: number;
  maxSubjects?: number;
  /** BATCH 133: the registry's centralised subject list for this exam, each
   * subject tagged with its department. The TOS admin maintains it; facility
   * subjects managers pick from it instead of typing subjects. */
  subjects?: Array<{ name: string; department: string }>;
}

export interface ClassRating {
  id?: string;
  centreId?: string;
  slotId: string;
  tutorId?: string;
  tutorName?: string;
  studentId: string;
  stars: number;
  createdAt: string;
  updatedAt?: string;
}

export interface TutorRatingStats {
  averageRating: number;
  totalRatings: number;
  totalClassesRated: number;
  distribution: {
    5: { count: number; percent: number };
    4: { count: number; percent: number };
    3: { count: number; percent: number };
    2: { count: number; percent: number };
    1: { count: number; percent: number };
  };
  changeVsLastMonth: string;
}

export interface ClassRatingStats {
  averageRating: number;
  totalRatings: number;
  hasEnoughRatings: boolean;
}

export interface AttendanceSettings {
  centreId?: string;
  resumptionTime: string; // e.g. "08:00 AM"
  closingTime: string;    // e.g. "03:30 PM"
  lateArrivalTime: string; // e.g. "08:30 AM"
  operatingDays?: string[]; // days the facility opens; check-in is required only on these
}

export interface AttendanceLog {
  id: string;
  centreId?: string;
  studentId: string;
  date: string;
  clockInAt: string;
  clockOutAt?: string;
  status: 'Present' | 'Late' | 'Absent' | 'No clock out';
}

export interface EssaySubPart {
  key: string; // e.g. "b-i"
  label: string; // e.g. "i"
  text: string;
  question?: string;
  answer: string;
  points?: string[];
}

export interface EssayPart {
  key: string; // e.g. "a"
  label: string; // e.g. "a"
  text: string;
  question?: string;
  answer: string;
  points?: string[];
  subParts: EssaySubPart[];
}

export interface StudentResult {
  id: string;
  centreId?: string;
  studentId: string;
  examId?: string;
  studentName: string;
  programmeName: string;
  examTitle: string;
  subjects?: string[];
  date: string;
  scores: { subject: string; score: number; maxScore: number }[];
  totalScore: number;
  averagePercent: number;
  rank: number;
  remark: string;
  userAnswers?: Record<number, number>;
  essayAnswers?: Record<number, string>;
  essayPartAnswers?: Record<number, Record<string, string>>;
  essayScores?: Record<number, { 
    got: number; 
    max: number; 
    leaves: Record<string, { quality: number; status: 'full' | 'partial' | 'missed' }> 
  }>;
  essayTotalMarks?: number;
  gradingMethod?: 'auto';
  timeTakenSeconds?: number;
  subjectScores?: Record<string, { got: number; total: number }>;
}

export type MockExamResult = StudentResult;

export interface CBTQuestion {
  id: string;
  centreId?: string;
  subject: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface PaymentRecord {
  id: string;
  centreId?: string;
  receiptNumber: string;
  studentId: string;
  studentName: string;
  programmeName: string;
  amountPaid: number;
  totalFee: number;
  balance: number;
  // 'Pending' = a student's claim awaiting centre confirmation (no balance change yet).
  // 'Rejected' = the centre declined the claim. Only Paid/Partial count as money received.
  status: 'Paid' | 'Partial' | 'Pending' | 'Rejected';
  method: 'Card' | 'Bank Transfer' | 'Cash';
  date: string;
  // Payment window: when this payment starts covering the student and when it expires.
  effectiveFrom?: string;
  expiresAt?: string;
  evidenceUrl?: string;
  evidenceName?: string;
  note?: string;
  submittedBy?: 'Student' | 'Admin';
  rejectionReason?: string;
}

/** What the payment route reports back to the client. */
export interface RecordPaymentResult {
  pending: boolean;
  receiptNumber: string;
  paidAmount?: number;
  outstandingBalance?: number;
  paymentStatus?: 'Paid' | 'Partial';
}

/** A payment counts as received money only once the centre has confirmed it. */
export const isConfirmedPayment = (p: { status?: string }): boolean =>
  p.status === 'Paid' || p.status === 'Partial';

export interface Announcement {
  id: string;
  centreId?: string;
  title: string;
  content: string;
  target: 'All' | 'Students' | 'Website Public' | 'Parents';
  date: string;
  priority: 'Normal' | 'Urgent';
}

export interface AdminUser {
  plannerReminders?: PlannerActivity[];
  id: string;
  centreId?: string;
  name: string;
  email: string;
  phone: string;
  role: 'Super Admin' | 'Facility Admin' | 'Admin Secretary' | 'Finance Admin' | 'Tutor';
  status: 'Active' | 'Invited' | 'Suspended';
  department: string;
  jobTitle: string;
  payFrequency?: 'daily' | 'weekly' | 'monthly';
  payDay?: number;
  ratePerPeriod?: number;
  payAmount?: number;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  temporaryPassword?: string;
  hasChangedPassword?: boolean;
  // Batch 283: the admin's profile picture. avatar is the field the chat and
  // status name resolvers read; photoUrl keeps the settings screen's own state.
  avatar?: string;
  photoUrl?: string;
}

export interface ActivityLog {
  id: string;
  centreId?: string;
  title: string;
  subtitle: string;
  category: 'Schools' | 'Students' | 'Finance' | 'CMS' | 'Admissions' | 'Timetable' | 'Staff';
  timeAgo: string;
  type: 'success' | 'pending' | 'danger' | 'info';
  // When it actually happened (ms epoch) and who did it, so the owner can see
  // every admin's actions with the exact time attached.
  createdAt?: number;
  actorName?: string;
  actorRole?: string;
  details?: string;
}

export interface QuizQuestion {
  id?: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  type?: 'MCQ' | 'Essay';
  parts?: EssayPart[];
  stemAnswer?: string;
  stemPoints?: string[];
}

export interface CBTExam {
  id: string;
  centreId?: string;
  title: string;
  subjects: string[];
  topic?: string;
  questionCount: number;
  durationMinutes: number;
  targetExam: string;
  attemptsCount: number;
  averageScore: number;
  status: 'Live' | 'Scheduled' | 'Draft';
  questions: QuizQuestion[];
  frequency: 'General' | 'Mock';
  isClasswork?: boolean;
  isAssignment?: boolean;
  department: string;
  mode: 'MCQ' | 'Essay' | 'Both';
  startTime?: string;
  endTime?: string;
  createdAt?: string;
  tutorId?: string;
  tutorName?: string;
  scorePerQuestion?: number;
  essayMarksPerQuestion?: number;
  essayTotalMarks?: number;
  // Batch 1008: the acquisition mode the exam was built with (AI, Bank or
  // Paste), so reopening the editor restores the same mode.
  acquisitionMode?: 'Paste' | 'AI' | 'Bank';
}

export interface SubjectEntry {
  id: string;
  centreId?: string;
  name: string;
  department: 'General' | 'Science' | 'Commercial' | 'Arts';
  description: string;
}

// ---------------------------------------------------------------------------
// MULTI-TENANT DATA MODELS (Step 1)
// ---------------------------------------------------------------------------

export type CentreStatus = 'trial' | 'active' | 'overdue' | 'suspended' | 'closed';

export interface CentreBranding {
  logo?: string;
  colours?: {
    primary?: string;
    secondary?: string;
    accent?: string;
  };
  primaryColor?: string;
  secondaryColor?: string;
  [key: string]: any;
}

export interface Centre {
  id: string;
  name: string;
  status: CentreStatus;
  ownerUid: string;
  branding?: CentreBranding;
  audienceTypes: string[];
  autoApproveStudents: boolean;
  createdAt: string;
  accessCode?: string;
  facilityPolicy?: string; // batch 143: the facility's own policy text, shown in the student More tab
  /** Batch 325: branch creation is granted per facility by the TOS admin only, on the facility's request. Server-side flag: the facility's dashboard follows it live. */
  branchCreation?: boolean;
}

export interface CentreBilling {
  centreId: string;
  /** Transactional counter of active student seats (maintained by the server). */
  activeStudentCount?: number;
  planId: 'centre_standard' | 'centre_plus' | string;
  seatCap: number;
  billedSeatsMinimum: number;
  trialStartsAt?: string | null;
  trialEndsAt?: string | null;
  skippedTrial: boolean;
  discountPct: number;
  paidThrough?: string | null;
  notes?: string;
}

export interface AccessCodeRecord {
  centreId: string;
}

export type MembershipRole = 'owner' | 'admin' | 'secretary' | 'finance' | 'tutor' | 'student';
export type MembershipStatus = 'pending' | 'active' | 'disabled';

export interface CentreMembership {
  id?: string; // `${uid}__${centreId}`
  uid: string;
  centreId: string;
  role: MembershipRole;
  status: MembershipStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformPlan {
  id: string; // 'centre_standard' | 'centre_plus'
  name: string;
  price: number;
  priceType: 'flat' | 'per_seat';
  seatCap: number;
  trialSeatCap: number;
  trialDays: number;
  studentChat: boolean;
  whatsappNotifications: boolean;
  aiEssayMarking: boolean;
  aiQuestionGen: boolean;
  aiPerformanceAnalysis: boolean;
}

export interface PlatformConfigGlobal {
  trialDays: number; // 30
  skipTrialDiscountPct: number; // e.g. 10
  trialGraceDays: number; // e.g. 7
  aiRouteRateLimitPerHour?: number; // per-user hourly cap on the AI routes
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  centreId?: string;
  action: string;
  before?: any;
  after?: any;
  at: string;
}

// ===== CH1 student chat (Step 2) =====
// Every number here is a setting, editable on its own screen (T2 for the
// platform, C3 for a centre). The defaults in code are only the starting
// values used until the screens save real ones.
export interface ChatAccessRule {
  mode: 'centre_default' | 'custom' | 'none';
  thresholdPercent?: number | null;
}

/** Status feature settings. Stored as data (the platform config document),
 *  editable on the TOS settings screen, and applied going forward: nothing
 *  here rewrites statuses that already exist. */
export interface TosStatusSettings {
  enabled: boolean;
  allowText: boolean;
  allowPhoto: boolean;
  allowVideo: boolean;
  allowMusic: boolean;
  allowReplies: boolean;
  adminsCanRemove: boolean;
  /** How long a status stays visible, in hours. */
  lastsHours: number;
  maxVideoSeconds: number;
  maxVideoMb: number;
  /** How large a music file may be, in megabytes. */
  maxAudioMb: number;
  /** How many statuses one student may post per day. */
  statusesPerDay: number;
  /** Longest text update, in characters. */
  maxTextChars: number;
}

export interface TosChatSettings {
  /** Subjects the Mock and Practice style auto-groups are built from. */
  defaultGroupSubjects: string[];
  /** The TOS-owned cross-centre channel's display name. */
  mockPracticeChannelName: string;
  /** Minimum rolling 7-day practice score for the TOS channel. */
  mockPracticeThresholdPercent: number;
  /** How many distinct subjects a student must have practiced in the rolling
   *  7-day window before they may post or comment anywhere. 0 = off. */
  mockPracticeMinSubjects: number;
  photoMaxKb: number;
  retentionDays: number;
  messageMaxChars: number;
  /** The TOS-wide pull-off between a member's own posts, in minutes. 0 = off.
   *  A channel may set its own pull-off to override, or -1 to be exempt. */
  globalPullOffMinutes: number;
  /** Retired with the daily post cap (batch 155): the pull-off is the rate
   *  control now. Kept so stored documents keep parsing. */
  postRateLimitPerDay: number;
  autoPosts: { mockOpen: boolean; resultsOut: boolean; practicePublished: boolean };
  status: TosStatusSettings;
  updatedAt?: string | null;
}

export interface CentreChatSettings {
  /** Retired: the old practice threshold for facility groups. Kept so stored
   *  documents keep parsing; the gate reads the assessment settings instead. */
  defaultThresholdPercent: number;
  /** Retired with the old practice gate; the gate no longer reads it. */
  minAnswers: number;
  /** Facility groups gate on the facility's own assessments, never practice:
   *  the average percentage across a student's assessment results. 0 = off. */
  assessmentThresholdPercent: number;
  /** How many distinct subjects a student must have been assessed in before
   *  they may post in a facility group. 0 = off. */
  assessmentMinSubjects: number;
  /** Photos are always shareable now; videos stay off until the facility turns them on. */
  videosAllowed: boolean;
  tutorsCanRemove: boolean;
  paused: boolean;
  muteDayOptions: number[];
  /** Cap for generic chat attachments (video, PDF, anything a photo is not), stored in MB. */
  filesMaxMb: number;
  updatedAt?: string | null;
}

export interface CentreEntitlements {
  chat: boolean;
  whatsappParentNotifications: boolean;
  aiQuestionGeneration: boolean;
  aiPerformanceAnalysis: boolean;
}

export type SeatStatus = 'available' | 'active' | 'locked';
export interface SeatHistoryEntry {
  uid: string;
  name?: string;
  from?: string | null;
  to?: string | null;
  reason?: string;
}
export interface SeatSummary {
  id: string;
  seatNo: number;
  status: SeatStatus;
  kind?: 'free' | 'paid';
  daysTotal: number;
  daysUsed: number;
  remaining: number;
  startedAt?: string | null;
  studentUid?: string;
  studentName?: string;
  assignedAt?: string | null;
  history: SeatHistoryEntry[];
}
export interface SeatPool {
  total: number;
  active: number;
  available: number;
  locked: number;
  bankedDays: number;
  free?: number;
}
export interface CentreSeatsSummary {
  used: number;
  cap: number;
  /** Batch 26: 'lead' (signed up, never upgraded) or 'facility' (upgraded by
   *  paying for at least the platform minimum of seats). */
  tier: 'lead' | 'facility';
  studentAccess?: Record<string, {
    status: MembershipStatus;
    lastToggledAt?: string;
    seatNo?: number;
    seatRemaining?: number;
  }>;
  seats?: SeatSummary[];
  pool?: SeatPool;
  freeSeatsAllocated?: number;
  freeSeatsUnlocked?: boolean;
  paidSeatsHeld?: number;
  paidSeatMinimum?: number;
}

export interface CentreUserRole {
  centreId: string;
  role: MembershipRole;
  centreName: string;
  logo?: string;
}

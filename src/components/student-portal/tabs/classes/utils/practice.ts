import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  setDoc,
} from 'firebase/firestore';
import { db } from '../../../../../firebase';

// ---------------------------------------------------------------------------
// Batch 215: the classes practice reads its questions from the published
// practice bank, not Firestore. The bank is the same public file the
// standalone practice tab caches (localStorage key TOS_practice_bank_cache);
// when the device has no cache yet it is fetched once from the bank pointer
// and saved. A whole-subject Firestore read just to count topics cost
// hundreds of reads per subject per open and was one of the heaviest daily
// read drivers. The Firestore queries below stay as the fallback for when
// the bank cannot be fetched (no published bank, offline, private mode).
// ---------------------------------------------------------------------------
const PUBLIC_BANK_CACHE_KEY = 'TOS_practice_bank_cache';

interface PublicBankQuestion {
  id: string;
  examType?: string;
  subject?: string;
  topic?: string;
  text?: string;
  options?: Record<string, string>;
  correct?: string;
  explanation?: string;
  difficulty?: string;
  // Batch 235: where the question may serve; absent reads as both.
  use?: string;
}

let publicBankPromise: Promise<PublicBankQuestion[] | null> | null = null;

async function loadPublicBankQuestions(): Promise<PublicBankQuestion[] | null> {
  if (!publicBankPromise) {
    publicBankPromise = (async (): Promise<PublicBankQuestion[] | null> => {
      const readCacheBank = (): { version?: number; questions?: PublicBankQuestion[] } | null => {
        try {
          const raw = localStorage.getItem(PUBLIC_BANK_CACHE_KEY);
          if (!raw) return null;
          const parsed = JSON.parse(raw);
          const bank = parsed?.bank;
          if (bank?.format === 'tos-questionbank' && Array.isArray(bank.questions)) {
            return {
              version: typeof parsed.version === 'number' ? parsed.version : undefined,
              questions: bank.questions as PublicBankQuestion[],
            };
          }
        } catch { /* ignore a broken cache */ }
        return null;
      };
      try {
        const resp = await fetch('/api/public/questionbank/current?kind=practice');
        if (resp.ok) {
          const pointer = await resp.json();
          if (pointer?.version && pointer?.fileUrl) {
            const cached = readCacheBank();
            if (cached && cached.version === pointer.version && cached.questions) return cached.questions;
            const bankResp = await fetch(pointer.fileUrl);
            if (bankResp.ok) {
              const payload = await bankResp.json();
              if (payload?.format === 'tos-questionbank' && Array.isArray(payload?.questions)) {
                try {
                  localStorage.setItem(PUBLIC_BANK_CACHE_KEY, JSON.stringify({ version: payload.version, savedAt: Date.now(), bank: payload }));
                } catch { /* storage full: the bank still works for this visit */ }
                return payload.questions as PublicBankQuestion[];
              }
            }
          }
        }
      } catch { /* offline or the pointer is unreachable: fall through to the cache */ }
      const cached = readCacheBank();
      if (cached?.questions) return cached.questions;
      return null;
    })();
  }
  return publicBankPromise;
}

function questionFromPublicBank(q: PublicBankQuestion, fallbackTopic: string | null): BankQuestion {
  const keyOrder = ['A', 'B', 'C', 'D'].filter((k) => q.options && typeof q.options[k] === 'string');
  const opts = q.options as Record<string, string>;
  const options = keyOrder.map((k) => opts[k]);
  const correctIndex = Math.max(0, keyOrder.indexOf(String(q.correct || '').toUpperCase()));
  return {
    id: q.id,
    subject: q.subject || '',
    topic: q.topic || (fallbackTopic || 'General'),
    text: q.text || '',
    options,
    correctIndex,
    explanation: q.explanation || '',
    difficulty: q.difficulty as BankQuestion['difficulty'],
    examType: q.examType ? String(q.examType) : undefined,
  };
}

function questionsFromBank(
  bankQs: PublicBankQuestion[],
  subject: string,
  topic: string | null,
  count: number,
  excludeIds: string[],
  examType: string | string[] | undefined
): BankQuestion[] {
  const allQuestions: BankQuestion[] = [];
  for (const q of bankQs) {
    if (q.subject !== subject) continue;
    if (topic && q.topic !== topic) continue;
    if (!examFilterMatches(q.examType, examType)) continue;
    // Batch 235: assessment-only questions never serve practice.
    if (String(q.use || 'both') === 'assessment') continue;
    allQuestions.push(questionFromPublicBank(q, topic));
  }
  if (allQuestions.length === 0) return [];
  // Same selection rules as the Firestore path: fresh questions first, then
  // reuse recently seen ones when the pool is smaller than the set size.
  const excludeSet = new Set(excludeIds);
  const freshQuestions = allQuestions.filter((q) => !excludeSet.has(q.id));
  let selected: BankQuestion[];
  if (freshQuestions.length >= count) {
    selected = shuffle(freshQuestions).slice(0, count);
  } else {
    const needed = count - freshQuestions.length;
    const reused = allQuestions.filter((q) => excludeSet.has(q.id));
    selected = [...shuffle(freshQuestions), ...shuffle(reused).slice(0, needed)];
  }
  return selected;
}

function topicsFromBank(
  bankQs: PublicBankQuestion[],
  subject: string,
  examType: string | string[] | undefined
): { topic: string; total: number }[] {
  const topicCounts = new Map<string, number>();
  for (const q of bankQs) {
    if (q.subject !== subject) continue;
    if (!examFilterMatches(q.examType, examType)) continue;
    const topic = q.topic ? String(q.topic).trim() : 'General';
    topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
  }
  return Array.from(topicCounts.entries())
    .map(([topic, total]) => ({ topic, total }))
    .sort((a, b) => a.topic.localeCompare(b.topic));
}

export interface BankQuestion {
  id: string;
  subject: string;
  topic: string;
  text: string; // may contain LaTeX, render with the existing MathText
  options: string[]; // 4 options
  correctIndex: number;
  explanation: string; // may contain LaTeX
  difficulty?: 'easy' | 'medium' | 'hard';
  examType?: string; // normalised exam key; untagged rows predate exams
}

// Batch 60: students only see their own exam's questions. Matching mirrors
// the video-resources rule (batch 42): the student's exam keyword matches the
// question's exam tags, either way, case-insensitive; the legacy combined
// WAEC/NECO tag answers for WAEC and NECO; untagged questions and students
// without an exam on their profile see everything.
export const examKeyOf = (raw: unknown): string =>
  String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

const examCandidateKeysOf = (key: string): string[] => {
  // Batch 166: a specifically-tagged question serves only its own exam. Only
  // the legacy combined WAEC/NECO tag (rows written before the two exams were
  // separate) bridges both. Before this, a 'waec' tag also matched a NECO
  // student through the shared legacy key, which is how WAEC questions
  // surfaced inside NECO practice under a WAEC label.
  if (key === 'waec_neco') return ['waec', 'neco', 'waec_neco'];
  return [key];
};

export function examMatchesStudent(questionExam: unknown, studentExam: string): boolean {
  if (!studentExam) return true;
  const qKeys = examCandidateKeysOf(examKeyOf(questionExam));
  const sKeys = examCandidateKeysOf(examKeyOf(studentExam));
  return qKeys.some((k) => sKeys.includes(k));
}

// Batch 115: a student may sit several exam programmes. A question belongs
// to the student when its exam matches ANY exam they are registered for;
// an empty list means no filter.
export function examMatchesAnyStudent(questionExam: unknown, studentExams: string[]): boolean {
  if (!Array.isArray(studentExams) || studentExams.length === 0) return true;
  return studentExams.some((e) => examMatchesStudent(questionExam, e));
}

// Shared by the question bank's topic and question filters so both accept
// one exam or a whole set of the student's exams.
export function examFilterMatches(questionExam: unknown, examType: string | string[] | undefined): boolean {
  if (Array.isArray(examType)) return examMatchesAnyStudent(questionExam, examType);
  return examMatchesStudent(questionExam, examType || '');
}

export interface QuestionBankProvider {
  getTopics(subject: string, examType?: string | string[]): Promise<{ topic: string; total: number }[]>;
  getQuestions(
    subject: string,
    topic: string | null,
    count: number,
    excludeIds: string[],
    examType?: string | string[]
  ): Promise<BankQuestion[]>;
}

export interface TopicProgress {
  studentId: string;
  subject: string;
  topic: string;
  answered: number;
  correct: number;
  lastAt: string;
  recentIds: string[];
}

/**
 * Shuffle array client-side (Fisher-Yates)
 */
function shuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Firestore implementation of QuestionBankProvider.
 * Queries read-only collection 'questionBank'.
 * Never falls back to mock questions.
 */
export class FirestoreQuestionBank implements QuestionBankProvider {
  async getTopics(subject: string, examType: string | string[] = ''): Promise<{ topic: string; total: number }[]> {
    try {
      const bankQs = await loadPublicBankQuestions();
      if (bankQs) return topicsFromBank(bankQs, subject, examType);
      const q = query(
        collection(db, 'questionBank'),
        where('subject', '==', subject)
      );
      const snapshot = await getDocs(q);

      const topicCounts = new Map<string, number>();

      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (!examFilterMatches(data.examType, examType)) return;
        // Batch 235: assessment-only questions never serve practice.
        if (String(data.use || 'both') === 'assessment') return;
        const topic = data.topic ? String(data.topic).trim() : 'General';
        topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
      });

      return Array.from(topicCounts.entries())
        .map(([topic, total]) => ({ topic, total }))
        .sort((a, b) => a.topic.localeCompare(b.topic));
    } catch (err) {
      console.warn('Error fetching question bank topics from Firestore:', err);
      return [];
    }
  }

  async getQuestions(
    subject: string,
    topic: string | null,
    count: number = 10,
    excludeIds: string[] = [],
    examType: string | string[] = ''
  ): Promise<BankQuestion[]> {
    try {
      const bankQs = await loadPublicBankQuestions();
      if (bankQs) return questionsFromBank(bankQs, subject, topic, count, excludeIds, examType);
      let q = topic
        ? query(
            collection(db, 'questionBank'),
            where('subject', '==', subject),
            where('topic', '==', topic)
          )
        : query(
            collection(db, 'questionBank'),
            where('subject', '==', subject)
          );

      const snapshot = await getDocs(q);
      const allQuestions: BankQuestion[] = [];

      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (!examFilterMatches(data.examType, examType)) return;
        // Batch 235: assessment-only questions never serve practice.
        if (String(data.use || 'both') === 'assessment') return;
        allQuestions.push({
          id: docSnap.id,
          subject: data.subject || subject,
          topic: data.topic || (topic || 'General'),
          text: data.text || data.question || '',
          options: Array.isArray(data.options) ? data.options : [],
          correctIndex:
            typeof data.correctIndex === 'number'
              ? data.correctIndex
              : typeof data.correctAnswer === 'number'
              ? data.correctAnswer
              : 0,
          explanation: data.explanation || '',
          difficulty: data.difficulty,
          examType: data.examType ? String(data.examType) : undefined,
        });
      });

      if (allQuestions.length === 0) {
        return [];
      }

      // Exclude recent IDs first
      const excludeSet = new Set(excludeIds);
      const freshQuestions = allQuestions.filter((q) => !excludeSet.has(q.id));

      let selected: BankQuestion[];
      if (freshQuestions.length >= count) {
        selected = shuffle(freshQuestions).slice(0, count);
      } else {
        // If fresh questions are fewer than count, reuse oldest from excluded to make up count
        const needed = count - freshQuestions.length;
        const reused = allQuestions.filter((q) => excludeSet.has(q.id));
        selected = [...shuffle(freshQuestions), ...shuffle(reused).slice(0, needed)];
      }

      return selected;
    } catch (err) {
      console.warn('Error fetching questions from questionBank:', err);
      return [];
    }
  }
}

let questionBankInstance: QuestionBankProvider | null = null;

export function getQuestionBank(): QuestionBankProvider {
  if (!questionBankInstance) {
    questionBankInstance = new FirestoreQuestionBank();
  }
  return questionBankInstance;
}

/**
 * Fetch practice progress for a student across all topics in a subject
 */
export async function getStudentPracticeProgress(
  studentId: string,
  subject: string
): Promise<Record<string, TopicProgress>> {
  try {
    const q = query(
      collection(db, 'practiceProgress'),
      where('studentId', '==', studentId),
      where('subject', '==', subject)
    );
    const snapshot = await getDocs(q);
    const progressMap: Record<string, TopicProgress> = {};

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as TopicProgress;
      progressMap[data.topic] = data;
    });

    return progressMap;
  } catch (err) {
    console.warn('Error fetching practice progress:', err);
    return {};
  }
}

/**
 * Save practice progress for a topic once per set (never per question).
 * Limits writes to Firestore.
 */
export async function saveTopicProgress(
  studentId: string,
  subject: string,
  topic: string,
  answeredInSet: number,
  correctInSet: number,
  questionIdsInSet: string[]
): Promise<TopicProgress> {
  const docId = `${studentId}__${subject}__${topic}`;
  const docRef = doc(db, 'practiceProgress', docId);

  let existing: TopicProgress | null = null;
  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      existing = snap.data() as TopicProgress;
    }
  } catch (e) {
    console.warn('Could not read existing practiceProgress:', e);
  }

  const prevAnswered = existing?.answered || 0;
  const prevCorrect = existing?.correct || 0;
  const prevRecent = existing?.recentIds || [];

  const updated: TopicProgress = {
    studentId,
    subject,
    topic,
    answered: prevAnswered + answeredInSet,
    correct: prevCorrect + correctInSet,
    lastAt: new Date().toISOString(),
    recentIds: Array.from(new Set([...questionIdsInSet, ...prevRecent])).slice(0, 100),
  };

  try {
    await setDoc(docRef, updated);
  } catch (err) {
    console.error('Failed to save practiceProgress:', err);
  }

  return updated;
}

/**
 * Helper to compute accuracy percentage
 */
export function calculateAccuracy(correct: number, answered: number): number {
  if (!answered || answered <= 0) return 0;
  return Math.round((correct / answered) * 100);
}

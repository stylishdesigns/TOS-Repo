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
      const q = query(
        collection(db, 'questionBank'),
        where('subject', '==', subject)
      );
      const snapshot = await getDocs(q);

      const topicCounts = new Map<string, number>();

      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (!examFilterMatches(data.examType, examType)) return;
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

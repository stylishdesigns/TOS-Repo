// Batch 237: reads the TOS question bank for one subject on the assessment
// composer's behalf from the published public bank file, the same source the
// student practice engine reads. The questionBank collection is closed to
// clients by the security rules (a direct read fails with "Missing or
// insufficient permissions"), while the published file needs no permission,
// so the picker reads that file now.
import type { BankSourceQuestion } from '../utils/bankPick';
import { drawReadingText, isReadingTextTopic, isUseOfEnglishSubject } from './qbReadingDraw';

const PUBLIC_BANK_CACHE_KEY = 'TOS_practice_bank_cache';

export interface PublicBankQuestion {
  id?: string;
  examType?: string;
  subject?: string;
  topic?: string;
  text?: string;
  type?: string; // Batch 287: essay rows ride the published file with their type stamp.
  markingGuide?: string; // Batch 289: essay rows carry their model-answer block.
  options?: Record<string, string> | Array<{ key?: string; text?: string }>;
  correct?: string;
  explanation?: string;
  use?: string;
}

export function bankSubjectMatches(subjectA: string | undefined, subjectB: string): boolean {
  return String(subjectA || '').trim().toLowerCase() === String(subjectB || '').trim().toLowerCase();
}

export function mapPublicBankQuestion(q: PublicBankQuestion, index: number): BankSourceQuestion | null {
  const text = String(q.text || '').trim();
  if (!text) return null;
  let options: Array<{ key: string; text: string }> = [];
  if (Array.isArray(q.options)) {
    options = (q.options as Array<{ key?: string; text?: string }>).map((o) => ({
      key: String(o?.key || '').toUpperCase(),
      text: String(o?.text ?? ''),
    }));
  } else if (q.options && typeof q.options === 'object') {
    options = Object.entries(q.options as Record<string, string>).map(([key, optText]) => ({
      key: String(key).toUpperCase(),
      text: String(optText ?? ''),
    }));
  }
  return {
    id: String(q.id || `bank-${index}`),
    topic: String(q.topic || 'General').trim() || 'General',
    text,
    options,
    correct: String(q.correct || '').trim().toUpperCase(),
    explanation: String(q.explanation || ''),
    use: String(q.use || 'both'),
    examType: String(q.examType || '').trim(),
    type: (String(q.type || 'mcq').trim().toLowerCase() === 'essay' ? 'essay' : 'mcq') as 'mcq' | 'essay',
    markingGuide: String(q.markingGuide || ''),
  };
}

let publicBankPromise: Promise<PublicBankQuestion[] | null> | null = null;

export async function loadPublicBankQuestions(): Promise<PublicBankQuestion[] | null> {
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
          const cached = readCacheBank();
          if (cached && cached.version === pointer?.version && cached.questions) return cached.questions;
          const payload = await fetchPublishedBankPayload(pointer);
          if (payload) {
            try {
              localStorage.setItem(PUBLIC_BANK_CACHE_KEY, JSON.stringify({ version: payload.version, savedAt: Date.now(), bank: payload }));
            } catch { /* storage full: the bank still works for this visit */ }
            return payload.questions;
          }
        }
      } catch { /* offline or the pointer is unreachable: fall through to the cache */ }
      const cached = readCacheBank();
      return cached?.questions || null;
    })();
  }
  return publicBankPromise;
}

// Batch 1076: the published bank ships one file per exam type AND subject
// (questionbank_practice_v{N}_{examType}_{subject}). The pointer carries
// the per-file map; readers merge the files back into one bank, and a
// publish without the map keeps working through the single fileUrl
// fallback.
export interface BankPointer {
  version?: number;
  fileUrl?: string;
  publishedAt?: string;
  files?: Record<string, string> | null;
}

export interface PublishedBankPayload {
  format: string;
  kind: string;
  version: number;
  publishedAt: string;
  count: number;
  subjects: Record<string, number>;
  questions: PublicBankQuestion[];
}

export async function fetchPublishedBankPayload(pointer: BankPointer | null | undefined): Promise<PublishedBankPayload | null> {
  if (!pointer?.version) return null;
  const fileUrls = pointer.files && typeof pointer.files === 'object'
    ? Object.values(pointer.files).filter((u): u is string => typeof u === 'string' && !!u)
    : [];
  const urls = fileUrls.length ? fileUrls : (pointer.fileUrl ? [pointer.fileUrl] : []);
  if (!urls.length) return null;
  const reads = await Promise.all(urls.map(async (url) => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const payload = await resp.json().catch(() => null);
      if (payload?.format !== 'tos-questionbank' || !Array.isArray(payload?.questions)) return null;
      return payload;
    } catch { return null; }
  }));
  if (reads.some((p) => !p)) return null;
  const parts: PublicBankQuestion[][] = [];
  const subjects: Record<string, number> = {};
  for (const p of reads) {
    parts.push(p.questions as PublicBankQuestion[]);
    if (p.subjects && typeof p.subjects === 'object') {
      Object.entries(p.subjects as Record<string, number>).forEach(([s, n]) => { subjects[s] = (subjects[s] || 0) + (Number(n) || 0); });
    }
  }
  return {
    format: 'tos-questionbank',
    kind: 'practice',
    version: pointer.version,
    publishedAt: String(pointer.publishedAt || ''),
    count: parts.reduce((n, p) => n + p.length, 0),
    subjects,
    questions: ([] as PublicBankQuestion[]).concat(...parts),
  };
}

export async function loadBankForSubject(subject: string): Promise<BankSourceQuestion[]> {
  const bank = await loadPublicBankQuestions();
  if (!bank) return [];
  const out: BankSourceQuestion[] = [];
  bank.forEach((q, i) => {
    if (!bankSubjectMatches(q?.subject, subject)) return;
    const mapped = mapPublicBankQuestion(q as PublicBankQuestion, i);
    if (mapped) out.push(mapped);
  });
  // Batch 337: the approved reading text is one shared pool and no activity
  // serves the whole topic at once. The assessment picker (tutor and admin)
  // loads through here, so a Use of English load caps the reading-text topic
  // at a fresh random 10 and leaves every other topic whole.
  if (isUseOfEnglishSubject(subject)) {
    const reading: BankSourceQuestion[] = [];
    const rest: BankSourceQuestion[] = [];
    out.forEach((row) => { (isReadingTextTopic(row.topic) ? reading : rest).push(row); });
    if (reading.length > 10) {
      out.length = 0;
      out.push(...rest, ...drawReadingText(reading));
    }
  }
  out.sort((a, b) => a.topic.localeCompare(b.topic) || a.text.localeCompare(b.text));
  return out;
}

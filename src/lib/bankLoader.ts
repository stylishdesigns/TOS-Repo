// Batch 235: reads the TOS question bank for one subject on the assessment
// composer's behalf. Same direct read the student practice engine already
// does, so no rule or route changes ride along.
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import type { BankSourceQuestion } from '../utils/bankPick';

export async function loadBankForSubject(subject: string): Promise<BankSourceQuestion[]> {
  const snap = await getDocs(query(collection(db, 'questionBank'), where('subject', '==', subject)));
  const out: BankSourceQuestion[] = [];
  snap.forEach((doc) => {
    const d = doc.data() as any;
    const text = String(d.text || d.question || '').trim();
    if (!text) return;
    const options = Array.isArray(d.options)
      ? (d.options as any[]).map((o) => ({ key: String(o?.key || ''), text: String(o?.text ?? '') }))
      : Object.entries(d.options || {}).map(([key, text]) => ({ key: String(key).toUpperCase(), text: String(text ?? '') }));
    out.push({
      id: doc.id,
      topic: String(d.topic || 'General').trim() || 'General',
      text,
      options,
      correct: String(d.correct || '').toUpperCase(),
      explanation: String(d.explanation || ''),
      use: String(d.use || 'both'),
      examType: String(d.examType || '').trim(),
    });
  });
  out.sort((a, b) => a.topic.localeCompare(b.topic) || a.text.localeCompare(b.text));
  return out;
}

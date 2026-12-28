// Batch 214: offline warm-up. Firestore's offline persistence keeps whatever
// a portal has already read on the device, but the practice bank loads per
// subject on demand, so a first-ever offline practice run would start empty.
// While a student signs in, this quietly reads each of their subjects'
// question bank once, filling the device cache so practice runs offline from
// the first sign-in. Repeat sign-ins skip subjects the device already holds,
// so the read cost is paid once per device, not per visit.
//
// Batch 1072: the published bank file warms first. That file is the practice
// engine's primary source and it persists in localStorage once fetched, so a
// device that holds it needs no questionBank reads at all. The per-subject
// Firestore seeding below only runs when the file is unavailable.
import {
  collection,
  getDocs,
  getDocsFromCache,
  getDocsFromServer,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { loadPublicBankQuestions } from './bankLoader';

const warmedStudents = new Set<string>();

/** Reads one subject's bank from the device cache; empty means cold. */
async function subjectCacheCold(subject: string): Promise<boolean> {
  try {
    const snap = await getDocsFromCache(
      query(collection(db, 'questionBank'), where('subject', '==', subject)),
    );
    return snap.empty;
  } catch {
    // Nothing cached for this subject yet.
    return true;
  }
}

export async function warmStudentOfflineCache(uid: string): Promise<void> {
  if (!uid || warmedStudents.has(uid)) return;
  warmedStudents.add(uid);
  try {
    // Batch 1072: the published file covers every subject in one fetch and
    // localStorage keeps it, so offline practice reads the file, not the
    // questionBank collection. The Firestore seeding below now only runs
    // when the file is unavailable.
    const bank = await loadPublicBankQuestions();
    if (bank && bank.length > 0) return;
    // The students collection is keyed by its own ids; the signed-in uid
    // sits on a `uid` field (same lookup the context itself uses).
    const studentSnap = await getDocs(
      query(collection(db, 'students'), where('uid', '==', uid)),
    );
    if (studentSnap.empty) return;
    const data = studentSnap.docs[0].data() as { subjects?: unknown };
    const raw = Array.isArray(data?.subjects) ? (data.subjects as unknown[]) : [];
    const subjects = Array.from(
      new Set(raw.map((s) => String(s ?? '').trim()).filter(Boolean)),
    );
    if (subjects.length === 0) return;
    for (const subject of subjects) {
      if (!(await subjectCacheCold(subject))) continue;
      try {
        await getDocsFromServer(
          query(collection(db, 'questionBank'), where('subject', '==', subject)),
        );
      } catch {
        // Offline already: the cache keeps whatever arrived; retry next visit.
      }
    }
  } catch {
    // Warm-up is best effort and never blocks or breaks sign-in.
  }
}

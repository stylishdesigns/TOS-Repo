/**
 * Batch 931: the study-materials section opens on subject cards, so the
 * grouping that builds them lives here as pure functions the section and the
 * tests share. Rows that name the same subject family (subjectKey) merge
 * under one card: the card carries the newest row's own spelling, how many
 * materials sit in the subject, and the date the newest one landed. Cards
 * sort by most materials first, then newest.
 */

import { subjectKey } from './subjectFamilies';

export interface SubjectRecent { title: string; topic: string; type?: string; }

export interface SubjectSummary { subject: string; count: number; latestAt: string; tutor?: string; recent?: SubjectRecent[]; }

export const groupSubjectRows = (rows: Array<Record<string, any>>): SubjectSummary[] => {
  const sorted = [...rows].sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
  const groups = new Map<string, SubjectSummary>();
  const row = (m: Record<string, any>) => ({
    title: String(m.title || '').trim().slice(0, 120),
    topic: String(m.topic || '').trim().slice(0, 120),
    type: String(m.type || '').trim().slice(0, 20) || undefined,
  });
  for (const m of sorted) {
    const name = String(m.subject || '').trim();
    const key = subjectKey(name);
    if (!key) continue;
    const cur = groups.get(key);
    if (cur) {
      cur.count += 1;
      // The newest rows ride the card: up to two recent titles the handout
      // card previews, and the newest row's tutor for the Personal side.
      if ((cur.recent || []).length < 2) (cur.recent = cur.recent || []).push(row(m));
      continue;
    }
    groups.set(key, { subject: name, count: 1, latestAt: String(m.uploadedAt || ''), tutor: String(m.tutorName || '').trim().slice(0, 80), recent: [row(m)] });
  }
  return Array.from(groups.values()).sort((a, b) => b.count - a.count
    || String(b.latestAt || '').localeCompare(String(a.latestAt || '')));
};

/** The one title rule (batch 931): the topic line shows only when the topic
 *  actually says something the title does not; a topic that repeats the
 *  title (the Library's habit of titling a material after its topic) stays
 *  hidden, so the same name never prints twice on a card. */
export const topicDiffersFromTitle = (title: string, topic: string): boolean => {
  const norm = (s: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const t = norm(topic);
  return !!t && t !== norm(title);
};

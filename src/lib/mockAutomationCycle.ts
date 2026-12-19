// The automated mock cycle, piece 3 (batch 335): the WAEC/NECO essay
// blueprints and the per-day plan the cycle generator builds from. Pure
// logic only (Firestore access lives in the server pass), so the batch
// tests run this file directly through tsx.
//
// The rules the user set:
//  - every WAEC/NECO mock day carries MCQ and essay sections;
//  - essays draw from the shared practice bank, never a second mock bank;
//  - a subject without published essays yet runs MCQ-only for that day and
//    the shortfall is named, so the cycle keeps running while the bank
//    grows; the essays flow in automatically once they are published;
//  - counts live in data (the automation settings), never hard-coded.
import { hashSeed, normName, type GridSubject } from './mockAutomationGrid';

/** The cycle generator fills the next two weeks: a full cycle ahead. */
export const CYCLE_DAYS_AHEAD = 14;

/**
 * The per-subject essay blueprint. The settings' essayPerSubject is the
 * default every subject rides; this map overrides it subject by subject
 * (normalised name -> essay count). Empty for now: no subject needs a
 * different paper shape until the user says so.
 */
export const ESSAY_BLUEPRINT_OVERRIDES: Record<string, number> = {};

export function blueprintEssayFor(subject: string, essayPerSubject: number): number {
  const key = normName(subject);
  const hit = ESSAY_BLUEPRINT_OVERRIDES[key];
  return typeof hit === 'number' && hit >= 0 ? hit : essayPerSubject;
}

export interface CycleSubjectPlan { subject: string; count: number; essay: number; }

export interface CyclePlanResult {
  specs: CycleSubjectPlan[];
  /** Every place the bank is thinner than the blueprint, named. */
  shortfalls: string[];
  /** Subjects the bank cannot fill at all today; they return when it grows. */
  dropped: string[];
}

/**
 * One grid day's plan. The MCQ and essay counts cap at what the bank
 * actually holds for that subject, so a thin bank builds a thinner
 * section (never a failed day) and every cap is named.
 */
export function buildCycleDayPlan(
  daySubjects: GridSubject[],
  mcqPerSubject: number,
  essayPerSubject: number,
  pools: Record<string, { mcq: number; essay: number }>,
): CyclePlanResult {
  const specs: CycleSubjectPlan[] = [];
  const shortfalls: string[] = [];
  const dropped: string[] = [];
  for (const g of daySubjects) {
    const pool = pools[normName(g.name)] || { mcq: 0, essay: 0 };
    const wantMcq = Math.max(0, Math.round(mcqPerSubject));
    const wantEssay = blueprintEssayFor(g.name, essayPerSubject);
    const count = Math.min(wantMcq, pool.mcq);
    const essay = Math.min(wantEssay, pool.essay);
    if (wantMcq > pool.mcq) shortfalls.push(`${g.name}: ${pool.mcq} of ${wantMcq} MCQs available`);
    if (wantEssay > pool.essay) shortfalls.push(`${g.name}: ${pool.essay} of ${wantEssay} essays published`);
    if (count + essay < 1) { dropped.push(g.name); continue; }
    specs.push({ subject: g.name, count, essay });
  }
  return { specs, shortfalls, dropped };
}

/**
 * The cycle's deterministic draw: the pool sorted by a stable hash of the
 * question id, the window starting at a hash of the seed key. The same
 * seed always picks the same questions, and the seed carries the
 * programme, date and subject, so WAEC and NECO never show the same paper
 * on the same day and neighbouring days differ.
 */
export function cycleSlice<T extends { id: string }>(pool: T[], count: number, seedKey: string): T[] {
  if (pool.length === 0 || count < 1) return [];
  const ordered = pool.slice().sort((a, b) => hashSeed(a.id) - hashSeed(b.id) || String(a.id).localeCompare(String(b.id)));
  const n = Math.min(count, ordered.length);
  const base = ((hashSeed(seedKey) % ordered.length) + ordered.length) % ordered.length;
  const out: T[] = [];
  for (let j = 0; j < n; j++) out.push(ordered[(base + j) % ordered.length]);
  return out;
}

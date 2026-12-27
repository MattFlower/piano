/**
 * When each learned exercise comes back for a retention check: FSRS (ts-fsrs),
 * graded from the performance, never from a self-rating.
 *
 * Days run from 4 am to 4 am, so practice late at night and again the next
 * morning counts as two days, with sleep in between (Walker et al. 2002).
 */
import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type Grade as FsrsGrade } from 'ts-fsrs';

export type Grade = 'again' | 'hard' | 'good' | 'easy';

/** A review card as saved: plain numbers, so it survives JSON. */
export interface StoredCard {
  due: number;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: number | null;
}

/** What a review is graded on. */
export interface ReviewResult {
  clean: boolean;
  tempoBpm: number | null;
  correct: number;
  total: number;
  unevenness?: number | null;
}

const ROLLOVER_HOURS = 4;
/** A run may be this much slower than the target and still be Good. */
const SLACK = 0.9;
/** Clean, at tempo and this steady (fraction of a beat) is Easy. */
const EASY_UNEVENNESS = 0.05;

const scheduler = fsrs(
  generatorParameters({
    enable_fuzz: false, // a small library: predictable dates beat spreading the load
    enable_short_term: false, // no same-day steps: the lesson stages do the first learning
    maximum_interval: 180,
  }),
);

const RATING: Record<Grade, FsrsGrade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

/** Start of the practice day containing `now` (4 am local time). */
export function dayStart(now: number): number {
  const d = new Date(now - ROLLOVER_HOURS * 3600_000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), ROLLOVER_HOURS).getTime();
}

/** Start of the next practice day. */
export function nextDayStart(now: number): number {
  const d = new Date(dayStart(now));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, ROLLOVER_HOURS).getTime();
}

/** "2026-12-27": the practice day containing `now`. */
export function dayKey(now: number): string {
  const d = new Date(dayStart(now));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whole practice days from one moment to another. */
export function daysBetween(from: number, to: number): number {
  return Math.round((dayStart(to) - dayStart(from)) / 86400_000);
}

/**
 * The grade for the first try at a retention check.
 * More than one note in ten wrong or missed: Again (it slipped).
 * Right notes but not clean (timing, pauses, extra notes), or well under tempo: Hard.
 * Clean: Good. Clean, at tempo and very steady: Easy.
 */
export function gradeFor(r: ReviewResult, target: number): Grade {
  if (r.total - r.correct > r.total / 10) return 'again';
  if (!r.clean || r.correct < r.total) return 'hard';
  if (r.tempoBpm !== null && r.tempoBpm < SLACK * target) return 'hard';
  if (r.tempoBpm !== null && r.tempoBpm >= target && r.unevenness != null && r.unevenness < EASY_UNEVENNESS) return 'easy';
  return 'good';
}

function toCard(c: StoredCard): Card {
  return { ...c, state: c.state as Card['state'], due: new Date(c.due), last_review: c.last_review === null ? undefined : new Date(c.last_review) };
}

function fromCard(c: Card): StoredCard {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.getTime() : null,
  };
}

/**
 * The card for an exercise just learned (one clean performance). The first check is
 * the next day: the day it was learned was massed practice, and the test that
 * matters is whether it holds after sleep.
 */
export function firstCard(now: number): StoredCard {
  const { card } = scheduler.next(createEmptyCard(new Date(now)), new Date(now), Rating.Good);
  return { ...fromCard(card), due: nextDayStart(now), scheduled_days: 1 };
}

/** The card after a graded review at `now`. */
export function reviewCard(card: StoredCard, grade: Grade, now: number): StoredCard {
  const next = fromCard(scheduler.next(toCard(card), new Date(now), RATING[grade]).card);
  // Never due again the same practice day.
  return { ...next, due: Math.max(next.due, nextDayStart(now)) };
}

/** Due for a check at some point today (or overdue). */
export function isDue(card: StoredCard, now: number): boolean {
  return card.due < nextDayStart(now);
}

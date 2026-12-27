/**
 * The lesson engine: how an exercise moves from first reading to learned.
 *
 *   Learn    music shown, a tempo ladder (70% → 85% → 100% of the target),
 *            three clean runs in a row at each step (Duke, Simmons & Cash 2009)
 *   Recall   music hidden, three clean runs in a row from memory
 *   Perform  screen dark, one clean run: the skill test
 *   Learned  (a check on a later day comes with the scheduler, milestone 5)
 *
 * A run counts when it is clean and not much slower than the step's tempo.
 * Faster is fine, so a run can count toward several steps at once and a player
 * who already plays it well climbs quickly. Plain functions on plain data.
 */

export type Stage = 'learn' | 'recall' | 'perform' | 'learned';
export type Mode = 'learn' | 'recall' | 'perform';
export type Rating = 'rough' | 'mostly' | 'clean';

export interface AttemptRecord {
  at: number;
  mode: Mode;
  /** The tempo asked for. */
  bpm: number;
  /** The tempo played, if it could be measured. */
  tempoBpm: number | null;
  clean: boolean;
  /** Clean and fast enough to count toward the gate. */
  counted: boolean;
  correct: number;
  total: number;
  rating: Rating | null;
  /** The metronome kept going while it was played (allowed in Learn). */
  metronome?: boolean;
}

export interface ItemProgress {
  stage: Stage;
  /** Current step on the tempo ladder, while learning. */
  rung: number;
  /** Clean runs in a row that were fast enough for each ladder step. */
  streaks: number[];
  /** Clean runs in a row from memory. */
  recallStreak: number;
  learnedAt: number | null;
  /** Most recent last. */
  attempts: AttemptRecord[];
}

export type Advance =
  | { kind: 'rung'; bpm: number }
  | { kind: 'recall' }
  | { kind: 'perform' }
  | { kind: 'learned' }
  | { kind: 'back-to-recall' };

export const LADDER = [0.7, 0.85, 1];
export const GOAL = 3;
/** A run may be this much slower than asked and still count. */
export const TEMPO_SLACK = 0.9;
/** History kept per exercise. */
const MAX_ATTEMPTS = 200;

/** The tempo ladder for a target tempo, slowest first. */
export function ladder(target: number): number[] {
  return [...new Set(LADDER.map((f) => Math.round(target * f)))];
}

export function newItem(target: number): ItemProgress {
  return { stage: 'learn', rung: 0, streaks: ladder(target).map(() => 0), recallStreak: 0, learnedAt: null, attempts: [] };
}

/** The mode an exercise is practised in at its stage. Learned pieces are reviewed from memory. */
export function modeFor(stage: Stage): Mode {
  return stage === 'learned' ? 'recall' : stage;
}

/** The tempo asked for in a mode. */
export function tempoFor(item: ItemProgress, target: number, mode: Mode): number {
  return mode === 'learn' && item.stage === 'learn' ? ladder(target)[item.rung] : target;
}

/** Clean runs in a row toward the current gate. */
export function streak(item: ItemProgress): number {
  if (item.stage === 'learn') return item.streaks[item.rung] ?? 0;
  if (item.stage === 'recall') return item.recallStreak;
  return 0;
}

const fastEnough = (tempo: number | null, bpm: number) => tempo === null || tempo >= TEMPO_SLACK * bpm;

export interface Result {
  clean: boolean;
  tempoBpm: number | null;
  correct: number;
  total: number;
  metronome?: boolean;
}

/**
 * Record one attempt. Returns the new progress (the input is not changed),
 * whether the attempt counted, and the stage change it caused, if any.
 * Attempts in a mode other than the current stage's (reviewing a learned piece)
 * are kept but change nothing.
 */
export function recordAttempt(
  prev: ItemProgress,
  target: number,
  mode: Mode,
  result: Result,
  now: number,
): { item: ItemProgress; counted: boolean; advance: Advance | null } {
  const item: ItemProgress = { ...prev, streaks: [...prev.streaks], attempts: prev.attempts };
  const bpm = tempoFor(prev, target, mode);
  const counted = result.clean && fastEnough(result.tempoBpm, bpm);
  let advance: Advance | null = null;

  if (mode === item.stage && mode === 'learn') {
    const steps = ladder(target);
    item.streaks = steps.map((step, r) => (result.clean && fastEnough(result.tempoBpm, step) ? (item.streaks[r] ?? 0) + 1 : 0));
    while (item.stage === 'learn' && item.streaks[item.rung] >= GOAL) {
      if (item.rung + 1 < steps.length) {
        item.rung++;
        advance = { kind: 'rung', bpm: steps[item.rung] };
      } else {
        item.stage = 'recall';
        item.recallStreak = 0;
        advance = { kind: 'recall' };
      }
    }
  } else if (mode === item.stage && mode === 'recall') {
    item.recallStreak = counted ? item.recallStreak + 1 : 0;
    if (item.recallStreak >= GOAL) {
      item.stage = 'perform';
      advance = { kind: 'perform' };
    }
  } else if (mode === item.stage && mode === 'perform') {
    if (counted) {
      item.stage = 'learned';
      item.learnedAt = now;
      advance = { kind: 'learned' };
    } else {
      item.stage = 'recall';
      item.recallStreak = 0;
      advance = { kind: 'back-to-recall' };
    }
  }

  const record: AttemptRecord = { at: now, mode, bpm, tempoBpm: result.tempoBpm, clean: result.clean, counted, correct: result.correct, total: result.total, rating: null, ...(result.metronome ? { metronome: true } : {}) };
  item.attempts = [...prev.attempts, record].slice(-MAX_ATTEMPTS);
  return { item, counted, advance };
}

/**
 * Step back by choice: to Learn (peeking at the music) at the top of the ladder,
 * or from Perform to Recall. Either way the gate starts again.
 */
export function stepBack(prev: ItemProgress, target: number, to: 'learn' | 'recall'): ItemProgress {
  const steps = ladder(target);
  if (to === 'learn') return { ...prev, stage: 'learn', rung: steps.length - 1, streaks: steps.map(() => 0), recallStreak: 0 };
  return { ...prev, stage: 'recall', recallStreak: 0 };
}

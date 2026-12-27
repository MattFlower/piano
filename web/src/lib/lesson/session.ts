/**
 * Today's practice, built once a day from the progress of every exercise.
 *
 * Order (the most valuable work first, in case the session ends early):
 *   1. Retention checks: learned exercises that are due, shuffled together
 *      (mixed practice sticks better than one piece at a time: Shea & Morgan 1979),
 *      each played once from memory, cold.
 *   2. Performances: exercises ready for their screen-dark run, also on a later day
 *      than the practice that got them there.
 *   3. New material: exercises in progress, or the next new one when none are.
 */
import { isDueForReview, type ItemProgress } from './engine';
import { dayKey, type Grade } from './scheduler';

export type StepKind = 'review' | 'perform' | 'learn';

export interface Step {
  kind: StepKind;
  id: string;
  status: 'todo' | 'done';
  /** The grade of a retention check, once played. */
  grade?: Grade;
}

export interface SessionPlan {
  day: string;
  steps: Step[];
}

export interface BuildOptions {
  maxReviews?: number;
  maxPerform?: number;
  maxLearning?: number;
}

/**
 * Plan today's session. `exercises` are in course order; `itemOf` gives saved progress,
 * or undefined for an exercise never played.
 */
export function buildSession(exercises: { id: string }[], itemOf: (id: string) => ItemProgress | undefined, now: number, opts: BuildOptions = {}): SessionPlan {
  const { maxReviews = 8, maxPerform = 2, maxLearning = 2 } = opts;
  const day = dayKey(now);
  const withItem = exercises.map((e) => ({ id: e.id, item: itemOf(e.id) }));

  // The most overdue first if there are more than fit, then mixed up.
  const due = withItem
    .filter((x) => x.item && isDueForReview(x.item, now))
    .sort((a, b) => a.item!.card!.due - b.item!.card!.due)
    .slice(0, maxReviews);
  const reviews = shuffle(due, seed(day));

  const perform = withItem.filter((x) => x.item?.stage === 'perform').slice(0, maxPerform);

  const inProgress = withItem.filter((x) => x.item && (x.item.stage === 'learn' || x.item.stage === 'recall') && x.item.attempts.length > 0);
  const learning = inProgress.length ? inProgress.slice(0, maxLearning) : withItem.filter((x) => !x.item || (x.item.stage === 'learn' && x.item.attempts.length === 0)).slice(0, 1);

  const step = (kind: StepKind) => (x: { id: string }): Step => ({ kind, id: x.id, status: 'todo' });
  return { day, steps: [...reviews.map(step('review')), ...perform.map(step('perform')), ...learning.map(step('learn'))] };
}

/** After a retention check slips, relearning joins today's new material (once). */
export function addRelearning(plan: SessionPlan, id: string): SessionPlan {
  if (plan.steps.some((s) => s.kind === 'learn' && s.id === id)) return plan;
  return { ...plan, steps: [...plan.steps, { kind: 'learn', id, status: 'todo' }] };
}

/** The same shuffle all day, so reopening the app doesn't reorder the session. */
function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function seed(text: string): () => number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  // mulberry32
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

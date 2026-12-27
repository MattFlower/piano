import { describe, expect, it } from 'vitest';
import { newItem, recordAttempt, recordReview, type ItemProgress } from './engine';
import { daysBetween, firstCard } from './scheduler';
import { addRelearning, buildSession } from './session';

const at = (s: string) => new Date(s).getTime();
const T = 66;
const clean = { clean: true, tempoBpm: 66, correct: 5, total: 5, unevenness: 0.08 };

function learned(when: number): ItemProgress {
  return { ...newItem(T), stage: 'learned', learnedAt: when, card: firstCard(when), attempts: [] };
}
function started(stage: 'learn' | 'recall' | 'perform'): ItemProgress {
  const tried = recordAttempt(newItem(T), T, 'learn', { clean: false, tempoBpm: 60, correct: 3, total: 5 }, at('2026-12-26T10:00')).item;
  return { ...tried, stage };
}

describe('retention checks', () => {
  it('a clean check on a later day marks it retained and schedules the next', () => {
    const item = learned(at('2026-12-27T17:00'));
    const out = recordReview(item, T, clean, at('2026-12-28T09:00'));
    expect(out.grade).toBe('good');
    expect(out.item.stage).toBe('learned');
    expect(out.item.retainedAt).toBe(at('2026-12-28T09:00'));
    expect(out.advance).toMatchObject({ kind: 'reviewed', grade: 'good', retained: true, lapsed: false });
    expect(out.item.attempts.at(-1)?.grade).toBe('good');
    expect(out.item.card!.due).toBeGreaterThan(at('2026-12-30T00:00'));
  });

  it('a check that slips goes back to Recall; relearning it keeps the card and checks again on a later day', () => {
    const item = { ...learned(at('2026-12-26T17:00')), retainedAt: at('2026-12-27T09:00') };
    const out = recordReview(item, T, { ...clean, clean: false, correct: 3 }, at('2026-12-28T09:00'));
    expect(out.grade).toBe('again');
    expect(out.item.stage).toBe('recall');
    expect(out.item.retainedAt).toBeNull();
    expect(out.advance).toMatchObject({ lapsed: true });

    let back = out.item;
    for (let i = 0; i < 3; i++) back = recordAttempt(back, T, 'recall', clean, at('2026-12-28T09:10')).item;
    const relearned = recordAttempt(back, T, 'perform', clean, at('2026-12-28T09:20'));
    expect(relearned.advance).toEqual({ kind: 'learned' });
    expect(relearned.item.card!.lapses).toBe(1);
    expect(daysBetween(at('2026-12-28T09:20'), relearned.item.card!.due)).toBe(1);
  });

  it('a clean check on the day it was learned is not yet retained', () => {
    const item = learned(at('2026-12-28T05:00'));
    expect(recordReview(item, T, clean, at('2026-12-28T20:00')).item.retainedAt ?? null).toBeNull();
  });
});

describe('daily session', () => {
  const exercises = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));

  it('checks due exercises first, then performances, then new material in course order', () => {
    const items: Record<string, ItemProgress> = {
      a: learned(at('2026-12-26T10:00')), // due
      b: learned(at('2026-12-27T10:00')), // due tomorrow
      c: started('perform'),
      d: started('learn'),
      e: started('recall'),
    };
    const plan = buildSession(exercises, (id) => items[id], at('2026-12-27T18:00'));
    expect(plan.day).toBe('2026-12-27');
    expect(plan.steps.map((s) => `${s.kind}:${s.id}`)).toEqual(['review:a', 'perform:c', 'learn:d', 'learn:e']);
    expect(plan.steps.every((s) => s.status === 'todo')).toBe(true);
  });

  it('starts the next new exercise only when nothing is in progress', () => {
    const items: Record<string, ItemProgress> = { a: learned(at('2026-12-27T10:00')), b: learned(at('2026-12-27T10:00')) };
    const plan = buildSession(exercises, (id) => items[id], at('2026-12-27T18:00'));
    expect(plan.steps.map((s) => `${s.kind}:${s.id}`)).toEqual(['learn:c']);
  });

  it('mixes the checks up, the same way all day, and keeps the most overdue when there are too many', () => {
    const items: Record<string, ItemProgress> = Object.fromEntries(exercises.map((e, i) => [e.id, learned(at(`2026-12-2${i}T10:00`))]));
    const morning = buildSession(exercises, (id) => items[id], at('2026-12-27T08:00'), { maxReviews: 4 });
    const evening = buildSession(exercises, (id) => items[id], at('2026-12-27T21:00'), { maxReviews: 4 });
    expect(morning.steps).toEqual(evening.steps);
    expect(morning.steps.map((s) => `${s.kind}:${s.id}`).sort()).toEqual(['review:a', 'review:b', 'review:c', 'review:d']);
  });

  it('adds relearning once after a slip', () => {
    const plan = { day: '2026-12-27', steps: [{ kind: 'review' as const, id: 'a', status: 'done' as const, grade: 'again' as const }] };
    const once = addRelearning(plan, 'a');
    expect(addRelearning(once, 'a').steps).toHaveLength(2);
    expect(once.steps[1]).toEqual({ kind: 'learn', id: 'a', status: 'todo' });
  });
});

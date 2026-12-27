import { describe, expect, it } from 'vitest';
import { GOAL, ladder, newItem, recordAttempt, stepBack, streak, tempoFor, type ItemProgress, type Mode } from './engine';

const TARGET = 66;
const clean = (tempoBpm: number | null) => ({ clean: true, tempoBpm, correct: 5, total: 5 });
const flawed = (tempoBpm: number) => ({ clean: false, tempoBpm, correct: 4, total: 5 });

function play(item: ItemProgress, mode: Mode, results: ReturnType<typeof clean>[]) {
  const advances = [];
  for (const r of results) {
    const out = recordAttempt(item, TARGET, mode, r, 1000);
    item = out.item;
    if (out.advance) advances.push(out.advance);
  }
  return { item, advances };
}

describe('lesson engine', () => {
  it('builds a three-step ladder up to the target tempo', () => {
    expect(ladder(66)).toEqual([46, 56, 66]);
    expect(ladder(80)).toEqual([56, 68, 80]);
  });

  it('climbs one step after three clean runs in a row at that tempo', () => {
    let item = newItem(TARGET);
    expect(tempoFor(item, TARGET, 'learn')).toBe(46);
    ({ item } = play(item, 'learn', [clean(46), clean(47)]));
    expect(streak(item)).toBe(2);
    const out = play(item, 'learn', [clean(45)]);
    expect(out.advances).toEqual([{ kind: 'rung', bpm: 56 }]);
    expect(tempoFor(out.item, TARGET, 'learn')).toBe(56);
  });

  it('a mistake starts the count again', () => {
    const { item } = play(newItem(TARGET), 'learn', [clean(46), clean(46), flawed(46), clean(46)]);
    expect(item.rung).toBe(0);
    expect(streak(item)).toBe(1);
  });

  it('a clean run much slower than the step does not count', () => {
    const out = recordAttempt(newItem(TARGET), TARGET, 'learn', clean(38), 0);
    expect(out.counted).toBe(false);
    expect(streak(out.item)).toBe(0);
  });

  it('playing at full tempo from the start climbs the whole ladder in three runs', () => {
    const { item, advances } = play(newItem(TARGET), 'learn', [clean(66), clean(65), clean(67)]);
    expect(item.stage).toBe('recall');
    expect(advances.at(-1)).toEqual({ kind: 'recall' });
  });

  it('three clean runs from memory lead to Perform; one clean performance is learned', () => {
    let item: ItemProgress = { ...newItem(TARGET), stage: 'recall' };
    const r = play(item, 'recall', [clean(66), clean(64), clean(66)]);
    expect(r.item.stage).toBe('perform');
    const p = recordAttempt(r.item, TARGET, 'perform', clean(66), 5000);
    expect(p.advance).toEqual({ kind: 'learned' });
    expect(p.item.learnedAt).toBe(5000);
    item = p.item;
    expect(item.attempts).toHaveLength(4);
  });

  it('a flawed performance goes back to Recall', () => {
    const item: ItemProgress = { ...newItem(TARGET), stage: 'perform' };
    const out = recordAttempt(item, TARGET, 'perform', flawed(66), 0);
    expect(out.advance).toEqual({ kind: 'back-to-recall' });
    expect(out.item.stage).toBe('recall');
    expect(out.item.recallStreak).toBe(0);
  });

  it('reviewing a learned piece is recorded but changes nothing', () => {
    const item: ItemProgress = { ...newItem(TARGET), stage: 'learned', learnedAt: 1 };
    const out = recordAttempt(item, TARGET, 'recall', flawed(66), 2);
    expect(out.item.stage).toBe('learned');
    expect(out.advance).toBeNull();
    expect(out.item.attempts).toHaveLength(1);
  });

  it('peeking at the music goes back to Learn at full tempo and restarts the count', () => {
    const item: ItemProgress = { ...newItem(TARGET), stage: 'recall', recallStreak: 2 };
    const back = stepBack(item, TARGET, 'learn');
    expect(back.stage).toBe('learn');
    expect(tempoFor(back, TARGET, 'learn')).toBe(66);
    expect(streak(back)).toBe(0);
    const { item: again } = play(back, 'learn', Array(GOAL).fill(clean(66)));
    expect(again.stage).toBe('recall');
  });

  it('does not change the progress it is given', () => {
    const item = newItem(TARGET);
    recordAttempt(item, TARGET, 'learn', clean(66), 0);
    expect(item.attempts).toHaveLength(0);
    expect(item.streaks).toEqual([0, 0, 0]);
  });
});

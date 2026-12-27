import { describe, expect, it } from 'vitest';
import { dayKey, dayStart, daysBetween, firstCard, gradeFor, isDue, nextDayStart, reviewCard } from './scheduler';

const at = (s: string) => new Date(s).getTime(); // local time

describe('scheduler', () => {
  it('a practice day runs from 4 am to 4 am', () => {
    expect(dayKey(at('2026-12-27T23:30'))).toBe('2026-12-27');
    expect(dayKey(at('2026-12-28T02:00'))).toBe('2026-12-27'); // still last night's session
    expect(dayKey(at('2026-12-28T04:00'))).toBe('2026-12-28');
    expect(dayStart(at('2026-12-28T02:00'))).toBe(at('2026-12-27T04:00'));
    expect(nextDayStart(at('2026-12-27T10:00'))).toBe(at('2026-12-28T04:00'));
    expect(daysBetween(at('2026-12-27T22:00'), at('2026-12-28T08:00'))).toBe(1);
  });

  it('grades the first try from the performance', () => {
    const r = (o: object) => ({ clean: true, tempoBpm: 66, correct: 10, total: 10, unevenness: 0.08, ...o });
    expect(gradeFor(r({ clean: false, correct: 8 }), 66)).toBe('again'); // 2 of 10 wrong
    expect(gradeFor(r({ clean: false, correct: 9 }), 66)).toBe('hard'); // one slip in ten
    expect(gradeFor(r({ clean: false, correct: 4, total: 5 }), 66)).toBe('again'); // one in five is a lot
    expect(gradeFor(r({ clean: false }), 66)).toBe('hard'); // right notes, timing off
    expect(gradeFor(r({ tempoBpm: 50 }), 66)).toBe('hard'); // clean but well under tempo
    expect(gradeFor(r({ tempoBpm: 62 }), 66)).toBe('good');
    expect(gradeFor(r({ tempoBpm: 68, unevenness: 0.03 }), 66)).toBe('easy');
  });

  it('the first check is the next day, whatever time it was learned', () => {
    const late = firstCard(at('2026-12-27T23:00'));
    expect(late.due).toBe(at('2026-12-28T04:00'));
    expect(isDue(late, at('2026-12-27T23:30'))).toBe(false);
    expect(isDue(late, at('2026-12-28T09:00'))).toBe(true);
  });

  it('a good check pushes the next one out; a slip brings it back soon, never the same day', () => {
    const card = firstCard(at('2026-12-27T17:00'));
    const now = at('2026-12-28T18:00');
    const good = reviewCard(card, 'good', now);
    const easy = reviewCard(card, 'easy', now);
    const again = reviewCard(card, 'again', now);
    expect(daysBetween(now, good.due)).toBeGreaterThanOrEqual(3);
    expect(easy.due).toBeGreaterThan(good.due);
    expect(daysBetween(now, again.due)).toBe(1);
    expect(again.due).toBeGreaterThanOrEqual(nextDayStart(now));
    expect(again.lapses).toBe(1);
    expect(JSON.parse(JSON.stringify(good))).toEqual(good); // survives saving
  });
});

import abcjs from 'abcjs';
import { describe, expect, it } from 'vitest';
import type { Note } from '../midi/types';
import { analyze, pauseWhere } from './analyze';
import { scoreFromTune, type Score } from './score';

const parse = (abc: string): Score => scoreFromTune(abcjs.parseOnly(abc)[0]);

const FIVE = `X:1
M:4/4
L:1/4
Q:1/4=60
K:C
C D E F | G4 |]`;

/** Perform a score perfectly at `bpm`, starting at `t0` ms, with optional per-note edits. */
function perform(score: Score, bpm = score.bpm, t0 = 1000): Note[] {
  const beatMs = 60000 / bpm;
  return score.notes.map((n) => ({ pitch: n.pitch, start: t0 + n.beat * beatMs, end: t0 + (n.beat + n.beats) * beatMs - 30, velocity: 64 }));
}

describe('scoreFromTune', () => {
  it('reads pitches, beats, bars and tempo', () => {
    const s = parse(FIVE);
    expect(s.bpm).toBe(60);
    expect(s.beatsPerBar).toBe(4);
    expect(s.notes.map((n) => [n.pitch, n.beat, n.beats, n.bar])).toEqual([
      [60, 0, 1, 1],
      [62, 1, 1, 1],
      [64, 2, 1, 1],
      [65, 3, 1, 1],
      [67, 4, 4, 2],
    ]);
    expect(s.totalBeats).toBe(8);
  });

  it('handles chords, rests, 3/4 time, the bass clef and a second staff', () => {
    const s = parse(`X:1
M:3/4
L:1/4
Q:1/4=90
%%staves {RH LH}
K:C
V:RH clef=treble
[CEG]2 z | c3 |]
V:LH clef=bass
C,3 | G,,3 |]`);
    expect(s.beatsPerBar).toBe(3);
    expect(s.bpm).toBe(90);
    const rh = s.notes.filter((n) => n.staff === 0).map((n) => [n.pitch, n.beat]);
    const lh = s.notes.filter((n) => n.staff === 1).map((n) => [n.pitch, n.beat]);
    expect(rh).toEqual([[60, 0], [64, 0], [67, 0], [72, 3]]);
    expect(lh).toEqual([[48, 0], [43, 3]]);
  });

  it('defaults to quarter-note beats at 72 bpm', () => {
    const s = parse(`X:1\nM:4/4\nL:1/8\nK:C\nCDEF GABc|]`);
    expect(s.bpm).toBe(72);
    expect(s.notes[1].beat).toBe(0.5);
  });
});

describe('analyze', () => {
  const score = parse(FIVE);

  it('a perfect performance is clean, at any steady tempo', () => {
    for (const bpm of [40, 60, 100]) {
      const a = analyze(score, perform(score, bpm));
      expect(a.correct).toBe(5);
      expect(a.clean).toBe(true);
      expect(a.tempoBpm).toBe(bpm);
      expect(a.unevenness).toBe(0);
    }
  });

  it('finds a wrong note and names it in the tip', () => {
    const notes = perform(score);
    notes[2] = { ...notes[2], pitch: 65 }; // F instead of E
    const a = analyze(score, notes);
    expect(a.wrong).toBe(1);
    expect(a.byExpected.get(2)?.kind).toBe('wrong');
    expect(a.clean).toBe(false);
    expect(a.tip).toContain('Bar 1: E4 was written and you played F4');
  });

  it('a whole hand in the wrong place shows every note as wrong, not some as missed', () => {
    // Started on F3 instead of C3: the real take from the iPad, 2026-12-25.
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C clef=bass\nC, D, E, F, | G,4 |]`);
    const starts = [0, 1029, 2046, 2997, 3977];
    const notes = [53, 55, 57, 59, 60].map((pitch, i) => ({ pitch, start: starts[i], end: starts[i] + 900, velocity: 50 }));
    const a = analyze(s, notes);
    expect(a.wrong).toBe(5);
    expect(a.missed + a.extra + a.correct).toBe(0);
    expect(a.tempoBpm).toBe(60);
    expect(a.tip).toContain('Your hand was 3 white keys too high');
    expect(a.tip).toContain('started on F3');
    expect(a.tip).toContain('starts on C3');
  });

  it('a hand in the wrong place is still found when the note count differs', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C clef=bass\nC, D, E, F, | G,4 |]`);
    const at = (pitches: number[]) => pitches.map((pitch, i) => ({ pitch, start: i * 1000, end: i * 1000 + 900, velocity: 50 }));
    // Started on F3 and stopped after four notes.
    const stopped = analyze(s, at([53, 55, 57, 59]));
    expect(stopped.wrong).toBe(4);
    expect(stopped.correct).toBe(0);
    expect(stopped.missed).toBe(1);
    expect(stopped.byExpected.get(0)?.kind).toBe('wrong');
    expect(stopped.tip).toContain('Your hand was 3 white keys too high: you started on F3');
    // All five, plus a stray key at the end.
    const stray = analyze(s, at([53, 55, 57, 59, 60, 62]));
    expect(stray.wrong).toBe(5);
    expect(stray.extra).toBe(1);
    expect(stray.tip).toContain('3 white keys too high');
    // A right performance with one note skipped is not mistaken for a shift.
    const skipped = analyze(s, at([48, 50, 53, 55]));
    expect(skipped.correct).toBe(4);
    expect(skipped.missed).toBe(1);
  });

  it('a long note cut short is not clean; the pedal counts as holding it', () => {
    const notes = perform(score); // the last note is a whole note, 4 beats at 1000 ms
    const tapped = notes.map((n, i) => (i === 4 ? { ...n, end: n.start + 150 } : n));
    const a = analyze(score, tapped);
    const last = a.byExpected.get(4);
    expect(last?.kind === 'correct' && last.short).toBe(true);
    expect(a.clean).toBe(false);
    expect(a.tip).toContain('G4 was cut short: you held it about a quarter of a beat instead of 4 beats. Hold it for all 4 beats');
    // Held for half its length: still too short.
    const half = notes.map((n, i) => (i === 4 ? { ...n, end: n.start + 2000 } : n));
    expect(analyze(score, half).tip).toContain('about 2 beats instead of 4 beats');
    // Held for three of its four beats: long enough.
    const held = notes.map((n, i) => (i === 4 ? { ...n, end: n.start + 3000 } : n));
    expect(analyze(score, held).clean).toBe(true);
    // Quarter notes may be short and detached.
    const detached = notes.map((n, i) => (i < 4 ? { ...n, end: n.start + 120 } : n));
    expect(analyze(score, detached).clean).toBe(true);
  });

  it('names a one-key shift and an octave shift', () => {
    const shifted = (by: number) => perform(score).map((n) => ({ ...n, pitch: n.pitch + by }));
    // C D E F G played as D E F G A: semitone gaps differ, white keys don't.
    const up1 = analyze(score, perform(score).map((n, i) => ({ ...n, pitch: [62, 64, 65, 67, 69][i] })));
    expect(up1.wrong).toBe(5);
    expect(up1.tip).toContain('one white key too high');
    expect(analyze(score, shifted(-12)).tip).toContain('an octave too low');
  });

  it('a wrong note inside a chord is wrong, the rest of the chord right', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n[CEG]2 [DFA]2|]`);
    const notes: Note[] = [60, 64, 69].map((pitch) => ({ pitch, start: 1000, end: 2900, velocity: 60 }));
    notes.push(...[62, 65, 69].map((pitch) => ({ pitch, start: 3000, end: 4900, velocity: 60 })));
    const a = analyze(s, notes);
    expect(a.correct).toBe(5);
    expect(a.wrong).toBe(1);
    expect(a.byExpected.get(2)?.kind).toBe('wrong');
  });

  it('finds a missed note', () => {
    const notes = perform(score).filter((n) => n.pitch !== 62);
    const a = analyze(score, notes);
    expect(a.missed).toBe(1);
    expect(a.byExpected.get(1)?.kind).toBe('missed');
    expect(a.correct).toBe(4);
  });

  it('treats a stray note as extra, not as shifting everything', () => {
    const notes = perform(score);
    notes.splice(2, 0, { pitch: 63, start: notes[1].start + 300, end: notes[1].start + 400, velocity: 30 });
    const a = analyze(score, notes);
    expect(a.extra).toBe(1);
    expect(a.correct).toBe(5);
    expect(a.tip).toContain('extra');
  });

  it('spots a pause and still measures the tempo', () => {
    const notes = perform(score);
    for (const n of notes.slice(4)) {
      n.start += 1500; // stop before bar 2
      n.end += 1500;
    }
    const a = analyze(score, notes);
    expect(a.hesitations).toHaveLength(1);
    expect(a.hesitations[0].before.bar).toBe(2);
    expect(a.hesitations[0].extraBeats).toBeCloseTo(1.5, 1);
    expect(a.tempoBpm).toBe(60);
    expect(a.clean).toBe(false);
    expect(a.tip).toContain('bar 1 into bar 2');
  });

  it('a pause in the middle does not skew tempo or make earlier notes look early', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=66\nK:C\nC D E F | G F E D | C4 |]`);
    const notes = perform(s);
    for (const n of notes.slice(4)) {
      n.start += 1500;
      n.end += 1500;
    }
    notes[5].start -= 350; // and the F after the pause is rushed
    const a = analyze(s, notes);
    expect(a.tempoBpm).toBe(66);
    expect(a.hesitations).toHaveLength(1);
    expect(a.hesitations[0].before.bar).toBe(2);
    expect(a.hesitations[0].extraBeats).toBeCloseTo(1.65, 1);
    const timings = a.outcomes.map((o) => (o.kind === 'correct' ? o.timing : o.kind));
    expect(timings).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'early', 'ok', 'ok', 'ok']);
  });

  it('flags a rushed note', () => {
    const notes = perform(score);
    notes[3].start -= 300; // F comes 300 ms early at 1000 ms per beat
    const a = analyze(score, notes);
    const o = a.byExpected.get(3);
    expect(o?.kind === 'correct' && o.timing).toBe('early');
    expect(a.tip).toContain('1 note came early (rushing). The F4 in bar 1, beat 4 was about a quarter of a beat early.');
    expect(a.tip).toContain('Count aloud and wait for each beat');
  });

  it('says which way and how far, and blames the long note before an early one', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\nC2 E2 | G2 E2 | C4 |]`);
    const notes = perform(s);
    notes[1].start -= 500; // the second half note comes half a beat early
    const a = analyze(s, notes);
    expect(a.clean).toBe(false);
    expect(a.tip).toContain('The E4 in bar 1, beat 3 was about half a beat early.');
    expect(a.tip).toContain('It came straight after the half note: give the half note all 2 beats before you move on.');
    const o = a.byExpected.get(1);
    expect(o?.kind === 'correct' && Math.round(o.offsetBeats * 100) / 100).toBe(-0.5);

    const dragged = perform(s);
    dragged[2].start += 500;
    const b = analyze(s, dragged);
    expect(b.tip).toContain('1 note came late. The G4 in bar 2, beat 1 was about half a beat late.');
  });

  it('notices speeding up over the piece', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\nC D E F | G A B c | c B A G | F E D C |]`);
    // Each beat a little shorter than the one before: 1000 ms down to about 700 ms.
    let t = 1000;
    const notes = s.notes.map((n, i) => {
      const start = t;
      t += 1000 - i * 20;
      return { pitch: n.pitch, start, end: start + 500, velocity: 64 };
    });
    const a = analyze(s, notes);
    expect(a.drift).not.toBeNull();
    expect(a.drift!.endBpm).toBeGreaterThan(a.drift!.startBpm);
    expect(a.tip).toMatch(/^You sped up: about ♩ = \d+ at the start and ♩ = \d+ by the end\./);
    // A steady run has no drift.
    expect(analyze(s, perform(s)).drift).toBeNull();
  });

  it('places played notes on the written beats, pauses taken out', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\nC D E F | G A B c | C4 |]`);
    const notes = perform(s);
    notes[1].start -= 250; // D a quarter beat early
    for (let i = 4; i < notes.length; i++) {
      notes[i].start += 2000; // a pause before bar 2
      notes[i].end += 2000;
    }
    const a = analyze(s, notes);
    expect(a.hesitations).toHaveLength(1);
    expect(a.grid!.toBeat(notes[1].start)).toBeCloseTo(0.75, 1);
    expect(a.grid!.toBeat(notes[8].start)).toBeCloseTo(8, 1);
    const last = a.byExpected.get(8);
    expect(last?.kind === 'correct' && last.heldBeats).toBeCloseTo(3.97, 1);
  });

  it('small human timing wobble is still clean', () => {
    const wobble = [0, 25, -30, 40, -20];
    const notes = perform(score).map((n, i) => ({ ...n, start: n.start + wobble[i] }));
    const a = analyze(score, notes);
    expect(a.clean).toBe(true);
    expect(a.unevenness).toBeGreaterThan(0);
  });

  it('suggests speeding up only when clean and well under tempo', () => {
    const a = analyze(score, perform(score, 40));
    expect(a.tip).toContain('40 bpm');
  });

  it('matches chords regardless of the order the notes land in', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n[CEG]2 [DFA]2|]`);
    const notes: Note[] = [
      { pitch: 67, start: 1000, end: 2900, velocity: 60 },
      { pitch: 60, start: 1012, end: 2900, velocity: 60 },
      { pitch: 64, start: 1020, end: 2900, velocity: 60 },
      { pitch: 69, start: 3005, end: 4900, velocity: 60 },
      { pitch: 62, start: 3000, end: 4900, velocity: 60 },
      { pitch: 65, start: 3030, end: 4900, velocity: 60 },
    ];
    const a = analyze(s, notes);
    expect(a.correct).toBe(6);
    expect(a.extra + a.wrong + a.missed).toBe(0);
  });

  it('notes written in sequence but struck as one chord are not clean', () => {
    const notes = score.notes.map((n) => ({ pitch: n.pitch, start: 1000, end: 2000, velocity: 60 }));
    const a = analyze(score, notes);
    expect(a.clean).toBe(false);
    expect(a.tip).toContain('one at a time');
  });

  it('a skipped repeated note is placed where the gap in time is', () => {
    const s = parse(`X:1\nM:4/4\nL:1/4\nQ:1/4=66\nK:C\nC C C C | C C C C | C2 C2 | C4 |]`);
    const all = perform(s);
    const lastMissing = analyze(s, all.slice(0, -1));
    expect(lastMissing.byExpected.get(10)?.kind).toBe('missed');
    expect(lastMissing.correct).toBe(10);
    expect(lastMissing.outcomes.every((o) => o.kind !== 'correct' || o.timing === 'ok')).toBe(true);
    const fifthMissing = analyze(s, all.filter((_, i) => i !== 4));
    expect(fifthMissing.byExpected.get(4)?.kind).toBe('missed');
    const firstMissing = analyze(s, all.slice(1));
    expect(firstMissing.byExpected.get(0)?.kind).toBe('missed');
    expect(firstMissing.hesitations).toHaveLength(0);
    expect(firstMissing.outcomes.every((o) => o.kind !== 'correct' || o.timing === 'ok')).toBe(true);
  });

  it('a pause inside a bar is placed in that bar, not before it', () => {
    const notes = perform(score);
    for (const n of notes.slice(2)) {
      n.start += 900; // stop between D and E
      n.end += 900;
    }
    const a = analyze(score, notes);
    expect(a.hesitations).toHaveLength(1);
    expect(pauseWhere(a.hesitations[0], score)).toBe('bar 1');
    expect(a.tip).toContain('pause in bar 1.');
  });

  it('copes with nothing played', () => {
    const a = analyze(score, []);
    expect(a.missed).toBe(5);
    expect(a.tempoBpm).toBeNull();
    expect(a.clean).toBe(false);
  });
});

describe('exercises', async () => {
  const { module1 } = await import('../exercises/module1');
  it.each(module1.map((e) => [e.id, e] as const))('%s parses into playable notes', (_id, e) => {
    const [tune] = abcjs.parseOnly(e.abc);
    expect(tune.warnings ?? []).toEqual([]);
    const s = scoreFromTune(tune);
    expect(s.notes.length).toBeGreaterThan(3);
    expect(s.totalBeats % s.beatsPerBar).toBe(0); // whole bars only
    expect(analyze(s, perform(s)).clean).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import fixture from './fixtures/p125-session.json';
import { eventsToNotes, noteName, pedalSpans, soundingNotes, withPedal } from './messages';
import { TakePlayer, type PlayerClock } from './player';
import { TakeSegmenter, type RawTake } from './segmenter';
import { toMidiFile } from './smf';
import type { TimedEvent } from './types';

const real = fixture.events as TimedEvent[];

describe('noteName', () => {
  it('names middle C and neighbours', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(52)).toBe('E3');
    expect(noteName(21)).toBe('A0');
    expect(noteName(108)).toBe('C8');
  });
});

describe('eventsToNotes (real P-125 data)', () => {
  const notes = eventsToNotes(real);

  it('pairs every note-on with its note-off', () => {
    expect(notes).toHaveLength(real.filter((e) => e.data[0] === 0x90).length);
    expect(notes.every((n) => n.end > n.start)).toBe(true);
  });

  it('keeps velocity, including the very soft first note', () => {
    expect(notes[0]).toMatchObject({ pitch: 52, velocity: 1 });
  });

  it('finds the C-E-G chord with onsets within 40 ms', () => {
    const chord = notes.filter((n) => [60, 64, 67].includes(n.pitch));
    expect(chord).toHaveLength(3);
    const starts = chord.map((n) => n.start);
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(40);
  });

  it('matches repeated notes first-in-first-out and closes held notes at the end', () => {
    const notes = eventsToNotes(
      [
        { t: 0, data: [0x90, 60, 50] },
        { t: 10, data: [0x90, 60, 60] },
        { t: 20, data: [0x80, 60, 64] },
        { t: 30, data: [0x90, 62, 0] }, // velocity-0 note-on is a note-off (nothing open: ignored)
      ],
      100,
    );
    expect(notes).toEqual([
      { pitch: 60, start: 0, end: 20, velocity: 50 },
      { pitch: 60, start: 10, end: 100, velocity: 60 },
    ]);
  });
});

describe('pedalSpans', () => {
  it('finds pedal-down spans and closes an open one at the end', () => {
    const spans = pedalSpans(
      [
        { t: 0, data: [0xb0, 64, 127] },
        { t: 500, data: [0xb0, 64, 0] },
        { t: 800, data: [0xb0, 64, 100] },
      ],
      1000,
    );
    expect(spans).toEqual([
      { start: 0, end: 500 },
      { start: 800, end: 1000 },
    ]);
  });
});

describe('withPedal', () => {
  it('lets a note released under the pedal ring until the pedal comes up', () => {
    const notes = [
      { pitch: 60, start: 0, end: 300, velocity: 60 },
      { pitch: 62, start: 400, end: 2500, velocity: 60 },
    ];
    const out = withPedal(notes, [{ start: 200, end: 2000 }]);
    expect(out[0].end).toBe(2000); // released at 300 with the pedal down
    expect(out[1].end).toBe(2500); // released after the pedal came up
  });

  it('holds only the notes already down when the middle pedal is pressed (as recorded on the P-125)', () => {
    // A held C, the middle pedal pressed, the C let go, then short D and E: only the C rings on.
    const events = [
      { t: 0, data: [0x90, 60, 43] },
      { t: 179, data: [0xb0, 66, 127] },
      { t: 577, data: [0x80, 60, 64] },
      { t: 1119, data: [0x90, 62, 48] },
      { t: 1276, data: [0x80, 62, 64] },
      { t: 2093, data: [0x90, 64, 59] },
      { t: 2232, data: [0x80, 64, 64] },
      { t: 3869, data: [0xb0, 66, 0] },
    ];
    const notes = soundingNotes(events, 4000);
    expect(notes.map((n) => [n.pitch, n.end])).toEqual([
      [60, 3869],
      [62, 1276],
      [64, 2232],
    ]);
  });

  it('reads the half-pedal sweep of the right pedal as down from half-way', () => {
    const sweep = [10, 38, 70, 127].map((v, i) => ({ t: 1200 + 30 * i, data: [0xb0, 64, v] }));
    const up = [74, 67, 59, 39, 0].map((v, i) => ({ t: 3330 + 30 * i, data: [0xb0, 64, v] }));
    expect(pedalSpans([...sweep, ...up], 5000)).toEqual([{ start: 1260, end: 3390 }]);
  });
});

describe('TakeSegmenter', () => {
  it('can wait longer before the expected number of notes has been played', () => {
    const takes: RawTake[] = [];
    const seg = new TakeSegmenter((t) => takes.push(t), { idleMs: (n) => (n >= 3 ? 1000 : 5000) });
    const tap = (pitch: number, t: number) => {
      seg.push([0x90, pitch, 60], t);
      seg.push([0x80, pitch, 64], t + 100);
    };
    tap(60, 0);
    tap(62, 500);
    seg.tick(3000); // a 2.4 s pause after two notes: still the same attempt
    expect(takes).toHaveLength(0);
    tap(64, 3200);
    seg.tick(4000);
    expect(takes).toHaveLength(0);
    seg.tick(4400); // three notes in, 1.1 s of quiet ends it
    expect(takes).toHaveLength(1);
    expect(takes[0].noteCount).toBe(3);
  });

  function run(feed: (s: TakeSegmenter) => void, idleMs = 5000) {
    const takes: RawTake[] = [];
    const s = new TakeSegmenter((t) => takes.push(t), { idleMs });
    feed(s);
    return { takes, s };
  }

  it('turns the real session into one take starting at t=0', () => {
    const { takes, s } = run((s) => {
      for (const e of real) s.push(e.data, 1000 + e.t);
      s.tick(1000 + 7000 + 4999);
      expect(s.recording).toBe(true);
      s.tick(1000 + 7000 + 5000);
    });
    expect(s.recording).toBe(false);
    expect(takes).toHaveLength(1);
    expect(takes[0].startTime).toBe(1000);
    expect(takes[0].events[0].t).toBe(0);
    expect(takes[0].noteCount).toBe(19);
    expect(takes[0].durationMs).toBe(7000);
  });

  it('splits on silence and ignores active sensing', () => {
    const { takes } = run((s) => {
      s.push([0x90, 60, 70], 0);
      s.push([0xfe], 100);
      s.push([0x80, 60, 64], 200);
      s.tick(5200);
      s.push([0x90, 62, 70], 9000);
      s.push([0x80, 62, 64], 9100);
      s.tick(14100);
    });
    expect(takes.map((t) => t.noteCount)).toEqual([1, 1]);
    expect(takes[1].startTime).toBe(9000);
    expect(takes.flatMap((t) => t.events).some((e) => e.data[0] === 0xfe)).toBe(false);
  });

  it('does not end a take while a key or the pedal is held', () => {
    const { takes, s } = run((s) => {
      s.push([0xb0, 64, 127], 0); // pedal down before playing
      s.push([0x90, 60, 70], 100);
      s.push([0x80, 60, 64], 200);
      s.tick(10_000);
    });
    expect(s.recording).toBe(true);
    s.push([0xb0, 64, 0], 10_000);
    s.tick(15_000);
    expect(takes).toHaveLength(1);
    // pedal state at the start is carried into the take
    expect(takes[0].events[0]).toEqual({ t: 0, data: [0xb0, 64, 127] });
  });

  it('closes a take with a stuck note and releases it', () => {
    const { takes } = run((s) => {
      s.push([0x90, 60, 70], 0);
      s.tick(60_000);
    });
    expect(takes).toHaveLength(1);
    expect(takes[0].events.at(-1)?.data).toEqual([0x80, 60, 64]);
  });
});

describe('toMidiFile', () => {
  it('writes a valid header and encodes delta times', () => {
    const bytes = toMidiFile([
      { t: 0, data: [0x90, 60, 100] },
      { t: 500, data: [0x80, 60, 64] },
    ]);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    expect(String.fromCharCode(...bytes.slice(14, 18))).toBe('MTrk');
    const track = Array.from(bytes.slice(22));
    // tempo meta, then note-on at delta 0, then note-off at 480 ticks (0x83 0x60)
    expect(track.slice(7, 11)).toEqual([0x00, 0x90, 60, 100]);
    expect(track.slice(11, 16)).toEqual([0x83, 0x60, 0x80, 60, 64]);
    expect(track.slice(-4)).toEqual([0x00, 0xff, 0x2f, 0x00]);
  });
});

describe('TakePlayer', () => {
  function fakeClock() {
    let now = 0;
    let fn: (() => void) | null = null;
    const clock: PlayerClock = {
      now: () => now,
      setInterval: (f) => ((fn = f), 1),
      clearInterval: () => (fn = null),
    };
    return {
      clock,
      advance(ms: number) {
        for (let i = 0; i < ms; i += 25) {
          now += 25;
          fn?.();
        }
      },
    };
  }

  it('schedules events at start + t, a look-ahead window early', () => {
    const sent: [number[], number][] = [];
    const c = fakeClock();
    const p = new TakePlayer((d, ts) => sent.push([d, ts]), c.clock);
    p.play([{ t: 0, data: [0x90, 60, 80] }, { t: 1000, data: [0x80, 60, 64] }], 1000);
    expect(sent).toEqual([[[0x90, 60, 80], 50]]);
    c.advance(900);
    expect(sent.at(-1)).toEqual([[0x80, 60, 64], 1050]);
  });

  it('stopping releases sounding notes after already-scheduled events', () => {
    const sent: [number[], number][] = [];
    const c = fakeClock();
    const p = new TakePlayer((d, ts) => sent.push([d, ts]), c.clock);
    const onEnd = vi.fn();
    p.play([{ t: 0, data: [0x90, 60, 80] }, { t: 5000, data: [0x80, 60, 64] }], 5000, onEnd);
    c.advance(100);
    p.stop();
    expect(onEnd).toHaveBeenCalledOnce();
    expect(p.playing).toBe(false);
    const release = sent.find(([d]) => d[0] === 0x80 && d[1] === 60);
    expect(release?.[1]).toBeGreaterThanOrEqual(100 + 150);
  });

  it('ends by itself after the last event', () => {
    const c = fakeClock();
    const onEnd = vi.fn();
    const p = new TakePlayer(() => {}, c.clock);
    p.play([{ t: 0, data: [0x90, 60, 80] }, { t: 200, data: [0x80, 60, 64] }], 200, onEnd);
    c.advance(500);
    expect(onEnd).toHaveBeenCalledOnce();
  });
});

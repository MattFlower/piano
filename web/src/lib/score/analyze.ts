import { noteName } from '../midi/messages';
import type { Note } from '../midi/types';
import type { ExpectedNote, Score } from './score';

export type Timing = 'ok' | 'early' | 'late';

export type Outcome =
  | { kind: 'correct'; expected: ExpectedNote; played: Note; offsetMs: number; timing: Timing; short: boolean }
  | { kind: 'wrong'; expected: ExpectedNote; played: Note }
  | { kind: 'missed'; expected: ExpectedNote }
  | { kind: 'extra'; played: Note };

export interface Hesitation {
  /** The note that came late because of the pause. */
  before: ExpectedNote;
  /** Extra time taken, in beats. */
  extraBeats: number;
}

export interface Analysis {
  outcomes: Outcome[];
  /** Outcome for each expected note, by `ExpectedNote.id`. */
  byExpected: Map<number, Outcome>;
  total: number;
  correct: number;
  wrong: number;
  missed: number;
  extra: number;
  /** The player's own tempo, from the notes they struck in place of written ones. Null if too few to tell. */
  tempoBpm: number | null;
  /** Typical distance from a steady pulse, as a fraction of a beat (0.05 = 5%). */
  unevenness: number | null;
  hesitations: Hesitation[];
  /** Right notes, nothing extra, no hesitations, every note in time and held long enough. */
  clean: boolean;
  /** One thing to work on, phrased around the sound. */
  tip: string;
}

/** Notes starting within this window are treated as one chord when ordering. */
const CHORD_WINDOW_MS = 40;

/** Notes written this long or longer (in beats) are checked for being held. */
const HELD_BEATS = 2;
/** A held note is cut short when it sounds for less than this share of its written length. */
const HELD_SHARE = 0.5;

/** A note is early or late when it is further than this from the player's own steady pulse. */
function timingTolerance(beatMs: number): number {
  return Math.max(70, 0.18 * beatMs);
}

export function analyze(score: Score, playedNotes: Note[]): Analysis {
  const expected = score.notes;
  const outcomes = match(expected, playedNotes);

  // Rhythm doesn't depend on pitch: timing comes from every struck note that was paired
  // with a written one, right or wrong, one point per chord (its earliest note).
  type Paired = Extract<Outcome, { kind: 'correct' | 'wrong' }>;
  const firstOfChord = new Map<number, Paired>();
  for (const o of outcomes) {
    if (o.kind !== 'correct' && o.kind !== 'wrong') continue;
    const prev = firstOfChord.get(o.expected.beat);
    if (!prev || o.played.start < prev.played.start) firstOfChord.set(o.expected.beat, o);
  }
  const points = [...firstOfChord.values()].sort((a, b) => a.expected.beat - b.expected.beat);
  let tempoBpm: number | null = null;
  let unevenness: number | null = null;
  const hesitations: Hesitation[] = [];

  // The player's beat: the median of their consecutive note-to-note spacings, scaled
  // to one beat. A pause or a rushed note only disturbs one or two spacings.
  const beatMs = points.length >= 3 ? median(points.slice(1).map((b, i) => (b.played.start - points[i].played.start) / (b.expected.beat - points[i].expected.beat))) : 0;

  if (beatMs > 0) {
    tempoBpm = Math.round(60000 / beatMs);

    // Pauses: a spacing much longer than written. Each pause shifts everything after
    // it later; take that shift out before judging the timing of later notes.
    const shiftAt = new Map<number, number>([[points[0].expected.beat, 0]]);
    let shift = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const writtenMs = (b.expected.beat - a.expected.beat) * beatMs;
      const actualMs = b.played.start - a.played.start;
      if (actualMs - writtenMs > Math.max(250, 0.6 * beatMs) && actualMs > 1.6 * writtenMs) {
        shift += actualMs - writtenMs;
        hesitations.push({ before: b.expected, extraBeats: Math.round(((actualMs - writtenMs) / beatMs) * 10) / 10 });
      }
      shiftAt.set(b.expected.beat, shift);
    }

    const adjusted = (o: Paired) => o.played.start - (shiftAt.get(o.expected.beat) ?? 0);
    const intercept = median(points.map((p) => adjusted(p) - beatMs * p.expected.beat));
    const residual = (o: Paired) => adjusted(o) - (intercept + beatMs * o.expected.beat);

    const tol = timingTolerance(beatMs);
    for (const o of outcomes) {
      if (o.kind !== 'correct') continue;
      o.offsetMs = Math.round(residual(o));
      o.timing = o.offsetMs < -tol ? 'early' : o.offsetMs > tol ? 'late' : 'ok';
    }
    unevenness = Math.round(median(points.map((p) => Math.abs(residual(p)) / beatMs)) * 1000) / 1000;
  }

  // Long notes should ring: a half note or longer that sounds for under half its length was cut short.
  // (Played notes arrive with the sustain pedal already applied to their ends.)
  const lengthBeatMs = beatMs > 0 ? beatMs : 60000 / score.bpm;
  for (const o of outcomes) {
    if (o.kind === 'correct' && o.expected.beats >= HELD_BEATS) {
      o.short = o.played.end - o.played.start < HELD_SHARE * o.expected.beats * lengthBeatMs;
    }
  }

  const count = (k: Outcome['kind']) => outcomes.filter((o) => o.kind === k).length;
  const byExpected = new Map<number, Outcome>();
  for (const o of outcomes) if (o.kind !== 'extra') byExpected.set(o.expected.id, o);

  const result = {
    outcomes,
    byExpected,
    total: expected.length,
    correct: count('correct'),
    wrong: count('wrong'),
    missed: count('missed'),
    extra: count('extra'),
    tempoBpm,
    unevenness,
    hesitations,
    clean: false,
    tip: '',
  };
  // Notes written one after another but struck together leave no rhythm to judge.
  const rhythmHeard = beatMs > 0 || new Set(expected.map((e) => e.beat)).size < 3;
  result.clean =
    rhythmHeard &&
    result.correct === result.total &&
    result.extra === 0 &&
    hesitations.length === 0 &&
    outcomes.every((o) => o.kind !== 'correct' || (o.timing === 'ok' && !o.short));
  result.tip = chooseTip(result, score);
  return result;
}

/**
 * Pair played notes with written ones. When the player struck as many notes or
 * chords as are written, they are compared slot by slot, so a hand in the wrong
 * place shows every note as wrong rather than lining up the few pitches that
 * happen to agree. Otherwise (a skipped or stray note) the sequences are aligned.
 */
function match(expected: ExpectedNote[], playedNotes: Note[]): Outcome[] {
  const writtenGroups = groupBy(expected, (a, b) => a.beat === b.beat);
  const playedGroups = groupBy(
    [...playedNotes].sort((a, b) => a.start - b.start),
    (first, n) => n.start - first.start <= CHORD_WINDOW_MS,
  ).map((g) => g.sort((a, b) => a.pitch - b.pitch));

  if (writtenGroups.length === playedGroups.length) return writtenGroups.flatMap((w, i) => matchChord(w, playedGroups[i]));
  const played = playedGroups.flat();
  const plain = align(expected, played);
  return shiftedHand(expected, played, plain) ?? plain;
}

/**
 * A hand in the wrong place, when the note count also differs (it stopped early,
 * or a stray key crept in). Plain alignment would line up the few pitches that
 * happen to agree. Instead, try the playing moved back by each number of white
 * keys; if one shift explains far more of it, the hand was off by that much, and
 * every note it played is shown as wrong.
 */
function shiftedHand(expected: ExpectedNote[], played: Note[], plain: Outcome[]): Outcome[] | null {
  const right = (os: Outcome[]) => os.filter((o) => o.kind === 'correct').length;
  let best: { outcomes: Outcome[]; original: Map<Note, Note>; right: number } | null = null;
  for (let size = 1; size <= 14; size++) {
    for (const k of [size, -size]) {
      const original = new Map<Note, Note>();
      const moved = played.map((p) => {
        const key = whiteKey(p.pitch);
        const m = { ...p, pitch: key === null ? -1 : whiteKeyPitch(key - k) };
        original.set(m, p);
        return m;
      });
      const outcomes = align(expected, moved);
      // On a tie, prefer the reading where the first note played is the first note written:
      // playing is what starts an attempt.
      const r = right(outcomes) + (outcomes[0]?.kind === 'correct' && outcomes[0].expected.id === 0 ? 0.5 : 0);
      if (!best || r > best.right) best = { outcomes, original, right: r };
    }
  }
  if (!best) return null;
  const found = right(best.outcomes);
  if (found < 3 || found < right(plain) + 2 || found < 0.6 * expected.length) return null;
  const { outcomes, original } = best;
  const real = (n: Note) => original.get(n)!;
  return outcomes.map((o): Outcome => {
    if (o.kind === 'correct' || o.kind === 'wrong') return { kind: 'wrong', expected: o.expected, played: real(o.played) };
    if (o.kind === 'extra') return { kind: 'extra', played: real(o.played) };
    return o;
  });
}

/** Consecutive runs of items that belong with the first item of the run. */
function groupBy<T>(items: T[], belongs: (first: T, item: T) => boolean): T[][] {
  const groups: T[][] = [];
  for (const item of items) {
    const g = groups.at(-1);
    if (g && belongs(g[0], item)) g.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** One written chord (or single note) against what was struck at the same moment. */
function matchChord(written: ExpectedNote[], played: Note[]): Outcome[] {
  const unused = [...played];
  const left: ExpectedNote[] = [];
  const out: Outcome[] = [];
  for (const e of written) {
    const k = unused.findIndex((p) => p.pitch === e.pitch);
    if (k >= 0) out.push({ kind: 'correct', expected: e, played: unused.splice(k, 1)[0], offsetMs: 0, timing: 'ok', short: false });
    else left.push(e);
  }
  // The leftovers pair up low to high as wrong notes; any remainder is missed or extra.
  left.forEach((e, i) => out.push(i < unused.length ? { kind: 'wrong', expected: e, played: unused[i] } : { kind: 'missed', expected: e }));
  for (const p of unused.slice(left.length)) out.push({ kind: 'extra', played: p });
  return out.sort((a, b) => (a.kind === 'extra' ? 1 : b.kind === 'extra' ? -1 : a.expected.id - b.expected.id));
}

/**
 * Rough beat positions for the played notes, at the player's typical note spacing,
 * for each of a few guesses at which written beat the first played note fell on.
 */
function timeMaps(expected: ExpectedNote[], played: Note[]): number[][] {
  const beats = [...new Set(expected.map((e) => e.beat))];
  const writtenGaps = beats.slice(1).map((b, i) => b - beats[i]);
  const playedGaps = played.slice(1).map((p, i) => p.start - played[i].start).filter((d) => d > CHORD_WINDOW_MS);
  if (!writtenGaps.length || !playedGaps.length) return [];
  const beatMs = median(playedGaps) / median(writtenGaps);
  return beats.slice(0, 3).map((anchor) => played.map((p) => anchor + (p.start - played[0].start) / beatMs));
}

/**
 * Global sequence alignment (Needleman–Wunsch) of expected against played notes.
 * Matching pitches cost nothing, a wrong note costs a little less than a miss
 * plus an extra, and nearby wrong notes are preferred over distant ones.
 *
 * Among alignments that are equally good by pitch, such as which of several
 * repeated notes was skipped, timing decides: each played note should sit near
 * its written beat. The first played note is tried on each of the first few
 * written beats, since the first written note may be the one skipped; on a tie
 * the earliest wins.
 */
function align(expected: ExpectedNote[], played: Note[]): Outcome[] {
  const maps = timeMaps(expected, played);
  if (!maps.length) return alignWith(expected, played, null).outcomes;
  let best = alignWith(expected, played, maps[0]);
  for (const map of maps.slice(1)) {
    const next = alignWith(expected, played, map);
    if (next.cost < best.cost) best = next;
  }
  return best.outcomes;
}

function alignWith(expected: ExpectedNote[], played: Note[], beatOf: number[] | null): { cost: number; outcomes: Outcome[] } {
  const n = expected.length;
  const m = played.length;
  const GAP = 1;
  // Far too small to outweigh any pitch cost (whose steps are 0.01), even summed over a long piece.
  const TIMING_TIEBREAK = 1e-5;
  const sub = (i: number, j: number) => {
    const e = expected[i];
    const p = played[j];
    const pitchCost = e.pitch === p.pitch ? 0 : 1.5 + Math.min(Math.abs(e.pitch - p.pitch), 12) / 100;
    return pitchCost + (beatOf ? TIMING_TIEBREAK * Math.min(Math.abs(beatOf[j] - e.beat), 10) : 0);
  };

  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) cost[i][0] = i * GAP;
  for (let j = 1; j <= m; j++) cost[0][j] = j * GAP;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cost[i][j] = Math.min(cost[i - 1][j - 1] + sub(i - 1, j - 1), cost[i - 1][j] + GAP, cost[i][j - 1] + GAP);
    }
  }

  const out: Outcome[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + sub(i - 1, j - 1)) {
      const e = expected[i - 1];
      const p = played[j - 1];
      out.push(e.pitch === p.pitch ? { kind: 'correct', expected: e, played: p, offsetMs: 0, timing: 'ok', short: false } : { kind: 'wrong', expected: e, played: p });
      i--;
      j--;
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + GAP) {
      out.push({ kind: 'missed', expected: expected[i - 1] });
      i--;
    } else {
      out.push({ kind: 'extra', played: played[j - 1] });
      j--;
    }
  }
  return { cost: cost[n][m], outcomes: out.reverse() };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

type TipInput = Omit<Analysis, 'tip'>;

/** Where a pause happened: "the move from bar 1 into bar 2" when it fell on a barline, otherwise "bar 2". */
export function pauseWhere(h: Hesitation, score: Score): string {
  const bar = h.before.bar;
  return h.before.beat % score.beatsPerBar < 1e-6 && bar > 1 ? `the move from bar ${bar - 1} into bar ${bar}` : `bar ${bar}`;
}

/** One focused suggestion. Order: wrong/missed notes, pauses, uneven timing, extra notes, then encouragement. */
export function chooseTip(a: TipInput, score: Score): string {
  const shift = handShift(a.outcomes);
  if (shift) return shift;
  const firstProblem = a.outcomes.find(
    (o): o is Extract<Outcome, { kind: 'wrong' | 'missed' }> => o.kind === 'wrong' || o.kind === 'missed',
  );
  if (firstProblem) {
    const bar = firstProblem.expected.bar;
    const what =
      firstProblem.kind === 'wrong'
        ? `${noteName(firstProblem.expected.pitch)} was written and you played ${noteName(firstProblem.played.pitch)}`
        : `${noteName(firstProblem.expected.pitch)} was missed`;
    return `Bar ${bar}: ${what}. Play bar ${bar} slowly until it's right three times in a row, then the whole piece.`;
  }
  if (a.tempoBpm === null && a.correct === a.total && new Set(score.notes.map((n) => n.beat)).size >= 3) {
    return 'All the right notes, but struck together instead of one after another. Play them in rhythm, one at a time.';
  }
  if (a.hesitations.length) {
    return `There was a pause in ${pauseWhere(a.hesitations[0], score)}. Practice just that spot slowly, so the notes flow without stopping.`;
  }
  const offBeat = a.outcomes.filter((o) => o.kind === 'correct' && o.timing !== 'ok');
  if (offBeat.length) {
    const early = offBeat.filter((o) => o.kind === 'correct' && o.timing === 'early').length;
    const bar = (offBeat[0] as Extract<Outcome, { kind: 'correct' }>).expected.bar;
    return early >= offBeat.length / 2
      ? `Some notes came early (rushing), starting in bar ${bar}. Count aloud and let each note take its full time.`
      : `Some notes came late, starting in bar ${bar}. Count aloud and keep the beat going even when the next note is tricky.`;
  }
  const short = a.outcomes.find((o): o is Extract<Outcome, { kind: 'correct' }> => o.kind === 'correct' && o.short);
  if (short) {
    const beats = short.expected.beats;
    const last = short.expected.id === a.total - 1;
    return `Bar ${short.expected.bar}: the ${noteName(short.expected.pitch)} was cut short. Hold it for all ${beats} beats${last ? ' and let it ring to the end' : ', until the next note'}.`;
  }
  if (a.extra > 0) return 'All the right notes, plus a few extra. Slow down a little so every note is deliberate.';
  if (a.tempoBpm && a.tempoBpm < score.bpm * 0.8) return `Clean! You played at ${a.tempoBpm} bpm. When it feels easy, nudge it toward ${score.bpm}.`;
  return 'Clean and steady. Next time, try it with your eyes off the music.';
}

/** Position of a white key counted in white keys from C-1, or null for a black key. */
function whiteKey(pitch: number): number | null {
  const step = [0, null, 1, null, 2, 3, null, 4, null, 5, null, 6][pitch % 12];
  return step === null ? null : Math.floor(pitch / 12) * 7 + step;
}

/** The pitch of a white key counted as in `whiteKey`. */
function whiteKeyPitch(key: number): number {
  return Math.floor(key / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][((key % 7) + 7) % 7];
}

/**
 * When every note is wrong by the same distance, the hand started in the wrong place.
 * Saying so beats listing each note.
 */
function handShift(outcomes: Outcome[]): string | null {
  const wrong = outcomes.filter((o): o is Extract<Outcome, { kind: 'wrong' }> => o.kind === 'wrong');
  if (wrong.length < 3 || outcomes.some((o) => o.kind === 'correct')) return null;

  const whiteSteps = wrong.map((o) => {
    const [e, p] = [whiteKey(o.expected.pitch), whiteKey(o.played.pitch)];
    return e === null || p === null ? null : p - e;
  });
  const semitones = wrong.map((o) => o.played.pitch - o.expected.pitch);
  const same = (xs: (number | null)[]) => xs[0] !== null && xs[0] !== 0 && xs.every((x) => x === xs[0]);

  let distance: string;
  let up: boolean;
  if (same(semitones) && Math.abs(semitones[0]) % 12 === 0) {
    const octaves = Math.abs(semitones[0]) / 12;
    distance = octaves === 1 ? 'an octave' : `${octaves} octaves`;
    up = semitones[0] > 0;
  } else if (same(whiteSteps)) {
    const n = Math.abs(whiteSteps[0]!);
    distance = n === 1 ? 'one white key' : `${n} white keys`;
    up = whiteSteps[0]! > 0;
  } else if (same(semitones)) {
    const n = Math.abs(semitones[0]);
    distance = n === 1 ? 'one key' : `${n} keys`;
    up = semitones[0] > 0;
  } else return null;

  const first = wrong[0];
  const where =
    first.expected.id === 0
      ? `you started on ${noteName(first.played.pitch)}, and the music starts on ${noteName(first.expected.pitch)}`
      : `you played ${noteName(first.played.pitch)} where ${noteName(first.expected.pitch)} is written`;
  return `Your hand was ${distance} too ${up ? 'high' : 'low'}: ${where}. Find the first note before you begin, then play it again.`;
}

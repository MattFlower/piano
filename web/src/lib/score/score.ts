import type { TuneObject } from 'abcjs';

/** One note the player is expected to play (a chord is several of these at the same start). */
export interface ExpectedNote {
  /** Index in `Score.notes`. */
  id: number;
  pitch: number;
  /** Start and length in beats, from the start of the piece. */
  beat: number;
  beats: number;
  /** 0 = top staff (right hand), 1 = bottom staff (left hand). */
  staff: number;
  /** Bar number, starting at 1. */
  bar: number;
  /** The abcjs element this note belongs to, so feedback can be drawn on the score. */
  element: unknown;
}

export interface Score {
  notes: ExpectedNote[];
  /** Target tempo in beats per minute. */
  bpm: number;
  /** Length of one beat as a fraction of a whole note (1/4 = quarter note beat). */
  beatUnit: number;
  /** Beats per bar. */
  beatsPerBar: number;
  totalBeats: number;
}

interface AbcElement {
  el_type: string;
  rest?: unknown;
  midiPitches?: { pitch: number; start: number; duration: number }[];
}

interface TuneShape {
  lines: { staff?: { voices: AbcElement[][] }[] }[];
  metaText: { tempo?: { bpm?: number; duration?: number[] } };
  getMeter?: () => { type: string; value?: { num: string; den: string }[] };
  setUpAudio: (options: object) => unknown;
}

/**
 * Expected notes from a parsed or rendered abcjs tune. abcjs computes the exact
 * pitch and timing of every note (including ties, chords and triplets) when it
 * sets up audio, so we use that rather than interpreting ABC ourselves.
 */
export function scoreFromTune(tuneObject: TuneObject, defaultBpm = 72): Score {
  const tune = tuneObject as unknown as TuneShape;
  tune.setUpAudio({}); // fills in midiPitches on each note element

  const tempo = tune.metaText.tempo;
  const beatUnit = tempo?.duration?.[0] ?? 0.25;
  const bpm = tempo?.bpm ?? defaultBpm;
  const meter = tune.getMeter?.();
  const beatsPerBar = meter?.value?.[0] ? (Number(meter.value[0].num) / Number(meter.value[0].den)) / beatUnit : 4;

  const notes: ExpectedNote[] = [];
  let totalBeats = 0;
  tune.lines.forEach((line) =>
    line.staff?.forEach((staff, staffIndex) =>
      staff.voices.forEach((voice) => {
        for (const el of voice) {
          if (el.el_type !== 'note' || el.rest || !el.midiPitches) continue;
          for (const p of el.midiPitches) {
            const beat = round(p.start / beatUnit);
            const beats = round(p.duration / beatUnit);
            totalBeats = Math.max(totalBeats, beat + beats);
            notes.push({ id: 0, pitch: p.pitch, beat, beats, staff: staffIndex, bar: Math.floor(beat / beatsPerBar + 1e-6) + 1, element: el });
          }
        }
      }),
    ),
  );

  // abcjs can repeat a tied note's pitch on the continuation; keep only note starts.
  const unique = notes.filter((n, i) => notes.findIndex((m) => m.pitch === n.pitch && Math.abs(m.beat - n.beat) < 1e-6) === i);
  unique.sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
  unique.forEach((n, i) => (n.id = i));
  return { notes: unique, bpm, beatUnit, beatsPerBar, totalBeats };
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

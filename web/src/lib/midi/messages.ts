import type { Note, PedalSpan, TimedEvent } from './types';

export const SUSTAIN = 64;
/** The middle pedal: holds only the notes whose keys are down when it is pressed. */
export const SOSTENUTO = 66;
export const ACTIVE_SENSING = 0xfe;

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** 60 → "C4" (middle C). */
export function noteName(pitch: number): string {
  return `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}

export function isBlackKey(pitch: number): boolean {
  return [1, 3, 6, 8, 10].includes(pitch % 12);
}

export type Parsed =
  | { kind: 'noteOn'; pitch: number; velocity: number }
  | { kind: 'noteOff'; pitch: number }
  | { kind: 'cc'; controller: number; value: number }
  | { kind: 'other' };

export function parse(data: ArrayLike<number>): Parsed {
  const type = data[0] & 0xf0;
  if (type === 0x90 && data[2] > 0) return { kind: 'noteOn', pitch: data[1], velocity: data[2] };
  if (type === 0x80 || type === 0x90) return { kind: 'noteOff', pitch: data[1] };
  if (type === 0xb0) return { kind: 'cc', controller: data[1], value: data[2] };
  return { kind: 'other' };
}

/**
 * Pair note-ons with note-offs. A repeated note-on before its note-off is
 * matched first-in-first-out. Notes still held at the end close at `endTime`.
 */
export function eventsToNotes(events: TimedEvent[], endTime?: number): Note[] {
  const open = new Map<number, { start: number; velocity: number }[]>();
  const notes: Note[] = [];
  let last = 0;
  for (const e of events) {
    last = Math.max(last, e.t);
    const m = parse(e.data);
    if (m.kind === 'noteOn') {
      const list = open.get(m.pitch) ?? [];
      list.push({ start: e.t, velocity: m.velocity });
      open.set(m.pitch, list);
    } else if (m.kind === 'noteOff') {
      const started = open.get(m.pitch)?.shift();
      if (started) notes.push({ pitch: m.pitch, start: started.start, end: e.t, velocity: started.velocity });
    }
  }
  const end = endTime ?? last;
  for (const [pitch, list] of open) {
    for (const s of list) notes.push({ pitch, start: s.start, end: Math.max(end, s.start), velocity: s.velocity });
  }
  return notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

/**
 * How long notes actually sounded. A note whose key is down when the sostenuto (middle)
 * pedal goes down rings until that pedal comes up. A key released with the sustain
 * pedal down rings on until the sustain pedal comes up.
 */
export function withPedal(notes: Note[], sustain: PedalSpan[], sostenuto: PedalSpan[] = []): Note[] {
  return notes.map((n) => {
    let end = n.end;
    const caught = sostenuto.find((p) => n.start <= p.start && p.start < end);
    if (caught) end = Math.max(end, caught.end);
    const span = sustain.find((p) => p.start <= end && end < p.end);
    if (span) end = span.end;
    return end === n.end ? n : { ...n, end };
  });
}

/** Spans where the sustain pedal (CC64), or another pedal, was at or above half-way. */
export function pedalSpans(events: TimedEvent[], endTime?: number, controller = SUSTAIN): PedalSpan[] {
  const spans: PedalSpan[] = [];
  let downAt: number | null = null;
  let last = 0;
  for (const e of events) {
    last = Math.max(last, e.t);
    const m = parse(e.data);
    if (m.kind !== 'cc' || m.controller !== controller) continue;
    if (m.value >= 64 && downAt === null) downAt = e.t;
    else if (m.value < 64 && downAt !== null) {
      spans.push({ start: downAt, end: e.t });
      downAt = null;
    }
  }
  if (downAt !== null) spans.push({ start: downAt, end: endTime ?? last });
  return spans;
}

/** Notes as they sounded in a take, with both the sustain and the sostenuto pedal applied. */
export function soundingNotes(events: TimedEvent[], endTime: number): Note[] {
  return withPedal(eventsToNotes(events, endTime), pedalSpans(events, endTime), pedalSpans(events, endTime, SOSTENUTO));
}

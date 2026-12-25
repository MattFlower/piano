import type { TimedEvent } from './types';

const PPQ = 480;
const US_PER_QUARTER = 500_000; // 120 bpm, so 1 quarter = 500 ms
const TICKS_PER_MS = PPQ / (US_PER_QUARTER / 1000);

function vlq(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7) > 0) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

/** Encode a take as a format-0 Standard MIDI File, for opening in GarageBand, MuseScore, etc. */
export function toMidiFile(events: TimedEvent[]): Uint8Array {
  const track: number[] = [0x00, 0xff, 0x51, 0x03, (US_PER_QUARTER >> 16) & 0xff, (US_PER_QUARTER >> 8) & 0xff, US_PER_QUARTER & 0xff];
  let lastTick = 0;
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    if (e.data[0] >= 0xf0) continue;
    const tick = Math.round(e.t * TICKS_PER_MS);
    track.push(...vlq(tick - lastTick), ...e.data);
    lastTick = tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00);

  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 0xff, PPQ & 0xff];
  const len = track.length;
  const trackHeader = [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff];
  return new Uint8Array([...header, ...trackHeader, ...track]);
}

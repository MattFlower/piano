import { parse, SUSTAIN } from './messages';
import type { TimedEvent } from './types';

export interface RawTake {
  /** Start time on the input clock (performance.now() in the browser). */
  startTime: number;
  events: TimedEvent[];
  noteCount: number;
  durationMs: number;
}

export interface SegmenterOptions {
  /** Silence (no keys or pedal held) that ends a take; may depend on how many notes the take has. */
  idleMs: number | ((noteCount: number) => number);
  /** Close a take anyway after this long with no events at all (e.g. a lost note-off). */
  stuckMs: number;
}

const DEFAULTS: SegmenterOptions = { idleMs: 5000, stuckMs: 60000 };

/**
 * Splits a continuous MIDI stream into takes. A take starts at the first
 * note-on and ends once nothing is held and nothing has happened for `idleMs`.
 * Framework-free: feed it with `push`, and call `tick` regularly.
 */
export class TakeSegmenter {
  private opts: SegmenterOptions;
  private held = new Set<number>();
  private sustain = 0;
  private current: { startTime: number; events: TimedEvent[]; noteCount: number } | null = null;
  private lastEventTime = 0;
  private lastActivity = 0;

  constructor(
    private onTake: (take: RawTake) => void,
    opts: Partial<SegmenterOptions> = {},
  ) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  get recording(): boolean {
    return this.current !== null;
  }

  get noteCount(): number {
    return this.current?.noteCount ?? 0;
  }

  /** Milliseconds since the current take started, or 0. */
  elapsed(now: number): number {
    return this.current ? now - this.current.startTime : 0;
  }

  push(data: ArrayLike<number>, time: number): void {
    if (data[0] >= 0xf0) return; // system messages: sysex, clock, active sensing
    const m = parse(data);
    if (m.kind === 'other') return;

    if (m.kind === 'noteOn') this.held.add(m.pitch);
    else if (m.kind === 'noteOff') this.held.delete(m.pitch);
    else if (m.controller === SUSTAIN) this.sustain = m.value;

    if (!this.current) {
      if (m.kind !== 'noteOn') return; // pedal or note-off before playing starts: track state only
      this.current = { startTime: time, events: [], noteCount: 0 };
      if (this.sustain >= 64) this.current.events.push({ t: 0, data: [0xb0, SUSTAIN, this.sustain] });
    }

    this.current.events.push({ t: Math.max(0, time - this.current.startTime), data: Array.from(data) });
    if (m.kind === 'noteOn') this.current.noteCount++;
    this.lastEventTime = time;
    this.lastActivity = time;
  }

  /** Call periodically; closes the take once idle. */
  tick(now: number): void {
    if (!this.current) return;
    const quiet = this.held.size === 0 && this.sustain < 64;
    const idleMs = typeof this.opts.idleMs === 'function' ? this.opts.idleMs(this.current.noteCount) : this.opts.idleMs;
    if (quiet && now - this.lastActivity >= idleMs) this.finish();
    else if (now - this.lastEventTime >= this.opts.stuckMs) this.finish();
  }

  /** Close the current take now, releasing anything still held. */
  finish(): void {
    const c = this.current;
    if (!c) return;
    const end = c.events.length ? c.events[c.events.length - 1].t : 0;
    for (const pitch of this.held) c.events.push({ t: end, data: [0x80, pitch, 64] });
    if (this.sustain >= 64) c.events.push({ t: end, data: [0xb0, SUSTAIN, 0] });
    this.held.clear();
    this.sustain = 0;
    this.current = null;
    this.onTake({ startTime: c.startTime, events: c.events, noteCount: c.noteCount, durationMs: end });
  }
}

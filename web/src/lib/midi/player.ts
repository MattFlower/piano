import { parse } from './messages';
import type { TimedEvent } from './types';

export interface PlayerClock {
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

const browserClock: PlayerClock = {
  now: () => performance.now(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as number),
};

/**
 * Plays a take back through a MIDI output with a look-ahead scheduler.
 * Events are sent a little ahead with exact timestamps, so playback timing
 * doesn't depend on timer jitter, but stopping still takes effect quickly.
 */
export class TakePlayer {
  private handle: unknown = null;
  private sounding = new Set<number>();
  private startAt = 0;
  private index = 0;
  private events: TimedEvent[] = [];
  private endTime = 0;
  private onEnd: (() => void) | null = null;

  constructor(
    private send: (data: number[], timestamp: number) => void,
    private clock: PlayerClock = browserClock,
    private lookaheadMs = 150,
    private intervalMs = 25,
  ) {}

  get playing(): boolean {
    return this.handle !== null;
  }

  /** Current position in ms from the take start, or 0 when stopped. */
  position(): number {
    return this.playing ? Math.max(0, Math.min(this.endTime, this.clock.now() - this.startAt)) : 0;
  }

  play(events: TimedEvent[], durationMs: number, onEnd?: () => void): void {
    this.stop();
    this.events = [...events].filter((e) => e.data[0] < 0xf0).sort((a, b) => a.t - b.t);
    this.endTime = durationMs;
    this.index = 0;
    this.onEnd = onEnd ?? null;
    this.startAt = this.clock.now() + 50; // small lead-in so the first notes aren't late
    this.handle = this.clock.setInterval(() => this.pump(), this.intervalMs);
    this.pump();
  }

  stop(): void {
    if (this.handle === null) return;
    this.clock.clearInterval(this.handle);
    this.handle = null;
    // Already-scheduled events may still fire up to `lookaheadMs` from now, so
    // release everything just after that.
    const at = this.clock.now() + this.lookaheadMs + 10;
    for (const pitch of this.sounding) this.send([0x80, pitch, 64], at);
    this.send([0xb0, 64, 0], at);
    this.send([0xb0, 123, 0], at); // all notes off
    this.sounding.clear();
    const cb = this.onEnd;
    this.onEnd = null;
    cb?.();
  }

  private pump(): void {
    const horizon = this.clock.now() + this.lookaheadMs;
    while (this.index < this.events.length && this.startAt + this.events[this.index].t <= horizon) {
      const e = this.events[this.index++];
      const m = parse(e.data);
      if (m.kind === 'noteOn') this.sounding.add(m.pitch);
      else if (m.kind === 'noteOff') this.sounding.delete(m.pitch);
      this.send(e.data, this.startAt + e.t);
    }
    if (this.index >= this.events.length && this.clock.now() >= this.startAt + this.endTime + 100) {
      this.sounding.clear();
      this.stop();
    }
  }
}

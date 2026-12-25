import type { PianoConnection } from './midi/connection.svelte';
import { TakeSegmenter, type RawTake } from './midi/segmenter';
import type { Take } from './midi/types';
import type { TakeStore } from './storage/takes';

/**
 * The always-on recorder: everything played is saved as takes, whichever
 * screen is showing. Pauses while the app itself plays through the piano.
 */
export class Recorder {
  takes = $state<Take[]>([]);
  recording = $state(false);
  liveNotes = $state(0);
  liveMs = $state(0);
  /** Set while the app plays back through the piano, so playback isn't recorded. */
  paused = false;
  /** Called after a take is saved. */
  onSaved: ((take: Take) => void) | null = null;

  readonly idleMs: number;
  private segmenter: TakeSegmenter;

  constructor(
    private conn: PianoConnection,
    private store: TakeStore,
    idleMs = 5000,
  ) {
    this.idleMs = idleMs;
    this.segmenter = new TakeSegmenter((raw) => void this.save(raw), { idleMs });
  }

  /** Load saved takes and start listening. Returns a cleanup function. */
  start(): () => void {
    this.store.list().then((all) => (this.takes = all));
    const off = this.conn.onMessage((data, time) => {
      if (!this.paused) this.segmenter.push(data, time);
    });
    const timer = setInterval(() => {
      const now = performance.now();
      this.segmenter.tick(now);
      this.recording = this.segmenter.recording;
      this.liveNotes = this.segmenter.noteCount;
      this.liveMs = this.segmenter.elapsed(now);
    }, 200);
    const flush = () => this.segmenter.finish();
    window.addEventListener('pagehide', flush);
    return () => {
      off();
      clearInterval(timer);
      window.removeEventListener('pagehide', flush);
    };
  }

  finish(): void {
    this.segmenter.finish();
  }

  async save(raw: RawTake, deviceName = this.conn.deviceName): Promise<Take> {
    const take: Take = {
      id: crypto.randomUUID(),
      startedAt: Math.round(performance.timeOrigin + raw.startTime),
      durationMs: raw.durationMs,
      noteCount: raw.noteCount,
      deviceName,
      events: raw.events,
    };
    await this.store.put(take);
    this.takes = [take, ...this.takes];
    this.onSaved?.(take);
    return take;
  }

  async remove(id: string): Promise<void> {
    await this.store.delete(id);
    this.takes = this.takes.filter((t) => t.id !== id);
  }
}

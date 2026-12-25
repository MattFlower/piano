/** One raw MIDI message, `t` milliseconds after the take started. Stored losslessly. */
export interface TimedEvent {
  t: number;
  data: number[];
}

/** A continuous stretch of playing, split off by silence. */
export interface Take {
  id: string;
  /** Wall-clock start, epoch milliseconds. */
  startedAt: number;
  durationMs: number;
  noteCount: number;
  deviceName: string;
  events: TimedEvent[];
}

/** A note derived from a note-on/note-off pair. Times in ms from take start. */
export interface Note {
  pitch: number;
  start: number;
  end: number;
  velocity: number;
}

/** A span where the sustain pedal was down. */
export interface PedalSpan {
  start: number;
  end: number;
}

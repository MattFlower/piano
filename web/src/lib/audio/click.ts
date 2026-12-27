let previous: AudioContext | null = null;

/**
 * Play a count-in: `beats` clicks at `bpm`, the first one accented.
 * Resolves when the beat after the last click arrives, which is when the player should start.
 * With `keepGoing`, the clicks carry on as a metronome (accenting every `beatsPerBar`th)
 * until aborted. Aborting silences the clicks still to come and resolves at once.
 *
 * Call it straight from a tap, before any await, so the browser lets the sound start.
 */
export async function countIn(
  bpm: number,
  beats: number,
  signal?: AbortSignal,
  { keepGoing = false, beatsPerBar = beats }: { keepGoing?: boolean; beatsPerBar?: number } = {},
): Promise<void> {
  // A fresh context each time: on the iPad a context that lived through an audio
  // interruption (another app, the screen locking) can stay silent while reporting
  // that it is running.
  void previous?.close().catch(() => {});
  const ctx = (previous = new AudioContext());
  if (ctx.state !== 'running') {
    // resume() can hang on iOS when audio isn't allowed; go on without sound after a moment.
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 500))]);
  }
  if (signal?.aborted) return;
  const beat = 60 / bpm;
  const start = ctx.currentTime + 0.1;

  // Schedule clicks a little ahead of time, so they stay exact however busy the page is.
  let scheduled: { osc: OscillatorNode; at: number }[] = [];
  let n = 0;
  const schedule = () => {
    while ((keepGoing || n < beats) && start + n * beat < ctx.currentTime + 0.3) {
      const at = start + n * beat;
      const accent = n < beats ? n === 0 : (n - beats) % beatsPerBar === 0;
      scheduled.push({ osc: click(ctx, at, accent), at });
      n++;
    }
    scheduled = scheduled.filter((c) => c.at > ctx.currentTime - 0.2);
  };
  schedule();
  const ticker = setInterval(schedule, 50);
  const stopAll = () => {
    clearInterval(ticker);
    for (const { osc } of scheduled) {
      try {
        osc.stop();
      } catch {
        // already finished
      }
    }
  };
  signal?.addEventListener('abort', stopAll, { once: true });
  if (!keepGoing) setTimeout(() => clearInterval(ticker), (beats * beat + 0.5) * 1000);

  const waitMs = (start + beats * beat - ctx.currentTime) * 1000;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(done, Math.max(0, waitMs));
    signal?.addEventListener('abort', done, { once: true });
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
  });
}

function click(ctx: AudioContext, at: number, accent: boolean): OscillatorNode {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = accent ? 1600 : 1100;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(accent ? 0.5 : 0.3, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.08);
  return osc;
}

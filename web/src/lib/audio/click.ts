let ctx: AudioContext | null = null;

/**
 * Play a count-in: `beats` clicks at `bpm`, the first one accented.
 * Resolves when the beat after the last click arrives, which is when the player should start.
 * Aborting silences the clicks still to come and resolves at once.
 */
export async function countIn(bpm: number, beats: number, signal?: AbortSignal): Promise<void> {
  ctx ??= new AudioContext();
  if (ctx.state !== 'running') await ctx.resume();
  if (signal?.aborted) return;
  const beat = 60 / bpm;
  const start = ctx.currentTime + 0.1;
  const clicks = Array.from({ length: beats }, (_, i) => click(ctx!, start + i * beat, i === 0));
  const waitMs = (start + beats * beat - ctx.currentTime) * 1000;
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', silence);
      resolve();
    };
    const silence = () => {
      for (const osc of clicks) {
        try {
          osc.stop();
        } catch {
          // already finished
        }
      }
      done();
    };
    const timer = setTimeout(done, Math.max(0, waitMs));
    signal?.addEventListener('abort', silence, { once: true });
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

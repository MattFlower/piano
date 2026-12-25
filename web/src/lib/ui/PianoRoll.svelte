<script lang="ts">
  import { eventsToNotes, isBlackKey, noteName, pedalSpans } from '../midi/messages';
  import type { Take } from '../midi/types';

  let {
    take,
    position = null,
    pxPerSec = 120,
  }: { take: Take; position?: number | null; pxPerSec?: number } = $props();

  const ROW = 9; // px per semitone
  const GUTTER = 44; // key labels
  const AXIS = 20; // time labels at top
  const PEDAL = 16; // pedal lane at bottom
  const PAD_RIGHT = 40;

  let canvas: HTMLCanvasElement;
  let scroller: HTMLDivElement;

  const notes = $derived(eventsToNotes(take.events, take.durationMs));
  const pedal = $derived(pedalSpans(take.events, take.durationMs));
  const range = $derived.by(() => {
    if (!notes.length) return { lo: 48, hi: 72 };
    let lo = Math.min(...notes.map((n) => n.pitch)) - 2;
    let hi = Math.max(...notes.map((n) => n.pitch)) + 2;
    // show at least two octaves, centred on what was played
    while (hi - lo < 24) {
      hi++;
      if (hi - lo < 24) lo--;
    }
    return { lo: Math.max(21, lo), hi: Math.min(108, hi) };
  });

  const width = $derived(GUTTER + (take.durationMs / 1000) * pxPerSec + PAD_RIGHT);
  const rollHeight = $derived((range.hi - range.lo + 1) * ROW);
  const height = $derived(AXIS + rollHeight + PEDAL);

  const x = (ms: number) => GUTTER + (ms / 1000) * pxPerSec;
  const y = (pitch: number) => AXIS + (range.hi - pitch) * ROW;

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const g = canvas.getContext('2d')!;
    g.scale(dpr, dpr);
    const css = getComputedStyle(canvas);
    const ink = css.getPropertyValue('--ink').trim() || '#222';
    const muted = css.getPropertyValue('--muted').trim() || '#888';
    const accent = css.getPropertyValue('--accent').trim() || '#b3402e';
    const black = css.getPropertyValue('--roll-black').trim() || '#f0ece4';
    const line = css.getPropertyValue('--line').trim() || '#ddd';

    g.clearRect(0, 0, width, height);

    // rows: shade black-key rows, rule each C
    for (let p = range.lo; p <= range.hi; p++) {
      if (isBlackKey(p)) {
        g.fillStyle = black;
        g.fillRect(GUTTER, y(p), width - GUTTER, ROW);
      }
      if (p % 12 === 0) {
        g.fillStyle = line;
        g.fillRect(GUTTER, y(p) + ROW - 0.5, width - GUTTER, 1);
      }
    }

    // time grid: every second, labels every 1/2/5 s depending on zoom
    const labelEvery = pxPerSec >= 80 ? 1 : pxPerSec >= 40 ? 2 : 5;
    g.font = '11px ui-sans-serif, system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let s = 0; s * 1000 <= take.durationMs + 1; s++) {
      g.fillStyle = line;
      g.fillRect(x(s * 1000), AXIS, 1, rollHeight);
      if (s % labelEvery === 0) {
        g.fillStyle = muted;
        g.fillText(`${s}s`, x(s * 1000) + 3, AXIS / 2);
      }
    }

    // notes: opacity follows velocity
    for (const n of notes) {
      g.globalAlpha = 0.3 + 0.7 * (n.velocity / 127);
      g.fillStyle = accent;
      const w = Math.max(3, x(n.end) - x(n.start));
      g.beginPath();
      g.roundRect(x(n.start), y(n.pitch) + 1, w, ROW - 2, 2);
      g.fill();
    }
    g.globalAlpha = 1;

    // pedal lane
    const py = AXIS + rollHeight;
    g.fillStyle = line;
    g.fillRect(GUTTER, py, width - GUTTER, 1);
    g.fillStyle = muted;
    for (const s of pedal) g.fillRect(x(s.start), py + 5, Math.max(2, x(s.end) - x(s.start)), PEDAL - 9);

    // key labels (drawn last so they sit over the grid)
    g.fillStyle = css.getPropertyValue('--panel').trim() || '#fff';
    g.fillRect(0, 0, GUTTER, height);
    g.fillStyle = line;
    g.fillRect(GUTTER - 1, AXIS, 1, rollHeight);
    for (let p = range.lo; p <= range.hi; p++) {
      if (p % 12 === 0 || p === range.lo || p === range.hi) {
        g.fillStyle = p === 60 ? ink : muted;
        g.fillText(noteName(p), 6, y(p) + ROW / 2);
      }
    }
    g.fillStyle = muted;
    g.fillText('pedal', 6, py + PEDAL / 2);
  }

  $effect(() => {
    // redraw when the take, zoom or range changes
    void [take, pxPerSec, range, width, height];
    draw();
  });

  // keep the playhead in view while playing
  $effect(() => {
    if (position === null || !scroller) return;
    const px = x(position);
    const view = scroller.scrollLeft;
    if (px < view + GUTTER || px > view + scroller.clientWidth - 60) scroller.scrollLeft = px - GUTTER - 20;
  });
</script>

<div class="scroller" bind:this={scroller}>
  <div class="inner" style:width="{width}px" style:height="{height}px">
    <canvas bind:this={canvas}></canvas>
    {#if position !== null}
      <div class="playhead" style:left="{x(position)}px" style:top="{AXIS}px" style:height="{rollHeight + PEDAL}px"></div>
    {/if}
  </div>
</div>

<style>
  .scroller {
    overflow-x: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--panel);
  }
  .inner {
    position: relative;
  }
  canvas {
    display: block;
  }
  .playhead {
    position: absolute;
    width: 2px;
    background: var(--ink);
    pointer-events: none;
  }
</style>

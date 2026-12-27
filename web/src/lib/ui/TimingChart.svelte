<script lang="ts">
  import { noteName } from '../midi/messages';
  import type { Analysis, Outcome } from '../score/analyze';
  import type { Score } from '../score/score';

  /**
   * What was played against what is written, in time: for each note an outline as long as
   * the written note, and a bar from when it was struck for as long as it sounded.
   * Drawn to scale (unlike the music), so a note held too short or played early shows.
   */
  let { score, analysis }: { score: Score; analysis: Analysis } = $props();

  const W = 1000;
  const LEFT = 36;
  const LANE = 34;
  const HEADER = 16;
  const GAP = 14;
  const BARS_PER_ROW = 4;

  const grid = $derived(analysis.grid);
  const staves = $derived([...new Set(score.notes.map((n) => n.staff))].sort());
  const rowBeats = $derived(score.beatsPerBar * BARS_PER_ROW);
  const rows = $derived(Math.max(1, Math.ceil(score.totalBeats / rowBeats - 1e-6)));
  const beatW = $derived((W - LEFT - 8) / rowBeats);
  const rowH = $derived(HEADER + staves.length * LANE + GAP);

  const rowOf = (beat: number) => Math.min(rows - 1, Math.max(0, Math.floor(beat / rowBeats + 1e-6)));
  const x = (beat: number, row: number) => LEFT + (beat - row * rowBeats) * beatW;
  const laneY = (staff: number, row: number) => row * rowH + HEADER + staves.indexOf(staff) * LANE;

  function colour(o: Outcome): string {
    if (o.kind === 'wrong' || o.kind === 'extra') return 'var(--bad)';
    if (o.kind !== 'correct') return 'var(--muted)';
    return o.timing === 'early' ? 'var(--early)' : o.timing === 'late' ? 'var(--late)' : o.short ? 'var(--short)' : 'var(--ok)';
  }

  /** Bars for what was played, placed on the written beats (pauses taken out). */
  const played = $derived.by(() => {
    if (!grid) return [];
    const out: { row: number; x1: number; x2: number; y: number; fill: string; outline: boolean }[] = [];
    for (const o of analysis.outcomes) {
      if (o.kind === 'missed') continue;
      const start = grid.toBeat(o.played.start);
      const end = start + (o.played.end - o.played.start) / grid.beatMs;
      // An extra note goes in the lane of the nearest written note.
      const staff = o.kind === 'extra' ? nearestStaff(o.played.pitch) : o.expected.staff;
      // The row of the written note it stands for, so an early first note isn't pushed to another row.
      const row = rowOf(o.kind === 'extra' ? start : o.expected.beat);
      const rowStart = row * rowBeats;
      const s = Math.max(rowStart - 0.6, start);
      const e = Math.min(rowStart + rowBeats, Math.max(end, s + 0.06));
      out.push({ row, x1: x(s, row), x2: x(e, row), y: laneY(staff, row) + LANE / 2, fill: colour(o), outline: o.kind === 'extra' });
    }
    return out;
  });

  function nearestStaff(pitch: number): number {
    let best = score.notes[0];
    for (const n of score.notes) if (Math.abs(n.pitch - pitch) < Math.abs(best.pitch - pitch)) best = n;
    return best?.staff ?? 0;
  }

  const height = $derived(rows * rowH);

  /** A line on every beat, stronger on barlines, with bar numbers. */
  const lines = $derived.by(() => {
    const out: { row: number; x: number; bar: boolean; number: number | null }[] = [];
    for (let row = 0; row < rows; row++) {
      for (let b = 0; b <= rowBeats; b++) {
        const beat = row * rowBeats + b;
        if (beat > score.totalBeats + 1e-6) break;
        const bar = b % score.beatsPerBar === 0;
        out.push({ row, x: x(beat, row), bar, number: bar && b < rowBeats && beat < score.totalBeats - 1e-6 ? beat / score.beatsPerBar + 1 : null });
      }
    }
    return out;
  });
</script>

{#if grid}
  <figure>
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label="When each note was played compared with when it is written">
      {#each Array(rows) as _, row}
        <!-- Beats, bars and bar numbers -->
        {#each lines.filter((l) => l.row === row) as l}
          <line x1={l.x} x2={l.x} y1={row * rowH + HEADER - 2} y2={row * rowH + HEADER + staves.length * LANE} class={l.bar ? 'bar' : 'beat'} />
          {#if l.number}<text x={l.x + 3} y={row * rowH + HEADER - 5} class="barno">{l.number}</text>{/if}
        {/each}
        {#if staves.length > 1}
          {#each staves as staff}
            <text x={0} y={laneY(staff, row) + LANE / 2 + 4} class="lane">{staff === 0 ? 'RH' : 'LH'}</text>
          {/each}
        {/if}
      {/each}

      <!-- Written notes: outlines as long as the note is written -->
      {#each score.notes as n (n.id)}
        <rect
          x={x(n.beat, rowOf(n.beat)) + 1.5}
          y={laneY(n.staff, rowOf(n.beat)) + 4}
          width={Math.max(4, n.beats * beatW - 3)}
          height={LANE - 8}
          rx="4"
          class="written"
        />
        {#if n.beats * beatW > 30}
          <text x={x(n.beat, rowOf(n.beat)) + 5} y={laneY(n.staff, rowOf(n.beat)) + 13} class="name">{noteName(n.pitch)}</text>
        {/if}
      {/each}

      <!-- What was played: a tick where it was struck, a bar for as long as it sounded -->
      {#each played as p}
        <line x1={p.x1} x2={p.x1} y1={p.y - 9} y2={p.y + 9} stroke={p.fill} stroke-width="3" stroke-linecap="round" />
        <rect
          x={p.x1}
          y={p.y + 1}
          width={Math.max(3, p.x2 - p.x1)}
          height="7"
          rx="3"
          fill={p.outline ? 'none' : p.fill}
          stroke={p.outline ? p.fill : 'none'}
          stroke-width="1.5"
        />
      {/each}
    </svg>
    <figcaption>
      Each outline is a note as written, drawn to its length. The coloured mark shows when you played it, and the bar how long it sounded. A mark left of its outline was
      early, right of it late.
    </figcaption>
  </figure>
{/if}

<style>
  figure {
    margin: 0.8rem 0 0;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
  }
  .bar {
    stroke: var(--muted);
    stroke-width: 1.2;
  }
  .beat {
    stroke: var(--line);
    stroke-width: 1;
    stroke-dasharray: 2 3;
  }
  .barno,
  .lane {
    fill: var(--muted);
    font-size: 11px;
  }
  .written {
    fill: var(--hover);
    stroke: var(--muted);
    stroke-opacity: 0.5;
    stroke-width: 1;
  }
  .name {
    fill: var(--muted);
    font-size: 10px;
  }
  figcaption {
    font-size: 0.8rem;
    color: var(--muted);
    margin-top: 0.4rem;
    max-width: 70ch;
  }
</style>

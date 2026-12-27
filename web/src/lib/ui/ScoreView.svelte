<script lang="ts">
  import abcjs from 'abcjs';
  import { untrack } from 'svelte';
  import type { Analysis, Outcome } from '../score/analyze';
  import { scoreFromTune, type Score } from '../score/score';
  import { clearStrip, drawStrip } from './timing-strip';

  let {
    abc,
    analysis = null,
    onscore,
  }: { abc: string; analysis?: Analysis | null; onscore?: (score: Score) => void } = $props();

  let container: HTMLDivElement;
  let score = $state.raw<Score | null>(null);

  // Render the music whenever the ABC changes.
  $effect(() => {
    const [tune] = abcjs.renderAbc(container, abc, {
      responsive: 'resize',
      staffwidth: 520, // laid out narrow, then scaled to fit: larger notes for reading at the piano
      add_classes: true,
      foregroundColor: 'currentColor',
      paddingtop: 10,
      paddingbottom: 10,
      paddingleft: 0,
      paddingright: 0,
    });
    const s = scoreFromTune(tune);
    score = s;
    // Whatever the parent reads in its handler must not become a dependency of this render.
    untrack(() => onscore?.(s));
  });

  const CLASSES = ['pc-ok', 'pc-early', 'pc-late', 'pc-short', 'pc-missed', 'pc-wrong'];
  /** Worst outcome wins for a chord drawn as one element. */
  const rank: Record<string, number> = { 'pc-ok': 0, 'pc-short': 1, 'pc-early': 2, 'pc-late': 2, 'pc-missed': 3, 'pc-wrong': 4 };
  function cls(o: Outcome | undefined): string {
    if (!o || o.kind === 'extra') return 'pc-missed';
    if (o.kind === 'correct') return o.timing === 'early' ? 'pc-early' : o.timing === 'late' ? 'pc-late' : o.short ? 'pc-short' : 'pc-ok';
    return o.kind === 'wrong' ? 'pc-wrong' : 'pc-missed';
  }
  const ARROW = 'pc-arrow';

  // Colour the noteheads after an attempt, with an arrow over early and late notes; clear them otherwise.
  $effect(() => {
    if (!score) return;
    container.querySelectorAll(CLASSES.map((c) => '.' + c).join(',')).forEach((el) => el.classList.remove(...CLASSES));
    container.querySelectorAll('.' + ARROW).forEach((el) => el.remove());
    clearStrip(container);
    if (!analysis) return;
    const byElement = new Map<unknown, string>();
    for (const n of score.notes) {
      const c = cls(analysis.byExpected.get(n.id));
      const prev = byElement.get(n.element);
      if (!prev || rank[c] > rank[prev]) byElement.set(n.element, c);
    }
    const svg = container.querySelector('svg');
    for (const [element, c] of byElement) {
      const sets = (element as { abselem?: { elemset?: SVGGraphicsElement[] } }).abselem?.elemset ?? [];
      for (const g of sets) g.classList.add(c);
      if (svg && sets[0] && (c === 'pc-early' || c === 'pc-late')) {
        // ◀ early (before the beat), ▶ late (after it), just above the note.
        const box = sets[0].getBBox();
        const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        arrow.textContent = c === 'pc-early' ? '◀' : '▶';
        arrow.setAttribute('x', String(box.x + box.width / 2));
        arrow.setAttribute('y', String(box.y - 4));
        arrow.setAttribute('text-anchor', 'middle');
        arrow.setAttribute('font-size', '11');
        arrow.classList.add(ARROW, c);
        // In the note's own line, so it moves with the line when room opens for the timing strip.
        (sets[0].closest('.abcjs-staff-wrapper') ?? svg).appendChild(arrow);
      }
    }
    drawStrip(container, score, analysis);
  });
</script>

<div class="score" bind:this={container}></div>

<style>
  .score {
    color: var(--ink);
  }
  .score :global(.pc-ok) {
    fill: var(--ok);
    color: var(--ok);
  }
  .score :global(.pc-early) {
    fill: var(--early);
    color: var(--early);
  }
  .score :global(.pc-late) {
    fill: var(--late);
    color: var(--late);
  }
  .score :global(.pc-short) {
    fill: var(--short);
    color: var(--short);
  }
  .score :global(.pc-wrong) {
    fill: var(--bad);
    color: var(--bad);
  }
  .score :global(.pc-strip-written) {
    fill: var(--hover);
    stroke: var(--muted);
    stroke-opacity: 0.45;
    stroke-width: 0.6;
  }
  .score :global(.pc-strip-label) {
    fill: var(--muted);
    stroke: none;
    font-size: 7px;
  }
  .score :global(.pc-missed) {
    fill: var(--muted);
    color: var(--muted);
    opacity: 0.55;
  }
</style>

<script lang="ts">
  import abcjs from 'abcjs';
  import { untrack } from 'svelte';
  import type { Analysis, Outcome } from '../score/analyze';
  import { scoreFromTune, type Score } from '../score/score';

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

  /** Worst outcome wins for a chord drawn as one element. */
  const rank: Record<string, number> = { 'pc-ok': 0, 'pc-timing': 1, 'pc-missed': 2, 'pc-wrong': 3 };
  function cls(o: Outcome | undefined): string {
    if (!o || o.kind === 'extra') return 'pc-missed';
    if (o.kind === 'correct') return o.timing === 'ok' && !o.short ? 'pc-ok' : 'pc-timing';
    return o.kind === 'wrong' ? 'pc-wrong' : 'pc-missed';
  }

  // Colour the noteheads after an attempt; clear them otherwise.
  $effect(() => {
    if (!score) return;
    container.querySelectorAll('.pc-ok, .pc-timing, .pc-missed, .pc-wrong').forEach((el) => el.classList.remove('pc-ok', 'pc-timing', 'pc-missed', 'pc-wrong'));
    if (!analysis) return;
    const byElement = new Map<unknown, string>();
    for (const n of score.notes) {
      const c = cls(analysis.byExpected.get(n.id));
      const prev = byElement.get(n.element);
      if (!prev || rank[c] > rank[prev]) byElement.set(n.element, c);
    }
    for (const [element, c] of byElement) {
      const sets = (element as { abselem?: { elemset?: Element[] } }).abselem?.elemset ?? [];
      for (const g of sets) g.classList.add(c);
    }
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
  .score :global(.pc-timing) {
    fill: var(--warn);
    color: var(--warn);
  }
  .score :global(.pc-wrong) {
    fill: var(--bad);
    color: var(--bad);
  }
  .score :global(.pc-missed) {
    fill: var(--muted);
    color: var(--muted);
    opacity: 0.55;
  }
</style>

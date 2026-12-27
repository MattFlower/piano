<script lang="ts">
  import ExercisePlayer from './ExercisePlayer.svelte';
  import { module1, targetBpm, type Exercise } from './exercises/module1';
  import { isDueForReview, ladder, type ItemProgress } from './lesson/engine';
  import { progress } from './lesson/progress.svelte';
  import type { PianoConnection } from './midi/connection.svelte';

  let { conn }: { conn: PianoConnection } = $props();

  const exercises = module1;
  const units = [...new Set(exercises.map((e) => e.unit))];

  let exerciseId = $state(localStorage.getItem('practice.exercise') ?? exercises[0].id);
  /** The player's progress as shown while an attempt is being rated. */
  let holding = $state<ItemProgress | null>(null);
  const exercise = $derived(exercises.find((e) => e.id === exerciseId) ?? exercises[0]);

  function select(e: Exercise) {
    exerciseId = e.id;
    localStorage.setItem('practice.exercise', e.id);
  }

  /** A short label for the exercise list, from the progress as shown. */
  function badge(e: Exercise): string {
    const it = holding && e.id === exercise.id ? holding : progress.item(e.id, targetBpm(e));
    if (it.stage === 'learned') return isDueForReview(it, Date.now()) ? 'check due' : '✓';
    if (it.stage === 'recall') return 'recall';
    if (it.stage === 'perform') return 'perform';
    if (!it.attempts.length) return '';
    return `step ${it.rung + 1}/${ladder(targetBpm(e)).length}`;
  }
</script>

{#if !progress.loaded}
  <p class="empty">Loading your progress…</p>
{:else}
  <div class="layout">
    <aside>
      {#each units as unit}
        <h2>{unit}</h2>
        <ul>
          {#each exercises.filter((e) => e.unit === unit) as e (e.id)}
            <li>
              <button class={['take', { active: e.id === exercise.id }]} onclick={() => select(e)}>
                <span class="when">{e.title}{#if badge(e)}<span class={['badge', { done: badge(e) === '✓' }]}>{badge(e)}</span>{/if}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/each}
    </aside>

    <section class="detail">
      {#key exercise.id}
        <ExercisePlayer {conn} {exercise} bind:holding />
      {/key}
    </section>
  </div>
{/if}

<style>
  .badge {
    font-size: 0.72rem;
    color: var(--muted);
    margin-left: 0.4rem;
  }
  .badge.done {
    color: var(--ok);
    font-size: 0.9rem;
  }
</style>

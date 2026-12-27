<script lang="ts">
  import ExercisePlayer from './ExercisePlayer.svelte';
  import { module1 } from './exercises/module1';
  import type { Advance, ItemProgress } from './lesson/engine';
  import { progress } from './lesson/progress.svelte';
  import type { Grade } from './lesson/scheduler';
  import type { StepKind } from './lesson/session';
  import { today } from './lesson/today.svelte';
  import type { PianoConnection } from './midi/connection.svelte';

  let { conn }: { conn: PianoConnection } = $props();

  let current = $state(0);
  /** Set while the player rates an attempt: results stay hidden until then. */
  let holding = $state<ItemProgress | null>(null);
  let ready = $state(false);

  // Build or reload today's plan once progress is loaded.
  $effect(() => {
    if (!progress.loaded || ready) return;
    void today.ensure(module1, (id) => progress.items[id]).then((plan) => {
      const first = plan.steps.findIndex((s) => s.status === 'todo');
      current = first === -1 ? plan.steps.length : first;
      ready = true;
    });
  });

  const plan = $derived(today.plan);
  const steps = $derived(plan?.steps ?? []);
  const step = $derived(steps[current]);
  const exercise = $derived(step ? module1.find((e) => e.id === step.id) : undefined);
  const finished = $derived(ready && steps.length > 0 && steps.every((s) => s.status === 'done'));

  const sections: { kind: StepKind; title: string }[] = [
    { kind: 'review', title: 'Retention checks' },
    { kind: 'perform', title: 'Perform' },
    { kind: 'learn', title: 'New material' },
  ];

  const intro: Record<StepKind, string> = {
    review: 'Only the first try counts toward when it comes back. Play on afterwards if you like.',
    perform: 'Ready for its performance: one clean run with the screen dark. Warm up from memory first if you like.',
    learn: "Work on it until it moves on a stage, or until you've had enough for today. Short, focused work each day beats one long session.",
  };

  const gradeLabel: Record<Grade, string> = { again: 'slipped', hard: 'held (rough)', good: 'held', easy: 'easy' };

  function onattempt(e: { graded: Grade | null; advance: Advance | null }) {
    const s = steps[current];
    if (!s || s.status === 'done') return;
    if (s.kind === 'review' && e.graded) {
      today.done(current, e.graded);
      if (e.graded === 'again') today.relearn(s.id);
    } else if (s.kind === 'perform' && (e.advance?.kind === 'learned' || e.advance?.kind === 'back-to-recall')) {
      today.done(current);
    }
  }

  /** Finish this step (new material is done when the player says so) and go to the next one still to do. */
  function next() {
    const s = steps[current];
    if (s && s.kind === 'learn' && s.status === 'todo') today.done(current);
    const after = steps.findIndex((x, i) => i > current && x.status === 'todo');
    const any = steps.findIndex((x) => x.status === 'todo');
    current = after !== -1 ? after : any !== -1 ? any : steps.length;
  }

  const nextLabel = $derived.by(() => {
    if (!step) return '';
    const more = steps.some((x, i) => i !== current && x.status === 'todo');
    if (step.kind === 'learn' && step.status === 'todo') return more ? "Done for today: next ›" : "Done for today ✓";
    if (step.status === 'todo') return 'Skip for now ›';
    return more ? 'Next ›' : 'Finish ✓';
  });

  const title = (id: string) => module1.find((e) => e.id === id)?.title ?? id;
  const dateText = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  const summary = $derived.by(() => {
    const graded = steps.filter((s) => s.kind === 'review' && s.grade);
    const held = graded.filter((s) => s.grade !== 'again').length;
    const parts: string[] = [];
    if (graded.length) parts.push(`${held} of ${graded.length} retention check${graded.length > 1 ? 's' : ''} held`);
    const performed = steps.filter((s) => s.kind === 'perform' && s.status === 'done').length;
    if (performed) parts.push(`${performed} performance${performed > 1 ? 's' : ''}`);
    const learned = steps.filter((s) => s.kind === 'learn' && s.status === 'done').length;
    if (learned) parts.push(`${learned} piece${learned > 1 ? 's' : ''} of new material`);
    return parts.join(', ');
  });
</script>

{#if !progress.loaded || !ready}
  <p class="empty">Getting today's practice ready…</p>
{:else if !steps.length}
  <div class="nothing">
    <h2>{dateText}</h2>
    <p>Nothing is scheduled today: no checks are due and nothing is in progress. Pick something in Practice, or come back tomorrow.</p>
  </div>
{:else}
  <div class="layout">
    <aside>
      <h2 class="day">Today</h2>
      <p class="meta">{dateText}</p>
      {#each sections as sec}
        {#if steps.some((s) => s.kind === sec.kind)}
          <h3>{sec.title}</h3>
          <ul>
            {#each steps as s, i}
              {#if s.kind === sec.kind}
                <li>
                  <button class={['take', { active: i === current }]} onclick={() => (current = i)}>
                    <span class="when">
                      {title(s.id)}
                      {#if s.status === 'done' && !(i === current && holding)}<span class={['badge', { slipped: s.grade === 'again' }]}>{s.grade ? gradeLabel[s.grade] : '✓'}</span>{/if}
                    </span>
                  </button>
                </li>
              {/if}
            {/each}
          </ul>
        {/if}
      {/each}
      {#if steps.some((s) => s.kind === 'review')}
        <p class="meta why">
          The checks are mixed up on purpose. Switching between pieces feels harder than repeating one, and that extra effort is what makes them stick.
        </p>
      {/if}
    </aside>

    <section class="detail">
      {#if finished && current >= steps.length}
        <div class="finished">
          <h2>Today's practice is done ✓</h2>
          <p>{summary}.</p>
          <p class="meta">Sleep helps it settle. Tomorrow brings the next checks. Practice more in the Practice tab if you like.</p>
        </div>
      {:else if step && exercise}
        <div class="step">
          <p>
            <strong>{sections.find((x) => x.kind === step.kind)?.title}</strong> · {steps.filter((s) => s.kind === step.kind).indexOf(step) + 1} of {steps.filter((s) => s.kind === step.kind)
              .length}. {intro[step.kind]}
          </p>
          <button class="quiet" onclick={next}>{nextLabel}</button>
        </div>
        {#key `${current}:${step.id}`}
          <ExercisePlayer {conn} {exercise} review={step.kind === 'review'} {onattempt} bind:holding />
        {/key}
      {:else}
        <p class="empty">Pick a step on the left.</p>
      {/if}
    </section>
  </div>
{/if}

<style>
  .day {
    margin-bottom: 0;
  }
  h3 {
    font-size: 0.8rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    margin: 1.2rem 0 0.3rem;
  }
  .badge {
    font-size: 0.72rem;
    color: var(--ok);
    margin-left: 0.4rem;
  }
  .badge.slipped {
    color: var(--bad);
  }
  .why {
    margin-top: 1.5rem;
    max-width: 30ch;
  }
  .step {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel);
    padding: 0.7rem 1rem;
    margin-bottom: 1.2rem;
  }
  .step p {
    margin: 0;
    max-width: 70ch;
  }
  .step button {
    flex-shrink: 0;
  }
  .finished,
  .nothing {
    max-width: 60ch;
  }
  .finished h2,
  .nothing h2 {
    font-family: var(--serif);
  }
</style>

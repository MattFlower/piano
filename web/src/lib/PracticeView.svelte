<script lang="ts">
  import { onMount } from 'svelte';
  import { countIn } from './audio/click';
  import { unit1, type Exercise } from './exercises/unit1';
  import type { PianoConnection } from './midi/connection.svelte';
  import { eventsToNotes, noteName, parse, pedalSpans, withPedal } from './midi/messages';
  import { attempts, type Rating } from './practice-session.svelte';
  import { TakeSegmenter, type RawTake } from './midi/segmenter';
  import { analyze, pauseWhere, type Analysis } from './score/analyze';
  import type { Score } from './score/score';
  import ScoreView from './ui/ScoreView.svelte';

  let { conn }: { conn: PianoConnection } = $props();

  type Phase = 'ready' | 'countin' | 'listening' | 'rate' | 'done';

  const exercises = unit1;
  const units = [...new Set(exercises.map((e) => e.unit))];
  const STREAK_GOAL = 3;

  let exerciseId = $state(localStorage.getItem('practice.exercise') ?? exercises[0].id);
  let score = $state.raw<Score | null>(null);
  let phase = $state<Phase>('ready');
  let analysis = $state.raw<Analysis | null>(null);
  let rating = $state<Rating | null>(null);

  const exercise = $derived(exercises.find((e) => e.id === exerciseId) ?? exercises[0]);
  const history = $derived(attempts[exercise.id] ?? []);
  /** Attempts whose result may be shown: while the player rates the latest, it stays hidden. */
  const settled = (id: string) => {
    const list = attempts[id] ?? [];
    return phase === 'rate' && id === exercise.id ? list.slice(0, -1) : list;
  };
  const shownTries = $derived(settled(exercise.id).length);
  const streak = $derived.by(() => {
    const list = settled(exercise.id);
    let n = 0;
    for (let i = list.length - 1; i >= 0 && list[i].clean; i--) n++;
    return n;
  });

  // An attempt ends after a short silence once every written note has been played
  // (2½ beats at the target tempo, at least 1.5 s). Before that, a pause to find the
  // next note is a hesitation, not the end: wait 5 s.
  let segmenter: TakeSegmenter | null = null;
  function newSegmenter() {
    if (!score) return;
    const written = score.notes.length;
    const quickMs = Math.max(1500, 2.5 * (60000 / score.bpm));
    segmenter = new TakeSegmenter(finishAttempt, { idleMs: (played) => (played >= written ? quickMs : 5000) });
  }
  function onScore(s: Score) {
    score = s;
    newSegmenter();
  }

  /** The feedback on screen when the current take began, shown again if the take turns out to be a stray key. */
  let previous: Analysis | null = null;

  function select(e: Exercise) {
    stopCountIn();
    exerciseId = e.id;
    localStorage.setItem('practice.exercise', e.id);
    phase = 'ready';
    analysis = null;
    previous = null;
    newSegmenter(); // drop anything half played, even when reselecting the same exercise
  }

  function finishAttempt(raw: RawTake) {
    if (!score) return;
    // A stray key or two isn't an attempt.
    if (raw.noteCount < Math.min(3, score.notes.length)) {
      analysis = previous;
      phase = previous ? 'done' : 'ready';
      return;
    }
    const a = analyze(score, withPedal(eventsToNotes(raw.events, raw.durationMs), pedalSpans(raw.events, raw.durationMs)));
    analysis = a;
    rating = null;
    // Every attempt counts toward the streak, whether or not it gets rated.
    attempts[exercise.id] = [...history, { clean: a.clean, correct: a.correct, total: a.total, tempoBpm: a.tempoBpm, rating: null }];
    phase = 'rate';
  }

  function rate(r: Rating) {
    const last = history.at(-1);
    if (phase !== 'rate' || !last) return;
    rating = r;
    last.rating = r;
    phase = 'done';
  }

  let countInAbort: AbortController | null = null;
  function stopCountIn() {
    countInAbort?.abort();
    countInAbort = null;
  }
  async function startCountIn() {
    if (!score) return;
    stopCountIn();
    const abort = (countInAbort = new AbortController());
    phase = 'countin';
    analysis = null;
    previous = null;
    await countIn(score.bpm, Math.round(score.beatsPerBar), abort.signal);
    if (!abort.signal.aborted && phase === 'countin') phase = 'ready';
  }

  onMount(() => {
    const off = conn.onMessage((data, time) => {
      if (!segmenter) return;
      const m = parse(data);
      if (m.kind === 'noteOn' && phase !== 'listening') {
        previous = analysis; // playing again skips the rating
        phase = 'listening';
        analysis = null;
      }
      segmenter.push(data, time);
    });
    const timer = setInterval(() => segmenter?.tick(performance.now()), 100);
    return () => {
      off();
      clearInterval(timer);
      stopCountIn();
    };
  });

  /** Learned: clean STREAK_GOAL times in a row at some point (Duke 2009), not just once. */
  function isLearned(id: string): boolean {
    let run = 0;
    for (const a of settled(id)) {
      run = a.clean ? run + 1 : 0;
      if (run >= STREAK_GOAL) return true;
    }
    return false;
  }

  function steadiness(u: number | null): string {
    if (u === null) return '—';
    if (u < 0.05) return 'very steady';
    if (u < 0.1) return 'steady';
    if (u < 0.2) return 'a little uneven';
    return 'uneven';
  }

  const ratingLabel: Record<Rating, string> = { rough: 'Rough', mostly: 'Mostly right', clean: 'Clean' };

  /** How the player's own judgement compared with what the app heard. */
  const calibration = $derived.by(() => {
    if (!analysis || !rating) return '';
    if (rating === 'clean' && !analysis.clean) return 'You felt it was clean. The app heard a few things to fix: worth listening for next time.';
    if (rating !== 'clean' && analysis.clean) return 'Better than you thought: that was clean.';
    return 'Your sense of it matched what the app heard.';
  });

  const mistakes = $derived.by(() => {
    if (!analysis) return [];
    const list: string[] = [];
    for (const o of analysis.outcomes) {
      if (o.kind === 'wrong') list.push(`Bar ${o.expected.bar}: ${noteName(o.played.pitch)} instead of ${noteName(o.expected.pitch)}`);
      else if (o.kind === 'missed') list.push(`Bar ${o.expected.bar}: missed ${noteName(o.expected.pitch)}`);
      else if (o.kind === 'correct' && o.short) list.push(`Bar ${o.expected.bar}: ${noteName(o.expected.pitch)} cut short`);
    }
    for (const h of analysis.hesitations) list.push(`Pause in ${pauseWhere(h, score!)} (about ${h.extraBeats} extra beats)`);
    if (analysis.extra) list.push(`${analysis.extra} extra note${analysis.extra > 1 ? 's' : ''}`);
    return list;
  });
</script>

<div class="layout">
  <aside>
    {#each units as unit}
      <h2>{unit}</h2>
      <ul>
        {#each exercises.filter((e) => e.unit === unit) as e (e.id)}
          <li>
            <button class={['take', { active: e.id === exercise.id }]} onclick={() => select(e)}>
              <span class="when">{e.title}{isLearned(e.id) ? ' ✓' : ''}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/each}
  </aside>

  <section class="detail">
    <div class="toolbar">
      <div>
        <h2>{exercise.title}</h2>
        <p class="meta">{score ? `${score.bpm} bpm · ${score.notes.length} notes` : ''}</p>
      </div>
      <div class="actions">
        <button class="quiet" onclick={startCountIn} disabled={phase === 'countin' || phase === 'listening'}>Count me in</button>
      </div>
    </div>
    <p class="instructions">{exercise.instructions}</p>

    <div class="sheet">
      {#key exercise.id}
        <ScoreView abc={exercise.abc} analysis={phase === 'done' ? analysis : null} onscore={onScore} />
      {/key}
    </div>

    <section class={['live', { on: phase === 'listening' || phase === 'countin' }]}>
      {#if conn.status !== 'connected'}
        <p>Connect the piano to practice.</p>
      {:else if phase === 'countin'}
        <p><strong>Counting in…</strong> start on the next beat.</p>
      {:else if phase === 'listening'}
        <p><span class="rec"></span><strong>Listening.</strong> Feedback appears when you stop.</p>
        <button class="quiet" onclick={() => segmenter?.finish()}>Done</button>
      {:else if phase === 'rate'}
        <p><strong>How did that feel?</strong></p>
        <div class="actions">
          {#each ['rough', 'mostly', 'clean'] as const as r}
            <button class="quiet" onclick={() => rate(r)}>{ratingLabel[r]}</button>
          {/each}
        </div>
      {:else if phase === 'done'}
        <p>Play it again whenever you're ready.</p>
      {:else}
        <p><strong>Play when ready.</strong> Listening starts with your first note.</p>
      {/if}
    </section>

    {#if phase === 'done' && analysis}
      <section class="feedback">
        <h3>{analysis.clean ? 'Clean run ✓' : `${analysis.correct} of ${analysis.total} notes right`}</h3>
        <p class="tip">{analysis.tip}</p>
        <dl>
          <div><dt>Notes</dt><dd>{analysis.correct}/{analysis.total}</dd></div>
          <div><dt>Your tempo</dt><dd>{analysis.tempoBpm ?? '—'}{analysis.tempoBpm ? ` bpm (target ${score?.bpm})` : ''}</dd></div>
          <div><dt>Pulse</dt><dd>{steadiness(analysis.unevenness)}</dd></div>
          <div><dt>Pauses</dt><dd>{analysis.hesitations.length}</dd></div>
        </dl>
        {#if mistakes.length}
          <ul class="mistakes">
            {#each mistakes as m}<li>{m}</li>{/each}
          </ul>
        {/if}
        {#if calibration}<p class="meta">{calibration}</p>{/if}
        <p class="legend">
          <span class="key ok"></span>right <span class="key timing"></span>early, late or cut short <span class="key wrong"></span>wrong note <span class="key missed"></span>missed
        </p>
      </section>
    {/if}

    {#if shownTries}
      <p class="meta streak">
        Clean in a row:
        {#each Array(STREAK_GOAL) as _, i}<span class={['pip', { on: i < streak }]}></span>{/each}
        {streak >= STREAK_GOAL ? ' — solid! Try it from memory next.' : ''}
        · {shownTries} {shownTries === 1 ? 'try' : 'tries'} this session
      </p>
    {/if}
  </section>
</div>

<style>
  .instructions {
    max-width: 60ch;
    margin: 0 0 1rem;
  }
  .sheet {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 0.5rem 1.25rem;
    margin-bottom: 1rem;
  }
  .live {
    margin-bottom: 1rem;
  }
  .feedback {
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel);
    padding: 1rem 1.25rem;
  }
  h3 {
    font-family: var(--serif);
    font-size: 1.35rem;
    margin: 0 0 0.4rem;
  }
  .tip {
    font-size: 1.05rem;
    margin: 0 0 0.9rem;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 2rem;
    margin: 0 0 0.8rem;
  }
  dt {
    color: var(--muted);
    font-size: 0.8rem;
  }
  dd {
    margin: 0;
    font-weight: 500;
  }
  .mistakes {
    margin: 0 0 0.8rem;
    padding-left: 1.2rem;
    list-style: disc;
    color: var(--muted);
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 0.35rem 0.6rem;
    flex-wrap: wrap;
    font-size: 0.8rem;
    color: var(--muted);
    margin: 0.6rem 0 0;
  }
  .key {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    display: inline-block;
  }
  .key.ok {
    background: var(--ok);
  }
  .key.timing {
    background: var(--warn);
  }
  .key.wrong {
    background: var(--bad);
  }
  .key.missed {
    background: var(--muted);
    opacity: 0.55;
  }
  .streak {
    margin-top: 1rem;
    display: flex;
    align-items: center;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  .pip {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    border: 1.5px solid var(--muted);
    display: inline-block;
  }
  .pip.on {
    background: var(--ok);
    border-color: var(--ok);
  }
</style>

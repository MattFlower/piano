<script lang="ts">
  import { onMount } from 'svelte';
  import { countIn } from './audio/click';
  import { module1, targetBpm, type Exercise } from './exercises/module1';
  import { GOAL, ladder, modeFor, streak, tempoFor, type Advance, type ItemProgress, type Mode, type Rating } from './lesson/engine';
  import { progress } from './lesson/progress.svelte';
  import type { PianoConnection } from './midi/connection.svelte';
  import { eventsToNotes, noteName, parse, pedalSpans, withPedal } from './midi/messages';
  import { TakeSegmenter, type RawTake } from './midi/segmenter';
  import { analyze, beatsText, offsetText, pauseWhere, wherePlayed, type Analysis } from './score/analyze';
  import type { Score } from './score/score';
  import ScoreView from './ui/ScoreView.svelte';
  import TimingChart from './ui/TimingChart.svelte';

  let { conn }: { conn: PianoConnection } = $props();

  type Phase = 'ready' | 'countin' | 'listening' | 'rate' | 'done';

  const exercises = module1;
  const units = [...new Set(exercises.map((e) => e.unit))];

  let exerciseId = $state(localStorage.getItem('practice.exercise') ?? exercises[0].id);
  let score = $state.raw<Score | null>(null);
  let phase = $state<Phase>('ready');
  let analysis = $state.raw<Analysis | null>(null);
  let rating = $state<Rating | null>(null);
  /** The mode, result and stage change of the latest attempt. */
  let last = $state.raw<{ mode: Mode; counted: boolean; bpm: number; advance: Advance | null } | null>(null);
  /** Progress as it was before the latest attempt: shown while the player rates it, so nothing gives the result away. */
  let before = $state.raw<ItemProgress | null>(null);
  /** The player chose to see the marked music after a Recall or Perform attempt. */
  let revealed = $state(false);
  /** The screen is dark for a performance. */
  let performing = $state(false);
  /** For a learned exercise: review with the music shown, or from memory. */
  let reviewMode = $state<'learn' | 'recall'>('recall');
  /** Keep clicking after the count-in. Only offered in Learn: Recall and Perform test the player's own beat. */
  let metronome = $state(localStorage.getItem('practice.metronome') === '1');
  /** The click is sounding now (count-in or metronome). */
  let clicking = $state(false);
  /** The metronome was going when the current take began. */
  let takeWithMetronome = false;
  /** Last time something happened, to stop a metronome nobody is playing along with. */
  let lastActivity = 0;

  const exercise = $derived(exercises.find((e) => e.id === exerciseId) ?? exercises[0]);
  const target = $derived(targetBpm(exercise));
  /** Progress for an exercise as it may be shown right now. */
  const shownItem = (e: Exercise) => (phase === 'rate' && before && e.id === exercise.id ? before : progress.item(e.id, targetBpm(e)));
  const item = $derived(shownItem(exercise));
  const stored = $derived(progress.item(exercise.id, target));
  /**
   * The mode the next attempt is played in. Before Perform starts, playing from memory is a warm-up.
   * Follows the progress as shown, so the screen doesn't change while the player rates an attempt.
   */
  const mode = $derived.by((): Mode => {
    if (item.stage === 'learned') return reviewMode;
    if (item.stage === 'perform') return performing ? 'perform' : 'recall';
    return modeFor(item.stage);
  });
  const bpm = $derived(tempoFor(item, target, mode));
  const steps = $derived(ladder(target));
  /** The music is visible: always in Learn, and after a Recall or Perform attempt if the player asks. */
  const showMusic = $derived(mode === 'learn' || (phase === 'done' && revealed));
  const detailed = $derived(last?.mode === 'learn' || revealed);
  // The tempo changes with the ladder, so the music is drawn without a tempo mark.
  const music = $derived(exercise.abc.replace(/^Q:.*\n/m, ''));
  const metronomeAllowed = $derived(mode === 'learn');

  // An attempt ends after a short silence once every written note has been played
  // (2½ beats at the asked tempo, at least 1.5 s). Before that, a pause to find the
  // next note is a hesitation, not the end: wait 5 s.
  let segmenter: TakeSegmenter | null = null;
  let bpmNow = 72;
  $effect(() => {
    bpmNow = bpm;
  });
  function newSegmenter() {
    if (!score) return;
    const written = score.notes.length;
    segmenter = new TakeSegmenter(finishAttempt, {
      idleMs: (played) => (played >= written ? Math.max(1500, 2.5 * (60000 / bpmNow)) : 5000),
    });
  }
  function onScore(s: Score) {
    score = s;
    newSegmenter();
  }

  /** The feedback on screen when the current take began, shown again if the take turns out to be a stray key. */
  let previous: Analysis | null = null;

  function resetAttempt() {
    stopCountIn();
    phase = 'ready';
    analysis = null;
    previous = null;
    last = null;
    revealed = false;
    newSegmenter(); // drop anything half played
  }

  function select(e: Exercise) {
    exerciseId = e.id;
    localStorage.setItem('practice.exercise', e.id);
    performing = false;
    reviewMode = 'recall';
    resetAttempt();
  }

  function finishAttempt(raw: RawTake) {
    if (!score) return;
    // A stray key or two isn't an attempt.
    if (raw.noteCount < Math.min(3, score.notes.length)) {
      analysis = previous;
      phase = previous ? 'done' : 'ready';
      return;
    }
    const asked = bpm;
    const m = mode;
    const a = analyze({ ...score, bpm: asked }, withPedal(eventsToNotes(raw.events, raw.durationMs), pedalSpans(raw.events, raw.durationMs)));
    before = $state.snapshot(stored) as ItemProgress;
    // Every attempt is recorded straight away, whether or not it gets rated.
    const out = progress.record(exercise.id, target, m, { clean: a.clean, tempoBpm: a.tempoBpm, correct: a.correct, total: a.total, metronome: takeWithMetronome });
    lastMetronome = takeWithMetronome;
    stopCountIn(); // the attempt is over: let the feedback be quiet
    last = { mode: m, counted: out.counted, bpm: asked, advance: out.advance };
    analysis = a;
    rating = null;
    revealed = false;
    phase = 'rate';
  }

  function rate(r: Rating) {
    if (phase !== 'rate') return;
    rating = r;
    progress.rate(exercise.id, r);
    finishRating();
  }

  function finishRating() {
    before = null;
    performing = false;
    phase = 'done';
  }

  let countInAbort: AbortController | null = null;
  let lastMetronome = false;
  function stopCountIn() {
    countInAbort?.abort();
    countInAbort = null;
    clicking = false;
  }
  function toggleMetronome() {
    metronome = !metronome;
    localStorage.setItem('practice.metronome', metronome ? '1' : '0');
    if (!metronome && clicking && phase !== 'countin') stopCountIn();
  }
  async function startCountIn() {
    if (!score) return;
    stopCountIn();
    if (phase === 'rate') finishRating();
    const abort = (countInAbort = new AbortController());
    phase = 'countin';
    analysis = null;
    previous = null;
    const beatsPerBar = Math.round(score.beatsPerBar);
    const keepGoing = metronome && metronomeAllowed;
    clicking = true;
    lastActivity = performance.now();
    await countIn(bpm, beatsPerBar, abort.signal, { keepGoing, beatsPerBar });
    if (!keepGoing && !abort.signal.aborted) clicking = false;
    if (!abort.signal.aborted && phase === 'countin') phase = 'ready';
  }

  function startPerformance() {
    resetAttempt();
    performing = true;
  }

  function cancelPerformance() {
    performing = false;
    resetAttempt();
  }

  function stepBack(to: 'learn' | 'recall') {
    progress.stepBack(exercise.id, target, to);
    performing = false;
    resetAttempt();
  }

  onMount(() => {
    const off = conn.onMessage((data, time) => {
      if (!segmenter) return;
      lastActivity = performance.now();
      const m = parse(data);
      if (m.kind === 'noteOn' && phase !== 'listening') {
        if (phase === 'rate') finishRating(); // playing again skips the rating
        takeWithMetronome = clicking && metronome && metronomeAllowed;
        previous = analysis;
        phase = 'listening';
        analysis = null;
        revealed = false;
      }
      segmenter.push(data, time);
    });
    const timer = setInterval(() => {
      const now = performance.now();
      segmenter?.tick(now);
      // A metronome left going with nobody playing stops after 20 seconds.
      if (clicking && phase !== 'countin' && phase !== 'listening' && now - lastActivity > 20000) stopCountIn();
    }, 100);
    return () => {
      off();
      clearInterval(timer);
      stopCountIn();
    };
  });

  /** A short label for the exercise list. */
  function badge(e: Exercise): string {
    const it = shownItem(e);
    if (it.stage === 'learned') return '✓';
    if (it.stage === 'recall') return 'recall';
    if (it.stage === 'perform') return 'perform';
    if (!it.attempts.length) return '';
    return `step ${it.rung + 1}/${ladder(targetBpm(e)).length}`;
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

  /** What the attempt did for progress, said once the player has rated it. */
  const progressNote = $derived.by(() => {
    if (!last || !analysis) return '';
    const adv = last.advance;
    if (adv?.kind === 'rung') return `Step complete! Next step: ♩ = ${adv.bpm}.`;
    if (adv?.kind === 'recall') return 'You can play it cleanly at full tempo. Next: Recall, with the music hidden.';
    if (adv?.kind === 'perform') return 'Three clean runs from memory! Next: Perform, one run with the screen dark.';
    if (adv?.kind === 'learned') return 'Learned ✓ Played cleanly with nothing on screen.';
    if (adv?.kind === 'back-to-recall') return 'Not clean this time, so back to Recall for now. Performing is the hardest test, and this is normal.';
    if (analysis.clean && !last.counted) return `Clean, but under this step's tempo (♩ = ${last.bpm}), so it doesn't count toward the three yet. Count me in helps.`;
    return '';
  });

  /** "2 early · 1 late", or that every note was on the beat. */
  const timingSummary = $derived.by(() => {
    if (!analysis || analysis.tempoBpm === null) return '—';
    const correct = analysis.outcomes.filter((o) => o.kind === 'correct');
    const early = correct.filter((o) => o.timing === 'early').length;
    const late = correct.filter((o) => o.timing === 'late').length;
    const parts = [early && `${early} early`, late && `${late} late`].filter(Boolean);
    const drift = analysis.drift ? (analysis.drift.endBpm > analysis.drift.startBpm ? 'sped up' : 'slowed down') : '';
    return [parts.length ? parts.join(' · ') : 'on the beat', drift].filter(Boolean).join(', ');
  });

  /** After timing trouble in Learn without the metronome, point to it. */
  const metronomeHint = $derived.by(() => {
    if (!analysis || !last || last.mode !== 'learn' || lastMetronome) return '';
    const offBeat = analysis.drift || analysis.outcomes.some((o) => o.kind === 'correct' && o.timing !== 'ok');
    return offBeat ? 'Try the metronome: switch it on, then Count me in, and it keeps the beat going while you play.' : '';
  });

  const mistakes = $derived.by(() => {
    if (!analysis || !score) return [];
    const list: string[] = [];
    if (analysis.drift) {
      const { startBpm, endBpm } = analysis.drift;
      list.push(`${endBpm > startBpm ? 'Sped up' : 'Slowed down'}: about ♩ = ${startBpm} in the first half, ♩ = ${endBpm} in the second`);
    }
    for (const o of analysis.outcomes) {
      if (o.kind === 'wrong') list.push(`Bar ${o.expected.bar}: ${noteName(o.played.pitch)} instead of ${noteName(o.expected.pitch)}`);
      else if (o.kind === 'missed') list.push(`Bar ${o.expected.bar}: missed ${noteName(o.expected.pitch)}`);
      else if (o.kind === 'correct') {
        const where = wherePlayed(o.expected, score);
        const at = `${where[0].toUpperCase()}${where.slice(1)}: ${noteName(o.expected.pitch)}`;
        if (o.timing !== 'ok') list.push(`${at} ${offsetText(o.offsetBeats)}`);
        if (o.short) list.push(`${at} cut short, held about ${beatsText(o.heldBeats)} of ${o.expected.beats}`);
      }
    }
    for (const h of analysis.hesitations) list.push(`Pause in ${pauseWhere(h, score!)} (about ${h.extraBeats} extra beats)`);
    if (analysis.extra) list.push(`${analysis.extra} extra note${analysis.extra > 1 ? 's' : ''}`);
    return list;
  });

  const stages = [
    { key: 'learn', label: 'Learn' },
    { key: 'recall', label: 'Recall' },
    { key: 'perform', label: 'Perform' },
    { key: 'learned', label: 'Learned' },
  ] as const;
  const stageIndex = (s: string) => stages.findIndex((x) => x.key === s);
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
      <div class="toolbar">
        <div>
          <h2>{exercise.title}</h2>
          <p class="meta">{score ? `${score.notes.length} notes · target ♩ = ${target}` : ''}</p>
        </div>
        <div class="actions">
          {#if metronomeAllowed}
            <button class={['quiet', 'toggle', { active: metronome }]} aria-pressed={metronome} onclick={toggleMetronome}>Metronome {metronome ? 'on' : 'off'}</button>
          {/if}
          {#if clicking && phase !== 'countin'}
            <button class="quiet" onclick={stopCountIn}>Stop metronome</button>
          {:else}
            <button class="quiet" onclick={startCountIn} disabled={phase === 'countin' || phase === 'listening'}>Count me in</button>
          {/if}
        </div>
      </div>

      <ol class="stages">
        {#each stages as s}
          <li class={{ current: stageIndex(s.key) === stageIndex(item.stage), past: stageIndex(s.key) < stageIndex(item.stage) }}>
            {s.label}{#if s.key === 'learn'}<span class="rungs">
                {#each steps as step, r}<span class={{ on: item.stage === 'learn' ? r === item.rung : true, past: item.stage !== 'learn' || r < item.rung }}>{step}</span>{/each}
              </span>{/if}
          </li>
        {/each}
      </ol>

      <div class="stage-note">
        {#if item.stage === 'learn'}
          <p>
            <strong>Learn</strong> · step {item.rung + 1} of {steps.length} · ♩ = {tempoFor(item, target, 'learn')}. Three clean runs in a row at this tempo or a little faster
            to move on. The metronome is allowed here, and those runs count.
          </p>
        {:else if item.stage === 'recall'}
          <p><strong>Recall</strong> · play it from memory, with the count-in but no metronome: the beat comes from you now. Three clean runs in a row to move on.</p>
          <button class="quiet" onclick={() => stepBack('learn')} disabled={phase === 'listening'}>Back to Learn (show the music)</button>
        {:else if item.stage === 'perform'}
          <p><strong>Perform</strong> · one clean run with the screen dark. Warm up from memory first if you like: that doesn't count.</p>
          <div class="actions">
            <button onclick={startPerformance} disabled={phase === 'listening' || conn.status !== 'connected'}>Start performance</button>
            <button class="quiet" onclick={() => stepBack('recall')} disabled={phase === 'listening'}>Back to Recall</button>
          </div>
        {:else}
          <p><strong>Learned ✓</strong>{item.learnedAt ? ` on ${new Date(item.learnedAt).toLocaleDateString()}` : ''}. Review it any time.</p>
          <div class="actions">
            <button class={['quiet', { active: reviewMode === 'recall' }]} onclick={() => ((reviewMode = 'recall'), resetAttempt())}>From memory</button>
            <button class={['quiet', { active: reviewMode === 'learn' }]} onclick={() => ((reviewMode = 'learn'), resetAttempt())}>With the music</button>
          </div>
        {/if}
      </div>

      {#if mode === 'learn'}
        <p class="instructions">{exercise.instructions}</p>
      {/if}

      <div class={['sheet', { hidden: !showMusic }]}>
        {#if !showMusic}
          <p class="hidden-note">The music is hidden. Play it from memory.</p>
        {/if}
        <div class="music">
          {#key exercise.id}
            <ScoreView abc={music} analysis={phase === 'done' && detailed ? analysis : null} onscore={onScore} />
          {/key}
        </div>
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
        {:else if clicking}
          <p><strong>Metronome on.</strong> Start whenever you're ready.</p>
        {:else if phase === 'done'}
          <p>Play it again whenever you're ready.</p>
        {:else}
          <p><strong>Play when ready.</strong> Listening starts with your first note.</p>
        {/if}
      </section>

      {#if phase === 'done' && analysis}
        <section class="feedback">
          {#if progressNote}<p class={['progress-note', { up: !!last?.advance && last.advance.kind !== 'back-to-recall' }]}>{progressNote}</p>{/if}
          <h3>{analysis.clean ? 'Clean run ✓' : `${analysis.correct} of ${analysis.total} notes right`}</h3>
          <p class="tip">{analysis.tip}</p>
          <dl>
            <div><dt>Notes</dt><dd>{analysis.correct}/{analysis.total}</dd></div>
            <div><dt>Your tempo</dt><dd>{analysis.tempoBpm ?? '—'}{analysis.tempoBpm ? ` bpm (asked ${last?.bpm})` : ''}</dd></div>
            <div><dt>Pulse</dt><dd>{steadiness(analysis.unevenness)}</dd></div>
            <div><dt>Timing</dt><dd>{timingSummary}</dd></div>
            <div><dt>Pauses</dt><dd>{analysis.hesitations.length}</dd></div>
          </dl>
          {#if detailed}
            {#if mistakes.length}
              <ul class="mistakes">
                {#each mistakes as m}<li>{m}</li>{/each}
              </ul>
            {/if}
            <p class="legend">
              <span class="key ok"></span>right <span class="key early"></span>early ◀ <span class="key late"></span>late ▶ <span class="key short"></span>cut short
              <span class="key wrong"></span>wrong note <span class="key missed"></span>missed
            </p>
            {#if score}<TimingChart {score} {analysis} />{/if}
          {:else}
            <button class="quiet" onclick={() => (revealed = true)}>Show where, on the music</button>
          {/if}
          {#if metronomeHint}<p class="meta">{metronomeHint}</p>{/if}
          {#if calibration}<p class="meta">{calibration}</p>{/if}
        </section>
      {/if}

      {#if item.stage === 'learn' || item.stage === 'recall'}
        <p class="meta streak">
          Clean in a row:
          {#each Array(GOAL) as _, i}<span class={['pip', { on: i < streak(item) }]}></span>{/each}
        </p>
      {/if}
      {#if progress.saveError}
        <p class="meta warn">Couldn't save progress: {progress.saveError}</p>
      {/if}
    </section>
  </div>

  {#if performing && phase !== 'done'}
    <div class="dark">
      {#if phase === 'rate'}
        <p><strong>How did that feel?</strong></p>
        <div class="actions">
          {#each ['rough', 'mostly', 'clean'] as const as r}
            <button class="quiet" onclick={() => rate(r)}>{ratingLabel[r]}</button>
          {/each}
        </div>
      {:else}
        <p>{phase === 'listening' ? 'Listening…' : phase === 'countin' ? 'Counting in…' : 'Play when ready.'}</p>
        <button class="quiet" onclick={cancelPerformance}>Cancel</button>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .instructions {
    max-width: 60ch;
    margin: 0 0 1rem;
  }
  .stages {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    list-style: none;
    padding: 0;
    margin: 0 0 0.6rem;
    font-size: 0.85rem;
  }
  .stages li {
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 0.2rem 0.7rem;
    color: var(--muted);
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .stages li.past {
    color: var(--ok);
    border-color: var(--ok);
  }
  .stages li.current {
    color: var(--ink);
    border-color: var(--ink);
    font-weight: 600;
  }
  .rungs {
    display: inline-flex;
    gap: 0.25rem;
    font-weight: 400;
  }
  .rungs span {
    opacity: 0.45;
  }
  .rungs span.past {
    opacity: 0.8;
  }
  .rungs span.on {
    opacity: 1;
    text-decoration: underline;
  }
  .stage-note {
    margin: 0 0 1rem;
  }
  .stage-note p {
    margin: 0 0 0.5rem;
    max-width: 65ch;
  }
  .actions .active {
    border-color: var(--ink);
  }
  .badge {
    font-size: 0.72rem;
    color: var(--muted);
    margin-left: 0.4rem;
  }
  .badge.done {
    color: var(--ok);
    font-size: 0.9rem;
  }
  .sheet {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 0.5rem 1.25rem;
    margin-bottom: 1rem;
  }
  /* Hidden music still renders (it defines what is expected), just out of sight. */
  .sheet.hidden .music {
    height: 0;
    overflow: hidden;
    visibility: hidden;
  }
  .hidden-note {
    color: var(--muted);
    margin: 1.5rem 0;
    text-align: center;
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
  .progress-note {
    margin: 0 0 0.6rem;
    font-weight: 500;
  }
  .progress-note.up {
    color: var(--ok);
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
  .key.early {
    background: var(--early);
  }
  .key.late {
    background: var(--late);
  }
  .key.short {
    background: var(--short);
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
  .warn {
    color: var(--bad);
  }
  /* Perform: nothing on screen but a dim word or two. */
  .dark {
    position: fixed;
    inset: 0;
    z-index: 10;
    background: #000;
    color: #6b6660;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
  }
  .dark p {
    margin: 0;
  }
  .dark button {
    color: #8a847c;
    border-color: #2a2826;
    background: transparent;
  }
</style>

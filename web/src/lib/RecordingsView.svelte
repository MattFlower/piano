<script lang="ts">
  import { onMount } from 'svelte';
  import type { PianoConnection } from './midi/connection.svelte';
  import { TakePlayer } from './midi/player';
  import { toMidiFile } from './midi/smf';
  import type { Take, TimedEvent } from './midi/types';
  import { isNativeApp, native } from './native';
  import type { Recorder } from './recorder.svelte';
  import PianoRoll from './ui/PianoRoll.svelte';
  import { clock, when } from './ui/format';
  import sample from './midi/fixtures/p125-session.json';

  let { conn, recorder }: { conn: PianoConnection; recorder: Recorder } = $props();

  const player = new TakePlayer((d, ts) => conn.send(d, ts));
  let selectedId = $state<string | null>(null);
  let playingId = $state<string | null>(null);
  let position = $state<number | null>(null);
  let pxPerSec = $state(120);
  const showDemo = new URLSearchParams(location.search).has('demo');

  const selected = $derived(recorder.takes.find((t) => t.id === selectedId) ?? recorder.takes[0] ?? null);

  onMount(() => {
    recorder.onSaved = (take) => {
      if (!playingId) selectedId = take.id;
    };
    return () => {
      recorder.onSaved = null;
      player.stop();
    };
  });

  function play(take: Take) {
    if (playingId) player.stop();
    playingId = take.id;
    recorder.paused = true; // don't record our own playback
    player.play(take.events, take.durationMs, () => {
      playingId = null;
      position = null;
      recorder.paused = false;
    });
    const frame = () => {
      if (!player.playing) return;
      position = player.position();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  async function download(take: Take) {
    const bytes = toMidiFile(take.events);
    const d = new Date(take.startedAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    const name = `take-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.mid`;
    if (native) {
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const base64 = btoa(binary);
      const saved = await native.postMessage({ kind: 'export.save', name, base64 });
      alert(`Saved ${saved} to Files › On My iPad › Piano Coach › Exports.`);
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/midi' }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function remove(take: Take) {
    if (!confirm(`Delete the take from ${when(take.startedAt)}?`)) return;
    if (playingId === take.id) player.stop();
    const i = recorder.takes.findIndex((t) => t.id === take.id);
    await recorder.remove(take.id);
    selectedId = recorder.takes[Math.min(i, recorder.takes.length - 1)]?.id ?? null;
  }

  function addSample() {
    const events = sample.events as TimedEvent[];
    void recorder.save(
      {
        startTime: performance.now() - 7000,
        events,
        noteCount: events.filter((e) => e.data[0] === 0x90 && e.data[2] > 0).length,
        durationMs: events.at(-1)!.t,
      },
      'Sample (recorded 2026-12-25)',
    );
  }

</script>

<section class={["live", { on: recorder.recording }]}>
  {#if playingId}
    <p><strong>Playing back through the piano.</strong> Recording pauses while it plays.</p>
  {:else if recorder.recording}
    <p><span class="rec"></span><strong>Recording</strong> · {recorder.liveNotes} notes · {clock(recorder.liveMs)}</p>
    <button class="quiet" onclick={() => recorder.finish()}>Finish take now</button>
  {:else if conn.status === 'connected'}
    <p><strong>Just play.</strong> Everything you play is saved. A take ends after {recorder.idleMs / 1000} seconds of silence.</p>
  {:else}
    <p>Connect the piano to start recording.</p>
  {/if}
</section>

<div class="layout">
  <aside>
    <h2>Takes <span class="count">{recorder.takes.length}</span></h2>
    {#if recorder.takes.length === 0}
      <p class="empty">No takes yet. Play something and it will show up here.</p>
    {/if}
    <ul>
      {#each recorder.takes as take (take.id)}
        <li>
          <button class={["take", { active: take.id === selected?.id }]} onclick={() => (selectedId = take.id)}>
            <span class="when">{when(take.startedAt)}</span>
            <span class="meta">{clock(take.durationMs)} · {take.noteCount} notes{playingId === take.id ? ' · ▶' : ''}</span>
          </button>
        </li>
      {/each}
    </ul>
    {#if showDemo}
      <button class="quiet" onclick={addSample}>Add sample take</button>
    {/if}
  </aside>

  <section class="detail">
    {#if selected}
      <div class="toolbar">
        <div>
          <h2>{when(selected.startedAt)}</h2>
          <p class="meta">{clock(selected.durationMs)} · {selected.noteCount} notes · {selected.deviceName}</p>
        </div>
        <div class="actions">
          {#if playingId === selected.id}
            <button onclick={() => player.stop()}>■ Stop</button>
          {:else}
            <button onclick={() => play(selected)} disabled={!conn.output} title={conn.output ? '' : 'Connect the piano to play back'}>▶ Play through piano</button>
          {/if}
          <button class="quiet" onclick={() => download(selected)}>{isNativeApp ? 'Export .mid' : 'Download .mid'}</button>
          <button class="quiet danger" onclick={() => remove(selected)}>Delete</button>
        </div>
      </div>
      <PianoRoll take={selected} position={playingId === selected.id ? position : null} {pxPerSec} />
      <label class="zoom">
        Zoom <input type="range" min="20" max="400" step="10" bind:value={pxPerSec} />
      </label>
    {:else}
      <p class="empty">Select a take to see it.</p>
    {/if}
  </section>
</div>

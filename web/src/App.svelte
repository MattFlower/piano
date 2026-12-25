<script lang="ts">
  import { onMount } from 'svelte';
  import { PianoConnection } from './lib/midi/connection.svelte';
  import { TakePlayer } from './lib/midi/player';
  import { TakeSegmenter, type RawTake } from './lib/midi/segmenter';
  import { toMidiFile } from './lib/midi/smf';
  import type { Take, TimedEvent } from './lib/midi/types';
  import { createTakeStore } from './lib/storage/takes';
  import { isNativeApp, native } from './lib/native';
  import PianoRoll from './lib/ui/PianoRoll.svelte';
  import sample from './lib/midi/fixtures/p125-session.json';

  const IDLE_MS = 5000;
  const conn = new PianoConnection();
  const store = createTakeStore();
  const player = new TakePlayer((d, ts) => conn.send(d, ts));

  let takes = $state<Take[]>([]);
  let selectedId = $state<string | null>(null);
  let recording = $state(false);
  let liveNotes = $state(0);
  let liveMs = $state(0);
  let playingId = $state<string | null>(null);
  let position = $state<number | null>(null);
  let pxPerSec = $state(120);
  const showDemo = new URLSearchParams(location.search).has('demo');

  const selected = $derived(takes.find((t) => t.id === selectedId) ?? null);

  async function saveTake(raw: RawTake, deviceName = conn.deviceName) {
    const take: Take = {
      id: crypto.randomUUID(),
      startedAt: Math.round(performance.timeOrigin + raw.startTime),
      durationMs: raw.durationMs,
      noteCount: raw.noteCount,
      deviceName,
      events: raw.events,
    };
    await store.put(take);
    takes = [take, ...takes];
    if (!playingId) selectedId = take.id;
  }

  const segmenter = new TakeSegmenter((raw) => void saveTake(raw), { idleMs: IDLE_MS });

  onMount(() => {
    store.list().then((all) => {
      takes = all;
      selectedId ??= all[0]?.id ?? null;
    });

    // Connect straight away in the iPad app, or if MIDI permission was granted before.
    if (isNativeApp) void conn.connect();
    else navigator.permissions
      ?.query({ name: 'midi' as PermissionName })
      .then((p) => {
        if (p.state === 'granted') void conn.connect();
      })
      .catch(() => {});

    const off = conn.onMessage((data, time) => {
      if (playingId) return; // don't record our own playback
      segmenter.push(data, time);
    });

    const timer = setInterval(() => {
      const now = performance.now();
      segmenter.tick(now);
      recording = segmenter.recording;
      liveNotes = segmenter.noteCount;
      liveMs = segmenter.elapsed(now);
    }, 200);

    const flush = () => segmenter.finish();
    window.addEventListener('pagehide', flush);
    return () => {
      off();
      clearInterval(timer);
      window.removeEventListener('pagehide', flush);
      player.stop();
    };
  });

  function play(take: Take) {
    if (playingId) player.stop();
    playingId = take.id;
    player.play(take.events, take.durationMs, () => {
      playingId = null;
      position = null;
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
    await store.delete(take.id);
    const i = takes.findIndex((t) => t.id === take.id);
    takes = takes.filter((t) => t.id !== take.id);
    if (selectedId === take.id) selectedId = takes[Math.min(i, takes.length - 1)]?.id ?? null;
  }

  function addSample() {
    const events = sample.events as TimedEvent[];
    void saveTake(
      {
        startTime: performance.now() - 7000,
        events,
        noteCount: events.filter((e) => e.data[0] === 0x90 && e.data[2] > 0).length,
        durationMs: events.at(-1)!.t,
      },
      'Sample (recorded 2026-12-25)',
    );
  }

  function clock(ms: number) {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function when(epoch: number) {
    const d = new Date(epoch);
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d.toDateString() === today.toDateString()) return `Today ${time}`;
    if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
    return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
  }

  const statusText = $derived.by(() => {
    switch (conn.status) {
      case 'idle':
        return 'Not connected';
      case 'unsupported':
        return 'This browser has no MIDI support — use Chrome';
      case 'requesting':
        return 'Asking for MIDI permission…';
      case 'denied':
        return 'MIDI permission was refused';
      case 'waiting':
        return 'Waiting for the piano — check the USB cable and power';
      case 'connected':
        return conn.sensed && !conn.heartbeat ? `${conn.deviceName} — not responding` : `${conn.deviceName} connected`;
    }
  });
  const statusTone = $derived(
    conn.status === 'connected' ? (conn.sensed && !conn.heartbeat ? 'warn' : 'ok') : conn.status === 'idle' || conn.status === 'requesting' ? 'idle' : 'warn',
  );
</script>

<header>
  <h1>Piano Coach <span>Recorder</span></h1>
  <div class="status {statusTone}">
    <span class="dot"></span>{statusText}
    {#if conn.status === 'idle' || conn.status === 'denied'}
      <button onclick={() => conn.connect()}>Connect to piano</button>
    {/if}
  </div>
</header>

<main>
  <section class={["live", { on: recording }]}>
    {#if playingId}
      <p><strong>Playing back through the piano.</strong> Recording pauses while it plays.</p>
    {:else if recording}
      <p><span class="rec"></span><strong>Recording</strong> · {liveNotes} notes · {clock(liveMs)}</p>
      <button class="quiet" onclick={() => segmenter.finish()}>Finish take now</button>
    {:else if conn.status === 'connected'}
      <p><strong>Just play.</strong> Everything you play is saved. A take ends after {IDLE_MS / 1000} seconds of silence.</p>
    {:else}
      <p>Connect the piano to start recording.</p>
    {/if}
  </section>

  <div class="layout">
    <aside>
      <h2>Takes <span class="count">{takes.length}</span></h2>
      {#if takes.length === 0}
        <p class="empty">No takes yet. Play something and it will show up here.</p>
      {/if}
      <ul>
        {#each takes as take (take.id)}
          <li>
            <button class={["take", { active: take.id === selectedId }]} onclick={() => (selectedId = take.id)}>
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
</main>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
    padding: 1.25rem 2rem;
    border-bottom: 1px solid var(--line);
  }
  h1 {
    font-family: var(--serif);
    font-weight: 600;
    font-size: 1.5rem;
    margin: 0;
  }
  h1 span {
    color: var(--muted);
    font-weight: 400;
  }
  .status {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.9rem;
    color: var(--muted);
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--muted);
  }
  .status.ok .dot {
    background: var(--ok);
  }
  .status.warn .dot {
    background: var(--warn);
  }
  main {
    padding: 1.5rem 2rem 3rem;
    max-width: 1200px;
    margin: 0 auto;
  }
  .live {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.9rem 1.2rem;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel);
    margin-bottom: 1.5rem;
  }
  .live p {
    margin: 0;
  }
  .live.on {
    border-color: var(--accent);
  }
  .rec {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--accent);
    margin-right: 0.5rem;
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.3;
    }
  }
  .layout {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    gap: 1.5rem;
    align-items: start;
  }
  @media (max-width: 760px) {
    .layout {
      grid-template-columns: 1fr;
    }
  }
  h2 {
    font-family: var(--serif);
    font-size: 1.1rem;
    font-weight: 600;
    margin: 0 0 0.6rem;
  }
  .count {
    color: var(--muted);
    font-weight: 400;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0 0 1rem;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .take {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0.55rem 0.75rem;
    border: none;
    background: transparent;
    color: var(--ink);
    border-radius: 8px;
  }
  .take:hover {
    background: var(--hover);
  }
  .take.active {
    background: var(--panel);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .when {
    font-weight: 500;
  }
  .meta {
    color: var(--muted);
    font-size: 0.85rem;
    margin: 0;
  }
  .empty {
    color: var(--muted);
  }
  .toolbar {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 0.75rem;
  }
  .toolbar h2 {
    margin: 0;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-top: 0.6rem;
    color: var(--muted);
    font-size: 0.85rem;
  }
</style>

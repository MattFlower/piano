<script lang="ts">
  import { onMount } from 'svelte';
  import { PianoConnection } from './lib/midi/connection.svelte';
  import { progress } from './lib/lesson/progress.svelte';
  import { isNativeApp } from './lib/native';
  import PracticeView from './lib/PracticeView.svelte';
  import { Recorder } from './lib/recorder.svelte';
  import RecordingsView from './lib/RecordingsView.svelte';
  import TodayView from './lib/TodayView.svelte';
  import { createTakeStore } from './lib/storage/takes';

  const conn = new PianoConnection();
  const recorder = new Recorder(conn, createTakeStore());
  let view = $state<'today' | 'practice' | 'recordings'>('today');

  onMount(() => {
    void progress.load();
    // Connect straight away in the iPad app, or if MIDI permission was granted before.
    if (isNativeApp) void conn.connect();
    else
      navigator.permissions
        ?.query({ name: 'midi' as PermissionName })
        .then((p) => {
          if (p.state === 'granted') void conn.connect();
        })
        .catch(() => {});
    return recorder.start();
  });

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
  <h1>Piano Coach</h1>
  <nav>
    <button class={{ active: view === 'today' }} onclick={() => (view = 'today')}>Today</button>
    <button class={{ active: view === 'practice' }} onclick={() => (view = 'practice')}>Practice</button>
    <button class={{ active: view === 'recordings' }} onclick={() => (view = 'recordings')}>
      Recordings{#if recorder.recording}<span class="rec-dot" title="Recording"></span>{/if}
    </button>
  </nav>
  <div class="status {statusTone}">
    <span class="dot"></span>{statusText}
    {#if conn.status === 'idle' || conn.status === 'denied'}
      <button onclick={() => conn.connect()}>Connect to piano</button>
    {/if}
  </div>
</header>

<main>
  {#if view === 'today'}
    <TodayView {conn} />
  {:else if view === 'practice'}
    <PracticeView {conn} />
  {:else}
    <RecordingsView {conn} {recorder} />
  {/if}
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

  nav {
    display: flex;
    gap: 0.25rem;
    margin-right: auto;
    margin-left: 1.5rem;
  }
  nav button {
    background: transparent;
    color: var(--muted);
    border: none;
    padding: 0.4rem 0.8rem;
  }
  nav button.active {
    color: var(--ink);
    background: var(--hover);
  }
  .rec-dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-left: 0.4rem;
    border-radius: 50%;
    background: var(--accent);
    vertical-align: middle;
  }
</style>

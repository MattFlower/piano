import { ACTIVE_SENSING } from './messages';

export type ConnectionStatus = 'idle' | 'unsupported' | 'requesting' | 'denied' | 'waiting' | 'connected';

const PIANO_NAME = /digital piano|p-?125|yamaha|clavinova/i;

/**
 * Finds the piano through the standard Web MIDI API and keeps track of it.
 * In Chrome that API is built in; inside the iPad app the native shell provides it.
 */
export class PianoConnection {
  status = $state<ConnectionStatus>('idle');
  deviceName = $state('');
  /** True while the piano's active-sensing heartbeat keeps arriving. */
  heartbeat = $state(false);
  /** Whether a heartbeat has ever arrived (not every browser passes it through). */
  sensed = $state(false);

  private access: MIDIAccess | null = null;
  private input: MIDIInput | null = null;
  output = $state.raw<MIDIOutput | null>(null);
  private lastSense = 0;
  private listeners = new Set<(data: Uint8Array, time: number) => void>();

  onMessage(fn: (data: Uint8Array, time: number) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async connect(): Promise<void> {
    if (!navigator.requestMIDIAccess) {
      this.status = 'unsupported';
      return;
    }
    this.status = 'requesting';
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch {
      this.status = 'denied';
      return;
    }
    this.access.onstatechange = () => this.pickPorts();
    this.pickPorts();
    setInterval(() => (this.heartbeat = performance.now() - this.lastSense < 1000), 250);
  }

  private pickPorts(): void {
    if (!this.access) return;
    const pick = <T extends MIDIPort>(ports: Iterable<T>) => {
      const live = [...ports].filter((p) => p.state === 'connected');
      return live.find((p) => PIANO_NAME.test(p.name ?? '')) ?? live[0] ?? null;
    };
    const input = pick(this.access.inputs.values());
    const output = pick(this.access.outputs.values());

    if (input !== this.input) {
      if (this.input) this.input.onmidimessage = null;
      this.input = input;
      if (input) {
        input.onmidimessage = (e) => {
          if (!e.data) return;
          if (e.data[0] === ACTIVE_SENSING) {
            this.lastSense = performance.now();
            this.sensed = true;
            return;
          }
          for (const fn of this.listeners) fn(e.data, e.timeStamp);
        };
      }
    }
    this.output = output;
    this.deviceName = input?.name ?? '';
    this.status = input ? 'connected' : 'waiting';
  }

  /** Send to the piano. `timestamp` is on the performance.now() clock. */
  send(data: number[], timestamp?: number): void {
    this.output?.send(data, timestamp);
  }
}

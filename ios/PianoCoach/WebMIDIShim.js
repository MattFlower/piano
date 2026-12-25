// Injected into the page by the iPad app before any page script runs.
// Provides the standard Web MIDI API (navigator.requestMIDIAccess), backed by
// CoreMIDI through the native "native" message handler, so the same web code
// runs in Chrome on the Mac and inside the iPad app.
(() => {
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native;
  if (!handler || navigator.requestMIDIAccess) return;
  const post = (message) => handler.postMessage(message);

  // Native times are "host ms" (mach time). offset = hostMs - performance.now().
  let offset = 0;
  async function calibrate() {
    let bestRoundTrip = Infinity;
    for (let i = 0; i < 8; i++) {
      const t0 = performance.now();
      const host = await post({ kind: 'midi.now' });
      const t1 = performance.now();
      if (t1 - t0 < bestRoundTrip) {
        bestRoundTrip = t1 - t0;
        offset = host - (t0 + t1) / 2;
      }
    }
  }

  function makeEvent(type, props) {
    const ev = new Event(type);
    for (const [k, v] of Object.entries(props)) Object.defineProperty(ev, k, { value: v });
    return ev;
  }

  class Port extends EventTarget {
    constructor(info, type) {
      super();
      this.id = info.id;
      this.name = info.name;
      this.manufacturer = info.manufacturer || '';
      this.version = '';
      this.type = type;
      this.state = 'connected';
      this.connection = 'open';
      this.onstatechange = null;
    }
    open() { return Promise.resolve(this); }
    close() { return Promise.resolve(this); }
  }

  class Input extends Port {
    constructor(info) { super(info, 'input'); this.onmidimessage = null; }
    _deliver(bytes, timeStamp) {
      const ev = makeEvent('midimessage', { data: new Uint8Array(bytes), timeStamp });
      if (typeof this.onmidimessage === 'function') this.onmidimessage(ev);
      this.dispatchEvent(ev);
    }
  }

  class Output extends Port {
    constructor(info) { super(info, 'output'); }
    send(data, timestamp) {
      const at = timestamp && timestamp > performance.now() ? timestamp + offset : 0;
      post({ kind: 'midi.send', port: this.id, data: Array.from(data), at });
    }
    clear() {}
  }

  class Access extends EventTarget {
    constructor() {
      super();
      this.inputs = new Map();
      this.outputs = new Map();
      this.sysexEnabled = false;
      this.onstatechange = null;
    }
  }

  const access = new Access();

  function sync(map, infos, Kind) {
    const seen = new Set();
    for (const info of infos) {
      seen.add(info.id);
      if (!map.has(info.id)) {
        const port = new Kind(info);
        map.set(info.id, port);
        fireState(port);
      }
    }
    for (const [id, port] of map) {
      if (!seen.has(id)) {
        map.delete(id);
        port.state = 'disconnected';
        port.connection = 'closed';
        fireState(port);
      }
    }
  }

  function fireState(port) {
    const ev = makeEvent('statechange', { port });
    if (typeof access.onstatechange === 'function') access.onstatechange(ev);
    access.dispatchEvent(ev);
    if (typeof port.onstatechange === 'function') port.onstatechange(ev);
  }

  function applyPorts(list) {
    sync(access.inputs, list.inputs, Input);
    sync(access.outputs, list.outputs, Output);
  }

  // Called by the app.
  window.__nativeMidi = {
    receive(portId, messages) {
      const input = access.inputs.get(portId);
      if (!input) return;
      for (const m of messages) {
        const ts = m[0] ? m[0] - offset : performance.now();
        input._deliver(m.slice(1), ts);
      }
    },
    ports: applyPorts,
  };

  let ready = null;
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: () =>
      (ready ??= (async () => {
        await calibrate();
        applyPorts(await post({ kind: 'midi.ports' }));
        return access;
      })()),
  });
})();

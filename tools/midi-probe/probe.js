// Milestone 0: check that we can talk to the Yamaha P-125 over USB MIDI.
// - lists MIDI ports
// - prints every incoming event (notes, velocity, pedal, other controls)
// - plays a short C-E-G-C arpeggio *through the piano* to test MIDI out
// - writes everything to a JSONL log so we can inspect it afterwards
//
// Usage: npm run probe            (auto-picks a port that looks like the piano)
//        npm run probe -- 1       (use input/output port number 1)

import midi from '@julusian/midi';
import { createWriteStream } from 'node:fs';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`; // 60 = C4 = middle C

const input = new midi.Input();
const output = new midi.Output();

function listPorts(dev, label) {
  const names = [];
  for (let i = 0; i < dev.getPortCount(); i++) names.push(dev.getPortName(i));
  console.log(`${label}:`, names.length ? '' : '(none)');
  names.forEach((n, i) => console.log(`  [${i}] ${n}`));
  return names;
}

const inNames = listPorts(input, 'MIDI inputs');
const outNames = listPorts(output, 'MIDI outputs');

const looksLikePiano = (n) => /p-?125|digital piano|yamaha/i.test(n);
const arg = process.argv[2];
const inIdx = arg !== undefined ? Number(arg) : inNames.findIndex(looksLikePiano);
const outIdx = arg !== undefined ? Number(arg) : outNames.findIndex(looksLikePiano);

if (inIdx < 0 || inIdx >= inNames.length) {
  console.error('\nNo piano input found. Is the USB cable plugged into the "USB TO HOST" port and the piano on?');
  console.error('If it is listed above under another name, run: npm run probe -- <number>');
  process.exit(1);
}

const logPath = `probe-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
const log = createWriteStream(logPath);
const start = process.hrtime.bigint();
const ms = () => Number(process.hrtime.bigint() - start) / 1e6;
let sawHeartbeat = false;
const down = new Map(); // note -> time it went down, to report how long it was held

input.on('message', (_delta, bytes) => {
  const t = ms();
  const [status, d1, d2] = bytes;
  if (status === 0xfe) {
    // Active sensing: the P-125 sends this ~5×/s while connected. Use it as a heartbeat.
    if (!sawHeartbeat) console.log('Piano heartbeat OK: the laptop is receiving from the piano.');
    sawHeartbeat = true;
    return;
  }
  log.write(JSON.stringify({ t, bytes }) + '\n');
  const type = status & 0xf0;
  const ch = (status & 0x0f) + 1;
  const ts = (t / 1000).toFixed(3).padStart(8);

  if (type === 0x90 && d2 > 0) {
    down.set(d1, t);
    console.log(`${ts}s  note ON   ${noteName(d1).padEnd(4)} (#${d1})  velocity ${d2}`);
  } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
    const held = down.has(d1) ? `  held ${Math.round(t - down.get(d1))} ms` : '';
    down.delete(d1);
    console.log(`${ts}s  note off  ${noteName(d1).padEnd(4)} (#${d1})${held}`);
  } else if (type === 0xb0) {
    const what = { 64: 'sustain pedal', 66: 'sostenuto pedal', 67: 'soft pedal', 7: 'volume' }[d1] ?? `control #${d1}`;
    console.log(`${ts}s  ${what} = ${d2}  (ch ${ch})`);
  } else if (type === 0xc0) {
    console.log(`${ts}s  voice change → program ${d1}  (ch ${ch})`);
  } else {
    console.log(`${ts}s  other: ${bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
  }
});

input.ignoreTypes(true, true, false); // keep active sensing as a heartbeat
input.openPort(inIdx);
console.log(`\nListening on [${inIdx}] ${inNames[inIdx]}  — logging to ${logPath}`);

if (outIdx >= 0 && outIdx < outNames.length) {
  output.openPort(outIdx);
  console.log(`Sending test arpeggio to [${outIdx}] ${outNames[outIdx]} in 1 second… (the piano should play C-E-G-C)`);
  const notes = [60, 64, 67, 72];
  notes.forEach((n, i) => {
    setTimeout(() => output.sendMessage([0x90, n, 70]), 1000 + i * 300);
    setTimeout(() => output.sendMessage([0x80, n, 0]), 1000 + i * 300 + 280);
  });
  setTimeout(() => console.log('\nNow play something: a few notes, a chord, soft and loud, and press the sustain pedal. Ctrl+C to quit.\n'), 2400);
} else {
  console.log('No piano output port found, so skipping the MIDI-out test.');
  console.log('\nPlay something. Ctrl+C to quit.\n');
}

process.on('SIGINT', () => {
  input.closePort();
  if (output.isPortOpen()) output.closePort();
  log.end(() => {
    console.log(`\nSaved ${logPath}`);
    process.exit(0);
  });
});

# Yamaha P-125: observed MIDI behavior

Measured on 2026-12-25 with `tools/midi-probe`, Mac over USB (USB-B → USB-A → USB-C adapter chain works).

| What | Observed | What it means for the app |
|---|---|---|
| Port name | `Digital Piano` (both input and output) | Pick the port by name; fall back to asking the user. |
| Note on | `90 nn vv`, channel 1 | Channel 1 only. |
| Note off | `80 nn 40`: a real note-off, release velocity always 64 | No release-velocity information; use only the note-off time. |
| Velocity range | 1 (very soft) to ~85 (loud) in casual playing | Don't judge loudness on the absolute 0–127 scale. **Calibrate per player** (soft/loud test) and compare relative to that range. The piano's touch setting changes this too. |
| Chord spread | 3-note chord onsets within ~20 ms | Group notes within ~40 ms as one chord. |
| Fast repeats | ~150–170 ms between notes, timing clean | Timing resolution is plenty for rhythm analysis. |
| Active sensing | `FE` about 5×/s while connected | Use it as a **connection heartbeat**: show "piano disconnected" if it stops for >1 s. Web MIDI delivers it too; RtMidi ignores it by default. |
| MIDI out | Notes sent to the piano play in its own voice | Ear training and demos can play through the piano. |
| Sustain pedal | Not tested yet (pedal broken; replacement arriving ~2026-12-27) | Expect `B0 40 vv` (CC64). Check whether it sends on/off (0/127) only or half-pedal values. |
| Voice change | Not seen | Unknown whether the panel sends program changes; not needed. |

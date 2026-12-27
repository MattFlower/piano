# Piano Coach — Design

A free, self-hosted piano teacher for a returning adult beginner on a Yamaha P-125.

## The one goal

**Build skill that still works when the screen is off.**

Apps like Rocksmith, Synthesia and Simply Piano give constant live cues, such as a scrolling "note highway". You play well while the screen is there and poorly without it. Motor-learning research explains this (the *guidance hypothesis*, below). So this app is a **coach that listens, not a game that leads**.

The progress measure that matters is: *played correctly, from memory or from standard notation, a day or more later, without live feedback.*

## Research basis → design rules

| # | Finding | Source | Rule for the app |
|---|---|---|---|
| 1 | Feedback that is constant and live makes you depend on it, and skill drops when it is taken away | Salmoni, Schmidt & Walter 1984; Winstein & Schmidt 1990 | No live note-by-note cues. Feedback comes **after** each attempt and **fades** as an item matures. |
| 2 | Recalling material builds memory better than re-reading it | Roediger & Karpicke 2006; Bjork, "desirable difficulties" | **Recall mode** hides the music. Pieces must be played from memory to graduate. |
| 3 | Spaced practice beats massed practice | Cepeda et al. 2006 | Every skill, passage and piece is a scheduled review item (FSRS algorithm). |
| 4 | Mixed practice beats blocked practice, even though blocked feels better | Shea & Morgan 1979; Abushanab & Bishara 2013 (piano melodies) | Daily sessions shuffle short items. Show the learner this effect so the harder feel isn't discouraging. |
| 5 | Top pianists fix errors right away, slow down, and repeat until correct several times in a row | Duke, Simmons & Cash 2009 | Work in chunks, with a tempo ladder, and require **correct ×3 in a row** before speeding up. Errors trigger "slow down and isolate," not "keep going." |
| 6 | Sleep consolidates motor skills | Walker et al. 2002 | Short daily sessions. Mastery counts only when retention holds on a later day. |
| 7 | Sight-reading is its own skill and needs a steady supply of new material | Sight-reading literature (e.g. Mishra 2014 meta-analysis) | Generated sight-reading at the learner's level, with a steady pulse and **no stopping**. Score continuity over perfection. |
| 8 | Focusing on the sound (an external focus) beats focusing on body movements | Wulf (review 2013) | Prompts are about the sound ("even", "legato", "louder on the downbeat"), not body parts. |
| 9 | Self-assessment before feedback, and learner-chosen feedback, improve learning | Chiviacowsky & Wulf 2002 | Ask "how did that go?" before showing results. The learner can ask for detail. |
| 10 | Understanding structure (chords, intervals, patterns) lets you chunk music | Chunking / expertise research; Kodály, Suzuki "sound before symbol" | Teach harmony alongside pieces. Ear work includes echoing phrases, then playing by ear. |

## Musical scope

The learner likes a mix: **classical, boogie-woogie, alternative rock**, and more.

- **Classical:** public-domain teaching repertoire (Türk *Handstücke*, Gurlitt, Czerny, easy Bach and Beethoven), from IMSLP and Mutopia or authored by us.
- **Boogie / blues:** learned as *patterns*, such as the 12-bar form, the left-hand 5–6 shuffle and walking bass. Styles and progressions aren't copyrightable, and early recordings and compositions from 1928 and before are in the US public domain.
- **Rock / pop:** chord progressions (I–V–vi–IV and others), lead-sheet reading and accompaniment patterns. Copyrighted songs can be bought later and imported (MusicXML).
- Lessons are supplied by the app. Buying music is optional and comes later.

## Modes

1. **Learn:** standard notation for one chunk at a time, a tempo ladder, and correct ×3 to advance. After each attempt, mistakes are marked on the score.
2. **Recall:** the music is hidden. Play from memory, then see where you drifted.
3. **Perform (screen off):** the app only records, with one summary at the end. This is the skill test.
4. **Sight-read:** a new generated passage. A count-in, then no stopping.
5. **Ear:** the **piano itself** plays a phrase (MIDI sent to the P-125) and you play it back. This grows into finding chords by ear.
6. **Free play:** always recorded. Noodle freely, and nothing is scored.

### Feedback fading, per item
`detailed (note-level marks)` → `summary (a few numbers and one tip)` → `screen-off (perform, then verdict)` → `retention check on a later day`

## Daily session (default 30 min, adjustable)

| Block | Min | Content |
|---|---|---|
| Warm-up / technique | 4 | Due scales, five-finger patterns and arpeggios |
| New material | 8 | One new chunk, Learn mode |
| Spaced review | 7 | Due items, shuffled, mostly Recall mode |
| Sight-reading | 5 | 2–4 new passages |
| Ear | 3 | Echo phrases |
| Perform | 3 | One piece, screen off |

The app builds the session from the scheduler. If the learner wants to stop early, the session is ordered so the most valuable work comes first.

## Module 1 — Foundations (about 4–6 weeks at 30 min/day)

Goal: read and play simple two-hand music in C and G positions, keep a steady pulse, and play a 12-bar boogie, all without the screen.

**Unit 1 — Geography & pulse**
- Find any note using the black-key groups. Prompts are note *names*, then the same prompts with eyes closed.
- Finger numbers, posture, curved hand shape.
- A steady pulse on one note: quarter and half notes against a count-in, then without one.
- Ear: echo 1–2 note patterns.

**Unit 2 — Reading landmarks**
- Grand staff landmarks: middle C, treble G, bass F. Read by intervals (step, skip, repeat), not by naming every note.
- Rhythm: whole, half, dotted half and quarter notes; 4/4 and 3/4; counting aloud.
- C position with hands separate, then together.
- Pieces: authored études, *Ode to Joy* (right hand), folk tunes.
- Sight-reading: 4-bar passages in C position.

**Unit 3 — Harmony & scales**
- I, IV and V in C; melody with a simple left hand (roots, then fifths).
- G position.
- C major scale, one octave, hands separate, thumb under. (This was learned 40 years ago, so it may come back fast.)
- Eighth notes.
- Pieces: *Ode to Joy* with both hands; an easy Türk piece.
- Ear: echo 3–5 note phrases.

**Unit 4 — Blues, boogie & rock**
- 12-bar blues in C. Left hand: open fifths, then the **5–6 shuffle** (the classic boogie and rock'n'roll bass).
- Swing eighths versus straight eighths.
- Right hand: held chords, then a simple riff on 3–4 notes of the C blues scale.
- Rock: I–V–vi–IV with left-hand roots and right-hand triads (C, G, Am, F), straight eighths.

**Module 1 checkpoint (screen off, on a fresh day)**
C scale hands separate · a 12-bar boogie · *Ode to Joy* hands together · one Türk piece from memory · sight-read a new 4-bar passage · echo 4-note phrases.

Results from Module 1 shape Module 2.

## Architecture

```
 Yamaha P-125 ──USB-B ⇄ USB-C cable (class-compliant MIDI, in + out)──▶ iPad (13", on the music rest)
                                                                         ┌──────────────────────────────────┐
                                                                         │ Native shell (Swift)             │
                                                                         │ • CoreMIDI in/out, exact times   │
                                                                         │ • exposes the standard Web MIDI  │
                                                                         │   API to the page (shim)         │
                                                                         │ • saves data to files in the app │
                                                                         │ • keeps the screen awake         │
                                                                         │ ┌──────────────────────────────┐ │
                                                                         │ │ WKWebView: the app itself    │ │
                                                                         │ │ (TypeScript): notation,      │ │
                                                                         │ │ lessons, analysis, scheduler │ │
                                                                         │ └──────────────────────────────┘ │
                                                                         └──────────────────────────────────┘
```

**Why a thin native shell around a web app:**
- iPad browsers **don't support Web MIDI**. Safari and every other iPadOS browser use WebKit, and the WebKit bug has been open since 2013. A native app reads the piano directly through CoreMIDI. The learner already has an Apple Developer account, so signing costs nothing extra.
- The hardest screen to build, sheet-music rendering, is mature on the web (`abcjs`, VexFlow, OpenSheetMusicDisplay) and immature in Swift. So the app is written in TypeScript and the native part stays small: about a few hundred lines.
- The shell **provides the standard `navigator.requestMIDIAccess()` API to the page**. The same web code then runs unchanged in **Chrome on the Mac** (built-in Web MIDI) for fast development, and inside the iPad app.
- One device and one clock: MIDI timestamps (from CoreMIDI) and the metronome click (Web Audio) are on the same machine. Exercises locked to a click don't need clock syncing over Wi-Fi, only a one-time tap test to measure speaker delay.
- No Wi-Fi, no extra hardware, works offline.

**Trade-off:** recording only happens while the app is open. The **Perform** mode screen therefore shows nothing (black, or "Listening…") and keeps the iPad awake. "Screen off" means *no information on screen*, not the iPad switched off. An always-on recorder (Raspberry Pi bridge) stays a possible add-on later; the web app wouldn't change.

**Where it runs:**
- *Development:* Vite dev server on the Mac. Chrome talks to the P-125 directly with Web MIDI. The iPad shell can also load the dev server over Wi-Fi with hot reload.
- *At the piano:* the iPad app, with the built web app bundled inside it. Installed from Xcode or TestFlight.
- Power: the cable uses the iPad's only USB-C port. Battery is fine for a session. For long sessions, a USB-C hub with power pass-through.

**Stack:**
- Shell: Swift, SwiftUI, `WKWebView`, CoreMIDI. Web MIDI shim injected as a `WKUserScript` and bridged with `WKScriptMessageHandler`. CoreMIDI host times are converted to the page's `performance.now()` clock.
- Web: TypeScript, Vite, Svelte (light), `abcjs` for notation, Web Audio for the click.
- Storage: a small storage interface. On the iPad it saves JSON/SQLite files in the app's Documents folder (visible in the Files app, so easy to back up). In Chrome it uses IndexedDB.
- Scheduler: FSRS via `ts-fsrs`. Grades are **computed from the performance**, so there is no self-grading.
- Content: lessons in YAML with notation in **ABC** (compact, easy to write, easy to generate). MusicXML import comes later, for IMSLP or bought scores.

**Lesson engine (milestone 4):** each exercise moves through stages, saved after every attempt.
- *Learn:* the music is shown, with a tempo ladder at 70%, 85% and 100% of the target tempo. Three clean runs in a row at a step, at that tempo or faster (up to 10% slower still counts), move on. Faster runs count toward every step they are fast enough for, so a piece the player already knows climbs quickly.
- *Recall:* the music is hidden. Three clean runs in a row from memory. Afterwards, a summary, with the marked music on request. "Back to Learn" shows the music again and restarts the count at full tempo.
- *Perform:* the player starts it, the screen goes dark, and one clean run marks the exercise learned. A miss goes back to Recall. Playing from memory before starting is a warm-up and doesn't count.
- Every attempt is recorded when it ends. The self-rating is asked first, and the progress display holds still until it is answered.

**Scheduler and daily session (milestone 5):**
- An exercise gets an FSRS card (ts-fsrs) when it is learned. Its first retention check is due the next day, whatever FSRS would choose: the day it was learned was massed practice, and what matters is whether it holds after sleep.
- Practice days run from 4 am to 4 am, so a late-night session and the next morning count as different days.
- Only the **first try** at a check is graded, from the performance: more than one note in ten wrong or missed is *Again*; right notes but not clean, or under 90% of the target tempo, is *Hard*; clean is *Good*; clean, at tempo and very steady is *Easy*. The self-rating stays as a calibration exercise, not a grade.
- *Again* sends the exercise back to Recall, to relearn through Recall and Perform; the card keeps its history. A Good or Easy check on a later day than it was learned marks it **Retained**.
- No same-day learning steps (`enable_short_term: false`), no fuzz, at most 180 days between checks.
- **Today** is the start screen. It is built once per practice day and saved: due checks first (the most overdue if more than 8 are due, then shuffled, the same way all day), then exercises waiting for their performance, then new material: up to two exercises in progress, or the next new one if none are. A check that slips adds relearning to today's new material. The result of a step stays hidden until the player has rated the attempt.
- Playing a learned exercise in the Practice tab is extra practice and isn't graded.

**Performance analysis:**
- Line up performed notes with the expected score, by pitch first and timing second.
- Estimate tempo from the player's own playing. Steadiness is judged against **the player's own pulse**. Exercises locked to the click are judged against the click, after the tap test measures speaker delay.
- Output: wrong, missed and extra notes; stops and hesitations; evenness of pulse; balance of loudness (velocity); pedal.
- Timing feedback says which way and how far: each note early or late in quarter beats, speeding up or slowing down (first half against second half, 10% or more), and how long notes of 2 beats or more were held (under 70% of their written length is cut short).
- After an attempt in Learn, or when the player asks: early, late and cut-short notes get their own colours on the music, with ◀ / ▶ over early and late ones. A timing strip under each line of music lines up with the noteheads: an outline for each note's written length, a mark where it was struck and a bar for how long it sounded.
- The summary stays short: one tip, plus one line of counts (notes, tempo, pulse, timing, pauses). The details are on the music, not in a list (feedback 2026-12-27: a list got too wordy when there were many mistakes).
- No live cursor or marker while playing: it would pull the eyes to the screen (decided 2026-12-27).

**Metronome:** in Learn, the count-in can keep going as a metronome, and runs with it count toward the steps. Recall and Perform get the count-in only, so the beat has to come from the player. Each attempt records whether the metronome was on.

## Milestones

| M | Deliverable | Needs piano? |
|---|---|---|
| 0 ✅ | **MIDI probe:** script on the Mac prints P-125 events (notes, velocity, pedal) and sends a test note back | **Yes** |
| 1 ✅ | **Recorder (web, Chrome on the Mac):** record takes, list them, show a piano roll, replay a take through the piano | Yes |
| 2 ✅ | **iPad shell:** Swift app with the Web MIDI shim and file storage; the recorder from M1 runs on the iPad with the piano plugged in | Yes |
| 3 ✅ | **Score + matching:** render an ABC exercise, play it, get feedback after the attempt | Yes |
| 4 ✅ | **Lesson engine:** Learn/Recall/Perform modes, tempo ladder, correct ×3 gates, saved progress; Unit 1–2 notated content | Yes |
| 5 ✅ | **Scheduler + daily session builder** (FSRS), including the retention check on a later day | — |
| 6 | **Sight-reading generator, ear training through piano output, click + tap test;** the Unit 1 find-the-key drill (note names, then eyes closed) and echo patterns | Yes |
| 7 | Units 3–4 content; Module 1 checkpoint | Yes |

The shell comes early (M2) so iPad problems show up before there is much to port.

## Hardware
A **USB-C → USB-B cable** (printer-style) for the iPad, and the same kind for the Mac during development. Optional: a USB-C hub with power pass-through for long sessions.

## Open questions
- Sustain pedal: teach it in Module 1 or Module 2? (Leaning toward Module 2.)
- Swing detection: how strict should feedback on swing feel be?
- Whether the app should spot known pieces in free play and credit them as unprompted retention (a stretch goal, but a strong signal).

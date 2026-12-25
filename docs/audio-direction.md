# Perfect Stack — Audio Direction Manifest

**Version**: 1.0
**Date**: 2026-12-25
**Status**: Active — direction locked for Milestone M3
**Owner**: spec role (Sprint 1, Task 2, Phase 1)
**Companion document**: `docs/asset-ui-manifest.md` (identity, palette, sprites, UI, typography)

This document is the production contract for the Aurora Slate sound language. Every value is a
concrete primitive that `src/audio/sfx.ts` and `src/audio/music.ts` import directly. Milestone M3
audio work implements this manifest without reopening any direction decision. No final audio is
produced by this task.

**Manifest locations**

| Artifact                                | Path                                   | Produced by                         |
| --------------------------------------- | -------------------------------------- | ----------------------------------- |
| Audio direction manifest (this file)    | `docs/audio-direction.md`              | spec role, Sprint 1 Task 2          |
| Asset & UI direction manifest           | `docs/asset-ui-manifest.md`            | spec role, Sprint 1 Task 2          |
| SFX player                              | `src/audio/sfx.ts`                     | audio implementation                |
| Music player                            | `src/audio/music.ts`                   | audio implementation                |
| Audio assets                            | `src/assets/sfx/`, `src/assets/music/` | audio implementation                |
| Asset tree layout and replacement guide | `src/assets/README.md`                 | develop task owning `src/assets/**` |

---

## 1. Sound Language

The Aurora Slate material is **frosted glass and light**. The sound language is therefore:

- **Bright, short, glassy transients** for contact events (placement, slice, UI).
- **Bell-like tonal chimes** for reward events (Perfect, combo milestone).
- **Airy descending noise** for departure events (falling overhang).
- **Low, dull, damped impacts** for failure events (miss, Game Over).
- **A cool, airy synth bed** for music, with percussion and harmonic layers that enter as the
  tower climbs.

Every SFX is original, authored for this project, and fits this material language. No SFX is copied
or sampled from an existing game.

**Global SFX primitives**

| Decision                     | Value                                                                                                                           | Type     | Usage                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------- |
| `SFX_SAMPLE_RATE_HZ`         | `44100`                                                                                                                         | number   | Sample rate for all ten SFX files                          |
| `SFX_CHANNELS`               | `1`                                                                                                                             | number   | Mono for all ten SFX files                                 |
| `SFX_BIT_DEPTH`              | `16`                                                                                                                            | number   | 16-bit PCM for all ten SFX files                           |
| `SFX_CONTAINER`              | `"WAV"`                                                                                                                         | enum     | WAV container for all ten SFX files                        |
| `SFX_PEAK_DBFS`              | `-3`                                                                                                                            | number   | Peak normalization target for every SFX file               |
| `SFX_ONSET_MAX_MS`           | `20`                                                                                                                            | number   | Maximum latency from trigger to audible onset              |
| `SFX_MASTER_GAIN`            | `0.8`                                                                                                                           | number   | Master SFX bus gain before the limiter                     |
| `SFX_LIMITER_THRESHOLD_DBFS` | `-1`                                                                                                                            | number   | Bus limiter threshold; prevents clipping during rapid play |
| `SFX_MAX_CONCURRENT_VOICES`  | `12`                                                                                                                            | number   | Voice cap for the SFX bus                                  |
| `SFX_EVENT_NAMES`            | `["placement", "perfect", "slice", "overhangFall", "comboMilestone", "miss", "gameOver", "uiStart", "uiRestart", "muteToggle"]` | string[] | Exact `SfxEvent` union consumed by `SfxPlayer.play(event)` |

`SfxPlayer.play(event)` maps one event to one file. A missing file raises `AssetLoadError` naming
the asset at validation; there is no silent skip.

---

## 2. Sound-Language Table — Ten SFX Events

All ten events required by `sow.md` §Art, Audio & UI Production → Sound-Effect Requirements are
listed below. Each row names the event, the file, the format, the duration in milliseconds, the
production rule (how the sound is made), and the per-event gain.

| #   | Event (`SfxEvent`) | File                                 | Format                   | Duration (ms) | Production rule                                                                                                                               | Gain   |
| --- | ------------------ | ------------------------------------ | ------------------------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | `placement`        | `src/assets/sfx/placement.wav`       | WAV 44.1 kHz mono 16-bit | 140           | Soft glass-on-glass tap: a 2.2 kHz sine ping with a 6 ms attack, 40 ms exponential decay, and a short band-passed noise click at the onset    | `0.85` |
| 2   | `perfect`          | `src/assets/sfx/perfect.wav`         | WAV 44.1 kHz mono 16-bit | 320           | Bright bell-like chime: two stacked partials at 1.76 kHz and 2.64 kHz (a perfect fifth), 8 ms attack, 260 ms decay, plus a short shimmer tail | `0.95` |
| 3   | `slice`            | `src/assets/sfx/slice.wav`           | WAV 44.1 kHz mono 16-bit | 200           | Short glass shear: a high-passed noise sweep from 6 kHz down to 2.5 kHz over 120 ms with a 4 ms attack and fast decay                         | `0.80` |
| 4   | `overhangFall`     | `src/assets/sfx/overhang-fall.wav`   | WAV 44.1 kHz mono 16-bit | 420           | Descending whoosh: a band-passed noise sweep from 1.8 kHz down to 300 Hz over 320 ms, ending in a soft low thud at 180 Hz                     | `0.70` |
| 5   | `comboMilestone`   | `src/assets/sfx/combo-milestone.wav` | WAV 44.1 kHz mono 16-bit | 520           | Rising arpeggio sting: three bell partials at 880 Hz, 1.32 kHz and 1.76 kHz, staggered 90 ms apart, each with a 200 ms decay                  | `0.90` |
| 6   | `miss`             | `src/assets/sfx/miss.wav`            | WAV 44.1 kHz mono 16-bit | 450           | Dull shatter: low-passed noise burst at 400 Hz plus a 110 Hz damped sine thump, 5 ms attack, 380 ms decay                                     | `0.90` |
| 7   | `gameOver`         | `src/assets/sfx/game-over.wav`       | WAV 44.1 kHz mono 16-bit | 900           | Falling two-note cadence: a 440 Hz note for 300 ms followed by a 330 Hz note for 500 ms, both with soft attacks and a low-passed tail         | `0.85` |
| 8   | `uiStart`          | `src/assets/sfx/ui-start.wav`        | WAV 44.1 kHz mono 16-bit | 120           | Crisp click: a 1.2 kHz sine blip with a 3 ms attack and 60 ms decay                                                                           | `0.75` |
| 9   | `uiRestart`        | `src/assets/sfx/ui-restart.wav`      | WAV 44.1 kHz mono 16-bit | 160           | Rising click: a 1.2 kHz to 1.8 kHz sine glide over 80 ms with a 3 ms attack                                                                   | `0.75` |
| 10  | `muteToggle`       | `src/assets/sfx/mute-toggle.wav`     | WAV 44.1 kHz mono 16-bit | 100           | Short tick: a 2.0 kHz sine blip with a 2 ms attack and 40 ms decay                                                                            | `0.65` |

**Coverage check**: all ten SOW SFX events are present, under the same file paths and event names.
No SOW event is missing, renamed or merged.

### 2.1 Per-event trigger rules

| Event            | Trigger condition                                             | Source                                     |
| ---------------- | ------------------------------------------------------------- | ------------------------------------------ |
| `placement`      | `PlacementResult.kind === 'success'`                          | `src/render/animation.ts` placement impact |
| `perfect`        | `PlacementResult.kind === 'perfect'`                          | Perfect pulse                              |
| `slice`          | `PlacementResult.kind === 'success'` with `overhangWidth > 0` | Cut flash                                  |
| `overhangFall`   | Cosmetic overhang descriptor spawned                          | Overhang fall                              |
| `comboMilestone` | `PlacementResult.milestoneFired === true`                     | Milestone burst                            |
| `miss`           | `PlacementResult.kind === 'miss'`                             | Miss burst                                 |
| `gameOver`       | `GameState` transitions to `GameOver`                         | Game Over panel enter                      |
| `uiStart`        | `GameCommand === 'start'` accepted                            | Title start prompt                         |
| `uiRestart`      | `GameCommand === 'restart'` accepted                          | Restart prompt                             |
| `muteToggle`     | `GameCommand === 'toggleMute'` accepted                       | Mute state change                          |

### 2.2 Distinguishability and clipping rules

- All ten events are distinguishable by ear: each has a unique pitch centre, envelope or sweep
  direction, and no two events share the same production rule.
- Every SFX begins within `SFX_ONSET_MAX_MS = 20` ms of its trigger.
- Every SFX file is peak-normalized to `SFX_PEAK_DBFS = -3` dBFS.
- Rapid play is protected by the SFX bus: per-event gain × `SFX_MASTER_GAIN = 0.8`, followed by a
  limiter at `SFX_LIMITER_THRESHOLD_DBFS = -1` dBFS and a voice cap of
  `SFX_MAX_CONCURRENT_VOICES = 12`. No SFX clips when several play in rapid succession.
- SFX never control the gameplay clock and never mutate simulation state.

---

## 3. Music Direction

Three cues are required by `sow.md` §Art, Audio & UI Production → Music Requirements: a gameplay
loop, a title/menu cue and a Game Over cue. The gameplay loop is delivered as three synchronized
stems so its reactive layers can enter and leave (see the stem decision below), giving five OGG
files in total. All are original, authored for this project, and share the Aurora Slate cool, airy
synth palette.

### 3.1 Music cue table

| #   | Cue                             | File                                       | Format                     | Duration                                                  | Loop rule                                        | Behaviour                                                           |
| --- | ------------------------------- | ------------------------------------------ | -------------------------- | --------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------- |
| 1   | Gameplay loop — base stem       | `src/assets/music/gameplay-loop.ogg`       | OGG Vorbis 44.1 kHz stereo | 60–120 s                                                  | Seamless loop; loop point click-free with no gap | Always on during `Playing`; airy synth pad and sub bass             |
| 2   | Gameplay loop — percussion stem | `src/assets/music/gameplay-percussion.ogg` | OGG Vorbis 44.1 kHz stereo | 60–120 s (identical length and bar grid to the base stem) | Seamless loop, phase-locked to the base stem     | Enters at `level >= 3`; soft glass-tick percussion and a light kick |
| 3   | Gameplay loop — harmonic stem   | `src/assets/music/gameplay-harmonic.ogg`   | OGG Vorbis 44.1 kHz stereo | 60–120 s (identical length and bar grid to the base stem) | Seamless loop, phase-locked to the base stem     | Enters at `level >= 6`; added arpeggio and a higher pad voice       |
| 4   | Title / menu cue                | `src/assets/music/title-loop.ogg`          | OGG Vorbis 44.1 kHz stereo | 20–45 s                                                   | Seamless loop                                    | Calm, distinct from gameplay; plays during `Title`                  |
| 5   | Game Over cue                   | `src/assets/music/gameover.ogg`            | OGG Vorbis 44.1 kHz stereo | 3–8 s                                                     | One-shot, no loop                                | Resolving cadence; plays once on transition to `GameOver`           |

**Stem decision**: the SOW requires the gameplay loop to _add_ a percussion layer at `level >= 3`
and a harmonic layer at `level >= 6`. A single mixed file cannot add a layer, so the gameplay loop
is authored as three synchronized stems that start together and are mixed by per-layer gain. The
base stem keeps the SOW file name `gameplay-loop.ogg`; the two additional stems are
`gameplay-percussion.ogg` and `gameplay-harmonic.ogg`. All three share `MUSIC_BPM = 96`, the same
bar grid, the same length and the same loop point, so they stay phase-locked when a layer enters or
leaves. This is the one addition to the SOW music table, made under the SOW's own instruction that
the Phase 1 direction pass fixes the final manifest.

### 3.2 Reactive layers (gameplay loop)

At least one musical property reacts to tower progress or combo. The gameplay loop is authored as
three synchronized stems (`gameplay-loop.ogg`, `gameplay-percussion.ogg`, `gameplay-harmonic.ogg`)
that share one tempo and one bar grid, so a layer can enter or leave without a phase discontinuity.

| Decision                  | Value          | Type     | Usage                                                            |
| ------------------------- | -------------- | -------- | ---------------------------------------------------------------- |
| `MUSIC_BPM`               | `96`           | number   | Tempo shared by all gameplay stems                               |
| `MUSIC_KEY`               | `"D minor"`    | string   | Key shared by all cues                                           |
| `MUSIC_LAYER_BASE`        | `"base"`       | enum     | Always on during `Playing`                                       |
| `MUSIC_LAYER_PERCUSSION`  | `"percussion"` | enum     | Enters at `level >= 3`                                           |
| `MUSIC_LAYER_HARMONIC`    | `"harmonic"`   | enum     | Enters at `level >= 6`                                           |
| `MUSIC_PERCUSSION_LEVEL`  | `3`            | number   | Level threshold for the percussion layer                         |
| `MUSIC_HARMONIC_LEVEL`    | `6`            | number   | Level threshold for the harmonic layer                           |
| `MUSIC_MILESTONE_STINGS`  | `[3, 5, 10]`   | number[] | Combo values that trigger a milestone sting (`COMBO_MILESTONES`) |
| `MUSIC_LAYER_FADE_MS`     | `400`          | number   | Crossfade time when a layer enters or leaves                     |
| `MUSIC_LOOP_CROSSFADE_MS` | `0`            | number   | Loop is authored seamless; no runtime crossfade is applied       |

Layer behaviour:

| Layer           | Condition                       | Musical content                                                  |
| --------------- | ------------------------------- | ---------------------------------------------------------------- |
| `base`          | `GameState === 'Playing'`       | Airy synth pad and sub bass, always present                      |
| `percussion`    | `level >= 3`                    | Soft glass-tick percussion and a light kick                      |
| `harmonic`      | `level >= 6`                    | Added arpeggio and a higher pad voice                            |
| milestone sting | `combo` equals `3`, `5` or `10` | Short rising chime layered over the loop; one-shot per milestone |

`MusicPlayer.update(snapshot)` reads only `state`, `level` and `combo` from the run snapshot to
choose layers and stings. Music never controls the gameplay clock and never mutates simulation
state.

### 3.3 Music state machine

| From       | To         | Action                                                                                  |
| ---------- | ---------- | --------------------------------------------------------------------------------------- |
| (startup)  | `Title`    | Start `title-loop.ogg` at the title gain; fade in over `MUSIC_STATE_FADE_MS`            |
| `Title`    | `Playing`  | Fade out `title-loop.ogg`; start `gameplay-loop.ogg` base layer; enable layers per §3.2 |
| `Playing`  | `GameOver` | Fade out `gameplay-loop.ogg`; play `gameover.ogg` once as a one-shot                    |
| `GameOver` | `Playing`  | Stop `gameover.ogg`; restart `gameplay-loop.ogg` from the top with the base layer only  |
| `GameOver` | `Title`    | Stop `gameover.ogg`; start `title-loop.ogg`                                             |
| any        | restart    | `dispose()` stops and releases every looping source before the new state starts         |

| Decision                         | Value  | Type   | Usage                                                               |
| -------------------------------- | ------ | ------ | ------------------------------------------------------------------- |
| `MUSIC_STATE_FADE_MS`            | `250`  | number | Fade time when switching between title, gameplay and Game Over cues |
| `MUSIC_TITLE_GAIN`               | `0.55` | number | Title cue gain                                                      |
| `MUSIC_GAMEPLAY_BASE_GAIN`       | `0.50` | number | Gameplay base layer gain                                            |
| `MUSIC_GAMEPLAY_PERCUSSION_GAIN` | `0.35` | number | Gameplay percussion layer gain                                      |
| `MUSIC_GAMEPLAY_HARMONIC_GAIN`   | `0.30` | number | Gameplay harmonic layer gain                                        |
| `MUSIC_GAMEOVER_GAIN`            | `0.60` | number | Game Over cue gain                                                  |
| `MUSIC_MILESTONE_STING_GAIN`     | `0.45` | number | Milestone sting gain                                                |
| `MUSIC_MASTER_GAIN`              | `0.7`  | number | Master music bus gain                                               |
| `MUSIC_LIMITER_THRESHOLD_DBFS`   | `-1`   | number | Music bus limiter threshold                                         |

### 3.4 Loop rules

- `gameplay-loop.ogg` and `title-loop.ogg` are authored to loop seamlessly: the loop point is
  click-free and contains no gap or silence.
- Stems of the gameplay loop share one tempo (`MUSIC_BPM = 96`) and one bar grid so layer entry
  and exit stay phase-locked.
- `gameover.ogg` is a one-shot and does not loop.
- `MusicPlayer.dispose()` stops and releases every looping source on restart; repeated restarts
  must not leak a looping source.

---

## 4. Gain Staging

Gain staging is applied in `src/audio/sfx.ts` and `src/audio/music.ts`. The graph is:

```text
SFX:   event file (peak -3 dBFS) -> per-event gain -> SFX master gain (0.8) -> limiter (-1 dBFS) -> output
Music: stem file -> per-layer gain -> music master gain (0.7) -> limiter (-1 dBFS) -> output
```

| Decision                       | Value | Type   | Usage                                                       |
| ------------------------------ | ----- | ------ | ----------------------------------------------------------- |
| `SFX_MASTER_GAIN`              | `0.8` | number | SFX bus master gain                                         |
| `SFX_LIMITER_THRESHOLD_DBFS`   | `-1`  | number | SFX bus limiter threshold                                   |
| `MUSIC_MASTER_GAIN`            | `0.7` | number | Music bus master gain                                       |
| `MUSIC_LIMITER_THRESHOLD_DBFS` | `-1`  | number | Music bus limiter threshold                                 |
| `MUSIC_DUCK_ON_MILESTONE`      | `0.5` | number | Music bus gain multiplier while a milestone sting plays     |
| `MUSIC_DUCK_RELEASE_MS`        | `300` | number | Time for the music bus to return to full gain after a sting |
| `MUTE_GAIN`                    | `0`   | number | Output gain when muted                                      |
| `UNMUTE_GAIN`                  | `1`   | number | Output gain when unmuted                                    |

Rules:

1. Every SFX file is peak-normalized to `-3` dBFS before per-event gain is applied.
2. The SFX bus limiter at `-1` dBFS plus the voice cap of `12` prevents clipping when several SFX
   play in rapid succession.
3. A milestone sting ducks the music bus to `MUSIC_DUCK_ON_MILESTONE = 0.5` for the sting duration
   and releases over `MUSIC_DUCK_RELEASE_MS = 300` ms.
4. Mute sets the output gain to `MUTE_GAIN = 0`; unmute restores `UNMUTE_GAIN = 1`. Mute state is
   reflected in the HUD (§5.4 of `docs/asset-ui-manifest.md`).
5. Gain staging never changes gameplay results.

---

## 5. Unavailable-Audio Behaviour

Audio playback failure or absence of an audio device must not make the game unusable.

| Decision                          | Value                     | Type    | Usage                                                          |
| --------------------------------- | ------------------------- | ------- | -------------------------------------------------------------- |
| `AUDIO_UNAVAILABLE_BEHAVIOUR`     | `"no-op"`                 | enum    | Both `SfxPlayer` and `MusicPlayer` become no-ops               |
| `AUDIO_INIT_RETRY`                | `false`                   | boolean | No retry loop; a failed `AudioContext` creation is not retried |
| `AUDIO_UNAVAILABLE_WARNING_COUNT` | `1`                       | number  | At most one availability warning is emitted per adapter/run    |
| `AUDIO_UNAVAILABLE_ERROR`         | `"AudioUnavailableError"` | string  | Error name recorded through diagnostics when useful            |

Rules:

1. If `AudioContext` creation fails, or no audio device exists, or a decode/playback call fails,
   `SfxPlayer` and `MusicPlayer` catch the failure internally and switch to no-op behaviour.
2. The game remains fully playable with identical core gameplay: muted or unavailable audio yields
   identical replay summaries and identical simulation results.
3. `AudioUnavailableError` is caught internally and recorded through the project logger at most
   once per adapter/run; it never reaches the player as an error state.
4. `SfxPlayer.play(event)` and `MusicPlayer.update(snapshot)` return without throwing when audio is
   unavailable.
5. `MusicPlayer.dispose()` is safe to call when audio is unavailable.

---

## 6. Implementation Handoff

| Consumer               | Reads from this manifest                                                 | Produces                                                        |
| ---------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `src/audio/sfx.ts`     | §2 sound-language table, §4 SFX gain staging, §5 unavailable-audio       | `SfxPlayer.play(event)` for the ten `SfxEvent` names            |
| `src/audio/music.ts`   | §3 music cues, reactive layers, state machine, §4 music gain staging, §5 | `MusicPlayer.update(snapshot)`, `dispose()`                     |
| `src/assets/sfx/`      | §2 file paths and formats                                                | Ten WAV files                                                   |
| `src/assets/music/`    | §3 file paths and formats                                                | Five OGG files (three gameplay stems, title cue, Game Over cue) |
| `src/assets/README.md` | §2 and §3 file paths, §4 gain staging                                    | Asset tree documentation                                        |
| `README.md`            | §1 sound language, §2 and §3 tables                                      | Audio identity and provenance sections                          |

**Unresolved assumptions carried forward**: none. Every value in this manifest is a concrete
primitive. The SOW's provisional SFX durations, formats and music durations are confirmed
unchanged; the additions (per-event gain, master gains, limiter thresholds, layer thresholds,
fade times, ducking, voice cap) are authored defaults for this manifest and are recorded here as
the final values for M3.

---

## Completion Judgment

- Depth review passed: YES - every section carries concrete primitives that M3 audio implementation can import without reopening a direction decision: the sound language fixes the Aurora Slate material as frosted glass and light with global SFX primitives (44.1 kHz, mono, 16-bit PCM WAV, peak -3 dBFS, onset <= 20 ms, master gain 0.8, limiter -1 dBFS, 12 voices) and the exact ten-name `SfxEvent` union (§1); all ten SOW SFX events appear in SOW order with file path, format, millisecond duration, a distinct production rule and a per-event gain, plus trigger rules and distinguishability/clipping rules (§2, §2.1, §2.2); the music cue table names the title loop (20-45 s, seamless), the gameplay loop as three synchronized stems (60-120 s, seamless, phase-locked) and the Game Over one-shot (3-8 s, no loop), with reactive layers entering at level >= 3 (percussion) and level >= 6 (harmonic), milestone stings at combo 3/5/10, a 400 ms layer fade, a 96 BPM D minor grid, a full state machine and loop rules (§3, §3.1-§3.4); gain staging states the SFX and music signal graphs with master gains (0.8 / 0.7), limiter thresholds (-1 dBFS), milestone ducking (0.5, 300 ms release) and mute/unmute gains (0 / 1) (§4); unavailable-audio behaviour is a no-op for both adapters with `AudioUnavailableError` caught internally, at most one warning per adapter/run, no retry loop, and identical gameplay results when audio is absent (§5). No section is thin and no value is left as TBD.

Checked sections: §1 Sound Language, §2 Sound-Language Table - Ten SFX Events (2.1-2.2), §3 Music Direction (3.1-3.4), §4 Gain Staging, §5 Unavailable-Audio Behaviour, §6 Implementation Handoff.

Limitations recorded honestly: this review is a document inspection of the manifest against `sow.md`; no audio file has been produced, and no listening test, loudness measurement or playback check was performed and none is claimed. The manifest is the artifact under review, not the product.

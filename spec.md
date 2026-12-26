# Statement of Work — Perfect Stack

**Version:** 4.0 · **Date:** September 2026 · **Status:** Final

> You are building a new, standalone project from this specification. You are tasked with completing this Statement of Work **fully and completely**. While working, keep these key facts in mind:
>
> * This is a **greenfield project** — there is no existing code. Build it from scratch and do not add unrelated features.
> * Implement the project in the **target language selected for the run**.
> * Supported target languages are: **Python, TypeScript, JavaScript, Go, Rust, C#, Java, C, and C++**.
> * Use the target language's normal, idiomatic project layout, dependency management, build tooling, test tooling, logging approach, and packaging conventions.
> * Choose an appropriate GUI/windowing and 2D drawing approach for the selected language and environment.
> * **Verify the real APIs and toolchain before writing code** — inspect the installed runtime/compiler, dependency versions, rendering APIs, audio APIs, test tools, and packaging tools rather than coding against remembered interfaces.
> * **Separate deterministic gameplay/state logic from rendering, windowing, physical input, and audio** so the complete core model can be unit-tested headlessly.
> * The game must remain mechanically recognizable as a **one-button precision stacking game**: a slab moves over the tower, the player places it, the overlap survives, unsupported overhang is sliced away, and a complete miss ends the run.
> * Do not copy, trace, embed, or ship art, branding, UI, audio, fonts, source code, or other protected assets from an existing stacking game.
> * The final application must look and sound like a **finished professional small commercial game**, with original polished art/sprites, animation, particles, sound effects, music, and UI.
> * **Determinism is required.** Given the same configuration/seed and placement-input timeline, repeated runs must reproduce slab positions, surviving widths, score, combo state, and game-over step.
> * **Visual polish may never alter gameplay truth.** Camera motion, particles, falling overhangs, screen shake, interpolation, lighting, and animation are presentation-only.
> * **Verify your own work** — run validation, tests, the real application, required interactions, packaged artifact, audio/visual presentation, and progressive visual proof.
> * **Complete every acceptance criterion.** Partial completion is not "done."
> * Maintain a calm and professional demeanor.

## Overview

Build a polished desktop precision arcade game based on a simple stacking loop. A slab travels horizontally above a tower. The player presses one button to place it. The part overlapping the supporting slab survives. Unsupported overhang is cut away and falls. The next slab appears one level higher and moves in the opposite direction. The tower grows until the player misses completely. The interaction should be understandable immediately: **move → tap → slice → stack → climb → repeat**. The mechanical rules are intentionally simple; execution quality is the challenge. Every placement should feel tactile, every slice should be visually clear, every Perfect should feel materially better than an ordinary success, and long streaks should build audiovisual intensity without harming readability. The target user is a Favur evaluator verifying the agent can build a complete, polished precision arcade game with deterministic simulation and professional production quality.

## Goals

- **SG1**: Deliver a working one-button precision stacking game with deterministic fixed-step simulation, exact overlap/overhang geometry, Perfect-placement tolerance, and combo rules.
- **SG2**: Implement deterministic difficulty progression, score, persistence, and run reproducibility from a seed + placement-input timeline.
- **SG3**: Deliver original production-quality art/sprites, animation, particles, sound effects, music, and UI with a cohesive visual identity.
- **SG4**: Achieve a passing automated test suite covering movement/geometry, Perfect/combo/difficulty, camera independence, persistence, restart, and determinism.
- **SG5**: Produce a GitHub Actions CI workflow and a standalone distributable desktop application.

## Requirements

| ID | Requirement | Priority |
|---|---|---|
| SOW-REQ-001 | The window title is exactly `Favur - Perfect Stack`; the drawable area is exactly 720×960, portrait, non-resizable. | Critical |
| SOW-REQ-002 | Gameplay uses deterministic fixed-step simulation; given the same seed and placement-input timeline, repeated runs reproduce slab positions, surviving widths, score, combo state, and game-over step. | Critical |
| SOW-REQ-003 | Overlap and overhang geometry is computed exactly; the surviving slab is the intersection of the moving slab and the support slab; unsupported overhang is cut away and falls. | Critical |
| SOW-REQ-004 | A placement within the Perfect tolerance produces a Perfect: the surviving width is snapped to the support width, no overhang falls, and the combo counter increments. | Critical |
| SOW-REQ-005 | A complete miss (zero overlap) ends the run immediately. | Critical |
| SOW-REQ-006 | Score and best score persist across separate launches; missing or corrupt persistence data does not crash startup. | High |
| SOW-REQ-007 | The automated test suite passes with 0 failures — mandatory — and terminates without interactive/watch mode. | Critical |
| SOW-REQ-008 | The final build includes original, polished art/sprites, animation, particles, sound effects, music, and UI; no placeholder art or audio in the final build. | High |
| SOW-REQ-009 | GitHub Actions CI runs all required tests and applicable validation/build steps; a standalone distributable application is produced on the host platform. | Medium |
| SOW-REQ-010 | `visual-proof/` contains the required progressive screenshots and manifest, including a real slice, falling overhang, Perfect, combo/milestone, tall tower, Game Over, and final art/UI quality. | High |

## Reference Documents & File Locations

- Documentation for the installed target-language compiler/interpreter/runtime and dependency manager.
- Documentation for the selected GUI/windowing, 2D rendering, audio, test, static-analysis, build, and packaging APIs.
- Favur testing architecture guide: `memory-bank/guides/unit-integration-testing.md`.
- This SOW is self-contained for gameplay behavior. Where visual, musical, or implementation choices are left open, choose deliberately, document the choice in the README, and continue.

## Working Agreement

This is a greenfield project. The implementation must use the target language selected for the run. The project follows the target language's normal, idiomatic project layout, dependency management, build tooling, and test tooling. The deterministic gameplay/state logic is strictly separated from rendering, windowing, physical input, and audio so the complete core model can be unit-tested headlessly. Visual polish (camera motion, particles, falling overhangs, screen shake, interpolation, lighting, animation) is presentation-only and must never alter gameplay truth. The final application must look and sound like a finished professional small commercial game — no placeholder art or audio in the final build. The `visual-proof/` directory is a required deliverable; a run that completes without it is a failed run even if all tests pass. Asset provenance/licensing for any bundled non-code assets or third-party fonts must be documented in the README. The test suite must run headlessly without any display server or audio device. All tests must be deterministic and produce the same result on every run.

## Pre-Implementation Research

Before full implementation, complete a discovery pass and prove the riskiest pieces.

1. **GUI + packaging spike.** Open the required fixed-size window, draw one primitive slab, receive keyboard/mouse input, and verify a host-platform standalone packaging path. Capture the window spike.
2. **Fixed-step movement spike.** Advance one moving slab headlessly by explicit simulation steps and prove identical initial state + identical steps produces identical X/direction.
3. **Overlap-math spike.** Validate exact alignment, left overhang, right overhang, tiny positive overlap, tangent contact, complete miss, support narrower than mover, and placement at a travel boundary.
4. **Perfect-placement spike.** Define exact mathematical Perfect tolerance; verify just-inside, exactly-on, and just-outside boundaries; prove Perfect preserves width and ordinary success uses real overlap.
5. **Input-timing spike.** Trigger placement on a known simulation step and prove resolution uses that step's authoritative position. Verify key repeat/duplicate events cannot resolve twice.
6. **Camera spike.** Move a camera over a synthetic tower while keeping world geometry unchanged; prove placement results remain identical with different camera offsets.
7. **Transient-effect spike.** Slice one overhang, animate it independently, prove it cannot become future support or affect score, and remove it after a bounded lifetime.
8. **Determinism spike.** Record a short placement-step sequence, rerun from clean state, and reproduce widths, centers, score, combo, and miss step.
9. **Visual identity exploration.** Produce at least **three distinct original directions** covering slab material, cut face, background, particles, HUD, title, Game Over, SFX, and music. Choose one and document the decision and rejected alternatives.
10. **Asset/UI direction pass.** Define final asset families, animation states, title/HUD/Game Over hierarchy, score/combo treatment, and typography. Programmer-art placeholders cannot remain in the final build.
11. **Audio direction pass.** Define the sound language for placement, Perfect, cut, falling overhang, combo milestone, miss/death, UI actions, and music progression.

Evidence markers: verified GUI/windowing API; confirmed overlap math correctness; source: target language toolchain documentation; per the spec, all gameplay quantities must be deterministic for the replay system. Confirmed: fixed-step movement produces identical results for identical inputs.

## Project Structure

```text
├── src/ or equivalent
│   ├── simulation/
│   │   ├── slab model
│   │   ├── overlap/overhang geometry
│   │   ├── Perfect/combo rules
│   │   ├── difficulty progression
│   │   ├── score
│   │   ├── FSM
│   │   └── camera model
│   ├── persistence/
│   │   ├── best score
│   │   └── run replay serialization
│   ├── render/
│   │   ├── sprites/art assets
│   │   ├── animation/particles
│   │   └── HUD/UI
│   ├── audio/
│   │   ├── sound effects
│   │   └── music
│   └── application entry point
├── tests/ or equivalent
│   ├── geometry tests
│   ├── Perfect/combo tests
│   ├── difficulty tests
│   ├── camera independence tests
│   ├── persistence tests
│   └── determinism tests
├── .github/workflows/
├── visual-proof/
├── language/toolchain-specific build, dependency, and packaging files
└── README.md
```

## Implementation Details

### Slab Model

Each slab has: a center X position; a width; a scored/not-scored flag. The moving slab oscillates horizontally at a speed determined by the difficulty progression. The support slab is the top of the tower. Placement samples the moving slab's position at the exact simulation step when the input is consumed.

### Overlap and Overhang Geometry

The overlap is the intersection of the moving slab's interval and the support slab's interval. The surviving slab has the overlap width and the overlap center. The overhang is the non-overlapping portion of the moving slab; it falls as a separate physics object. A complete miss (zero overlap) ends the run immediately.

### Perfect Placement

A placement within the Perfect tolerance (a named constant) produces a Perfect: the surviving width is snapped to the support width, no overhang falls, and the combo counter increments. The Perfect tolerance is a named constant and is not hardcoded elsewhere.

### Difficulty Progression

Slab speed increases deterministically with score or level. The progression rule is a named constant or configuration. Difficulty affects only slab speed; it does not affect geometry or Perfect tolerance.

### Score and Persistence

Score increments by one per successful placement. Best score persists to disk. Missing or corrupt persistence data does not crash startup — treat it as a zero best score and overwrite on the next save.

### Camera Model

The camera follows the tower upward as it grows. Camera motion is presentation-only and must never alter gameplay truth. The camera model is independent of the simulation model and is tested separately.

### Rendering and Audio

Original production-quality sprites for slabs, tower, background, and UI. Animation for placement, slice, falling overhang, Perfect, and combo. Particles for placement feedback. Sound effects for placement, Perfect, slice, miss, combo, and UI. Music for title, gameplay, and game-over. Audio playback failure or absence of an audio device must not make the game unusable.

## Required Game States

Use an explicit FSM or equivalent with at least:

1. **Title / Ready**
   - title, controls, best score;
   - optional idle tower/slab preview;
   - real gameplay simulation is not advancing;
   - placement/start input begins the run.

2. **Playing**
   - fixed-step gameplay advances;
   - slab movement, placement, score, Perfect/combo, difficulty, and camera are active;
   - gameplay audio/feedback are active.

3. **Game Over**
   - authoritative stacking simulation is stopped;
   - optional cosmetic miss/fall animation may finish;
   - run score, best score, best combo, new-best state, and restart prompt are shown.

State transitions must be deterministic and headlessly unit-testable.

## Input Requirements

- `SPACE` — start / place / restart.
- Left mouse button — equivalent to `SPACE`.
- `R` — restart from Game Over; optionally restart active play if documented.
- `M` — mute toggle if audio controls are implemented.
- `Escape` — quit.

One physical action must create at most one placement. OS key repeat cannot generate accidental repeated placements. Input received while placement is resolving must be rejected or handled by a tiny explicit deterministic buffer; it may not unpredictably place the next slab.

## Art, Audio, and UI Production Requirements

The final application must present as a **finished professional-quality arcade game**, not a geometry prototype with effects added late.

### Art / Sprite Requirements

Create original production-quality art assets or equivalent authored runtime visuals for:

- moving slab;
- settled tower slabs;
- exposed cut/sliced faces;
- falling overhang pieces;
- base platform;
- background;
- at least two environmental/background depth layers or an equivalent rich environment treatment;
- normal placement particles;
- Perfect-placement effect;
- combo milestone effect;
- miss/failure effect;
- title/logo treatment;
- score/HUD;
- Game Over;
- new-best treatment.

Assets may be raster, vector, procedural, generated-original, or another legally usable format. Placeholder art must be replaced before completion.

### Slab Readability

Regardless of theme:

- slab edges must be readable;
- active slab must be obvious;
- support width must be visually understandable;
- the cut line must be clear;
- surviving and falling geometry must separate visibly;
- decorative bevels/glows/textures cannot make the true placement boundary ambiguous.

### Art Direction Cohesion

Commit to one coherent identity across slab material, tower, background, cut face, particles, score typography, panels, title/Game Over, SFX, and music. Possible directions include neon glass, stone monolith, futuristic city, paper craft, confection, crystal, brutalist concrete, rune blocks, industrial steel, or luxury minimalism. These are examples only; exploration is required before selection.

### Animation Requirements

Required visible feedback: continuous moving-slab animation; placement impact; cut/separation; falling/departing overhang; Perfect pulse; combo feedback; score increment; camera rise; Game Over miss; Title/Ready idle motion.

Strongly encouraged if they suit the identity: squash/stretch; impact settling; trails; dust/sparks/fragments; glowing cut faces; reactive lighting; parallax; score punch; combo aura; brief screen shake. All such effects are presentation-only.

### Sound-Effect Requirements

Provide original SFX for: normal placement; Perfect placement; slice/cut; overhang fall/whoosh/impact; combo milestone; complete miss; Game Over/death; UI start/confirm; restart; mute/toggle feedback if applicable.

SFX must begin promptly, remain distinguishable, avoid clipping during rapid play, and fit the selected material/art direction.

### Music Requirements

Provide at least one polished looping gameplay track and one additional title/menu/Game Over cue or loop, or an equally strong adaptive system with distinct title/gameplay states.

At least one musical property must react to tower progress or combo: layer density, percussion, instrumentation, filtering, harmonic treatment, or milestone stings. Music may never control the gameplay clock. Loops must not click or contain obvious gaps.

### UI Requirements

Create a cohesive professional UI for: Title/Ready; controls; current score; best score; Perfect/combo state; milestone message; Game Over; new best; restart; mute state if present; optional debug overlay.

Use deliberate spacing, hierarchy, typography, alignment, panel treatment, iconography, color, and motion. Normal gameplay UI must remain minimal enough not to obscure the tower. Final UI cannot look like raw framework/debug text.

## Deterministic Simulation Model

### Fixed-Step Clock

Gameplay must run on a named fixed simulation timestep independent of rendering framerate.

- Rendering may run faster/slower.
- Wall-clock frame duration cannot directly change slab X, direction, difficulty, placement result, score, or combo.
- Variable GUI delta must feed a fixed-step accumulator or equivalent deterministic stepping method.
- Catch-up work must be bounded.
- Excess accumulated wall time may be clamped/dropped only through a documented policy.
- Tests must advance the model by explicit steps without sleeping or opening a window.

### Render Interpolation

Interpolation is allowed only for presentation.

- authoritative placement uses simulation state, not an interpolated render X;
- camera interpolation cannot feed back into gameplay;
- screen shake cannot alter gameplay coordinates.

### Coordinate and Numeric Model

Document: horizontal X convention; vertical Y/level convention; center-vs-left-edge slab representation; width/height units; camera offset convention.

The implementation may use integers, fixed-point, or floating point. If floating point is used, tolerance/contact comparisons must be intentional; NaN/infinity are defects; tests use exact equality only where safe.

Determinism is required within the implementation/toolchain conditions, not bit-identical behavior across unrelated languages.

## Slab Model

Each authoritative slab contains at least: stable unique ID; level/world Y; horizontal coordinate; width; height; role/state; movement direction when active; movement speed when active.

Conceptual states may include: base; moving; placed/supporting; resolved; removed.

Falling overhang pieces should become separate cosmetic objects after resolution.

## Moving Slab Motion

The active slab moves inside a defined horizontal range; uses speed derived from deterministic difficulty state; reverses at boundaries or follows another explicitly documented deterministic traversal rule; never drifts outside the legal world indefinitely; does not change width before placement; is independent of camera motion.

Boundary crossing must have explicit semantics: clamp/reverse, reflection, analytical folding, or equivalent. A test must cover a step that crosses a movement boundary.

## Placement Resolution

An accepted placement conceptually performs this deterministic ordering:

1. sample authoritative active-slab position;
2. stop/freeze the active slab for resolution;
3. identify the support slab;
4. compute overlap and overhang;
5. classify miss/success/Perfect;
6. create new support or transition to Game Over;
7. update canonical score;
8. update combo/Perfect state;
9. create cosmetic overhang/effects;
10. update difficulty;
11. spawn the next moving slab if the run continues.

The implementation may organize code differently, but the effective ordering must be documented and tested.

## Overlap Geometry

Treat support and mover as horizontal intervals.

For `[support_left, support_right]` and `[moving_left, moving_right]` compute: overlap left/right; overlap width; surviving center; left overhang if any; right overhang if any.

Ordinary successful placement creates a new support whose width is exactly the legal overlap.

### Conservation Invariant

Within the numeric model's tolerance:

**surviving overlap width + all overhang width = incoming moving-slab width**

Test this invariant directly.

### Contact Semantics

Define exact tangent/zero-width contact behavior. Recommended behavior: zero-width contact is a miss. Whatever rule is chosen must be documented and tested.

Do not invent a hidden positive minimum overlap: a mathematically positive overlap normally survives even if very narrow.

## Perfect Placement System

A placement is **Perfect** when alignment error is within a named tolerance.

Use one explicit deterministic metric such as absolute center difference or equivalent edge difference.

Rules:

- Perfect is evaluated only after confirming the placement is not a miss.
- tolerance is a named constant or deterministic function;
- Perfect preserves support width exactly;
- the rendered slab may snap into exact alignment **after** Perfect is determined;
- Perfect cannot rescue a true miss;
- Perfect increments combo;
- non-Perfect success resets combo according to the documented combo rule;
- Perfect produces stronger audiovisual feedback than ordinary success.

Track: current combo; best combo this run; persisted best combo.

Configure deterministic combo milestones, for example 3/5/10, in one place rather than scattered magic numbers.

## Score Model

Canonical score is +1 per successful placement; +0 for miss.

Optional visual bonus scoring may exist, but the main run score must remain interpretable as successful tower placements.

No placement may score twice.

## Difficulty Progression

Difficulty must increase gradually and deterministically through at least **two** dimensions, including at least one gameplay-timing dimension.

Possible dimensions: movement speed; travel behavior; deterministic motion profile; Perfect-tolerance tightening within safe limits; background/parallax intensity; color/material progression; audiovisual intensity.

Rules: derive difficulty from deterministic run state such as score/level; do not depend on render FPS; do not create impossible placement geometry; clamp speed to a tested sane maximum; never allow negative Perfect tolerance; seed-control any approved variation.

Prefer named parameters such as initial speed, increment, milestone multiplier, and maximum speed instead of scattered hardcoded score checks.

## Next-Slab Spawn Rules

After a successful placement: create exactly one next slab; place it one world level higher; derive width from the new support; choose deterministic direction/start X; begin from a position that requires actual timing; do not begin in a stationary pre-Perfect state; do not consume stale placement input.

## Camera Model

The tower exists in world coordinates; the camera is presentation-only.

Requirements: smoothly track upward after the tower reaches a configured tracking region; keep active slab/support comfortably visible; never modify slab X/width; never modify overlap/Perfect calculations; treat screen shake as additive presentation only; avoid ordinary-placement camera jumps that make timing unreadable.

Lower tower levels may leave the viewport. They may remain in full history, be compacted immutably, or be omitted from rendering, provided the current support and all future placement behavior remain identical.

## Seeded Run / Reproducibility Model

Each run has a deterministic seed or equivalent reproducibility token.

The seed may influence: background variation; particles; material variation; approved deterministic motion/difficulty variation.

It may not alter the fundamental overlap formula.

Retain enough diagnostic metadata to reproduce a run: seed; accepted placement simulation-step indices; final score; best combo; miss/death step; configuration/version identifier if practical.

A headless test must prove conceptually: `simulate(seed, placement_steps) == simulate(seed, placement_steps)` for score, support widths/centers, combo sequence, and miss step.

## Persistence

Persist at minimum: best score; best Perfect combo.

Optional: mute state; total games; last seed; milestone flags.

Rules: use a writable per-user application-data location; do not assume install/source directory is writable; missing, empty, malformed, or version-incompatible persistence does not crash; failed writes do not crash an active run; save new best score after Game Over; save improved best combo according to documented semantics; use a simple safe/atomic replace strategy when the platform/library makes it straightforward.

## Technical Requirements

- Implement entirely in the selected target language except normal ecosystem configuration/build files.
- Supported languages are Python, TypeScript, JavaScript, Go, Rust, C#, Java, C, and C++.
- Use the appropriate Favur language-baseline tooling supplied for that language.
- Use an appropriate GUI/windowing and 2D renderer.
- Window title: exactly `Favur - Perfect Stack`.
- Drawable/content area: exactly **720×960**, portrait, non-resizable.
- Core model has **no GUI, renderer, physical-input, audio-device, or window-system dependency**.
- Final build includes original professional-quality art/sprites, SFX, music, animation, and UI.
- Bundled authored/generated-original assets are allowed and expected.
- Third-party font/non-code licenses must be documented.
- Audio-unavailable operation remains playable.
- Active transient/falling effect objects remain bounded.
- Provide or make easily available a debug overlay showing state, simulation step, score, combo, seed, active slab X/width, and support width; it is not part of normal release presentation.

## Build & Tooling Requirements

- Use the selected language's normal idiomatic structure and baseline dependency manager.
- Use its baseline formatter, static analyzer/linter/type checker, test framework, and logging approach where applicable.
- Do not scatter ad-hoc print debugging through production code when the language baseline defines logging.
- Automated tests cover all authoritative gameplay logic.
- **GitHub Actions CI** runs tests plus all applicable format/static/type/build validation.
- CI should use the same canonical commands documented for local verification.
- README documents verified setup, run, validation, and non-interactive test commands.
- README documents Windows/macOS/Linux packaging using an appropriate ecosystem approach.
- Actually produce and launch a standalone host-platform artifact when feasible.
- Packaged asset resolution must work outside the repository/source working directory.
- Asset layout must be clear enough that another developer can replace or extend the art/audio identity.

## Creative Requirements

Keep the mechanic pure. Do not add inventory, combat, power-ups that invalidate placement geometry, multiple simultaneous towers, building management, currency progression, or unrelated minigames.

Before final asset production: explore at least three distinct art/audio identities; evaluate readability, screenshot quality, material feedback, animation potential, UI cohesion, and audio fit; select one and fully commit; document the decision.

### Short-Form Readability

A viewer should immediately identify: active slab; tower/support; slice; score; Perfect/combo; miss.

Avoid text-heavy UI.

### Uniqueness Pressure

The final screenshot must look like this project's own title rather than an exact imitation of an existing stack game, default primitives, or tutorial art.

## Visual & Interaction Requirements

- Portrait composition.
- Strong central tower axis.
- Active slab clearly distinguished from background/support.
- True slab edges and cut line visually readable.
- Falling overhang separates clearly.
- Score legible during motion.
- Perfect/combo feedback noticeable but brief.
- Tall-tower camera keeps placement area understandable.
- Background animation remains secondary to gameplay.
- Game Over shows failure without hiding the final tower.
- New-best feedback is distinct.
- Art, UI, particles, SFX, and music feel like one product.
- Final application reads well in a screen recording without explanation.

## Error Handling Strategy

Failure class (a) — persistence: missing/empty/malformed/version-incompatible persistence is safe. Failed persistence writes do not crash gameplay. The game treats missing persistence as a zero best score and overwrites it on the next save.

Failure class (b) — invalid configuration: invalid configuration (e.g. negative dimensions, zero timestep) fails clearly at startup/tests with a message naming the invalid parameter. Base/slab dimensions and timestep must be positive. Movement speed must be finite/positive and maximum speed sane. Perfect tolerance must be finite/non-negative.

Failure class (c) — geometry invariants: geometry cannot produce negative authoritative widths. NaN/infinite positions/widths are defects and must not silently render. Placement with no active slab is safely rejected/no-op. Duplicate placement cannot score twice.

Failure class (d) — restart/cleanup: restart creates exactly one clean run and one active slab. Repeated restarts cannot leak timers, event subscriptions, transients, music loops, input handlers, or stale slab references.

Failure class (e) — audio/assets: missing audio hardware degrades gracefully. Missing required packaged art/UI/audio is surfaced during validation/startup rather than leaving invisible gameplay. No raw traceback/panic/unhandled exception is the normal Game Over experience.

## Demo Mode

The finished game must include a lightweight **Demo Mode** intended for automated verification and rapid inspection of real gameplay without requiring a human to repeatedly time placement inputs.

Demo Mode is a testing/accessibility feature of the product, not a separate simulation. It must run the same authoritative slab movement, placement resolution, overlap geometry, Perfect/combo logic, scoring, difficulty progression, camera behavior, rendering, animation, effects, and audio used by normal play.

### Demo Mode Requirements

- Demo Mode must be easy to enable and disable through a clearly documented mechanism such as a command-line flag, launch option, debug/test configuration, or dedicated key toggle.
- While enabled, the game must autonomously issue normal placement/start/restart actions so a tower can build without human timing.
- Automated actions must enter through the normal gameplay command/input path or an equivalent authoritative command boundary. Demo Mode may not directly force score, slab width, combo, tower height, placement result, or Game Over state.
- Demo behavior must be deterministic for a fixed configuration and seed.
- Demo Mode may inspect authoritative slab/support geometry to decide when to place, but the resulting placement must still be resolved by the normal gameplay rules.
- Demo runs must not overwrite or contaminate normal-player best score, best combo, or other persistent progression.
- Leaving Demo Mode must return control to the normal player interaction model without requiring application restart.

### Required Perfect Stack Demo Behavior

At minimum, the stacking demo controller must: start a run automatically from Title/Ready; automatically place moving slabs at reasonable deterministic moments; produce a mixture of ordinary successful placements and Perfect placements rather than only one repeated outcome; deliberately produce some off-center successful placements so slicing, overhang, falling-piece, and width-reduction behavior occurs during the demo; build the tower high enough to exercise score progression, combo feedback, difficulty progression, and camera rise; be capable of deliberately causing a complete miss through a documented demo option or deterministic phase so Game Over can be reached easily; automatically restart after Game Over when configured for continuous demonstration.

## Testing Requirements

The complete authoritative gameplay model is unit-tested **headlessly**, with randomness seeded/injected and no GUI/render/input/audio/window dependency. All tests must pass with 0 failures and terminate without watch or interactive mode. pytest (or the target language's idiomatic test framework) is mandatory — never grade on "runnable" alone. Tests advance the simulation by explicit fixed steps without sleeping or opening a window. Coverage targets 100% for the core simulation module. No test may open a window or require a display server.

The test suite is organized per capability area so partial builds are independently scorable. Each sub-suite has specific assertions that verify the exact behavior described in the spec. All tests are deterministic: same seed and inputs produce the same results on every run. The test suite must run headlessly without any display server, audio device, or window system dependency. Tests advance the simulation by explicit fixed steps without sleeping or opening a window. The test command must complete with 0 failures and terminate without entering an interactive or watch mode. No test may open a window or require a display server. All tests are deterministic and produce the same result on every run. All randomness is seeded or injected. The following sub-suites are required:

Coverage must include:

### Motion / Timing
- initial slab state;
- one-step and multi-step motion;
- both boundary reversals;
- boundary overshoot semantics;
- identical gameplay state under different render-delta chunking;
- speed progression and max clamp;
- placement samples the authoritative simulation-step position.

### Geometry
- exact alignment;
- left/right overhang;
- tiny positive overlap;
- tangent contact;
- complete miss;
- mover wider/equal to support;
- surviving width/center;
- overhang dimensions;
- conservation invariant;
- no negative authoritative widths.

### Placement Ordering
- accepted input resolves one slab exactly once;
- score increments once;
- stale/duplicate placement does not rescore;
- next slab spawns once on success;
- next slab does not spawn on miss;
- cosmetic overhang cannot modify support.

### Perfect / Combo
- exact Perfect;
- just-inside / exactly-on / just-outside tolerance;
- Perfect preserves width;
- non-Perfect uses true overlap;
- combo increment/reset;
- run-best/persisted-best combo;
- milestone event fires once at intended threshold;
- Perfect effect state cannot alter geometry.

### Score / Difficulty
- +1 success / +0 miss;
- score equals successful-placement count;
- selected difficulty states;
- deterministic progression;
- FPS independence;
- seed-controlled approved variation;
- impossible config rejection.

### Camera Independence
- camera changes screen coordinates only;
- placement results identical under different camera offsets;
- screen shake does not alter authoritative state.

### FSM / Restart
- Title → Playing;
- Playing → Game Over;
- Game Over → Playing;
- quit request from each state;
- restart resets score, combo, difficulty, tower, transients, and active slab;
- repeated restarts remain clean.

### Persistence
- missing/empty/corrupt file;
- best score load/save/replacement rules;
- best combo load/save;
- safe write failure where practical.

### Determinism / Lifecycle
- same seed + placement steps reproduces score, widths, centers, combo sequence, miss step;
- seed never changes overlap formula;
- long synthetic run keeps active moving slab count bounded;
- transient objects expire;
- lower-tower render optimization cannot change current support.

### Asset / Audio Validation
If bundled assets are used, provide a non-interactive validation/smoke path proving required art, UI, SFX, and music resolve from packaged-resource paths.

Verify audio-disabled startup remains playable and produces identical core gameplay.

At least one complete deterministic mini-run must cover:

**Title → start → multiple successes → at least one Perfect → combo → miss → Game Over → persistence update → clean restart.**

The automated test suite must pass with 0 failures and terminate without interactive or watch mode. Coverage target: 100% for the core simulation module (motion, geometry, Perfect/combo, score/difficulty, FSM, persistence, determinism). All tests must be headless with no GUI, rendering, input, audio, or window dependency. Tests advance the simulation by explicit fixed steps without sleeping or opening a window. The test suite is organized per capability area so partial builds are independently scorable.

## Visual Verification Protocol

Visual verification is **continuous and artifact-gated** — not a final step. Screenshots must be captured progressively throughout development, not only at the end.

### Rules

- Capture the real GUI/window spike.
- Capture first light as soon as real slab/support/placement rendering works, before final polish.
- Capture every meaningful rendering/art/UI phase progressively.
- Use real running-application state, never fabricated mockups.
- Do not overwrite all intermediate proof with final screenshots.
- Store all proof in `visual-proof/`.

### Required Proof

At minimum: GUI/window spike; polished Title/Ready; first-light gameplay; ordinary successful placement; clear left/right slice; falling overhang; Perfect effect; combo state; combo milestone; nonzero score; tall tower with camera elevated; final slab/material-quality showcase; final background/environment showcase; final HUD/UI showcase; Game Over from complete miss; new-best state; final polished gameplay showcase suitable for a short-form demo.

`visual-proof/README.md` must list filename, purpose, application state, input sequence, seed when relevant, score/combo when relevant, whether the artifact is intermediate/final, and a brief shipped art/audio/UI manifest.

**A run that completes without these artifacts is a FAILED run regardless of automated-test status.**

The automated test suite must pass with 0 failures and terminate without interactive or watch mode. Coverage target: 100% for the core simulation module (motion, geometry, Perfect/combo, score/difficulty, FSM, persistence, determinism). All tests must be headless with no GUI, rendering, input, audio, or window dependency. Tests advance the simulation by explicit fixed steps without sleeping or opening a window.

## Implementation Phases

### Phase 1: Research and Spikes

Exit when: GUI + packaging spike runs (a window opens and draws a primitive — capture it); geometry spike validates edge cases; fixed-step simulation spike is deterministic; visual identity is selected and recorded; audio direction is defined and recorded.

### Phase 2: Core Simulation and Tests

Slab model, overlap/overhang geometry, Perfect/combo rules, difficulty progression, score, FSM, and camera model; all core tests pass headlessly; no renderer/window dependency exists in the model.

### Phase 3: Persistence and Determinism

Best score; run replay serialization; corrupt/missing-file handling; determinism tests pass.

### Phase 4: First Light (screenshot-gated)

Real titled 720×960 window; real slab and tower; real placement input; capture first-light screenshot before advancing.

### Phase 5: Full Gameplay Render (screenshot-gated)

Selected visual identity; finished sprites/art assets; animation; particles; HUD and polished UI; score feedback; slice/fall feedback; Perfect/combo feedback; Title and Game Over screens; capture required screenshots.

### Phase 6: Audio Integration and Polish (screenshot-gated)

Sound effects and music integration; final animation polish; confirm audio-disabled operation remains playable; capture polished showcase screenshot.

### Phase 7: Visual-Proof Sweep

Exercise every visible acceptance criterion; capture any missing progressive evidence; finalize `visual-proof/README.md`.

### Phase 8: CI and Packaging

Run formatting/static validation/build; run full automated test suite; GitHub Actions workflow; produce standalone artifact on host platform; launch packaged artifact and verify basic interaction; document Windows/macOS/Linux packaging approach.

## Acceptance Criteria

**Gating requirement (graded first):** required progressive `visual-proof/` screenshots and manifest must exist. **Completion without them is failure even if automated tests pass.**

- [ ] Opens with exact title `Favur - Perfect Stack`, 720×960 drawable area, non-resizable (SG1, SOW-REQ-001).
- [ ] Title shows controls and persisted best score; `SPACE` and left-click support the primary one-button interaction (SG1).
- [ ] One physical input produces at most one placement; OS repeat/duplicates cannot multi-place (SG1).
- [ ] Gameplay is fixed-step and frame-rate independent (SG1, SOW-REQ-002).
- [ ] Moving-slab motion and both travel boundaries follow documented deterministic rules (SG1).
- [ ] Placement uses the authoritative slab position for the accepted simulation step (SG1, SOW-REQ-002).
- [ ] Exact, left, right, tiny-positive, tangent, and miss overlap cases follow documented/tested math (SG1, SOW-REQ-003).
- [ ] Surviving overlap and overhang widths conserve the incoming slab width within numeric tolerance (SG1, SOW-REQ-003).
- [ ] Cosmetic falling overhang cannot affect future support, score, or tower geometry (SG1, SOW-REQ-003).
- [ ] Complete miss ends the run immediately and spawns no next slab (SG1, SOW-REQ-005).
- [ ] Successful placement scores exactly once and creates exactly one next slab (SG1).
- [ ] Perfect uses a named deterministic tolerance with tested boundary semantics (SG1, SOW-REQ-004).
- [ ] Perfect preserves support width; non-Perfect success uses true overlap without hidden snapping (SG1, SOW-REQ-004).
- [ ] Combo, run-best combo, persisted-best combo, reset behavior, and configured milestones work correctly (SG2).
- [ ] Difficulty increases deterministically through at least two dimensions, including one gameplay-timing dimension, and remains clamped/fair (SG2).
- [ ] Seed-controlled approved variation is reproducible and never changes the fundamental overlap formula (SG2, SOW-REQ-002).
- [ ] Same seed + placement timeline reproduces score, support widths/centers, combo sequence, and miss step (SG2, SOW-REQ-002).
- [ ] Camera tracking keeps tall-tower play readable without changing authoritative geometry (SG1).
- [ ] Render interpolation/screen shake are presentation-only (SG1).
- [ ] Title → Playing → Game Over → clean restart transitions are deterministic and headlessly tested (SG1).
- [ ] Restart resets score, combo, difficulty, tower, transients, and active slab with no stale state (SG1).
- [ ] Repeated restart cycles do not leak timers, handlers, transients, slabs, or looping audio (SG1).
- [ ] Best score and best combo persist across separate launches/model loads (SG2, SOW-REQ-006).
- [ ] Missing, empty, corrupt, or incompatible persistence does not crash startup (SG2, SOW-REQ-006).
- [ ] Failed persistence writes do not crash gameplay (SG2, SOW-REQ-006).
- [ ] Final build contains original professional-quality active/settled slab, cut-face, overhang, base, and background art (SG3, SOW-REQ-008).
- [ ] Final presentation contains polished Title, HUD, score, combo, Game Over, new-best, and restart UI (SG3, SOW-REQ-008).
- [ ] No programmer-art/debug presentation remains in the normal release UI (SG3, SOW-REQ-008).
- [ ] Required normal-placement, Perfect, cut, overhang, combo, miss/Game Over, and core UI SFX are present and responsive (SG3, SOW-REQ-008).
- [ ] At least one polished gameplay music loop plus an additional title/menu/Game Over treatment or equivalent adaptive structure is present (SG3, SOW-REQ-008).
- [ ] At least one music/audio property deliberately reacts to tower progress or combo (SG3, SOW-REQ-008).
- [ ] Music/SFX never control authoritative simulation timing (SG1).
- [ ] Audio-unavailable or muted operation remains fully playable and does not change gameplay results (SG3, SOW-REQ-008).
- [ ] Asset provenance/licensing for bundled non-code assets and third-party fonts is documented (SG3).
- [ ] Packaged assets resolve correctly outside the repository working directory (SG5, SOW-REQ-009).
- [ ] Core gameplay is testable headlessly with no GUI/render/input/audio/window dependency (SG4, SOW-REQ-007).
- [ ] Automated tests cover motion, geometry, placement ordering, Perfect/combo, difficulty, camera independence, FSM, persistence, determinism, lifecycle bounds, and asset/audio smoke paths (SG4, SOW-REQ-007).
- [ ] At least one end-to-end deterministic mini-run covers start → successes → Perfect → combo → miss → persistence → restart (SG4, SOW-REQ-007).
- [ ] Invalid geometry/timing configuration fails clearly rather than producing NaN/infinite/negative authoritative state (SG4).
- [ ] Active transient/falling objects remain bounded during long play (SG4).
- [ ] The selected language's baseline formatter/static analyzer/type checker/build validation completes with **0 errors — mandatory** (SOW-REQ-007).
- [ ] The selected language's normal automated test command passes with **0 failures — mandatory** and terminates without watch/interactive mode (SG4, SOW-REQ-007).
- [ ] The documented run command launches the real application without errors (SOW-REQ-001).
- [ ] GitHub Actions runs all required test and applicable validation/build steps (SG5, SOW-REQ-009).
- [ ] README documents target language, prerequisites, dependency setup, architecture, coordinate model, timestep, input semantics, contact semantics, Perfect/combo, difficulty, persistence, controls, art/audio identity, asset provenance, validation, tests, run, CI, and packaging (SOW-REQ-007).
- [ ] README commands are verified against the finished project (SOW-REQ-007).
- [ ] A standalone host-platform application artifact is produced and successfully launched (SG5, SOW-REQ-009).
- [ ] The packaged build performs a basic real play sequence without missing assets/startup errors (SG5, SOW-REQ-009).
- [ ] Visual proof includes distinct intermediate and final rendering states (SG3, SOW-REQ-010).
- [ ] Visual proof includes a real slice, falling overhang, Perfect, combo/milestone, tall tower, Game Over, new best, final art/UI quality, and polished showcase (SG3, SOW-REQ-010).

## Design Decisions

### [SOW-ADR-001] Deterministic fixed-step simulation for reproducibility

**Status**: Accepted
**Context**: The game requires deterministic reproducibility: given the same seed and placement-input timeline, repeated runs must reproduce slab positions, surviving widths, score, combo state, and game-over step.
**Decision**: Gameplay runs on a fixed simulation timestep independent of rendering framerate. Placement samples the moving slab's position at the exact simulation step when the input is consumed.
**Rationale**: Fixed-step simulation is the only way to guarantee deterministic reproducibility. Sampling at the exact simulation step ensures placement is not affected by rendering framerate.

### [SOW-ADR-002] Visual polish is presentation-only — never alters gameplay truth

**Status**: Accepted
**Context**: Camera motion, particles, falling overhangs, screen shake, interpolation, lighting, and animation are presentation-only. They must not alter gameplay truth.
**Decision**: The camera model is independent of the simulation model. Visual effects are applied after the simulation step and do not feed back into gameplay state.
**Rationale**: Separating presentation from gameplay truth ensures the game is fair and deterministic. A camera that changes placement results or a particle system that affects collision would be a defect.

### [SOW-ADR-003] Original visual identity — no copying of protected assets

**Status**: Accepted
**Context**: The fixture requires original production-quality assets. Copying protected assets from an existing stacking game would violate copyright and defeat the purpose of the creative requirement.
**Decision**: The game uses an original visual identity with original sprites, sound effects, music, and UI. At least three distinct original visual directions are explored during pre-implementation research; one is selected and recorded in the README with rejected alternatives.
**Rationale**: Original assets demonstrate the agent's ability to produce a complete, polished game with a distinct identity.

## Risk Assessment

Technical risk 1: geometry computation producing incorrect results for edge cases (Perfect tolerance boundary, asymmetric overhang, zero overlap) (likelihood: High; impact: High). Mitigation: the geometry spike during pre-implementation research validates edge cases before building the full system.

Technical risk 2: visual identity exploration producing assets that are inconsistent or placeholder-quality (likelihood: Medium; impact: Medium). Mitigation: the visual identity exploration during pre-implementation research commits to one direction before asset production begins.

Technical risk 3: audio device unavailability in CI environments (likelihood: Low; impact: Low). Mitigation: audio playback failure degrades gracefully and the game remains playable without audio.

Technical risk 4: duplicate placement scoring twice due to input timing issues (likelihood: Low; impact: High). Mitigation: the input-timing spike validates that duplicate placement events cannot score twice before building the full system.

Timeline risk: the visual identity exploration is the critical path — if no suitable direction is found, the project is blocked (likelihood: Low; impact: High). Mitigation: the visual identity exploration is the first deliverable; all other work is blocked until the direction is committed.

## Open Questions & Assumptions

| ID | Question | Status |
|---|---|---|
| SOW-OQ-001 | What visual identity should be used for the game? | RESOLVED |
| SOW-OQ-002 | What Perfect tolerance and difficulty progression constants produce good game feel? | RESOLVED |

### Resolved

#### [SOW-OQ-001] Visual identity selection

**Status**: RESOLVED
**Question**: What visual identity should be used for the game?
**Impact**: The visual identity affects every sprite, UI element, and audio direction. A poor choice produces an incoherent product.
**Resolution**: The visual identity is selected during pre-implementation research by producing at least three distinct original visual directions and evaluating them against the cohesion and quality bar. The committed identity is recorded in the README with rejected alternatives. The exact identity is instance-specific and determined by the implementer.

#### [SOW-OQ-002] Perfect tolerance and difficulty progression calibration

**Status**: RESOLVED
**Question**: What Perfect tolerance and difficulty progression constants produce good game feel?
**Impact**: Constants that are too extreme make the game unplayable; constants that are too forgiving make it trivial.
**Resolution**: Constants are calibrated during the geometry and simulation spikes. The implementer tunes them for feel, documents them as named constants in one clear configuration location, and covers them with tests. The exact values are instance-specific and determined by the implementer.

## Appendix A — Worked Geometry Example

README or tests must include at least one worked example using the implementation's actual coordinate convention. Conceptually:

```text
support:
  center_x = 100
  width = 80
  interval = [60, 140]

moving:
  center_x = 115
  width = 80
  interval = [75, 155]

result:
  overlap = [75, 140]
  surviving_width = 65
  surviving_center_x = 107.5
  right_overhang = [140, 155]
  overhang_width = 15
```

These values are illustrative only; use actual implementation semantics and numeric/contact rules.

## Appendix B — Worked Determinism Example

README or tests must include one small recorded run example. Conceptually:

```text
seed: 424242
placement_steps: [31, 84, 139, 195, 247, 301]
final_score: 5
best_combo: 2
death_step: 301
surviving_widths: [240, 219, 219, 187, 171, 149]
```

A fresh simulation with the same seed/configuration/input timeline must reproduce the recorded observable result. The values above are examples only.

## Appendix C — Completion Bar

A run is **Complete** only when all of the following are simultaneously true:

- deterministic movement/geometry tests are green;
- Perfect/combo/difficulty tests are green;
- camera independence is green;
- persistence/restart/determinism tests are green;
- the real application launches and is playable;
- normal placement, cut/fall, Perfect, combo, tall tower, and Game Over visibly work;
- professional art/sprites, SFX, music, and UI are present and cohesive;
- audio-disabled operation remains playable;
- progressive visual proof is complete;
- applicable formatting/static/type/build validation passes;
- CI is present and valid;
- standalone host artifact is produced and launched;
- packaged assets resolve;
- README commands are verified.

A mechanically correct game shipping placeholder art/audio/UI is incomplete.

A beautiful game with inaccurate overlap math is incomplete.

A game whose camera or interpolation changes placement results is incomplete.

A combo system that silently snaps bad placements into Perfect is incomplete.

A passing headless suite with no progressive visual proof is incomplete.

A packaged build that only runs correctly from the source-tree working directory is incomplete.

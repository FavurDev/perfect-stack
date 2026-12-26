# Visual Proof Manifest

Retained visual evidence for Perfect Stack. Every capture in this directory is taken from the
real running Electron application (never a fabricated or offscreen render). Captures are retained
permanently and are never overwritten by later milestones.

## Manifest

| Filename | Purpose | Application State | Input Sequence | Seed Relevance | Score / Combo | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `01-gui-window-spike.png` | Prove the Sprint 1 GUI spike: real fixed-size Electron window titled `Favur - Perfect Stack`, exact 720x960 logical drawable area, non-resizable, one primitive Canvas 2D slab, and observable physical input feedback. | Development build (`npm run dev`) after one physical SPACE press and one physical left-click. Canvas readout shows `SPACE count: 1`, `LEFT-CLICK count: 1`, `Last input: LEFT-CLICK (#1)`; the single primitive slab is centered on the tower axis. | 1) Launch `npm run dev`; 2) press SPACE once (key down + up); 3) left-click once at the canvas center; 4) capture the running window; 5) press Escape to quit. | Not applicable — the spike has no simulation, no RNG, and no seed. Determinism and seeded runs arrive with the simulation milestone. | Not applicable — no scoring, combo, or placement logic exists in the spike. | Intermediate (retained permanently; never overwritten) |
| `02-first-light.png` | Prove Milestone 2 first light: the real fixed-step active slab, settled tower/base, authoritative placement geometry, and the persisted-bests HUD readout in the exact `Favur - Perfect Stack` 720x960 non-resizable running window. | Development build (`npx electron . --user-data-dir=<temp>`) after one real SPACE placement and one real left-click placement. Canvas readout: `SCORE 2`, `STATE: Playing  LEVEL: 2  COMBO: 0`, `BEST: 0  BEST COMBO: 0  MUTE: OFF`, `LAST: SUCCESS (width 120px)`. Three settled slabs (base plus two placed) and one active golden slab; no bottom prompt. Window title `Favur - Perfect Stack`, 720x960 logical drawable area, non-resizable. | 1) Launch `npx electron . --user-data-dir=<temp>`; 2) press SPACE (Title -> Playing); 3) press SPACE (place: SCORE 1, LEVEL 1); 4) left-click canvas center (place: SCORE 2, LEVEL 2); 5) capture the running window. | Seed `1` (renderer default seed in `src/renderer.ts`); deterministic fixed-step simulation with real-time physical input placement steps. | `SCORE 2`, `COMBO: 0`, `BEST: 0`, `BEST COMBO: 0` (fresh isolated user-data directory; no prior bests on disk). | Intermediate (retained permanently; never overwritten) |

### Supplementary captures

These two captures are intermediate frames from the same Task 3 launch sequence and are retained as
supplementary evidence only; they are not milestone proof captures.

| Filename | Purpose | Application State | Input Sequence | Seed Relevance | Score / Combo | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `02-first-light-before.png` | Supplementary: Title frame before any physical input, showing the base slab and the bottom start prompt. | `SCORE 0`, `STATE: Title  LEVEL: 0  COMBO: 0`, `BEST: 0  BEST COMBO: 0  MUTE: OFF`; single base slab; bottom prompt `SPACE or Left-Click to Start` / `ESC to Quit`. | 1) Launch; 2) capture before input. | Seed `1` (renderer default). | `SCORE 0`, `COMBO: 0`, `BEST: 0`, `BEST COMBO: 0`. | Supplementary (retained; never overwritten) |
| `02-first-light-after-start.png` | Supplementary: Playing frame immediately after the SPACE start press, showing the first active slab in motion above the base. | `SCORE 0`, `STATE: Playing  LEVEL: 0  COMBO: 0`, `BEST: 0  BEST COMBO: 0  MUTE: OFF`; base slab plus one active golden slab; no bottom prompt. | 1) Launch; 2) press SPACE (Title -> Playing); 3) capture. | Seed `1` (renderer default). | `SCORE 0`, `COMBO: 0`, `BEST: 0`, `BEST COMBO: 0`. | Supplementary (retained; never overwritten) |

## Sprint 3 — M3 Aurora Slate Presentation Proof (Task 5)

Captures 03–10 prove the finished Aurora Slate presentation in the real running window. Captures 04–08
and 10 are new captures from the Sprint 3 demo launch sequence. Captures 03 and 09 were re-captured
from the repaired build after the Sprint 3 Task 2 repair (prompt/key-hint separation, RF-246c184e1276fb46a0ae)
so the proof reflects the fixed Title and Game Over layout; every file is distinct and retained.

| Filename | Purpose | Application State | Input Sequence | Seed Relevance | Score / Combo | Status | Observation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `03-title-aurora.png` | Title screen of the finished Aurora Slate presentation (wordmark `PERFECT STACK`, subtitle `ONE BUTTON. PURE PRECISION.`, start prompt `PRESS SPACE OR CLICK TO START`, secondary key hint `M Mute · Esc Quit` separated above the prompt, layered aurora background, base slab). | Title; no gameplay HUD row is drawn on the Title screen (no score, `BEST`, combo, `DEMO` or `AUDIO` readout). | Re-captured after the Task 2 repair from a real launch (`node tmp/launch-electron.cjs tmp/t2r-title-userdata`, window `win_000009`). | Seed `1` (renderer default). | No gameplay HUD on Title (score 0 / no combo). | Final (re-captured; retained). | `obs_000143` — prompt and key hint are clearly separated lines inside the bottom prompt band. |
| `04-ordinary-placement.png` | Ordinary (non-Perfect) placement — settled tower of slabs with the active slab in motion above the support, readable active/support geometry and polished HUD. | Playing, `DEMO`, `BEST 0`, score 8, combo x2, `AUDIO ON`. | `--demo --demo-loop --demo-miss-at=14`; demo places via ordinary GameCommands. | Seed `1`. | 8 / x2. | Final (new; retained). | `obs_000102` (crop `obs_000138`). |
| `05-left-slice.png` | Left-side slice — a left overhang piece detached and falling beside the tower, surviving support geometry and HUD readable. | Playing, `DEMO`, `BEST 0`, score 6, `AUDIO ON`; falling left overhang at the tower's left edge. | `--demo --demo-loop --demo-miss-at=14`; demo ordinary slice at level 5. | Seed `1`. | 6 / no combo. | Final (new; retained). | `obs_000114` (crop `obs_000137`). |
| `06-right-slice-overhang.png` | Right-side slice with falling overhang — active slab overhanging to the right, detached overhang piece falling at the left, camera-tracked tower readable. | Playing, `DEMO`, `BEST 0`, score 12, `AUDIO ON`. | `--demo --demo-loop --demo-miss-at=14`; demo ordinary slice at level 11. | Seed `1`. | 12 / no combo. | Final (new; retained). | `obs_000130` (crop `obs_000139`). |
| `07-perfect-combo.png` | Perfect placement with combo milestone — golden milestone burst ring and particles around the placed slab, combo badge in the HUD. | Playing, `DEMO`, `BEST 0`, score 11, combo x5, `AUDIO ON`. | `--demo --demo-loop --demo-miss-at=14`; demo Perfect streak. | Seed `1`. | 11 / x5. | Final (new; retained). | `obs_000105` (crop `obs_000141`). |
| `08-tall-tower.png` | Tall tower at level 12+ — camera-tracked active/support geometry remains readable, tower stack fills the lower playfield, falling overhang visible. | Playing, `DEMO`, `BEST 0`, score 12, `AUDIO ON`. | `--demo --demo-loop --demo-miss-at=14`; demo reaches level 12 through normal commands. | Seed `1`. | 12 / no combo. | Final (new; retained). | `obs_000116` (crop `obs_000142`). |
| `09-game-over-new-best.png` | Polished Game Over screen with the New Best badge. | GameOver, `SCORE 2`, `BEST 2 · BEST COMBO 0`, `NEW BEST` badge, `PRESS R TO RESTART`, secondary key hint `M Mute · Esc Quit` separated above the prompt. | Re-captured after the Task 2 repair from a real launch (`node tmp/launch-electron.cjs tmp/t2r-gameover-userdata -- --demo --demo-miss-at=2 --no-demo-loop`, window `win_000010`). | Seed `1`. | 2 / no combo. | Final (re-captured; retained). | `obs_000144` — prompt and key hint are clearly separated lines inside the bottom prompt band. |
| `10-restart.png` | Clean playable run after Game Over -> restart — score reset to 0, fresh base slab and active slab in motion, HUD reset. | Playing, `DEMO`, `BEST 0`, score 0, `AUDIO ON`. | `--demo --demo-loop --demo-miss-at=14`; demo restart after Game Over (loop). | Seed `1`. | 0 / no combo. | Final (new; retained). | `obs_000110` (crop `obs_000140`). |

### Capture notes and limitations (Sprint 3)

- **Launch command:** `node tmp/launch-electron.cjs tmp/t5e-userdata -- --demo --demo-loop --demo-miss-at=14`
  (workspace-local Electron binary, isolated user-data directory, no-write persistence port).
  Captures 03 and 09 were re-captured after the Task 2 repair with
  `node tmp/launch-electron.cjs tmp/t2r-title-userdata` (Title) and
  `node tmp/launch-electron.cjs tmp/t2r-gameover-userdata -- --demo --demo-miss-at=2 --no-demo-loop`
  (Game Over with New Best).
- **Window facts:** title `Favur - Perfect Stack`, client capture 1079x1440 physical pixels at 150%
  monitor scale, estimated 720x960 logical pixels, non-resizable.
- **Capture metadata:** native capture receipts report `source_receipt_unavailable` /
  `application_scope_unknown` (a corroboration gap, not a product failure); the pixels are retained
  and were visually inspected.
- **Audio:** the HUD shows `AUDIO ON`; no audio-device output could be observed from the window
  capture. Audio asset validity is covered by `tests/assetAudio.test.ts`.
- **Demo marker:** the HUD shows `DEMO` in the left band while Demo Mode is active (drawn by
  `src/render/hud.ts` when `demoActive` is true).
- **Earlier captures preserved:** `01-gui-window-spike.png` and `02-first-light.png` were not
  overwritten; `03-title-aurora.png` and `09-game-over-new-best.png` were re-captured after the
  Task 2 repair (previous versions remain in git history).

## Sprint 4 — M4 Final Showcase Captures (Task 1)

Captures 11–13 are the three distinct final showcase captures required by Sprint 4 Task 1. Each was
taken from a real running Electron window with an isolated user-data directory; none overwrites an
earlier intermediate capture.

| Filename | Purpose | Application State | Input Sequence | Seed Relevance | Score / Combo | Status | Observation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `11-slab-material.png` | Final slab/material-quality showcase — slab face (translucent frosted glass with inner refraction band), edge lighting (crisp `SLAB_EDGE` outlines on settled slabs, brightest `SLAB_ACTIVE_EDGE` outline on the active slab), cut/overhang treatment (trimmed slab widths in the tower plus a detached overhang piece tumbling at the tower's left edge), and material contrast between the bright active slab and the darker settled slabs. | Playing, `DEMO`, `BEST 0`, score 6, `AUDIO ON`; seven-slab tower with trimmed widths, detached rotating overhang piece at the left edge, active slab in motion above the support. | `node tmp/launch-electron.cjs tmp/s4-13-userdata -- --demo --demo-loop --demo-miss-at=14`; captured during the demo's ordinary slice at level 5 (window `win_000001`). | Seed `1` (renderer default). | 6 / no combo. | Final (new; retained). | `obs_000003` (workspace copy `tmp/s4-13-c.png`). |
| `12-background-environment.png` | Final background/environment showcase — the finished Aurora Slate environment (deep indigo sky gradient, layered translucent ridge silhouettes, soft bokeh light motes) visible without obscuring gameplay geometry or HUD. | Playing, `DEMO`, `BEST 0`, score 0, `AUDIO ON`; base slab plus first active slab in motion; full aurora background visible behind the playfield and HUD band. | `node tmp/launch-electron.cjs tmp/s4-12d-userdata -- --demo --demo-loop --demo-miss-at=14`; captured at the start of a run (window `win_000015`). | Seed `1` (renderer default). | 0 / no combo. | Final (new; retained). | `obs_000170` (window `win_000015`, process `node-c08239`). |
| `13-hud-ui.png` | Final HUD/UI showcase — finished HUD hierarchy and typography: centered score numeral, left `BEST` label with `DEMO` marker, right combo badge and `AUDIO ON` readout, separated from the playfield by the subtle `hud-frame` band; all readouts legible and unobstructed. | Playing, `DEMO`, `BEST 0`, score 8, combo x2, `AUDIO ON`; HUD band fully visible above the tower and active slab. | `node tmp/launch-electron.cjs tmp/s4-13-userdata -- --demo --demo-loop --demo-miss-at=14`; captured during the demo's Perfect streak (window `win_000001`). | Seed `1` (renderer default). | 8 / x2. | Final (new; retained). | `obs_000005` (workspace copy `tmp/s4-13-e.png`). |
| `17-packaged-showcase.png` | Final polished gameplay showcase from the packaged Windows portable build launched outside the repository — readable HUD (`1`, `BEST 0`, `AUDIO ON`), base slab, narrowed sliced slab, active slab in motion, coherent Aurora Slate art (indigo sky, layered ridges, bokeh motes, frosted glass slabs), no `DEMO` marker, no debug overlay or diagnostic readout. | Playing (physical play, no demo flags), `BEST 0`, score 1, `AUDIO ON`; base slab plus a narrowed placed slab flush to the base's left edge and the next active slab in motion. | `node tmp/launch-packaged.cjs release/PerfectStack-portable.exe perfect-stack-packaged-run -- --enable-logging --log-file=<temp>/chromium.log` (cwd outside the repository, isolated `--user-data-dir`); SPACE (start), wait 500 ms, SPACE (slice placement, score 1); captured from the packaged window `win_000002`. | Seed `1` (renderer default). | 1 / no combo. | Final (new; retained). | `obs_000010` (full-frame crop `obs_000017`, workspace copy `tmp/p17-press2.png`). |

### Capture notes and limitations (Sprint 4)

- **Launch command (captures 11 and 13):** `node tmp/launch-electron.cjs tmp/s4-13-userdata -- --demo --demo-loop --demo-miss-at=14`
  (workspace-local Electron binary, isolated user-data directory, no-write persistence port).
  Capture 12 was taken from the retained Sprint 4 launch `node tmp/launch-electron.cjs tmp/s4-12d-userdata -- --demo --demo-loop --demo-miss-at=14`.
- **Window facts:** title `Favur - Perfect Stack`, client capture 1079x1440 physical pixels at 150%
  monitor scale, estimated 720x960 logical pixels, non-resizable.
- **Capture metadata:** native capture receipts report `source_receipt_unavailable` /
  `application_scope_unknown` (a corroboration gap, not a product failure); the pixels are retained
  and were visually inspected.
- **Capture 11 supersedes an earlier Sprint 4 draft:** the first `11-slab-material.png` (score 13,
  Perfect burst) showed slab faces and edge lighting but no cut/overhang treatment, so it was
  replaced by `obs_000003`, which shows trimmed slab widths and a detached falling overhang piece.
  The earlier draft was untracked and is not retained.
- **Amber cut-face flash:** the `cut-face-flash` effect lasts 180 ms and was not caught in a still
  frame; the cut treatment is evidenced by the trimmed slab widths and the detached overhang piece.
  A faint warm edge is visible on the falling piece in `11-slab-material.png`.
- **Audio:** the HUD shows `AUDIO ON`; no audio-device output could be observed from the window
  capture. Audio asset validity is covered by `tests/assetAudio.test.ts`.
- **Demo marker:** the HUD shows `DEMO` in the left band while Demo Mode is active (drawn by
  `src/render/hud.ts` when `demoActive` is true).
- **Earlier captures preserved:** `01-gui-window-spike.png` and `02-first-light.png` were not
  overwritten; `03-title-aurora.png` and `09-game-over-new-best.png` were re-captured after the
  Sprint 3 Task 2 repair (previous versions remain in git history).

### Capture notes and limitations (Sprint 4 Task 4 — packaged showcase)

- **Launch command:** `node tmp/launch-packaged.cjs release/PerfectStack-portable.exe perfect-stack-packaged-run -- --enable-logging --log-file=<temp>/chromium.log`
  (portable stub, working directory and `--user-data-dir` under `%TEMP%` outside the repository,
  window `win_000002`, process `node-6db714`). The portable stub extracted to `%TEMP%` and
  launched `Perfect Stack.exe` with `--app-path=...\resources\app.asar`.
- **Physical play sequence:** Title (`obs_000008`) → SPACE start (`obs_000009`) → wait 500 ms,
  SPACE slice placement, score 1 (`obs_000010`) → wait 1100 ms, SPACE complete miss → Game Over
  `SCORE 1`, `BEST 1 · BEST COMBO 0`, `NEW BEST` (`obs_000014`) → `R` restart, score 0,
  `BEST 1` (`obs_000016`). No demo flags and no state injection were used.
- **Window facts:** title `Favur - Perfect Stack`, client capture 1079x1440 physical pixels at
  150% monitor scale, estimated 720x960 logical pixels, non-resizable.
- **Capture metadata:** native capture receipts report `source_receipt_unavailable` /
  `application_scope_unknown` (`capture_status: unverified`) — a corroboration gap, not a
  product failure; the pixels are retained and were visually inspected.
- **Showcase frame limitation:** the detached falling overhang piece is not visible (the 900 ms
  overhang lifetime expired before the capture); the slice is evidenced by the narrowed placed
  slab width. No combo badge is shown (combo 0).
- **Audio:** the HUD shows `AUDIO ON`; no audio-device output could be observed from the window
  capture. Audio asset validity is covered by `tests/assetAudio.test.ts`.
- **Full record:** `docs/packaged-play-validation.md` retains the packaging commands, artifact
  sizes and SHA-256, packaged resource listing, launch facts, observation IDs, NSIS
  install/launch/uninstall results and limitations.

## SOW Required Proof — Seventeen-Item Mapping

Each SOW Required Proof item (`sow.md` §Visual Verification Protocol) mapped to the retained capture
whose pixels establish it. An image is reused for multiple items only where its pixels show each item.

| # | SOW Required Proof item | Capture(s) | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | GUI/window spike (`01-gui-window-spike.png`) | `01-gui-window-spike.png` | Intermediate | Sprint 1 spike; real window, primitive slab, physical input feedback. |
| 2 | Polished Title/Ready | `03-title-aurora.png` | Final | Aurora Slate Title with wordmark, subtitle, start prompt and separated key hint. |
| 3 | First-light gameplay (`02-first-light.png`) | `02-first-light.png` | Intermediate | Sprint 2 first light; geometric slabs and diagnostic readout. |
| 4 | Ordinary successful placement | `04-ordinary-placement.png` | Final | Non-Perfect placement, settled tower, active slab in motion. |
| 5 | Clear left/right slice | `05-left-slice.png`, `06-right-slice-overhang.png` | Final | Left slice (`05`) and right slice with falling overhang (`06`). |
| 6 | Falling overhang | `06-right-slice-overhang.png`, `11-slab-material.png` | Final | Detached overhang piece falling beside the tower. |
| 7 | Perfect effect | `07-perfect-combo.png` | Final | Golden milestone burst ring and particles around the placed slab. |
| 8 | Combo state | `07-perfect-combo.png`, `13-hud-ui.png` | Final | Combo badge `x5` (`07`) and `x2` (`13`) in the HUD. |
| 9 | Combo milestone | `07-perfect-combo.png` | Final | Milestone burst at combo x5. |
| 10 | Nonzero score | `04-ordinary-placement.png`, `05-left-slice.png`, `06-right-slice-overhang.png`, `07-perfect-combo.png`, `08-tall-tower.png`, `11-slab-material.png`, `13-hud-ui.png` | Final | Nonzero score numerals visible in the HUD. |
| 11 | Tall tower with camera elevated | `08-tall-tower.png` | Final | Level 12+ tower with camera tracking engaged. |
| 12 | Final slab/material-quality showcase | `11-slab-material.png` | Final | Slab face, edge lighting, cut/overhang treatment, material contrast. |
| 13 | Final background/environment showcase | `12-background-environment.png` | Final | Finished Aurora Slate environment, unobscured geometry and HUD. |
| 14 | Final HUD/UI showcase | `13-hud-ui.png` | Final | HUD hierarchy, typography and game-state readouts. |
| 15 | Game Over from complete miss | `09-game-over-new-best.png` | Final | Game Over panel after a complete miss. |
| 16 | New-best state | `09-game-over-new-best.png` | Final | `NEW BEST` badge on the Game Over panel. |
| 17 | Final polished gameplay showcase suitable for a short-form demo | `17-packaged-showcase.png` | Final | Packaged portable build launched outside the repository; physical play at score 1 with a narrowed sliced slab and active slab, readable HUD, Aurora Slate art, no `DEMO` marker or debug overlay (`obs_000010`, crop `obs_000017`). |

## Shipped Art / Audio / UI Manifest

- **Direction:** `Aurora Slate` — edge-lit frosted glass slabs against a deep indigo night sky, warm
  amber cut face, cyan Perfect pulse. See `docs/asset-ui-manifest.md` and `docs/audio-direction.md`.
- **Sprites (16 PNG, `src/assets/sprites/`):** `slab-active`, `slab-settled`, `cut-face`, `overhang`,
  `base`, `bg-sky`, `bg-ridge-far`, `bg-motes`, `particle-placement`, `fx-perfect`, `fx-milestone`,
  `fx-miss`, `title-logo`, `hud-frame`, `panel-gameover`, `new-best`.
- **Fonts (3 TTF + license, `src/assets/fonts/`):** `SpaceGrotesk-Regular.ttf` (400),
  `SpaceGrotesk-Medium.ttf` (500), `SpaceGrotesk-Bold.ttf` (700), `OFL.txt` (SIL OFL 1.1).
- **SFX (10 WAV, `src/assets/sfx/`):** `placement`, `perfect`, `slice`, `overhang-fall`,
  `combo-milestone`, `miss`, `game-over`, `ui-start`, `ui-restart`, `mute-toggle`.
- **Music (5 OGG, `src/assets/music/`):** `gameplay-loop`, `gameplay-percussion`, `gameplay-harmonic`,
  `title-loop`, `gameover`.
- **UI:** HUD band (score, `BEST`, combo badge, `DEMO` marker, `AUDIO ON`/`MUTED`), Title screen
  (wordmark, subtitle, start prompt, key hint), Game Over panel (heading, run score, best score,
  best combo, `NEW BEST` badge, restart prompt).
- **Excluded from release presentation:** the spike palette (`#0B1026`, `#1E2A5A`, `#38BDF8`,
  `#7DD3FC`, `#FCD34D`, `#E0F2FE`, `#E2E8F0`, `#94A3B8`) and the diagnostic readout are spike-only
  scaffolding. They must not appear in later release presentation.
- **Provenance:** every sprite, SFX and music file is original work authored for this project; the
  only third-party asset is the Space Grotesk font (SIL OFL 1.1). See `src/assets/README.md`.

## Packaging Evidence

`packaging-spike.log` retains the Sprint 1 `npm run dist` output, exit code, artifact path and
byte size for `release/PerfectStack-portable.exe`, plus the packaged-artifact launch
verification.

`docs/packaged-play-validation.md` retains the Sprint 4 Task 4 record: the canonical
`npm run dist` attempt (terminated at the 120 s command budget during NSIS 7z compression), the
CLI-only override build (`npm exec -- electron-builder --win -c.compression=store -c.nsis.differentialPackage=false`,
exit 0) that produced `release/PerfectStack-portable.exe` and
`release/PerfectStack-Setup-0.1.0.exe`, their byte sizes and SHA-256, the packaged
`resources/assets` and `app.asar` inspection, the outside-repository portable launch and
physical play through complete-miss Game Over, the NSIS silent install/launch/uninstall
results, and the retained limitations.
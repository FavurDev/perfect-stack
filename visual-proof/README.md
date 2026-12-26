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
| `02-first-light-before.png` | Supplementary: Title frame before any physical input, showing the base slab and the bottom start prompt. | `SCORE 0`, `STATE: Title  LEVEL: 0  COMBO: 0`, `BEST: 0  BEST COMBO: 0  MUTE: OFF`; single base slab; bottom prompt `SPACE or Left-Click to Start  |  ESC to Quit`. | 1) Launch; 2) capture before input. | Seed `1` (renderer default). | `SCORE 0`, `COMBO: 0`, `BEST: 0`, `BEST COMBO: 0`. | Supplementary (retained; never overwritten) |
| `02-first-light-after-start.png` | Supplementary: Playing frame immediately after the SPACE start press, showing the first active slab in motion above the base. | `SCORE 0`, `STATE: Playing  LEVEL: 0  COMBO: 0`, `BEST: 0  BEST COMBO: 0  MUTE: OFF`; base slab plus one active golden slab; no bottom prompt. | 1) Launch; 2) press SPACE (Title -> Playing); 3) capture. | Seed `1` (renderer default). | `SCORE 0`, `COMBO: 0`, `BEST: 0`, `BEST COMBO: 0`. | Supplementary (retained; never overwritten) |

## Shipped Art / Audio / UI Manifest

- **Current status (Sprint 1):** the GUI spike renders exactly one primitive slab (`240x48` logical
  pixels at `(240, 456)`) plus a diagnostic text readout. There is no production art, no HUD, no
  particles, no gameplay placement, and no audio.
- **Current status (Sprint 2 — first light):** the running window renders the intermediate geometric
  slab/tower/base stack (base slab, alternating placed-slab fills, one active moving slab) plus the
  HUD readout (`SCORE`, `STATE`, `LEVEL`, `COMBO`, `BEST`, `BEST COMBO`, `MUTE`, `LAST`). This is
  intermediate geometric rendering, distinct from the Sprint 1 single spike primitive and still
  intermediate prior to the M3 Aurora Slate assets.
- **Current status (Sprint 3 — M3 Aurora Slate):** the running window renders the finished Aurora
  Slate presentation: layered aurora background, sprite atlas (16 sprites + 3 fonts), polished HUD
  frame with score/combo/best/mute/demo markers, Title and Game Over screens, Perfect/milestone
  bursts, and shipped SFX (10 WAV) and music (5 OGG) assets. See `docs/asset-ui-manifest.md` and
  `docs/audio-direction.md`.
- **Excluded from release presentation:** the spike palette (`#0B1026`, `#1E2A5A`, `#38BDF8`,
  `#7DD3FC`, `#FCD34D`, `#E0F2FE`, `#E2E8F0`, `#94A3B8`) and the diagnostic readout are spike-only
  scaffolding. They must not appear in later release presentation.
- **Deferred:** production Aurora Slate assets, UI chrome, and audio are deferred to M3 and are
  tracked in `docs/asset-ui-manifest.md` and `docs/audio-direction.md`.

## Packaging Evidence

`packaging-spike.log` retains the full `npm run dist` output, exit code, artifact path and byte
size for `release/PerfectStack-portable.exe`, plus the packaged-artifact launch verification.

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

### Capture notes and limitations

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

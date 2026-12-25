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
- **Excluded from release presentation:** the spike palette (`#0B1026`, `#1E2A5A`, `#38BDF8`,
  `#7DD3FC`, `#FCD34D`, `#E0F2FE`, `#E2E8F0`, `#94A3B8`) and the diagnostic readout are spike-only
  scaffolding. They must not appear in later release presentation.
- **Deferred:** production Aurora Slate assets, UI chrome, and audio are deferred to M3 and are
  tracked in `docs/asset-ui-manifest.md` and `docs/audio-direction.md`.

## Packaging Evidence

`packaging-spike.log` retains the full `npm run dist` output, exit code, artifact path and byte
size for `release/PerfectStack-portable.exe`, plus the packaged-artifact launch verification.

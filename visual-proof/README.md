# Visual Proof Manifest

Retained visual evidence for Perfect Stack. Every capture in this directory is taken from the
real running Electron application (never a fabricated or offscreen render). Captures are retained
permanently and are never overwritten by later milestones.

## Manifest

| Filename | Purpose | Application State | Input Sequence | Seed Relevance | Score / Combo | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `01-gui-window-spike.png` | Prove the Sprint 1 GUI spike: real fixed-size Electron window titled `Favur - Perfect Stack`, exact 720x960 logical drawable area, non-resizable, one primitive Canvas 2D slab, and observable physical input feedback. | Development build (`npm run dev`) after one physical SPACE press and one physical left-click. Canvas readout shows `SPACE count: 1`, `LEFT-CLICK count: 1`, `Last input: LEFT-CLICK (#1)`; the single primitive slab is centered on the tower axis. | 1) Launch `npm run dev`; 2) press SPACE once (key down + up); 3) left-click once at the canvas center; 4) capture the running window; 5) press Escape to quit. | Not applicable — the spike has no simulation, no RNG, and no seed. Determinism and seeded runs arrive with the simulation milestone. | Not applicable — no scoring, combo, or placement logic exists in the spike. | Intermediate (retained permanently; never overwritten) |

## Shipped Art / Audio / UI Manifest

- **Current status (Sprint 1):** the GUI spike renders exactly one primitive slab (`240x48` logical
  pixels at `(240, 456)`) plus a diagnostic text readout. There is no production art, no HUD, no
  particles, no gameplay placement, and no audio.
- **Excluded from release presentation:** the spike palette (`#0B1026`, `#1E2A5A`, `#38BDF8`,
  `#7DD3FC`, `#FCD34D`, `#E0F2FE`, `#E2E8F0`, `#94A3B8`) and the diagnostic readout are spike-only
  scaffolding. They must not appear in later release presentation.
- **Deferred:** production Aurora Slate assets, UI chrome, and audio are deferred to M3 and are
  tracked in `docs/asset-ui-manifest.md` and `docs/audio-direction.md`.

## Packaging Evidence

`packaging-spike.log` retains the full `npm run dist` output, exit code, artifact path and byte
size for `release/PerfectStack-portable.exe`, plus the packaged-artifact launch verification.

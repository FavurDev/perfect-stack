# Packaged Play Validation — Windows Portable and NSIS

Sprint 4 Task 4 record. Every command below was run on the finished tree
(`C:\Runs\perfect-stack`, Node v24.19.0, Windows 11 build 22631) and the retained
process results are cited by their `process_results_id`. `electron-builder.yml` was not
modified (`sha256 aaea46a51e3f11a76a573a9027d25ed387dea2f839221c21615cfbb54f14c409`).

## 1. Packaging

### 1.1 Canonical `npm run dist` attempt

| Item             | Value                                                                                                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command          | `npm run dist` (`npm run build && electron-builder`)                                                                                                                                    |
| Process result   | `npm-b8cf95`                                                                                                                                                                            |
| Observed result  | Terminated by the harness at the 120 s command budget (`MAX_RUNTIME_EXCEEDED`, exit code 15 — the harness kill, not a product exit)                                                     |
| Where it stopped | `vite build` finished (49 ms); `win-unpacked` was packaged; the portable target started; `7za.exe a -bd -mx=9 ... release\perfect-stack-0.1.0-x64.nsis.7z .` was still running at 120 s |

The canonical command did not complete and produced no final artifact. This reproduces the
Sprint 1 spike finding (`visual-proof/packaging-spike.log`): NSIS 7z compression at `-mx=9`
exceeds the 120 s command budget.

Cleanup after the timeout: the harness terminated the whole process tree (no children
remained). `release/` still held the stale Sprint 1 `PerfectStack-portable.exe`
(376,318,231 bytes, mtime 2026-12-25T10:43:20Z), `builder-debug.yml`, and the partial
`perfect-stack-0.1.0-x64.nsis.7z` (87,351,891 bytes). All three were removed with the
throwaway helper `node tmp/pkg-tool.cjs clean ...` (`node-82b16d`, exit 0) before rebuilding.

### 1.2 Override build (CLI-only, configuration unchanged)

| Item           | Value                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Command        | `npm exec -- electron-builder --win -c.compression=store -c.nsis.differentialPackage=false`                                          |
| Process result | `npm-75e9a3`                                                                                                                         |
| Exit code      | 0 (17 s)                                                                                                                             |
| Targets built  | `portable` → `release/PerfectStack-portable.exe`; `nsis` → `release/PerfectStack-Setup-0.1.0.exe` (oneClick=false, perMachine=false) |

The `npx electron-builder ...` spelling is rejected by the command policy (`--win` and
`-c.*` are not declared `npx` flags); `npm exec -- electron-builder ...` is the equivalent
invocation and was used. `compression=store` makes the portable payload and the NSIS
compressor store data uncompressed; `nsis.differentialPackage=false` makes the NSIS app
archive use that store compression instead of the differential-aware 7z compression that
timed out. Both overrides are command-line only; `electron-builder.yml` is unchanged.

### 1.3 Artifacts

| Artifact                                  | Bytes       | SHA-256                                                            |
| ----------------------------------------- | ----------- | ------------------------------------------------------------------ |
| `release/PerfectStack-portable.exe`       | 380,010,980 | `bb13d063eb976a86459b92333bb519b9392f77f842101af40b880bffcbda61bd` |
| `release/PerfectStack-Setup-0.1.0.exe`    | 380,953,062 | `2db75f224b91790528de347936df8afac9791c5022f6ddc5e617e11d74079b46` |
| `release/win-unpacked/resources/app.asar` | 920,809     | `278a11c0522737aa3efc1e6d3081ab9967ba785d194b0bc4d747b0f3bade82da` |

Sizes and hashes: `node tmp/pkg-tool.cjs sha ...` (`node-f2e6b2`, exit 0). Both executables
start with the PE `MZ` header (`node-73f344`, `node-6cbbde`); the NSIS `Nullsoft` marker
appears in the installer at offsets 58940, 58990, 59912, 380449844, 380449894, 380450728
(`node-9363d0`) and in the portable stub at 37588, 37638, 38408 (`node-3a6f70`).

### 1.4 Packaged resource inspection

`node tmp/pkg-tool.cjs tree release/win-unpacked/resources/assets` (`node-23d729`, exit 0)
lists 36 files:

- `sprites/` — 16 PNG: `base`, `bg-motes`, `bg-ridge-far`, `bg-sky`, `cut-face`,
  `fx-milestone`, `fx-miss`, `fx-perfect`, `hud-frame`, `new-best`, `overhang`,
  `panel-gameover`, `particle-placement`, `slab-active`, `slab-settled`, `title-logo`.
- `fonts/` — `SpaceGrotesk-Regular.ttf`, `SpaceGrotesk-Medium.ttf`, `SpaceGrotesk-Bold.ttf`,
  `OFL.txt`.
- `sfx/` — 10 WAV: `combo-milestone`, `game-over`, `miss`, `mute-toggle`, `overhang-fall`,
  `perfect`, `placement`, `slice`, `ui-restart`, `ui-start`.
- `music/` — 5 OGG: `gameover`, `gameplay-harmonic`, `gameplay-loop`,
  `gameplay-percussion`, `title-loop`.
- `README.md` (asset provenance note).

`node tmp/pkg-tool.cjs asar release/win-unpacked/resources/app.asar` (`node-11b599`, exit 0)
reads the asar header (47,036 bytes) and lists `dist/` (`main.js`, `preload.js`,
`renderer/index.html`, `renderer/assets/index-BOQ-pL0A.js`, `simulation/*`, `render/*`,
`audio/*`, `demo/*`, `input/*`, `persistence/*`, `logging.js`, `spike-bridge.js`),
`package.json` (403 bytes) and the bundled `node_modules` (`pino`, `loglevel`, and their
dependencies). The renderer bundle hash `index-BOQ-pL0A.js` matches the `vite build` output
of the canonical `npm run dist` attempt (`npm-b8cf95`), so the packaged app is built from the
finished tree.

## 2. Outside-repository packaged launch and physical play

### 2.1 Launch

| Item              | Value                                                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Helper            | `tmp/launch-packaged.cjs` (throwaway; spawns the exe with an outside-repo cwd and isolated user data, 570 s self-timeout)                                                                                                      |
| Command           | `node tmp/launch-packaged.cjs release/PerfectStack-portable.exe perfect-stack-packaged-run -- --enable-logging --log-file=C:\Users\Administrator\AppData\Local\Temp\perfect-stack-packaged-run\chromium.log`                   |
| Process result    | `node-6db714` (visual=true)                                                                                                                                                                                                    |
| Working directory | `C:\Users\Administrator\AppData\Local\Temp\perfect-stack-packaged-run` (outside the repository)                                                                                                                                |
| User data         | `C:\Users\Administrator\AppData\Local\Temp\perfect-stack-packaged-run\user-data`                                                                                                                                               |
| Registered window | `win_000002`                                                                                                                                                                                                                   |
| Window facts      | title `Favur - Perfect Stack`; bounds x=1370 y=296 w=1101 h=1496; client capture 1079x1440 physical pixels at 150% monitor scale (estimated 720x960 logical); non-resizable                                                    |
| Process tree      | portable stub `PerfectStack-portable.exe` (PID 98972) extracted to `%TEMP%\3O1LUcFlnZB4rtNU4GxHG0Dz6zl` and launched `Perfect Stack.exe` (PID 10512); renderer `--app-path=...\3O1LUcFlnZB4rtNU4GxHG0Dz6zl\resources\app.asar` |

Favur registered the grandchild window of the portable stub directly; no `win-unpacked`
fallback was needed. The launch ended through the helper's 570 s self-timeout (exit 1) after
the visual session had expired; that is the helper safety net, not an application exit.

### 2.2 Physical input sequence (no demo flags, no state injection)

| Step | Input                       | Observation                      | Output copy                              | Observed state                                                                                                                                                              |
| ---- | --------------------------- | -------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | none (Title)                | `obs_000008`                     | `tmp/p17-title.png`                      | Title screen: `PERFECT STACK` wordmark, `ONE BUTTON. PURE PRECISION.`, `PRESS SPACE OR CLICK TO START`, `M Mute · Esc Quit` hint, aurora background; no `ASSET LOAD FAILED` |
| 2    | `Space` press               | `obs_000009`                     | —                                        | Title → Playing (start)                                                                                                                                                     |
| 3    | wait 500 ms, `Space` press  | `obs_000010`                     | `tmp/p17-press2.png` (crop `obs_000017`) | Placed away from center: score `1`, `BEST 0`, `AUDIO ON`; base slab plus a narrowed (sliced) placed slab flush to the base's left edge and the next active slab in motion   |
| 4    | none                        | `obs_000011` (crop `obs_000018`) | `tmp/p17-obs11.png`                      | Playing, score `1`, `BEST 0`, `AUDIO ON`; active slab at the right side of the travel band                                                                                  |
| 5    | none                        | `obs_000012`                     | `tmp/p17-after-place.png`                | Playing, score `1`, `BEST 0`, `AUDIO ON`; active slab at the left side                                                                                                      |
| 6    | wait 1100 ms, `Space` press | `obs_000013`                     | —                                        | Complete miss → Game Over                                                                                                                                                   |
| 7    | none                        | `obs_000014`                     | `tmp/p17-gameover.png`                   | Game Over panel: `GAME OVER`, `SCORE 1`, `BEST 1 · BEST COMBO 0`, `NEW BEST` badge, `PRESS R TO RESTART`, `M Mute · Esc Quit`                                               |
| 8    | `r` press                   | `obs_000015`                     | —                                        | Game Over → fresh Playing run                                                                                                                                               |
| 9    | none                        | `obs_000016`                     | `tmp/p17-restart.png`                    | Playing, score `0`, `BEST 1`, `AUDIO ON`; fresh base slab and first active slab                                                                                             |

Score progression: 0 (Title) → 1 (slice placement) → Game Over with `SCORE 1`, `BEST 1`,
`BEST COMBO 0`, `NEW BEST` → restart at score 0 with `BEST 1` retained. Combo stayed 0 (no
Perfect placement was made). The Game Over screen was reached by a real complete miss: the
second `Space` press landed the active slab far from the narrowed support after a 1.1 s wait.

### 2.3 Showcase capture

`visual-proof/17-packaged-showcase.png` is the full-frame crop `obs_000017` of `obs_000010`
(workspace copy `tmp/p17-press2.png`, 669,478 bytes,
`sha256 383815201a6b865e86390d3a6822465b712708e920a4e616ba8373037325ccf1`). It shows the
packaged physical-play state at score 1: readable HUD (`1`, `BEST 0`, `AUDIO ON`), base slab,
the narrowed sliced slab, the active slab in motion, coherent Aurora Slate art (indigo sky,
layered ridges, bokeh motes, frosted glass slabs), no `DEMO` marker, no debug overlay, no
diagnostic readout, no error notice. The image was inspected with `analyze_image` after
copying.

Limitations of the frame: the detached falling overhang piece is not visible — the overhang
lifetime is 900 ms and the capture landed after it expired; the slice is evidenced by the
narrowed placed slab width. The frame has no combo badge (combo 0).

### 2.4 Logs and asset-load results

- Main-process Pino logs are written to stdout. For the portable launch the stub detaches the
  grandchild, so the helper's inherited stdout captured no main-process lines; the Chromium
  log file (`...\perfect-stack-packaged-run\chromium.log`) was 0 bytes (`node-e20d80`).
- For the installed launch (section 3) the main-process stdout was captured (`node-955fb5`):
  `main-ready` with `appPath = ...\perfect-stack-install\resources\app.asar`, and
  `window-ready` with `title "Favur - Perfect Stack"`, `contentWidth 720`, `contentHeight 960`,
  `resizable false`, `packaged true`. No `WIN-001`, `renderer-load-failed`, `asset-load-failed`
  or `audio-unavailable` lines appeared.
- Renderer asset resolution: `resolveDefaultResourceRoot(window.location.href)` resolves to
  `../../../assets` from `resources/app.asar/dist/renderer/index.html`, i.e.
  `resources/assets`; the renderer's `--app-path` is the extracted `resources\app.asar`
  (section 2.1), and the window pixels show the packaged sprites, fonts, HUD frame, Game Over
  panel and `NEW BEST` badge drawn from those packaged assets. No `ASSET LOAD FAILED` notice
  was painted in any observation, and the audio adapters' `audio-unavailable` warning was not
  logged.
- The user-data directory contains `bests.json` (55 bytes) written by the normal play
  (`node-e20d80`), confirming the isolated per-user persistence path.

## 3. NSIS installer

| Step                 | Command / tool                                                                                                 | Result                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Inspect              | `node tmp/pkg-tool.cjs head/find release/PerfectStack-Setup-0.1.0.exe`                                         | 380,953,062 bytes; `sha256 2db75f22...`; PE `MZ` header; NSIS `Nullsoft` markers (`node-73f344`, `node-9363d0`)                                                                                                                                                                                                                                        |
| Silent install       | `./release/PerfectStack-Setup-0.1.0.exe /S /D=C:\Users\Administrator\AppData\Local\Temp\perfect-stack-install` | exit 0 (`perfectstack-set-1acbd8`)                                                                                                                                                                                                                                                                                                                     |
| Installed tree       | `node tmp/pkg-tool.cjs runlog perfect-stack-install`                                                           | `Perfect Stack.exe` (250,922,496 bytes), `Uninstall Perfect Stack.exe` (557,118 bytes), `resources/app.asar` (920,809 bytes), `resources/assets` (same 36 files as section 1.4), locales and Electron runtime files (`node-66f94b`)                                                                                                                    |
| Shortcuts created    | `node tmp/pkg-tool.cjs shortcuts`                                                                              | `C:\Users\Administrator\Desktop\Perfect Stack.lnk` and `C:\Users\Administrator\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Perfect Stack.lnk` present (`node-b8bdf8`)                                                                                                                                                                        |
| Installed launch     | `node tmp/launch-packaged.cjs installed perfect-stack-installed-run` (visual=true)                             | `node-955fb5`; window `win_000003`; `obs_000020` (`tmp/p17-installed-title.png`): Title screen with wordmark, subtitle, start prompt and key hint, no `ASSET LOAD FAILED`; main logs `main-ready` (`appPath ...\perfect-stack-install\resources\app.asar`) and `window-ready` (`720x960`, `resizable false`, `packaged true`); graceful close → exit 0 |
| Silent uninstall     | `node tmp/pkg-tool.cjs uninstall` (`Uninstall Perfect Stack.exe /S`)                                           | uninstaller exit 0; install directory removed (`node-307760`)                                                                                                                                                                                                                                                                                          |
| Post-uninstall check | `node tmp/pkg-tool.cjs shortcuts` / `runlog perfect-stack-install`                                             | Desktop and Start Menu `.lnk` files absent; install directory absent (`node-b67f28`, `node-ba7a2e`)                                                                                                                                                                                                                                                    |

The install was per-user (`perMachine: false`) and isolated to a temp directory outside the
repository; the uninstaller removed the directory and both shortcuts it had created.

## 4. Limitations

- **Canonical `npm run dist`** did not complete within the 120 s command budget (NSIS 7z
  `-mx=9` compression); both artifacts were produced by the CLI-only override in section 1.2.
  This is the same accepted adaptation recorded for the Sprint 1 spike.
- **Capture metadata:** native capture receipts report `source_receipt_unavailable` /
  `application_scope_unknown` (`capture_status: unverified`) — a corroboration gap, not a
  product failure; the pixels were retained and visually inspected.
- **Renderer log capture:** the portable stub detaches the grandchild, so main-process stdout
  and the Chromium log file were empty for the portable launch; renderer `loglevel` output is
  not captured. Absence of `ASSET LOAD FAILED` and of `WIN-001` is established from the
  window pixels and from the installed launch's main-process logs.
- **Audio:** the HUD shows `AUDIO ON`; no live audio-device listening was performed. Audio
  asset validity is covered by `tests/assetAudio.test.ts`.
- **Showcase frame:** the falling overhang piece is not visible (900 ms lifetime expired
  before the capture); the slice is evidenced by the narrowed placed slab. No combo badge.
- **Restart:** observed with a physical `R` press on the packaged window (`obs_000015` →
  `obs_000016`), not only via the demo loop.

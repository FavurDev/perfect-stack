# Perfect Stack — Windows CI and Canonical Validation Record

- **Version**: 1.0
- **Date**: 2026-12-26
- **Status**: FINAL — workflow source verified; local canonical validation retained; hosted GitHub Actions execution UNVERIFIED (no git remote configured)
- **Owner**: platform (Sprint 4 Task 3)
- **Artifacts**: `.github/workflows/ci.yml` (new), `docs/ci-validation.md` (this record), `coverage/` (generated, gitignored)
- **Requirements**: SOW-REQ-009, SOW.43, P1.11, QAC-4.1; ADR-004, ADR-011; SOW-OQ-008

## Summary

This record documents the Windows GitHub Actions workflow (`.github/workflows/ci.yml`) and the actual local results of the seven canonical validation commands on the finished tree, including the native coverage summary showing 100% statements, branches, functions, and lines over exactly `src/simulation/**` and `src/persistence/**`. Hosted GitHub Actions execution is recorded as unverified because the workspace has no configured git remote.

## Prerequisites

1. Windows 11 AMD64 host with Node.js 24.x (observed: Node v24.19.0) and npm bundled with Node 24.
2. Committed `package-lock.json` for `npm ci`.
3. Canonical scripts in `package.json`: `format:check`, `lint`, `typecheck`, `test`, `test:coverage`, `build`.
4. `vitest.config.ts` unchanged: `environment: 'node'`, `watch: false`, coverage provider `v8`, `reportsDirectory: 'coverage'`, reporters `text`, `json-summary`, `html`, `include: ['src/simulation/**', 'src/persistence/**']`, thresholds 100 on statements/branches/functions/lines.
5. `.github/workflows/ci.yml` present at its final path (required for whole-tree `npm run format:check`).

## Workflow Source Review — `.github/workflows/ci.yml`

| Property        | Value                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Job             | `windows` (name: `Windows Node 24 validation`)                                                                                            |
| Runner          | `windows-latest`                                                                                                                          |
| Node            | `24.x` via `actions/setup-node@v4` with `cache: npm`                                                                                      |
| Checkout        | `actions/checkout@v4`                                                                                                                     |
| Install         | `npm ci`                                                                                                                                  |
| Format check    | `npm run format:check`                                                                                                                    |
| Lint            | `npm run lint`                                                                                                                            |
| Typecheck       | `npm run typecheck`                                                                                                                       |
| Test            | `npm test` (noninteractive; `CI: 'true'` job env)                                                                                         |
| Coverage        | `npm run test:coverage`                                                                                                                   |
| Build           | `npm run build`                                                                                                                           |
| Artifact upload | `actions/upload-artifact@v4`, `name: coverage-report`, `path: coverage/`, `if: always()`, `if-no-files-found: warn`, `retention-days: 14` |
| Permissions     | `contents: read`                                                                                                                          |
| Concurrency     | `ci-${{ github.workflow }}-${{ github.ref }}`, cancel in progress                                                                         |
| Timeout         | 30 minutes                                                                                                                                |
| Triggers        | `push` (trunk, main), `pull_request`, `workflow_dispatch`                                                                                 |

### Workflow scripts vs `package.json` comparison

| Workflow step command   | `package.json` script | Script definition                          | Canonical match |
| ----------------------- | --------------------- | ------------------------------------------ | --------------- |
| `npm ci`                | (install)             | lockfile install                           | Yes             |
| `npm run format:check`  | `format:check`        | `prettier --check .`                       | Yes             |
| `npm run lint`          | `lint`                | `eslint src tests`                         | Yes             |
| `npm run typecheck`     | `typecheck`           | `tsc --noEmit`                             | Yes             |
| `npm test`              | `test`                | `vitest run`                               | Yes             |
| `npm run test:coverage` | `test:coverage`       | `vitest run --coverage`                    | Yes             |
| `npm run build`         | `build`               | `tsc -p tsconfig.build.json && vite build` | Yes             |

No workflow step uses `--watch`, `vitest` in watch mode, `npx` bypasses, or any interactive prompt. `CI: 'true'` is set at job level so Vitest runs noninteractively.

### Workflow YAML verification

- YAML parse: valid (parsed with `js-yaml` during verification; job `windows`, `runs-on: windows-latest`, `node-version: '24.x'`, all seven canonical commands present).
- Prettier: `.github/workflows/ci.yml` passes `prettier --check`; whole-tree `npm run format:check` exits 0 with the file in place.

## Canonical Local Validation Results (finished tree, 2026-12-26)

All seven commands were executed on the finished tree in the verification step. Results:

| #   | Command                 | Exit code | Observed summary                                                            |
| --- | ----------------------- | --------- | --------------------------------------------------------------------------- |
| 1   | `npm ci`                | 0         | Installed from `package-lock.json` (424 packages)                           |
| 2   | `npm run format:check`  | 0         | Prettier check clean across the tree (including `.github/workflows/ci.yml`) |
| 3   | `npm run lint`          | 0         | ESLint clean on `src tests` (scoped script per TD-013)                      |
| 4   | `npm run typecheck`     | 0         | `tsc --noEmit` clean                                                        |
| 5   | `npm test`              | 0         | Vitest run: 21 test files, 261 tests passed, noninteractive                 |
| 6   | `npm run test:coverage` | 0         | Vitest run --coverage: 21 test files, 261 tests passed; thresholds met      |
| 7   | `npm run build`         | 0         | `tsc -p tsconfig.build.json && vite build` emitted `dist/`                  |

### TD-013 lint note

`npm run lint` is `eslint src tests` (scoped in Sprint 3 Task 2, commit 8c50092) because `eslint .` exits 1 on Favur's gitignored private runtime directory. The canonical command exited 0 as recorded above. Lint scope was not changed by this task; the underlying `eslint .` behavior remains open debt (TD-013).

## Coverage Summary (native report)

Source: `coverage/coverage-summary.json` produced by `npm run test:coverage` using the unchanged `vitest.config.ts` (v8 provider, `include: ['src/simulation/**', 'src/persistence/**']`, thresholds 100).

| Metric     | Covered / Total | Percent | Target | Result |
| ---------- | --------------- | ------- | ------ | ------ |
| Statements | 614 / 614       | 100%    | 100%   | met    |
| Branches   | 391 / 391       | 100%    | 100%   | met    |
| Functions  | 79 / 79         | 100%    | 100%   | met    |
| Lines      | 613 / 613       | 100%    | 100%   | met    |

### Measured population (13 files, all under `src/simulation/**` and `src/persistence/**`)

| File                           | Statements | Branches | Functions | Lines   |
| ------------------------------ | ---------- | -------- | --------- | ------- |
| `src/persistence/bestScore.ts` | 78/78      | 39/39    | 23/23     | 78/78   |
| `src/persistence/replay.ts`    | 41/41      | 50/50    | 7/7       | 41/41   |
| `src/simulation/camera.ts`     | 31/31      | 19/19    | 4/4       | 31/31   |
| `src/simulation/constants.ts`  | 101/101    | 57/57    | 9/9       | 101/101 |
| `src/simulation/difficulty.ts` | 31/31      | 26/26    | 3/3       | 31/31   |
| `src/simulation/fsm.ts`        | 33/33      | 35/35    | 3/3       | 33/33   |
| `src/simulation/geometry.ts`   | 32/32      | 21/21    | 3/3       | 32/32   |
| `src/simulation/index.ts`      | 0/0        | 0/0      | 0/0       | 0/0     |
| `src/simulation/perfect.ts`    | 35/35      | 21/21    | 3/3       | 35/35   |
| `src/simulation/run.ts`        | 132/132    | 47/47    | 17/17     | 131/131 |
| `src/simulation/score.ts`      | 27/27      | 30/30    | 2/2       | 27/27   |
| `src/simulation/slab.ts`       | 73/73      | 46/46    | 5/5       | 73/73   |
| `src/simulation/types.ts`      | 0/0        | 0/0      | 0/0       | 0/0     |

The measured population is exactly `src/simulation/**` and `src/persistence/**`; no other source files appear in the summary. `index.ts` and `types.ts` are type-only/re-export files with zero executable statements. The coverage configuration (population and thresholds) was not modified by this task.

## Coverage Artifacts

`npm run test:coverage` writes to `coverage/` (gitignored): `coverage-summary.json` (json-summary reporter), HTML report, and text output. The workflow uploads `coverage/` as the `coverage-report` artifact with `if: always()` so the report is retained even when a later step fails. Because `coverage/` is gitignored, this document is the durable committed record of the measured values.

## Hosted GitHub Actions Execution — UNVERIFIED

- No git remote is configured in this workspace (`git config --get remote.origin.url` exited 1 with empty output).
- Therefore the workflow could not be pushed or dispatched, and no hosted run log exists.
- Hosted execution is recorded as **unverified**. The workflow source review above and the local canonical results are distinct evidence and do not claim a hosted run succeeded.
- When a repository remote is available, the workflow runs on push to `trunk`/`main`, on pull requests, or via `workflow_dispatch`.

## Recovery / Rollback

1. To revert the CI addition: delete `.github/workflows/ci.yml` and this record; no product source, tests, or configuration depend on them.
2. To re-run validation locally: `npm ci`, then the seven canonical commands in order; compare against the tables above.
3. If `npm run format:check` fails after editing the workflow, run `npx prettier --write .github/workflows/ci.yml` and re-check.
4. If coverage thresholds fail, inspect `coverage/coverage-summary.json` for the uncovered file; do not change the configured population or thresholds.
5. If `npm run lint` fails on a private runtime directory, confirm the script is still `eslint src tests` (TD-013) rather than reverting to `eslint .`.

## Limitations

- Hosted GitHub Actions execution is unverified (no repository remote).
- `coverage/` and `dist/` are gitignored; the committed record is this document plus the native report regenerated by `npm run test:coverage`.
- Local validation ran on the Windows 11 host (Node v24.19.0), not on a GitHub-hosted `windows-latest` runner.
- TD-013 (`eslint .` failing on the private runtime directory) remains open debt; the canonical scoped lint command is green.

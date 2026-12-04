# Release Preparation Report — Repota v2.2.0

**Branch:** `chore/release-2.2.0` -> PR into `main`
**Target Release:** `v2.2.0` (`2026-12-04`)
**Compatibility:** 100% backward-compatible with `v2.1.0`, `v2.0.0`, and `v1.0.0` persisted keys (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and single-class `.repota` v1 encrypted archives. All `v2.2.0` multi-class and full-workspace keys are stored additively in `app-data` with zero IndexedDB schema version bump.

## What Changed

- **Version Bump & Footer Test Sync (`package.json`, `package-lock.json`, `src/test/ReleasePeakPolish.test.tsx`):**
  - Bumped top-level package version metadata in `package.json` and `package-lock.json` from `2.1.0` to `2.2.0` with zero dependency additions or lockfile dependency changes.
  - Updated the `Footer version sync` unit test in `src/test/ReleasePeakPolish.test.tsx` to assert `<Footer />` renders `v2.2.0` via Vite-injected `__APP_VERSION__`.
- **Release Changelog (`CHANGELOG.md`):**
  - Added `## [2.2.0] - 2026-12-04` summarizing all Release v2.2 milestones since `v2.1.0` (Batch 2A `#75` Namespaced IndexedDB & Scoped `media-blobs` GC, `#76` Ultra-Slim Footer & Icon Polish, Batch 2B `#77` Multi-Class Workspace / `ClassSwitcher` / `ManageClassesModal` / Pinned `/print?classId=` / Smart `.repota` Re-Import / Upgraded `demo-<uuid>` Data, `#78` GitHub Actions v7 & Node 24 LTS, Batch 2C `#79` Full-Workspace `.repota` v2 Backup, Low-RAM Photo Guard, & Atomic Restore, and full backward compatibility) and updated compare links (`v2.1.0...v2.2.0`, `v2.2.0...HEAD`).
- **Repository & Living Documentation (`README.md`, `docs/architecture.md`, `AGENTS.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `docs/MASTER-PLAN.md`):**
  - Updated `README.md` Core Features to cover the Multi-Class Workspace (`ClassSwitcher`, Blank/Duplicate streams, selective branding sync, pinned `/print?classId=`) and full-workspace `.repota` v2 backup/restore with Low-RAM photo guard.
  - Updated `docs/architecture.md` to `v2.2.0` and synchronized `AGENTS.md` invariants with `SchoolWorkspaceContext`, `SettingsFormProvider` keying by `activeClassId`, `/print?classId=` pinning, additive `ges_v2_*` storage keys, class-scoped `media-blobs` GC, and `repota-workspace-v2` atomic restore.
  - Updated `.github/ISSUE_TEMPLATE/bug_report.md` example version to `2.2.0` and marked Release v2.2 shipped in `docs/MASTER-PLAN.md`.

## Why

Following the merge of Batch 2A (#75), footer/icon polish (#76), Batch 2B (#77), CI Node 24 upgrade (#78), and Batch 2C (#79) into `main`, `package.json`, `CHANGELOG.md`, `<Footer />` tests, contributor guides, and architecture docs needed clean synchronization to `v2.2.0` on a dedicated release branch ahead of tagging `v2.2.0` on `main`.

## What Was Verified

- `npm run lint` — passed (`eslint .`, `0` errors, `0` warnings).
- `npx tsc -b` — passed (`0` errors).
- `npm audit --omit=dev` — passed (`found 0 vulnerabilities`).
- `npm run build` (`vite v7.3.8`) — passed (`2739` modules transformed in `27.49s`, `PWA v1.3.0`, `66` precache entries / `3251.19 KiB`).
- `dist/sw.js` inspection (`Select-String -Path dist\sw.js -Pattern "posthog-"`) — verified `0` matches (`posthog-` chunks excluded from precache).
- `npx vitest run --maxWorkers=1` — passed (**84 test files, 743 tests passed**, including `Footer version sync` asserting `v2.2.0`).
- `npm run test:e2e` — passed (**20/20 Playwright Chromium E2E tests passed** across all 6 specs in `1.9m`, including full-workspace `.repota` v2 export -> restore).

## What Could NOT Be Verified

- Live physical iOS Safari / standalone PWA Web Share Sheet & low-RAM mobile hardware profiling against the `v2.2.0` production deploy.
- Annotated `v2.2.0` Git tag creation and GitHub Release publication (intentionally held until the `chore/release-2.2.0` PR is merged into `main`).

## Summary for Reviewer

1. Bumped `package.json` and top-level `package-lock.json` metadata cleanly from `2.1.0` to `2.2.0` (no dependency changes).
2. Updated `src/test/ReleasePeakPolish.test.tsx` (`Footer version sync`) to verify `<Footer />` displays `v2.2.0`.
3. Added `## [2.2.0] - 2026-12-04` to `CHANGELOG.md` covering Batches 2A, 2B, 2C, UI/CI polish (#75–#79), and backward compatibility.
4. Synchronized `README.md`, `docs/architecture.md`, `AGENTS.md`, `docs/MASTER-PLAN.md`, and `.github/ISSUE_TEMPLATE/bug_report.md` with `v2.2.0`.
5. Confirmed `npm run lint` (`0` errors), `npx tsc -b` (`0` errors), and `npm audit --omit=dev` (`0` vulnerabilities) pass.
6. Confirmed `npm run build` succeeds (`66` PWA precache entries) and `dist/sw.js` excludes `posthog-` chunks.
7. Confirmed `npx vitest run --maxWorkers=1` passes across all **84 test files (743 tests)**.
8. Confirmed all **20/20 Playwright Chromium E2E tests** pass.
9. Held pushing, `v2.2.0` Git tag, and GitHub Release until your go-ahead and PR merge into `main`.

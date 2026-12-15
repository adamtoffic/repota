# Release Preparation Report — Repota v2.4.0

**Branch:** `chore/release-2.4.0` -> PR into `main`
**Target Release:** `v2.4.0` (`2026-12-15`)
**Compatibility:** 100% backward-compatible with `v2.3.0`, `v2.2.0`, `v2.1.0`, `v2.0.0`, and `v1.0.0` persisted keys (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and `.repota` v1/v2 encrypted archives. `TermSnapshot` storage (`ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`) is additive inside `app-data` with zero IndexedDB schema version bump and strips `pictureUrl`, crests, signatures, `classScoreComponents`, and derived ranking fields before persistence or export.

## What Changed

- **Version Bump & Footer Test Sync (`package.json`, `package-lock.json`, `src/test/ReleasePeakPolish.test.tsx`):**
  - Bumped top-level package version metadata in `package.json` and `package-lock.json` from `2.3.0` to `2.4.0` with zero dependency additions or lockfile dependency changes.
  - Updated the `Footer version sync` unit test in `src/test/ReleasePeakPolish.test.tsx` to assert `<Footer />` renders `v2.4.0` via Vite-injected `__APP_VERSION__`.
- **Release Changelog (`CHANGELOG.md`):**
  - Added `## [2.4.0] - 2026-12-15` summarizing all Release v2.4 milestones since `v2.3.0` (Batch 4A `#88` Photo-Free `TermSnapshot` Storage & `TermHistoryPanel`; Batch 4B `#89` 3-Step End-of-Term Rollover Wizard `TermRolloverModal` + `rolloverTerms`/`undoTermRollover` + compacted `TermHistoryPanel` UX; Batch 4C `#90` Multi-Term Trajectory Analytics `3+ Terms / Mocks` with `null` gaps, clickable Student Trajectory drill-down, & CSV export; Template Page Frames `#87`, Primary `Our World Our People` default `#86`, and seamless Settings Class Name auto-sync `#85`) and updated compare links (`v2.3.0...v2.4.0`, `v2.4.0...HEAD`).
- **Repository & Living Documentation (`README.md`, `docs/architecture.md`, `AGENTS.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `docs/MASTER-PLAN.md`):**
  - Updated `README.md` Core Features to cover Term History & the End-of-Term Rollover Wizard, Multi-Term Trends (`3+ Terms / Mocks`) in Analytics Cross-Term Compare, template page frames, and snapshot-inclusive `.repota` v2 workspace backups.
  - Updated `docs/architecture.md` to `v2.4.0` (documenting `rolloverTerms`/`undoTermRollover`, `termSnapshots.ts`, `termRollover.ts`, `termTrajectory.ts`/`termComparisonPrimitives.ts`, `replaceSnapshots` in atomic v2 restore, and `TemplatePageFrame`) and synchronized `AGENTS.md` with Batch 4A/4B `TermSnapshot` and rollover `media-blobs` invariants.
  - Updated `.github/ISSUE_TEMPLATE/bug_report.md` example version to `2.4.0` and marked Release v2.4 shipped in `docs/MASTER-PLAN.md`.

## Why

Following the merge of Batch 4A (`#88`), Batch 4B (`#89`), Batch 4C (`#90`), and post-2.3.0 enhancements (`#85`, `#86`, `#87`) into `main`, `package.json`, `CHANGELOG.md`, `<Footer />` tests, contributor guides, and architecture docs needed clean synchronization to `v2.4.0` on a dedicated release branch ahead of tagging `v2.4.0` on `main`.

## What Was Verified

- `npm run lint` — passed (`eslint .`, `0` errors, `0` warnings).
- `npx tsc -b` — passed (`0` errors).
- `npm audit --omit=dev` — passed (`found 0 vulnerabilities`).
- `npm run build` (`vite v7.3.8`) — passed (`2761` modules transformed in `58.38s`, `PWA v1.3.0`, `67` precache entries / `3559.07 KiB`).
- `dist/sw.js` inspection (`Select-String -Path dist\sw.js -Pattern "posthog-"`) — verified `0` matches (`posthog-` chunks excluded from precache).
- `npx vitest run --maxWorkers=2` — passed (**94 test files, 864 tests passed** in `180.04s`, including `Footer version sync` asserting `v2.4.0`, after an initial run hit a 30s `beforeAll` dynamic-import hook timeout in `src/test/NavigationShell.test.tsx`).
- `npm run test:e2e` — passed (**24/24 Playwright Chromium E2E tests passed** across all specs in `2.3m`).

## What Could NOT Be Verified

- Live browser visual layout, real `navigator.storage.estimate()` behavior, mobile/iOS PWA file-picker `.repota` flows, and physical A4 printing against the `v2.4.0` production deploy.
- Annotated `v2.4.0` Git tag creation and GitHub Release publication (intentionally held until the `chore/release-2.4.0` PR is merged into `main`).

## Summary for Reviewer

1. Bumped `package.json` and top-level `package-lock.json` metadata cleanly from `2.3.0` to `2.4.0` (zero dependency changes).
2. Updated `src/test/ReleasePeakPolish.test.tsx` (`Footer version sync`) to assert `<Footer />` renders `v2.4.0`.
3. Added `## [2.4.0] - 2026-12-15` to `CHANGELOG.md` covering Batches 4A–4C (`#88`–`#90`), `#85`–`#87`, and backward compatibility.
4. Synchronized `README.md`, `docs/architecture.md`, `AGENTS.md`, `docs/MASTER-PLAN.md`, and `.github/ISSUE_TEMPLATE/bug_report.md` with `v2.4.0`.
5. Confirmed `npm run lint` (`0` errors), `npx tsc -b` (`0` errors), and `npm audit --omit=dev` (`0` vulnerabilities) pass.
6. Confirmed `npm run build` succeeds (`67` PWA precache entries) and `dist/sw.js` excludes `posthog-` chunks (`0` matches).
7. Confirmed `npx vitest run --maxWorkers=2` passes across all **94 test files (864 tests)**.
8. Confirmed all **24/24 Playwright Chromium E2E tests** pass.
9. Held pushing, PR creation, `v2.4.0` Git tag, and GitHub Release until your go-ahead.

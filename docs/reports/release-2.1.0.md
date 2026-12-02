# Release Preparation Report — Repota v2.1.0

**Branch:** `chore/release-2.1.0` -> PR into `main`
**Target Release:** `v2.1.0` (`2026-12-02`)
**Compatibility:** 100% backward-compatible with `v2.0.0` and `v1.0.0` persisted keys (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and `.repota` encrypted archives. All `v2.1.0` Combine, Compare, and Broadsheet flows run strictly in-memory with zero storage-schema changes.

## What Changed

- **Version Bump & Footer Test Sync (`package.json`, `package-lock.json`, `src/test/ReleasePeakPolish.test.tsx`):**
  - Bumped top-level package version metadata in `package.json` and `package-lock.json` from `2.0.0` to `2.1.0` with zero dependency additions or lockfile dependency changes.
  - Updated the `Footer version sync` unit test in `src/test/ReleasePeakPolish.test.tsx` to assert `<Footer />` renders `v2.1.0` via Vite-injected `__APP_VERSION__`.
- **Release Changelog (`CHANGELOG.md`):**
  - Added `## [2.1.0] - 2026-12-02` summarizing all Release v2.1 milestones (Batch 1A Combine Parallel Streams `/combine`, Batch 1B Cross-Term Comparison `Compare` tab, Batch 1C Print-Ready A4 Landscape Broadsheet `/print-broadsheet`, School Level subject reconciliation, real-device print/PDF/iOS file-picker fixes, and `v2.0.0`/`v1.0.0` storage compatibility), and updated compare links (`v2.0.0...v2.1.0`, `v2.1.0...HEAD`).
- **Repository & Living Documentation (`README.md`, `docs/architecture.md`, `AGENTS.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `docs/MASTER-PLAN.md`):**
  - Updated `README.md` feature overview with `/combine`, Cross-Term Compare, A4 Landscape Broadsheet, and level-change reconciliation.
  - Updated `docs/architecture.md` to `v2.1.0` (documenting `/combine`, `/print-broadsheet`, in-memory ranking/comparison engines, and landscape PDF export) and updated `AGENTS.md` route hierarchy invariants accordingly.
  - Updated `.github/ISSUE_TEMPLATE/bug_report.md` example version to `2.1.0` and marked Release v2.1 shipped in `docs/MASTER-PLAN.md`.

## Why

Following the merge of Batch 1A (#71), Batch 1B (#72), and Batch 1C (#73) into `main`, `package.json`, `CHANGELOG.md`, `<Footer />` tests, contributor guides, and architecture docs needed clean synchronization to `v2.1.0` on a dedicated release branch ahead of tagging `v2.1.0` on `main`.

## What Was Verified

- `npm run lint` — passed (`0` errors).
- `npx tsc -b` — passed (`0` errors).
- `npx vitest run --maxWorkers=1` — passed (**78 test files, 694 tests passed** in `271.86s`, including `Footer version sync` asserting `v2.1.0`).
- `npm run build` (`vite v7.3.8`) — passed (`2729` modules transformed in `26.76s`, `PWA v1.3.0`, `67` precache entries / `3138.84 KiB`).
- `dist/sw.js` inspection (`Select-String -Path dist/sw.js -Pattern "posthog"`) — verified `0` matches (`posthog-` chunks excluded from precache).
- `npx playwright test` — passed (**19/19 E2E tests passed** across all 6 Chromium specs in `1.8m`).
- `npm audit --omit=dev` — passed (`found 0 vulnerabilities`).

## What Could NOT Be Verified

- Live physical iOS Safari / standalone PWA Share Sheet & AirPrint checks and desktop printer dialog output against the `v2.1.0` production deploy.
- Annotated `v2.1.0` Git tag creation and GitHub Release publication (intentionally held until the `chore/release-2.1.0` PR is merged into `main`).

## Summary for Reviewer

1. Bumped `package.json` and top-level `package-lock.json` metadata cleanly from `2.0.0` to `2.1.0` (no dependency changes).
2. Updated `src/test/ReleasePeakPolish.test.tsx` (`Footer version sync`) to verify `<Footer />` displays `v2.1.0`.
3. Added `## [2.1.0] - 2026-12-02` to `CHANGELOG.md` covering Batches 1A, 1B, 1C, real-device fixes, and zero-schema-change compatibility.
4. Synchronized `README.md`, `docs/architecture.md`, `AGENTS.md`, `docs/MASTER-PLAN.md`, and `.github/ISSUE_TEMPLATE/bug_report.md` with `v2.1.0`.
5. Confirmed `npm run lint` (`0` errors) and `npx tsc -b` (`0` errors) pass after all edits.
6. Confirmed `npx vitest run --maxWorkers=1` passes cleanly across all **78 test files (694 tests)**.
7. Confirmed `npm run build` succeeds (`67` PWA precache entries) and `dist/sw.js` excludes `posthog-` chunks.
8. Confirmed all **19/19 Playwright E2E tests** pass and `npm audit --omit=dev` reports **0 vulnerabilities**.
9. Held `v2.1.0` Git tag and GitHub Release until this PR is merged into `main`.

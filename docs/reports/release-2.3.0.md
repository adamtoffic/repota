# Release Preparation Report — Repota v2.3.0

**Branch:** `chore/release-2.3.0` -> PR into `main`
**Target Release:** `v2.3.0` (`2026-12-06`)
**Compatibility:** 100% backward-compatible with `v2.2.0`, `v2.1.0`, `v2.0.0`, and `v1.0.0` persisted keys (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and `.repota` v1/v2 encrypted archives. All `v2.3.0` ranking settings (`rankingScope`, `useLevelSubjectPosition`) are additive and runtime level-ranking fields (`levelPosition`, `levelSize`, `levelGroupName`, `levelSubjectPosition`) are stripped via `stripDerivedStudentFields` before persistence or backup export.

## What Changed

- **Version Bump & Footer Test Sync (`package.json`, `package-lock.json`, `src/test/ReleasePeakPolish.test.tsx`):**
  - Bumped top-level package version metadata in `package.json` and `package-lock.json` from `2.2.0` to `2.3.0` with zero dependency additions or lockfile dependency changes.
  - Updated the `Footer version sync` unit test in `src/test/ReleasePeakPolish.test.tsx` to assert `<Footer />` renders `v2.3.0` via Vite-injected `__APP_VERSION__`.
- **Release Changelog (`CHANGELOG.md`):**
  - Added `## [2.3.0] - 2026-12-06` summarizing all Release v2.3 milestones since `v2.2.0` (Batch 3A `#81` Native `LevelGroup` Management, Combined Analytics Scope Switcher, Stream Comparison, & Multi-Class Demo preset; Batch 3B `#82` Optional Level Ranking `class`/`level`/`both` across all 7 A4 templates, `PrintPreview`, `LevelGroupModal`, & `/settings/templates`; Batch 3C `#83` Subject Score Pack `.zip` export & "Collect & Merge" multi-subject CSV merger with D20 SBA/homonym guardrails; and full backward compatibility) and updated compare links (`v2.2.0...v2.3.0`, `v2.3.0...HEAD`).
- **Repository & Living Documentation (`README.md`, `docs/architecture.md`, `AGENTS.md`, `.github/ISSUE_TEMPLATE/bug_report.md`, `docs/MASTER-PLAN.md`):**
  - Updated `README.md` Core Features to cover Subject Score Pack `.zip` export & Collect & Merge multi-subject CSV merging, optional Class / Level / Both report-card ranking across all 7 templates, and native `LevelGroup` combined analytics/exports.
  - Updated `docs/architecture.md` to `v2.3.0` and synchronized `AGENTS.md` domain invariants with `stripDerivedStudentFields` stripping runtime level-ranking fields before persistence or backup.
  - Updated `.github/ISSUE_TEMPLATE/bug_report.md` example version to `2.3.0` and marked Release v2.3 shipped in `docs/MASTER-PLAN.md`.

## Why

Following the merge of Batch 3A (#81), Batch 3B (#82), and Batch 3C (#83) into `main`, `package.json`, `CHANGELOG.md`, `<Footer />` tests, contributor guides, and architecture docs needed clean synchronization to `v2.3.0` on a dedicated release branch ahead of tagging `v2.3.0` on `main`.

## What Was Verified

- `npm run lint` — passed (`eslint .`, `0` errors, `0` warnings).
- `npx tsc -b` — passed (`0` errors).
- `npm audit --omit=dev` — passed (`found 0 vulnerabilities`).
- `npm run build` (`vite v7.3.8`) — passed (`2748` modules transformed in `26.19s`, `PWA v1.3.0`, `64` precache entries / `3398.45 KiB`).
- `dist/sw.js` inspection (`Select-String -Path dist\sw.js -Pattern "posthog-"`) — verified `0` matches (`posthog-` chunks excluded from precache).
- `npx vitest run --maxWorkers=2` — passed (**90 test files, 807 tests passed**, including `Footer version sync` asserting `v2.3.0`).
- `npm run test:e2e` — passed (**23/23 Playwright Chromium E2E tests passed** across all specs in `2.1m`, including Batch 3A `#81`, Batch 3B `#82`, and Batch 3C `#83` end-to-end flows).

## What Could NOT Be Verified

- Physical desktop Excel / Android Files / iOS Files `.zip` extraction and AirPrint hardware printing against the `v2.3.0` production deploy.
- Annotated `v2.3.0` Git tag creation and GitHub Release publication (intentionally held until the `chore/release-2.3.0` PR is merged into `main`).

## Summary for Reviewer

1. Bumped `package.json` and top-level `package-lock.json` metadata cleanly from `2.2.0` to `2.3.0` (no dependency changes).
2. Updated `src/test/ReleasePeakPolish.test.tsx` (`Footer version sync`) to verify `<Footer />` displays `v2.3.0`.
3. Added `## [2.3.0] - 2026-12-06` to `CHANGELOG.md` covering Batches 3A, 3B, and 3C (#81–#83) and backward compatibility.
4. Synchronized `README.md`, `docs/architecture.md`, `AGENTS.md`, `docs/MASTER-PLAN.md`, and `.github/ISSUE_TEMPLATE/bug_report.md` with `v2.3.0`.
5. Confirmed `npm run lint` (`0` errors), `npx tsc -b` (`0` errors), and `npm audit --omit=dev` (`0` vulnerabilities) pass.
6. Confirmed `npm run build` succeeds (`64` PWA precache entries) and `dist/sw.js` excludes `posthog-` chunks.
7. Confirmed `npx vitest run --maxWorkers=2` passes across all **90 test files (807 tests)**.
8. Confirmed all **23/23 Playwright Chromium E2E tests** pass.
9. Held pushing, PR creation, `v2.3.0` Git tag, and GitHub Release until your go-ahead.

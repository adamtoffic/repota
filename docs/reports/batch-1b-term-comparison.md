# Batch 1B Report — Ad-Hoc Cross-Term `.repota` Comparison in Analytics

## What Changed

- **Cross-Term Comparison Engine (`src/utils/termComparison.ts`):**
  - Added pure, strictly in-memory `compareTermDatasets` supporting both **Aggregate / Year-over-Year** and **Longitudinal Cohort** comparisons without mutating inputs or writing to IndexedDB.
  - Implemented deterministic 1-to-1 longitudinal student matching priority (Section 4 & D13): `manual` -> exact `id` -> trimmed uppercase `admissionNumber` -> normalized `name + gender` -> unique token-sorted reversed names (`"Kwame Mensah"` <-> `"Mensah Kwame"`), with `dateOfBirth` homonym disambiguation and conflicting-DOB auto-match rejection.
  - Enforced zero-subject, ungraded, and `isStudentPending` guards using object-identity `gradedSet` tracking (safe against duplicate `student.id` entries in malformed backups), plus an opt-in `includePendingStudents` mode that compares matched pending students across their shared scored canonical subjects (keeping `deltaAggregate: null`).
  - Reused `buildSubjectAlignmentPreview` for automatic GES subject-alias alignment (`Maths` <-> `Mathematics`, `R.M.E.` <-> `RME`, etc.), computed KPI deltas (including GES negative-is-better `meanAggregate` delta and `KG` / mismatched-level `null` guards), gender average deltas, grade band shifts, Most Improved, and Declining / At-Risk cohorts.
  - Added `buildTermComparisonCSVContent` and `exportTermComparisonCSV` using `escapeCsvCell` so text cells neutralize spreadsheet formula prefixes while negative numeric deltas remain numeric.
- **Modular `Compare` Tab & Analytics Wiring (`src/components/analytics/analyticsShared.ts`, `src/components/analytics/AnalyticsCompareTab.tsx`, `src/components/analytics/compare/*`, `src/pages/Analytics.tsx`):**
  - Added `"compare"` (`Compare`) to `ANALYTICS_VIEWS`, lifted in-memory comparison state into `Analytics.tsx` (`lg:col-span-4` full-width panel, single-class `FilterPanel` and header `Export CSV` hidden on Compare, header subtitle switched to full class headcount, comparison state included in `analyticsPdfKey`, and `<ScrollButton />` enabled on Compare regardless of Overview filter count).
  - Split the Compare UI into focused modules under `src/components/analytics/compare/` (`compareShared.ts`, `DeltaBadge.tsx`, `CompareBaselineLoader.tsx`, `CompareMetricsSection.tsx`, `CompareCohortSection.tsx`, `CompareMatchedStudentsCard.tsx`) with Fragment-based layout so iOS PDF generation paginates cleanly per card and `data-no-print="true"` hides interactive controls in print/PDF exports.
  - Added app-sealed & password-locked `.repota`/JSON loading (`parseIncomingBackupContent`), mode toggle, `excludeDemoStudents` & `includePendingStudents` opt-in toggles (both reset on baseline swap, keyed by `loadId`), inline auto-aligned GES alias listing, collapsible searchable **All Matched Students** audit table (with match-method badges, status pills, and 50-row pagination), `scope="col"` on all table headers, `try/catch` CSV export error handling, zero-PII `Class_Tool_Used` (`tool: "term_comparison_csv_export"`), and strict `data-record="true"` placement on static labels/headings/buttons only.
- **Docs & Tests (`src/test/termComparison.test.ts`, `src/test/AnalyticsCompareTab.test.tsx`, `e2e/analytics-compare.spec.ts`, `src/test/ClassStoryAndAnalytics.test.tsx`, `src/test/ReleaseWave2AnalyticsAndUi.test.tsx`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added 10 unit tests in `termComparison.test.ts`, 5 integration tests in `AnalyticsCompareTab.test.tsx`, and 2 Playwright E2E specs in `e2e/analytics-compare.spec.ts` (Desktop & Mobile Light/Dark layout, real `.repota` export -> score mutation -> Compare upload -> CSV export).
  - Updated `docs/analytics-events.md` and checked off all Batch 1B tasks in `docs/MASTER-PLAN.md`.

## Why

Teachers need to measure term-over-term cohort progress (Term 1 -> Term 2 -> Term 3 or Mock 1 -> Mock 2) and year-over-year class shifts directly from existing `.repota` backups without overwriting active workspace data or introducing IndexedDB schema changes ahead of Release v2.2/v2.4. Modularizing the Compare UI, fixing PDF/header/demo-reset edge cases, and adding opt-in shared-subject pending comparison + searchable match auditing ensures mid-term report workflows stay unblocked and sets up Batches 4A/4C cleanly.

## What Was Verified

- `npm run lint` — passed (0 errors, 0 warnings).
- `npx tsc -b` — passed (0 errors).
- `npx vite build` — passed (`✓ 2725 modules transformed`, PWA service worker + 64 precache entries generated cleanly).
- `npx vitest run --maxWorkers=1` — passed (**76 test files, 673 tests passed**).
- `npx playwright test e2e/analytics-compare.spec.ts` — passed (**2/2 E2E tests passed** across Desktop `1280×800` & Mobile `390×844` Light/Dark with real `.repota` export/upload and CSV download).

## What Could NOT Be Verified

- Opening the exported Comparison CSV in Microsoft Excel / Google Sheets on a physical mobile/desktop device and visual inspection on a physical iOS Safari PWA.

## Summary for Reviewer

1. Implemented Batch 1B (`Compare` tab in Analytics) strictly in-memory with zero IndexedDB or backup-schema changes.
2. Built `compareTermDatasets` supporting Aggregate/YoY and Longitudinal modes with deterministic matching (`manual` > `id` > `admissionNumber` > `name+gender` > token-sorted reversed names) and DOB homonym protection.
3. Guarded against duplicate IDs, zero-subject/ungraded records, and pending students, plus added opt-in `includePendingStudents` comparison across shared scored subjects.
4. Reused `buildSubjectAlignmentPreview` for GES aliases (with inline auto-aligned alias list) and computed negative-is-better GES aggregate deltas.
5. Modularized Compare UI into `src/components/analytics/compare/*`, adding collapsible searchable `All Matched Students` with match-method badges and 50-row pagination.
6. Fixed PDF pagination (`analyticsPdfKey`, Fragment blocks, `data-no-print="true"`), stale `loadId` state/demo-exclusion reset, full-class header subtitle, hidden single-class Export CSV, `<ScrollButton />`, and `scope="col"`.
7. Added `exportTermComparisonCSV` with formula escaping and zero-PII `Class_Tool_Used` (`term_comparison_csv_export`) telemetry; kept `data-record="true"` off all PII.
8. Verified `lint` (0 warnings), `tsc -b`, `vite build`, all 76 Vitest suites (673 tests), and `e2e/analytics-compare.spec.ts` (2/2) passing on `feat/term-comparison-batch-1b`.

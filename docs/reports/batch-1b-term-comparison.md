# Batch 1B Report — Ad-Hoc Cross-Term `.repota` Comparison in Analytics

## What Changed

- **Cross-Term Comparison Engine (`src/utils/termComparison.ts`):**
  - Added pure, strictly in-memory `compareTermDatasets` supporting both **Aggregate / Year-over-Year** and **Longitudinal Cohort** comparisons without mutating inputs or writing to IndexedDB.
  - Implemented deterministic 1-to-1 longitudinal student matching priority (Section 4 & D13): `manual` -> exact `id` -> trimmed uppercase `admissionNumber` -> normalized `name + gender` -> unique token-sorted reversed names (`"Kwame Mensah"` <-> `"Mensah Kwame"`), with `dateOfBirth` homonym disambiguation and conflicting-DOB auto-match rejection.
  - Enforced zero-subject, ungraded, and partially scored `isStudentPending` guards: ungraded placeholders never skew period averages/pass rates, and pending/ungraded matched students are excluded from gain/drop rankings (`deltaAverage: null`).
  - Reused `buildSubjectAlignmentPreview` so GES subject aliases (`Maths` <-> `Mathematics`, `R.M.E.` <-> `RME`, etc.) align automatically; computed KPI deltas (including GES `meanAggregate` delta where negative = improvement and `KG` / mismatched-level `null` guards), gender average deltas, grade band shifts, Most Improved, and Declining / At-Risk cohorts.
  - Added `buildTermComparisonCSVContent` and `exportTermComparisonCSV` using `escapeCsvCell` so text cells neutralize spreadsheet formula prefixes while negative numeric deltas remain numeric.
- **`Compare` Tab & Analytics Wiring (`src/components/analytics/analyticsShared.ts`, `src/components/analytics/AnalyticsCompareTab.tsx`, `src/pages/Analytics.tsx`):**
  - Added `"compare"` (`Compare`) to `ANALYTICS_VIEWS` and wired lifted in-memory comparison state (`baseline`, `manualPairs`, `modeOverride`, `excludeDemoStudents`) in `Analytics.tsx` with full-width tabpanel layout (`lg:col-span-4`) and hidden single-class `FilterPanel` while comparing.
  - Built `AnalyticsCompareTab.tsx` with drag-and-drop/file-picker `.repota`/JSON baseline loader (app-sealed & password-locked via `parseIncomingBackupContent`), mode toggle, optional mixed-demo exclusion, compatibility warning banners, 4 KPI delta cards, Recharts Subject Δ bar chart (with `ReferenceLine` at 0 and dark/light theme colors), Subject & Gender & Grade Shift breakdowns, Most Improved & Declining / At-Risk tables, collapsible `"New / Left & Manual Pairing"` panel with one-click Pair/Unpair controls, and Comparison CSV export emitting zero-PII `Class_Tool_Used` (`tool: "term_comparison_csv_export"`).
  - Restricted `data-record="true"` strictly to static labels/headings/buttons.
- **Docs & Tests (`src/test/termComparison.test.ts`, `src/test/AnalyticsCompareTab.test.tsx`, `src/test/ClassStoryAndAnalytics.test.tsx`, `src/test/ReleaseWave2AnalyticsAndUi.test.tsx`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added 8 unit tests for `termComparison.ts` and 3 integration/UI tests for `AnalyticsCompareTab` (including password-protected `.repota` unlock, manual pairing/unpairing, mode toggle, and CSV export telemetry).
  - Updated `docs/analytics-events.md` and checked off all Batch 1B tasks in `docs/MASTER-PLAN.md`.

## Why

Teachers need to measure term-over-term cohort progress (Term 1 -> Term 2 -> Term 3 or Mock 1 -> Mock 2) and year-over-year class shifts directly from existing `.repota` backups without overwriting active workspace data or introducing IndexedDB schema changes ahead of Release v2.2/v2.4.

## What Was Verified

- `npm run lint` — passed (0 errors).
- `npx tsc -b` — passed (0 errors).
- `npx vite build` — passed (`✓ 2719 modules transformed`, PWA service worker + 64 precache entries generated cleanly).
- `npx vitest run --maxWorkers=2` — passed (**76 test files, 669 tests passed**).

## What Could NOT Be Verified

- Playwright E2E and interactive visual inspection on a deployed Vercel Preview URL (light/dark mode, mobile responsiveness, and opening the exported Comparison CSV in Excel / Google Sheets).

## Summary for Reviewer

1. Implemented Batch 1B (`Compare` tab in Analytics) strictly in-memory with zero IndexedDB or backup-schema changes.
2. Built `compareTermDatasets` supporting both Aggregate / YoY and Longitudinal Cohort modes without mutating inputs.
3. Enforced matching priority (`manual` > `id` > `admissionNumber` > `name+gender` > token-sorted reversed names) with DOB homonym protection.
4. Guarded against zero-subject, ungraded, and pending students so incomplete records never skew averages or gain/drop rankings.
5. Reused `buildSubjectAlignmentPreview` for GES subject alias alignment and computed negative-is-better GES aggregate deltas.
6. Added `AnalyticsCompareTab.tsx` with app-sealed/password-locked `.repota` loading, KPI deltas, Recharts Subject Δ bar chart, and collapsible `New / Left` manual pairing.
7. Added `exportTermComparisonCSV` with formula escaping and zero-PII `Class_Tool_Used` (`term_comparison_csv_export`) telemetry; kept `data-record="true"` off all PII.
8. Verified `lint`, `tsc -b`, `vite build`, and all 76 Vitest suites (669 tests) passing on branch `feat/term-comparison-batch-1b`.

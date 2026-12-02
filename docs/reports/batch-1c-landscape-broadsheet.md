# Batch 1C Report — Print-Ready A4 Landscape Broadsheet (Master Mark Sheet PDF)

## What Changed

- **Broadsheet Data, Subject Abbreviation & Pagination Engine (`src/utils/broadsheetData.ts`):**
  - Added pure `buildSingleClassBroadsheetModel`, `buildCombinedBroadsheetModel`, `abbreviateSubjectName`, `resolveBroadsheetDensity`, and `paginateBroadsheetRows` builders operating on weighted `0..100` totals without mutating student records.
  - Enforced Locked Decision D5 (`averageScore` default ranking with optional JHS/SHS CSSPS Aggregate-first toggle using `calculateAggregateDetails` / `assignLevelPositions`), excluded pending students from rank numbering and summary denominators, excluded incomplete/partial `TERMLY` subject entries from `Subject Mean` & `Pass Rate (≥50%)` while keeping completed subjects counted, disambiguated colliding compact subject headers (`ENG`, `MATH`, `SCI`, `SOC`, `RME`, `COMP`, `OWOP`, etc.), and auto-scaled density (`comfortable` / `compact` / `dense`) and balanced page chunking (including 18–27 student boundary classes and 40–250+ student pools).
- **Ephemeral In-Memory Combine Handoff & Draft Retention (`src/utils/broadsheetSession.ts`, `src/pages/CombineClasses.tsx`):**
  - Added in-memory `setPendingCombinedBroadsheet`, `getPendingCombinedBroadsheet`, `clearPendingCombinedBroadsheet`, plus `saveCombineDraft` / `getCombineDraft` / `clearCombineDraft` so `/combine` passes combined results to `/print-broadsheet?source=combined` and preserves uploaded `.repota` streams & settings when returning via **Back to Combine Classes** without writing PII or backup data to `localStorage` or IndexedDB.
- **A4 Landscape PDF Generation & Share Fallback (`src/utils/pdfPrint.ts`, `src/hooks/usePdfShareFlow.ts`):**
  - Added `buildBroadsheetPdfFilename` and `generateLandscapeBroadsheetPdfFile` using `jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true })` and unscaled off-screen `297mm` `html2canvas-pro` page capture with abort/progress support and memory-safe canvas cleanup.
  - Extended `usePdfShareFlow` `analyticsSource` union to support `"broadsheet"`.
- **A4 Landscape Print Layout, Route & Entry Points (`src/index.css`, `src/components/BroadsheetPrintView.tsx`, `src/pages/BroadsheetPrintPreview.tsx`, `src/router.tsx`, `src/components/DashboardToolbar.tsx`, `src/pages/Dashboard.tsx`, `src/components/combine/CombineResultsView.tsx`, `src/pages/CombineClasses.tsx`):**
  - Added scoped `.broadsheet-page`, `.broadsheet-wrapper`, and `html.broadsheet-landscape-print` print rules (`209mm` height buffer under A4 Landscape) in `src/index.css` plus a route-mounted `<style data-broadsheet-page-orientation="landscape">@media print { @page { size: A4 landscape; margin: 0mm; } }</style>` in `BroadsheetPrintPreview.tsx` (without named `@page` rules, preventing blank leading/trailing pages while keeping portrait `/print` report cards untouched on unmount).
  - Built `BroadsheetPrintView` with Page 1 school crest/header, continuation headers, compact single-line truncated rows (`Class` / `C.Pos` / `O.Pos` when combined), Color & B&W ink modes, muted-italic styling for partial scores, `Subject Mean` & `Pass Rate (≥50%)` summary rows, abbreviated subject key, and Form Master / Examination Officer + Headteacher signature blocks on the final page (with zero `data-record="true"` attributes on student/school data).
  - Registered `/print-broadsheet` under `rootRoute` (inside `DataGate`, outside `AppShell`), added `beforeprint` handling for `Ctrl+P` / `Cmd+P` lock suppression & telemetry, and wired `"Print Broadsheet"` in Dashboard `Class Tools` and `"Print Combined Broadsheet"` on `/combine`.
- **Desktop PDF Download vs. Mobile Share & iOS `.repota` File Picker (`src/utils/iosInteraction.ts`, `src/hooks/usePdfShareFlow.ts`, `src/pages/BroadsheetPrintPreview.tsx`, `src/components/combine/CombineStreamLoader.tsx`, `src/components/analytics/compare/CompareBaselineLoader.tsx`):**
  - Added `isMobileDevice()` and delivery/trigger-reason options to `startPdfFlow` so clicking **Save PDF** on desktop downloads the A4 Landscape PDF directly (avoiding the Windows Share dialog while keeping **Share / Save PDF** via OS Share Sheet on mobile, and preserving `Ios_Pdf_Fallback_Used` exclusively for iOS print fallback paths).
  - Omitted `accept` on `<input type="file">` on iOS devices in `CombineStreamLoader.tsx` and `CompareBaselineLoader.tsx` (matching `DataBackup.tsx`) so `.repota` encrypted backups are selectable in iOS Files instead of being greyed out.
- **Tests & Documentation (`src/test/broadsheetData.test.ts`, `src/test/BroadsheetPrintPreview.test.tsx`, `src/test/iosPdfPrintFallback.test.ts`, `src/test/CombineClasses.test.tsx`, `src/test/AnalyticsCompareTab.test.tsx`, `e2e/broadsheet-print.spec.ts`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added unit, integration, and Playwright E2E coverage for subject abbreviation/collision handling, density tiers, Aggregate-first vs Average ranking, 1–100/150/250 student pagination across all 3 densities, incomplete-subject exclusion, mocked `jsPDF`/`html2canvas-pro` landscape PDF export, Dashboard/`/combine` entry points, Back-to-Combine stream retention, Color/B&W toggle, portrait CSS & named-`@page` regression checks, `beforeprint` keyboard print support, desktop direct download vs mobile share delivery, iOS `.repota` file-picker `accept` handling, real Chromium `@media print` overflow checks, and zero-PII `Class_Tool_Used` telemetry.
  - Updated `docs/analytics-events.md` and checked off High-Impact Feature `#1` and Batch 1C in `docs/MASTER-PLAN.md`.

## Why

Ghanaian schools need inspection-ready A4 Landscape Master Broadsheets for both single classes and combined parallel streams (`JHS 1A–C`), with support for 6–15 subjects, Aggregate-first vs Average ranking, Color/B&W printing, multi-page continuation headers, and offline iOS standalone PWA PDF export without altering IndexedDB schemas or breaking existing A4 Portrait report-card printing. Follow-up verification and PR-readiness hardening eliminated named `@page` leading/trailing blank pages, fixed 18–27 student single-page clipping, excluded partial `TERMLY` scores from subject summary metrics, added `beforeprint` support, switched desktop **Save PDF** to direct `.pdf` download, preserved `/combine` streams across Back navigation, unblocked `.repota` selection on iOS, and verified zero overflow in real Chromium `@media print`.

## What Was Verified

- `npm run lint` — passed (0 errors).
- `npx tsc -b` — passed (0 errors).
- `npm test -- --run --maxWorkers=1` — passed (**78 test files, 694 tests passed**).
- `npm run build` — passed (Vite production bundle + 67-entry PWA precache built cleanly).
- `npx playwright test` — passed (**19/19 E2E tests passed** across all 6 specs including `e2e/broadsheet-print.spec.ts` on Desktop Light/Dark, Mobile Light, real `@media print`, and Desktop PDF download).

## What Could NOT Be Verified

- Physical browser print-dialog preview / paper output across desktop printers and live iOS Safari / standalone PWA AirPrint & Share Sheet flows on the Vercel Preview URL.

## Summary for Reviewer

1. Implemented Batch 1C (`/print-broadsheet`) for both single-class and `/combine` level broadsheets with zero storage-schema changes.
2. Added `broadsheetData.ts` with GES subject abbreviations, 3 density tiers (6–15 subjects), and multi-page pagination (1–250+ students).
3. Enforced D5 (`averageScore` default + JHS/SHS Aggregate-first toggle) and excluded pending students from ranks and averages.
4. Added `generateLandscapeBroadsheetPdfFile` (`orientation: "landscape"`, `297mm × 210mm`) integrated with `usePdfShareFlow`.
5. Scoped landscape `@page` CSS to `BroadsheetPrintPreview` mount lifecycle so existing portrait `/print` report cards are unaffected.
6. Wired `"Print Broadsheet"` in Dashboard `Class Tools` and `"Print Combined Broadsheet"` on `/combine` via ephemeral in-memory session handoff.
7. Maintained strict zero-PII rules (`data-record` omitted on student/school paper surfaces; zero PII in `Class_Tool_Used`).
8. Updated `docs/analytics-events.md`, checked off Batch 1C & Feature #1 in `docs/MASTER-PLAN.md`, and fixed blank pages, 18–27 row clipping, desktop PDF download, and iOS `.repota` selection.
9. Verified `lint`, `tsc -b`, `build`, all 78 Vitest suites (694 tests), and all 19 Playwright E2E specs (`e2e/broadsheet-print.spec.ts` included).

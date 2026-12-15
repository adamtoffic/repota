# Task Report — Batch 4C: Multi-Term Trajectory Analytics (3+ Terms / Mocks)

## What Changed

- **Pure Multi-Term Trajectory Engine ([src/utils/termComparisonPrimitives.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/termComparisonPrimitives.ts), [src/utils/termTrajectory.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/termTrajectory.ts), [src/utils/termComparison.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/termComparison.ts)):**
  - Extracted shared normalization, grading, and period-preparation primitives into `termComparisonPrimitives.ts` without altering any 2-term `compareTermDatasets` behavior.
  - Added `sortTrajectoryCheckpoints`, `buildMultiTermTrajectory`, `buildMultiTermTrajectoryCSVContent`, and `exportMultiTermTrajectoryCSV` (re-exported via `termComparison.ts`), supporting 2–6 saved `TermSnapshot`s plus the active term (`MAX_TRAJECTORY_CHECKPOINTS = 7`).
  - Handled chronological ordering across `Term 1 → Term 2 → Term 3`, `First/Second Semester`, `Mock 1 → Mock 2 → Mock 3`, and Same-Term Year-over-Year (`2023/2024 → 2024/2025 → 2025/2026`), plus both **Class / YoY Aggregate** and **Longitudinal Cohort** modes (`manual` → `id` → `admissionNumber` → normalized `name + gender` → unique token-sorted reversed names with `dateOfBirth` homonym tie-breaking/guard).
  - Emitted `null` gaps (never `0`s) for absent, ungraded, or unrecorded checkpoints and guarded pending student averages by averaging strictly over scored canonical subjects only when opted in; stripped derived runtime fields (`stripDerivedStudentFields`) and read photo-free snapshot payloads without touching `media-blobs`.
- **Multi-Term Trends UI & Drill-Down ([src/components/analytics/AnalyticsCompareTab.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/AnalyticsCompareTab.tsx), [src/pages/Analytics.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/pages/Analytics.tsx), [src/components/analytics/compare/MultiTermTrendsView.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/MultiTermTrendsView.tsx), [src/components/analytics/compare/MultiTermSelectorCard.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/MultiTermSelectorCard.tsx), [src/components/analytics/compare/MultiTermOverviewSection.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/MultiTermOverviewSection.tsx), [src/components/analytics/compare/MultiTermSubjectTrendsSection.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/MultiTermSubjectTrendsSection.tsx), [src/components/analytics/compare/MultiTermStudentSection.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/MultiTermStudentSection.tsx), [src/components/analytics/compare/StudentTrajectoryDetailCard.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/StudentTrajectoryDetailCard.tsx), [src/components/analytics/compare/compareShared.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/compare/compareShared.ts)):**
  - Added a `Head-to-Head (2 Terms)` / `Multi-Term Trends (3+ Terms)` view switcher in `AnalyticsCompareTab` (state preserved in `Analytics.tsx` and included in `analyticsPdfKey`).
  - Built snapshot multi-selector (up to 6 saved snapshots + optional active term, `All` / `This Class` filter, chronological timeline strip, inline `TermHistoryPanel` empty state), Class Performance & reversed-axis Mean Aggregate Recharts trajectory charts (`connectNulls={false}`), toggleable multi-subject trend chart (`Top 5` / `All` / `Clear` + subject pills + GES alias alignment), clickable Student Trajectory drill-down (`StudentTrajectoryDetailCard` showing overall trend vs. class average, explicit `"Absent"` / `"Pending"` checkpoint badges, and per-subject progression), and collapsible `"New / Left & Manual Pairing"` cross-checkpoint linker.
  - Enforced zero-PII `captureEvent` (`Class_Tool_Used`: `multi_term_trends_viewed`, `multi_term_trends_csv_export`) and kept `data-record="true"` strictly off student/school/class data.
- **Tests & Documentation ([src/test/termComparison.test.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/test/termComparison.test.ts), [src/test/AnalyticsCompareTab.test.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/test/AnalyticsCompareTab.test.tsx), [docs/analytics-events.md](file:///c:/Users/Flash/Documents/Projects/repota/docs/analytics-events.md), [docs/MASTER-PLAN.md](file:///c:/Users/Flash/Documents/Projects/repota/docs/MASTER-PLAN.md)):**
  - Added 6 multi-term trajectory unit tests, 2 UI integration tests, and updated Recharts mocks across affected test files.

## Why

Batch 4B preserved student UUIDs across term rollovers so teachers can track multi-term class, subject, and individual student progression over 3+ terms or mocks without skewing trends when students are absent or ungraded in intermediate terms.

## What Was Verified

- `npm run lint` — passed with 0 errors and 0 warnings.
- `npx tsc -b` — passed with 0 errors.
- `npx vitest run --maxWorkers=2` — all **94 test files** and **862 tests** passed (0 failed, 0 skipped), including:
  - [src/test/termComparison.test.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/test/termComparison.test.ts) (16 tests): 10 existing 2-term tests + 6 new multi-term tests covering chronological sorting, 4-checkpoint series with ungraded post-rollover `null` gaps, 3+ term deterministic matching (UUID, admission number, reversed names, DOB tie-breaker, absent-term `null` gaps), non-adjacent manual links, Aggregate/YoY mode with GES aliases, pending student guards, mixed-level warnings, and formula-escaped CSV.
  - [src/test/AnalyticsCompareTab.test.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/test/AnalyticsCompareTab.test.tsx) (8 tests): 6 existing Head-to-Head tests + 2 new Multi-Term Trends integration tests covering empty snapshot guidance, 3-checkpoint chart rendering, subject filter toggling, Longitudinal/Aggregate switching, clickable Student Trajectory drill-down with absent checkpoint badge, Multi-Term CSV export, zero-PII `captureEvent` assertions, and `data-record="true"` privacy checks.

## What Could NOT Be Verified

- Live browser layout, responsive mobile chart tooltips, dark-mode contrast, and real IndexedDB snapshot loading on the Vercel Preview deployment (pending manual verification).

## Summary for reviewer

- Added pure multi-term trajectory engine (`src/utils/termTrajectory.ts` + `src/utils/termComparisonPrimitives.ts`, re-exported via `src/utils/termComparison.ts`) for 2–6 saved snapshots + active term.
- Supports chronological ordering (Terms, Semesters, Mocks, Same-Term YoY), Class/YoY Aggregate & Longitudinal Cohort matching (`manual` → `id` → `admissionNumber` → `name+gender` → reversed tokens + DOB), and `null` gaps for absent/ungraded checkpoints.
- Upgraded `AnalyticsCompareTab.tsx` with `Head-to-Head (2 Terms)` vs `Multi-Term Trends (3+ Terms)` switcher, Recharts Class/Aggregate/Subject trajectory charts with subject toggles, clickable Student Trajectory drill-down, and cross-checkpoint manual pairing.
- Enforced Zero-PII telemetry (`multi_term_trends_viewed`, `multi_term_trends_csv_export` in `docs/analytics-events.md`) and ensured no student/school data carries `data-record="true"`.
- Verified with `npm run lint`, `npx tsc -b`, and `npx vitest run --maxWorkers=2` (**94 files / 862 tests passing**).

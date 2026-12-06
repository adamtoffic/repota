# Batch 3A Report: `LevelGroup` Management & Combined Analytics Scope Switcher

## What Changed

- **LevelGroup Validation, Suggestions, Mixed-Demo Exclusion & Stream Subject Comparison (`src/utils/levelRanking.ts`, `src/utils/levelGroupData.ts`):**
  - Added `autoExcludeDemoWhenMixed` to `CombineOptions` and `autoExcludedDemoCount` to `CombinedLevelResult` in `src/utils/levelRanking.ts`, automatically excluding `demo-` students when mixed with real students while keeping all-demo pools (such as the Multi-Class Demo preset) ranked.
  - Added `suggestLevelGroupsFromWorkspace` (advisory grouping using `parseClassLevelHint`, never auto-locking), `validateLevelGroupCandidate` (enforcing Section 3 Edge-Case Matrix hard blocks on empty names, `< 2` classes, duplicate group membership, mixed `schoolLevel`, and mixed `examType`, plus soft confirmation warnings on academic year, term, and grading weight mismatches and info notices for mixed demo/real classes), and `buildStreamSubjectComparison`.
  - Created `src/utils/levelGroupData.ts` with `findLevelGroupForClass`, `formatLevelGroupStreamShortLabel`, and `loadWorkspaceStreamsReadOnly` (loading sibling classes via `loadClassesDataReadOnly` without hydrating `media-blobs`, with a `loadFromStorageResult` fallback for partial unit-test mocks).
- **Multi-Class Demo Preset & Workspace `LevelGroup` CRUD (`src/utils/demoData.ts`, `src/context/SchoolContextDefinition.ts`, `src/context/school/useSchoolWorkspaceActions.ts`, `src/context/school/useSchoolStorageLifecycle.ts`, `src/context/SchoolContext.tsx`):**
  - Added `createMultiClassDemoPreset` in `src/utils/demoData.ts` generating 3 distinct JHS 1 streams (`JHS 1A`, `JHS 1B`, `JHS 1C`, 10 `demo-<uuid>` students each) grouped under `"JHS 1"`.
  - Added `saveLevelGroup`, `deleteLevelGroup`, and `loadMultiClassDemo` to `SchoolActionsType` and `useSchoolWorkspaceActions.ts`, and updated `clearAllDemoData` to remove demo-only `LevelGroup`s even when one demo class remains as the empty fallback class.
- **`LevelGroupModal`, Analytics Scope Switcher & Stream Comparison (`src/components/workspace/LevelGroupModal.tsx`, `src/components/analytics/analyticsShared.ts`, `src/components/analytics/AnalyticsStreamsTab.tsx`, `src/pages/Analytics.tsx`):**
  - Built `LevelGroupModal.tsx` with smart `parseClassLevelHint` suggestions, manual class toggles, editable group names, Section 3 validation banners, explicit `"Proceed anyway"` mismatch confirmation, Subject Alignment preview (D2), and one-click `"Try Multi-Class Demo (JHS 1A–C)"`.
  - Added the **Scope Switcher** (`This Class: <Name>` vs `Level Group: All <Group> (<Streams>)`) and **`Stream Comparison`** view (`AnalyticsStreamsTab.tsx`: Level KPIs, stream performance & gender balance charts/tables, subject comparison chart & table, Overall Top 10 with stream tags, JHS/SHS Aggregate-first toggle, and combined CSV/Broadsheet buttons) to `Analytics.tsx`.
- **One-Click Combined Actions & Demo Entry Points (`src/hooks/useLevelGroupActions.ts`, `src/utils/broadsheetSession.ts`, `src/pages/BroadsheetPrintPreview.tsx`, `src/components/workspace/ClassSwitcher.tsx`, `src/components/workspace/ManageClassesModal.tsx`, `src/components/EmptyState.tsx`, `src/components/DashboardToolbar.tsx`, `src/pages/Dashboard.tsx`):**
  - Created `useLevelGroupActions.ts` (with optional TanStack Router navigation guard for partial router test mocks and D3 mismatch confirmation listing `affectedStreams`) and wired one-click **Export Combined CSV** and **Print Combined Broadsheet** (with `returnTo` support in `BroadsheetPrintPreview.tsx`) into `Dashboard.tsx` (in a dedicated slim Level Group Bar below the 2-button top header), `DashboardToolbar.tsx`, and `ClassSwitcher.tsx`.
  - Added **Level Groups** entry points in `ClassSwitcher.tsx` (opening list view directly with `role="listbox"` scoped strictly to `role="option"` rows) and `ManageClassesModal.tsx`, plus the **"Try Multi-Class Demo (JHS 1A–C)"** button in `EmptyState.tsx`, `ManageClassesModal.tsx`, and `LevelGroupModal.tsx`.
- **Pre-PR Hardening & Analytics Parity (`src/components/workspace/LevelGroupModal.tsx`, `src/components/charts/ComposedChart.tsx`, `src/components/analytics/AnalyticsStreamsTab.tsx`, `src/utils/levelRanking.ts`, `src/pages/Analytics.tsx`, `src/context/school/useSchoolWorkspaceActions.ts`):**
  - Kept `LevelGroupModal`'s Back button available in `"edit"` view (tracking `navigatedToList`) and locked save while `isLoadingPreview` is pending so async weight mismatch warnings cannot be bypassed.
  - Updated `buildStreamSubjectComparison` to score every complete subject entry (`getSubjectScoreStatus === "complete"`), matching `BroadsheetPrintView` Subject Mean denominators, and omitted unoffered stream subjects (`null`/`undefined`) in `ComposedChart` / `AnalyticsStreamsTab`.
  - Added `levelRankBy`, `levelProceedWithWarnings`, and combined ranked count to `Analytics.tsx`'s `analyticsPdfKey`, fixed Stream Comparison header subtitles and PDF telemetry counts, rendered an empty-class card with one-click `Switch to Level Group` and `Go to Home` when viewing an empty grouped class on `'This Class'`, hid `FilterPanel` and non-Streams sub-tabs when Level Scope is loading/blocked/unconfirmed (`isLevelBlockedOrLoading`), and disabled `Export PDF` when Level Scope is blocked or empty.
  - Switched `loadMultiClassDemo` in `useSchoolWorkspaceActions.ts` to dynamic `import("../../utils/demoData")` so `demoData` stays lazily code-split out of the entry bundle, and updated `clearAllDemoData` to preserve `LevelGroup`s when 2+ originally-demo classes survive with real students while still cleaning up empty demo-only groups.
- **Tests & Docs (`src/test/levelGroupRanking.test.ts`, `src/test/LevelGroupWorkspace.test.tsx`, `e2e/repota-core.spec.ts`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added unit tests for `suggestLevelGroupsFromWorkspace`, `validateLevelGroupCandidate`, mixed-demo exclusion, `buildStreamSubjectComparison`, and `createMultiClassDemoPreset`, plus integration tests for `LevelGroupModal`, Multi-Class Demo + `clearAllDemoData` (both full clear and preservation when 2+ classes contain real students), Analytics Scope Switcher + Stream Comparison + empty-class switch card + blocked/unconfirmed tab suppression, and ClassSwitcher/Dashboard one-click combined actions.
  - Added Playwright E2E test 8 (`Batch 3A Multi-Class Demo -> Level Group Analytics -> Combined Broadsheet -> Clear Demo`) in `e2e/repota-core.spec.ts`.

## Why

To let schools with parallel streams (`JHS 1A`, `1B`, `1C` / `Basic 7`) group their workspace classes once and immediately unlock combined Level Analytics, Stream-vs-Stream Subject Comparison, one-click Combined CSV / Landscape Broadsheet exports, and a one-click Multi-Class Demo preset without altering single-class `ges_v1_*` storage schemas or hydrating sibling photos.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npx vitest run --maxWorkers=2`: all 86 test files and 757 tests passed (including 7 tests in `src/test/LevelGroupWorkspace.test.tsx`).
- `npm run build`: passed (`tsc -b && vite build` + PWA precache bundle, with `demoData` emitted as its own lazy chunk without mixed static/dynamic import warnings).
- `npm run test:e2e`: all 21 Playwright Chromium tests passed (including `e2e/repota-core.spec.ts` tests 1–8).

## What Could NOT Be Verified

- Live Vercel Preview mobile/dark-mode visual layout and native OS `window.print()` landscape broadsheet output (automated checks cover `happy-dom` unit/integration tests, Vite production build, and headless Chromium E2E).

## Summary for Reviewer

Batch 3A delivers `LevelGroup` workspace management, the Combined Analytics Scope Switcher with Stream Comparison, one-click combined CSV/broadsheet actions, and the JHS 1A–C Multi-Class Demo preset on `feat/batch-3a-level-groups`.
`src/utils/levelRanking.ts` and `src/utils/levelGroupData.ts` enforce Section 3 Edge-Case Matrix guardrails, automatic `demo-` student exclusion when mixed with real data, photo-free sibling reads via `loadClassesDataReadOnly`, and complete-subject Stream Comparison parity with `BroadsheetPrintView`.
`useSchoolWorkspaceActions.ts` adds `saveLevelGroup`, `deleteLevelGroup`, and lazy-imported `loadMultiClassDemo`, and updates `clearAllDemoData` so demo-only `LevelGroup`s are removed while groups with 2+ converted real classes survive.
`LevelGroupModal.tsx`, `Analytics.tsx` (`AnalyticsStreamsTab.tsx`), `Dashboard.tsx`, and `ClassSwitcher.tsx` expose smart grouping suggestions, Scope Switching, blocked-level sub-tab gating, empty-class Level switching, one-click combined exports with `affectedStreams` prompts, and strict WAI-ARIA listbox scoping.
`npm run lint`, `npx tsc -b`, 86 Vitest files (757 tests), `npm run build`, and 21 Playwright E2E tests all pass after the final code edit.

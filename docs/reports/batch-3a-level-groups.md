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
  - Created `useLevelGroupActions.ts` (with optional TanStack Router navigation guard for partial router test mocks and D3 mismatch confirmation) and wired one-click **Export Combined CSV** and **Print Combined Broadsheet** (with `returnTo` support in `BroadsheetPrintPreview.tsx`) into `Dashboard.tsx`, `DashboardToolbar.tsx`, and `ClassSwitcher.tsx`.
  - Added **Level Groups** entry points in `ClassSwitcher.tsx` and `ManageClassesModal.tsx` and the **"Try Multi-Class Demo (JHS 1A–C)"** button in `EmptyState.tsx`, `ManageClassesModal.tsx`, and `LevelGroupModal.tsx`.
- **Tests & Docs (`src/test/levelGroupRanking.test.ts`, `src/test/LevelGroupWorkspace.test.tsx`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added unit tests for `suggestLevelGroupsFromWorkspace`, `validateLevelGroupCandidate`, mixed-demo exclusion, `buildStreamSubjectComparison`, and `createMultiClassDemoPreset`, plus integration tests for `LevelGroupModal`, Multi-Class Demo + `clearAllDemoData`, Analytics Scope Switcher + Stream Comparison, and ClassSwitcher/Dashboard one-click combined actions.

## Why

To let schools with parallel streams (`JHS 1A`, `1B`, `1C` / `Basic 7`) group their workspace classes once and immediately unlock combined Level Analytics, Stream-vs-Stream Subject Comparison, one-click Combined CSV / Landscape Broadsheet exports, and a one-click Multi-Class Demo preset without altering single-class `ges_v1_*` storage schemas or hydrating sibling photos.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm test -- --run --maxWorkers=2`: all 86 test files and 753 tests passed (including 6 tests in `src/test/levelGroupRanking.test.ts`, 4 tests in `src/test/LevelGroupWorkspace.test.tsx`, 9 tests in `src/test/levelRanking.test.ts`, 19 tests in `src/test/MultiClassWorkspace.test.tsx`, 11 tests in `src/test/SbaWorkflow.test.tsx`, and 31 tests in `src/test/ScoreEntryUX.test.tsx`).

## What Could NOT Be Verified

- Live browser visual layout, Recharts chart responsiveness, native `window.print()` landscape broadsheet output, and mobile/dark-mode rendering on a live Vercel Preview deployment (Vitest runs in `happy-dom` with mocked Recharts and storage).
- End-to-end Playwright run (`npm run test:e2e`) was not executed in this batch.

## Summary for Reviewer

Batch 3A delivers `LevelGroup` workspace management, the Combined Analytics Scope Switcher with Stream Comparison, one-click combined CSV/broadsheet actions, and the JHS 1A–C Multi-Class Demo preset on `feat/batch-3a-level-groups`.
`src/utils/levelRanking.ts` and `src/utils/levelGroupData.ts` enforce Section 3 Edge-Case Matrix guardrails, automatic `demo-` student exclusion when mixed with real data, photo-free sibling reads via `loadClassesDataReadOnly`, and per-stream subject comparison metrics.
`useSchoolWorkspaceActions.ts` adds `saveLevelGroup`, `deleteLevelGroup`, and `loadMultiClassDemo`, and updates `clearAllDemoData` so demo-only `LevelGroup`s are cleaned up alongside demo classes.
`LevelGroupModal.tsx`, `Analytics.tsx` (`AnalyticsStreamsTab.tsx`), `Dashboard.tsx`, and `ClassSwitcher.tsx` expose smart grouping suggestions, Scope Switching, one-click combined exports, and `returnTo` broadsheet navigation without modifying stored `ges_v1_*` schemas or adding dependencies.
`npm run lint`, `npx tsc -b`, and all 86 Vitest files (753 tests) pass after the final code edit.

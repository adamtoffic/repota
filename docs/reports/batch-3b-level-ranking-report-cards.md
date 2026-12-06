# Batch 3B Report: Optional Level Ranking on Printed Report Cards (`class` / `level` / `both`)

## What Changed

- **Types, Schemas, Sanitizer & Branding Sync (`src/types/index.ts`, `src/schemas/settingsSchema.ts`, `src/utils/backupValidation.ts`, `src/utils/studentSanitizer.ts`, `src/context/school/schoolStorageHelpers.ts`):**
  - Added `RankingScope` (`"class" | "level" | "both"`), `rankingScope?: RankingScope`, and `useLevelSubjectPosition?: boolean` to `SchoolSettings` and validated them additively in `schoolSettingsSchema` and `structuralSettingsSchema` without breaking legacy v1/v2 backups.
  - Added runtime-derived `levelPosition`, `levelSize`, `levelGroupName` on `ProcessedStudent` and `levelSubjectPosition` on `ProcessedSubject`, and stripped all four in `stripDerivedStudentFields` before persistence or backup export.
  - Added `"rankingScope"` and `"useLevelSubjectPosition"` to `SHARED_BRANDING_FIELDS` so explicit branding propagation copies rank preferences when requested, while `buildBlankClassSettings` leaves new classes defaulting to `"class"`.
- **Shared Position/Roll Formatters & Level Enrichment (`src/utils/privateSchoolFees.ts`, `src/utils/levelRanking.ts`, `src/utils/templatePreviewData.ts`):**
  - Added `hasActiveLevelRankingDisplay`, `formatReportPosition`, `formatReportClassSize`, and `formatReportSubjectPosition` in `src/utils/privateSchoolFees.ts` to auto-sync `Number on Roll` and `Position` with `rankingScope` (`3rd`, `7th (JHS 1)`, `3rd (7th in JHS 1)`), handle `Pending...` and missing `classSize` / ungrouped fallbacks cleanly, and resolve single-ordinal subject positions (`useLevelSubjectPosition` under `"both"`, always level-wide under `"level"`).
  - Added `enrichStudentsWithLevelRanking` in `src/utils/levelRanking.ts` to compute combined `LevelGroup` overall and subject positions across streams (preserving original stream subject names, excluding mixed `demo-` students automatically, and falling back safely on hard-blocked streams).
  - Updated `buildTemplatePreviewStudent` in `src/utils/templatePreviewData.ts` with synthetic `levelPosition`, `levelSize`, `levelGroupName`, and `levelSubjectPosition` values for live `/settings/templates` previews.
- **All 7 A4 Report Templates (`src/templates/OriginalTemplate.tsx`, `ClassicTemplate.tsx`, `ModernTemplate.tsx`, `MinimalTemplate.tsx`, `ExecutiveTemplate.tsx`, `HeritageTemplate.tsx`, `ScholarTemplate.tsx`):**
  - Updated all 7 templates to use `formatReportPosition`, `formatReportClassSize`, `formatReportSubjectPosition`, and `hasActiveLevelRankingDisplay` inline inside existing Position, Roll, and `Pos.` slots without adding vertical rows (`print:h-[296.5mm] print:overflow-hidden`).
- **UI Wiring (`src/pages/PrintPreview.tsx`, `src/components/workspace/LevelGroupModal.tsx`, `src/components/settings/ReportTemplateSection.tsx`, `src/context/SchoolContextDefinition.ts`, `src/context/school/useSchoolWorkspaceActions.ts`):**
  - Updated `PrintPreview.tsx` (kept strictly scoped to one class at a time per D12) to expose the live **Rank Display** control (`Class` | `Level` | `Both`), lazily read sibling streams photo-free via `loadWorkspaceStreamsReadOnly`, expose the conditional `"Use level-wide rank in subject Pos. column"` toggle when `"both"` is active, invalidate PDF cache keys via `contentKey`, and fall back to Class Rank if sibling reads or compatibility checks fail.
  - Added the **Report Card Rank Display** selector (defaulting to `"class"` on creation) in `LevelGroupModal.tsx` with atomic member-class settings persistence in `saveLevelGroup` (loading full hydrated sibling settings so signatures/logos are preserved).
  - Added the **Report Card Rank Scope** selector and conditional **Use Level-Wide Subject Positions** toggle in `ReportTemplateSection.tsx` (`/settings/templates`).
- **Tests (`src/test/reportThemeAndFees.test.ts`, `src/test/reportLevelRanking.test.ts`, `src/test/ReportTemplates.test.tsx`, `src/test/PrintPreviewLevelRanking.test.tsx`):**
  - Added unit and integration tests covering formatters, pending/ungrouped fallbacks, `stripDerivedStudentFields`, `enrichStudentsWithLevelRanking`, backup compatibility, all 7 templates across scopes and ink modes, `PrintPreview` lazy photo-free loading and hard-block fallback, `LevelGroupModal`, and `ReportTemplateSection`.

## Why

Schools using `LevelGroup`s need individual student report cards (printed one class at a time so each stream keeps its own Form Master signature and mobile PDF reliability) to optionally display overall year-level standing alongside or instead of within-class rank without breaking single-A4 pagination or persisting derived rank fields.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm test -- --run --maxWorkers=2`: all 88 test files and 790 tests passed (including `reportThemeAndFees.test.ts`, `reportLevelRanking.test.ts`, `ReportTemplates.test.tsx`, `PrintPreviewLevelRanking.test.tsx`, `PrintPreviewAnalytics.test.tsx`, and `LevelGroupWorkspace.test.tsx`).
- `npm run build` + headless Chromium (`playwright`) verification against `vite preview`: loaded Multi-Class Demo (`JHS 1A–C` grouped as `JHS 1`), iterated all 7 templates × `Both` & `Level` × `Color` & `B&W` (28 combinations), confirming combined level ranks/rolls render and every `.report-page` fits on a single A4 page (`scrollHeight === 1123px`, 0 page errors).

## What Could NOT Be Verified

- Physical paper printing (`window.print()`) and iOS Safari standalone PWA AirPrint / Web Share sheet on real hardware.

## Summary for Reviewer

Batch 3B adds optional year-level report-card ranking (`"class"` | `"level"` | `"both"`) and `useLevelSubjectPosition` on `feat/batch-3b-level-ranking-report-cards` while keeping all 7 templates single-A4 and single-class-scoped.
`src/utils/privateSchoolFees.ts` provides shared `formatReportPosition`, `formatReportClassSize`, and `formatReportSubjectPosition` helpers that auto-sync `Number on Roll` and `Position` without adding vertical rows, and `src/utils/studentSanitizer.ts` strips derived level fields before storage.
`src/utils/levelRanking.ts` (`enrichStudentsWithLevelRanking`) computes overall and aligned subject positions across `LevelGroup` streams without mutating original stream subject names or hydrating sibling photos.
`PrintPreview.tsx` lazily loads sibling streams via `loadWorkspaceStreamsReadOnly` only when `"level"` or `"both"` is active, exposes live `Rank Display` and subject `Pos.` toggles, and falls back to Class Rank on compatibility blocks.
`LevelGroupModal.tsx` and `ReportTemplateSection.tsx` add quick rank-scope controls (defaulting to `"class"` on group creation per D9), and `npm run lint`, `npx tsc -b`, 88 Vitest files (790 tests), `npm run build`, and headless Chromium verification across all 7 templates in Color & B&W all pass.

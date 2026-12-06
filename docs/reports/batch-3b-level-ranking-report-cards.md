# Batch 3B Report: Optional Level Ranking on Printed Report Cards (`class` / `level` / `both`)

## What Changed

- **Types, Schemas, Sanitizer & Branding Sync (`src/types/index.ts`, `src/schemas/settingsSchema.ts`, `src/utils/backupValidation.ts`, `src/utils/studentSanitizer.ts`, `src/context/school/schoolStorageHelpers.ts`):**
  - Added `RankingScope` (`"class" | "level" | "both"`), `rankingScope?: RankingScope`, and `useLevelSubjectPosition?: boolean` to `SchoolSettings` and validated them additively in `schoolSettingsSchema` and `structuralSettingsSchema` without breaking legacy v1/v2 backups.
  - Added runtime-derived `levelPosition`, `levelSize`, `levelGroupName` on `ProcessedStudent` and `levelSubjectPosition` on `ProcessedSubject`, and stripped all four in `stripDerivedStudentFields` before persistence or backup export.
  - Added `"rankingScope"` and `"useLevelSubjectPosition"` to `SHARED_BRANDING_FIELDS` so explicit branding propagation copies rank preferences when requested, while `buildBlankClassSettings` leaves new classes defaulting to `"class"`.
- **Shared Position/Roll Formatters, Level Enrichment & Demo Sync (`src/utils/privateSchoolFees.ts`, `src/utils/levelRanking.ts`, `src/utils/templatePreviewData.ts`, `src/utils/demoData.ts`):**
  - Added `hasActiveLevelRankingDisplay`, `formatReportPosition`, `formatReportClassSize`, and `formatReportSubjectPosition` in `src/utils/privateSchoolFees.ts` to auto-sync `Number on Roll` and `Position` with `rankingScope` (`3rd`, `7th (JHS 1)`, `3rd (7th in JHS 1)`), handle `Pending...` and missing `classSize` / ungrouped fallbacks cleanly, keep Roll as class size when all position toggles are disabled (e.g., KG default), and resolve single-ordinal subject positions (`useLevelSubjectPosition` under `"both"`, always level-wide under `"level"`).
  - Added `enrichStudentsWithLevelRanking` in `src/utils/levelRanking.ts` to compute combined `LevelGroup` overall and subject positions across streams (preserving original stream subject names, excluding mixed `demo-` students automatically, gating soft term/year/weight mismatches behind `proceedWithWarnings`, and falling back safely on hard-blocked streams).
  - Updated `buildTemplatePreviewStudent` in `src/utils/templatePreviewData.ts` with synthetic `levelPosition`, `levelSize`, `levelGroupName`, and `levelSubjectPosition` values for live `/settings/templates` previews, and synced `createMultiClassDemoPreset` `classSize` to each stream's 10 demo students (`10 (30 in JHS 1)`).
- **All 7 A4 Report Templates (`src/templates/OriginalTemplate.tsx`, `ClassicTemplate.tsx`, `ModernTemplate.tsx`, `MinimalTemplate.tsx`, `ExecutiveTemplate.tsx`, `HeritageTemplate.tsx`, `ScholarTemplate.tsx`):**
  - Updated all 7 templates to use `formatReportPosition`, `formatReportClassSize`, `formatReportSubjectPosition`, and `hasActiveLevelRankingDisplay` inline inside existing Position, Roll, and `Pos.` slots without adding vertical rows (`print:h-[296.5mm] print:overflow-hidden`), with wider columns and compact sizing in `Original`, `Executive`, and `Heritage` so 3-digit ranks and longer group names do not clip on paper.
- **UI Wiring & Pre-PR Hardening (`src/pages/PrintPreview.tsx`, `src/components/workspace/LevelGroupModal.tsx`, `src/components/settings/ReportTemplateSection.tsx`, `src/context/SchoolContextDefinition.ts`, `src/context/school/useSchoolWorkspaceActions.ts`):**
  - Updated `PrintPreview.tsx` (kept strictly scoped to one class at a time per D12) to expose the live **Rank Display** control (`Class` | `Level` | `Both`) inside a flex-wrapped mobile toolbar when at least one position toggle is active, lazily read sibling streams photo-free via `loadWorkspaceStreamsReadOnly`, gate D3 soft stream mismatches behind an explicit `"Proceed anyway"` confirmation banner, disable `Print` while sibling streams load, expose the conditional `"Use level-wide rank in subject Pos. column"` toggle when `"both"` is active, invalidate PDF cache keys via `contentKey`, and fall back to Class Rank on compatibility blocks.
  - Added **Report Card Rank Display** in `LevelGroupModal.tsx` (defaulting to `"class"` on creation, hydrating member `rankingScope` when editing from a non-member class, and persisting across member classes in `saveLevelGroup` via full hydrated settings so signatures/logos stay intact) and **Report Card Rank Scope** in `ReportTemplateSection.tsx` (`/settings/templates`).
- **Tests (`src/test/reportThemeAndFees.test.ts`, `src/test/reportLevelRanking.test.ts`, `src/test/ReportTemplates.test.tsx`, `src/test/PrintPreviewLevelRanking.test.tsx`, `e2e/repota-core.spec.ts`):**
  - Added unit, integration, and Playwright E2E tests covering formatters, hidden-position roll guards, `stripDerivedStudentFields`, `enrichStudentsWithLevelRanking` D3 warning gating, backup compatibility, all 7 templates across scopes and ink modes, `PrintPreview` lazy photo-free loading/gating/mobile wrap, `LevelGroupModal`, `ReportTemplateSection`, and E2E Test 9 (`Multi-Class Demo -> PrintPreview Rank Display -> single-A4 & mobile wrap`).

## Why

Schools using `LevelGroup`s need individual student report cards (printed one class at a time so each stream keeps its own Form Master signature and mobile PDF reliability) to optionally display overall year-level standing alongside or instead of within-class rank while enforcing Section 3 compatibility guardrails, zero mobile toolbar overflow, single-A4 fit, and clean persistence.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm test -- --run --maxWorkers=2`: all 88 test files and 796 tests passed.
- `npm run build`: passed (`tsc -b && vite build` + PWA precache bundle).
- `npm run test:e2e`: all 22 Playwright Chromium tests passed (including new Batch 3B Test 9 verifying `Class` / `Both` / `Level`, subject `Pos.` toggle, B&W mode, `scrollHeight <= 1126px`, and zero horizontal overflow on a `390x844` mobile viewport).
- Earlier headless Chromium sweep across all 7 templates × `Both` & `Level` × `Color` & `B&W` (28 combinations) confirmed `scrollHeight === 1123px` and 0 page errors.

## What Could NOT Be Verified

- Physical paper printing (`window.print()`) and iOS Safari standalone PWA AirPrint / Web Share sheet on real hardware.

## Summary for Reviewer

Batch 3B adds optional year-level report-card ranking (`"class"` | `"level"` | `"both"`) and `useLevelSubjectPosition` on `feat/batch-3b-level-ranking-report-cards` while keeping all 7 templates single-A4 and single-class-scoped.
`src/utils/privateSchoolFees.ts` provides `formatReportPosition`, `formatReportClassSize`, and `formatReportSubjectPosition` synced with `rankingScope` and position visibility toggles, while `src/utils/studentSanitizer.ts` strips all derived level fields before storage.
`src/utils/levelRanking.ts` (`enrichStudentsWithLevelRanking`) computes overall and aligned subject ranks across `LevelGroup` streams without hydrating sibling photos and enforces D3 soft-mismatch confirmation via `proceedWithWarnings`.
`PrintPreview.tsx`, `LevelGroupModal.tsx`, and `ReportTemplateSection.tsx` expose rank-scope controls, D3 warning banners, loading-safe Print disabling, wrapped mobile toolbars, and wider compact Roll/Position slots across `Original`, `Executive`, and `Heritage`.
`npm run lint` (0 warnings), `npx tsc -b`, 88 Vitest files (796 tests), `npm run build`, and 22 Playwright E2E tests all pass after the final code edit.

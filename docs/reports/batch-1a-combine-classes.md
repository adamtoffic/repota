# Batch 1A Report — Combine `.repota` Files & Level Broadsheet CSV

## What Changed

- **Ghana Class & Subject Normalizer (`src/utils/classLevelNormalizer.ts`):**
  - Added advisory `parseClassLevelHint` and `suggestCombinedGroupLabel` supporting KG (`Creche`, `Nursery 1–2`, `KG 1–2`), Primary (`P1–P6`, `Class 1–6`, `Stage 1–6`, `Basic/BS 1–6`), JHS (`JHS/JSS 1–3`, `Basic/BS/B 7–9`, `Form 1–3`), and SHS (`SHS/SSS 1–3`, `Form 1–3` when `schoolLevel === "SHS"`).
  - Added `normalizeSubjectFormatKey`, `normalizeSubjectAlias` (keeping `Core Mathematics` vs `Elective Mathematics`, `English Language` vs `Literature in English`, and `Integrated Science` vs `Agricultural Science` strictly separate), and non-destructive `buildSubjectAlignmentPreview` with Undo and manual mapping overrides.
- **Combined Level Ranking Engine (`src/utils/levelRanking.ts` & `src/utils/gradeCalculator.ts`):**
  - Added `combineClassDatasets` and `assignLevelPositions` operating strictly in-memory on weighted `classScore` / `examScore` totals without mutating inputs or requiring matching SBA task breakdowns.
  - Enforced Section 3 & D2–D5 rules: hard blocks on mixed `schoolLevel` and `examType`; `"Proceed anyway"` confirmation gate for `academicYear`, `term`, and weight-split mismatches; per-source-class `isStudentPending`; competition tie-breaking (`1st`, `1st`, `3rd`); pending exclusion from rank numbering; two-tier duplicate detection (Tier-1 exact ID/file pre-excludes less-complete copy, Tier-2 `Name + Gender` keeps both by default); and mixed `demo-` student detection/exclusion.
  - Exported `calculateAggregateDetails` in `src/utils/gradeCalculator.ts` with deterministic equal-grade tie-breaking (highest `totalScore`) and added `aggregateRawTotal` CSSPS tie-breaking (`aggregate` asc -> `aggregateRawTotal` desc -> `averageScore` desc) in `src/utils/levelRanking.ts`.
- **Level-Change & Subject-Deletion Student Cleanup (`src/context/school/schoolStudentMutations.ts`, `src/components/ConfirmModal.tsx`, `src/context/SettingsFormContext.tsx`):**
  - Added `reconcileStudentsForLevelChange` and `pruneSubjectComponentMapForLevel` so switching School Level (`PRIMARY` -> `JHS`, `JHS` -> `SHS`, etc.) preserves shared subjects and `Mathematics` <-> `Core Mathematics` / `Science` <-> `Integrated Science` scores/SBA configs, adds new-level defaults, and removes old-level subjects from existing students automatically.
  - Added `removeSubjectFromStudents` and a checked-by-default `"Also remove from all X existing students"` checkbox (with scored-student warning) inside the `"Delete Subject?"` `ConfirmModal`, while keeping `"Sync Subjects & SBA Tasks"` additive.
- **Combined Broadsheet CSV Export (`src/utils/export.ts`):**
  - Added `buildCombinedLevelCSVContent` and `exportCombinedLevelCSV` supporting `"summary"` and `"detailed"` (`Class / Exam / Total` for `TERMLY`, `Total` for `MOCK`) modes sorted by `Overall Pos` with CSV formula-prefix escaping via `escapeCsvCell`.
- **`/combine` Route, Modular UI & PostHog DOM Hardening (`src/pages/CombineClasses.tsx`, `src/components/combine/*`, `src/router.tsx`, `src/components/DashboardToolbar.tsx`, `src/pages/Dashboard.tsx`, `src/pages/Analytics.tsx`, `src/utils/analytics.ts`):**
  - Wired `/combine` inside `shellRoute` (keeping the 4-item mobile bottom navigation dock untouched) and linked it from Dashboard (`Class Tools` menu + empty state) and Analytics (header action + empty state), with `"Back to Home"` link copy.
  - Split `/combine` UI into `CombineStreamLoader`, `CombineAlignmentAndDuplicates`, and `CombineResultsView` with mobile polish: `text-base sm:text-xs` inputs/selects to prevent iOS Safari zoom, `min-h-11 sm:min-h-0` mobile tap targets, anti-flicker `onDragLeave`, `"Clear uploaded files"`, 1-stream guidance banner, `whitespace-nowrap` table cells, 50-row pagination (`Show all` toggle), `<ScrollButton />`, and collapsible `"How overall ranking & BECE aggregate work"` guide.
  - Hardened `posthog.init` (`external_scripts_inject_target: "head"`, `disable_surveys: true`, `disable_product_tours: true`, `disable_conversations: true`) so `posthog-js` never appends scripts or UI widgets below the footer.
- **Docs & Tests:**
  - Added `src/test/classLevelNormalizer.test.ts`, `src/test/levelRanking.test.ts`, `src/test/exportCombinedLevelCSV.test.ts`, `src/test/CombineClasses.test.tsx`, `src/test/SettingsSubjectCleanup.test.tsx`, and `e2e/combine-classes.spec.ts`, plus updates to `gradeCalculator.test.ts` and `PostHogInitialization.test.ts`.
  - Updated `docs/analytics-events.md` and checked off Batch 1A in `docs/MASTER-PLAN.md`.

## Why

Schools with parallel streams (`JHS 1A`, `JHS 1B`, `BS 7C`) need a zero-storage-risk way to combine existing `.repota` backups into a level-wide ranking and CSV broadsheet without touching IndexedDB schemas or dropping Ghanaian homonyms. Follow-up polish resolved leftover Primary subjects after `PRIMARY -> JHS`, added optional student cascade on single-subject deletion, added CSSPS 6-subject raw-total tie-breaking, fixed mobile Safari zoom/touch ergonomics, added 50-row pagination for large pools, and prevented PostHog DOM injections below the footer.

## What Was Verified

- `npm run lint` — passed (0 errors).
- `npx tsc -b` — passed (0 errors).
- `npx vitest run --maxWorkers=2` — passed (**74 test files, 658 tests passed**).
- `npm run build` — passed (Vite + PWA SW precache built cleanly).
- `npx playwright test` — passed (**15/15 E2E tests passed** across all 4 specs including `e2e/combine-classes.spec.ts` on Desktop & Mobile Light/Dark viewports).

## What Could NOT Be Verified

- Manual CSV opening in Microsoft Excel / Google Sheets and visual inspection on a physical iOS Safari device on the deployed Vercel Preview URL.

## Summary for Reviewer

1. Implemented Batch 1A (`/combine`) strictly in-memory with zero IndexedDB/storage-schema changes.
2. Added `parseClassLevelHint`, GES subject alias normalization, and non-destructive alignment preview with Undo/manual mapping.
3. Enforced hard blocks (`schoolLevel`, `examType`) and `"Proceed anyway"` gates (`academicYear`, `term`, weights).
4. Implemented per-stream `isStudentPending`, competition ranking (`averageScore` default + JHS/SHS CSSPS Aggregate tie-breaking), and demo exclusion.
5. Implemented two-tier duplicate handling (Tier-1 pre-excludes less complete; Tier-2 keeps Ghanaian homonyms by default).
6. Added `exportCombinedLevelCSV` (Summary & Detailed modes) with formula escaping and zero-PII `Class_Tool_Used` events.
7. Reconciled student subjects automatically on School Level change and added a checked-by-default cascade option on single-subject deletion.
8. Modularized `/combine` with iOS non-zoom inputs, `min-h-11` mobile targets, 50-row pagination, `<ScrollButton />`, and headless `posthog-js` hardening.
9. Verified `lint`, `tsc -b`, `build`, all 74 Vitest suites (658 tests), and all 15 Playwright E2E specs.

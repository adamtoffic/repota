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
- **`/combine` Route & Entry Points (`src/pages/CombineClasses.tsx`, `src/router.tsx`, `src/components/DashboardToolbar.tsx`, `src/pages/Dashboard.tsx`, `src/pages/Analytics.tsx`):**
  - Added `/combine` inside `shellRoute` (leaving the 4-item mobile bottom navigation dock untouched) with workspace class inclusion, multi-file `.repota`/JSON upload & password-unlock queue, guardrail/demo banners, Subject Alignment preview, Two-Tier Duplicate Resolver, KPI cards, Stream-vs-Stream table, Overall Top 10, Combined Ranking table, collapsible `"How overall ranking & BECE aggregate work"` guide, and CSV exports.
  - Linked `/combine` from Dashboard (`Class Tools` menu + empty state shortcut) and Analytics (header action + empty state) using existing router primitives (`Link` / `useNavigate`) and zero-PII `Class_Tool_Used` telemetry.
- **Docs & Tests:**
  - Added `src/test/classLevelNormalizer.test.ts`, `src/test/levelRanking.test.ts`, `src/test/exportCombinedLevelCSV.test.ts`, `src/test/CombineClasses.test.tsx`, and `src/test/SettingsSubjectCleanup.test.tsx`, plus CSSPS best-6 tests in `src/test/gradeCalculator.test.ts`.
  - Updated `docs/analytics-events.md` and checked off Batch 1A in `docs/MASTER-PLAN.md`.

## Why

Schools with parallel streams (e.g., `JHS 1A`, `JHS 1B`, `BS 7C`) need an immediate, zero-storage-risk way to combine existing `.repota` backups into one level-wide ranking and master CSV broadsheet without modifying IndexedDB schemas or silently dropping Ghanaian homonyms. Follow-up fixes also resolved leftover old-level subjects after switching `PRIMARY` -> `JHS`, added optional student cascade on single-subject deletion, and aligned Aggregate-mode tie-breaking with Ghana CSSPS (6-subject raw total).

## What Was Verified

- `npm run lint` — passed (0 errors).
- `npx tsc -b` — passed (0 errors).
- `npx vitest run --maxWorkers=2` — passed (**74 test files, 657 tests passed**).

## What Could NOT Be Verified

- Live browser drag-and-drop, visual responsive layout inspection across desktop/mobile viewports, and manual download opening in Excel/Google Sheets on a deployed Vercel Preview URL.

## Summary for Reviewer

1. Implemented Batch 1A (`/combine`) strictly in-memory with zero IndexedDB/storage-schema changes.
2. Added `parseClassLevelHint`, GES subject alias normalization, and non-destructive alignment preview with Undo/manual mapping.
3. Enforced hard blocks (`schoolLevel`, `examType`) and `"Proceed anyway"` gates (`academicYear`, `term`, weights).
4. Implemented per-stream `isStudentPending`, competition ranking (`averageScore` default + JHS/SHS CSSPS Aggregate tie-breaking), and demo exclusion.
5. Implemented two-tier duplicate handling (Tier-1 pre-excludes less complete; Tier-2 keeps Ghanaian homonyms by default).
6. Added `exportCombinedLevelCSV` (Summary & Detailed modes) with formula-injection escaping and zero-PII `Class_Tool_Used` events.
7. Reconciled student subjects automatically on School Level change and added a checked-by-default cascade option on single-subject deletion.
8. Wired `/combine` inside `shellRoute` (keeping the 4-tab mobile dock untouched) and verified `lint`, `tsc -b`, and all 74 test files (657 tests).

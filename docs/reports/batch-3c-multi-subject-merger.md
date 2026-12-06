# Batch 3C Report: Multi-Subject Teacher Sheet Merger ("Collect & Merge")

## What Changed

- **Pure-TS Zero-Dependency ZIP Builder (`src/utils/zipBuilder.ts`):**
  - Implemented `computeCrc32`, `sanitizeZipFilename`, `buildZipArchive`, and `buildZipBlob` using uncompressed STORE-mode (`method = 0`) ZIP headers with UTF-8 (`0x0800`) filenames, IEEE 802.3 CRC-32 checksums, path-traversal stripping, and case-insensitive filename deduplication.
- **Homonym-Safe Identity Matching & Subject Score Pack Templates (`src/utils/csv/tabularParser.ts`, `src/utils/csv/sbaCsvTemplates.ts`, `src/utils/csv/sbaCsvParser.ts`, `src/components/import/ScoreImportPreviewStep.tsx`, `src/utils/csvImport.ts`):**
  - Added `STUDENT_REF_HEADERS`, `ADMISSION_NO_HEADERS`, `IGNORED_SCORE_METADATA_HEADERS`, `NAME_COLUMN_HEADERS`, `resolveScoreIdentityColumns`, `buildDetailedStudentLookup`, and `resolveStudentIdentity` (`Student Ref` -> `Admission No` -> normalized `Name`). Non-empty unknown `Student Ref` values fail strictly with `reason: "unknown_student_ref"` (never falling back to `Name` across classes), `resolveScoreIdentityColumns` resolves `Student Ref` / `Admission No` before `Name` fallback (supporting renamed headers like `"Pupil"`), and single-subject imports mark ambiguous homonyms / unknown `Student Ref` rows with `isNewStudent: false` and explicit preview alerts/badges.
  - Extended `buildSbaScoreTemplateCsv` with optional `Student Ref`, `Admission No`, and `includeUtf8Bom` options while keeping legacy `Name`-only output unchanged; added `buildSubjectScorePackFilename`, `buildSubjectScorePackEntries` (prepending `\uFEFF` UTF-8 BOM for Windows Excel Ghanaian character support), and `buildSubjectScorePackZip` (CSV files only).
  - Updated `inspectUploadedScoreCsv` and `parseSbaScoreImport` to support `Student Ref` / `Admission No` matching and ignore metadata columns cleanly.
- **Multi-Subject Merge Engine (`src/utils/csv/multiSubjectMerge.ts`):**
  - Added `detectSubjectForScoreCsv` (exact filename -> longest-phrase GES alias matching separating lookalikes like `Core Mathematics`/`Elective Mathematics` and `Science`/`Agricultural Science` -> unique SBA header fingerprinting for opaque WhatsApp filenames).
  - Added `parseMultiSubjectFile`, `evaluateMultiSubjectBatch`, and `buildMultiSubjectMergePlan` (`MAX_MULTI_SUBJECT_FILES = 15`), enforcing D20 safety guards: renamed/unmatched Excel columns are highlighted and ignored by default (never auto-creating SBA tasks) with optional remapping to existing tasks; flat direct `Class Score` columns are held back with an explicit warning and confirmation toggle when matched students have active SBA components while allowing `Exam (/100)` scores and keeping `settings.subjectComponentMap` untouched unless cleared in SBA Markbook; unmatched/skipped rows never inflate `overMaxCount`, `conflictCount`, or `directClassAffectedCount`; ambiguous homonyms and unknown `Student Ref` rows are skipped safely; duplicate-subject uploads are blocked until resolved; raw exam scores convert to weighted `examScore` with `examRawScore` preservation.
- **UI & Analytics Docs (`src/components/import/MultiSubjectMergePanel.tsx`, `src/components/import/ScorePackExportCard.tsx`, `src/components/import/MultiSubjectFileCard.tsx`, `src/components/ScoreImportModal.tsx`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added the `Single Subject` / `Collect & Merge (Multi-Subject)` workflow toggle in `ScoreImportModal` and decomposed the Collect & Merge panel into `ScorePackExportCard`, `MultiSubjectFileCard`, and `MultiSubjectMergePanel` with empty-roster Score Pack export guards, `.zip`/`.xlsx`/`.xls` upload warnings, intra-file duplicate banners, wrong-class `Student Ref` alerts, 360px mobile `min-w-0` / `max-w-full` select wrapping, expandable row previews, and single atomic `batchUpdateStudents` commit with zero-PII `Class_Tool_Used` and `Scores_Imported` telemetry.
  - Documented `Scores_Imported` (`mode: "MULTI_SUBJECT"`, `files_count`, `subjects_count`) and `Class_Tool_Used` (`tool: "subject_score_pack_export"`, `subjects_count`) in `docs/analytics-events.md`, and checked off Batch 3C in `docs/MASTER-PLAN.md`.
- **Tests (`src/test/multiSubjectMerge.test.ts`, `src/test/MultiSubjectScoreImport.test.tsx`, `e2e/repota-core.spec.ts`):**
  - Added 8 unit tests, 3 UI integration tests, and Playwright E2E Test 10 covering ZIP generation, UTF-8 BOM, filename/alias/SBA-header detection, strict wrong-class `Student Ref` isolation, renamed `"Pupil"` column resilience, unmatched footer row isolation, intra-file duplicate & binary drop warnings, empty-roster export guards, mobile 390px zero-overflow layout, zero-PII telemetry, and single atomic `batchUpdateStudents` application.

## Why

Form Masters in Ghanaian schools often collect termly/SBA marks from multiple subject teachers over WhatsApp or USB drives. Packaging pre-filled per-subject CSVs with `Student Ref` / `Admission No` and merging up to 15 returned CSVs in one atomic batch eliminates tedious subject-by-subject re-uploads while protecting against accidental SBA task creation, silent SBA breakdown flattening, homonym mix-ups, wrong-class sheets, and Excel formatting traps.

## What Was Verified

- `npm run lint`: passed (`eslint .`, exit 0).
- `npx tsc -b`: passed (exit 0).
- `npm test -- --run --maxWorkers=2`: **90 test files passed (90), 807 tests passed (807)** (exit 0).
- `npm run build`: passed (`tsc -b && vite build` + PWA precache bundle, exit 0).
- `npm run test:e2e`: **23 Playwright Chromium tests passed (23)** (exit 0), including Test 10 verifying Score Pack `.zip` download, multi-subject CSV merge with alias detection/renamed column/unmatched footer row isolation, zero horizontal overflow at `390x844`, and zero page errors.

## What Could NOT Be Verified

- Extracting the generated `.zip` pack and opening the UTF-8 BOM CSVs in physical desktop Excel / Android Files / iOS Files on real teacher devices (verified programmatically via ZIP header/CRC-32 round-trip and Playwright download event).

## Summary for reviewer

- Implemented and hardened Batch 3C ("Collect & Merge") on `feat/batch-3c-multi-subject-merger` with zero new dependencies.
- Added pure-TS STORE-mode ZIP builder (`zipBuilder.ts`) and UTF-8 BOM Subject Score Pack templates (`sbaCsvTemplates.ts`) with empty-roster guards.
- Hardened `Student Ref` / `Admission No` matching (`tabularParser.ts`, `sbaCsvParser.ts`) with strict wrong-class `Student Ref` isolation and safe single-subject homonym skipping.
- Built `multiSubjectMerge.ts` with filename/GES-alias/SBA-header detection, unmatched-row guardrail isolation, renamed-column protection, and SBA-flatten confirmation.
- Wired modular UI (`ScorePackExportCard`, `MultiSubjectFileCard`, `MultiSubjectMergePanel`, `ScoreImportModal`) handling binary file warnings, intra-file duplicate banners, 360px mobile fit, and atomic `batchUpdateStudents`.
- Verified `npm run lint`, `npx tsc -b`, 90 Vitest files (807 tests), `npm run build`, and 23 Playwright E2E tests all pass cleanly.

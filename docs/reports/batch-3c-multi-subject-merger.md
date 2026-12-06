# Batch 3C Report: Multi-Subject Teacher Sheet Merger ("Collect & Merge")

## What Changed

- **Pure-TS Zero-Dependency ZIP Builder (`src/utils/zipBuilder.ts`):**
  - Implemented `computeCrc32`, `sanitizeZipFilename`, `buildZipArchive`, and `buildZipBlob` using uncompressed STORE-mode (`method = 0`) ZIP headers with UTF-8 (`0x0800`) filenames, IEEE 802.3 CRC-32 checksums, path-traversal stripping, and case-insensitive filename deduplication.
- **Homonym-Safe Identity Matching & Subject Score Pack Templates (`src/utils/csv/tabularParser.ts`, `src/utils/csv/sbaCsvTemplates.ts`, `src/utils/csv/sbaCsvParser.ts`, `src/utils/csvImport.ts`):**
  - Added `STUDENT_REF_HEADERS`, `ADMISSION_NO_HEADERS`, `IGNORED_SCORE_METADATA_HEADERS`, `buildDetailedStudentLookup`, and `resolveStudentIdentity` (`Student Ref` -> `Admission No` -> normalized `Name`, flagging `ambiguous_homonym` instead of guessing).
  - Extended `buildSbaScoreTemplateCsv` with optional `Student Ref` and `Admission No` columns while keeping `Name`-only template output unchanged when options are omitted; added `buildSubjectScorePackFilename`, `buildSubjectScorePackEntries`, and `buildSubjectScorePackZip` (CSV files only).
  - Updated `inspectUploadedScoreCsv` and `parseSbaScoreImport` to recognize `Student Ref` / `Admission No` and skip metadata columns without creating spurious SBA tasks.
- **Multi-Subject Merge Engine (`src/utils/csv/multiSubjectMerge.ts`):**
  - Added `detectSubjectForScoreCsv` (exact filename -> longest-phrase GES alias matching separating lookalikes like `Core Mathematics`/`Elective Mathematics` and `Science`/`Agricultural Science` -> unique SBA header fingerprinting for opaque WhatsApp filenames).
  - Added `parseMultiSubjectFile`, `evaluateMultiSubjectBatch`, and `buildMultiSubjectMergePlan` enforcing D20 safety guards: renamed/unmatched Excel columns are highlighted and ignored by default (never auto-creating SBA tasks) with optional remapping to existing tasks; flat direct `Class Score` columns are held back with an explicit warning and confirmation toggle when a subject has active SBA components while still applying `Exam (/100)` scores; ambiguous homonyms are skipped unless explicitly resolved; duplicate-subject uploads are blocked until resolved; raw exam scores convert to weighted `examScore` with `examRawScore` preservation.
- **UI & Analytics Docs (`src/components/import/MultiSubjectMergePanel.tsx`, `src/components/ScoreImportModal.tsx`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added the `Single Subject` / `Collect & Merge (Multi-Subject)` workflow toggle to `ScoreImportModal` and built `MultiSubjectMergePanel` with Subject Score Pack `.zip` export, individual subject CSV downloads, multi-file drag-and-drop/upload (`MAX_MULTI_SUBJECT_FILES = 15`), per-file guardrails, expandable row previews, and single atomic `batchUpdateStudents` commit.
  - Documented `Scores_Imported` (`mode: "MULTI_SUBJECT"`, `files_count`, `subjects_count`) and `Class_Tool_Used` (`tool: "subject_score_pack_export"`, `subjects_count`) in `docs/analytics-events.md`, and checked off Batch 3C in `docs/MASTER-PLAN.md`.
- **Tests (`src/test/multiSubjectMerge.test.ts`, `src/test/MultiSubjectScoreImport.test.tsx`):**
  - Added 7 core unit tests and 2 UI integration tests covering ZIP generation, backward-compatible templates, filename/alias/SBA-header detection, homonym matching, renamed-column protection/remapping, flat `Class Score` vs SBA protection, weighted exam conversion, duplicate-subject blocking, zero-PII telemetry, and single atomic `batchUpdateStudents` application.

## Why

Form Masters in Ghanaian schools often collect termly/SBA marks from multiple subject teachers over WhatsApp or USB drives. Packaging pre-filled per-subject CSVs with `Student Ref` / `Admission No` and merging up to 15 returned CSVs in one atomic batch eliminates tedious subject-by-subject re-uploads while preventing accidental SBA task creation, silent SBA breakdown loss, or homonym mix-ups.

## What Was Verified

- `npm run lint`: passed (`eslint .`, exit 0).
- `npx tsc -b`: passed (exit 0).
- `npm test -- --run --maxWorkers=2`: **90 test files passed (90), 805 tests passed (805)** (exit 0), including `src/test/multiSubjectMerge.test.ts` (7 tests), `src/test/MultiSubjectScoreImport.test.tsx` (2 tests), `src/test/csvImport.test.ts` (12 tests), `src/test/ScoreImportAndGradebook.test.tsx` (12 tests), `src/test/FunnelAndReliabilityAnalytics.test.tsx` (4 tests), and `src/test/ReleaseWave4A11yPrivacyPolish.test.tsx` (8 tests).

## What Could NOT Be Verified

- Live browser / Vercel Preview UI interaction, drag-and-drop file selection on mobile/desktop browsers, and extracting the generated `.zip` pack in Windows Explorer, macOS Archive Utility, Android Files, or iOS Files.
- Playwright E2E suite (`npm run test:e2e`) and `npm run build` were not run in this batch.

## Summary for reviewer

- Implemented Batch 3C ("Collect & Merge") on `feat/batch-3c-multi-subject-merger` with zero new dependencies.
- Added pure-TS STORE-mode ZIP builder (`src/utils/zipBuilder.ts`) and Subject Score Pack CSV/ZIP generators (`sbaCsvTemplates.ts`).
- Added `Student Ref` / `Admission No` homonym-safe resolution in `tabularParser.ts` and `sbaCsvParser.ts` while preserving `Name`-only CSV compatibility.
- Built `src/utils/csv/multiSubjectMerge.ts` with filename/GES-alias/SBA-header detection and D20 guardrails against renamed columns, flat `Class Score` SBA wipes, and homonyms.
- Wired `MultiSubjectMergePanel.tsx` into `ScoreImportModal.tsx` to apply all merged subjects in one atomic `batchUpdateStudents` call and emit zero-PII telemetry.
- Verified with `npm run lint`, `npx tsc -b`, and `npm test -- --run --maxWorkers=2` (90 files, 805 tests passing).

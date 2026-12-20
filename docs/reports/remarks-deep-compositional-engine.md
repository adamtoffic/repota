# Task Report — Deep 50+ Remarks Banks, 7-Stage Compositional Engine & Cross-Class/Term Anti-Repeat

**Branch:** `feat/remarks-deep-compositional-engine` -> PR into `main`
**Base Commit:** `aa1051b` (PR `#92`)
**Compatibility:** 100% backward-compatible with persisted keys (`ges_v1_students`, `ges_v1_settings`, `ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`), IndexedDB schema v2 (`repota-storage`), JSON backups, `.repota` v1/v2 encrypted archives, and zero-PII `Auto_Remarks_Generated` telemetry. Zero new dependencies added.

## What Changed

- **Deep Curated Banks (`src/constants/remarksExpansion.ts`, `src/constants/remarks.ts`):**
  - Expanded static curated pools via `src/constants/remarksExpansion.ts` (merged cleanly into `src/constants/remarks.ts` while preserving all existing public exports: `REMARK_BANK`, `FINAL_EXAM_REMARKS`, `MOCK_REMARK_BANK`, `HEADMASTER_BANK`, `CONDUCT_ENTRIES`, `CONDUCT_TRAITS`, `INTEREST_ENTRIES`, `INTERESTS`) and exported new `STAGE_REMARKS` (`LOWER_PRIMARY`, `UPPER_PRIMARY`).
  - Restored and exceeded pre-`#92` pool depth: `>= 50` unique teacher remarks per level × tier (`51`/tier), `>= 50` unique Headteacher remarks per tier in `HEADMASTER_BANK.GENERAL` and `HEADMASTER_BANK.PROMOTIONAL` (`51`/tier), expanded `KG` / `MOCK` / `FINAL_EXAM` / `PROBATION` / `REPEATED` / `WITHDRAWN` pools, `>= 70` positive/constructive conduct traits per level for both `STANDARD` and `ISLAMIC` schools, and `>= 200` unique interests (with 4+ KG-safe entries per all 16 Ghana regions).
- **7-Stage Compositional Synthesizer (`src/utils/remarkComposer.ts`):**
  - Added pure zero-dependency synthesizer supporting 7 developmental stages resolved via `parseClassLevelHint` (`KG`, `LOWER_PRIMARY`, `UPPER_PRIMARY`, `JHS_LOWER`, `JHS_FINAL`, `SHS_LOWER`, `SHS_FINAL`).
  - Added `composeTeacherRemark` and `composeHeadmasterRemark` to synthesize varied, natural, single-A4-safe remarks alongside curated static banks so multi-stream classes and consecutive terms do not repeat.
  - Added `extractSbaExamSignal` to detect `>= 15%` normalized divergence between SBA classwork and weighted exam scores across 2+ scored subjects (disabled in `MOCK` mode).
- **Generator, Batch Anti-Repeat & Collision-Free Print (`src/utils/remarkGenerator.ts`, `src/utils/remarksBatch.ts`, `src/pages/PrintPreview.tsx`, `src/context/SchoolContext.tsx`):**
  - Re-exported `resolveRemarkStage` and `extractSbaExamSignal` from `remarkGenerator.ts`; wired `STAGE_REMARKS`, `composeTeacherRemark`, `composeHeadmasterRemark`, and `extractSbaExamSignal` (after attendance nuance and 3-tier `compactSubjectName` insights, capped at `<= 175` chars).
  - Added `assignClassHeadmasterRemarks(students, settings)` and applied it in-memory in `PrintPreview.tsx` (`displayStudentsWithHeadmaster`) so all 7 report card templates receive deterministic, collision-free Headteacher remarks without mutating persisted storage.
  - Extended `AutoRemarksBatchOptions` in `remarksBatch.ts` with `externalExclude` (sibling streams) and `priorRemarksByStudentId` (prior-term snapshots), prioritizing class-local exclusions ahead of external/prior exclusions, and passing `classScoreMax` / `examScoreMax`.
  - Updated `SchoolContext.tsx` (`autoGenerateRemarks`) to read sibling streams via `loadClassesDataReadOnly` (verifying `entry.students.status === "found"`) and up to 3 recent matching `TermSnapshot` payloads via `loadTermSnapshotIndex` (`index.snapshots`) + `loadTermSnapshotPayload` strictly photo-free inside a guarded `try/catch`.
- **Tests (`src/test/remarkGenerator.test.ts`):**
  - Raised pool-depth invariants (`>= 50` teacher/tier, `>= 50` Headteacher `GENERAL` & `PROMOTIONAL`/tier, `>= 70` conduct/level for `STANDARD` & `ISLAMIC`, `>= 200` unique interests).
  - Added unit tests for 7-stage resolution, SBA-vs-Exam divergence signals (and `MOCK` suppression), and a 300-student multi-stream simulation (6 streams × 50 students + Term 1 → Term 2 non-repeat + 60-student collision-free Headteacher print batch).

## Why

PR `#92` modernized the remarks engine with 16-region Ghana filtering, hybrid insights, and pickers, but trimmed static bank depth from ~1,649 entries to ~1,161 entries (`26` teacher/tier, `15` Headteacher/tier). Across a full Ghanaian school (`KG`–`JHS 3`, parallel streams like `JHS 1A/1B/1C`, and consecutive terms), smaller pools increase repetition risk. Combining deep `50+`/tier curated banks with a 7-stage compositional synthesizer, cross-class/prior-term anti-repeat, SBA-vs-Exam divergence signals, and collision-free `/print` Headteacher assignment eliminates repetition across an entire school while preserving Repota's zero-PII and single-A4 invariants.

## What Was Verified

- `npm run lint` — passed (`eslint .`, `0` errors, `0` warnings).
- `npx tsc -b` — passed (`0` errors).
- `npm run build` (`vite v7.3.8`) — passed (`2766` modules transformed, `PWA v1.3.0`, `67` precache entries / `3687.96 KiB`; non-fatal Vite note about dynamic imports of `idbStorage.ts`/`termSnapshots.ts` staying in existing chunks).
- `npx vitest run --maxWorkers=2` — passed (**96 test files, 874 tests passed** in `439.58s`).
- `npm run test:e2e` — passed (**25/25 Playwright Chromium E2E tests passed** in `3.8m`, including `e2e/remarks-engine.spec.ts`).

## What Could NOT Be Verified

- Physical A4 printing and visual ink-density/line-wrap review across all 7 report card templates on real printers.
- Production deployment behavior and real multi-term teacher usage feedback.

## Summary for Reviewer

1. Restored & exceeded pre-`#92` bank depth via `src/constants/remarksExpansion.ts` (`>= 50` teacher/tier, `>= 50` Headteacher/tier, `>= 70` conduct/level for `STANDARD` & `ISLAMIC`, `>= 200` unique interests).
2. Added `src/utils/remarkComposer.ts` with 7 developmental stages (`KG`, `LOWER_PRIMARY`, `UPPER_PRIMARY`, `JHS_LOWER`, `JHS_FINAL`, `SHS_LOWER`, `SHS_FINAL`), compositional synthesis, and `>= 15%` SBA-vs-Exam divergence signals (`MOCK`-safe).
3. Added deterministic `assignClassHeadmasterRemarks` in `remarkGenerator.ts`, wired in-memory in `PrintPreview.tsx` for collision-free Headteacher remarks across all 7 templates.
4. Wired photo-free cross-class (`loadClassesDataReadOnly`) and prior-term (`TermSnapshot`) anti-repeat into `remarksBatch.ts` and `SchoolContext.tsx`.
5. Passed `npm run lint` (`0` errors), `npx tsc -b` (`0` errors), and `npm run build` (`67` PWA precache entries).
6. Passed `npx vitest run --maxWorkers=2` (**96 test files, 874 tests**) including the 300-student multi-stream, Term 1→2 no-repeat, and 60-student Headteacher print batch tests.
7. Passed `npm run test:e2e` (**25/25 Playwright Chromium E2E tests**).
8. Preserved zero-PII telemetry, IDB schema v2, `.repota` compatibility, and zero new dependencies.

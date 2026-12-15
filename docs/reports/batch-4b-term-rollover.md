# Task Report — Batch 4B: End-of-Term Rollover Wizard

## What Changed

- **Pure Rollover Engine ([src/utils/termRollover.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/termRollover.ts)):**
  - Added `incrementAcademicYear`, `validateRolloverAcademicYear`, `getPeriodSystem`, `getNextTermTransition` (supporting both Termly `First/Second/Third Term` and Semester `First/Second Semester` progression), `suggestPromotedClassName` (Ghanaian class aliases `JHS`, `Basic`/`BS`/`B`, `Primary`/`P`/`Class`/`Stage`, `Form`, `SHS`, `Creche`/`Nursery`/`KG`, plus terminal-year detection), `classifyStudentPromotionStatus`, `partitionStudentsForPromotion`, `resetStudentForNewTerm`, `applyClassRollover`, and `getMultiClassRolloverEligibility`.
  - Added `validateRolloverTransition` (blocking no-op same-term/year/class rollovers) and updated `getMultiClassRolloverEligibility` to exclude mismatched `examType` (`MOCK` vs. `TERMLY`) sibling classes.
  - Enforced Critical Pitfall #4 (`stripDerivedStudentFields`, clearing `examScore`, `examRawScore`, `savedDirectClassScore`, `savedDirectClassScoreMax`, and resetting `classScoreComponents` scores to `0` while keeping task structure intact) and Locked Decision D18 (always clearing `promotionStatus` and `feeStatus`; carrying forward positive `feeArrears` on `PRIVATE` schools when enabled or clearing them when unchecked).
  - Preserved `student.id` (for Batch 4C longitudinal tracking), demographics, `admissionNumber`, `guardianPhone`, `pictureUrl`, school crest, and signatures.
- **Workspace Rollover & Undo Actions ([src/context/SchoolContextDefinition.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/context/SchoolContextDefinition.ts), [src/context/school/useSchoolWorkspaceActions.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/context/school/useSchoolWorkspaceActions.ts), [src/context/school/useSchoolStorageLifecycle.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/context/school/useSchoolStorageLifecycle.ts), [src/context/SchoolContext.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/context/SchoolContext.tsx)):**
  - Implemented `rolloverTerms` and `undoTermRollover` behind `isSwitchingClassRef` concurrency locks, flushing pending `SettingsFormProvider` drafts (`runBeforeClassSwitchFlushers`) and debounced writes (`flushPendingWrites`) first.
  - Loaded full hydrated student/settings records for sibling classes (never read-only) so `media-blobs` garbage collection in `idbStorage.ts` never drops student photos, crests, or signatures during multi-class rollover; failed closed on corrupted `ges_v2_snapshot_index`; blocked empty or `isDemoOnlyDataset` classes (D15); and persisted photo-free `TermSnapshot`s (`source: "rollover"`), updated class records, `TermSnapshotIndex`, and `WorkspaceIndex` atomically via `saveEntriesToStorage`.
- **3-Step Rollover Wizard & Entry Points ([src/components/TermRolloverModal.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/TermRolloverModal.tsx), [src/components/DashboardToolbar.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/DashboardToolbar.tsx), [src/pages/Dashboard.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/pages/Dashboard.tsx), [src/components/workspace/ClassSwitcher.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/workspace/ClassSwitcher.tsx)):**
  - Built 3-step `TermRolloverModal` (`1. Archive`, `2. Advance`, `3. Reset` + completion view with **Undo Rollover**): renders completion/undo before zero-student guards so 100%-excluded promotions still allow undo, blocks demo-only/empty/storage-locked/no-op rollovers, displays D8 soft snapshot advisories, offers explicit Class `.repota` backup in Step 1 + Workspace `.repota` backup in Step 3 for multi-class rollovers, supports Next Term (single or multi-class same-year checklist per D14) and Promote Class (single class with `"Repeated"` / `"Withdrawn"` exclusion preview), shows checked-by-default `"Carry forward unpaid fee arrears balances"` for `PRIVATE` schools (D18), and emits zero-PII `Class_Tool_Used` (`tool: "term_rollover"`) telemetry.
  - Wired lazy-loaded entry points into Dashboard (`Class Tools` → `End-of-Term Rollover`) and `ClassSwitcher` dropdown.
- **Tests & Documentation ([src/test/termRollover.test.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/test/termRollover.test.ts), [src/test/TermRolloverModal.test.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/test/TermRolloverModal.test.tsx), [docs/analytics-events.md](file:///c:/Users/Flash/Documents/Projects/repota/docs/analytics-events.md), [docs/MASTER-PLAN.md](file:///c:/Users/Flash/Documents/Projects/repota/docs/MASTER-PLAN.md)):**
  - Added 9 unit/IndexedDB tests and 10 UI + `SchoolProvider` integration tests, documented `term_rollover` telemetry, and checked off Batch 4B and High-Impact Pick #3 in `docs/MASTER-PLAN.md`.

## Why

Manual score-clearing at the end of a term risks losing historical records, breaking student UUID continuity, or stripping photos. Batch 4B provides an atomic, undo-friendly 3-step rollover wizard that archives photo-free `TermSnapshot`s first, safely promotes or advances classes, and keeps `student.id` and `media-blobs` photos intact for longitudinal tracking.

## What Was Verified

- `npm run lint` — passed with 0 errors and 0 warnings.
- `npx tsc -b` — passed with 0 errors.
- `npx vitest run --maxWorkers=2` — all **94 test files** and **852 tests** passed (0 failed, 0 skipped), including:
  - [src/test/termRollover.test.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/test/termRollover.test.ts) (9 tests): academic year increment/validation, no-op transition blocking, Termly & Semester transitions, Ghanaian class promotion suggestions & terminal years, repeater/withdrawn partitioning, score/status resets & SBA component preservation, `PRIVATE` arrears carry-forward/zeroing, multi-class eligibility (excluding demo/empty/mismatched `examType`), and real `idb` harness `media-blobs` preservation alongside photo-free snapshots.
  - [src/test/TermRolloverModal.test.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/test/TermRolloverModal.test.tsx) (10 tests): demo-only & empty class blocks, no-op transition guard, 3-step Next Term (Semester) flow + zero-PII telemetry, Promote Class with repeater/withdrawn exclusion toggles, 100%-excluded zero-student completion/Undo flow, multi-class same-year checklist (`MOCK` disabled + Step 3 Workspace `.repota` backup), `PRIVATE` arrears carry-forward vs zeroing, Step 1 Class `.repota` download with `SettingsFormProvider` draft flush + Undo Rollover recovery, corrupted snapshot-index / failed-write safety, and Dashboard / `ClassSwitcher` entry points.

## What Could NOT Be Verified

- Live browser visual layout, dark-mode styling, mobile sheet responsiveness, and real browser IndexedDB/Web Share `.repota` download behavior on the Vercel Preview deployment (requires manual verification using the checklist).

## Summary for reviewer

- Added pure rollover engine (`src/utils/termRollover.ts`) covering Termly/Semester transitions, Ghanaian class promotion hints, repeater/withdrawn filtering, SBA/score resets, and `PRIVATE` `feeArrears` carry-forward/zeroing (D18).
- Implemented atomic `rolloverTerms` and `undoTermRollover` in `useSchoolWorkspaceActions.ts` with draft/write flushing, fail-closed snapshot index checks, and full-hydration sibling reads so `media-blobs` are never garbage-collected.
- Built 3-step `TermRolloverModal.tsx` (Archive → Advance → Reset + Undo completion view) with demo/empty/lock guards, D8 advisories, optional `.repota` download, and multi-class same-year checklist (D14).
- Wired lazy-loaded `End-of-Term Rollover` triggers into `DashboardToolbar.tsx` / `Dashboard.tsx` and `ClassSwitcher.tsx`, and documented zero-PII `Class_Tool_Used` (`term_rollover`) telemetry in `docs/analytics-events.md`.
- Verified with `npm run lint`, `npx tsc -b`, and `npx vitest run --maxWorkers=2` (**94 files / 852 tests passing**).

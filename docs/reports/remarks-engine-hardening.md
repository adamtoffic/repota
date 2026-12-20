# Task Report — Remarks Engine Hardening (Two-Tier Anti-Repeat, SBA-vs-Exam Priority & Wiring Fixes)

**Branch:** `fix/remarks-engine-hardening` -> PR into `main`
**Base Commit:** `7c42575` (`main`, after PR `#92` and PR `#93`)
**Compatibility:** 100% backward-compatible with persisted keys (`ges_v1_students`, `ges_v1_settings`, `ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`), IndexedDB schema v2 (`repota-storage`), JSON backups, `.repota` v1/v2 encrypted archives, and zero-PII telemetry. Zero new dependencies added.

## What Changed

- **Two-Tier Exclusion Priority & Regional Sibling Fairness (`src/utils/remarkComposer.ts`, `src/utils/remarkGenerator.ts`, `src/utils/remarksBatch.ts`):**
  - Added `pickWithTwoTierExclude` and `secondaryExclude?: readonly string[]` on `TeacherRemarkOptions`, `ConductFilterContext`, and `InterestFilterContext`, plus `tryComposeTeacherRemark`.
  - Batch anti-repeat now treats class-local and prior-term exclusions as **primary** and sibling-class exclusions as **secondary**: when sibling streams exhaust a finite pool (e.g., `~75` Conduct traits across 3 JHS streams or `~65` KG Interests across 3 KG streams), only `secondaryExclude` relaxes so classmates inside the same class **never** collide.
  - Updated `getRandomInterest` so regional interests stay available across every sibling stream (relaxing sibling-class exclusions for regional entries when exhausted while keeping each class internally duplicate-free).
- **Reachable SBA-vs-Exam Signal Priority (`src/utils/remarkComposer.ts`, `src/utils/remarkGenerator.ts`):**
  - Exported `analyzeSbaExamDivergence` returning `{ signal, gapPct }` (`extractSbaExamSignal` delegates to it for backward compatibility) and re-exported it from `remarkGenerator.ts`.
  - Strong SBA-vs-Exam divergence (`>= 20%` normalized gap across 2+ scored subjects) now fires **ahead of** `extractSubjectInsights` within the `<= 175`-character single-A4 cap; moderate gaps (`15–19%`) stay as a fallback when no subject insight fires; `MOCK` mode continues to suppress SBA-vs-Exam signals.
- **Prior-Term Conduct Anti-Repeat (`src/utils/remarksBatch.ts`, `src/context/SchoolContext.tsx`):**
  - Added `priorConductsByStudentId` to `AutoRemarksBatchOptions` and wired `SchoolContext.tsx` (`autoGenerateRemarks`) to collect prior-term `conduct` alongside `teacherRemark` from up to 3 recent matching `TermSnapshot`s (allowing `interest` to recur naturally across terms).
- **DetailsTab & PrintPreview Wiring Fixes (`src/components/tabs/DetailsTab.tsx`, `src/pages/PrintPreview.tsx`):**
  - Passed `classScoreMax` and `examScoreMax` into `DetailsTab` `teacherRemarkOptions` so single-student `Smart Generate` and `Auto-fill Empty` fire SBA-vs-Exam divergence signals identically to batch Auto-Fill.
  - Added `headmasterExcludeList` in `DetailsTab` and passed it + `academicYear` to `generateHeadmasterRemark` on the Headteacher **Suggest** button so it avoids classmates' custom `headmasterRemark`s.
  - Added `headmasterRemark: s.headmasterRemark ?? ""` to `PrintPreview.tsx`'s `contentKey` so PDF caching invalidates whenever a custom Headteacher remark changes.
- **Regression Tests (`src/test/remarkGenerator.test.ts`, `src/test/RemarksEngineUI.test.tsx`):**
  - Added 5 tests covering 3-stream JHS & KG class-local uniqueness under exhausted `externalExclude`, Ashanti regional interest fairness across sibling streams, `>= 20%` vs `15–19%` vs `MOCK` SBA-vs-Exam signal priority, `priorConductsByStudentId` Term 1 → Term 2 anti-repeat, and `DetailsTab` `Smart Generate` / Headteacher `Suggest` wiring.

## Why

A pre-release audit of the `v2.4.1` remarks engine uncovered two real engine bugs (flat cross-class exclusion breaking class-local Conduct/Interest uniqueness in the 3rd stream, and `extractSubjectInsights`'s 17-char fallback masking `extractSbaExamSignal` even at extreme SBA-vs-Exam gaps), a prior-term `conduct` gap, and three small UI/cache wiring gaps in `DetailsTab.tsx` and `PrintPreview.tsx`.

## What Was Verified

- `npm run lint` — passed (`eslint .`, `0` errors, `0` warnings).
- `npx tsc -b` — passed (`0` errors).
- `npm run build` (`vite v7.3.8`) — passed (`2766` modules transformed, `16.01s`, `PWA v1.3.0`, `67` precache entries / `3689.43 KiB`).
- `npx vitest run --maxWorkers=2` — passed (**96 test files, 879 tests passed** in `124.25s`, including all 5 new regression tests).
- `npm run test:e2e` — passed (**25/25 Playwright Chromium E2E tests passed** in `2.3m`, including `e2e/remarks-engine.spec.ts`).

## What Could NOT Be Verified

- Live physical A4 print output and real multi-device offline classroom usage.

## Summary for Reviewer

1. Added two-tier exclusion priority (`secondaryExclude` + `pickWithTwoTierExclude` + `tryComposeTeacherRemark`) so 3+ sibling streams never break class-local uniqueness when Conduct/Interest pools wrap.
2. Kept regional interests available across sibling streams while preserving zero intra-class duplicates.
3. Added `analyzeSbaExamDivergence`: strong gaps (`>= 20%`) now fire ahead of Subject Insights (within `175` chars), moderate gaps (`15–19%`) stay as fallback, and `MOCK` mode remains suppressed.
4. Added `priorConductsByStudentId` in `remarksBatch.ts` and `SchoolContext.tsx` so Term 2 avoids repeating Term 1 `conduct` (while `interest` can recur naturally).
5. Fixed `DetailsTab.tsx` (`classScoreMax`/`examScoreMax` on single-student `Smart Generate`, classmates' `headmasterRemark` exclusion + `academicYear` on `Suggest`) and `PrintPreview.tsx` (`headmasterRemark` in `contentKey`).
6. Added 5 regression tests across `remarkGenerator.test.ts` and `RemarksEngineUI.test.tsx`.
7. Verified `npm run lint`, `npx tsc -b`, `npm run build` (`67` PWA precache entries), Vitest (**96 files, 879 tests**), and Playwright E2E (**25/25**).

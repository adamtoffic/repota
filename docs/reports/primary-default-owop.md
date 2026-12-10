# Task Report — Add Our World Our People (OWOP) to Primary Default Subjects

**Branch:** `feat/primary-default-owop` -> PR into `main`
**Compatibility:** 100% backward-compatible with persisted storage keys, IndexedDB stores, backup schemas, and `.repota` formats. Existing saved classes retain their persisted `defaultSubjects` until a teacher adds subjects manually, resets defaults, creates a new Primary class, or switches level into Primary.

## What Changed

- **`src/constants/defaultSubjects.ts`:**
  - Added `"Our World Our People"` to `DEFAULT_SUBJECTS.PRIMARY` (right after `"Science"`, before `"History"`), matching the canonical subject name already used in `DEFAULT_SUBJECTS.KG`.
- **`src/utils/broadsheetData.ts`:**
  - Added `"our world our people owop": "OWOP"` to `KNOWN_SUBJECT_ABBREVS` so parenthetical `"Our World Our People (OWOP)"` headers abbreviate cleanly to `"OWOP"` on broadsheets alongside `"Our World Our People"`.
- **`src/utils/classLevelNormalizer.ts`:**
  - Added `"our world our people owop"` and `"our world and our people owop"` variants under the `"owop"` entry in `SUBJECT_ALIASES` so CSV/stream alignment maps parenthetical OWOP spellings cleanly to `"Our World Our People"`.
- **Tests (`src/test/SettingsSubjectCleanup.test.tsx`, `src/test/broadsheetData.test.ts`, `src/test/classLevelNormalizer.test.ts`, `e2e/analytics-compare.spec.ts`):**
  - Added unit tests verifying `"Our World Our People"` in `DEFAULT_SUBJECTS.PRIMARY`, score preservation across `KG -> PRIMARY` and cleanup on `PRIMARY -> JHS`, broadsheet abbreviation for `"Our World Our People (OWOP)"`, and alias normalization for `"Our World Our People (OWOP)"`.
  - Updated `PRIMARY_SUBJECTS` in `e2e/analytics-compare.spec.ts` to include `"Our World Our People"` so E2E Primary students have all 9 default subjects scored.

## Why

Primary schools in Ghana teach **Our World Our People (OWOP)** as a core Primary subject. Using `"Our World Our People"` matches `DEFAULT_SUBJECTS.KG`, automatically abbreviates to `"OWOP"` on broadsheets, and preserves scores seamlessly when transitioning classes from KG to Primary.

## What Was Verified

- `npm run lint` — passed (`eslint .`, exit code `0`).
- `npx tsc -b` — passed (exit code `0`).
- `npx vitest run --maxWorkers=2` — passed (**90 test files, 808 tests passed**).
- `npm run build` — passed (`vite v7.3.8`, `2748` modules transformed, `PWA v1.3.0`).
- `npm run test:e2e` — passed (**23/23 Playwright Chromium E2E tests passed**).

## What Could NOT Be Verified

- Visual browser inspection of a newly created Primary class broadsheet and report card layout with 9 subjects on physical A4 paper.

## Summary for Reviewer

1. Added `"Our World Our People"` to `DEFAULT_SUBJECTS.PRIMARY` in `src/constants/defaultSubjects.ts`, matching `DEFAULT_SUBJECTS.KG`.
2. Added `"Our World Our People (OWOP)"` recognition to `KNOWN_SUBJECT_ABBREVS` (`broadsheetData.ts`) and `SUBJECT_ALIASES` (`classLevelNormalizer.ts`).
3. Added unit tests covering Primary defaults, `KG -> PRIMARY -> JHS` score reconciliation, broadsheet abbreviation, and alias normalization.
4. Updated `PRIMARY_SUBJECTS` in `e2e/analytics-compare.spec.ts` to include `"Our World Our People"`.
5. Verified `npm run lint`, `npx tsc -b`, `npx vitest run --maxWorkers=2` (**90 files / 808 tests**), `npm run build`, and `npm run test:e2e` (**23/23 Chromium tests**).

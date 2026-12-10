# Task Report — Auto-Sync Class Name to Students

**Branch:** `feat/auto-sync-class-name` -> PR into `main`
**Compatibility:** 100% backward-compatible with persisted storage keys (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2), backup schemas, and `.repota` archives. Leaves `student.promotionStatus` (e.g., `"Repeated <OldClassName>"`) untouched.

## What Changed

- **`src/context/SettingsFormContextDefinition.ts`:**
  - Removed `handleKeepOldClassName` and `finalizeSave` from `SettingsFormContextType`.
  - Documented `handleClassNameBlur` contract with signal-only JSDoc.
- **`src/context/SettingsFormContext.tsx`:**
  - Removed `showClassUpdateModal`, `handleKeepOldClassName`, `finalizeSave`, and the `"Update Class Name Everywhere?"` `ConfirmModal`.
  - Updated the 500ms debounced auto-save effect to defer all `className` commits (whether 0 or >0 students) until blur, Enter, or leave/class switch so mid-typing edits never flash in the Class Switcher or rewrite student records mid-word.
  - Updated `handleClassNameBlur` to immediately commit trimmed `className` changes, automatically call `updateClassNameForAll(trimmed)` when students exist, and show a success toast (`Renamed class to "<name>" for N student(s)`) with an **Undo** action (guarded against stale sequence numbers, persistence suspension, unmount state, and class switching).
  - Updated `flushLatestDraftOnLeaveOrUnmount` and `flushPendingSave` to commit valid trimmed `className` edits and sync students on route leave / class switch instead of discarding the change.
  - Updated `applyLevelChange` and the `"Change School Level?"` `ConfirmModal` copy so changing School Level atomically updates `settings.className` and all students' `className` to the new level's default in one confirmation without a second modal.
- **Tests (`src/test/SettingsSubRoutes.test.tsx`, `src/test/PrintPreviewLevelRanking.test.tsx`, `src/test/ReleasePeakPolish.test.tsx`, `src/test/ReleaseWave4A11yPrivacyPolish.test.tsx`):**
  - Removed obsolete `handleKeepOldClassName` and `finalizeSave` mock properties from test context factories.
  - Replaced the old modal test in `src/test/SettingsSubRoutes.test.tsx` with tests covering: deferred mid-typing debounce, empty-name revert + warning on blur, blur/Enter auto-sync without modal, Undo toast restoration while preserving `promotionStatus`, route-leave flush propagation, and single-modal School Level change class sync.

## Why

Renaming a class in Manage Classes (`renameClass`) already updated `settings.className` and all student records automatically, whereas editing Class Name in Settings prompted an extra `"Update Class Name Everywhere?"` modal whose cancel button discarded the rename and whose leave path silently dropped unsaved class name edits. Removing the modal makes Settings consistent with Manage Classes while preserving safety through blur/Enter/leave commit timing and an Undo toast.

## What Was Verified

- `npm run lint` — passed (`eslint .`, exit code `0`).
- `npx tsc -b` — passed (exit code `0`).
- `npx vitest run --maxWorkers=2` — passed (**90 test files, 808 tests passed**).

## What Could NOT Be Verified

- Manual interactive browser/PWA QA of the live Settings UI, Sonner toast Undo click timing across routes, Class Switcher label updates, and printed report card output.
- Playwright E2E suite (`npm run test:e2e`) was not run in this session.

## Summary for Reviewer

1. Removed the `"Update Class Name Everywhere?"` modal (`showClassUpdateModal`, `handleKeepOldClassName`, `finalizeSave`) from `SettingsFormContext`.
2. Deferred `className` commits out of the 500ms typing debounce so edits commit on blur, Enter, or leave/class switch.
3. `handleClassNameBlur`, `flushLatestDraftOnLeaveOrUnmount`, and `flushPendingSave` now automatically sync all students' `className` in the active class.
4. Added a guarded **Undo** action on the rename toast when students are updated (while leaving `student.promotionStatus` untouched).
5. Integrated default class name updates into the single `"Change School Level?"` confirmation modal (`applyLevelChange`).
6. Verified `npm run lint`, `npx tsc -b`, and `npx vitest run --maxWorkers=2` (**90 files / 808 tests passing**).

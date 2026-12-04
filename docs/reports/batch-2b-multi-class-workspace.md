# Batch 2B Report: Workspace State, Class Switcher & Safe Class Switching

## What Changed

- **Multi-Class Workspace State & Safe Switching (`src/context/school/useSchoolStorageLifecycle.ts`, `src/context/school/schoolStorageHelpers.ts`, `src/context/SchoolContext.tsx`, `src/context/SchoolContextDefinition.ts`, `src/hooks/useSchoolData.ts`):**
  - Added `SchoolWorkspaceContext` (`useSchoolWorkspace`, `useOptionalSchoolWorkspace`) managing `workspaceIndex` (`activeClassId`, `classes[]`, `levelGroups[]`) under `ges_v2_workspace_index` without breaking legacy single-class `ges_v1_students` / `ges_v1_settings` keys or cold-boot zero-write guarantees.
  - Added `switchClass`, `createClass` (blank pre-filled from school identity or duplicating an existing stream while clearing class teacher name/signature), `renameClass`, `deleteClass` (pruning `levelGroups` and calling `deleteClassStorage`), `applySettingsToClasses`, `importClassBackup`, `clearAllDemoData`, and `registerBeforeClassSwitchFlush`.
  - Synced `ges_v2_workspace_index` across tabs via `BroadcastChannel` (`subscribeToStorageSync`) and wired `detectStudentComponentMismatches` on class switch and import with an actionable `"Sync SBA"` toast.
- **Draft Bleed Prevention (`src/components/settings/SettingsFormLayout.tsx`, `src/context/SettingsFormContext.tsx`):**
  - Re-keyed `SettingsFormProvider` by `activeClassId`, registered a synchronous pre-switch draft flusher (`registerBeforeClassSwitchFlush`), and added an active-class unmount guard so unsaved `/sba` or `/settings/*` drafts commit to the source class and never bleed into another class.
- **Class Switcher & Workspace Modals (`src/components/workspace/ClassSwitcher.tsx`, `src/components/workspace/ManageClassesModal.tsx`, `src/components/workspace/ApplyToOtherClassesModal.tsx`, `src/components/navigation/AppShell.tsx`, `src/components/ui/PageHeader.tsx`, `src/components/settings/SchoolIdentitySection.tsx`, `src/components/settings/ReportTemplateSection.tsx`):**
  - Upgraded the desktop sidebar badge and mobile `PageHeader` with `ClassSwitcher` displaying `academicYear · term` sublabels (D19) and keeping `data-record="true"` strictly off dynamic school/class names.
  - Built `ManageClassesModal` with Blank / Duplicate class creation, inline rename, storage advisories (`getMultiClassCreationAdvisory`), `"Clear all demo data"`, and a one-click **"Download backup first"** shortcut inside the delete confirmation (D8).
  - Added explicit **"Apply school details / branding to other classes..."** checkbox pickers on `/settings/school` and `/settings/templates` (D6).
- **Pinned `/print?classId=` & Analytics Sanitization (`src/router.tsx`, `src/pages/PrintPreview.tsx`, `src/utils/printRouteSearch.ts`, `src/utils/analytics.ts`, `src/components/StudentList.tsx`, `src/pages/Dashboard.tsx`):**
  - Pinned `/print` via `?classId=<id>` (and mount-time class snapshot) so switching classes in another tab never flips an open print tab mid-print (D19); updated `sanitizePostHogUrl()` to strip both `id` and `classId` on `/print`.
- **Smart Single-Class `.repota` Import & Re-Import Detection (`src/utils/workspaceImportMatcher.ts`, `src/utils/backupValidation.ts`, `src/components/backup/backupOperations.ts`, `src/components/DataBackup.tsx`, `src/components/backup/BackupModals.tsx`):**
  - Added additive `sourceClassId` to `.repota` payloads and two-tier matching (`sourceClassId` -> normalized `className + level + academicYear + term`, guarding against cross-device `"default"` collisions) to default to **"Update existing class: `<Name>` (keeps LevelGroup links)"** on match, **"Import as a new class"** when populated, or **"Replace current class"** on an empty single-class workspace (D7, D16).
- **Upgraded Demo Data (`src/utils/demoData.ts`, `src/pages/Dashboard.tsx`):**
  - Replaced hardcoded `demo-1..10` IDs with unique `demo-<uuid>` IDs, added 3 distinct Ghanaian stream pools (Streams A/B/C), realistic score bands (including borderline/failing), `dateOfBirth`, `admissionNumber`, conduct/interest, private fee fields, `isDemo` class flag, and a Dashboard **"Clear all demo data"** banner (D15).
- **PR-Hardening Fixes & Structural Refactors:**
  - Extracted workspace CRUD & serialization (`switchClass`, `createClass`, `renameClass`, `deleteClass`, `applySettingsToClasses`, `importClassBackup`, `clearAllDemoData`) into `src/context/school/useSchoolWorkspaceActions.ts`, guarded by `isSwitchingClassRef` across all 7 mutations.
  - Surfaced `workspaceIndex` load/parse failures via `LoadStatus.workspaceIndex` into `DataGate` recovery without silently falling back or overwriting `ges_v2_workspace_index`; pruned incompatible `LevelGroup` memberships when `settings.level` changes in `syncActiveClassMetaInMemory`; aborted `clearAllDemoData` cleanly (`{ ok: false }`) on inactive-class read/parse errors; scoped `DataGate` `recoveryOnly` restores in `DataBackup` + `importBackupAtomically` to the active class when the workspace index is healthy, or clears `ges_v2_workspace_index` when corrupted; added `deleteAllWorkspaceEntries()` in `src/utils/idbStorage.ts` for full orphan cleanup on `startFresh` / `resetAllAppData`.
  - Fixed `"View Active Class"` on `/print`'s "Pinned Class Not Found" view, added a `print:hidden` pinned-class banner with `"Switch to this class"` while hiding the active-class `Style` shortcut when previewing a sibling class, moved mobile `<ClassSwitcher variant="mobile-header" />` into a dedicated strip below `PageHeader`'s top bar, split `ManageClassesModal.tsx` into `CreateClassFormView.tsx` and `DeleteClassConfirmView.tsx` (flushing drafts before delete-backup), and reset Dashboard search/filter/modal selection on class switches.

## Why

To let Ghanaian form masters and exam officers create, duplicate, switch, rename, delete, share branding across, and re-import multiple classes safely in-browser while eliminating cross-class Settings form draft bleed and mid-print tab flips.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm test -- --run --maxWorkers=1`: all 82 test files and 731 tests passed (including 19 tests in `src/test/MultiClassWorkspace.test.tsx` and 4 tests in `src/test/analytics.test.ts`).
- `npm run test:e2e`: all 19 Playwright Chromium E2E tests passed after updating `e2e/broadsheet-print.spec.ts` and `e2e/repota-core.spec.ts` for the in-place Smart Workspace Import modal (`Replace Current Class` without full reload).

## What Could NOT Be Verified

- Interactive multi-tab `BroadcastChannel` switching across classes, native browser print dialog pinning, iOS standalone PWA PDF sharing, and Safari Private Mode `localStorage` fallback advisories on a live Vercel Preview deployment (Vitest runs in `happy-dom` with mocked storage; desktop Chromium E2E covers single-class BroadcastChannel, backup export/import, broadsheet print, PIN, and offline reload).

## Summary for Reviewer

Batch 2B implements multi-class workspace state, safe class switching, `ClassSwitcher` + `ManageClassesModal`, explicit school/branding sync pickers, `/print?classId=` tab pinning, smart `.repota` re-import detection, and upgraded `demo-<uuid>` stream datasets. `useSchoolWorkspaceActions` serializes all 7 workspace mutations behind `isSwitchingClassRef`, while `SettingsFormProvider` (`key={activeClassId}`, pre-switch draft flush, unmount guard) prevents cross-class draft bleed. PR-hardening resolves corrupted-index recovery, `LevelGroup` level-change pruning, `clearAllDemoData` read-error safety, `DataGate` non-default restore, `/print` recovery/banner UX, mobile header crowding, and modal decomposition. E2E backup import specs are updated for the in-place Smart Import modal. `npm run lint`, `npx tsc -b`, 82 Vitest files (731 tests), and all 19 Playwright E2E tests pass on `feat/batch-2b-multi-class-workspace`.

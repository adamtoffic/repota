# Task Report — Batch 4A: Photo-Free `TermSnapshot` Storage & Snapshot Manager

## What Changed

- **Data Models & Strict Schemas ([src/types/index.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/types/index.ts), [src/schemas/workspaceSchema.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/schemas/workspaceSchema.ts)):**
  - Added `TermSnapshotSource`, `TermSnapshotSummary`, `TermSnapshotMeta`, `TermSnapshotIndex` (`version: 1`, `ges_v2_snapshot_index`), and `TermSnapshotPayload` (`version: 1`, `ges_v2_snapshot:<snapshotId>`).
  - Added strict Zod schemas (`termSnapshotSummarySchema`, `termSnapshotMetaSchema`, `termSnapshotIndexSchema`, `termSnapshotPayloadSchema`) with duplicate-ID and `id === meta.id` refinements.
- **Snapshot Engine & Storage Isolation ([src/utils/termSnapshots.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/termSnapshots.ts), [src/utils/idbStorage.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/idbStorage.ts), [src/utils/storageMonitor.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/storageMonitor.ts)):**
  - Implemented `buildTermSnapshot`, `sanitizeStudentForSnapshot`, `sanitizeSettingsForSnapshot`, `computeSnapshotSummary`, `isDemoOnlyDataset`, `resolveSnapshotWorkspaceClassId`, and IndexedDB/`localStorage` CRUD (`saveTermSnapshot`, `loadTermSnapshotIndex`, `loadTermSnapshotPayload`, `renameTermSnapshot`, `deleteTermSnapshot`, `deleteDemoTermSnapshots`) plus live change eventing (`subscribeToSnapshotChanges`).
  - Stripped `pictureUrl` (`data:` and `idb-blob://`), `logoUrl`, `schoolLogo`, signatures, `classScoreComponents`, `componentLibrary`, `subjectComponentMap`, stashed direct-score fields, and derived ranking fields while preserving weighted `examScore` and optional `examRawScore`.
  - Clamped legacy backup metadata lengths before schema parsing, failed closed when `ges_v2_snapshot_index` is corrupted instead of overwriting prior snapshots, and guarded `deleteTermSnapshot` on storage read errors.
  - Updated `idbStorage.ts` (`getSnapshotStorageKey`, `clearBlobCacheForKeys`, `loadWorkspaceSnapshotsForExport`, `isNonDefaultWorkspaceAppKey`) so snapshots never touch `media-blobs` and wipe cleanly on `resetAllAppData` / `startFresh`.
  - Added `SNAPSHOT_SOFT_WARNING_LIMIT = 24` and `getSnapshotStorageAdvisory` in `storageMonitor.ts` for Locked Decision D8 (`>24` snapshots, `70%/90%` quota, and `localStorage` fallback soft warnings without hard caps).
- **Full-Workspace v2 Backup & Demo Preset ([src/utils/backupValidation.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/backupValidation.ts), [src/utils/demoData.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/demoData.ts), [src/context/school/useSchoolWorkspaceActions.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/context/school/useSchoolWorkspaceActions.ts)):**
  - Extended `validateWorkspaceBackup` to validate structured `TermSnapshotIndex` + `TermSnapshotPayload` entries, drop orphan snapshot items, reject missing payloads, and sanitize any smuggled media/SBA fields while remaining backward-compatible with untyped v2 test fixtures.
  - Set `replaceSnapshots = true` in `importWorkspaceBackupAtomically` so full-workspace v2 restore atomically replaces/clears existing device snapshots even when an incoming v2 backup omits `snapshots`, with updated warning copy in [BackupModals.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/backup/BackupModals.tsx).
  - Extended `createMultiClassDemoPreset` and `loadMultiClassDemo` to seed a matching previous-term `isDemo: true` snapshot for `JHS 1A` (with cohort gains/drops plus 1 departed student), and updated `clearAllDemoData` to clean up `isDemo` snapshots without touching real snapshots.
- **UI & Analytics Wiring ([src/components/settings/TermHistoryPanel.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/settings/TermHistoryPanel.tsx), [src/components/settings/SecurityBackupSection.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/settings/SecurityBackupSection.tsx), [src/components/analytics/AnalyticsCompareTab.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/analytics/AnalyticsCompareTab.tsx), [src/components/DataBackup.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/DataBackup.tsx), [src/components/backup/BackupModals.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/components/backup/BackupModals.tsx), [src/utils/workspaceImportMatcher.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/utils/workspaceImportMatcher.ts)):**
  - Built `TermHistoryPanel.tsx` (embedded in `/settings/security` and Analytics `Compare` tab) with Save Current Term (blocked on demo-only classes), app-sealed & password-locked `.repota` import directly into history (auto-linking `classId` when matched), All / This Class filter, inline rename, delete confirmation, D8 soft storage advisories, persistence/recovery lock guards, class-switch draft reset, `print:hidden` / `data-no-print="true"`, auto-collapse to a 1-line bar in Analytics Compare when a baseline is active, and clearing active comparison if its snapshot is deleted.
  - Enabled `"Save to Term History"` in `DataBackup` single-class import modal (preserving `beforeunload` unsaved-changes state and linking `classId` when matched) and updated Multi-Class Demo copy (`EmptyState.tsx`, `LevelGroupModal.tsx`, `ManageClassesModal.tsx`) to `+ Prev Term`.
  - Updated [docs/analytics-events.md](file:///c:/Users/Flash/Documents/Projects/repota/docs/analytics-events.md) with zero-PII `Class_Tool_Used` snapshot tools and checked off Batch 4A in [docs/MASTER-PLAN.md](file:///c:/Users/Flash/Documents/Projects/repota/docs/MASTER-PLAN.md).

## Why

Teachers needed lightweight, photo-free historical term archives stored safely inside `repota-storage` (`app-data`) so past-term records survive term transitions, integrate with Analytics Compare and `.repota` v2 workspace backups, and prepare the foundation for Batch 4B's End-of-Term Rollover Wizard without bloating storage or risking `media-blobs` GC collisions.

## What Was Verified

- `npm run lint` — passed with 0 errors.
- `npx tsc -b` — passed with 0 errors.
- `npx vitest run --maxWorkers=2` — all **92 test files** and **833 tests** passed (0 failed, 0 skipped), including:
  - [src/test/termSnapshots.test.ts](file:///c:/Users/Flash/Documents/Projects/repota/src/test/termSnapshots.test.ts) (6 tests): media/SBA/derived-field stripping, weighted `examScore` retention, compact payload sizing, IDB CRUD without touching `media-blobs`, demo cleanup isolation, D8 soft warnings (`>24`, `70%/90%` quota, `localStorage`), v2 backup round-trip/sanitization/snapshot replacement, fail-closed corrupted index, and `resolveSnapshotWorkspaceClassId`.
  - [src/test/TermHistoryPanel.test.tsx](file:///c:/Users/Flash/Documents/Projects/repota/src/test/TermHistoryPanel.test.tsx) (8 tests): save/rename/delete UI, lifecycle lock disabling + `print:hidden`/`data-no-print="true"`, demo-only save block, app-sealed & password-locked `.repota` import into history, `>24` & `70%` quota banners, Analytics Compare one-click snapshot loading + auto-collapse + active baseline deletion clear, `DataBackup` `"Save to Term History"` (preserving `unsavedChanges` & linking `classId`), and `loadMultiClassDemo` / `clearAllDemoData` snapshot lifecycle.

## What Could NOT Be Verified

- Live browser visual layout, dark-mode contrast, real `navigator.storage.estimate()` behavior, and mobile/iOS PWA file-picker behavior on the Vercel Preview deployment (must be verified manually using the checklist).

## Summary for reviewer

- Added `TermSnapshot` types, strict Zod schemas, and fail-closed `termSnapshots.ts` storage CRUD under `ges_v2_snapshot_index` / `ges_v2_snapshot:<id>`.
- Guaranteed zero `media-blobs` collisions and compact payloads by stripping `pictureUrl`, crests, signatures, `classScoreComponents`, and derived rank fields.
- Added `TermHistoryPanel.tsx` (`print:hidden`, lifecycle-locked, class-switch safe) to `/settings/security` and Analytics `Compare` (auto-collapses while comparing).
- Enabled `"Save to Term History"` in `DataBackup.tsx`, full-workspace v2 snapshot validation/replacement on restore, and D8 soft warnings (`>24` or `70%/90%` quota).
- Extended `loadMultiClassDemo` to seed a previous-term snapshot for `JHS 1A` and `clearAllDemoData` to remove only demo snapshots.
- Verified with `npm run lint`, `npx tsc -b`, and `npx vitest run --maxWorkers=2` (**92 files / 833 tests passing**).

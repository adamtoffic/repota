# Batch 2C Report: Full-Workspace `.repota` v2 Backup & Atomic Restore

## What Changed

- **IndexedDB Workspace & Snapshot Storage Primitives (`src/utils/idbStorage.ts`):**
  - Added additive snapshot storage keys (`IDB_KEYS.SNAPSHOT_INDEX = "ges_v2_snapshot_index"`, `IDB_KEY_PREFIXES.SNAPSHOT = "ges_v2_snapshot:"`) without modifying `ges_v1_*` keys or bumping the `repota-storage` IndexedDB schema version.
  - Added `forcePutBlobs` parameter to `prepareEntryForIdb` so full-workspace restores never skip writing incoming media blobs due to stale in-memory `blobMemoryCache` entries.
  - Added `WORKSPACE_MEDIA_RAM_WARNING_BYTES` (`15 MiB`), `estimateWorkspaceMediaBytes` (streaming `media-blobs` cursor with `getAllKeys` and `localStorage` fallbacks, scoped to active workspace class IDs), `hasStoredSnapshots`, `loadWorkspaceSnapshotsForExport`, and `replaceWorkspaceEntriesInStorage` (single-transaction IndexedDB replacement of app entries and `media-blobs`, plus snapshot-and-restore `localStorage` fallback throwing `StorageBatchRollbackError` if rollback fails while keeping PIN/theme keys untouched).
- **v2 Envelope Schema, Validation & Atomic Restore (`src/utils/backupValidation.ts`, `src/components/backup/backupOperations.ts`):**
  - Defined `WORKSPACE_BACKUP_FORMAT` (`"repota-workspace-v2"`), `workspaceBackupEnvelopeSchema`, `isWorkspaceBackupPayload`, `validateWorkspaceBackup`, `createWorkspaceBackupPayload`, and `importWorkspaceBackupAtomically` (supporting both single-transaction `replaceWorkspaceBatch` and sequential key-level rollback, with `IncompleteRollbackError` protection and `allowUnreadableCurrent` for `DataGate` recovery).
  - Updated single-class `validateBackup` to reject `repota-workspace-v2` envelopes with clear user guidance so single-class consumers (`/combine`, Analytics Compare) stay isolated.
  - Kept `parseIncomingBackupContent` unchanged for single-class callers and added `parseIncomingAnyBackupContent` plus `buildEncryptedWorkspaceBackupArtifact` using existing AES-256-GCM encryption (`encryptAppSealedBackup` / `encryptBackupFile`).
- **Workspace Export Scope, Low-RAM Photo Guard & Restore UI (`src/components/backup/WorkspaceExportOptions.tsx`, `src/components/backup/BackupModals.tsx`, `src/components/DataBackup.tsx`):**
  - Added `WorkspaceExportOptions` rendered when `!recoveryOnly && (classes.length > 1 || hasSnapshots)`, letting users choose **"Current Class (.repota)"** (v1) vs **"Entire Workspace (.repota)"** (v2) with **"Include student photos (est. XX MB)"** checked by default `< 15 MB` and auto-unchecked with a low-RAM warning recommending per-class backups at `>= 15 MB` (D17).
  - Added destructive confirmation modal (`"Restore Entire Workspace?"`) in `BackupModals.tsx` summarizing school name, class count/names, total students, level groups, snapshots, and photo-exclusion status.
  - Wired `DataBackup.tsx` for full-workspace export, photo-free class reads when photos are excluded (`loadFromStorageWithoutMediaResult`), workspace-aware `waitForMigration` -> `suspendPersistence` -> `flushStorageWriteQueue` -> `importWorkspaceBackupAtomically` -> `markIncompleteRollback` / `resumePersistence` -> reload, and `recoveryOnly` support in `DataGate`.
- **Tests & Docs (`src/test/workspaceBackup.test.ts`, `src/test/DataBackupWorkspace.test.tsx`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added unit and UI integration tests covering v1 + v2 AES-256-GCM round-trips, schema validation, media estimation, photo exclusion, `< 15 MB` vs `>= 15 MB` Low-RAM Photo Guard behavior, atomic IDB/`localStorage` restore & rollback failure handling, `recoveryOnly` restore, and zero-PII `Backup_Exported` / `Backup_Restored` telemetry.

## Why

To let school administrators and teachers back up and restore an entire multi-class workspace (classes, settings, `LevelGroup`s, optional term snapshots, and optional photos) in one encrypted `.repota` v2 file without risking low-RAM mobile crashes or partial-write corruption.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm test -- --run --maxWorkers=2`: all 84 test files and 742 tests passed (including 6 new tests in `src/test/workspaceBackup.test.ts`, 5 new tests in `src/test/DataBackupWorkspace.test.tsx`, 28 tests in `src/test/DataBackup.test.tsx`, 19 tests in `src/test/MultiClassWorkspace.test.tsx`, 8 tests in `src/test/idbMultiClassStorage.test.ts`, and 4 tests in `src/test/FunnelAndReliabilityAnalytics.test.tsx`).

## What Could NOT Be Verified

- Real-browser Playwright E2E suite (`npm run test:e2e`) and live mobile/low-RAM browser memory profiling with actual `>= 15 MB` multi-class photo archives on a Vercel Preview deployment (Vitest runs in `happy-dom` with mocked IndexedDB/`idb` and mocked storage sizes for the `>= 15 MB` threshold).

## Summary for Reviewer

Batch 2C adds full-workspace `.repota` v2 (`repota-workspace-v2`) encrypted backup and atomic restore while keeping single-class v1 backups and existing callers untouched.
`src/utils/idbStorage.ts` adds streaming `estimateWorkspaceMediaBytes`, snapshot export hooks (`ges_v2_snapshot_index` / `ges_v2_snapshot:*`), and single-transaction `replaceWorkspaceEntriesInStorage` (with `localStorage` rollback protection).
`src/utils/backupValidation.ts` and `src/components/backup/backupOperations.ts` validate `repota-workspace-v2` envelopes strictly via Zod and execute atomic restores via `importWorkspaceBackupAtomically`.
`DataBackup.tsx`, `WorkspaceExportOptions.tsx`, and `BackupModals.tsx` expose the **"Current Class (.repota)"** vs **"Entire Workspace (.repota)"** toggle when `classes.length > 1` or snapshots exist, enforce the `>= 15 MB` Low-RAM Photo Guard (D17), and support both normal and `DataGate` `recoveryOnly` restores.
`npm run lint`, `npx tsc -b`, and all 84 Vitest files (742 tests) pass on `feat/batch-2c-workspace-backup`.

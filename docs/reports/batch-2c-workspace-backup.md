# Batch 2C Report: Full-Workspace `.repota` v2 Backup & Atomic Restore

## What Changed

- **IndexedDB Workspace & Snapshot Storage Primitives (`src/utils/idbStorage.ts`):**
  - Added additive snapshot storage keys (`IDB_KEYS.SNAPSHOT_INDEX = "ges_v2_snapshot_index"`, `IDB_KEY_PREFIXES.SNAPSHOT = "ges_v2_snapshot:"`) without modifying `ges_v1_*` keys or bumping the `repota-storage` IndexedDB schema version.
  - Added `forcePutBlobs` parameter to `prepareEntryForIdb` so full-workspace restores never skip writing incoming media blobs due to stale in-memory `blobMemoryCache` entries.
  - Added `WORKSPACE_MEDIA_RAM_WARNING_BYTES` (`15 MiB`), `estimateWorkspaceMediaBytes` (streaming `media-blobs` cursor with `getAllKeys` and `localStorage` fallbacks, scoped to active workspace class IDs), `hasStoredSnapshots`, `loadWorkspaceSnapshotsForExport`, and `replaceWorkspaceEntriesInStorage` (single-transaction IndexedDB replacement of app entries and `media-blobs`, plus snapshot-and-restore `localStorage` fallback throwing `StorageBatchRollbackError` if rollback fails while keeping PIN/theme keys untouched).
- **v2 Envelope Schema, Validation & Atomic Restore (`src/utils/backupValidation.ts`, `src/components/backup/backupOperations.ts`):**
  - Defined `WORKSPACE_BACKUP_FORMAT` (`"repota-workspace-v2"`), `workspaceBackupEnvelopeSchema`, `isWorkspaceBackupPayload`, `validateWorkspaceBackup`, `createWorkspaceBackupPayload`, and `importWorkspaceBackupAtomically` (supporting both single-transaction `replaceWorkspaceBatch` and sequential key-level rollback, with `IncompleteRollbackError` protection and `allowUnreadableCurrent` for `DataGate` recovery); guarded `classes` lookups with `Object.prototype.hasOwnProperty.call` against prototype-key collisions (`"constructor"`, `"toString"`).
  - Updated single-class `validateBackup` to reject `repota-workspace-v2` envelopes with clear user guidance so single-class consumers (`/combine`, Analytics Compare) stay isolated.
  - Kept `parseIncomingBackupContent` unchanged for single-class callers and added `parseIncomingAnyBackupContent`, `buildEncryptedWorkspaceBackupArtifact` (using existing AES-256-GCM encryption), `assembleWorkspaceExportData` (reloading persisted `ges_v2_workspace_index` after flush and syncing every class's metadata from its assembled `settings` and student count), and `clearIncompleteRollbackStorageFlag`.
- **Workspace Export Scope, Low-RAM Photo Guard & Restore UI (`src/components/backup/WorkspaceExportOptions.tsx`, `src/components/backup/BackupModals.tsx`, `src/components/DataBackup.tsx`):**
  - Added `WorkspaceExportOptions` rendered when `!recoveryOnly && (classes.length > 1 || hasSnapshots)`, letting users choose **"Current Class (.repota)"** (v1) vs **"Entire Workspace (.repota)"** (v2) with **"Include student photos (est. XX MB)"** (displaying `studentPhotosBytes`) checked by default when total media `< 15 MB` and auto-unchecked with an adaptive low-RAM warning at `>= 15 MB` (D17).
  - Added destructive confirmation modal (`"Restore Entire Workspace?"`) in `BackupModals.tsx` summarizing school name, class count/names, total students, level groups, snapshots, and photo-exclusion status.
  - Wired `DataBackup.tsx` for full-workspace export (re-estimating media when class count, student count, active photo count, or scope selection changes), photo-free class reads when photos are excluded (`loadFromStorageWithoutMediaResult`), atomic v2 restore in both normal and `recoveryOnly` modes, and unified export/rollback helpers.
- **Tests & Docs (`src/test/workspaceBackup.test.ts`, `src/test/DataBackupWorkspace.test.tsx`, `e2e/repota-core.spec.ts`, `docs/analytics-events.md`, `docs/MASTER-PLAN.md`):**
  - Added unit, UI integration (strict `had_warnings: false`, D17 alert copy adaptation, flushed `workspaceIndex` sync, prototype-key rejection), and real-browser Playwright E2E coverage (`test 7` in `e2e/repota-core.spec.ts`).

## Why

To let school administrators and teachers back up and restore an entire multi-class workspace (classes, settings, `LevelGroup`s, optional term snapshots, and optional photos) in one encrypted `.repota` v2 file without risking low-RAM mobile crashes, stale metadata, or partial-write corruption.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm audit --omit=dev`: passed (0 vulnerabilities).
- `npm run build`: passed (`vite build` + PWA `dist/sw.js`; verified `posthog-` is excluded from `dist/sw.js`).
- `npm test -- --run --maxWorkers=2`: all 84 test files and 743 tests passed (including 6 tests in `src/test/workspaceBackup.test.ts`, 6 tests in `src/test/DataBackupWorkspace.test.tsx`, 28 tests in `src/test/DataBackup.test.tsx`, 19 tests in `src/test/MultiClassWorkspace.test.tsx`, 8 tests in `src/test/idbMultiClassStorage.test.ts`, and 4 tests in `src/test/FunnelAndReliabilityAnalytics.test.tsx`).
- `npm run test:e2e`: all 20 Playwright Chromium E2E tests passed (including test 7: full-workspace `.repota` v2 export -> class deletion -> atomic restore -> multi-class verification).

## What Could NOT Be Verified

- Live mobile hardware memory profiling with real `>= 15 MB` multi-class student photo archives (threshold behavior is verified in Vitest with mocked storage sizes).

## Summary for Reviewer

Batch 2C adds full-workspace `.repota` v2 (`repota-workspace-v2`) encrypted backup and atomic restore while keeping single-class v1 backups and existing callers untouched.
`src/utils/idbStorage.ts` adds streaming `estimateWorkspaceMediaBytes`, snapshot export hooks (`ges_v2_snapshot_index` / `ges_v2_snapshot:*`), and single-transaction `replaceWorkspaceEntriesInStorage` (with `localStorage` rollback protection).
`src/utils/backupValidation.ts` and `src/components/backup/backupOperations.ts` validate `repota-workspace-v2` envelopes strictly via Zod (with own-property class lookup guards), refresh `workspaceIndex` metadata on export (`assembleWorkspaceExportData`), and execute atomic restores via `importWorkspaceBackupAtomically`.
`DataBackup.tsx`, `WorkspaceExportOptions.tsx`, and `BackupModals.tsx` expose **"Current Class (.repota)"** vs **"Entire Workspace (.repota)"**, enforce the `>= 15 MB` Low-RAM Photo Guard (D17) with adaptive warning copy, and support both normal and `DataGate` `recoveryOnly` restores.
`npm run lint`, `npx tsc -b`, `npm audit --omit=dev`, `npm run build` (including SW PostHog exclusion), 84 Vitest files (743 tests), and all 20 Playwright E2E tests pass on `feat/batch-2c-workspace-backup`.

# Batch 2A Report — Namespaced IndexedDB & Scoped `media-blobs` GC

## What Changed

- **Multi-Class Workspace Types (`src/types/index.ts`):**
  - Added `ClassWorkspaceMeta`, `LevelGroup`, and `WorkspaceIndex` interfaces with signal-only JSDoc documenting `"default"` legacy-key binding, safe class ID constraints, single-level & at-most-one-`LevelGroup`-per-class invariants, and additive `app-data` index storage (`ges_v2_workspace_index`).
- **Strict Workspace Zod Schemas (`src/schemas/workspaceSchema.ts`):**
  - Added `DEFAULT_CLASS_ID`, `WORKSPACE_ID_REGEX` (`/^[a-zA-Z0-9_-]{1,80}$/` — excludes `:`), `workspaceIdSchema` (strict untrimmed machine-ID validation matching `isValidWorkspaceClassId`), `classWorkspaceMetaSchema`, `levelGroupSchema`, `workspaceIndexSchema`, `isValidWorkspaceClassId`, `parseWorkspaceIndex`, and `createDefaultWorkspaceIndex`.
  - Enforced `.strict()` unknown-key rejection plus `.superRefine()` cross-field checks (unique class IDs, unique level-group IDs, `activeClassId` membership, non-dangling `LevelGroup.classIds`, `SchoolLevel` homogeneity per `LevelGroup`, and at most one `LevelGroup` per class).
- **Namespaced IndexedDB, Scoped `media-blobs` GC & Read-Only Loaders (`src/utils/idbStorage.ts`):**
  - Extended `IDB_KEYS` additively with `WORKSPACE_INDEX` (`"ges_v2_workspace_index"`) and exported `IDB_KEY_PREFIXES` (`CLASS_STUDENTS`, `CLASS_SETTINGS`), `getClassStudentsKey`, `getClassSettingsKey`, `getStudentPhotoBlobPrefix`, and `getSettingsMediaBlobPrefix`, keeping `"default"` bound to `ges_v1_students` / `ges_v1_settings` and legacy `student-photo:` / `settings-media:` prefixes.
  - Replaced hardcoded single-class checks in `clearBlobCacheForKeys`, `prepareEntryForIdb`, `writeEntriesToIdb`, `evictUnreferencedBlobCacheKeys`, `hydrateValueFromMediaStore`, and `deleteFromStorage` with `resolveMediaStorageTarget` so GC, cache eviction, and deletions stay strictly isolated per class (legacy `"default"` ownership rejects keys containing a second `:`, and foreign `idb-blob://` refs are stripped).
  - Added `deleteClassStorage(classId)` for atomic per-class removal across `app-data` and scoped `media-blobs`, updated `clearAllStorage()` to broadcast cleared `app-data` keys, and included `IDB_KEYS.WORKSPACE_INDEX` in `migrateFromLocalStorage()` so deleting `"default"` cannot resurrect stale `localStorage` data.
  - Added `loadFromStorageWithoutMediaResult`, `loadClassesDataReadOnly` (issuing all `app-data` `get` requests synchronously inside a single `readonly` transaction for Safari/WebKit safety), and `loadClassDataReadOnly`, reading solely from `["app-data"]` without touching `media-blobs` or `blobMemoryCache` and stripping `pictureUrl` / settings media fields.
- **Multi-Class `localStorage` Accounting & Locked Decision D8 Advisories (`src/utils/storageMonitor.ts`):**
  - Updated `getStorageStats()` to aggregate `ges_v1_*` and `ges_v2_*` (`ges_v2_class_students:*`, `ges_v2_class_settings:*`, `ges_v2_workspace_index`) payloads safely.
  - Added `isMultiClassLocalStorageWarning` and `getMultiClassCreationAdvisory` enforcing D8: `blocked: false` (no artificial hard cap on healthy IndexedDB), reusing `70%` / `90%` quota checks (`getAsyncStorageWarningLevel`), and issuing a soft warning when adding a 2nd+ class in `localStorage` / Private Mode fallback.
- **Unit Tests & Tracker (`src/test/workspaceSchema.test.ts`, `src/test/idbMultiClassStorage.test.ts`, `src/test/DataProtectionAndStorageMonitor.test.ts`, `docs/MASTER-PLAN.md`):**
  - Added 6 schema tests (including untrimmed ID rejection and single-group-per-class checks), 8 multi-class IDB / `media-blobs` / Safari-batched read-only loader / `WORKSPACE_INDEX` migration tests (including `localStorage` fallback), and 2 multi-class storage monitor / D8 advisory tests.
  - Checked off all 5 Batch 2A tasks in `docs/MASTER-PLAN.md`.

## Why

Batch 2A lays the storage foundation for Repota v2.2's Multi-Class Workspace without modifying `repota-storage` schema version 2 or breaking single-class `ges_v1_*` backups. Scoping `media-blobs` prefixes and GC per class prevents Critical Pitfall #1 (clearing or saving Class B wiping Class A's photos or crests), synchronous read-only batching prevents Safari IDB `TransactionInactiveError`, and checking `WORKSPACE_INDEX` on migration prevents deleted `"default"` classes from resurrecting stale `localStorage` records.

## What Was Verified

- `npm run lint` — passed (0 errors).
- `npx tsc -b` — passed (0 errors).
- `npm test -- --run --maxWorkers=1` — passed (**80 test files passed (80), 710 tests passed (710)**).
- `npm run build` — passed (2730 modules transformed; Vite production bundle + 67-entry PWA precache built cleanly).

## What Could NOT Be Verified

- Live browser multi-class `ges_v2_*` IndexedDB flows (no multi-class UI exists until Batch 2B), Safari Private Mode `localStorage` multi-class warnings, and Playwright E2E regression tests on the Vercel Preview deployment (manual Vercel Preview checks covered single-class `ges_v1_*` parity).

## Summary for Reviewer

1. Added `ClassWorkspaceMeta`, `LevelGroup`, and `WorkspaceIndex` types (`src/types/index.ts`) and strict Zod v4 schemas (`src/schemas/workspaceSchema.ts`, enforcing at most one `LevelGroup` per class and untrimmed machine IDs).
2. Preserved `ges_v1_students` / `ges_v1_settings` for `"default"` and namespaced secondary classes under `ges_v2_class_students:<classId>` and `ges_v2_class_settings:<classId>`.
3. Scoped `media-blobs` keys (`student-photo:<classId>:`, `settings-media:<classId>:`), GC, cache eviction, and `deleteClassStorage` strictly per class so sibling and legacy classes stay isolated.
4. Added `loadFromStorageWithoutMediaResult`, `loadClassesDataReadOnly` (with Safari-safe synchronous IDB request kickoff), and `loadClassDataReadOnly` without hydrating `media-blobs`.
5. Guarded `migrateFromLocalStorage` with `IDB_KEYS.WORKSPACE_INDEX` so deleting `"default"` never resurrects stale `localStorage` data.
6. Extended `storageMonitor.ts` to aggregate `ges_v2_*` keys and emit D8 soft advisories (`70%/90%` quota + `localStorage` 2nd-class warning) with no hard cap on healthy IndexedDB.
7. Added 16 new unit tests across `workspaceSchema.test.ts`, `idbMultiClassStorage.test.ts`, and `DataProtectionAndStorageMonitor.test.ts`.
8. Verified `npm run lint`, `npx tsc -b`, `npm test -- --run --maxWorkers=1` (80 files, 710 tests), and `npm run build` all pass after final code edits.

# Architecture (Repota v2.3.0)

Repota is a browser-only, offline-first Progressive Web App for generating GES-aligned report cards. All authoritative school, student, score, and media data stay on the user's device with zero school-data backend.

## 1. Runtime & Provider Hierarchy

- **Entry (`src/main.tsx`)**: Registers the chunk-preload failure recovery handler, schedules optional host-gated PostHog initialization outside critical render (`requestIdleCallback` / `setTimeout`), and mounts `App`.
- **Root & Lock Guard (`src/App.tsx`)**: `SchoolProvider` wraps `AppContent` (idle auto-lock, hidden-tab grace lock, `PRINT_STARTED_EVENT` / `beforeprint` lock suppression, and `STORAGE_QUOTA_EXCEEDED_EVENT` toast) and renders `RouterProvider`.
- **Route Hierarchy (`src/router.tsx`)**:
  - `rootRoute`: Top-level `Suspense` (`PageLoader`).
  - `shellRoute` (`DataGate` → `AppShell`): Wraps `/` (`Dashboard`), `/analytics` (`Analytics`), `/combine` (`CombineClasses`), and `settingsFormRoute`.
  - `settingsFormRoute` (`SettingsFormLayout` → `SettingsFormProvider`): Isolates form draft state and debounced auto-save to `/sba` (`SbaPage`) and `/settings/*` (`SettingsHub`, `/settings/school`, `/settings/academic`, `/settings/templates`, `/settings/security`). `SettingsFormProvider` is keyed by `activeClassId` with pre-switch draft flushers (`registerBeforeClassSwitchFlush`) and unmount class-ID guards to prevent cross-class draft bleed.
  - `/print` (`PrintPreview`) and `/print-broadsheet` (`BroadsheetPrintPreview`): Mounted directly under `rootRoute` inside `DataGate` and intentionally **outside** `AppShell`; `/print` pins via `?classId=<id>` so multi-tab class switches never flip an open print preview mid-session.
  - **Mount Invariant**: `DataGate` always wraps `SettingsFormProvider` because `SettingsFormProvider` snapshots `SchoolContext.settings` on initial mount; `DataGate` blocks rendering until startup hydration finishes and shows recovery controls on `loadError`, `workspaceIndex` corruption, or `isRollbackIncomplete`.

## 2. State Management & Persistence

- **Granular Context Slices (`src/context/SchoolContext.tsx`, `src/hooks/useSchoolData.ts`)**: Exposes `useSchoolStudents`, `useSchoolSettings`, `useSchoolActions`, `useSchoolLifecycle`, and `useSchoolWorkspace` / `useOptionalSchoolWorkspace` (alongside `useSchoolData()`) so leaf components avoid unnecessary re-renders. Workspace CRUD (`switchClass`, `createClass`, `renameClass`, `deleteClass`, `applySettingsToClasses`, `saveLevelGroup`, `deleteLevelGroup`, `importClassBackup`, `loadMultiClassDemo`, `clearAllDemoData`) is serialized behind `isSwitchingClassRef`.
- **IndexedDB Storage (`src/utils/idbStorage.ts`)**: Uses `repota-storage` (`v2`) with two object stores:
  - `app-data`: Legacy `ges_v1_students` and `ges_v1_settings` (bound to `"default"`), plus additive `ges_v2_workspace_index`, `ges_v2_class_students:<classId>`, `ges_v2_class_settings:<classId>`, and snapshot keys (`ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`).
  - `media-blobs`: Out-of-band photo/crest binaries addressed by `idb-blob://` URIs with class-scoped prefixes (`student-photo:<classId>:`, `settings-media:<classId>:`), scoped GC cleanup, streaming `estimateWorkspaceMediaBytes`, photo-free read-only loaders (`loadClassesDataReadOnly`, `loadFromStorageWithoutMediaResult`), and cross-tab `BroadcastChannel` cache invalidation.
  - Migrated devices set `repota_idb_migrated = "v2"` and refuse silent `localStorage` fallback during transient IndexedDB failures so existing data is never overwritten.
- **Encrypted Backups & Security (`src/utils/backupValidation.ts`, `src/utils/fileEncryption.ts`, `src/utils/pinSecurity.ts`)**:
  - Supports plain JSON backups, single-class `.repota` v1 backups (with `sourceClassId` smart re-import matching), and full-workspace `repota-workspace-v2` AES-GCM archives validated via Zod schemas (`src/schemas/`) with Low-RAM photo guard (`>= 15 MB`).
  - Imports call `waitForMigration()` and `suspendPersistence()`, execute atomically (`importBackupAtomically` / `importWorkspaceBackupAtomically` + `replaceWorkspaceEntriesInStorage`) with rollback guards (`IncompleteRollbackError` → `markIncompleteRollback()`), and flush buffered settings edits before export.
  - Access control uses salted PBKDF2 PIN hashing (`app_pin_hash`), exponential recovery lockouts, and optional WebAuthn biometrics (`src/utils/biometricAuth.ts`).

## 3. Domain Grading & SBA Engine

- **Grading & Ranking (`src/utils/gradeCalculator.ts`, `src/utils/studentValidation.ts`)**: Computes level-specific scales (`KG`, `PRIMARY`, `JHS`, `SHS`), JHS/SHS core + elective aggregates, pending exclusions (`isStudentPending`), and class positions.
- **Weighted Exam Units, SBA Reconciliation & Collect & Merge (`src/utils/scoreConversion.ts`, `src/utils/sbaReconciliation.ts`, `src/utils/csvImport.ts`, `src/utils/zipBuilder.ts`)**: `SavedSubject.examScore` is persisted weighted (`0..SchoolSettings.examScoreMax`) and converted via `convertExamRawToWeighted` / `formatExamWeightedAsRaw` for UI entry, single-subject CSVs, Subject Score Pack `.zip` templates (`Student Ref` / `Admission No` + UTF-8 BOM), and simultaneous 2–15 CSV multi-subject merges (`src/utils/csv/multiSubjectMerge.ts`) with D20 SBA/homonym guardrails.
- **Level Groups, Combined Ranking & Cross-Term Compare (`src/utils/classLevelNormalizer.ts`, `src/utils/levelRanking.ts`, `src/utils/termComparison.ts`)**: Computes combined rankings, Stream Comparison analytics, and lazy photo-free report-card level ranks (`enrichStudentsWithLevelRanking`) across `.repota` backups or native `LevelGroup`s (`rankingScope`: `"class"` | `"level"` | `"both"`), stripping runtime derived fields via `stripDerivedStudentFields` (`src/utils/studentSanitizer.ts`) before persistence or backup export.

## 4. Report Templates & Print/PDF Pipeline

- **Templates (`src/templates/registry.ts`, `src/templates/`)**: Renders 7 A4 templates (`original`, `classic`, `modern`, `minimal`, `executive`, `heritage`, `scholar`) with Color / monochrome `B&W` modes, custom brand colors, and inline `formatReportPosition` / `formatReportClassSize` / `formatReportSubjectPosition` helpers (`src/utils/privateSchoolFees.ts`) synced to `rankingScope` without adding vertical rows.
- **Print & PDF Export (`src/pages/PrintPreview.tsx`, `src/pages/BroadsheetPrintPreview.tsx`, `src/utils/broadsheetData.ts`, `src/utils/broadsheetSession.ts`, `src/utils/pdfPrint.ts`, `src/utils/printHandler.ts`)**: Uses native `window.print()` alongside multi-page `html2canvas-pro` + `jsPDF` A4 Portrait report-card export and A4 Landscape Master Broadsheet export (`generateLandscapeBroadsheetPdfFile`, desktop direct download vs. mobile OS Share Sheet).

## 5. Offline PWA, Telemetry & Security Headers

- **PWA & Chunking (`vite.config.ts`)**: `vite-plugin-pwa` generates `dist/sw.js` precaching core app-shell assets, self-hosted Inter font, emblems, and icons while excluding `posthog-*` chunks, social `og-image.png`, and store screenshots; heavy optional dependencies (`recharts`, `recharts-vendor`, `d3`, `jspdf`, `html2canvas-pro`) are code-split into separate chunks.
- **Zero-PII Telemetry & CSP (`src/utils/analytics.ts`, `src/utils/analyticsEnv.ts`, `src/utils/reportAnalytics.ts`, `vercel.json`)**: Analytics run strictly through `captureEvent` with production host gating (`repota.app`, `www.repota.app`, `repota.vercel.app`), masked PostHog replay (`blockSelector: "img"`, `maskAllInputs: true`), SHA-256 deduplicated print metrics, and HTTP security + Content-Security-Policy headers enforced via `vercel.json`.

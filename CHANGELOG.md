# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.4.1] - 2026-12-20

### Added

- **Elite Remarks Engine & 16-Region Ghana Banks (#92)**: Added all 16 official Ghanaian regions (`src/constants/ghanaRegions.ts`) with additive `SchoolSettings.region` and optional per-student `StudentRecord.headmasterRemark` override rendered across all 7 A4 templates via `resolveReportHeadmasterRemark`; upgraded teacher remarks to 5 performance tiers with hybrid attendance nuance and 3-tier `compactSubjectName` insights, plus dedicated `MOCK_REMARK_BANK` and `FINAL_EXAM_REMARKS`; introduced `RemarkBankPicker` (with `ignoreAttendanceFilter` so `Punctuality` stays visible when attendance is unset), `AutoRemarksModal` with smart batch modes & guarded **Undo** toast in `SchoolContext.tsx`, `headmasterRemark` reset in `termRollover.ts`, and `e2e/remarks-engine.spec.ts`
- **Deep 50+ Curated Banks & 7-Stage Compositional Remarks Engine (#93)**: Expanded static curated banks via `src/constants/remarksExpansion.ts` (merged cleanly into `src/constants/remarks.ts`) to `>= 50` unique teacher remarks per level × tier, `>= 50` unique Headteacher remarks per tier (`GENERAL` & `PROMOTIONAL`), `>= 70` positive/constructive conduct traits per level (`STANDARD` & `ISLAMIC`), and `>= 200` unique interests (4+ KG-safe regional entries per all 16 Ghana regions) alongside `STAGE_REMARKS` (`LOWER_PRIMARY`, `UPPER_PRIMARY`); added pure zero-dependency synthesizer `src/utils/remarkComposer.ts` resolving 7 developmental stages (`KG`, `LOWER_PRIMARY`, `UPPER_PRIMARY`, `JHS_LOWER`, `JHS_FINAL`, `SHS_LOWER`, `SHS_FINAL`) via `parseClassLevelHint`, synthesizing single-A4-safe teacher/Headteacher remarks, and detecting normalized SBA-vs-Exam divergence (`analyzeSbaExamDivergence` / `extractSbaExamSignal`, disabled in `MOCK` mode)
- **Two-Tier Cross-Class/Term Anti-Repeat & Collision-Free Headteacher Print (#93, #94)**: Extended `src/utils/remarksBatch.ts` and `SchoolContext.tsx` (`autoGenerateRemarks`) with photo-free sibling-class (`loadClassesDataReadOnly`) and prior-term (`TermSnapshot`) exclusions for both `teacherRemark` and `conduct` (allowing `interest` to recur naturally across terms), using two-tier `secondaryExclude` priority (`pickWithTwoTierExclude`) so 3+ sibling streams never break class-local uniqueness and every sibling stream keeps regional interest flavor; added deterministic `assignClassHeadmasterRemarks` in `src/utils/remarkGenerator.ts` applied in-memory in `PrintPreview.tsx` so all 7 templates print collision-free Headteacher remarks without mutating storage

### Fixed

- **Headteacher Remark Tier Leaks (#92)**: Fixed `HEADMASTER_BANK.GENERAL.POOR` SHS-Excellent phrasing leaks and promotion-status mismatch leaks
- **SBA-vs-Exam Signal Priority & UI/Print Wiring (#94)**: Prioritized strong SBA-vs-Exam divergence (`>= 20%` normalized gap) ahead of Subject Insights within the `175`-character single-A4 cap while keeping moderate gaps (`15–19%`) as fallback; wired `classScoreMax`/`examScoreMax` into single-student `DetailsTab` `Smart Generate` / `Auto-fill Empty`, excluded classmates' custom `headmasterRemark`s (and passed `academicYear`) on Headteacher **Suggest**, and added `headmasterRemark` to `PrintPreview.tsx`'s PDF `contentKey`

### Compatibility

- 100% backward-compatible with `v2.4.0`, `v2.3.0`, `v2.2.0`, `v2.1.0`, `v2.0.0`, and `v1.0.0` storage (`ges_v1_students`, `ges_v1_settings`, `ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and `.repota` v1/v2 encrypted archives; `SchoolSettings.region` and `StudentRecord.headmasterRemark` are additive optional fields with zero IndexedDB schema version bump

## [2.4.0] - 2026-12-15

### Added

- **Photo-Free Term History & Snapshot Manager (Batch 4A, #88)**: Additive `TermSnapshotMeta` / `TermSnapshotPayload` storage (`ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`) in `src/utils/termSnapshots.ts` with strict Zod validation and fail-closed corrupted-index handling; strips `pictureUrl`, school crests, signatures, `classScoreComponents`, and derived ranking fields for compact snapshots with zero `media-blobs` collisions; `TermHistoryPanel` in `/settings/security` and Analytics `Compare` (save current term with demo-only block, direct app-sealed & password-locked `.repota` import into history, All / This Class filter, inline rename, delete, and D8 soft storage advisories at `>24` snapshots or `70%/90%` quota); `"Save to Term History"` single-class import mode in `DataBackup`; full-workspace `.repota` v2 backup export & atomic snapshot replacement on restore; and Multi-Class Demo preset seeding a matching previous-term snapshot for `JHS 1A` with single-click demo cleanup
- **End-of-Term Rollover Wizard (Batch 4B, #89)**: 3-step `TermRolloverModal` (`Archive` → `Advance` → `Reset` + Undo completion view) wired into Dashboard `Class Tools` and `ClassSwitcher` via pure `src/utils/termRollover.ts` and atomic `rolloverTerms` / `undoTermRollover` workspace actions; supports **Next Term** (Termly & Semester progression for the active class or multi-class same-year checklist per `D14`, excluding mismatched `examType` / demo-only / empty classes) and **Promote Class** (Ghanaian class-name progression hints + optional `"Repeated"` / `"Withdrawn"` filtering); preserves `student.id`, demographics, `admissionNumber`, `guardianPhone`, `pictureUrl`, crests, signatures, and SBA component structures while resetting term scores, attendance, remarks, `promotionStatus`, and `feeStatus`; includes checked-by-default `"Carry forward unpaid fee arrears balances"` for `PRIVATE` schools (`D18`), optional Class/Workspace `.repota` downloads, and compacted `TermHistoryPanel` UX (4-item preview, year/search filters, `"Rollover"` badge) with updated `SecurityBackupSection` layout
- **Multi-Term Trajectory Analytics — 3+ Terms / Mocks (Batch 4C, #90)**: Pure multi-term trajectory engine (`src/utils/termTrajectory.ts` + `src/utils/termComparisonPrimitives.ts`, re-exported via `src/utils/termComparison.ts`) supporting 2–6 saved `TermSnapshot`s plus the active term (`MAX_TRAJECTORY_CHECKPOINTS = 7`) across chronological Terms, Semesters, Mocks, and Same-Term Year-over-Year series in both **Class / YoY Aggregate** and **Longitudinal Cohort** modes (`manual` → `id` → `admissionNumber` → `name + gender` → reversed token match with DOB tie-breaking); upgraded `AnalyticsCompareTab` with `Head-to-Head (2 Terms)` / `Multi-Term Trends (3+ Terms)` switcher, Recharts Class Average, Pass Rate, reversed-axis Mean Aggregate, and toggleable Subject Trend charts emitting `null` gaps (never `0`s) for absent/ungraded checkpoints, clickable Student Trajectory modal drill-down (`StudentTrajectoryDetailCard`), cross-checkpoint manual pairing, unavailable-snapshot recovery banner, and formula-escaped Multi-Term CSV export
- **Report Card Template Page Frames & Primary OWOP Default (#87, #86)**: Added `TemplatePageFrame` (`>= 5mm` printer-safe A4 frames and open-sided edge accents adapting to custom `primaryColor` + `accentColor` and monochrome `B&W` mode across `Original`, `Classic`, `Executive`, `Modern`, and `Scholar`, leaving `Heritage` and borderless `Minimal` unchanged, #87); added `"Our World Our People"` to `DEFAULT_SUBJECTS.PRIMARY` with `"OWOP"` broadsheet abbreviation and CSV/stream alias normalization (#86)

### Changed & Hardened

- **Seamless Settings Class Name Auto-Sync (#85)**: Removed the extra `"Update Class Name Everywhere?"` confirmation modal in `SettingsFormContext`, deferring `className` commits out of mid-typing debounces while auto-syncing students on blur, `Enter`, sub-route navigation, and level changes with a guarded **Undo** toast

### Compatibility

- 100% backward-compatible with `v2.3.0`, `v2.2.0`, `v2.1.0`, `v2.0.0`, and `v1.0.0` storage (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and `.repota` v1/v2 encrypted archives; `TermSnapshot` storage (`ges_v2_snapshot_index`, `ges_v2_snapshot:<id>`) is additive inside `app-data` with zero IndexedDB schema version bump and strips all media blobs and SBA task breakdowns

## [2.3.0] - 2026-12-06

### Added

- **Native Level Groups & Combined Analytics Scope Switcher (Batch 3A, #81)**: `LevelGroupModal` with smart Ghana class-name hints (`parseClassLevelHint`), manual class toggles, custom group labels, Section 3 compatibility guardrails (`schoolLevel` / `examType` hard blocks and term/year/weight `"Proceed anyway"` confirmations), and automatic exclusion of `demo-` students from mixed `LevelGroup` rankings; **Scope Switcher** (`This Class` vs `Level Group`) and **Stream Comparison** view in `Analytics.tsx`; one-click **"Export Combined CSV"** & **"Print Combined Broadsheet"** shortcuts in Dashboard & `ClassSwitcher`; and one-click **"Try Multi-Class Demo (JHS 1A–C)"** preset with single **"Clear all demo data"** cleanup
- **Optional Level Ranking on Printed Report Cards (Batch 3B, #82)**: Additive `rankingScope` (`"class"` | `"level"` | `"both"`, default `"class"`) and `useLevelSubjectPosition` settings with runtime-derived `levelPosition`, `levelSize`, `levelGroupName`, and `levelSubjectPosition` fields stripped by `stripDerivedStudentFields`; auto-synced `formatReportPosition`, `formatReportClassSize`, and single-ordinal `formatReportSubjectPosition` rendered inline across all 7 A4 templates without breaking single-A4 fit; lazy photo-free level enrichment in `PrintPreview` (`enrichStudentsWithLevelRanking`, scoped strictly to one class at a time per `D12`) with live `Class` | `Level` | `Both` controls, D3 soft-mismatch confirmation banner, and wrapped mobile toolbar; plus rank-scope controls in `LevelGroupModal` and `/settings/templates`
- **Multi-Subject Teacher Sheet Merger — "Collect & Merge" (Batch 3C, #83)**: Zero-dependency pure-TS STORE-mode ZIP builder (`src/utils/zipBuilder.ts`) & **Export Subject Score Pack** (`.zip` + individual CSVs, UTF-8 BOM `\uFEFF` for Windows Excel Ghanaian characters, optional `Student Ref` & `Admission No` columns, empty-roster export guard); simultaneous 2–15 CSV merge in `ScoreImportModal` (`MultiSubjectMergePanel`, `ScorePackExportCard`, `MultiSubjectFileCard`) with filename/GES-alias/SBA-header detection, strict wrong-class `Student Ref` isolation, `resolveScoreIdentityColumns` renamed-header resilience, D20 guardrails against silently creating SBA tasks or flattening SBA component breakdowns, unmatched-row guardrail isolation, intra-file duplicate & `.zip`/`.xlsx` warnings, and single atomic `batchUpdateStudents` commit

### Compatibility

- 100% backward-compatible with `v2.2.0`, `v2.1.0`, `v2.0.0`, and `v1.0.0` storage (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and `.repota` v1/v2 encrypted archives; all `v2.3.0` ranking settings are additive and runtime level-ranking fields are stripped before persistence or backup export

## [2.2.0] - 2026-12-04

### Added

- **Multi-Class Namespaced Storage & Scoped Media GC (Batch 2A, #75)**: Additive `ges_v2_workspace_index`, `ges_v2_class_students:<classId>`, `ges_v2_class_settings:<classId>`, and class-scoped `media-blobs` prefixes (`student-photo:<classId>:`, `settings-media:<classId>:`) keeping the legacy `"default"` class bound to `ges_v1_*` with zero IndexedDB schema version bump; photo-free read-only loaders (`loadClassesDataReadOnly`, `loadFromStorageWithoutMediaResult`) and soft `localStorage`/quota advisories (`storageMonitor.ts`)
- **Multi-Class Workspace, Class Switcher & Safe Switching (Batch 2B, #77)**: `SchoolWorkspaceContext` (`useSchoolWorkspace`, `useOptionalSchoolWorkspace`) with serialized workspace CRUD (`switchClass`, `createClass`, `renameClass`, `deleteClass`, `applySettingsToClasses`, `importClassBackup`, `clearAllDemoData`), `ClassSwitcher` in desktop sidebar and mobile header strip (`academicYear · term` sublabels), `ManageClassesModal` (Blank/Duplicate creation, inline rename, delete with **"Download backup first"**, **"Clear all demo data"**), opt-in **"Apply school details / branding to other classes..."** pickers on `/settings/school` & `/settings/templates`, cross-tab `BroadcastChannel` workspace sync, SBA mismatch detection on switch/import, and unique `demo-<uuid>` multi-stream datasets
- **Smart Single-Class `.repota` Re-Import & Pinned `/print?classId=` (Batch 2B, #77)**: Two-tier re-import matching (`sourceClassId` → normalized `className + level + academicYear + term`) defaulting to **Update existing class (keeps LevelGroup links)**, **Import as a new class**, or **Replace current class**; `/print?classId=<id>` pinning with `print:hidden` sibling-class banner and PostHog URL sanitization
- **Full-Workspace `.repota` v2 Backup, Low-RAM Photo Guard & Atomic Restore (Batch 2C, #79)**: Additive `repota-workspace-v2` encrypted envelope (Zod-validated with prototype-key guards and Phase 4 snapshot hooks), **"Current Class (.repota)"** vs **"Entire Workspace (.repota)"** export toggle, streaming `estimateWorkspaceMediaBytes` with **"Include student photos (est. XX MB)"** auto-unchecked and adaptive RAM warning at `>= 15 MB` (`D17`), and single-transaction `replaceWorkspaceEntriesInStorage` / `importWorkspaceBackupAtomically` with full rollback & `IncompleteRollbackError` recovery (including `DataGate` `recoveryOnly` mode)

### Changed & Hardened

- Redesigned ultra-slim `AppShell` footer and replaced emoji UI chrome with Lucide icons (#76)
- Re-keyed `SettingsFormProvider` by `activeClassId` with pre-switch flush and unmount class-ID guards to eliminate cross-class draft bleed; hardened `DataGate` corrupted-index recovery and `deleteAllWorkspaceEntries()` orphan cleanup (#77)
- Upgraded GitHub Actions workflows to v7 and `.nvmrc` to Node 24 LTS (#78)

### Compatibility

- 100% backward-compatible with `v2.1.0`, `v2.0.0`, and `v1.0.0` storage (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and single-class `.repota` v1 encrypted archives

## [2.1.0] - 2026-12-02

### Added

- **Combine Parallel Streams (`/combine`)**: Load multiple app-sealed or password-locked `.repota`/JSON backups alongside the active workspace class strictly in-memory with Ghana class-level hints (`parseClassLevelHint`), safe GES subject-alias alignment with undo and manual mapping overrides, hard blocks on incompatible `schoolLevel`/`examType`, explicit confirmation gates for year/term/weight mismatches, two-tier duplicate detection preserving Ghanaian homonyms, competition ranking with optional JHS/SHS CSSPS Aggregate-first tie-breaking, and Summary/Detailed Level Broadsheet CSV export
- **Cross-Term Comparison (`Compare` tab in Analytics)**: Compare the active class in-memory against any prior `.repota`/JSON backup in both **Aggregate / Year-over-Year** and **Longitudinal Cohort** modes, with deterministic student matching (`id` → `admissionNumber` → `name + gender` → unique token-sorted reversed names with DOB homonym protection), manual pairing, opt-in pending-student shared-subject comparison, KPI and subject deltas (negative-is-better GES aggregate delta), Most Improved & At-Risk cohorts, searchable matched-student audit table, and Comparison CSV export
- **Print-Ready A4 Landscape Broadsheet (`/print-broadsheet`)**: Generate single-class (from Dashboard `Class Tools`) and combined-level (from `/combine`) Master Mark Sheets with compact GES subject abbreviations + collision disambiguation, 3 density tiers (6–15 subjects), balanced multi-page pagination with continuation headers, Color & `B&W` ink modes, `Subject Mean` & `Pass Rate (≥50%)` summary rows, Form Master / Examination Officer / Headteacher signature blocks, and direct A4 Landscape `jsPDF` + `html2canvas-pro` export
- **Subject & Level Transition Hygiene**: Automatic student subject reconciliation on School Level changes (preserving shared/aliased core subjects) and opt-in cascade removal when deleting a subject in Settings

### Fixed & Hardened

- Removed named `@page` rules from broadsheet print styling so A4 Landscape printing produces zero leading or trailing blank pages while keeping A4 Portrait `/print` report cards isolated
- Switched desktop **Save PDF** to direct `.pdf` download (avoiding the Windows Share dialog) while preserving mobile **Share / Save PDF** via OS Share Sheet
- Omitted `accept` filters on iOS `<input type="file">` pickers in `/combine` and Analytics `Compare` so encrypted `.repota` backups stay selectable in iOS Files
- Fixed 18–27 student landscape broadsheet pagination clipping, excluded incomplete `TERMLY` subjects from broadsheet Subject Mean & Pass Rate calculations, preserved `/combine` uploaded streams in memory on **Back to Combine Classes**, added `beforeprint` print-lock suppression, and prevented `posthog-js` from injecting external scripts/widgets below the footer

### Compatibility

- 100% backward-compatible with `v2.0.0` and `v1.0.0` local storage (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage` v2 with `idb-blob://`), JSON backups, and encrypted `.repota` archives; all `v2.1.0` Combine, Compare, and Broadsheet features operate strictly in-memory with zero storage-schema changes

## [2.0.0] - 2026-11-29

### Added

- Responsive navigation shell (`AppShell`) with desktop sidebar, mobile liquid-glass dock, and light/dark/system theme switching
- 7 A4 print-grade report templates (`Repota Original`, `Classic GES Plus`, `Modern Dashboard`, `University Minimal`, `Executive Crest`, `Heritage Framed`, `Editorial Scholar`) with Color and toner-saving `B&W` modes plus custom school brand colors
- Multi-task SBA markbook, Quick Gradebook single-screen score entry, and CSV/spreadsheet student & score import/export
- Expanded Analytics suite (`Overview`, `Subjects`, `Demographics`, `AI Insights`) with class pulse narratives and PDF export
- Password-encrypted `.repota` backup/restore with atomic rollback guards and isolated offline media blob storage (`idb-blob://`)
- iOS 27+ standalone PWA multi-page A4 PDF Share Sheet & print fallback with automatic `visibilitychange` watchdog
- Zero-PII, host-gated PostHog analytics and privacy-masked session replay infrastructure
- Docked save & offline status indicator inside mobile top header and desktop sidebar, plus contextual Class Tools subject/SBA sync

### Fixed & Hardened

- Offline-first storage integrity across tabs (`BroadcastChannel` blob cache invalidation, read-only IDB probes, PBKDF2 PIN cooldowns)
- GES core subject & aggregate rules, incomplete/unscored position exclusions, and raw-to-weighted exam rounding parity
- WCAG AA keyboard/screen-reader parity (accessible file uploads, named dialogs, focus traps, `md:` toolbar breakpoints, `dvh` sizing), strict `Content-Security-Policy` headers in `vercel.json`, mobile `<input type="date">` normalization, and `ScoreEntryModal` safe-area & initial-focus polish

### Compatibility

- Automatic zero-data-loss migration from `v1.0.0` local storage (`ges_v1_students`, `ges_v1_settings`), IndexedDB (`repota-storage`), and JSON/`.repota` backups

## [1.0.0] - 2026-02-03

### Added

- Initial public release
- GES-compliant grading system (KG, Primary, JHS, SHS)
- Offline-first PWA architecture with IndexedDB storage
- Professional A4 print-ready report cards
- Bulk student import functionality
- Smart remark generator
- Analytics dashboard with performance insights
- PIN protection with biometric unlock support
- Data backup and restore via JSON
- Support for Government, Private, and Islamic schools
- Cross-platform install prompts (Chrome, iOS Safari)
- Service worker caching for offline functionality

### Security

- No backend - all data stays on device
- Optional PIN protection
- No tracking or telemetry

[Unreleased]: https://github.com/adamtoffic/repota/compare/v2.4.1...HEAD
[2.4.1]: https://github.com/adamtoffic/repota/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/adamtoffic/repota/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/adamtoffic/repota/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/adamtoffic/repota/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/adamtoffic/repota/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/adamtoffic/repota/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/adamtoffic/repota/releases/tag/v1.0.0

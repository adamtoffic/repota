# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/adamtoffic/repota/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/adamtoffic/repota/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/adamtoffic/repota/compare/v1.0.0...v2.0.0
[1.0.0]: https://github.com/adamtoffic/repota/releases/tag/v1.0.0

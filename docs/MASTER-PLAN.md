# Repota Master Implementation Plan & Feature Tracker (v2.1 – v2.5+)

> **Status Legend:** `[ ]` Todo · `[~]` In Progress · `[x]` Done  
> **Canonical Rules:** Always read [AGENTS.md](../AGENTS.md) and [docs/jsdoc-conventions.md](jsdoc-conventions.md) before modifying code.

---

## 1. How to Use This Tracker (Multi-Model / Quota-Safe Protocol)

This document is designed to be **100% self-contained and model-agnostic** so work can continue seamlessly across any model or fresh conversation (Gemini, Claude, or OpenAI) without losing architectural context.

### Handoff Protocol for Every Batch
1. **Start a fresh conversation** and pick **one Batch** at a time (e.g., `Batch 1A`).
2. Have the agent read [AGENTS.md](../AGENTS.md) and this file (`docs/MASTER-PLAN.md`).
3. Mark the active batch's items `[~]` while working, and `[x]` only after verification passes.
4. Before finishing any batch:
   - Run `npm run lint`
   - Run `npx tsc -b`
   - Run `npm test -- --run` (on Windows, pass `--maxWorkers=2` if Vitest worker startup times out)
   - Update [docs/analytics-events.md](analytics-events.md) if any PostHog event was added or changed (strictly zero PII, via `captureEvent` only)
   - Write `docs/reports/<batch-or-task>.md` (with a max 10-line `Summary for reviewer`)
   - Commit with Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`)

### Prompt to Start Any Batch (Fresh Chat — Claude / OpenAI / Gemini)

```text
Read AGENTS.md and docs/MASTER-PLAN.md first.
Implement ONLY Batch <ID> (e.g. Batch 1A) following every invariant, edge-case rule, and acceptance criterion listed for that batch.
Do not start later batches or add new dependencies.
Before finishing:
1. Run `npm run lint`, `npx tsc -b`, and `npm test -- --run` (use `--maxWorkers=2` if Windows worker startup times out).
2. Check off completed tasks for Batch <ID> in docs/MASTER-PLAN.md.
3. Write docs/reports/<batch-slug>.md (with a max 10-line Summary for reviewer).
4. Commit the batch using Conventional Commits.
```

### Prompt to Run /grill-me Before Coding

```text
/grill-me Read AGENTS.md and docs/MASTER-PLAN.md. Walk me through Section 3 (Ghana edge cases), Section 6 (Open Decisions), and any blind spots in Release v2.1–v2.4 one decision at a time with your recommendation. At the end, record our locked decisions in docs/MASTER-PLAN.md.
```

---

## 2. Non-Negotiable Codebase Invariants & Pitfalls

Audit findings from the v2.0.0 codebase that **every** batch must respect:

1. **Persisted Storage Backward Compatibility (`src/utils/idbStorage.ts`, `src/utils/backupValidation.ts`, `src/utils/fileEncryption.ts`)**
   - Never rename or alter `ges_v1_students`, `ges_v1_settings`, IndexedDB database `repota-storage` v2 (`app-data`, `media-blobs`), or `idb-blob://` references.
   - All new multi-class, level-group, and term-snapshot keys must be stored **additively inside `app-data`** — no IndexedDB schema version bump is needed.
   - Single-class `.repota` v1 backups (app-sealed & password-locked AES-256-GCM) must continue to validate and import cleanly.

2. **Critical Pitfall #1 — `media-blobs` Garbage Collection (`src/utils/idbStorage.ts`)**
   - Currently, `prepareEntryForIdb` deletes any key in `media-blobs` starting with `student-photo:` or `settings-media:` that is not referenced by the active `students` array or `settings` object.
   - **Required Guard (Batch 2A):** Namespace media-blob prefixes per class (`student-photo:<classId>:<studentId>` and `settings-media:<classId>:<field>`) and scope cleanup strictly to the class being saved. Legacy `student-photo:` / `settings-media:` keys remain scoped strictly to the legacy `default` class slot so switching classes **never** wipes another class's photos or crests.
   - **Snapshots:** Historical term snapshots must **always strip `pictureUrl`** (and logo/signatures) so snapshots remain compact (~15–30 KB per class per term) and never collide with `media-blobs`.

3. **Critical Pitfall #2 — `SettingsFormProvider` Draft Bleed (`src/router.tsx`, `src/context/SettingsFormContext.tsx`)**
   - `SettingsFormProvider` snapshots `SchoolContext.settings` on mount inside `DataGate` and persists debounced edits back to `SchoolContext`.
   - **Required Guard (Batch 2B):** Switching the active class must flush pending writes first and re-key `SettingsFormProvider` (`key={activeClassId}`) so unsaved form drafts from Class A can never overwrite Class B.

4. **Critical Pitfall #3 — Single-A4 Print Pagination (`src/templates/registry.ts`, `src/utils/privateSchoolFees.ts`)**
   - All 7 report templates (`original_v1`, `classic_v1`, `modern_v1`, `minimal_v1`, `executive_v1`, `heritage_v1`, `scholar_v1`) enforce `print:h-[296.5mm] print:overflow-hidden`.
   - **Required Guard (Batch 3B):** Render combined level rank **inline** inside the existing Position slot using a shared formatter (e.g., `formatReportPosition`), never by adding extra vertical rows that could push a card onto page 2.

5. **Critical Pitfall #4 — Weighted Exam Scores & Derived Fields (`src/types/index.ts`, `src/utils/studentSanitizer.ts`)**
   - `SavedSubject.examScore` is persisted **weighted** (`0..SchoolSettings.examScoreMax`), not raw `0–100`. Always use `convertExamRawToWeighted` / `formatExamWeightedAsRaw` for UI/CSV boundaries.
   - Any new runtime-derived ranking fields (`levelPosition`, `levelSize`, `levelGroupName`, `levelSubjectPosition`) must be stripped by `stripDerivedStudentFields` in `src/utils/studentSanitizer.ts` before persistence or backup.

6. **Zero PII & Zero Unnecessary Dependencies**
   - Never send student names, scores, photos, phone numbers, or school names to PostHog or console logs; never place `data-record="true"` on containers rendering student/school data.
   - Reuse existing dependencies (`recharts`, `jspdf`, `html2canvas-pro`, `zod`, `idb`, `lucide-react`) — do not add new packages unless explicitly approved for a batch.

### Collaboration Model & SBA Import Guarantees

- **Hub-and-Spoke Offline Flow (No Two-Way Merge):**
  - *Tier 1 (`Subject Teachers → Form Master`):* Form Master exports per-subject CSV templates (`Batch 3C`), collects returned CSVs via WhatsApp, and merges them cleanly in one batch.
  - *Tier 2 (`Form Masters → Exam Officer`):* Each Form Master owns their class's `.repota` file and sends it upward to the Exam Officer's Multi-Class Workspace (supporting re-import updates over existing workspace classes without duplicating streams or breaking `LevelGroup` links).
  - Never attempt automatic two-way merging across two concurrently edited copies of the same class.
- **SBA Import Integrity Rules:**
  - `.repota` imports preserve `classScoreComponents`, `componentLibrary`, `subjectComponentMap`, `examRawScore`, and `savedDirectClassScore` losslessly; run `detectStudentComponentMismatches` on class import/switch so any stale SBA config surfaces the sync prompt.
  - Subject Score Packs (`Batch 3C`) include an optional `Student Ref` / `Admission No` column (staying backward-compatible with `Name`-only CSVs), never silently auto-create new SBA tasks from renamed Excel headers, and warn explicitly before flattening active SBA component breakdowns with a direct `Class Score`.
  - `/combine` (`Batch 1A`, `3A`) operates strictly on weighted `classScore`, `examScore`, and `totalScore` (never requiring identical SBA subtask breakdowns across streams); `TermSnapshot` (`Batch 4A`) strips `classScoreComponents` to stay compact.

---

## 3. Ghana Edge-Case Matrix (Combining Classes / Streams)

Ghanaian schools label identical year levels inconsistently (e.g., `JHS1 A`, `JHS 1A`, `Basic 7A`, `BS 7 A`, `BS7A`, `B7A`, `B.S. 7 Gold`, `Form 1A`). The combining engine must handle every corner case predictably:

| Edge Case | Required Handling Rule |
| :--- | :--- |
| **Ghana Class-Name Aliases** (`JHS 1A`, `JHS1 A`, `BS 7`, `Basic 7A`, `B7`, `B.S. 7`, `Form 1`, `P1–P6`, `Class 1–6`, `Stage 1–6`, `KG 1–2`, `Nursery`, `SHS 1 Science A`) | **Never auto-lock grouping by string matching.** Use **explicit user selection / `LevelGroup` membership** as the source of truth, gated by `settings.level`. Provide a pure helper `parseClassLevelHint(className, schoolLevel)` *only* to suggest smart default groupings and labels (e.g., mapping `BS 7`, `Basic 7`, `JHS 1`, `Form 1` → canonical hint `JHS_1`), while letting the user rename the group (e.g., `"Basic 7"` or `"JHS 1"`) and include/exclude any class manually. |
| **Incompatible `schoolLevel`** (e.g., `PRIMARY` + `JHS`) | **Hard block** with clear explanation — grading scales (`1–5` vs `1–9`) and GES aggregate rules are incompatible. |
| **Mixed `examType`** (`TERMLY` + `MOCK`) | **Hard block** — `MOCK` uses `0/100` exam-only weighting and different pending/export rules. |
| **Different Grading Weights** (e.g., `30/70` vs `40/60`) | **Prominent warning banner + explicit `"Proceed anyway"` confirmation checkbox** — final subject totals are still on `0–100`, so combined ranking works once the teacher confirms. |
| **Different `academicYear` or `term`** (e.g., `Term 1` vs `Term 2`) | **Prominent warning banner + explicit `"Proceed anyway"` confirmation checkbox** stating which stream differs (prevents accidental cross-term mixing while keeping deadline-day exports unblocked). |
| **Subject Name Variants** (`"Maths"` vs `"Mathematics"`, `"R.M.E."` vs `"RME"`, `"Eng Lang"` vs `"English Language"`) | **Auto-merge safe formatting & known GES aliases** (case/punctuation like `R.M.E.`/`RME`, `Maths`/`Mathematics`, `English`/`English Language`, `Science`/`Integrated Science`, `Social`/`Social Studies`) non-destructively inside a visible **Subject Alignment preview** where the user can undo or manually map any remaining unmatched subjects. |
| **Different Subject Counts Across Streams** (e.g., 1A takes 9 subjects, 1B takes 10) | Evaluate `isStudentPending` against **each student's own source class `defaultSubjects`**, then rank across the combined pool by `averageScore` using competition tie-breaking (`1st`, `1st`, `3rd`). |
| **Duplicate Students / Duplicate File Drops** | **Two-tier detection:** (1) Exact file/UUID duplicates are flagged with **pre-selected exclusion** of the less-complete copy; (2) `Name + Gender`-only matches across different streams flag as *"Possible duplicate — keep both or remove one?"* and **default to keeping both** so Ghanaian homonyms are never silently dropped. |
| **Combined Ranking Criterion** (JHS/SHS & Mocks) | **Default to descending `averageScore`** (consistent with Repota's `assignPositions` and fair across differing subject counts), with an optional **"Rank by Aggregate (lowest first, tie-break by Average)"** toggle for JHS/SHS in `/combine` and Broadsheet views. |
| **Pending & Demo Students** | Exclude pending students from rank positions (`"Pending..."`) without breaking rank numbering; warn and offer one-click exclusion when `demo-` students are mixed with real students. |
| **Large Combined Pools (150–400+ students)** | Never hydrate sibling classes' `media-blobs` photos when computing level ranks; chunk/warn on large multi-class PDF exports to protect mobile memory. |

---

## 4. Cross-Term Student Matching Rules

Cross-term comparison supports two distinct analytical modes:

1. **Mode 1 — Class / Year-over-Year Aggregate Comparison** *(Same term across years, e.g., JHS 1 Term 1 2024/25 vs 2025/26, or different cohorts)*
   - Compares class-level metrics (`averageScore`, `medianScore`, `passRate`, `excellenceRate`, mean `aggregate`), gender splits, grade distributions, and per-subject performance deltas (`Δ Avg`, `Δ Pass Rate`).
   - Requires **zero** student-level matching.

2. **Mode 2 — Longitudinal Cohort Tracking** *(Same students across Term 1 → Term 2 → Term 3 or Mock 1 → Mock 2 → Mock 3)*
   - Matches students across snapshots in strict deterministic order:
     1. `student.id` (UUID — preserved automatically by the End-of-Term Rollover Wizard)
     2. Normalized `admissionNumber` (`trim().toUpperCase()`, when non-empty on both sides)
     3. Punctuation/case-normalized `name + gender` (plus unique token-sorted exact word match so reversed names like `"Kwame Mensah"` ↔ `"Mensah Kwame"` auto-match only when unambiguous; `dateOfBirth` tie-breaker when homonyms exist)
   - Remaining unmatched students appear in a collapsible **"New / Left"** panel with optional **one-click manual pairing** so averages and deltas stay transparent.

---

## 5. Phased Release Roadmap & Checkbox Tracker

### High-Impact Features Master Index (All 8)

| Status | High-Impact Feature | Priority Tier | Scheduled Batch |
| :---: | :--- | :--- | :--- |
| `[x]` | **#1 — Print-Ready A4 Landscape Broadsheet (Master Mark Sheet PDF)** | Priority 1 (Now) | `Release v2.1 → Batch 1C` |
| `[x]` | **#2 — Multi-Subject Teacher Sheet Merger ("Collect & Merge")** | Priority 2 (Core Collab) | `Release v2.3 → Batch 3C` |
| `[x]` | **#3 — End-of-Term Rollover Wizard** | Priority 3 (Term Continuity) | `Release v2.4 → Batch 4B` |
| `[ ]` | **#4 — One-Tap WhatsApp Parent Sharing & 2-Up Ink-Saver Slips** | Backlog | `Release v2.5+ → Batch 5A` |
| `[ ]` | **#5 — BECE / WASSCE Mock Readiness Tracker (JHS 3 & SHS 3)** | Backlog | `Release v2.5+ → Batch 5B` |
| `[ ]` | **#6 — Speech Day Honor Roll & Printable Merit Certificates** | Backlog | `Release v2.5+ → Batch 5C` |
| `[ ]` | **#7 — Bulk Student Photo Import (Filename Matching)** | Backlog | `Release v2.5+ → Batch 5D` |
| `[ ]` | **#8 — Offline Anti-Tamper Report QR Verification Stamp** | Backlog | `Release v2.5+ → Batch 5E` |

---

### Release v2.1 — Immediate Multi-Stream, Comparison & Broadsheet Pack *(Priority 1 — Zero Storage-Schema Risk · Shipped in v2.1.0)*

#### Batch 1A: Combine `.repota` Files & Level Broadsheet CSV
**Goal:** Unblock schools with parallel streams (e.g., JHS 1A, 1B, 1C / BS 7 A, B, C) immediately using their existing `.repota` backups on a dedicated `/combine` route, without touching IndexedDB storage schemas.
- **Target Files:** `src/utils/classLevelNormalizer.ts` (new), `src/utils/levelRanking.ts` (new), `src/utils/export.ts`, `src/pages/CombineClasses.tsx` (new), `src/router.tsx` (route `/combine` inside `shellRoute`, keeping the 4-item mobile bottom dock untouched), `src/pages/Dashboard.tsx`, `src/pages/Analytics.tsx`.
- **Tasks:**
  - [x] Build `parseClassLevelHint` & safe GES subject-alias normalizer in `src/utils/classLevelNormalizer.ts` covering Ghana aliases (`JHS 1`/`BS 7`/`Basic 7`/`B7`/`Form 1`, `P1–P6`/`BS 1–6`, `KG`, `SHS`, plus `R.M.E.`/`RME`, `Maths`/`Mathematics`, etc.) + unit tests.
  - [x] Build `combineClassDatasets` & `assignLevelPositions` in `src/utils/levelRanking.ts` enforcing all Section 3 Edge-Case Matrix rules (hard blocks on `schoolLevel` / `examType`; `"Proceed anyway"` confirmation required for term/year/weight mismatches; per-source-class `isStudentPending`; two-tier duplicate detection; demo exclusion; default `averageScore` ranking + optional Aggregate-first toggle for JHS/SHS).
  - [x] Add `exportCombinedLevelCSV` (Summary + Detailed Broadsheet modes) in `src/utils/export.ts` sorted by Overall Level Position with `Overall Pos`, `Class`, `Class Pos`, `Name`, subjects, `Total`, `Average (%)`, `Aggregate`.
  - [x] Build `/combine` page (`CombineClasses.tsx`) linked from Dashboard & Analytics with multi-file `.repota` / JSON drop UI (app-sealed & password-locked via `parseIncomingBackupContent`, plus "Include current workspace class" toggle), visible Subject Alignment preview with undo/manual mapping, two-tier duplicate resolver, Overall Top 10, Stream-vs-Stream breakdown table, and CSV export buttons.
  - [x] Add unit tests for `classLevelNormalizer`, `levelRanking`, and `exportCombinedLevelCSV` + verify `lint`, `tsc -b`, `test`.

#### Batch 1B: Ad-Hoc Cross-Term `.repota` Comparison in Analytics
**Goal:** Let teachers compare current class performance against any prior `.repota`/JSON backup (same term last year OR earlier term/mock) directly in Analytics without overwriting current data.
- **Target Files:** `src/utils/termComparison.ts` (new), `src/components/analytics/analyticsShared.ts`, `src/components/analytics/AnalyticsCompareTab.tsx` (new), `src/pages/Analytics.tsx`.
- **Tasks:**
  - [x] Build `compareTermDatasets` in `src/utils/termComparison.ts` supporting both **Aggregate / YoY Comparison** and **Deterministic Longitudinal Student Matching** (`id` → `admissionNumber` → normalized `name + gender` + unique token-sorted match) with manual-pair override support.
  - [x] Add `"compare"` (`Compare`) tab to `ANALYTICS_VIEWS` in `src/components/analytics/analyticsShared.ts`.
  - [x] Build `AnalyticsCompareTab.tsx` with `.repota` baseline loader (in-memory only), KPI delta cards (`Δ Avg`, `Δ Pass Rate`, `Δ Excellence`, `Δ Mean Aggregate`), Recharts Subject Δ bar chart, **Most Improved** & **Declining / At-Risk** tables, collapsible **"New / Left"** panel with one-click manual pairing, and Comparison CSV export.
  - [x] Add unit tests for `termComparison.ts` (matching priority, token-sorted reversed names, manual pairing, zero-subject/pending guards) + verify `lint`, `tsc -b`, `test`.

#### Batch 1C: Print-Ready A4 Landscape Broadsheet (Master Mark Sheet PDF) *(High-Impact Pick #1)*
**Goal:** Generate clean, inspection-ready A4 Landscape Broadsheets (for both a single class and a combined Level pool from Batch 1A) using native print and iOS PDF share fallback.
- **Target Files:** `src/components/BroadsheetPrintView.tsx` (new), `src/pages/PrintPreview.tsx` (or `/print-broadsheet` route in `src/router.tsx`), `src/utils/pdfPrint.ts`.
- **Tasks:**
  - [x] Design A4 Landscape (`@page { size: A4 landscape; }`) Master Mark Sheet layout: School crest/header, Class/Level title, Term/Year, Rank (`Overall Pos` + `Class` + `Class Pos` when combined), Name, compact Subject Total columns (auto-fit font/padding for 6–15 subjects), Total, Average, Aggregate, Class Stats summary row, and Form Master / Headmaster signature block; respect Aggregate-first toggle for JHS/SHS when enabled.
  - [x] Support both `window.print()` (with `markPrintStarted()`) and `html2canvas-pro` + `jsPDF` landscape export (`orientation: "landscape"`) for iOS standalone PWA fallback.
  - [x] Wire entry points from Dashboard ("Print Broadsheet") and Batch 1A `/combine` page ("Print Combined Broadsheet").
  - [x] Verify print layout, Color & B&W modes, and multi-page pagination for 40–150+ students + run `lint`, `tsc -b`, `test`.

---

### Release v2.2 — Multi-Class Workspace Foundation *(Priority 2 · Shipped in v2.2.0)*

#### Batch 2A: Namespaced IndexedDB & Scoped `media-blobs` GC
**Goal:** Add multi-class storage primitives inside `repota-storage` (`app-data`) while preserving 100% compatibility with `ges_v1_*` keys and isolating student photos/signatures per class.
- **Target Files:** `src/types/index.ts`, `src/schemas/workspaceSchema.ts` (new), `src/utils/idbStorage.ts`.
- **Tasks:**
  - [x] Define `ClassWorkspaceMeta`, `LevelGroup`, and `WorkspaceIndex` types and strict Zod schemas.
  - [x] Update `idbStorage.ts` (`prepareEntryForIdb`, `hydrateValueFromMediaStore`) to support dynamic class-scoped storage keys (`ges_v2_class_students:<classId>`, `ges_v2_class_settings:<classId>`) and class-scoped blob prefixes (`student-photo:<classId>:`, `settings-media:<classId>:`), while keeping `default` class bound to `ges_v1_students` / `ges_v1_settings`.
  - [x] Add helper to load another class's students/settings **read-only without hydrating `media-blobs`** (critical for fast combined ranking and memory safety).
  - [x] Reuse `storageMonitor.ts` `70%/90%` quota alerts with **no artificial hard cap** on healthy IndexedDB, adding only soft warnings when creating a 2nd class in `localStorage`/Private Mode.
  - [x] Write thorough IndexedDB tests proving saving/clearing Class B never deletes Class A's `media-blobs` + verify `lint`, `tsc -b`, `test`.

#### Batch 2B: Workspace State, Class Switcher & Safe Class Switching
**Goal:** Enable creating, duplicating, switching, renaming, and deleting classes seamlessly from the AppShell without form-draft bleed or data loss.
- **Target Files:** `src/context/SchoolContext.tsx`, `src/context/SchoolContextDefinition.ts`, `src/context/school/useSchoolStorageLifecycle.ts`, `src/router.tsx`, `src/pages/PrintPreview.tsx`, `src/components/navigation/AppShell.tsx`, `src/components/workspace/ClassSwitcher.tsx` (new), `src/components/workspace/ManageClassesModal.tsx` (new), `src/components/DataBackup.tsx`, `src/utils/demoData.ts`.
- **Tasks:**
  - [x] Extend `useSchoolStorageLifecycle` to manage `workspaceIndex` (`activeClassId`, `classes[]`), flush pending debounced writes before switching active class, sync `ges_v2_workspace_index` across tabs via `BroadcastChannel`, and run `detectStudentComponentMismatches` on class import/switch.
  - [x] Re-key `SettingsFormProvider` in `src/router.tsx` (`key={activeClassId}`) so unsaved edits on `/sba` or `/settings/*` never bleed across classes, and pin `/print` via `?classId=<id>` search params so switching classes in another tab never flips an open print tab mid-print.
  - [x] Upgrade the class badge in `AppShell.tsx` (desktop sidebar + mobile header) into a `ClassSwitcher` dropdown (showing compact `academicYear · term` sublabels under class names) + `ManageClassesModal` (Create blank class pre-filled from active class identity, Duplicate settings e.g. `JHS 1A` → `JHS 1B`, Rename, Delete with a one-click **"Download backup first"** shortcut inside the confirmation modal).
  - [x] Keep each class self-contained and add an explicit **"Apply school details / branding to other classes..."** picker (with class checkboxes) on `/settings/school` & `/settings/templates` so nothing is ever overwritten silently.
  - [x] Upgrade single-class `.repota` import in `DataBackup.tsx` with **re-import detection** (`sourceClassId` → normalized `className + level + term/year`): pre-select **"Update existing class: `<Name>` (keeps LevelGroup links)"** when matched; otherwise default to **"Import as a new class"** when active class has students (with "Replace current class" and "Save to Term History" as secondary choices), or **"Replace current class"** when the workspace is empty.
  - [x] Upgrade `src/utils/demoData.ts`: switch hardcoded `demo-1..10` IDs to unique `demo-<uuid>` IDs (preserving the `demo-` prefix invariant), add distinct per-stream Ghanaian name pools, realistic score distribution (including borderline/failing), `dateOfBirth`, `admissionNumber`, and private fee fields; add `isDemo` class flag + one-click **"Clear all demo data"** cleanup.
  - [x] Add unit & integration tests for class switching, `/print?classId=` pinning, draft isolation, demo ID uniqueness, and smart/re-import `.repota` flows + verify `lint`, `tsc -b`, `test`.

#### Batch 2C: Full-Workspace `.repota` v2 Backup & Atomic Restore
**Goal:** Allow backing up and restoring the entire multi-class school workspace in one encrypted `.repota` file while keeping single-class v1 backups working everywhere.
- **Target Files:** `src/utils/backupValidation.ts`, `src/components/backup/backupOperations.ts`, `src/components/DataBackup.tsx`, `src/utils/idbStorage.ts`.
- **Tasks:**
  - [x] Define additive `backupFormat: "repota-workspace-v2"` envelope validated with Zod (containing `workspaceIndex`, per-class `{ students, settings }`, and optional `snapshots` once Phase 4 lands) encrypted with existing AES-256-GCM in `fileEncryption.ts`.
  - [x] Update `DataBackup.tsx` export flow: offer **"Current Class (.repota)"** (v1 format) vs **"Entire Workspace (.repota)"** (when `classes.length > 1` or snapshots exist), plus an **"Include student photos (est. XX MB)"** toggle checked by default when total media `< 15 MB` and automatically unchecked with a low-RAM warning when `>= 15 MB` (recommending per-class backups for full photo archives).
  - [x] Implement atomic multi-class restore with full rollback / `IncompleteRollbackError` protection (`suspendPersistence`, `waitForMigration`, `markIncompleteRollback`).
  - [x] Add unit tests for v1 + v2 backup round-trip, media-exclusion option, and rollback failure handling + verify `lint`, `tsc -b`, `test`.

---

### Release v2.3 — Native Level Groups, Combined Report Ranking & Teacher Collaboration *(Priority 3 · Shipped in v2.3.0)*

#### Batch 3A: `LevelGroup` Management & Combined Analytics Scope Switcher
**Goal:** Group workspace streams (e.g., `JHS 1` = `[JHS 1A, JHS 1B, JHS 1C]`) once and unlock one-click Combined CSV, Combined Landscape Broadsheet, and Combined Analytics across the whole level.
- **Target Files:** `src/components/workspace/LevelGroupModal.tsx` (new), `src/pages/Analytics.tsx`, `src/pages/Dashboard.tsx`, `src/utils/levelRanking.ts`.
- **Tasks:**
  - [x] Build `LevelGroupModal.tsx` with smart alias suggestions (`parseClassLevelHint`), manual class toggles, custom group name (e.g., `"Basic 7"` or `"JHS 1"`), Edge-Case Matrix validation warnings, and automatic exclusion of `demo-` students from sibling `LevelGroup` rankings when mixed with real students.
  - [x] Add **Scope Switcher** (`This Class: JHS 1A` vs `Level Group: All JHS 1 (A, B, C)`) to `Analytics.tsx`, adding a **Stream Comparison** view (average, pass rate, excellence rate, gender balance, subject comparison across 1A/1B/1C, and Overall Top 10 with stream tags).
  - [x] Add one-click **"Export Combined CSV"** & **"Print Combined Broadsheet"** actions in Dashboard / Class Switcher whenever the active class belongs to a `LevelGroup`.
  - [x] Add one-click **"Try Multi-Class Demo (JHS 1A–C)"** preset using upgraded `demoData.ts` (creates 3 distinct demo streams + `JHS 1` `LevelGroup`, removable via single **"Clear all demo data"** button).
  - [x] Add tests for `LevelGroup` validation, mixed-demo exclusion, and combined Analytics aggregation + verify `lint`, `tsc -b`, `test`.

#### Batch 3B: Optional Level Ranking on Printed Report Cards (`class` / `level` / `both`)
**Goal:** Allow printed A4 report cards for the active class to show Class Rank only, Overall Level Rank only, or **both** (e.g., `3rd (7th in JHS 1)`), cleanly inside all 7 templates without breaking A4 single-page printing.
- **Target Files:** `src/types/index.ts`, `src/schemas/settingsSchema.ts`, `src/utils/backupValidation.ts`, `src/utils/studentSanitizer.ts`, `src/utils/privateSchoolFees.ts`, `src/pages/PrintPreview.tsx`, `src/templates/*.tsx` (all 7 templates).
- **Tasks:**
  - [x] Add optional `rankingScope?: "class" | "level" | "both"` (default `"class"`) and `useLevelSubjectPosition?: boolean` to `SchoolSettings`, plus derived fields (`levelPosition`, `levelSize`, `levelGroupName`, `levelSubjectPosition`) on `ProcessedStudent`/`ProcessedSubject` stripped by `stripDerivedStudentFields` before storage.
  - [x] Add shared `formatReportPosition(student, settings)` and `formatReportClassSize(student, settings)` helpers in `src/utils/privateSchoolFees.ts` that **auto-sync `Number on Roll` with `rankingScope`**:
    - `"class"` → Roll `42` · Position `3rd`
    - `"both"` → Roll `42 (125 in JHS 1)` · Position `3rd (7th in JHS 1)`
    - `"level"` → Roll `125 (JHS 1)` · Position `7th (JHS 1)`
  - [x] Update all 7 A4 templates (`Original`, `Classic`, `Modern`, `Minimal`, `Executive`, `Heritage`, `Scholar`) to use the shared position & roll formatters without adding vertical height, keeping per-subject `Pos` strictly a **single ordinal** (within-class by default, level-wide when `rankingScope === "level"`, or level-wide when `useLevelSubjectPosition` is enabled under `"both"`).
  - [x] In `PrintPreview.tsx`, keep individual report-card printing scoped to **one class at a time** (preserving each stream's Form Master signature & mobile PDF reliability; combined multi-stream printing uses the Landscape Broadsheet), lazily compute level positions from sibling classes (photo-free), and expose a live **Rank Display** selector (`Class` / `Level` / `Both`) in `PrintPreview`, `LevelGroupModal`, and `/settings/templates`.
  - [x] Add unit tests for `formatReportPosition`, `formatReportClassSize`, & `stripDerivedStudentFields`, visually verify all 7 templates in Color & B&W, and run `lint`, `tsc -b`, `test`.

#### Batch 3C: Multi-Subject Teacher Sheet Merger ("Collect & Merge") *(High-Impact Pick #2)*
**Goal:** Let Form Masters distribute per-subject CSV templates to subject teachers (via WhatsApp/flash drive) and merge all returned files into the class in one batch.
- **Target Files:** `src/utils/zipBuilder.ts` (new), `src/utils/csv/tabularParser.ts`, `src/utils/csv/sbaCsvTemplates.ts`, `src/utils/csv/sbaCsvParser.ts`, `src/utils/csv/multiSubjectMerge.ts` (new), `src/components/import/MultiSubjectMergePanel.tsx` (new), `src/components/ScoreImportModal.tsx`.
- **Tasks:**
  - [x] Add **"Export Subject Score Pack"** action generating per-subject pre-filled roster CSVs (including optional `Student Ref` / `Admission No` column for homonym safety while keeping `Name`-only CSVs backward-compatible, plus current SBA components/exam headers).
  - [x] Add multi-file drop mode in `ScoreImportModal.tsx` that parses 2–15 subject CSVs simultaneously, detects target subject per file, matches students (`Student Ref`/`Admission No` → `Name`), highlights renamed/unmatched Excel columns instead of silently creating new SBA tasks, warns explicitly before a flat direct `Class Score` overwrites existing SBA component breakdowns, and applies all matched scores in one atomic `batchUpdateStudents` call.
  - [x] Add unit tests for multi-file subject detection, homonym matching, SBA-overwrite warnings, and weighted exam conversion + verify `lint`, `tsc -b`, `test`.

---

### Release v2.4 — Term History, Rollover Wizard & Multi-Term Trends *(Priority 4 · Shipped in v2.4.0)*

#### Batch 4A: Photo-Free `TermSnapshot` Storage & Snapshot Manager
**Goal:** Persist lightweight, photo-free historical term snapshots per class so teachers never lose past-term records when moving to a new term.
- **Target Files:** `src/types/index.ts`, `src/schemas/workspaceSchema.ts`, `src/utils/termSnapshots.ts` (new), `src/components/settings/TermHistoryPanel.tsx` (new).
- **Tasks:**
  - [x] Define `TermSnapshotMeta` and `TermSnapshotPayload` (stripped of `pictureUrl`, logo, signatures, and `classScoreComponents`; stores precomputed summary + raw `StudentRecord[]` scores) under `ges_v2_snapshot_index` and `ges_v2_snapshot:<snapshotId>`.
  - [x] Build `TermHistoryPanel.tsx` (accessible from Analytics Compare tab & Settings) to save current term as snapshot (warning/blocking on demo-only classes), import an external `.repota` directly into history, rename, or delete snapshots.
  - [x] Extend the Multi-Class Demo preset (`Batch 3A`) to seed a sample previous-term snapshot so Term Comparison can be demoed in one click.
  - [x] Include snapshots in Batch 2C v2 full-workspace backup export/restore; show soft storage warning when total snapshots exceed `24` (or `70%/90%` quota via `storageMonitor.ts`).
  - [x] Add tests verifying snapshots strip all media blobs/SBA task bloat and respect storage bounds + verify `lint`, `tsc -b`, `test`.

#### Batch 4B: End-of-Term Rollover Wizard *(High-Impact Pick #3)*
**Goal:** Replace risky manual score-clearing with a safe 3-step end-of-term / end-of-year rollover flow that preserves student IDs & photos for longitudinal tracking.
- **Target Files:** `src/components/TermRolloverModal.tsx` (new), `src/context/SchoolContext.tsx`, `src/pages/Dashboard.tsx`.
- **Tasks:**
  - [x] Build 3-step wizard for the **active class** (warning/blocking on demo-only classes) PLUS an optional **"Advance multiple classes to Next Term (same year)"** checklist for `Term 1 → Term 2` and `Term 2 → Term 3` (deferring cross-class repeater redistribution to a later batch):
    1. **Archive:** Auto-save a `TermSnapshot` for each selected class + prompt optional `.repota` download.
    2. **Advance / Promote:** Choose *"Next Term (same class)"* (e.g., `First Term` → `Second Term`) or *"Promote Class"* (single class: e.g., `JHS 1A` → `JHS 2A`, `2025/2026` → `2026/2027`, optionally filtering out students marked `"Repeated"` / `"Withdrawn"`).
    3. **Reset Term Scores & Statuses:** Preserve `student.id`, demographics, `admissionNumber`, `guardianPhone`, and `pictureUrl`; clear scores, attendance, conduct, interest, teacher remarks, and `promotionStatus`; reset `feeStatus` for the new term, and (for `PRIVATE` schools) show a checked-by-default option **"Carry forward unpaid `feeArrears` balances"** (unchecking zeroes arrears).
  - [x] Execute rollover safely with undo-friendly snapshot fallback and test all promotion/fee/filter edge cases + run `lint`, `tsc -b`, `test`.

#### Batch 4C: Multi-Term Trajectory Analytics (3+ Terms / Mocks)
**Goal:** Upgrade Analytics `Compare` tab from 2-term head-to-head to multi-term / multi-mock trend lines and individual student trajectory inspection.
- **Target Files:** `src/utils/termComparison.ts`, `src/components/analytics/AnalyticsCompareTab.tsx`.
- **Tasks:**
  - [x] Extend `termComparison.ts` to compute multi-point series across 2–6 selected `TermSnapshot`s + current term (e.g., Term 1 → Term 2 → Term 3, Mock 1 → Mock 2 → Mock 3, or Same-Term across 3 years).
  - [x] Render Recharts line/area trajectory charts (Class Avg, Pass Rate, Mean Aggregate, Subject Trends) and clickable Student Trajectory breakdown.
  - [x] Add unit tests for multi-term ordering and partial-cohort attendance across terms + verify `lint`, `tsc -b`, `test`.

---

### Release v2.5+ — Next-Level Growth & Delight Backlog

*(High-Impact #1–#3 are scheduled earlier in Batches 1C, 3C, and 4B; #4–#8 live here.)*

Ship each as an independent, low-risk PR after v2.4:

- [ ] **Batch 5A — One-Tap WhatsApp Parent Share Queue & 2-Up Ink-Saver Slips**
  - Zero-backend, ToS-safe **"Parent Share Queue"** (explicitly no illegal bulk WhatsApp auto-sending / no paid Meta Cloud API): per-student **"Sent ✓"** progress checklist with **[WhatsApp Text]** (`https://wa.me/233...` normalizing Ghana `024`/`055` numbers with formatted summary), **[Share PDF]** (`navigator.share({ files })` via `usePdfShareFlow.ts`), and desktop **[Download All Individual PDFs ZIP]** for fast WhatsApp Web drag-and-drop.
  - Optional **2-per-A4 Compact Summary Slip** print layout in `PrintPreview` to cut paper/toner costs by 50%.
- [ ] **Batch 5B — BECE / WASSCE Mock Readiness Tracker (JHS 3 & SHS 3)**
  - Dedicated Mock Readiness view in Analytics for `examType === "MOCK"`: tracks Mock 1 → 2 → 3 aggregate progression, placement bands (`6–12`, `13–18`, `19–24`, `25–30`, `31+`), and flags students failing core English/Math despite good electives.
- [ ] **Batch 5C — Speech Day Honor Roll & Printable Merit Certificates**
  - Auto-generate printable A4 Landscape **Merit Certificates** (Overall Best in Class, Overall Best in Level, Best in Subject, Most Improved Across Terms, Best Attendance) styled with school crest, motto, custom colors, and Headmaster signature.
- [ ] **Batch 5D — Bulk Student Photo Import (Filename Matching)**
  - Multi-select / folder drop of student photos matched automatically to students by `admissionNumber` or fuzzy `name` with preview confirmation and automatic client-side image compression before saving to `media-blobs`.
- [ ] **Batch 5E — Offline Anti-Tamper Report QR Stamp**
  - Optional toggle in `/settings/templates` adding a compact signed/hashed summary QR code to report card footers, paired with a lightweight offline verification checker inside Repota.

---

## 6. Locked Design Decisions (Post-`/grill-me`)

All 21 open product, collaboration, and edge-case decisions resolved during `/grill-me` sessions:

| ID | Batch | Decision Topic | Locked Rule |
| :--- | :--- | :--- | :--- |
| **D1** | `1A` | Combine Entry Point | Dedicated `/combine` route inside `shellRoute` linked from Dashboard & Analytics (keeps 4-item mobile bottom dock untouched). |
| **D2** | `1A`, `3A` | Subject-Name Variants | Auto-merge safe formatting & known GES aliases (`R.M.E.`/`RME`, `Maths`/`Mathematics`, etc.) non-destructively inside a visible Subject Alignment preview with undo & manual mapping. |
| **D3** | `1A`, `3A` | Term / Year / Weight Guardrails | Hard blocks on `schoolLevel` and `examType`; prominent warning banner + explicit `"Proceed anyway"` confirmation checkbox for Term, Academic Year, and Grading Weight mismatches. |
| **D4** | `1A`, `3A` | Duplicates vs. Homonyms | Two-tier detection: (1) Exact file/UUID duplicates flagged with pre-selected exclusion of the less-complete copy; (2) `Name + Gender`-only matches across streams flag as *"Possible duplicate"* and **default to keeping both**. |
| **D5** | `1A`, `1C`, `3A` | Combined Ranking Criterion | Default to descending `averageScore` (consistent with `assignPositions`), with an optional **"Rank by Aggregate (lowest first)"** toggle for JHS/SHS in `/combine` and Broadsheet views. |
| **D6** | `2B` | School-Wide Settings Sync | Keep each class self-contained, pre-fill identity on creation, and offer an explicit **"Apply school details / branding to other classes..."** checkbox picker (never silent auto-overwrite). |
| **D7** | `2B` | Single-Class `.repota` Import | Smart default: **"Import as a new class"** when active class has students (with Replace / Save to History as secondary choices); **"Replace current class"** when workspace is empty. |
| **D8** | `2A`, `2B`, `4A` | Storage & Delete Guardrails | No artificial hard cap on healthy IndexedDB; keep `70%/90%` quota alerts + soft warnings at `>24` snapshots or `>1` class in `localStorage`/Private Mode, plus a **"Download backup first"** button in Delete Class. |
| **D9** | `3A`, `3B` | Default Report Card Ranking | Default `rankingScope` stays `"class"` when joining a `LevelGroup`, with quick choice in `LevelGroupModal` and live 3-way toggle (`Class only` \| `Level overall` \| `Both`) in `PrintPreview` & `/settings/templates`. |
| **D10** | `3B` | `Position` & `Number on Roll` Format | Auto-sync Roll with Position: `"both"` → Roll `42 (125 in JHS 1)` & Position `3rd (7th in JHS 1)`; `"level"` → Roll `125 (JHS 1)` & Position `7th (JHS 1)` (no separate Roll toggle). |
| **D11** | `3B` | Subject `Pos` Column | Always render a single ordinal (`w-16` never wraps): within-class by default, level-wide when `rankingScope === "level"`, plus optional `useLevelSubjectPosition` toggle when `rankingScope === "both"`. |
| **D12** | `3B`, `1C` | Multi-Stream Report Printing | Print individual report cards **one class at a time** (preserving each Form Master's signature & preventing mobile PDF crashes); combined multi-stream printing uses the A4 Landscape Broadsheet. |
| **D13** | `1B`, `4C` | Cross-Term Student Matching | Deterministic auto-match (`UUID` → `Admission No` → normalized `Name + Gender` + unique token-sorted match for reversed names) + collapsible unmatched panel with optional one-click manual pairing. |
| **D14** | `4B` | End-of-Term Rollover Scope | Per-active-class Rollover Wizard (Next Term OR Promote Class with repeater/graduated filter) PLUS optional **"Advance multiple classes to Next Term (same year)"** checklist for Term 1→2 and Term 2→3. |
| **D15** | `2B`, `3A`, `4A` | Demo Data & Pitch Preset | Upgrade `demoData.ts` to unique `demo-<uuid>` IDs (keeping `demo-` prefix), distinct Ghanaian stream name pools, realistic score/DOB/admissionNo/fee spread, plus one-click **"Try Multi-Class Demo (JHS 1A–C + Prev Term)"** with single **"Clear all demo data"** cleanup; exclude `demo-` from mixed LevelGroups and warn/block snapshots/rollover on demo-only classes. |
| **D16** | `2B` | Exam Officer `.repota` Re-Import | Auto-detect matching workspace class (`sourceClassId` → normalized `className + level + term/year`) and pre-select **"Update existing class: `<Name>` (keeps LevelGroup links)"**. |
| **D17** | `2C` | Full-Workspace Low-RAM Photo Guard | Show **"Include student photos (est. XX MB)"** toggle on Full-Workspace `.repota` export — checked by default `< 15 MB`, auto-unchecked with RAM warning `>= 15 MB`. |
| **D18** | `4B` | Private School Fees & Promotion | Rollover always clears `promotionStatus` and resets `feeStatus`; for `PRIVATE` schools, default-checked **"Carry forward unpaid `feeArrears` balances"** (unchecking zeroes arrears). |
| **D19** | `2B` | Multi-Tab `/print` & Switcher Labels | Pin `/print` via `?classId=<id>` so switching classes in another tab never flips an open print tab; show `academicYear · term` sublabel in `ClassSwitcher`. |
| **D20** | `3C`, `2B` | Hub-and-Spoke Collab & SBA CSV Guards | Strictly one-way collection (Subject CSVs → Form Master → `.repota` → Exam Officer); Score Packs include optional `Student Ref`/`Admission No`; never silently create new SBA tasks from renamed headers or overwrite SBA breakdowns with flat class scores; run `detectStudentComponentMismatches` on class import/switch. |
| **D21** | `5A` | Zero-Backend WhatsApp Parent Queue | No bulk auto-send or Meta Cloud API; ship per-student **"Parent Share Queue"** (`Sent ✓` tracker, `wa.me/233...` text summary, OS Web Share PDF, desktop individual PDFs ZIP) + 2-up ink-saver slips. |

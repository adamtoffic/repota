# Report Card Template Page Frames & Edge Accents

## What Changed

- **New `TemplatePageFrame` component (`src/templates/TemplatePageFrame.tsx`):**
  - Added a `memo`-wrapped decorative overlay (`aria-hidden="true"`, `pointer-events-none`, `z-[1]`, `>= 5mm` A4 inset) supporting five template-specific variants rendered with plain CSS borders/fills and solid hex colors for crisp `@media print` and `html2canvas-pro` PDF export:
    - `original`: sharp ledger double-line (`inset-[5mm]`, `border-2` outer + `1px` inner rule).
    - `classic`: soft rounded double border (`inset-[5.5mm]`, `rounded-lg border-2` outer + `1px` rounded inner rule).
    - `executive`: sleek rounded frame (`inset-[5mm]`, `rounded-xl border`) with centered top and bottom `3px` accent trim bars.
    - `modern`: open-sided inset horizontal accent bars (`inset-x-[10mm] top-[5.5mm] bottom-[5.5mm]`, `3px` top bar + `2px` bottom bar).
    - `scholar`: Swiss four-corner `14px` L-ticks (`1.5px` thickness) paired with inset horizontal top/bottom hairline rules (`inset-[5mm]`).
- **Template Integration & Custom Accent Adaptation:**
  - Wired `TemplatePageFrame` into `OriginalTemplate.tsx` (root padding `8mm` -> `9.5mm`), `ClassicTemplate.tsx` (`10mm` unchanged), `ExecutiveTemplate.tsx` (`8mm` -> `9mm`), `ModernTemplate.tsx` (`10mm` unchanged), and `ScholarTemplate.tsx` (`9mm` unchanged).
  - Left `HeritageTemplate.tsx` (existing double-rule collegiate frame) and `MinimalTemplate.tsx` (intentionally borderless) untouched.
  - When `SchoolSettings.useCustomTemplateColor` is enabled in `color` mode, all 5 framed/accented templates now use both `primaryColor` and `accentColor` (with `Original`, `Classic`, and `Modern` using `palette.accent` for their secondary rule/bar, and preserving their default monochrome-hue tints when custom colors are off).
  - In `printMode="bw"`, all frames use explicit monochrome hex values (`#000000`, `#111827`, `#6b7280`, `#9ca3af`) with zero custom color leaks.
- **Unit Tests (`src/test/ReportTemplates.test.tsx`):**
  - Added tests verifying all 5 framed/accented templates render `[data-template-frame="<variant>"]` with `aria-hidden="true"` and `pointer-events-none`, reflect both primary-derived and custom `accentColor` values when custom colors are active, switch cleanly to monochrome in `bw` mode, preserve default hues on `Original`/`Classic`/`Modern` when custom colors are disabled, and that `MinimalTemplate` renders no page frame.

## Why

Previously only `HeritageTemplate` had a perimeter page frame, and adding frames had to avoid shifting tight A4 grids or leaving `Original`, `Classic`, and `Modern` unresponsive to `SchoolSettings.accentColor`. Layering printer-safe (`>= 5mm` inset) absolute overlays behind `z-10` content gives each template a distinct visual finish that adapts smoothly across default colors, custom school primary+accent palettes, and B&W print mode.

## What Was Verified

- `npm run lint` — passed (exit code 0).
- `npx tsc -b` — passed (exit code 0).
- `npm run build` — passed (exit code 0, 2,749 modules transformed, PWA precache built cleanly); verified all Tailwind v4 arbitrary utilities (`5mm`, `5.5mm`, `2.5px`, `1.5px`, `3px`, `2px`, `10mm`, `9.5mm`, `9mm`, `5px`) compiled into `dist/assets/*.css`.
- `npm test -- --run --maxWorkers=1` — passed (**90 test files passed (90), 819 tests passed (819)**).
- GitHub PR #87 CI checks passed: `lint-and-test` (`SUCCESS`), `build` (`SUCCESS`), and `Vercel` Preview deployment (`SUCCESS`).
- **Local Production Build Browser Inspection (`http://127.0.0.1:4179` via `vite preview`):**
  - Inspected all 7 scaled template cards on `/settings/templates` in Default Color, Custom School Colors (`Royal Burgundy` preset: `#881337` + `#d97706`), and B&W modes.
  - Inspected full-size A4 `/print` view (`Repota Original`, 10 demo students loaded) in Color and B&W modes: double-line perimeter frame aligns evenly on all 4 sides with clean breathing room around header, table, KPI strip, remarks, and unclipped bottom signatures.

## What Could NOT Be Verified

- Physical A4 paper printer output across dense 15–18 subject reports and `html2canvas-pro` PDF export output.

## Summary for Reviewer

1. Added `src/templates/TemplatePageFrame.tsx` with 5 printer-safe (`>= 5mm` A4 inset), `aria-hidden="true"` frame/edge variants.
2. Wired full 4-sided frames into `OriginalTemplate` (`p-[9.5mm]`), `ClassicTemplate` (`p-[10mm]`), and `ExecutiveTemplate` (`p-[9mm]`).
3. Wired open-sided edge accents into `ModernTemplate` (`p-[10mm]`) and `ScholarTemplate` (`p-[9mm]`), leaving `HeritageTemplate` and `MinimalTemplate` unchanged.
4. Wired `palette.accent` into `Original`, `Classic`, and `Modern` secondary borders/bars when `useCustomTemplateColor` is enabled, while preserving default hues when off and pure monochrome in `bw` mode.
5. Strengthened `src/test/ReportTemplates.test.tsx` for frame presence, custom primary+accent rendering, B&W isolation, and borderless `MinimalTemplate`.
6. Verified `npm run lint`, `npx tsc -b`, `npm run build`, `npm test -- --run --maxWorkers=1` (90 files, 819 tests), and live local production preview in browser.

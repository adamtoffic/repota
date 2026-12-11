# Report Card Template Page Frames & Edge Accents

## What Changed

- **New `TemplatePageFrame` component (`src/templates/TemplatePageFrame.tsx`):**
  - Added a `memo`-wrapped decorative overlay (`aria-hidden="true"`, `pointer-events-none`, `z-[1]`, `>= 5mm` A4 inset) supporting five template-specific variants rendered with plain CSS borders/fills and solid hex colors for crisp `@media print` and `html2canvas-pro` PDF export:
    - `original`: sharp ledger double-line (`inset-[5mm]`, `border-2` outer + `1px` inner rule).
    - `classic`: soft rounded double border (`inset-[5.5mm]`, `rounded-lg border-2` outer + `1px` rounded inner rule).
    - `executive`: sleek rounded frame (`inset-[5mm]`, `rounded-xl border`) with centered top and bottom `3px` accent trim bars.
    - `modern`: open-sided inset horizontal accent bars (`inset-x-[10mm] top-[5.5mm] bottom-[5.5mm]`).
    - `scholar`: Swiss four-corner `14px` L-ticks (`1.5px` thickness) paired with inset horizontal top/bottom hairline rules (`inset-[5mm]`).
- **Template Integration:**
  - Wired `TemplatePageFrame` into `OriginalTemplate.tsx` (root padding `8mm` -> `9.5mm`), `ClassicTemplate.tsx` (`10mm` unchanged), `ExecutiveTemplate.tsx` (`8mm` -> `9mm`), `ModernTemplate.tsx` (`10mm` unchanged), and `ScholarTemplate.tsx` (`9mm` unchanged).
  - Kept `HeritageTemplate.tsx` (existing double-rule collegiate frame) and `MinimalTemplate.tsx` (intentionally borderless) untouched.
  - Mapped both default template palettes and `SchoolSettings.useCustomTemplateColor` / `primaryColor` / `accentColor` in color mode, and explicit monochrome hex colors (`#000000`, `#111827`, `#6b7280`, `#9ca3af`) in `printMode="bw"`.
- **Unit Tests (`src/test/ReportTemplates.test.tsx`):**
  - Added assertions verifying all 5 framed/accented templates render `[data-template-frame="<variant>"]` with `aria-hidden="true"` and `pointer-events-none`, apply custom school colors in color mode, switch cleanly to monochrome in `bw` mode, and that `MinimalTemplate` renders no page frame.

## Why

Previously only `HeritageTemplate` had a perimeter page frame, leaving the other classic and institutional layouts looking unbordered on printed A4 sheets while modern/editorial layouts lacked subtle page framing. Layering printer-safe (`>= 5mm` inset) absolute overlays behind `z-10` content and ahead of the `z-0` watermark gives each template a distinct visual finish with zero internal grid/table reflow on `Classic`, `Modern`, and `Scholar`, and only `+1mm`/`+1.5mm` breathing room on `Executive`/`Original`.

## What Was Verified

- `npm run lint` — passed (exit code 0, 0 errors/warnings).
- `npx tsc -b` — passed (exit code 0).
- `npm test -- --run --maxWorkers=1` — passed (**90 test files passed (90), 816 tests passed (816)**, including 73 tests in `src/test/ReportTemplates.test.tsx` and 19 tests in `src/test/ReleaseWave3PrintAndTemplates.test.tsx`).

## What Could NOT Be Verified

- Live browser visual inspection (settings card thumbnails and `/print` preview across Color & B&W modes), `html2canvas-pro` JPEG/PDF export rendering, and physical A4 paper printer output across dense 15–18 subject reports.

## Summary for Reviewer

1. Added `src/templates/TemplatePageFrame.tsx` with 5 printer-safe (`>= 5mm` A4 inset), `aria-hidden="true"` decorative frame/accent variants.
2. Wired curated frames into `OriginalTemplate` (sharp double-line, `p-[9.5mm]`), `ClassicTemplate` (rounded double-line, `p-[10mm]`), and `ExecutiveTemplate` (rounded frame + accent trim, `p-[9mm]`).
3. Wired open-sided accents into `ModernTemplate` (top/bottom horizontal bars, `p-[10mm]`) and `ScholarTemplate` (Swiss corner ticks + hairlines, `p-[9mm]`).
4. Left `HeritageTemplate`, `MinimalTemplate`, `registry.ts`, settings UI, and storage/backup schemas unchanged.
5. Mapped custom school colors in `color` mode and strict monochrome hex values in `bw` mode without leaking custom colors or `text-red-` classes.
6. Added frame, custom-color, B&W, and borderless `MinimalTemplate` tests in `src/test/ReportTemplates.test.tsx`.
7. Verified `npm run lint`, `npx tsc -b`, and `npm test -- --run --maxWorkers=1` (90 files, 816 tests) all pass.

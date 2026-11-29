# CI E2E Modal Animation Settling Fix

## What Changed

- Updated [`e2e/responsive-modals-and-theme.spec.ts`](../../e2e/responsive-modals-and-theme.spec.ts):
  - Added `waitForSettledLayout(page)` which awaits a `requestAnimationFrame`, waits for any running finite Web Animations (`timing?.iterations !== Infinity`) via `document.getAnimations()`, and awaits one trailing animation frame before measuring geometry.
  - Applied `waitForSettledLayout(page)` and atomic `Promise.all` `boundingBox()` reads across:
    - Test 1 (`/settings/academic` date input alignment check).
    - Test 2 (`ScoreEntryModal` desktop Academic `Class Score` vs `Exam Score`, desktop Details `Days Present` vs `Promotion Status` and `Date of Birth` vs `Gender`, mobile Academic `Class Score` vs `Exam Score`, and mobile Details viewport bounds).
    - Test 3 (`assertDialogFitsMobile` dialog bounds on mobile).

## Why

- GitHub Actions (`ubuntu-latest`) failed in Test 2 (`e2e/responsive-modals-and-theme.spec.ts:141`) with `Math.abs(classBox!.y - examBox!.y) = 18.148651123046875` (`<= 2` expected).
- When `ScoreEntryModal` opens on desktop (`1280×800`), two nested finite entrance animations run simultaneously: `sm:animate-sheet-up` (`0.2s`, `translateY(14px) scale(0.99)`) on the dialog container and `sm:animate-page-enter` (`0.18s`, `translateY(6px)`) on the active tab panel (~21.4px combined initial vertical motion).
- `await expect(classInput).toBeVisible()` resolved as soon as the dialog mounted, causing sequential `boundingBox()` CDP calls to read coordinates mid-motion along the easing curve. Steady-state layout in `SubjectRow` was unchanged and already aligned.
- Filtering `timing?.iterations !== Infinity` prevents `waitForSettledLayout` from stalling on infinite spinners (such as `animate-spin` in `ModalSaveStatus` or `animate-shimmer`).

## What Was Verified

- `npm run lint` — passed (`eslint .`, 0 errors).
- `.\node_modules\.bin\tsc.cmd -b` — passed (exit code 0).
- `.\node_modules\.bin\vitest.cmd run --maxWorkers=1` — passed (**69/69** test files, **625/625** tests).
- `npm run build` — passed (`vite build`, 0 chunk-size warnings, PWA precache `61` entries / `2963.31 KiB`).
- `npx playwright test e2e/responsive-modals-and-theme.spec.ts --repeat-each=3` — passed (**9/9** across 3 consecutive repeats).
- `npm run test:e2e` — passed (**12/12** Chromium E2E tests in `59.6s`).

## What Could NOT Be Verified

- GitHub Actions `ubuntu-latest` CI re-run (will run automatically after pushing to `origin/feat/navigation-shell`).

## Summary for reviewer

- Fixed CI E2E animation race in `e2e/responsive-modals-and-theme.spec.ts` where `ScoreEntryModal` bounding boxes were measured mid-flight during `sm:animate-sheet-up` + `sm:animate-page-enter`.
- Added `waitForSettledLayout(page)` (waiting only on running finite `document.getAnimations()` effects plus RAF frames) and paired `Promise.all` `boundingBox()` reads across all layout alignment checks in Tests 1–3.
- No production source files or persisted data schemas were modified.
- Local verification passed after the edit: `eslint`, `tsc -b`, Vitest (`69` files, `625` tests), production `vite build`, `responsive-modals-and-theme.spec.ts --repeat-each=3` (`9/9`), and full Playwright `test:e2e` (`12/12`).

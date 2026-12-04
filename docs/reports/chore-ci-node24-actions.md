# Chore Report: Upgrade GitHub Actions to v7 & Bump `.nvmrc` to Node 24 LTS

## What Changed

- **`.github/workflows/ci.yml`**:
  - Upgraded `actions/checkout@v4` -> `actions/checkout@v7` in both `lint-and-test` and `build` jobs.
  - Upgraded `actions/setup-node@v4` -> `actions/setup-node@v7` in both jobs (still reading `node-version-file: ".nvmrc"`).
  - Upgraded `actions/upload-artifact@v4` -> `actions/upload-artifact@v7` in the `build` job.
- **`.nvmrc`**:
  - Bumped Node.js version pin from `20` to `24` (current Active/Maintenance LTS, matching `@types/node` `^24.10.1`).

## Why

GitHub Actions runners deprecated the Node.js 20 runtime and emitted annotations forcing `actions/checkout@v4` and `actions/setup-node@v4` onto Node.js 24, while Node 20 itself is past end-of-life. Updating to the `@v7` action majors and Node 24 LTS removes those deprecation annotations cleanly without touching application source or `package.json`.

## What Was Verified

- `npm run lint`: passed (`eslint .`, 0 errors, 0 warnings).
- `npx tsc -b`: passed (0 errors).
- `npm test -- --run --maxWorkers=1`: all 82 test files and 731 tests passed on local Node `v22.22.3`.

## What Could NOT Be Verified

- Live GitHub Actions execution on Node.js 24 LTS and Playwright E2E on Ubuntu runners with `@v7` actions (local machine runs Windows with Node `v22.22.3`; verified directly by the CI run triggered on this PR).

## Summary for Reviewer

Upgrades `actions/checkout`, `actions/setup-node`, and `actions/upload-artifact` from `@v4` to `@v7` in `.github/workflows/ci.yml` and bumps `.nvmrc` from `20` to `24` (Node 24 LTS). Resolves the GitHub Actions Node 20 runner deprecation annotations cleanly while leaving `package.json`, build scripts, and client runtime untouched. `npm run lint`, `npx tsc -b`, and all 82 Vitest files (731 tests) pass locally.

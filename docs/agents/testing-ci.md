# Testing and CI guide

> Moved from the root [AGENTS.md](../../AGENTS.md), kept here to keep that file short. Scope: tests and CI workflows.
> The root file still applies. Where a rule below says "this file", it means AGENTS.md and its guides.

## Test Structure

```mermaid
flowchart TD
    A[tests/] --> N[native/ - native API unit tests, *.test.ts, and type-level tests, *.test-d.ts]
    A --> M[migrator.test.ts, migrator-contract.test.ts, dialect-boundary.test.ts, package-exports.test.ts - entries, guards and the 1.x migrator contract]
    A --> I[integration.test.ts - live CUBRID tests, npm run integration]
    A --> F[faults.test.ts - fault injection, npm run integration:faults]
```

### Testing Approach

- **Unit tests** (`npm test`) use fake clients in place of `cubrid-client` and check the generated SQL (`toSQL()`), bound values and row decoding. `tests/native/*.test-d.ts` are type-level tests that Vitest checks with `tests/native/tsconfig.json`. Unit tests are not database evidence.
- **Integration tests** — `tests/integration.test.ts`, run by `npm run integration` against a real CUBRID server and in the **Live CUBRID 11.4** CI job; it fails rather than skips without a database. It covers the native API.
- **Fault-injection tests** — `tests/faults.test.ts`, see [Real CUBRID integration tests](../../AGENTS.md#real-cubrid-integration-tests).

### Coverage

- Threshold: 95% for statements, branches, functions and lines over `src/**/*.ts` (`vitest.config.ts`), enforced by `vitest run --coverage` in CI
- Runner: Vitest with the v8 provider (`@vitest/coverage-v8`)

## CI/CD

### Main workflows

| File | Trigger | Purpose |
|---|---|---|
| `.github/workflows/ci.yml` | Push to main, PRs to main | A docs-only PR runs `git diff --check`; any other change runs Biome lint (`npm run lint`), the foreign-dialect boundary check, type check, build, unit tests with coverage, the drizzle-orm floor, live CUBRID 11.4 tests, fault-injection tests and packed live tests on CUBRID 11.4 and 11.2, and packed-package checks; the Release PR also runs the TypeScript Cookbook recipes on live CUBRID. The `CI gate` job fails when a selected job did not pass |
| `.github/workflows/pr-title.yml` | PR opened, edited or updated | Checks the PR title is a Conventional Commit |
| `.github/workflows/release-please.yml` | Push to main, manual | Opens or updates the reviewed Release PR; never tags or publishes |
| `.github/workflows/publish.yml` | Push of a `v*` tag (pushed by a maintainer) | Runs type check, unit tests, lint and the boundary check; builds and packs the tarball once and tests that file with live CUBRID 11.4 and 11.2, a Node 18 consumer and the TypeScript Cookbook recipes; then publishes it to npm (only a version higher than npm's `latest`) and creates the GitHub Release ([release process](../RELEASE_PROCESS.md)) |

### CI Matrix

- **Unit** (typecheck, build, Vitest coverage): Node.js 20, 22 and 24
- **Lint and format** (Biome, foreign-dialect boundary on `src`): Node.js 22
- **Lowest supported `drizzle-orm`** (typecheck, build, Vitest): Node.js 22
- **Live CUBRID** (source tree): Node.js 22 and 24 × CUBRID 11.4, with the image pinned by digest
  and the server version checked against `CUBRID_TEST_EXPECT_VERSION`. Server
  versions other than 11.4 and 11.2 are not tested.
- **Fault injection**: Node.js 22 × CUBRID {11.4, 11.2}, each in a container of its own
- **Packed-package consumer** (CJS and ESM imports and declarations of the built tarball, and its CommonJS live smoke test on CUBRID 11.4): Node.js 18 (latest) × {lockfile peers, peer floors}, and Node.js 18.0.0 × peer floors
- **Packed package on live CUBRID**: CUBRID {11.4, 11.2} × {lockfile peers, peer floors}, each image pinned by digest
- **Cookbook recipes on live CUBRID**: the Release Please Release PR only

See `docs/CI_VALIDATION.md` for which jobs run on which changes.

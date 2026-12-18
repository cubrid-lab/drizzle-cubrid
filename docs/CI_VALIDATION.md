# CI validation lanes

The repository separates developer-tool tests, published-package runtime compatibility, and real CUBRID database validation. This page describes what the current `.github/workflows/ci.yml` **actually checks**, not release capabilities that have not been implemented.

## Pull request checks

| Change type | CI work | What the result demonstrates |
| --- | --- | --- |
| Markdown/documentation-only PR | Diff classification, `git diff --check`, `CI gate` | Text and whitespace validation only; no package or database behavior was exercised |
| Source code, dependency, CI, toolchain or ambiguous PR | Biome lint and format check (`npm run lint`, Node 22, plus a misformatted-file probe that must fail), foreign-dialect boundary check on `src` and on the packed tarball (`scripts/check-dialect-boundary.mjs`), Node 20, Node 22 and Node 24 typecheck/build/Vitest coverage, lowest supported `drizzle-orm` typecheck/build/Vitest (Node 22), live CUBRID 11.4 tests on Node 22 and Node 24 (`npm run integration`, no skipped tests allowed), CUBRID 11.4 and 11.2 fault-injection tests (`npm run integration:faults`, each in a `docker run` container of its own, no skipped tests allowed), Node 22 npm packaging, the same live tests on the packed tarball installed in a clean consumer with the lockfile peers and with the peer floors, on CUBRID 11.4 and on 11.2 (`scripts/packed-live.mjs`), Node 18 clean packed-package consumers on the latest Node 18 with the lockfile peers and with the peer floors, and on Node 18.0.0 with the peer floors: ESM/CJS exports (`scripts/packed-exports-smoke.cjs`), a type check of the declarations (`scripts/packed-types-check.mjs`) and the CommonJS live smoke test on CUBRID 11.4 (`scripts/packed-live-cjs.cjs`), on the Release Please Release PR only the TypeScript Cookbook recipes on the packed tarball (the workflow and commit `publish.yml` pins), `CI gate` | Runtime and package compatibility with declared locked peers, and the behavior covered by the live CUBRID 11.4 and 11.2 tests |
| Push to `main` | Full runtime and packaging jobs | Ensures main does not rely on a docs-only shortcut |

Independent security workflows are not replaced by the docs-only classifier. A documentation-only PR does not disable any security policy or release preflight.

## Fixed Node.js support contract

`drizzle-cubrid@1.x` must retain the Node 18 minimum throughout the 1.x generation. We use newer Node 20/22/24 toolchains for Vitest and development dependencies, and a **separate Node 18 job** for the actual packed npm package. Clean Node 18 consumers install the packed tarball with the precise `drizzle-orm` and `cubrid-client` peer versions resolved in the candidate lockfile, and with the floors of the peer ranges the tarball declares, on the latest Node 18 and, with the floors, on Node 18.0.0, the lowest release `engines.node` admits. Each checks both CommonJS `require()` and ESM `import()`, including creation of a representative table/collection column, type-checks the declarations, and writes and reads through the installed package on a live CUBRID 11.4 server. The release gate in `publish.yml` still runs its Node 18 consumer with the lockfile peers only, offline. A green Node 22 build alone is **not** Node 18 compatibility evidence.

## Coverage and database proof

The current Vitest configuration enforces **95%** for statements, branches, functions and lines. The threshold is not reduced or marked optional just to make CI pass. The Node 18 consumer job is separate from Vitest coverage.

The live suite (`tests/integration.test.ts`) runs against CUBRID 11.4 on the source tree and against CUBRID 11.4 and 11.2 on the packed tarball, and covers the behavior its test names describe (transactions, joins, write metadata, relational queries with `with`, collections, binding modes, date and time columns, replacements for refused SQL). It also covers DDL inside a transaction (rollback, catalog visibility, autocommit) and the `drizzle-cubrid/native/migrator` applier ([ADR 0009](adr/0009-cubrid-native-migrations.md)). Unit and packaging jobs are not database evidence, and nothing in CI verifies server versions other than 11.4 and 11.2, catalog reflection, schema diffing or `ALTER` generation. The fault-injection suite (`tests/faults.test.ts`) runs in its own job (`fault-cubrid`) because it restarts the database server and broker, pauses the container and kills CAS processes: a `services:` container would not survive that reliably, and the shared live suite must not be disturbed. The job runs once per server version (11.4 and 11.2), starts the pinned image with `docker run`, passes its name as `CUBRID_TEST_CONTAINER`, and applies the same every-test-must-run-and-pass check (`scripts/check-live-results.mjs`); the tests fail rather than skip when `CUBRID_TEST_HOST`, `CUBRID_TEST_CONTAINER` or the Docker CLI is missing. Most faults are injected by an in-test TCP proxy (`tests/support/fault-proxy.ts`) that resets, stalls or refuses connections, or cuts a connection at a chosen CAS request such as COMMIT; Docker is used only where the server itself has to fail. It takes about a minute. The real-database test work is tracked in [issue #164](https://github.com/cubrid-lab/drizzle-cubrid/issues/164), with its own actual versions, SQL assertions and nonzero test counts. The final release candidate must complete that verification before database behavior is advertised as supported.

## Release gate

`.github/workflows/publish.yml` runs on a `v*` tag. It checks that the tag matches `package.json` and packs the tarball once. The live suite installs it with the lockfile peers and peer floors on CUBRID 11.4 and on CUBRID 11.2. The Node 18 consumer checks the CJS and ESM entry points. A commit-pinned TypeScript Cookbook workflow checks the same archive's SHA-512, then runs first-connection and order recipes on CUBRID 11.4 with reviewed peers. Typecheck, unit tests, lint and the foreign-dialect boundary run alongside these checks.

Publication requires each job to succeed. It checks the downloaded tarball's SHA-512 and version against the original package and tag, refuses a version that is not higher than npm's current `latest` dist-tag or whose registry query fails ([latest dist-tag guard](RELEASE_PROCESS.md#the-latest-dist-tag-guard)), then runs `npm publish <tarball>`. The job summaries and `release-live-evidence-*` artifacts record the package and server versions, image digest, Git SHA, tarball integrity and live test counts. [What is verified](COMPATIBILITY.md#what-is-verified-and-what-is-not) · [TypeScript Cookbook](https://github.com/cubrid-lab/cubrid-cookbook-typescript)

## Dependency audit

The `audit` job of **Security Scans** (`.github/workflows/security.yml`) runs on
every pull request, on each push to `main` and every Monday at 02:00 UTC. It
fails on a **high or critical** npm advisory in what a user installs with
drizzle-cubrid, and on nothing else:

- `npm audit --omit=dev --audit-level=high` covers the runtime
  `dependencies`. The package has none today, so this step checks nothing
  until one is added.
- `node scripts/check-audit.mjs` covers the peers, `drizzle-orm` and
  `cubrid-client`, at the versions in `package-lock.json`, and whatever they
  need. `--omit=dev` cannot: the peers are locked as `devDependencies`, so it
  leaves them out. The script reads `npm audit --json --package-lock-only`,
  names the packages it audited in the log and fails on a finding, on an npm
  error and on a peer missing from the lockfile. It is tested by
  `tests/check-audit.test.ts`.

Advisories in development tooling (Vitest, tsup, Biome and what they pull in)
and moderate or low ones do not fail the job; Dependabot proposes their
updates. The audit covers the locked peer versions only, not every version a
peer range admits (the `drizzle-orm` floor, 0.44.1, has a high advisory that
the locked version does not). A new advisory can turn the weekly run on `main` red
without any change in the repository; that is the job working.

The job is **not** a required status check: the `main` ruleset requires only
`CI gate` and `title`, and making `audit` required is a repository setting
for the maintainer. Until then a red audit does not block a merge by itself.
Do not merge or release while it is red.

**When an advisory cannot be fixed** (no patched version, or the fix is
outside a peer range): open an issue with the advisory ID, the affected
package and path, whether drizzle-cubrid reaches the vulnerable code, and the
options (wait, raise the peer floor, replace the dependency). The maintainer
decides. The job stays red meanwhile: there is no allowlist, and the gate is
not weakened with `|| true` or `continue-on-error`. An exception, if the
maintainer approves one, is a reviewed change that names the advisory and the
issue and is removed when a fix is released: to `scripts/check-audit.mjs` for
a peer; for a runtime dependency, to both the `npm audit --omit=dev` step of
`security.yml`, which has no exception mechanism of its own today, and
`scripts/check-audit.mjs`, which checks runtime dependencies too.

`publish.yml` runs no audit of its own. For a release, the audit is the
`audit` run on the Release PR's head commit and, before tagging, the run on
the merge commit that the push to `main` starts, since the squash merge can
include changes the Release PR head did not ([Release process](RELEASE_PROCESS.md#releasing),
steps 2 and 6).

## Merge discipline

The `CI gate` fails if change classification is broken or if a **selected** job fails, is cancelled, is missing or is skipped. The docs-only route is limited to pull requests whose tracked changes are all documentation paths; changing a workflow, source code, dependency, `.nvmrc` or another unknown path runs the full validation. Registry publishing is gated as in [Release gate](#release-gate); supported database versions beyond CUBRID 11.4 and 11.2 require separate verification.

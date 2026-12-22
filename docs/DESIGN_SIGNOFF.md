# Design sign-off and TDD acceptance plan

> **Status: partly signed off (maintainer decision, 2026-12-08).** The maintainer signed the design-first, project setup, Node 18 and TDD-contract items that have evidence; each checked box below names its evidence. Unchecked boxes in those sections have no evidence yet and stay open, by the same decision. The CUBRID-only final acceptance items are signed on the 1.0 candidate, not now. ADR 0001 (release governance) and the native architecture ADR 0003 were accepted on 2026-11-13 (#225), and ADR 0002, 0004, 0005, 0006, 0008, 0009 and 0010 on 2026-11-20 ([#260](https://github.com/cubrid-lab/drizzle-cubrid/pull/260)). Accepting an ADR approves its direction, not this checklist.
>
> **Evidence used.** [CI run 47836362676](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47836362676) on `main` at `5875e1e` (2026-12-07): every selected job passed (lint and format, boundary, Node 20 and 22 type check, build and coverage, lowest `drizzle-orm`, live CUBRID 11.4, CUBRID 11.4 fault injection, packed package, Node 18 packed consumer, packed live suite with locked and floor peers, CI gate). [publish run 47805289930](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47805289930) for the `v0.3.3` tag (2026-12-07): every release gate passed before `Publish the tested tarball`, including the Node 18 consumer, the release candidate on live CUBRID 11.4 with locked and floor peers, and the Cookbook recipes. A local run on 2026-12-08 at the same commit, from `npm ci` in a fresh worktree on Node 24.14.0 and npm 11.9.0: `npm run lint`, `npm run typecheck` and `npm run build` passed, and `vitest run --coverage` passed 924 tests in 36 files with no type errors (statements 99.14%, branches 96.65%, functions 99.69%, lines 99.6%).

## 1.0.0 release candidate verification

[Release PR #322](https://github.com/cubrid-lab/drizzle-cubrid/pull/322) passed
[CI run 48249138866](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48249138866)
on 2026-12-09 for PR head `989be5f19d81a4fbc510445363567ac0b89c7513`.

This run covers that commit only. It is based on #332 and does not contain
#331, #333, #334, #335 or #336, which are already on `main`: the 1.0.0 release
notes, the note that logged statements include their bound values, the
dependency audit gate, the updated release notes and the identifier-escaping
tests. The next section records a run on a later head of #322; check that
head against the current one before merging.

- The foreign-dialect guard passed for the source and the packed ESM,
  CommonJS and declarations with an empty baseline. The packed consumer
  checks covered legacy import rejection and the retained native aliases.
- The packed consumers passed on Node 18 with the locked peers and on
  Node 18 and 18.0.0 with the floor peers (`cubrid-client@1.7.1` and
  `drizzle-orm@0.44.1`). The floor jobs also passed their CommonJS smoke
  tests on CUBRID 11.4.
- The live and fault-injection checks passed, including packed runs with
  both peer sets on CUBRID 11.4 and 11.2. The Cookbook jobs verified and
  installed the exact tarball, then passed the minimum and current peer
  runs in both Asia/Seoul and America/New_York using Cookbook revision
  `a59dcbed6209114fa91f124c86a680f8d44b7d17`.

The [migration guide](MIGRATING_FROM_0X.md#transactions-on-a-client-without-transaction)
covers the manual transaction fallback, and the [1.0.0 release notes](releases/v1.0.0.md)
describe the legacy removal. The release notes were added by #331 after the
commit above, so the run did not check them. These results are evidence for the maintainer
review of #155 and #192. Maintainer sign-off and the tag's publish workflow
remain separate release steps.

### Run on the updated head of Release PR #322

[CI run 51046507290](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/51046507290)
passed on 2026-12-22 for the head of #322 `a19f4617c2cb79beb8c5d7f07b1287d471165489`. That head is the
release commit merged with `main` at `cfe3e6f`, so it contains the 1.0.0 release
notes after #331 and #346 (`cubrid-client` 1.7.2 as the locked peer), the
dependency audit gate, the Node 24 lanes of #345 and the compatibility updates
up to #349. It is a pull request run, not a run on `main`.

- Every job of the run passed and the `CI gate` succeeded. The `audit` job, the
  Security Scans, CodeQL and the pull request title check passed as well.
- Read in the job logs: 841 unit tests passed on Node 24 (the Node 20 and 22
  jobs also passed); the source live suite on CUBRID 11.4 on Node 24 passed
  171 of 171; the packed live suite on CUBRID 11.2 with the locked peers passed
  171 of 171; fault injection on CUBRID 11.2 passed 20 of 20. The other
  packed live lanes on 11.4 and 11.2 with the locked and floor peers, the
  fault-injection job on 11.4, the Node 18 and 18.0.0 packed consumers and
  the Node 22 live suite are recorded by their job result (success) only.
- The Cookbook recipes (revision `a59dcbed6209114fa91f124c86a680f8d44b7d17`)
  passed in all four combinations of the minimum and current peer runs and
  the Asia/Seoul and America/New_York time zones, against the packed
  candidate. In the log read (current peers, Asia/Seoul) the Cookbook used the
  published `cubrid-client` 1.7.1 as its companion, not 1.7.2.

If #322 is regenerated or updated again, this record is for the head above
only: compare it with the head that is merged and repeat the run if they
differ. Maintainer sign-off, the checks before tagging (the provenance check,
the similarity scan and the `audit` job on the merge commit) and the tag's
publish workflow remain separate release steps.

## CUBRID-only final acceptance (mandatory, not yet passed)

**Maintainer decision (2026-12-08):** these boxes are signed on the 1.0
candidate, after #192 removes the legacy entry. None is checked now.

- [ ] All SQL, schema/table/column builders, sessions, transaction classes, type codecs and migrations are independently CUBRID-native. No MySQL, MariaDB, PostgreSQL, SQLite, SingleStore, PlanetScale or other foreign database implementation is imported, subclassed, delegated to or repurposed.
- [ ] No foreign-dialect SQL generation, string translation, legacy migration fallback, `mysql-core` alias, `dialect: 'mysql'`, or `mode: 'planetscale'` remains in the native source, examples or public exports.
- [ ] A **failing-on-regression** static guard inspects production source plus packed ESM/CJS and emitted TypeScript declarations; negative tests prove it detects banned foreign-dialect imports and aliases (cross-cutting issue [#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)).
- [ ] Drizzle is reused only through its **database-neutral** modules, and `cubrid-client` only at the CUBRID driver boundary. This is not public primitives only: drizzle-orm has no public dialect API, so the dialect also relies on the `@internal` drizzle-orm protocols that [ADR 0007](adr/0007-drizzle-extension-boundary.md) decision 2 lists, all reached through `src/native/internal.ts` and checked against the supported drizzle-orm range. A drizzle-orm release can change them without a SemVer signal. Upstream Drizzle transitive packages are not automatically forbidden. *(Reworded by maintainer decision, 2026-12-08: it used to say only verified **public** primitives are reused, which the dialect cannot meet.)*
- [ ] Real CUBRID 11.4 SQL and result verification demonstrates correctness independent of a static import ban (#164/#181). Unsupported native behavior rejects clearly instead of falling back to another DB.
- [ ] Current legacy 0.x imports are treated as **unresolved blockers**, not grandfathered acceptance; do not delete them without tested native replacements or claim a completed migration.

This mandate applies even if a foreign-dialect compatibility path would make an individual test pass. It is a product requirement, not optional simplification.

## Project setup prerequisite

**ADR 0005 and the development setup guide** were merged as Proposed in #168 (ADR 0005 accepted 2026-11-20, #260); check [the setup documentation](DEVELOPMENT_SETUP.md) and the manifest/CI before checking these boxes.

- [x] **Clean checkout verified:** language-native runtime/compiler and tooling are selected with a documented developer versus published consumer support distinction.
  *Evidence:* [DEVELOPMENT_SETUP.md](DEVELOPMENT_SETUP.md) (Node 22 development, Node 18 consumers), `.nvmrc`, `engines.node`; CI installs with `npm ci` on a clean runner ([CI run 47836362676](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47836362676)), and the local run above started from `npm ci` in a fresh worktree.
- [x] **Dependency resolution verified:** npm lockfile, Drizzle peer dependencies and published driver compatibility resolve without undocumented replacement, incompatible versions, or incorrect import paths.
  *Evidence:* the lockfile peers and the peer floors both install and pass the packed live suite on CUBRID 11.4 (`Packed package on live CUBRID 11.4`, locked and floor peers), and `Lowest supported drizzle-orm` type-checks, builds and tests the `drizzle-orm` floor ([CI run 47836362676](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47836362676); [COMPATIBILITY.md](COMPATIBILITY.md)).
- [x] **Read-only setup checks executed:** record **actual** build/type/lint/unit results, not command examples; all known missing config/scripts have explicit blockers.
  *Evidence:* the results recorded under **Evidence used** at the top of this file.
- [x] **Real DB harness decided:** identify a disposable real CUBRID service and concrete test selection, or mark missing harness as blocked. A Docker healthcheck, fake broker or zero/fully skipped suite is not evidence.
  *Evidence:* `tests/integration.test.ts` against a disposable `cubrid/cubrid:11.4` container pinned by digest, failing without `CUBRID_TEST_HOST`; `scripts/check-live-results.mjs` fails the job on zero, failed or skipped tests (`Live CUBRID 11.4`, [CI run 47836362676](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47836362676)). The same gate applies to the CUBRID 11.2 lanes (packed live suite and fault injection, image pinned by digest) ([COMPATIBILITY.md](COMPATIBILITY.md#cubrid-server-versions)).
- [x] **External package consumer planned:** packed ESM/CJS/TypeScript npm consumer checks, with release preflight separate from initial setup.
  *Evidence:* `scripts/packed-exports-smoke.cjs`, `scripts/packed-types-check.mjs` and `scripts/packed-live.mjs` run on the packed tarball in CI, and again in `publish.yml` on the tag's tarball before publishing ([publish run 47805289930](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47805289930)).
- [ ] **Repository developer guidance consistent:** README, CONTRIBUTING, AGENTS, tooling and CI refer to commands that actually exist and do not silently raise the supported runtime floor.
  *Open:* [DEVELOPMENT_SETUP.md](DEVELOPMENT_SETUP.md) still says an external TypeScript consumer check is "not yet established as an automated check" although `scripts/packed-types-check.mjs` runs in CI, still names `examples/migration/drizzle.config.ts`, which #193 deleted, and its last exit criterion points at draft PR #166.
- [ ] **Maintainer approval recorded** for ADR 0005 and any associated npm peer ranges, Node.js engines, TypeScript API and CI compatibility, dependency or CI changes.
  *Open:* ADR 0005 (#260) and the Node engine (ADR 0006) are approved. On 2026-12-08 the maintainer decided the 1.0 peer ranges: `cubrid-client` `>=1.7.1 <2.0.0` (replacing `>=1.5.0`) and `drizzle-orm` `>=0.44.1 <0.46.0` ([ADR 0008](adr/0008-prepared-queries-and-streaming.md), [ADR 0007](adr/0007-drizzle-extension-boundary.md#status-notes)); `package.json` declares `cubrid-client` `>=1.7.1 <2.0.0` on `main` for the 1.0 candidate, after a lockfile-1.7.1 CI run passed on 11.4 and 11.2; not released. Constructors of exported classes are outside SemVer ([ADR 0001](adr/0001-release-governance.md#status-notes)); the rest of the 1.0 TypeScript API is not yet approved (#155).

These are **not completed** merely because the files are written. If setup is blocked, fix or explicitly scope it in a separate reviewed task before claiming the design is ready for implementation.

### Node.js 18 through every stable 1.x release

- [x] All planned `drizzle-cubrid@1.x` releases retain `engines.node >=18`; the Node 22 development toolchain is not a reason to raise that floor.
  *Evidence:* accepted [ADR 0006](adr/0006-node-18-support-through-1x.md) (#260); `engines.node` is `>=18.0.0` in `package.json`.
- [x] Verify **packed adapter ESM/CJS runtime on Node 18** with the lockfile `cubrid-client@1.x` and `drizzle-orm` peer versions; TypeScript/Vitest running on Node 22 is a separate test tier.
  *Evidence:* `Node 18 packed-package consumer` ([CI run 47836362676](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47836362676)) and `Node 18 consumer of the release candidate` ([publish run 47805289930](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47805289930)), both with the lockfile peers.
- [ ] Verify **packed adapter ESM/CJS runtime on Node 18** with the floors of the supported `cubrid-client@1.x` and `drizzle-orm` peer ranges.
  *Evidence pending maintainer sign-off:* the [1.0.0 release candidate checks](#100-release-candidate-verification) passed on both Node 18 lanes with the peer floors. The tag's publish workflow tests Node 18 with the lockfile peers.
- [x] The CI design prevents a Node 18 failure from hiding modern-Node results, and release gates fail closed if Node 18 consumer evidence is missing.
  *Evidence:* `node18-consumer` is a job of its own in `ci.yml`, separate from the Node 20, 22 and 24 jobs; `CI gate` fails when a selected job is missing, skipped, cancelled or failed; the publish job in `publish.yml` needs `node18-consumer`.
- [x] Node 18 removal is **a future 2.0 MAJOR consideration only**, requiring reviewed migration notes and an independent compatibility decision. See [ADR 0006](adr/0006-node-18-support-through-1x.md).
  *Evidence:* accepted ADR 0006 (#260).

## Design-first gate

Before implementation changes are treated as approved, establish each of the following in reviewed project documentation and link the evidence. Check only when genuinely resolved, not merely because this template exists.

- [x] **Boundaries and interfaces:** owned layer, public API, language-native patterns, tested public dependency interfaces, version and compatibility requirements.
  *Evidence:* accepted ADR 0003 and ADR 0007; `CubridNativeClient` in `src/native/session.ts` as the driver boundary; [NATIVE_API.md](NATIVE_API.md); [COMPATIBILITY.md](COMPATIBILITY.md) for peer and server versions.
- [x] **Protocol/SQL contract:** CUBRID-specific wire/query semantics, supported and unsupported behaviors, parameter/result mapping, resource lifetimes.
  *Evidence:* [NATIVE_API.md](NATIVE_API.md) (Binding, Errors and refusals, Results, Not supported, Known CUBRID behaviors), [ADR 0008](adr/0008-prepared-queries-and-streaming.md) for prepared queries and stream lifetimes; pinned by `tests/native/*.test.ts` and the live suite on CUBRID 11.4.
- [x] **State and failure model:** connection/session/transaction/statement states, cancellation, retries, ambiguous outcomes and cleanup.
  *Evidence:* [NATIVE_API.md](NATIVE_API.md) Transactions, Failures and Streaming (abort and early exit); `tests/faults.test.ts` in the `CUBRID 11.4 fault injection` job ([CI run 47836362676](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/47836362676)).
- [x] **Data types and precision:** NULL, signed integers, exact numeric, text, date/time, collections, binary/LOB and errors.
  *Evidence:* the column builders and codecs in [NATIVE_API.md](NATIVE_API.md#column-builders) with their refusals (BLOB and CLOB are documented as not supported); live round trips on CUBRID 11.4 (`drizzle-cubrid/native column types round-trip through their codecs`, `DATETIME, TIMESTAMP, DATE and TIME columns round-trip`, collection and binding tests in `tests/integration.test.ts`).
- [ ] **Schema/migration contract (where applicable):** CUBRID DDL, introspection, reversible behavior, destructive change guardrails.
  *Open:* ADR 0009 and [MIGRATIONS.md](MIGRATIONS.md) define the SQL-file migrator. Its 1.0 stability contract, and that of `generateInitialMigration()` (stable in meaning, not bytes), was decided on 2026-12-08 ([ADR 0009](adr/0009-cubrid-native-migrations.md#status-notes)); [MIGRATIONS.md](MIGRATIONS.md#stability-in-1x) states it and `tests/migrator-contract.test.ts`, `tests/native/migrator.test-d.ts` and a live test on the tables drizzle-cubrid 0.4.0 wrote pin it. Catalog introspection and `ALTER` generation do not exist, so the box stays open.
- [ ] **Security and operations:** credentials/log redaction, timeout limits, resource bounds, cancellation behavior and diagnostics.
  *Open:* see [Security and operations sign-off](#security-and-operations-sign-off-10-candidate) below, which records what is verified and what is not. Logged statements are not redacted; [NATIVE_API.md](NATIVE_API.md#logging) and [SECURITY.md](../SECURITY.md) state it, and whether 1.0 needs a redaction option is not decided.
- [x] **Verification design:** red/green cases (below), real CUBRID versions, non-vacuous failure gate, independent JDBC semantic comparison when appropriate.
  *Evidence:* signed by the maintainer on 2026-12-08 on [CI run 48010092747](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48010092747) on `main` at `e6f9c69`: every selected job passed, including the live suite on CUBRID 11.4, fault injection on 11.4 and 11.2, and the packed live suite on 11.4 and 11.2 with the lockfile and the floor peers; `scripts/check-live-results.mjs` fails each live job on zero, failed or skipped tests.
- [ ] **Release readiness:** published package and supported consumer matrix, reviewed release notes, stable 1.0 exit conditions.
  *Open:* belongs to the 1.0 candidate.
- [x] **Upstream feasibility:** independently verify third-party ORM public extension APIs and unsupported methods before committing to architecture.
  *Evidence:* [NATIVE_FEASIBILITY.md](NATIVE_FEASIBILITY.md) and accepted ADR 0007 (#156, closed); the boundary check holds the native entry to zero findings (`npm run check:boundary`).
- [ ] **Review approval:** maintainers explicitly approve the language-native architecture ADR, test contract and open blockers; no speculative sign-off.
  *Open:* ADR 0003 is accepted (#225) and four of the five test contracts below are signed, but the open boxes in this file remain.

The PR/issue must distinguish **decided**, **proposed**, **blocked**, and **requires live verification**. If a significant feasibility constraint prevents the proposed direction, update the ADR and its alternatives before implementing a workaround.

## Security and operations sign-off (1.0 candidate)

What was checked for the **Security and operations** box above, recorded on
2026-12-09 on `main` at `a3aed7b`. *Verified* means the evidence named in
the row exists and was looked at; it is not the maintainer's sign-off, and
the box stays unchecked until the maintainer signs it or rejects it with a
reason. *Open* means there is no evidence or something is missing.
[SECURITY.md](../SECURITY.md) (supported versions and reporting) was
completed in [#317](https://github.com/cubrid-lab/drizzle-cubrid/pull/317).

| Area | What drizzle-cubrid does | Evidence | Status |
| --- | --- | --- | --- |
| Credentials | The adapter takes no connection settings: `drizzle(client)` gets a client that cubrid-client built, and `drizzle({ connection })`, `drizzle({ client, connection })` and URL strings are refused. Credentials stay in the caller's `createClient()`/`createPool()` call. | `src/native/db.ts` and `src/native/session.ts`; `tests/native/select.test.ts` (the `connection` and URL forms are refused); `scripts/packed-exports-smoke.cjs` asserts that `drizzle({ client, connection })` throws, on Node 18 in CI | Verified |
| Values in logs | With `logger: true` or a custom `Logger`, every statement is logged **with its bound values** (`CubridSession` calls `logQuery(sql, params)`; drizzle-orm's `DefaultLogger` prints the values). There is no redaction option. Without a logger nothing is logged. | `src/native/session.ts`; `drizzle-orm/logger.js`; the `logger` tests in `tests/native/dml.test.ts` pin the SQL and unredacted values a logger receives under both bindings, that `logger: true` prints the values with `console.log`, and that nothing is written to the console without a logger. Documented in [Logging](NATIVE_API.md#logging) and [SECURITY.md](../SECURITY.md) | Behavior verified and documented. **Open:** whether 1.0 needs a redaction option is not decided |
| Values in errors | Driver errors are passed through unchanged, with their code, kind and cause; what they contain is cubrid-client's. One exception: when a statement of a relational query with `with`, read in one snapshot, fails, the driver's `TransactionError` is converted to the matching `QueryError` subclass, with the original kept as `transactionError` (`asQueryError` in `src/native/session.ts`). A failed migration's `CubridMigrationError` repeats up to 200 characters of the failing statement in its message and the whole statement in `statement.sql`. | `src/native/session.ts`; `src/native/migrator.ts`; [MIGRATIONS.md](MIGRATIONS.md#failure-and-recovery) | Verified for drizzle-cubrid's own errors. Whether cubrid-client's errors include bound values was not checked here |
| Timeouts | The adapter sets no timeout of its own and never retries. Read, connection and pool timeouts are cubrid-client's options. A lock wait ends at the first of the server's `lock_timeout`, the client's `lockTimeout` and the client's `readTimeout` (the fault test sets `lockTimeout: -1` and `readTimeout: 1000` and gets `ReadTimeoutError`). The same bounds apply to `migrate()`'s statements, which otherwise wait without limit, since `lock_timeout` is unlimited by default and `readTimeout` is off by default. | [Failures](NATIVE_API.md#failures); fault-injection tests `rejects with ReadTimeoutError …` and `lock timeouts and deadlocks inside db.transaction()` in `tests/faults.test.ts`, passed on CUBRID 11.4 and 11.2 in [CI run 48234812019](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48234812019); [MIGRATIONS.md](MIGRATIONS.md) | Verified |
| Resource bounds | Relational queries send related keys in chunks of 1,000. `iterator()` passes `fetchSize` and `consumerTimeout` to cubrid-client and refuses values outside their ranges. A query that is awaited, rather than streamed, loads all its rows into memory, with no limit from the adapter. A stream past the pool's size rejects with a pool timeout instead of hanging. | [How it loads](NATIVE_API.md#how-it-loads), [Streaming](NATIVE_API.md#streaming); live test `rejects the first read of a stream beyond the pool max with pool-timeout, not a hang` | Verified; the unbounded awaited result is documented behavior, not a limit |
| Cancellation | Only `iterator()` takes an `AbortSignal`: aborting makes the next read reject, closes the cursor and releases the connection. A server reply that is already awaited is not interrupted, so a stalled reply holds the connection until it arrives or `readTimeout` (off by default) ends it. An awaited query cannot be cancelled by the adapter; `readTimeout` is the only bound. | live test `stops a stream with an AbortSignal and releases its connection`; [Streaming](NATIVE_API.md#streaming) | Verified |
| Diagnostics after a failure | When a transaction callback throws, its own error is rethrown and cubrid-client's error, with `outcomeUnknown`, is attached as `transactionError` (and a failed rollback as `rollbackError`) only when the thrown value is an extensible `Error`; for a frozen error or a non-error value, `outcomeUnknown` is not reachable. `migrate()` says whether the driver confirmed the rollback, and reports the outcome as unknown when it cannot tell. | [Failures](NATIVE_API.md#failures), `tests/faults.test.ts`; [MIGRATIONS.md](MIGRATIONS.md#failure-and-recovery) | Verified |
| Dependencies | No runtime dependency; `drizzle-orm` and `cubrid-client` are peers and are not bundled. `npm audit` on 2026-12-09 at `a3aed7b`, from `npm ci`: 0 vulnerabilities, with and without dev dependencies. Dependabot updates npm and GitHub Actions weekly, and the repository had no open Dependabot alert on 2026-12-09. | `package.json`; `scripts/check-provenance.mjs` (no bundled peer) in CI; `.github/dependabot.yml`; the `audit` job of `.github/workflows/security.yml`, which fails on a high or critical advisory in the runtime dependencies (`npm audit --omit=dev --audit-level=high`) and in the peers at their locked versions (`scripts/check-audit.mjs`, tested by `tests/check-audit.test.ts`), with the policy in [Dependency audit](CI_VALIDATION.md#dependency-audit). Checked locally on 2026-12-09: both steps pass on `main`; with `drizzle-orm` locked at 0.45.1 (high advisory GHSA-gpj5-g38j-94v9, fixed in 0.45.2) `npm audit --omit=dev` passes and `scripts/check-audit.mjs` fails; with `lodash@4.17.20` (high) as a runtime dependency both fail, and as a dev-only dependency both pass | Verified on that date. **Open:** `audit` is not a required status check of the `main` ruleset, so a red audit does not block a merge by itself; making it required is a repository setting for the maintainer. Only the locked peers are audited: the `drizzle-orm` peer range (`>=0.44.1`) admits versions below 0.45.2, which have that advisory, which does not reach drizzle-cubrid's own statements: the advisory is in drizzle-orm's dialect `escapeName()` implementations, and `CubridDialect.sqlToQuery()` (`src/native/dialect.ts`), which renders every query builder and `sql` template (`sql.identifier()` and aliases included), passes its own `escapeName`, `quoteIdentifier`, which doubles an embedded `"`; a plain string passed to `db.execute()` is sent unchanged (`src/native/db.ts`), with no escaping by the adapter; embedded quotes in table and column names are covered by `tests/native/table.test.ts`, `tests/native/dml.test.ts` and `tests/integration.test.ts` (checked 2026-12-09). An application that also uses one of drizzle-orm's own dialects with a `drizzle-orm` below 0.45.2 still has the advisory there |
| Code scanning | CodeQL (`javascript-typescript`) runs on pull requests, on `main` and weekly. No code-scanning alert was open on 2026-12-09. | `.github/workflows/codeql.yml`; CodeQL run on `a3aed7b` passed | Verified on that date |
| Secret scanning | The GitHub API reports secret scanning as disabled for this repository (HTTP 404, 2026-12-09). | GitHub API | **Open:** enabling it is a repository setting for the maintainer |
| Published package | npm trusted publishing from `publish.yml`, environment `production`, after the release gate, with a provenance attestation. The published `drizzle-cubrid@0.4.0` has an SLSA provenance attestation on npm. | `.github/workflows/publish.yml`; `npm view drizzle-cubrid@0.4.0 dist.attestations` | Verified for 0.4.0; 1.0.0 is not published |

## TDD acceptance cases

For each feature or bug: first run a targeted test that fails for the intended reason (**Red**), make the smallest implementation pass (**Green**), refactor under the same tests, and verify live database behavior before claiming compatibility. A red failure log may be summarized truthfully in the PR but need not be committed. The final PR must have green required checks.

| Test contract | Expected observable outcome | First test layer | TDD starting point | Sign-off (2026-12-08) |
| --- | --- | --- | --- | --- |
| Native table + type inference | `cubridTable` and native columns produce CUBRID schema metadata with correct typed nullability | typecheck/tsd-like fixture + snapshot + live DDL | write compile/type and live DDL negative test first | **Signed.** `tests/native/types.test-d.ts`, `tests/native/table.test.ts`, live `creates the table from the declared CUBRID types` |
| Native query compilation | SELECT projection, JOIN, aliases, params and DML generate CUBRID SQL without `mysql-core` | Vitest SQL assertions + real CUBRID | first demonstrate MySQL-derived output violating a specified CUBRID case | **Signed.** golden SQL in `tests/native/select.test.ts` and `tests/native/dml.test.ts`, the live select and DML suites, zero boundary findings for the native entry |
| Driver result mapping | Overlapping column names and NULL-joined rows preserve position; DML uses `execute()` metadata, no guessed generated IDs | fake driver contract + actual select/insert SQL | red alias collision and no `Object.values` assumptions | **Signed.** live `maps joins whose tables share column names by position, with NULLs for unmatched left joins` and `reports AUTO_INCREMENT keys of one-row inserts, keeping a key above 2^53 exact` |
| Transaction scope | Every query uses transaction-bound client; rollback and error propagation never silently escape to autocommit | fake tx client + real DB with two sessions | red illegal cross-client command then green | **Signed.** `tests/native/transaction.test.ts`, live `transactions run on a driver-owned connection (#185)` (concurrent transactions committed and rolled back independently) |
| Migrations and recovery | CUBRID DDL rollback, catalog reflection, unsafe ALTER fail safely; no Drizzle Kit MySQL fallback | migration dry run + isolated CUBRID | verify feasibility before promising migration support | **Open.** No catalog reflection or `ALTER` generation exists. The migrator's 1.0 stability contract was decided on 2026-12-08 ([ADR 0009](adr/0009-cubrid-native-migrations.md#status-notes)) and is stated in [MIGRATIONS.md](MIGRATIONS.md#stability-in-1x), pinned by `tests/migrator-contract.test.ts` |

## Project boundary

**Role:** TypeScript CUBRID dialect for Drizzle.

The native builder must not inherit MySQL SQL generation; `cubrid-client` owns CAS connections and returns real driver metadata. Drizzle has no public dialect extension API; building on its database-neutral modules was shown feasible in [NATIVE_FEASIBILITY.md](NATIVE_FEASIBILITY.md) (#156) and decided in ADR 0007.

## Current state of the former blockers (2026-12-08)

This section used to list #156 (extension feasibility), #157 (schema), #158
(SELECT), #159 (DML), #160 (driver mapping), #161 (transaction scope), #162
(types), #163 (migrations) and #164 (live DB) as blocking. All of them, and
#181 (CUBRID 11.4 live target), are **closed** (2026-11-13 to 2026-11-19).
Their code, tests and ADRs (0007, 0008, 0009, 0010) are evidence for the
review below, not sign-off: no box in this file is checked by them.

Still open:

- [#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192): the
  removal of the legacy entry (ADR 0010, decision 8) is on `main` for the 1.0
  candidate, and the guard's baseline is empty. The [release PR checks
  and release notes](#100-release-candidate-verification) provide evidence
  for final acceptance.
- [#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155): this epic,
  open until the remaining sign-off and the 1.0 removal.

These are outstanding verifications, not proof of failure. Existing code and currently declared support are not silently reclassified as unsupported merely because a test is absent.

## What the maintainer has to sign

Sign-off is an explicit maintainer statement in a reviewed PR that checks, or
rejects with a reason, each of these. The maintainer's decision of 2026-12-08
checked the evidenced items of 2 to 5 and decided that item 1 is signed on the
1.0 candidate; the boxes above show what is still open.

1. **CUBRID-only final acceptance** (6 boxes). The box on foreign-dialect
   paths in the native source, examples or public exports cannot be true while
   `drizzle-cubrid/legacy` ships; it no longer ships on `main` (#192).
   Decided 2026-12-08: these are signed on the 1.0 candidate.
2. **Project setup prerequisite** (7 boxes), with observed build, typecheck,
   lint and test results recorded rather than commands.
3. **Node.js 18 through 1.x** (5 boxes). The release candidate has packed ESM/CJS
   evidence with both peer sets. The peer-floor box awaits the maintainer's
   sign-off.
4. **Design-first gate** (10 boxes), including **Review approval**.
5. **TDD acceptance cases**: the five proposed test contracts in the table,
   as the test contract.

## Release and implementation sequencing

1. Accept the repository release policy and [TDD ADR 0004](adr/0004-test-first-development.md) (merged as Proposed in #168; ADR 0001 accepted 2026-11-13, #225; ADR 0004 accepted 2026-11-20, #260).
2. Resolve the above design/feasibility blockers with evidence, review [native architecture](CUBRID_NATIVE_ARCHITECTURE.md), and explicitly accept the architecture/contract ADR when applicable.
3. Implement each scoped issue with test-first evidence, one observable contract at a time. No implementation-wide PR before essential extension feasibility.
4. Run real CUBRID and downstream consumer tests on the final release candidate; document exact versions and test counts; do not publish based on mocks alone.

**Design PR:** #166 (merged as Proposed). This file is a **sign-off checklist**; it is signed only where a box is checked.

## Evidence links for the reviewer (not sign-off)

Pointers added with [ADR 0010](adr/0010-promote-native-root-deprecate-0x.md)
(native dialect promoted to the root entry, 0.x deprecated). They are inputs
for the maintainer's review; no box above is checked by them.

- **CUBRID-only acceptance:** the root entry `drizzle-cubrid` is built from
  `src/native/index.ts` only; the #192 guard treats the packed root
  (`dist/index.*`, its `.d.ts` included) as native code that can never be
  baselined. Since #192 the 0.x code is removed and the baseline is empty, so
  every finding in `src` or the packed files fails
  (`scripts/check-dialect-boundary.mjs`, `tests/dialect-boundary.test.ts`).
- **Legacy 0.x imports as blockers:** they were deprecated in 0.3 and 0.4,
  not grandfathered, and #192 removes them for 1.0 with a migration guide
  ([MIGRATING_FROM_0X.md](MIGRATING_FROM_0X.md)).
- **Packed consumer on Node 18:** `scripts/packed-exports-smoke.cjs` (root
  and `/native` are one module, `/legacy` is not exported) and
  `scripts/packed-types-check.mjs` (packed `.d.ts`).

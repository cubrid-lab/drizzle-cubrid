# AGENTS.md

## Pull request preparation and writing

- Before starting, verify the repository's current default branch (`main`), the owning issue/assignee, and existing open or recently merged PRs. Keep one coherent, independently reviewable change; coordinate overlap instead of duplicating work or rewriting a contributor's branch.
- Open ready PRs against the current default branch. A maintainer-approved release/backport or other integration branch is an explicit, documented exception. If work depends on an unmerged PR, keep it local or draft, name the prerequisite, and rebuild/rebase on the updated target after it merges (including squash merges); check the actual diff and rerun applicable final-head checks before requesting review.
- Follow this repository's existing PR title convention. Describe the concrete behavior or outcome in plain English, not a vague update, internal task ID, unexplained acronym, or agent narration.
- Write a concise, self-contained body: problem and before/after behavior, why the approach is needed, focused changes and non-goals, related issue/acceptance criteria and dependencies, and user-facing compatibility/risk when relevant. Use a closing keyword only when the change actually completes its linked issue.
- Report commands actually run, observed results (including failures/skips), applicable versions and final-head CI links; identify unrun checks and remaining limitations. Distinguish offline/mock checks from real system evidence. Never invent test, review, or approval results, or mark pending work complete. Disclose material agent involvement and actual human verification without generated boilerplate.
- For feature proposals, claimed gaps or significant design changes, separate observed behavior from inference. Test the strongest plausible existing alternative or counterexample, using the actual supported environment for environment-dependent claims where feasible. Prefer the least new contract; stop implementation and correct the issue if its premise is disproved.
- For maintainer-directed changes that add a stable public contract, runtime dependency, or material compatibility/support commitment, record the user need, alternatives, continuing maintenance cost and an explicit local product decision before implementation. Triage or green CI is not product approval; research is not implementation authorization. This does not restrict human-led outside contributors from proposing changes under local contribution rules or add a blanket approval gate for ordinary fixes.
- For a bug fix, include the minimal reproduction and a durable regression check when feasible, or explain why not. Report the environment and classify product, upstream/server or environment limitations; do not hide failures through broad skips or suppressions. For claims about another project, link its evidence as context; keep acceptance, validation and ownership local.
- If adding temporary tooling, identify its purpose, owner, local issue, evidence location and removal/review trigger. Prefer one-off manual execution over permanent CI for one-off work; justify new ongoing CI/test cost. Preserve stable supported tools and existing required checks.
- Before readiness and merge, recheck the base, head, focused diff, dependencies, actual CI/review results and unresolved findings. A skipped/stale/rate-limited bot review is not evidence of review. Preserve the repository's existing CI, security, contributor, independent review and release requirements; this guidance adds no new required check or merge authority.

**Verify the PR on GitHub.** Compare the base selector with the repository's
current default branch and inspect Files changed. With GitHub CLI, use
`gh repo view OWNER/REPO --json defaultBranchRef` and
`gh pr view NUMBER --repo OWNER/REPO --json baseRefName,headRefOid,isDraft`.
If the base differs, stop and confirm the documented exception. If the PR is
a draft or a prerequisite is open, wait. Repeat after retargeting or a new
commit and verify the diff, checks and review on the displayed commit.

## PR review outcomes (common decision rules)

Apply the same outcome rules to human-authored and AI-assisted PRs. Review the actual diff, linked issue, compatibility, tests, documentation, safety and risks on the **current head commit**.

- **`APPROVE`** when the reviewed code has no substantive blocking finding. An optional improvement may be suggested in the approval; do not leave a clean external PR at `COMMENT` solely because of non-blocking polish. Re-evaluate if the head changes.
- **`REQUEST_CHANGES`** for a concrete must-fix correctness, regression, test, compatibility, security, safety or policy finding. Point to the affected code and an observable failure/acceptance condition; re-review after a fix.
- **`COMMENT`** for a question, preliminary/undecided review, or a non-decisional note. For a PR authored by the same GitHub account, GitHub self-approval is unavailable: record review findings honestly instead of manufacturing an independent approval.
- **Approval is not CI or workflow authorization.** A code review may be approved before CI finishes, but `action_required`, pending, failed, stale, skipped required checks or a workflow awaiting an external-contributor run authorization are **not** passing CI. The workflow-run authorization is separate from a PR `APPROVE`.
- **Merge only after all applicable gates.** Check required statuses on the final head, unresolved threads, repository-specific integration/security/independent-review requirements, protected paths and the maintainer's explicit merge decision. AI/bot output is advisory, never human approval or executed-test evidence. An approval never waives a release/publishing gate, permits admin bypass of failing checks, or authorizes automatic merging of security/workflow changes.

This section standardizes review **outcomes**, not branch protection, required reviewer counts, contributor reservations, release cadence or project-specific safety gates.

## Organization PR review standard

This repository follows the CUBRID Lab [PR review standard](https://github.com/cubrid-lab/.github/blob/main/docs/PR_REVIEW_STANDARD.md): check the automated review results (CodeRabbit, Greptile and, where enabled, CodeQL) and reply to every review comment, including late ones, before merging; get an independent (agent or human) review for library code, public API, CI/publish workflows and release notes; the author does not approve their own PR. AI and bot findings stay advisory, but each one still gets a reply. The other review rules in this file apply in addition; where one of them asks for less, the standard applies.

## Issue and pull request guidance (drizzle-cubrid)

See [the local contributor guide](CONTRIBUTING.md). Every issue title needs a lowercase type-only prefix (`feat:`, `bug:`, `docs:`, `test:`, `chore:` or `ci:`) without a module scope; issues use `bug:`, not the commit type `fix:`. Issue bodies communicate the clear objective, evidence and verifiable acceptance. Triage checks duplicates, scope, priority and size; PRs/commits retain existing Conventional Commits rules, CI and actual validation evidence. Avoid personal comments and agent bookkeeping in issue text.

Project knowledge base for AI coding agents.

## Project Overview

**drizzle-cubrid** is a community-maintained Drizzle ORM dialect for the CUBRID
relational database. Since 0.3 the root entry `drizzle-cubrid` is the
CUBRID-native dialect in `src/native/`, built on Drizzle's database-neutral
modules ([ADR 0007](docs/adr/0007-drizzle-extension-boundary.md)), with no
MySQL or other foreign-database implementation
([ADR 0003](docs/adr/0003-native-architecture-boundaries.md)). The
`cubrid-client` TypeScript package is the standard driver; `drizzle()` accepts
any client that structurally satisfies `CubridNativeClient`, but a client without
`queryPrepared()` needs `drizzle(client, { binding: 'literal' })`. The earlier API built
on Drizzle's `mysql-core` classes was kept, deprecated, at
`drizzle-cubrid/legacy` in 0.3.x and 0.4.x and is removed for 1.0
([ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md), [#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)).

- **Language**: TypeScript (ES2022+, strict mode)
- **Framework**: Drizzle ORM, database-neutral modules only in native code
- **License**: MIT

### Where current facts live

This file describes how to work in the repository; it does not repeat facts
that change from release to release. Read them from their sources:

- **Package version, entry points, peer ranges, Node engine and scripts:**
  [`package.json`](package.json).
- **Measured peer and server compatibility:** [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).
- **Accepted decisions:** the [ADR index](docs/adr/README.md).
- **Public API and its refusals:** [docs/NATIVE_API.md](docs/NATIVE_API.md),
  [docs/MIGRATIONS.md](docs/MIGRATIONS.md) and, for the deprecated API,
  [docs/MIGRATING_FROM_0X.md](docs/MIGRATING_FROM_0X.md).
- **Released, outstanding and deferred work:** [ROADMAP.md](ROADMAP.md).
- **CI and release gates:** [docs/CI_VALIDATION.md](docs/CI_VALIDATION.md),
  [docs/RELEASE_POLICY.md](docs/RELEASE_POLICY.md) and
  [docs/RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md).

A PR that changes behavior, architecture, entry points, commands, CI or
compatibility updates the affected guidance (this file, CONTRIBUTING.md and the
documents above) in the same PR, under the existing review rules.

## Architecture

```mermaid
flowchart TD
    A[drizzle-cubrid/] --> B[src/]
    B --> N[native/ - CUBRID-native dialect]
    N --> N1[index.ts - root entry drizzle-cubrid, alias drizzle-cubrid/native]
    N --> N2[migrator.ts - drizzle-cubrid/migrator, alias drizzle-cubrid/native/migrator]
    N --> N3[db.ts, session.ts - drizzle factory, database, session, transactions]
    N --> N4[select.ts, dml.ts, relational.ts, dialect.ts - query building and SQL]
    N --> N5[table.ts, columns/, foreign-keys.ts, ddl.ts - schema and codecs]
    N --> N6[internal.ts - the only access to Drizzle internals, ADR 0007]
    A --> C[tests/ - unit tests; tests/native/ for the native API]
    A --> S[scripts/ - boundary, provenance, live-result, dependency-audit and packed-package checks]
    A --> D[docs/ - API guides, ADRs, compatibility, release policy]
```

`tsup.config.ts` builds two entries: `index` from `src/native/index.ts` and
`native-migrator` from `src/native/migrator.ts`. `package.json` `exports` maps
`.` and `./native` to `dist/index.*`, and `./migrator` and `./native/migrator`
to `dist/native-migrator.*`.

### Native modules (current implementation)

| Module | Role |
|---|---|
| `native/index.ts` | Public API of `drizzle-cubrid` and its alias `drizzle-cubrid/native` |
| `native/db.ts` | `drizzle(client, config?)` and `drizzle({ client, ...config })`, `CubridDatabase`, `CubridTransaction` |
| `native/session.ts` | `CubridSession`, the transaction scope and savepoints, and `CubridNativeClient`, the interface the dialect needs from the driver |
| `native/select.ts`, `native/dml.ts`, `native/relational.ts` | SELECT and set operations, INSERT/UPDATE/DELETE, relational queries |
| `native/dialect.ts` | SQL rendering, binding and row decoding |
| `native/table.ts`, `native/columns/`, `native/foreign-keys.ts` | `cubridTable()`, column builders and codecs, constraints and indexes |
| `native/ddl.ts`, `native/migrator.ts`, `native/migration-sql.ts` | `generateInitialMigration()` and the SQL-file migrator ([ADR 0009](docs/adr/0009-cubrid-native-migrations.md)) |
| `native/internal.ts` | Typed accessors for the Drizzle internals ADR 0007 allows; no other native file touches them |

### Removed 0.x modules

The deprecated 0.x API of 0.3.x and 0.4.x (`drizzle-cubrid/legacy`, built on
Drizzle's `mysql-core` classes) and the root's placeholders for its names are
removed for 1.0 (#192). Do not reintroduce `mysql-core` subclasses or a
compatibility entry; `scripts/dialect-boundary-baseline.json` is empty and
must stay empty.

### Native Drizzle extension pattern

There is no public Drizzle dialect API, so the native dialect is a scoped
standalone implementation on Drizzle's database-neutral modules
([ADR 0007](docs/adr/0007-drizzle-extension-boundary.md)):

- Import Drizzle only from `drizzle-orm` or the neutral subpaths ADR 0007 lists;
  never from a `*-core` folder or another driver adapter.
- Reuse Drizzle's neutral types, `sql`, operators and relations config;
  drizzle-cubrid owns the builders, SQL compiler, row mapping, session and codecs.
- Touch Drizzle internals only through `src/native/internal.ts`.
- `scripts/check-dialect-boundary.mjs` (`npm run check:boundary`) enforces these
  rules on `src` and on the packed tarball; see
  [CONTRIBUTING.md](CONTRIBUTING.md#foreign-dialect-boundary).

### Driver boundary (`cubrid-client`)

The native dialect needs only what `CubridNativeClient` in
`src/native/session.ts` declares: `query()`, and where a feature needs them
`queryPrepared()`, `execute()`, `executePrepared()`, `stream()` and
`transaction(callback, { isolationLevel })`, plus an optional
`supportsTransactionIsolation` declaration. `CubridClient` and `CubridPool` from
`cubrid-client` provide them. Use the driver's public API only; supported driver
versions are the peer range in `package.json`, as measured in
[docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Development

### Setup

```bash
git clone https://github.com/cubrid-lab/drizzle-cubrid.git
cd drizzle-cubrid
npm install
```

### Key Commands

```bash
npm test              # Unit tests with vitest
npm run test:cov      # Tests with coverage (95% threshold)
npm run build         # Build ESM + CJS via tsup
npm run lint          # Biome lint + format check, no changes (CI)
npm run format        # Biome: rewrite formatting and safe fixes
npm run typecheck     # tsc --noEmit, plus tests/native/tsconfig.json
npm run check:boundary # foreign-dialect guard on src and the packed tarball (#192)
npm run check:provenance # build, pack and check the tarball's provenance
npm run integration   # Live CUBRID tests; needs CUBRID_TEST_HOST (see below)
npm run integration:faults # Fault-injection tests; also needs CUBRID_TEST_CONTAINER
```

### Real CUBRID integration tests

Run the live CUBRID tests on the local server that `make try` starts:

```bash
make try
CUBRID_TEST_HOST=127.0.0.1 node scripts/wait-for-cubrid.mjs 300
CUBRID_TEST_HOST=127.0.0.1 npm run integration
```

`tests/integration.test.ts` reads `CUBRID_TEST_HOST` (required), `CUBRID_TEST_PORT`,
`CUBRID_TEST_DATABASE`, `CUBRID_TEST_USER` and `CUBRID_TEST_PASSWORD`. Without a host
it fails instead of skipping. It creates uniquely named tables and drops them at
the end. CI runs it on every code change in the **Live CUBRID 11.4** job, and on
the packed tarball on CUBRID 11.4 and 11.2; each fails if any test was skipped. Mock-only unit tests are not database
evidence; cover database behavior here.

Fault-injection tests (`tests/faults.test.ts`, `npm run integration:faults`)
restart, pause and kill parts of the server, so they need a throwaway
container of their own, never the one of `make try`:

```bash
docker run -d --name cubrid-faults -e CUBRID_DB=testdb -p 127.0.0.1:33001:33000 cubrid/cubrid:11.4 &&
  CUBRID_TEST_HOST=127.0.0.1 CUBRID_TEST_PORT=33001 node scripts/wait-for-cubrid.mjs 300 &&
  CUBRID_TEST_HOST=127.0.0.1 CUBRID_TEST_PORT=33001 CUBRID_TEST_CONTAINER=cubrid-faults npm run integration:faults
```

If `docker run` reports that the name is taken, another run may be using that
container: stop there. Otherwise remove your container when you are done:

```bash
docker rm -f -v cubrid-faults
```

They fail instead of skipping without `CUBRID_TEST_HOST`, `CUBRID_TEST_CONTAINER`
or the Docker CLI, take about a minute, and run in CI in the **CUBRID 11.4
fault injection** and **CUBRID 11.2 fault injection** jobs, each on a container
of its own. Do not point them at a
server other tests are using.

## Try it on a real CUBRID

Before you change generated SQL, migrations, types or transactions, reproduce the current behavior on a real server. Run the same thing again after the change.

```bash
make try                             # start CUBRID in Docker and wait for it
make csql SQL="SELECT VERSION()"     # run one statement; without SQL it opens the shell
```

Reproduce with a short Drizzle script, and use `make csql` to look at the generated SQL and the data.

- If a command fails, for example because port 33000 is taken, stop and report it. Do not test another server instead.
- Start both runs from the same data: use tables of your own, and recreate them in between. Check first which tables your run drops or rewrites, because the database may already hold the person's tables.
- Show the person you work with the command, the CUBRID version and both results, and suggest that they run it themselves.
- If Docker is not available, say that this was not run. Offline tests do not replace it.
- Changes to documentation only do not need it.
- When both runs are done, `make docker-down` stops CUBRID and keeps the data. If CUBRID was already running before you started, leave it running. Do not delete the Docker volumes unless the person asks: the data may be theirs.

## Code Conventions

### Style

- **Linter and formatter**: Biome (`biome.json`, pinned version); tabs, single quotes
- **Line length**: 120 characters
- **Target**: ES2022, Node.js 18+
- **Imports**: ESM-first (`import/export`)
- **Type hints**: Full TypeScript strict mode, no `any` escapes
- **Drizzle extension**: native code builds on the database-neutral modules ADR 0007 allows and never extends or imports a `mysql-core` (or other dialect) class; see [Native Drizzle extension pattern](#native-drizzle-extension-pattern).

### Naming

- Native classes use the `Cubrid` prefix: `CubridDatabase`, `CubridSession`, `CubridTransaction`, `CubridTable`, `CubridSelect`, `CubridDialect`
- Test files: `tests/*.test.ts`; native API tests in `tests/native/*.test.ts` and type-level tests in `tests/native/*.test-d.ts`
- Test descriptions say what behavior is checked, for example `describe('CHAR values are sent typed CHAR (#237)', ...)`

### Patterns to Follow

- Drizzle entity classes have `static readonly [entityKind]: string = 'ClassName'` (native classes use names such as `'CubridNativeDatabase'`)
- **Native code (`src/native/**`):** follow [docs/NATIVE_API.md](docs/NATIVE_API.md) and the accepted ADRs (0003, 0007, 0008, 0009, 0010). Use Drizzle internals only through `src/native/internal.ts`; do the row mapping in drizzle-cubrid's own code. Refuse unsupported behavior with an explicit error rather than falling back to another database's SQL.
- `fillPlaceholders()` from `drizzle-orm/sql/sql` fills `sql.placeholder()` values.

### Anti-Patterns (Never Do)

- No `as any` — no type assertions to `any`
- No `@ts-ignore` or `@ts-expect-error` in `src/` (type-level tests in `tests/native/` use `@ts-expect-error` to assert that a call does not compile)
- No raw SQL string interpolation (always parameterized)
- No empty `catch` blocks
- No `console.log` in production code (use Drizzle's Logger interface)




## Node.js 18 compatibility throughout stable 1.x

The eventual `drizzle-cubrid@1.0.0` and **every 1.x release** must retain `engines.node >=18`, coordinated with the independent Node 18 guarantee of `cubrid-client@1.x`. [ADR 0006](docs/adr/0006-node-18-support-through-1x.md) is the source for this compatibility decision. Build, lint and test on modern Node where toolchain dependencies require it, but run **Node 18 smoke tests of packed ESM/CJS artifacts with verified peer versions**. The minimum Node floor may be reconsidered **no earlier than a reviewed 2.0 MAJOR**. Never raise `engines.node` in 1.x or skip the Node 18 consumer lane (background: #100).

## Development setup before design and TDD implementation

Use the repository-specific [development setup guide](docs/DEVELOPMENT_SETUP.md) and [setup ADR 0005](docs/adr/0005-development-setup.md) (**Accepted**) before changing this repository's public behavior or tooling. Verify the **actual** manifest, supported developer toolchain, dependency resolution, read-only offline checks, and availability/absence of real CUBRID integration separately. Do not invent a nonexistent integration harness, lint command, published package, or dependency path. A successful unit build is not a successful real-database test or a published package. Record observed setup blockers as issues; do not silently change the project's public compatibility contract, weaken CI, or modify release credentials to make onboarding appear green.

## Test-first implementation after architecture review

Before implementing a CUBRID behavior change, check the approved API/SQL/protocol contract and [TDD ADR 0004](docs/adr/0004-test-first-development.md) (**Accepted**). Follow **Red → Green → Refactor** in focused slices: execute a deterministic failure for the intended reason first, implement the smallest fix, rerun the case and relevant regressions, then refactor. Explain the initial failure and actual checks in the PR without inventing command output. A final PR must pass its required CI; never keep a deliberately failing regression as proof of Red. Confirm database-dependent behavior through real CUBRID tests and the release candidate matrix; mocks alone cannot certify it. Upstream feasibility prototypes and docs-only changes are exempt from ritual Red steps but must show their own accurate evidence. Release policy and architecture decisions must be approved before classifying design as completed.

## Architecture decisions and release order

Read the [repository ADR index](docs/adr/README.md) before proposing changes to public behavior, release contracts, this repository's architecture, transaction ownership or public API. ADR 0001 (release governance), architecture ADR 0003 (native CUBRID boundaries) ADR 0007 (native dialect on Drizzle's database-neutral modules) and ADR 0002, 0004, 0005, 0006, 0008, 0009 and 0010 are **Accepted**. Do not treat a Proposed ADR as approved, and do not treat an Accepted ADR as proof that its acceptance criteria are met; require actual tested evidence before claiming implementation or release readiness. Use the [ADR template](docs/adr/TEMPLATE.md) for material new decisions, not for every trivial change.

## CUBRID correctness lessons and native regression review

Before changing Drizzle query/schema generation, type codecs, transaction/result mapping, npm peer compatibility or releases, review [the repository-specific engineering invariants](docs/ENGINEERING_INVARIANTS.md). These rules are grounded in the TypeScript Drizzle adapter and its own ORM/driver integration contract, and verifiable CUBRID behavior. Distinguish mock tests, live CUBRID execution and independent differential evidence; never claim a check ran without its actual CI result. For an unrelated docs-only change, the checklist is advisory and does not mandate unnecessary database jobs. Existing repository review and merge requirements remain authoritative.

## Development Workflow (drizzle-cubrid)

Apply this repository's own Drizzle/TypeScript/CUBRID contracts. Do not inherit a different repository's architecture or mandate any named AI reviewer.

1. **Scope and design:** Identify this adapter's affected public API, Drizzle extension contract, real CUBRID SQL/driver behavior, compatibility requirements, and any proposed ADR. Mark proposed decisions as proposed.
2. **Test-first implementation:** For behavioral changes, reproduce an observed RED case, make the minimal GREEN change, then refactor and preserve regression tests. Explain why TDD is not applicable for pure docs updates.
3. **Verification and documentation:** Record actually executed typecheck, build, tests/coverage and, where behavior requires, real CUBRID integration and Node 18 packed-consumer evidence. Update only documentation affected by the change and do not claim missing tests passed.
4. **Review and merge:** Address review findings and check final-head CI, repository protections and relevant maintainer review requirements. Independent maintainer review is necessary for high-risk security, release/publishing or protection changes where required. Optional Oracle/Copilot/agent reviews are **advisory**, never substitutes for human judgment or automatic approval.

There are no mandatory AI-specific pre/post review calls. Trivial docs edits do not require invented integration results or unrelated CI jobs.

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
- **Fault-injection tests** — `tests/faults.test.ts`, see [Real CUBRID integration tests](#real-cubrid-integration-tests).

### Coverage

- Threshold: 95% for statements, branches, functions and lines over `src/**/*.ts` (`vitest.config.ts`), enforced by `vitest run --coverage` in CI
- Runner: Vitest with the v8 provider (`@vitest/coverage-v8`)

## CUBRID-Specific Knowledge

Keep two questions apart: **what the CUBRID server can do**, and **what
drizzle-cubrid supports** through its public API. A server capability is not
an adapter feature until the API, tests and docs say so, and an adapter
refusal does not mean the server lacks the feature.

**Version scope.** This repository's own measurements are on CUBRID 11.4
(the pinned `cubrid/cubrid:11.4` image). The 1.0 supported versions are 11.2
and 11.4 (maintainer decision, 2026-12-08); CI also runs the packed live suite
and the fault-injection suite on the pinned `cubrid/cubrid:11.2` image, so a
behavior the facts below state for 11.4 holds on 11.2 only where those suites
assert it. 10.2 and 11.0 are
not supported targets; [#304](https://github.com/cubrid-lab/drizzle-cubrid/issues/304)
records a relational-query failure on 10.2
([COMPATIBILITY.md](docs/COMPATIBILITY.md#cubrid-server-versions)). Facts below that come from
outside this repository are labeled as comparison evidence, not as this
repository's test results or policy.

| Topic | CUBRID server | drizzle-cubrid (native API) |
|---|---|---|
| `RETURNING` | No `RETURNING` clause | No `.returning()`; `insert().$returningId()` uses the driver's generated keys ([NATIVE_API.md](docs/NATIVE_API.md#returningid)) |
| Boolean | No `BOOLEAN` column type (11.4 rejects it) | `boolean()` is a `SMALLINT` storing 1/0 |
| JSON | A native `JSON` type and JSON functions since CUBRID 10.2 (comparison evidence: [cubrid-cookbook-python JSON recipe](https://github.com/cubrid-lab/cubrid-cookbook-python/blob/main/fundamentals/json/01_json_crud.py)); not measured by this repository | No `json` column builder ([not supported](docs/NATIVE_API.md#not-supported-in-the-native-dialect)); relational queries do not use JSON aggregation ([how they load](docs/NATIVE_API.md#how-it-loads)) |
| Collections | `SET`, `MULTISET` and `SEQUENCE` collection types, no `ARRAY` | `set()`, `multiset()` and `sequence()` builders ([Collections](docs/NATIVE_API.md#collections)) |
| Sequences and auto-increment | `AUTO_INCREMENT` columns, and `CREATE SERIAL` objects (a `CREATE SERIAL` rolls back with its transaction on 11.4, [ADR 0009](docs/adr/0009-cubrid-native-migrations.md)) | `.autoincrement()` on `smallint`, `integer` and `bigint`; no API for serial objects (write them in a [migration](docs/MIGRATIONS.md)). `serial()` is a 0.x builder that the root refuses |
| Savepoints | `SAVEPOINT` and `ROLLBACK TO SAVEPOINT`, no `RELEASE SAVEPOINT` | Nested `tx.transaction()` uses a savepoint that stays until the transaction ends ([Transactions](docs/NATIVE_API.md#transactions)) |
| DDL in a transaction | On 11.4, a rollback undoes the measured DDL kinds, and DDL does **not** commit the DML before it; statement kinds not listed in ADR 0009 were not measured ([ADR 0009](docs/adr/0009-cubrid-native-migrations.md), live tests `DDL in a transaction on CUBRID`) | The migrator runs each migration in one transaction |
| Who commits | The driver: outside `transaction()`, cubrid-client sends each statement with CAS autocommit on; inside, autocommit is off on the transaction's connection until it commits ([ADR 0009](docs/adr/0009-cubrid-native-migrations.md)) | A write outside `db.transaction()` is committed by the driver when it runs |
| Isolation levels | The MVCC engine (CUBRID 10.0 and later) has three levels: `READ COMMITTED` (the default), `REPEATABLE READ` and `SERIALIZABLE`; no `READ UNCOMMITTED` (comparison evidence: [sqlalchemy-cubrid isolation levels](https://github.com/cubrid-lab/sqlalchemy-cubrid/blob/main/docs/ISOLATION_LEVELS.md)). The six numeric levels of older releases do not apply | `db.transaction(cb, { isolationLevel })` accepts `'read committed'`, `'repeatable read'` and `'serializable'` (behavior verified live on 11.4) and refuses any other level ([Transactions](docs/NATIVE_API.md#transactions)) |
| Identifiers | Case-insensitive: `"userName"` is stored as `username` | Quoting rules in [Identifier quoting](docs/NATIVE_API.md#identifier-quoting) |
| Parameters | `?` positional placeholders | Typed or literal binding ([Binding](docs/NATIVE_API.md#binding)) |

Further measured behavior is listed under
[Known CUBRID behaviors](docs/NATIVE_API.md#known-cubrid-behaviors).

### Connecting

drizzle-cubrid takes a client object, normally a `cubrid-client` client or pool
(any `CubridNativeClient` is accepted, but a client without `queryPrepared()`
needs `drizzle(client, { binding: 'literal' })`); it has no connection URL of its own:

```ts
import { createClient } from 'cubrid-client';
import { drizzle } from 'drizzle-cubrid';

const db = drizzle(createClient({ host, port, database, user, password, timezone: 'utc' }));
```

`drizzle({ client, ...config })` is the same call in drizzle-orm's driver
form; `drizzle({ connection })`, `drizzle({ client, connection })` and URL
strings are refused. An argument with a `query()` function is always the
client, so a config object must not have one.

## CI/CD

### Main workflows

| File | Trigger | Purpose |
|---|---|---|
| `.github/workflows/ci.yml` | Push to main, PRs to main | A docs-only PR runs `git diff --check`; any other change runs Biome lint (`npm run lint`), the foreign-dialect boundary check, type check, build, unit tests with coverage, the drizzle-orm floor, live CUBRID 11.4 tests, fault-injection tests and packed live tests on CUBRID 11.4 and 11.2, and packed-package checks; the Release PR also runs the TypeScript Cookbook recipes on live CUBRID. The `CI gate` job fails when a selected job did not pass |
| `.github/workflows/pr-title.yml` | PR opened, edited or updated | Checks the PR title is a Conventional Commit |
| `.github/workflows/release-please.yml` | Push to main, manual | Opens or updates the reviewed Release PR; never tags or publishes |
| `.github/workflows/publish.yml` | Push of a `v*` tag (pushed by a maintainer) | Runs type check, unit tests, lint and the boundary check; builds and packs the tarball once and tests that file with live CUBRID 11.4 and 11.2, a Node 18 consumer and the TypeScript Cookbook recipes; then publishes it to npm (only a version higher than npm's `latest`) and creates the GitHub Release ([release process](docs/RELEASE_PROCESS.md)) |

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

## Commit Convention

Follow this repository's `CONTRIBUTING.md` and existing PR/title conventions.
Describe the actual change in plain English; do not copy tool-specific credits.

```text
docs(agents): clarify contributor validation

Describe what changed and why.

Refs #N
```

Use Conventional Commits types (`feat`, `fix`, `docs`, `chore`, `ci`, `style`,
`test`, `refactor`). Keep authorship and actual coauthors accurate. A human
contributor, Codex, Claude Code, OpenCode or another agent is never required to
append a particular coauthor or AI-tool trailer.

PR titles are checked by `.github/workflows/pr-title.yml`: `type: description`
or `type(scope): description`. With the repository's required squash-merge
settings ([docs/RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md#repository-settings)),
the PR title becomes the commit subject Release Please reads to choose the
next version. Retitle a GitHub "Revert" PR as `revert: ...`.

## Release Process

Release Please proposes each release in a reviewed Release PR; tagging and npm
publication stay manual. Do **not** edit `CHANGELOG.md` or the version in
`package.json` in a normal PR. See [docs/RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md).

## Human-readable communication (all agents)

Use this rule for text authored or edited by Codex, Claude Code, OpenCode,
ChatGPT, Copilot, or any other agent. It applies to issues, PRs, reviews,
comments, checklists, status updates, commit summaries, release notes,
documentation, presentations, and other maintainer-facing writing.

- Write for a reader unfamiliar with the underlying script, storyboard,
  automation run, or agent plan. Name the actual project, component,
  action, evidence, and location in ordinary, clear language.
- Never use unexplained internal identifiers as reader-facing labels or
  checklist instructions (for example, `H1, P1, C1, K1, F2` or `A1/B1/R1/R2`).
  Do not substitute `P1`/`P2` for repository priority labels.
- When an internal identifier is necessary for accurate cross-reference,
  **describe the subject first**, then add the identifier in context:
  `package introduction (0:20; storyboard shot 1)`. Use descriptive
  names and timestamps, section titles, or paths wherever practical.
- Use natural, actionable wording. Prefer `Listen to the full narration and
  verify the pronunciation of each project name` to `Maintainer full listen`.
  Avoid compressed task fragments, unexplained acronyms, and generated
  process/status jargon.
- Keep legitimate technical identifiers unchanged in code, tests, structured
  data, logs, specifications, and exact evidence references. Issue numbers,
  filenames, command names, APIs, error codes, and hashes are not prohibited.
  Do not break machine-readable references to improve prose.
- Before publishing, reread the text as a first-time maintainer. It should
  state what happened or needs to happen, why, and where without requiring a
  separate lookup table. Edit an existing editable comment to correct unclear
  wording rather than adding redundant follow-up comments.

These are local writing expectations, not a new CI check, reviewer approval,
or merge gate. Keep existing repository-specific technical and safety rules.

### Self-explanatory code comments, tests and review text

Source comments, test names and test comments, examples, PR descriptions
and review replies follow the local explanation guidance below:
when a comment is needed, say what the code does, why it matters and which
Drizzle or CUBRID constraint applies (for example, why a result row is
reshaped before Drizzle maps it), then add an issue number only for
traceability. Do not add comments that only restate the code.

Repository-specific rules in this file keep precedence: Drizzle query
semantics, `cubrid-client` compatibility, CI and the release process. The
review workflow itself is maintained in the Development Workflow section
and is not changed here. This rule is a writing convention checked during
normal review by any contributor or tool, not a CI gate or required
reviewer. Do not rename test names, fixtures or other machine-readable
identifiers only to improve prose.

## Repository ownership in issues, PRs, and design documents

This repository owns **the TypeScript Drizzle CUBRID dialect and ORM adapter**. Author issue and PR titles, summaries, ADR context, acceptance criteria, and release decisions from **drizzle-cubrid**'s actual code, public contract and evidence. For changes affecting Drizzle extension APIs, native CUBRID SQL/DDL, typed column mappings, driver result contracts, npm peer ranges, and real CUBRID ORM tests, cite local files/tests, expected behavior and actual verification. Do not use another repository's failures, ADRs, issue tracker or language-specific tooling as a governing authority or as the motivation in a title. Do not copy issue/PR templates from an unrelated package. The cubrid-client npm package is a real dependency; cite its verified public API and tested peer range, not its internal architecture or independent release schedule.

Cross-repository links are appropriate only for a **verified dependency/API compatibility boundary**, independently executed semantic comparison (such as official JDBC), or an explicitly identified coordination requirement. Label such references as context, not as this repository's acceptance proof, and keep tracking and release decisions local. During PR review, check issue title/body, PR title/body, ADRs, AGENTS/CONTRIBUTING, and user-facing release notes for misplaced external project references before merge.

## Issue difficulty (separate from size)

Alongside the existing priority and size review, maintainers and authorized
triagers apply **one difficulty label only when the evidence supports it**:

- `difficulty: beginner`: basic repository skills and clear, bounded checks.
- `difficulty: intermediate`: project-specific implementation or focused
  integration and failure-case validation.
- `difficulty: advanced`: specialist protocol, concurrency, data integrity,
  security, compatibility or architecture knowledge and correctness risk.

Consult the affected current default-branch source, issue evidence, acceptance
criteria, dependencies and overlapping PRs; do not infer difficulty from size,
priority, the title or keywords. If evidence is insufficient, leave difficulty
unset and record why. Re-fetch the saved labels and verify the difficulty or
the recorded reason it remains unset; remove the intake label only after
overall triage is complete. Do not change unrelated labels, priority, size,
ownership or triage status solely to classify difficulty.

Autonomous agents must never relabel existing newcomer-reserved issues; only
human maintainers may classify them without changing the reservation. Difficulty
does not authorize implementation, workflow execution, merging or release.
See the [shared difficulty rubric](https://github.com/cubrid-lab/.github/blob/main/docs/ISSUE_DIFFICULTY.md)
for examples. Existing repository-specific review and validation rules remain
unchanged.

## Issue triage lifecycle

Every new issue in this repository starts with `status: needs triage`.
Issue forms mark it at creation; the `issues: opened` workflow covers other
human submissions. Agents creating issues using `GITHUB_TOKEN` must include
it explicitly because their own events may not retrigger the workflow.

1. Verify observed problem and evidence, unknowns, duplicates and open PRs,
   local ownership/type, scope/non-goals, acceptance and dependencies.
2. Inspect **all currently open issues in this repository** (all pages) and
   compare urgency, effect on users/data, existing priorities, active work and
   unresolved prerequisites rather than issue age.
3. Select exactly one `priority: critical/high/medium/low` and one
   `size: XS/S/M/L/XL` (all defined in `.github/labels.yml`), based on effort; split very large independent work
   while preserving issue ownership and accepted criteria.
4. Re-fetch the saved issue, check type, priority, size and duplicate decision
   against the actual labels, then remove `status: needs triage` only when
   this manual review is complete. Keep it for unresolved questions.

Do not automatically assign a priority or mark triage complete. Existing
code, tests, security and release safeguards are unaffected.

## Human-led and bounded autonomous contributions

Human-only and human-directed AI-assisted contributions are equally welcome under the existing unclaimed-work path; no agent tool or tool-specific reviewer is required.

`good first issue` and any newcomer-reserved task are exclusively for human-led contributors, including people who direct AI assistance. Autonomous agents (external or maintainer-operated) must never claim, comment on, edit, assign, relabel, close, implement, submit PRs for, or otherwise take over or bypass existing newcomer-reserved issues. There are no exceptions, even with specific maintainer authorization. Human maintainers manage any newcomer issue lifecycle; agents may discover and report new opportunities without taking ownership or touching existing newcomer-reserved issues.

External or maintainer-operated autonomous agents may participate only on explicitly authorized, narrowly scoped, non-reserved local issues with an accountable human operator and a verified GitHub assignee. Check ownership and overlapping PRs, record acceptance criteria, affected files, non-goals and stop conditions before work, and stop when scope, permission, safety or evidence is uncertain. This is not authorization for other work, workflow privileges, merge or release. Report material agent involvement, actual checks and results, omitted checks, residual risks and the extent of human verification truthfully. No evaluation score or author/self-review replaces applicable CI, independent review or required human approval; a separate agent review may satisfy an existing independent-review requirement only where local policy permits, never a required human approval.

Preserve Drizzle query/schema and migration contracts, type codecs, transaction handling, peer compatibility and release checks. Existing local engineering, testing, security, review and release requirements remain unchanged. Record and review actual evidence from a bounded pilot before expanding autonomous participation.

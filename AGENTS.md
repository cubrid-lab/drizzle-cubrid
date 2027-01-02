# AGENTS.md

## Rules that always apply

This is the short form. The guides in the next section have the full rules, and they win if the two differ.

- Make one focused change. Before you start, check current `main`, the issue, its assignee and open pull requests. Do not take over claimed work.
- An existing `good first issue` is for people, including people who direct an AI agent. An agent that works on its own must not claim, comment on, label, implement or close one.
- An agent that works on its own starts only on an issue that a maintainer explicitly authorized for it.
- In work that a maintainer directs, a new public interface, runtime dependency or supported version needs a recorded maintainer decision before you implement it. People outside the project may propose one in a pull request without asking first.
- Merge only when a maintainer tells you to. Never merge a release pull request, push a tag, publish, or change a version by hand.
- Library code, public APIs, CI and publish workflows, and release notes need an independent review before a merge.
- Do not weaken CI, security checks or branch protection, and do not skip a test to hide a failure.
- Never report a test, review or approval that did not happen. Say what you did not run, and what an AI agent did.
- Answer every review comment before a merge, including comments from bots.
- Pull request titles are `type: description` or `type(scope): description`, without an issue number or a final period.
- Write issues, pull requests and comments in plain English for a reader who does not know the work. Explain internal names and numbers.
- Report a vulnerability privately, as [SECURITY.md](SECURITY.md) says, never in a public issue or pull request.

## Guides to open for your task

Your tool loads this file but not the guides. Open the guide before you do that kind of work; its rules are as binding as the ones here.

| When you | Read first |
|---|---|
| Open, change, review or merge a pull request | [Pull request guide](docs/agents/pull-requests.md) |
| File, check, triage or label an issue | [Issue guide](docs/agents/issues.md) |
| Need another CUBRID version or a clean database | [Verification guide](docs/agents/verification.md) |
| Change generated SQL, types, reflection or migrations | [Dialect guide](docs/agents/dialect.md) |
| Change tests or CI workflows | [Testing and CI guide](docs/agents/testing-ci.md) |
| Write issue, pull request, review or documentation text, or code comments | [Writing guide](docs/agents/writing.md) |
| Work without a person directing each step | [Autonomous work guide](docs/agents/autonomous-work.md) |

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
- While the server is running, also try the cases next to your change: NULL, empty and Korean values, the smallest and largest values, and a second run on the same connection. For a problem outside your task, follow "Report problems you find along the way" below.
- If Docker is not available, say that this was not run. Offline tests do not replace it.
- Changes to documentation only do not need it.
- When both runs are done, `make docker-down` stops CUBRID and keeps the data. If CUBRID was already running before you started, leave it running. Do not delete the Docker volumes unless the person asks: the data may be theirs.

## Report problems you find along the way

When you find a problem outside your current task, do not fix it in the same pull request, and do not leave it only in the chat. Reproduce it on a real CUBRID, then file an issue in the repository whose code or documentation must change.

1. **Ask once, before the first issue.** Ask the person you work with whether you may file the problems you find in this task as issues from their account. A yes covers the whole task. If they already asked you to file issues, do not ask again.
2. **Reproduce it on a real server.** Use the commands in "Try it on a real CUBRID", and run the reproduction twice, each time from fresh tables of your own.
3. **Search for duplicates.** Look at open and closed issues and pull requests, including merged ones. If it is already open, show the person that link instead. If a fixed problem is back, file a new issue that links the old one.
4. **File it and show the link.** Use the fields of the bug report form: a minimal reproduction, the expected and actual results, and the CUBRID, Node.js, Drizzle, cubrid-client and drizzle-cubrid versions you used. Say that an AI agent found it and that it was reproduced on a real server.

Show a draft instead of filing when the person has not said yes, when you could not run CUBRID, or when the two runs differ. Mark what you did not run as "not verified". If nobody can answer, put the draft in your final report.

- Worth an issue: a bug, documentation that does not match the real behavior, or something that works differently on a supported CUBRID version. Style preferences, guesses and general refactoring ideas are not.
- When the cause is in CUBRID itself or in another project outside cubrid-lab, show the person a draft instead of filing it. Those projects have their own process.
- File at most three issues per task, the ones that affect users most. List the others in your final report.
- Never put a vulnerability in a public issue, including a server crash or a way around a safety check; follow [SECURITY.md](SECURITY.md).
- Leave out passwords, connection details, and private code or data.

## Verify before you claim

"Reproduced", "fixed" and "works" need output from a real CUBRID in the current task. Reading the code or passing offline tests is not enough for a claim about database behavior.

### Check an issue

Someone other than the finder should do this: another person, or an agent in a new session.

1. **Use only what the issue says.** Run its reproduction on fresh tables. If you need a step that is not written there, note it.
2. **Find where it goes wrong.** Print the SQL and parameters that the adapter sends. If they do not match the intended operation, the cause is the adapter. If they do, run them with cubrid-client alone and with `make csql`. If those results are right, look at how the adapter converts them. First check that the test and `make csql` use the same server and database: `make csql` ignores settings such as `CUBRID_TEST_HOST`.
3. **Check what is expected.** Compare with this repository's documentation and with a supported CUBRID version. A documented limit is not a bug.
4. **Give one result:** reproduced, not reproduced, or not enough information, with the evidence below. Comment on the issue only if the person agreed. For an existing `good first issue`, give the result to the person instead.

A maintainer decides what happens next. Do not close, relabel or prioritize the issue because of your result.

### Check a fix

- Show that the new test fails without the fix and passes with it. Run both.
- Write the value, commit, and read it back on a new connection.
- Cause the error once, then show that the same connection still works after a rollback.
- Run the cases next to the change again, not only the one from the issue.

### Evidence

Give the commit, the exact commands, the output of `SELECT VERSION()`, the package versions, and the output of both runs. Copy the output as it is. You may cut it with `...`, and you must remove passwords and private data. For anything that you did not run, write "not verified" and why.

### A separate server for checking

For another CUBRID version or a clean database, follow the [verification guide](docs/agents/verification.md). Never open existing data with another CUBRID version, and delete only a server that you started for the check.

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

## Release Process

Release Please proposes each release in a reviewed Release PR; tagging and npm
publication stay manual. Do **not** edit `CHANGELOG.md` or the version in
`package.json` in a normal PR. See [docs/RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md).

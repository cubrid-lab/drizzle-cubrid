# Peer dependency compatibility

`drizzle-cubrid` declares these peer ranges in `package.json`:

| Peer | Declared range | Why this floor | Why this ceiling |
| --- | --- | --- | --- |
| `drizzle-orm` | `>=0.44.1 <0.46.0` | 0.44.0 and older fail to type-check (below) | 0.46 and the 1.0 release candidates are untested |
| `cubrid-client` | `>=1.7.1 <2.0.0` | 1.7.1 is the floor and 1.7.2 the lockfile version, each verified against real CUBRID 11.4 and 11.2 servers; it is the 1.0 floor the maintainer decided on 2026-12-08 (below) | a 2.x driver may change its API |

A version outside these ranges is **unsupported**, even if it happens to install.
A version inside them is **verified** only where the tables below say so.

## drizzle-orm

Measured on 2026-11-13 (Node 24, tsup 9): install the version with
`npm install --no-save drizzle-orm@<version>`, then run `npx tsc --noEmit` and
`npx vitest run`. The first sweep (0.38.0 to 0.45.4) ran on the code before
#185; the rows marked † were rerun on the code of 0.4.x, before 1.0 removed the
0.x API. The failures below are in that API (`MySqlPreparedQuery`, the cache
module): the native-only code of 1.0 has not been re-measured on 0.44.0 and
older, so the floor stays at 0.44.1 until it is.

| Version | Type check | Unit tests | Status |
| --- | --- | --- | --- |
| 0.38.0, 0.39.0, 0.40.0, 0.41.0, 0.42.0 | fail: `drizzle-orm/cache/core/cache` does not exist; `MySqlPreparedQuery` takes no constructor arguments | 72 passed | unsupported |
| 0.43.1 † | fail, as above | 94 passed | unsupported |
| 0.44.0 † | fail: `MySqlPreparedQuery` requires a `Cache` argument | 94 passed | unsupported |
| 0.44.1 †, 0.44.3 † | pass | 94 passed | verified (0.44.1 is the floor checked in CI) |
| 0.44.2, 0.44.4 – 0.44.7, 0.45.0 | pass | 72 passed | verified |
| 0.45.4 † | pass | 94 passed | verified (lockfile version, CI and Node 18 consumer) |

The type check is the deciding column. The unit tests mock parts of
`drizzle-orm`, so they pass on versions the code cannot be compiled against,
and tsup 9 emits the bundle and declarations even when `tsc` reports errors.

CI checks both ends of the range on every code change:

- `lint-and-test` uses the lockfile version (newest supported). The Node 18
  packed-package consumer runs with the lockfile versions on the latest
  Node 18, and with both peer floors on the latest Node 18 and on Node 18.0.0.
- `Lowest supported drizzle-orm` installs the floor taken from
  `peerDependencies` and runs the type check, build and tests.
- `Packed package on live CUBRID 11.4` and `Packed package on live CUBRID
  11.2` run the live suite on the packed tarball with the lockfile versions and
  with both peer floors taken from `peerDependencies`; the release gate in
  `publish.yml` runs them again on the tag's tarball.

### drizzle-orm internals this package depends on

The native root entry, `drizzle-cubrid` (and its alias
`drizzle-cubrid/native`, [NATIVE_API.md](NATIVE_API.md)), imports only
Drizzle's database-neutral modules (`column`, `column-builder`, `entity`,
`table`, `utils`) and reaches these internals, all through
`src/native/internal.ts` and each checked on 0.44.1 and 0.45.4 (ADR 0007):

- the `Symbol.for('drizzle:Columns')` and `Symbol.for('drizzle:ExtraConfigColumns')`
  table keys;
- the `Symbol.for('drizzle:IsAlias')` and `Symbol.for('drizzle:OriginalName')`
  table keys of `aliasedTable()`;
- `ColumnBuilder#setName`;
- `SQL#decoder`, which `mapWith()` sets;
- the order in which `SQL#buildQueryFromSourceParams()` calls `prepareTyping()`
  and `escapeParam()`, and the chunks `inArray()` and `notInArray()` build,
  which the dialect overrides to expand `IN` lists (#239).

These are not part of Drizzle's documented public API and can change in any
minor release, which is one reason the ceiling is the next minor version.

Up to 0.4.x the 0.x API (`drizzle-cubrid/legacy`) also extended Drizzle's
MySQL classes and imported `drizzle-orm/mysql-core/session`,
`drizzle-orm/mysql-core/db`, `drizzle-orm/mysql-core/dialect`, the
`drizzle-orm/cache/core` types and `mapResultRow` from `drizzle-orm/utils`.
1.0 removed the 0.x API, and with it every one of those imports
([ADR 0010](adr/0010-promote-native-root-deprecate-0x.md), #192).

## cubrid-client

Measured the same way with `npm install --no-save cubrid-client@<version>`
(1.1.0 and 1.2.0 on the code before #185, the others on the current code).
The 1.7.2 row is the exception: its counts come from the CI run with the
lockfile version, described below the table, not from that command, and a
count differs between rows because the tests changed between runs:

| Version | Type check | Unit tests | Real CUBRID 11.4 | Status |
| --- | --- | --- | --- | --- |
| 1.0.0 – 1.2.0 | pass | 94 / 72 passed | not run | unsupported: `transaction()` takes no options; not verified against a server |
| 1.3.0 | pass | 94 passed | not run | unsupported: not verified against a server |
| 1.4.0 | pass | 94 passed | transaction isolation checks from #185; the packed live suite in CI while it was the floor (to the 1.0 candidate) | unsupported: below the floor |
| 1.6.0 | pass | 869 passed | live suite, packed live suite and fault injection in CI while it was the lockfile version (to 2026-12-08) | unsupported: below the floor |
| 1.7.1 | pass | 930 passed | live suite, packed live suite and fault injection in CI (the lockfile version from [#315](https://github.com/cubrid-lab/drizzle-cubrid/pull/315) to [#339](https://github.com/cubrid-lab/drizzle-cubrid/pull/339), and the floor) | verified |
| 1.7.2 | pass | 841 passed | live suite, packed live suite and fault injection in CI (the lockfile version since #339); see the run below | verified |

The packed live suite and fault injection (1.7.1 and 1.7.2) also run on CUBRID 11.2.
See [CUBRID server versions](#cubrid-server-versions). The first CI run with
1.7.1 as the lockfile version,
[run 48022858689](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48022858689)
(#315, 2026-12-08), and the `main` push run on its merge commit `95f56e8`,
[CI run 48027242146](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48027242146), each passed every selected job: 930 unit tests on Node 20 and
22, the live suite on 11.4 (210/210), the packed live suite on 11.4 and 11.2
with the lockfile peers (210/210 each) and the floor peers (204/204 each),
fault injection on 11.4 and 11.2 (22/22 each), and the Node 18 packed
consumer.

The CI run for the Node 24 change, [run 50411582244](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/50411582244) on the head of pull request #345 (not a run on `main`), used `cubrid-client` 1.7.2 as the lockfile version and passed every selected job: 841 unit tests on Node 20, 22 and 24, the live suite on 11.4 on Node 22 and on Node 24 (171/171 each), the packed live suite on 11.4 and 11.2 with the lockfile peers and the floor peers (171/171 in each of the four lanes), fault injection on 11.4 and 11.2 (20/20 each, on Node 22), and the Node 18 packed consumers. Node 24 is therefore verified for unit tests and for the source live suite on 11.4; the packed tarball and fault injection run on Node 22 and Node 18 only.

Passing unit tests and a clean install are not database compatibility. The
packed live suite runs against a real server with both the lockfile version and
the floor read from `peerDependencies` (1.7.2 and 1.7.1 today; the floor lane installs
exactly that version and fails otherwise); see
[What is verified](#what-is-verified-and-what-is-not).

**The 1.0 floor (maintainer decision, 2026-12-08):** `package.json` declares
`cubrid-client` `>=1.7.1 <2.0.0` on `main` for the 1.0 candidate (it was
`>=1.4.0 <2.0.0` through 0.4.x; the decision replaces an earlier one for
`>=1.5.0`). Not released: 0.4.x keeps `>=1.4.0`. Typed-bind streaming
([#298](https://github.com/cubrid-lab/drizzle-cubrid/issues/298),
[ADR 0008](adr/0008-prepared-queries-and-streaming.md#maintainer-decision-2026-12-08-later-the-same-day-supersedes-the-floor-and-scheduling-above))
is in 1.0 and done on `main` (not released). The `drizzle-orm` range stays
`>=0.44.1 <0.46.0` for 1.0.

## CUBRID server versions

The supported server versions for 1.0 were decided by the maintainer on
2026-12-08 ([ADR 0002](adr/0002-database-correctness-evidence.md#status-notes)):

| Server version | 1.0 status | Tested by this repository |
| --- | --- | --- |
| 11.4 | supported target | yes: the live CI jobs of every code change, and every release gate (a docs-only pull request skips them) ([What is verified](#what-is-verified-and-what-is-not)) |
| 11.2 | supported target | yes: on every code change the packed live suite (lockfile and floor peers) and fault injection, and in every release gate the packed live suite; the source-tree live suite runs on 11.4 only ([What is verified](#what-is-verified-and-what-is-not)) |
| 11.0 | not a supported target | no |
| 10.2 | not a supported target | no; known limitation below |

"Supported target" is the decision, not a test result. The 11.2 lanes were
added after a local run on 2026-12-08 against `cubrid/cubrid:11.2`
(`sha256:bbf8622a…`, `version()` 11.2.9.0866) on Node 24. With
`TZ=Asia/Seoul`, `tests/integration.test.ts` passed 210/210 on the source with
cubrid-client 1.7.1. The packed tarball passed 210/210 with the lockfile peers
and 204/204 with the peer floors, the floor registering fewer
version-dependent cases, and the CJS smoke passed in both. `tests/faults.test.ts`
passed 22/22 with cubrid-client 1.6.0 and with 1.7.1. The one fault test whose
outcome differs by server version is the database server restart during a
transaction: 11.2 answers the next statement with `-199`, 11.4 with `-224`
([Failures](NATIVE_API.md#failures)).

**CUBRID 10.2 limitation (composite keys):** a local run of the live suite on
CUBRID 10.2.18 (2026-12-07,
[#304](https://github.com/cubrid-lab/drizzle-cubrid/issues/304)) showed that
10.2 rejects a row-value `IN` list with exactly one row, `(a, b) in ((?, ?))`,
with `-181 Cannot coerce value of domain "sequence" to domain "integer"`. A
relational query whose `with` follows a relation on two or more columns builds
that SQL (`src/native/relational.ts`) when only one parent row's key is looked
up, for example after `findFirst()`, so it fails on 10.2. Two or more rows
work. 10.2 is unsupported, and this is not worked around for it.

## Node.js

`engines.node` is `>=18`. The Node 18 jobs install the packed tarball on the
latest Node 18 with the lockfile's peer versions and with the peer floors,
and on Node 18.0.0, the lowest version `engines.node` admits, with the peer
floors. Each imports it through CommonJS and ESM, type-checks it, and runs
the CommonJS live smoke test (`scripts/packed-live-cjs.cjs`) against CUBRID
11.4; see [CI validation](CI_VALIDATION.md). The release gate in
`publish.yml` still runs Node 18 with the lockfile peers only.

The package does not depend on `@types/node`. The value type of the native
`binary()` and `varbinary()` columns, `CubridBytes`, is Node's `Buffer` when
the consumer has Node's types and `Uint8Array` when it does not; the published
declarations never name `Buffer`, so they compile in both cases (#216).

## What is verified, and what is not

Every code change in CI (`.github/workflows/ci.yml`) and every release tag
before publishing (`.github/workflows/publish.yml`) runs these checks. A
release is published only if all of them pass, and what is published is the
tarball they tested.

| Check | Verified with |
| --- | --- |
| Live suite (`tests/integration.test.ts`) on the source | CUBRID 11.4 (`cubrid/cubrid:11.4`, pinned by digest), Node 22 and Node 24, `TZ=Asia/Seoul`, lockfile `drizzle-orm` and `cubrid-client` (CI only) |
| Live suite on the packed npm tarball, ESM: the tests through `drizzle-cubrid` and `drizzle-cubrid/migrator` (the DDL helper through `drizzle-cubrid/native`) | CUBRID 11.4 (the same digest) and CUBRID 11.2 (`cubrid/cubrid:11.2`, pinned by digest), the same Node and time zone; on each server once with the lockfile peers (`drizzle-orm` 0.45.4, `cubrid-client` 1.7.2) and once with the peer floors from `package.json` (`drizzle-orm` 0.44.1, `cubrid-client` 1.7.1) |
| CommonJS live smoke on the packed tarball | `require('drizzle-cubrid')` and `require('drizzle-cubrid/native')` (asserted to be the same module) against the same server, in both peer lanes: generated keys, BIGINT beyond 2^53, SET values, rollback and error propagation |
| Packed tarball imported on Node 18 | CommonJS and ESM, every entry point: `drizzle-cubrid` and `drizzle-cubrid/native` are the same module (and the same classes), `drizzle-cubrid/migrator` and `drizzle-cubrid/native/migrator` the same module (it reads a migrations folder), no warning on load, the removed 0.x names are not exported, and `drizzle-cubrid/legacy` fails with `ERR_PACKAGE_PATH_NOT_EXPORTED` for `require()` and `import()`; the latest Node 18 with the lockfile peers and with the peer floors, and Node 18.0.0 with the peer floors, each followed by the CommonJS live smoke test above against CUBRID 11.4 (CI only; the release gate runs Node 18 with the lockfile peers and no database) |
| Packed `.d.ts` on Node 18 | TypeScript 5.9 with `nodenext`: binary column types with and without `@types/node`; root and `/native` types are identical, removed 0.x names (`cubridSet`, `CubridRemovedExportError`, `mysqlEnum`) are not exported by the root, and `drizzle-cubrid/legacy` fails with TS2307 under `nodenext` and `node10`; with `skipLibCheck: false`, cubrid-client's `CubridClient` and `CubridPool` are accepted by `drizzle()` from the root, and no declaration outside drizzle-orm's has an error (`scripts/packed-types-check.mjs`) |
| Type check, build and unit tests | Node 20, 22 and 24 with the lockfile peers; Node 22 with the `drizzle-orm` floor |
| Lint and the foreign-dialect boundary | `src` and the packed tarball |
| Fault injection (`tests/faults.test.ts`, `npm run integration:faults`) on the source | CUBRID 11.4 and CUBRID 11.2 (the same pinned digests), each in a container of its own that the tests restart, pause and kill, Node 22, lockfile peers (CI only, not in the release gate) |

**Fault scenarios verified** (CUBRID 11.4 and 11.2, cubrid-client 1.7.2, the lockfile
version, and before it 1.7.1, the floor and the lockfile version until #339, and
1.6.0; the native API;
each test checks the persisted rows through a new
connection and that the pool recovers; what callers see is in
[Failures](NATIVE_API.md#failures)):

- A connection lost in a transaction (socket reset between statements, the
  reply of a statement lost, every CAS process killed with `kill -9`, a
  database server restart): rejects, commits nothing. Also through a single
  `CubridClient`.
- A database server restart and a broker restart between queries on a pool,
  and a server that refuses connections: the next query succeeds, or fails at
  once with `kind: 'connection-lost'` while the server is unreachable.
- A connection lost during COMMIT, before the COMMIT reached the server and
  after (reply lost), for `db.transaction()` and for an autocommit write: the driver's error is passed through unchanged
  with `outcomeUnknown: true`, and the real outcome (not committed / committed)
  is checked.
- Lock timeout in a transaction and in a nested transaction, a deadlock
  between two transactions and with a nested transaction as the victim, and
  a lock wait longer than `readTimeout`.
- A network stall with and without `readTimeout`, and the server container
  paused with `docker pause`.
- A relational query with `with` whose connection is lost between the root
  and the child statement.

**Prepared queries and streaming verified** (CUBRID 11.4 and 11.2, cubrid-client
1.7.2, the lockfile version, and 1.7.1, the floor (the lockfile version until #339;
before the 1.0 candidate also 1.4.0, and 1.6.0 before #315), the native API, in the live suite; see
[Prepared queries](NATIVE_API.md#prepared-queries) and
[Streaming](NATIVE_API.md#streaming)):

- A prepared select re-run with different placeholder values (`limit`
  included) under both bindings, prepared inserts with `$returningId()`,
  updates and deletes, and prepared relational queries with placeholder
  `where`, `limit` and `offset` at the root and a nested level; a missing
  value is refused before any statement.
- Under the default `binding: 'prepared'`, `iterator()` streams with typed
  binds (#298): the cases where literals differ (a NULL inside `OR` under
  `NOT`, trailing spaces in `LIKE`) return what `execute()` returns; with
  `{ literal: true }`, the documented differences from `execute()` pinned.
- Under each binding, `'prepared'` and `'literal'`: the same rows, or the
  same error, from `execute()`, a prepared `iterator()` and a direct
  `iterator()` over a matrix of 90+ conditions (quoted, escaped, Unicode and blank strings,
  NULL/`undefined` placeholders under `NOT`/`OR`, CHAR `IN` lists, BIGINT
  extremes, doubles, dates); 10,000 streamed rows on one pool connection,
  each equal to what `execute()` returns (BIGINT beyond 2^53, CHAR padding,
  DATETIME, SET); a set operation.
- The pool connection released (`stats().active` back to 0) after `break`,
  a throw in the loop, `return()` and an `AbortSignal`; three interleaved
  streams on three connections; a third stream on a pool of `max: 2`
  rejected with `kind: 'pool-timeout'`; a statement awaited inside the loop refused
  with `kind: 'stream-busy'` on a `CubridClient` and run on another
  connection of a pool; a server error at the first read and a decode error
  mid-stream releasing the connection; `iterator()` refused inside
  `db.transaction()` while a stream outside it reads only committed rows.
- `iterator()` on a cubrid-client transaction client passed to `drizzle()`
  (`client.transaction()`, `pool.transaction()`, `beginTransactionScope()`)
  and the connection of `pool.connection()`: with 1.7.1 it streams inside the
  transaction, with typed binds under `binding: 'prepared'` and with
  `{ literal: true }`, closes the cursor on `break`
  and `return()`, and a commit with a stream open is refused and rolled back,
  a rollback closes the stream, and `pool.transaction()` does not reuse the
  connection. (cubrid-client 1.4.0, below the floor, has no `stream()` on
  these clients, and `iterator()` refuses them.)

**SELECT-only database user verified** (CUBRID 11.4 and 11.2, the native API, in the
live suite, #265): a run-created user granted only `SELECT` on a run-created
table, reaching it through a synonym in its own schema, is refused a `select()`
with code `-494` before the grant and, after it, reads the exact rows with a
parameterized `select()`; `insert`, `update` and `delete` are each
refused by the server with code `-494` (`<verb> is not authorized on ...`),
passed through as cubrid-client's `QueryError`; a `select()` afterwards still
works, and a separate connection as the suite's user sees the rows and columns unchanged.
The user, synonym and table are dropped only if the run created them. This is
not a security review; other privileges (`ALTER`, `EXECUTE`, roles, `WITH
GRANT OPTION`) are not tested.

A live lane passes only if it ran a non-zero number of tests and none failed or
was skipped (`scripts/check-live-results.mjs`), and the server's `version()`
starts with the lane's version (`11.4` or `11.2`). Each packed lane records the server version, image digest,
Node, `drizzle-orm`, `cubrid-client`, package version, Git SHA, tarball sha512
and integrity, and test counts in the job summary and in an uploaded evidence
artifact (`scripts/packed-live.mjs`). On a tag, the publish job checks that the
tarball's integrity equals the one packed and its version equals the tag,
and that the version is higher than npm's current `latest`
([RELEASE_PROCESS.md](RELEASE_PROCESS.md#the-latest-dist-tag-guard)), then
runs `npm publish <tarball>`.

**Not verified:**

- CUBRID server versions other than 11.4 and 11.2: no test runs against them.
  That includes 10.2 and 11.0, which are not supported
  ([CUBRID server versions](#cubrid-server-versions)). On 11.2, the live suite
  runs only on the packed tarball, not on the source tree.
- `cubrid-client` versions other than 1.7.1 and 1.7.2 within the peer range, and `drizzle-orm` versions
  other than 0.44.1 and 0.45.4 against a live server (the type-check sweep
  above is offline).
- On Node 18, anything against a live server beyond the CommonJS live smoke
  test on CUBRID 11.4 (the ESM live suite runs on Node 22); Node 20 against a
  live server; Node 24 against the packed tarball on a live server or in fault
  injection (the source live suite runs on Node 24 on CUBRID 11.4); Node 26 or later.
- Fault scenarios other than those listed above: HA failover and
  replication, a server crash during recovery, broken TLS sessions, killing a
  transaction with `cubrid killtran`, and fault behavior with any other server or
  `cubrid-client` version.
- Windows and macOS: every job runs on Linux (`ubuntu-latest`).
- A TypeScript consumer of the packed `.d.ts` files beyond the cases of `scripts/packed-types-check.mjs` (other `moduleResolution` settings, `skipLibCheck: false`, TypeScript versions other than 5.9).
- Schema reflection, schema diffing and `ALTER` generation (#163). The migrator ([MIGRATIONS.md](MIGRATIONS.md)) is live-tested on CUBRID 11.4 and 11.2 only, for the DDL kinds [ADR 0009](adr/0009-cubrid-native-migrations.md) lists. Indexes and foreign keys generated from native tables (#157) are live-tested on CUBRID 11.4 and 11.2 only; descending, function-based and filtered indexes are not generated.
- Streaming memory use beyond the row count: the bound of one server reply
  is cubrid-client's contract (`stream()`), not measured by these tests.

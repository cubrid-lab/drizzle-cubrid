# Roadmap

> **Last updated**: 2026-12-28 (2.0 plan); other sections 2026-12-18
>
> This roadmap reflects current priorities.

## Links

- 📋 [GitHub Milestones](https://github.com/cubrid-lab/drizzle-cubrid/milestones)

## Released — 0.4.0 — drizzle-orm's spellings

- `.autoincrement()` on `smallint`, `integer`/`int` and `bigint`, the name
  drizzle-orm's builders use; `.autoIncrement()` stays as a `@deprecated`
  alias through 1.x
- `drizzle({ client, ...config })`, the form drizzle-orm's drivers accept,
  alongside `drizzle(client, config?)`; no connection or URL forms
  ([#306](https://github.com/cubrid-lab/drizzle-cubrid/pull/306))
- Both are additive: peer ranges, exports and migration files are unchanged
  from 0.3.3. See the [release notes](docs/releases/v0.4.0.md)

The released native API also provides tables, column codecs, indexes and foreign
keys, SELECT/JOIN/DML, transactions with savepoints, relational queries with
`with` ([#158](https://github.com/cubrid-lab/drizzle-cubrid/issues/158)),
prepared queries and streaming of selects and set operations
([#165](https://github.com/cubrid-lab/drizzle-cubrid/issues/165)), and the
SQL-file migrator with an initial-schema generator
([#163](https://github.com/cubrid-lab/drizzle-cubrid/issues/163),
[MIGRATIONS.md](docs/MIGRATIONS.md)). Streaming inside `db.transaction()` and
of relational queries is refused ([NATIVE_API.md](docs/NATIVE_API.md#streaming)).
All of it is live-tested on CUBRID 11.4 and, on the packed tarball, 11.2.

## Released — 0.3.x — Native dialect at the root

- `drizzle-cubrid` becomes the CUBRID-native dialect; `drizzle-cubrid/native`
  stays as an alias through 1.x, and `drizzle-cubrid/migrator` joins
  `drizzle-cubrid/native/migrator` ([ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md))
- The MySQL-based 0.x API moves to `drizzle-cubrid/legacy`, deprecated with a
  one-time `DRIZZLE_CUBRID_LEGACY` warning ([migration guide](docs/MIGRATING_FROM_0X.md))
- Released in the 0.3.x line. `v0.3.0` was tagged but never published to npm;
  0.3.1 is the first published 0.3 version, followed by 0.3.2 and 0.3.3. See the
  [changelog](CHANGELOG.md) and the [release notes](docs/releases/)

## Outstanding before v1.0.0

The native API is released but not frozen. These remain open:

- **Maintainer decisions ([#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155)):**
  decided on 2026-12-08, see [Decided for 1.0](#decided-for-10-2026-12-08)
  below. Still open: the rest of the 1.0 public API review, and the design
  sign-off items that have no evidence yet
  ([DESIGN_SIGNOFF.md](docs/DESIGN_SIGNOFF.md)).
  Closed implementation issues and accepted ADRs are not sign-off. #155 also
  tracks accepting the [0.x migration guide](docs/MIGRATING_FROM_0X.md)'s
  guidance for the legacy manual-transaction fallback (documented in #303),
  and moving the TypeScript
  Cookbook reference in `.github/workflows/publish.yml` to a verified
  Cookbook revision once
  [cubrid-cookbook-typescript#1](https://github.com/cubrid-lab/cubrid-cookbook-typescript/issues/1)
  provides one.
- **Legacy removal ([#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)):**
  done on `main` for the 1.0 candidate, as
  [ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md) decides:
  `drizzle-cubrid/legacy`, every MySQL-derived module, the root's
  placeholders for 0.x names, `CubridRemovedExportError` and `RemovedFromRoot`
  are removed, and the foreign-dialect baseline is empty. `drizzle-cubrid/native`
  and `drizzle-cubrid/native/migrator` stay. Users of the 0.x API stay on
  0.4.x or migrate ([migration guide](docs/MIGRATING_FROM_0X.md)). Not
  released: the 1.0.0 version and its release notes come with the release.
- **Release checks:** the existing source, packed-package, Node 18,
  peer, live CUBRID and Cookbook checks pass for the exact 1.0 candidate
  ([RELEASE_POLICY.md](docs/RELEASE_POLICY.md#10-release-gate)).
- **Node.js 24 in CI ([#340](https://github.com/cubrid-lab/drizzle-cubrid/issues/340)):**
  since [#345](https://github.com/cubrid-lab/drizzle-cubrid/pull/345), the unit
  tests run on Node 24, the current Active LTS line, in `ci.yml` and
  `publish.yml`, and the live CUBRID 11.4 suite runs on Node 22 and 24 in
  `ci.yml`. `engines.node` stays `>=18`.

### Order of the 1.0.0 release (plan, 2026-12-18)

Each merge to `main` can regenerate Release PR
[#322](https://github.com/cubrid-lab/drizzle-cubrid/pull/322), and the
candidate evidence must describe the head that is merged. So the changes that
move it go in first and the evidence is recorded once. The numbered steps of
[RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md#releasing) stay authoritative;
this is the order of the work before them:

1. Merge the changes for the candidate. The CodeRabbit configuration
   ([#320](https://github.com/cubrid-lab/drizzle-cubrid/pull/320)), Node 24 in
   CI ([#345](https://github.com/cubrid-lab/drizzle-cubrid/pull/345), for
   [#340](https://github.com/cubrid-lab/drizzle-cubrid/issues/340)) and the
   `cubrid-client` 1.7.2 lockfile update
   ([#339](https://github.com/cubrid-lab/drizzle-cubrid/pull/339)) are merged;
   this roadmap is the last.
2. Update the statements that no longer match the candidate
   ([#346](https://github.com/cubrid-lab/drizzle-cubrid/pull/346)): the curated
   [release notes](docs/releases/v1.0.0.md) gave 1.7.1 as the lockfile
   version and listed later `cubrid-client` versions and Node 24 as not
   verified, and step 6 publishes that file as the GitHub Release body. Make
   the same change to the current-compatibility statements in
   [COMPATIBILITY.md](docs/COMPATIBILITY.md) and [NATIVE_API.md](docs/NATIVE_API.md),
   and keep the historical 1.7.1 floor evidence, which names the lockfile used
   for that run.
3. Re-check the Release PR: fold and review the changelog (release process
   step 4) and wait for its CI on the new head, including the Security Scans
   `audit`. A Release PR opened with `GITHUB_TOKEN` runs no CI until it is
   closed and reopened ([release process](docs/RELEASE_PROCESS.md#releasing),
   step 2).
4. Record that run in [DESIGN_SIGNOFF.md](docs/DESIGN_SIGNOFF.md)
   ([#337](https://github.com/cubrid-lab/drizzle-cubrid/pull/337)), which today
   covers the older head `989be5f` only.
5. Just before merging, compare the head of #322 with the head recorded in
   #337. If a push to `main` regenerated #322 in between (a new releasable
   commit, or a new UTC date in its heading), the evidence no longer describes
   it: run steps 3 and 4 again. Then merge #322 and, **before tagging**, run the
   provenance check and the similarity scan on the merge commit and confirm that
   the Security Scans `audit` on that commit passed (release process step 6).
   The tag waits for these checks, because `publish.yml` runs no audit and the
   merge can include dependency changes the Release PR head did not have.
6. Push the `v1.0.0` tag; `publish.yml` runs the release gate and publishes.
   Then replace the GitHub Release body with the reviewed notes (release
   process step 8).
7. Close #155 and #192 and move this section to "Released".

The [v1.0.0 milestone](https://github.com/cubrid-lab/drizzle-cubrid/milestone/1)
holds these issues.

### Decided for 1.0 (2026-12-08)

Maintainer decisions; each item says when it is made, or that it is not made
yet. A decision recorded here is not an implementation.

- **Supported server versions:** CUBRID 11.2 and 11.4. 10.2 and 11.0 are not
  supported targets; 10.2 has a known composite-key limitation
  ([#304](https://github.com/cubrid-lab/drizzle-cubrid/issues/304),
  [COMPATIBILITY.md](docs/COMPATIBILITY.md#cubrid-server-versions)).
- **Before 1.0, non-breaking:** `.autoincrement()`, the name drizzle-orm's
  builders use, with `.autoIncrement()` kept as a `@deprecated` alias through
  1.x; and the `drizzle({ client, ...config })` form. No connection or URL
  forms. Done in [#306](https://github.com/cubrid-lab/drizzle-cubrid/pull/306), released in 0.4.0.
- **In 1.0:** remove `CubridRemovedExportError` and the `RemovedFromRoot`
  type, and the deprecated inference of isolation support from a
  `transaction()` that declares two or more parameters
  ([ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md#status-notes)).
  `CubridRemovedExportError` and `RemovedFromRoot` are removed on `main` with
  the legacy removal (#192). The inference is removed on `main` for the 1.0
  candidate, not released: an undeclared client other than cubrid-client's
  standard `transaction()` is refused an isolation level whatever its
  parameters ([Transactions](docs/NATIVE_API.md#transactions),
  [migration note](docs/MIGRATING_FROM_0X.md#isolation-levels-on-a-wrapped-or-instrumented-client)).
- **`cubrid-client` floor for 1.0:** `>=1.7.1 <2.0.0` (this replaces the
  earlier `>=1.5.0`), confirmed only once a CI run with 1.7.1 as the
  lockfile version passes on CUBRID 11.4 and 11.2. [#315](https://github.com/cubrid-lab/drizzle-cubrid/pull/315)
  made 1.7.1 the lockfile version, and the `main` push run on its merge commit
  `95f56e8`, [CI run 48027242146](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48027242146), passed every selected
  job on 11.4 and 11.2. Done on `main` for the 1.0 candidate: `package.json`
  declares `>=1.7.1 <2.0.0`, and the packed live suite's floor lane installs
  exactly 1.7.1 on 11.4 and 11.2. Not released; 0.4.x keeps `>=1.4.0 <2.0.0`
  ([ADR 0008](docs/adr/0008-prepared-queries-and-streaming.md)).
- **Typed-bind streaming ([#298](https://github.com/cubrid-lab/drizzle-cubrid/issues/298)) is in 1.0**,
  with the contract that a custom client's `stream()` honors the `binding`
  option it is given. Done on `main` for the 1.0 candidate, not released:
  under `binding: 'prepared'`, `iterator()` passes `binding: 'prepared'` to
  `stream()`, and the refusal without `{ literal: true }` is gone
  ([Streaming](docs/NATIVE_API.md#streaming)).
- **`drizzle-orm` range for 1.0:** kept at `>=0.44.1 <0.46.0`. drizzle-orm
  1.x most likely means a drizzle-cubrid 2.0
  ([ADR 0007](docs/adr/0007-drizzle-extension-boundary.md#status-notes)).
- **Public API:** the constructors of exported classes are not covered by
  SemVer ([ADR 0001](docs/adr/0001-release-governance.md#status-notes)).
  [NATIVE_API.md](docs/NATIVE_API.md#what-semver-covers-from-10) states what
  SemVer covers from 1.0; apart from the decided items it marks, that is
  part of the 1.0 API review, which is open.
- **Migrator stable at 1.0:** file-name and numbering rules, checksum, record
  and lock tables, record matching, one transaction per migration, the set of
  refusals (no new refusal in 1.x), and `migrate()`'s signature, result and
  error codes are frozen for 1.x. `generateInitialMigration()` is stable in
  meaning, not in bytes
  ([ADR 0009](docs/adr/0009-cubrid-native-migrations.md#status-notes)).
  Stated in [MIGRATIONS.md](docs/MIGRATIONS.md#stability-in-1x) and pinned
  by tests; it takes effect with 1.0.0.
- **Release gate:** the Cookbook's minimum-peer leg for an adapter release
  reads the `cubrid-client` floor from the candidate tarball's
  `peerDependencies`. Open in
  [cubrid-cookbook-typescript#6](https://github.com/cubrid-lab/cubrid-cookbook-typescript/pull/6);
  this repository's workflows still pin the earlier Cookbook commit.
- **Design sign-off:** the design-first, setup, Node 18 and TDD-contract items
  that have evidence are signed; the CUBRID-only items are signed on the 1.0
  candidate ([DESIGN_SIGNOFF.md](docs/DESIGN_SIGNOFF.md)). Later on
  2026-12-08, **Verification design** was signed on `main` CI run
  [48010092747](https://github.com/cubrid-lab/drizzle-cubrid/actions/runs/48010092747),
  which includes the CUBRID 11.2 lanes, and the CUBRID-only box on Drizzle
  primitives was reworded to state that the dialect relies on drizzle-orm
  internals (it stays unchecked).

## After 1.0.0: 1.x maintenance

1.x keeps its contract: `drizzle-orm >=0.44.1 <0.46.0`, `cubrid-client
>=1.7.1 <2.0.0` and `engines.node >=18`
([ADR 0006](docs/adr/0006-node-18-support-through-1x.md)). It takes fixes and
verification, such as generated IDs under concurrent inserts
([#338](https://github.com/cubrid-lab/drizzle-cubrid/issues/338)). The
[1.x maintenance milestone](https://github.com/cubrid-lab/drizzle-cubrid/milestone/2)
holds this work.

## 2.0 plan (not started)

Planned on 2026-12-18; the scope is open in
[#342](https://github.com/cubrid-lab/drizzle-cubrid/issues/342).
[ADR 0011](docs/adr/0011-scope-and-timing-of-2-0.md) proposes it, and nothing here is
decided until that ADR is **Accepted**. The
[2.0.0 milestone](https://github.com/cubrid-lab/drizzle-cubrid/milestone/3)
holds the work.

Proposed breaking changes:

- **drizzle-orm 1.x support**, the main reason for a 2.0
  ([ADR 0007](docs/adr/0007-drizzle-extension-boundary.md#status-notes)).
  Measured on `1.0.0-rc.6` in
  [#341](https://github.com/cubrid-lab/drizzle-cubrid/issues/341): the column,
  table and relational code needs rework, and column codecs are skipped without
  an error.
- **Node.js minimum 24**, with cubrid-client 2.0. Every 1.x release keeps Node 18
  ([ADR 0006](docs/adr/0006-node-18-support-through-1x.md)).
- **`cubrid-client ^2`**, including its UTC temporal default.

Proposed order:

1. drizzle-cubrid 1.0.0 is released ([above](#order-of-the-100-release-plan-2026-12-18)).
2. The work starts when drizzle-orm 1.0 is stable. On 2026-12-28 npm `latest`
   was 0.45.4 and the newest candidate `1.0.0-rc.6`.
3. cubrid-client 2.0
   ([cubrid-client#390](https://github.com/cubrid-lab/cubrid-client/issues/390))
   is released first.
4. drizzle-cubrid 2.0 follows, with one migration guide for both packages.

## Deferred

Not part of the 1.0 or 2.0 plans above; each needs its own scope and evidence:

- CUBRID server versions other than 11.2 and 11.4
- Schema diffing, `ALTER` generation, catalog reflection, and Drizzle Kit or
  Drizzle Studio (Drizzle Kit's MySQL mode is not a supported path)
- Column builders for JSON, BLOB, CLOB, ENUM and zone-aware date types
  ([not supported](docs/NATIVE_API.md#not-supported-in-the-native-dialect))

These are plans, not shipped features; see the
[PRD](docs/PRD.md#native-architecture-status).

## Compatibility

Node.js 18+ (`engines.node` `>=18.0.0`), `drizzle-orm` `>=0.44.1 <0.46.0`, `cubrid-client` `>=1.7.1 <2.0.0` (0.4.x: `>=1.4.0 <2.0.0`). 1.0 targets CUBRID 11.2 and 11.4; both are tested in CI. See [peer dependency compatibility](docs/COMPATIBILITY.md) for what is verified and for the [server versions](docs/COMPATIBILITY.md#cubrid-server-versions).

# Roadmap

> **Last updated**: 2026-12-07
>
> This roadmap reflects current priorities.

## Links

- 📋 [GitHub Milestones](https://github.com/cubrid-lab/drizzle-cubrid/milestones)

## Released — 0.3.x — Native dialect at the root

- `drizzle-cubrid` becomes the CUBRID-native dialect; `drizzle-cubrid/native`
  stays as an alias through 1.x, and `drizzle-cubrid/migrator` joins
  `drizzle-cubrid/native/migrator` ([ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md))
- The MySQL-based 0.x API moves to `drizzle-cubrid/legacy`, deprecated with a
  one-time `DRIZZLE_CUBRID_LEGACY` warning ([migration guide](docs/MIGRATING_FROM_0X.md))
- Released in the 0.3.x line. `v0.3.0` was tagged but never published to npm;
  0.3.1 is the first published 0.3 version, followed by 0.3.2 and 0.3.3. See the
  [changelog](CHANGELOG.md) and the [release notes](docs/releases/)

As of 0.3.3, the released native API also provides tables, column codecs, indexes and foreign
keys, SELECT/JOIN/DML, transactions with savepoints, relational queries with
`with` ([#158](https://github.com/cubrid-lab/drizzle-cubrid/issues/158)),
prepared queries and streaming of selects and set operations
([#165](https://github.com/cubrid-lab/drizzle-cubrid/issues/165)), and the
SQL-file migrator with an initial-schema generator
([#163](https://github.com/cubrid-lab/drizzle-cubrid/issues/163),
[MIGRATIONS.md](docs/MIGRATIONS.md)). Streaming inside `db.transaction()` and
of relational queries is refused ([NATIVE_API.md](docs/NATIVE_API.md#streaming)).
All of it is live-tested on CUBRID 11.4 only.

## Outstanding before v1.0.0

The native API is released but not frozen. These remain open:

- **Maintainer decisions ([#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155)):**
  review and record the 1.0 public API (including `.autoIncrement()`, the
  supported `drizzle(...)` forms, and whether `CubridRemovedExportError` and
  `RemovedFromRoot` stay), the peer ranges for the candidate, the stability
  contract of the migrator and `generateInitialMigration()`, and design
  sign-off ([DESIGN_SIGNOFF.md](docs/DESIGN_SIGNOFF.md), not signed off).
  Closed implementation issues and accepted ADRs are not sign-off. #155 also
  tracks accepting the [0.x migration guide](docs/MIGRATING_FROM_0X.md)'s
  guidance for the legacy manual-transaction fallback (documented in #303),
  and moving the TypeScript
  Cookbook reference in `.github/workflows/publish.yml` to a verified
  Cookbook revision once
  [cubrid-cookbook-typescript#1](https://github.com/cubrid-lab/cubrid-cookbook-typescript/issues/1)
  provides one.
- **Legacy removal ([#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)):**
  remove `drizzle-cubrid/legacy` and every MySQL-derived module, so the
  foreign-dialect baseline is empty, on the reviewed 1.0 candidate, as
  [ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md) decides. Not
  done in a 0.3 patch.
- **Supported server versions:** which CUBRID server versions 1.0 supports,
  including whether 10.2 is one, is undecided. Only 11.4 is tested;
  [#304](https://github.com/cubrid-lab/drizzle-cubrid/issues/304) records a
  failing one-row composite-key relational lookup on 10.2.
- **Release checks:** the existing source, packed-package, Node 18,
  peer, live CUBRID and Cookbook checks pass for the exact 1.0 candidate
  ([RELEASE_POLICY.md](docs/RELEASE_POLICY.md#10-release-gate)).

## Conditional

- **Streaming with typed binds ([#298](https://github.com/cubrid-lab/drizzle-cubrid/issues/298)):**
  only together with a reviewed decision to raise the `cubrid-client` peer
  floor to 1.5.0 or later. Until then `iterator()` under prepared binding is
  refused without `{ literal: true }`; if the floor is not raised, #298 closes
  as not planned.

## Deferred

Not part of the outstanding 1.0 work; each needs its own scope and evidence:

- Adding CUBRID server versions other than 11.4, unless the 1.0 server-version
  decision above includes them
- Drizzle ORM 1.x
- Schema diffing, `ALTER` generation, catalog reflection, and Drizzle Kit or
  Drizzle Studio (Drizzle Kit's MySQL mode is not a supported path)
- Column builders for JSON, BLOB, CLOB, ENUM and zone-aware date types
  ([not supported](docs/NATIVE_API.md#not-supported-in-the-native-dialect))

These are plans, not shipped features; see the
[PRD](docs/PRD.md#native-architecture-status).

## Compatibility

Node.js 18+ (`engines.node` `>=18.0.0`), `drizzle-orm` `>=0.44.1 <0.46.0`, `cubrid-client` `>=1.4.0 <2.0.0`. Only CUBRID 11.4 is tested; see [peer dependency compatibility](docs/COMPATIBILITY.md) for what is verified, and [#304](https://github.com/cubrid-lab/drizzle-cubrid/issues/304) for 10.2.

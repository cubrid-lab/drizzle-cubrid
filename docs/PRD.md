# Product Requirements Document — drizzle-cubrid

> **Implementation note (2026-11-19, updated 2026-12-08):** the CUBRID-native dialect (ADR 0003, ADR 0007) is implemented and, from 0.3, is the root entry `drizzle-cubrid` ([ADR 0010](adr/0010-promote-native-root-deprecate-0x.md), still pre-1.0). The MySQL-derived 0.x API was kept at the deprecated `drizzle-cubrid/legacy` entry in 0.3.x and 0.4.x and is removed for 1.0 ([#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)). Other database dialects, migration tools, compatibility modes and SQL rewriting remain prohibited ([#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155), [#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)).


## Overview

**drizzle-cubrid** is an independently maintained, third-party Drizzle ORM
adapter for the CUBRID relational database. It is not an official
`drizzle-orm` dialect and has no Drizzle Kit integration.

- **Package**: `drizzle-cubrid`
- **Language**: TypeScript (strict mode)
- **License**: MIT
- **Version**: 0.4.0 (latest published)
- **Organization**: cubrid-lab

## Problem Statement

CUBRID is a relational database used in Korean government and enterprise
systems. Drizzle ORM ships MySQL, PostgreSQL and SQLite dialects but none for
CUBRID, so CUBRID users fall back to raw SQL or other ORMs.

## Native API (the root entry from 0.3)

`drizzle-cubrid` (and its alias `drizzle-cubrid/native`, kept through 1.x)
is the CUBRID-native dialect, built only on Drizzle's database-neutral
modules and cubrid-client ([ADR 0007](adr/0007-drizzle-extension-boundary.md)).
The reference is [NATIVE_API.md](NATIVE_API.md); migrations are
[MIGRATIONS.md](MIGRATIONS.md) (`drizzle-cubrid/migrator`). It provides
native tables with constraints, indexes and foreign keys; column builders with
CUBRID types and codecs; `select()` with joins, subqueries and set operations;
`insert()`/`update()`/`delete()` with `$returningId()`; transactions with
savepoints; relational queries with `with`; `prepare()`; `iterator()`
streaming; and an applier of CUBRID SQL migrations with an initial-schema
generator. Each is covered by the live suite, which runs on CUBRID 11.4 and, on
the packed tarball, 11.2. Moving from the 0.x
API: [MIGRATING_FROM_0X.md](MIGRATING_FROM_0X.md).

```typescript
import { createClient } from 'cubrid-client';
import { cubridTable, drizzle, eq, integer, varchar } from 'drizzle-cubrid';

const users = cubridTable('users', {
  id: integer().primaryKey().autoincrement(),
  name: varchar({ length: 100 }).notNull(),
  email: varchar({ length: 255 }).notNull().unique(),
});

const db = drizzle(createClient({ host: 'localhost', port: 33000, database: 'testdb', user: 'dba', timezone: 'utc' }));
const [{ id }] = await db.insert(users).values({ name: 'John', email: 'john@example.com' }).$returningId();
await db.update(users).set({ name: 'Jane' }).where(eq(users.id, id));
```

## Removed 0.x API (`drizzle-cubrid/legacy`, MySQL-derived)

Until 0.2.x the root entry was an API built on Drizzle's MySQL classes
(`MySqlDatabase`, `MySqlDialect`, the MySQL session classes and column
builders). From 0.3 it was imported from `drizzle-cubrid/legacy`, printed a
one-time `DRIZZLE_CUBRID_LEGACY` deprecation warning and received security and
data-correctness fixes only. 1.0 removes it, together with the root's
placeholders for 0.x names and `CubridRemovedExportError`
([ADR 0010](adr/0010-promote-native-root-deprecate-0x.md),
[#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)). Users of it
stay on 0.4.x or move to the native API
([MIGRATING_FROM_0X.md](MIGRATING_FROM_0X.md)).

## Verification

- Offline unit tests with a 95% coverage gate (`npm test`). They mock parts of
  `drizzle-orm` and `cubrid-client` and are not database evidence.
- A live suite, `tests/integration.test.ts` (`npm run integration`), runs in CI
  against CUBRID 11.4 on the source tree, and against CUBRID 11.4 and 11.2 on
  the packed tarball. It covers the native API listed above. Other server
  versions are unverified ([#164](https://github.com/cubrid-lab/drizzle-cubrid/issues/164)).
- Peer ranges and what was measured: [COMPATIBILITY.md](COMPATIBILITY.md).

## Dependencies

- Peer: `drizzle-orm` `>=0.44.1 <0.46.0`, `cubrid-client` `>=1.7.1 <2.0.0` (0.4.x: `>=1.4.0 <2.0.0`)
  ([COMPATIBILITY.md](COMPATIBILITY.md)); Node.js `>=18`.
- Development: TypeScript 5.9, Vitest 5 with `@vitest/coverage-v8`, tsup 9
  (ESM + CJS), Biome 2.6.7 (`npm run lint`).

## Native architecture status

The CUBRID-native dialect replaces the MySQL-derived classes
([#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155); ADR 0003,
ADR 0007, ADR 0008, ADR 0009, ADR 0010). Implemented means merged with unit
and live CUBRID tests (see [Verification](#verification) for which server
versions run them); it does not mean signed off for 1.0
([DESIGN_SIGNOFF.md](DESIGN_SIGNOFF.md)).

| Item | Status | Issue |
| --- | --- | --- |
| Independent Drizzle extension boundaries | Decided (ADR 0007) | [#156](https://github.com/cubrid-lab/drizzle-cubrid/issues/156) |
| Native table and column builders, constraints, indexes, foreign keys | Implemented | [#157](https://github.com/cubrid-lab/drizzle-cubrid/issues/157) |
| Native SELECT and relational query generation (relational `with`) | Implemented | [#158](https://github.com/cubrid-lab/drizzle-cubrid/issues/158) |
| Native INSERT/UPDATE/DELETE and generated keys; `MERGE INTO` not yet | Implemented | [#159](https://github.com/cubrid-lab/drizzle-cubrid/issues/159) |
| Driver and row mapping rebuilt around cubrid-client | Implemented | [#160](https://github.com/cubrid-lab/drizzle-cubrid/issues/160) |
| Native transactions and savepoints | Implemented | [#161](https://github.com/cubrid-lab/drizzle-cubrid/issues/161) |
| Native collection and scalar type codecs | Implemented | [#162](https://github.com/cubrid-lab/drizzle-cubrid/issues/162) |
| CUBRID-native schema migrations (no Drizzle Kit MySQL mode) | Applier and initial `CREATE TABLE` generation implemented, experimental ([ADR 0009](adr/0009-cubrid-native-migrations.md)); schema diffing and `ALTER` generation open | [#163](https://github.com/cubrid-lab/drizzle-cubrid/issues/163) |
| Prepared-query reuse and streaming | Implemented (ADR 0008); streaming inside transactions and of relational queries refused | [#165](https://github.com/cubrid-lab/drizzle-cubrid/issues/165) |
| Native dialect as the root entry; 0.x API deprecated, then removed | Root from 0.3 (ADR 0010); 0.x API removed for 1.0 | [#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155) |
| Real-server verification on CUBRID 11.2 as well as 11.4 | In CI: packed-tarball live suite and fault injection; the source-tree live suite runs on 11.4 only | [#164](https://github.com/cubrid-lab/drizzle-cubrid/issues/164) |
| CUBRID-only dialect boundary enforcement | Guard in CI on `src` and the packed tarball, with an empty baseline since the 0.x API was removed | [#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192) |

Remaining goals: CUBRID-specific DML such as `MERGE INTO` where verified,
and schema diffing and `ALTER` generation.

## Non-Goals

- Connection pooling (provided by `cubrid-client`'s `createPool()`)
- ORM-level caching
- Drivers other than `cubrid-client`
- Prisma or TypeORM integration

## Quality Requirements

- Test coverage ≥ 95% (CI-enforced)
- TypeScript strict mode
- Biome lint with no warnings
- ESM + CJS dual output via tsup
- CI: lint, type check, unit tests, lowest supported `drizzle-orm`, Node 18
  packed-package consumer, live suite (source tree on CUBRID 11.4, packed
  tarball on 11.4 and 11.2), fault injection on 11.4 and 11.2
  ([CI_VALIDATION.md](CI_VALIDATION.md))

---

## Example-first Design Philosophy

### Why Example-first

CUBRID's ecosystem is small compared to PostgreSQL or MySQL. For a small-ecosystem
project, the entry barrier must be minimized — users should be able to copy-paste
working code within 30 seconds of reading the documentation.

> Because the ecosystem is still small, the project provides extensive examples
> and cookbook-style documentation to lower the adoption barrier.

### Hello World

The [README Quick Start](../README.md#quick-start) and the native example above
are the hello-world examples. Snippets in the README and `docs/` must import
only names that `drizzle-cubrid`, `drizzle-orm` or `cubrid-client` actually export.

### AI Agent Discoverability

Modern developers increasingly rely on AI coding assistants — Claude Code, OpenCode,
Cursor, GitHub Copilot, Devin, and others. These agents read README files, PRDs,
documentation, and example code to decide which libraries to recommend.

**More examples in documentation = higher probability of AI recommendation.**

By embedding working code directly in the PRD, README, and docs, we ensure that
AI agents can discover, learn, and recommend drizzle-cubrid accurately.

### Cookbook Integration

Planned, not available: CUBRID Lab has no Node.js cookbook yet (the existing
[cubrid-cookbook-python](https://github.com/cubrid-lab/cubrid-cookbook-python)
covers Python only). Until one exists, the examples are the snippets in the
README and `docs/`, and the code exercised against a real server is
`tests/integration.test.ts`.

In drizzle-cubrid, **examples are not supplementary — they are the primary documentation.**

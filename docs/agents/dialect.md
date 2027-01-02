# Dialect guide

> Moved from the root [AGENTS.md](../../AGENTS.md), kept here to keep that file short. Scope: generated SQL, types, reflection and migrations.
> The root file still applies. Where a rule below says "this file", it means AGENTS.md and its guides.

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
([COMPATIBILITY.md](../COMPATIBILITY.md#cubrid-server-versions)). Facts below that come from
outside this repository are labeled as comparison evidence, not as this
repository's test results or policy.

| Topic | CUBRID server | drizzle-cubrid (native API) |
|---|---|---|
| `RETURNING` | No `RETURNING` clause | No `.returning()`; `insert().$returningId()` uses the driver's generated keys ([NATIVE_API.md](../NATIVE_API.md#returningid)) |
| Boolean | No `BOOLEAN` column type (11.4 rejects it) | `boolean()` is a `SMALLINT` storing 1/0 |
| JSON | A native `JSON` type and JSON functions since CUBRID 10.2 (comparison evidence: [cubrid-cookbook-python JSON recipe](https://github.com/cubrid-lab/cubrid-cookbook-python/blob/main/fundamentals/json/01_json_crud.py)); not measured by this repository | No `json` column builder ([not supported](../NATIVE_API.md#not-supported-in-the-native-dialect)); relational queries do not use JSON aggregation ([how they load](../NATIVE_API.md#how-it-loads)) |
| Collections | `SET`, `MULTISET` and `SEQUENCE` collection types, no `ARRAY` | `set()`, `multiset()` and `sequence()` builders ([Collections](../NATIVE_API.md#collections)) |
| Sequences and auto-increment | `AUTO_INCREMENT` columns, and `CREATE SERIAL` objects (a `CREATE SERIAL` rolls back with its transaction on 11.4, [ADR 0009](../adr/0009-cubrid-native-migrations.md)) | `.autoincrement()` on `smallint`, `integer` and `bigint`; no API for serial objects (write them in a [migration](../MIGRATIONS.md)). `serial()` is a 0.x builder that the root refuses |
| Savepoints | `SAVEPOINT` and `ROLLBACK TO SAVEPOINT`, no `RELEASE SAVEPOINT` | Nested `tx.transaction()` uses a savepoint that stays until the transaction ends ([Transactions](../NATIVE_API.md#transactions)) |
| DDL in a transaction | On 11.4, a rollback undoes the measured DDL kinds, and DDL does **not** commit the DML before it; statement kinds not listed in ADR 0009 were not measured ([ADR 0009](../adr/0009-cubrid-native-migrations.md), live tests `DDL in a transaction on CUBRID`) | The migrator runs each migration in one transaction |
| Who commits | The driver: outside `transaction()`, cubrid-client sends each statement with CAS autocommit on; inside, autocommit is off on the transaction's connection until it commits ([ADR 0009](../adr/0009-cubrid-native-migrations.md)) | A write outside `db.transaction()` is committed by the driver when it runs |
| Isolation levels | The MVCC engine (CUBRID 10.0 and later) has three levels: `READ COMMITTED` (the default), `REPEATABLE READ` and `SERIALIZABLE`; no `READ UNCOMMITTED` (comparison evidence: [sqlalchemy-cubrid isolation levels](https://github.com/cubrid-lab/sqlalchemy-cubrid/blob/main/docs/ISOLATION_LEVELS.md)). The six numeric levels of older releases do not apply | `db.transaction(cb, { isolationLevel })` accepts `'read committed'`, `'repeatable read'` and `'serializable'` (behavior verified live on 11.4) and refuses any other level ([Transactions](../NATIVE_API.md#transactions)) |
| Identifiers | Case-insensitive: `"userName"` is stored as `username` | Quoting rules in [Identifier quoting](../NATIVE_API.md#identifier-quoting) |
| Parameters | `?` positional placeholders | Typed or literal binding ([Binding](../NATIVE_API.md#binding)) |

Further measured behavior is listed under
[Known CUBRID behaviors](../NATIVE_API.md#known-cubrid-behaviors).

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

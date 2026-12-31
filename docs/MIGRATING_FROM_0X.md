# Migrating from the 0.x API

Since **0.3** the root entry, `drizzle-cubrid`, is the CUBRID-native
dialect. The first published 0.3 release is **0.3.1**: `v0.3.0` was tagged
but never published to npm. The 0.x API, built on Drizzle's MySQL classes,
moved to `drizzle-cubrid/legacy` in 0.3 and was deprecated there.
**1.0 removes it** ([ADR 0010](adr/0010-promote-native-root-deprecate-0x.md),
[#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)).

| Release | `drizzle-cubrid` (root) | `drizzle-cubrid/native` | `drizzle-cubrid/legacy` |
| --- | --- | --- | --- |
| 0.2.x | 0.x API (MySQL-based) | — (not in any published 0.2.x) | — |
| **0.3.x** | **Native API**, with placeholders for 0.x names | Alias of the root (same module) | 0.x API, deprecated, warns once |
| **0.4.x** | **Native API**, with placeholders for 0.x names | Alias of the root (same module) | 0.x API, deprecated, warns once |
| **1.x** | **Native API** | Alias of the root, kept through 1.x | **Removed** |

## What 1.0 removes

- **`drizzle-cubrid/legacy`.** The `./legacy` entry of `exports`, its
  `typesVersions` mapping and the `dist/legacy.*` files are gone, with the
  0.x source behind them. `require('drizzle-cubrid/legacy')` and
  `import 'drizzle-cubrid/legacy'` fail with Node's
  `ERR_PACKAGE_PATH_NOT_EXPORTED`, and TypeScript reports `TS2307: Cannot
  find module 'drizzle-cubrid/legacy'` (checked with `moduleResolution`
  `nodenext` and `node10`). The
  `DRIZZLE_CUBRID_LEGACY` deprecation warning no longer exists.
- **The root's placeholders for 0.x names.** In 0.3 and 0.4 the root exported
  `cubridSet`, `cubridMultiset`, `cubridSequence`, `customType`, `tinyint`,
  `mediumint`, `serial`, `year`, `real`, `text`, `tinytext`, `mediumtext`,
  `longtext` and `CubridPreparedQuery` as placeholders that TypeScript refused
  to call and that threw `CubridRemovedExportError` at run time. In 1.0 these
  names are not exported at all, like `mysqlEnum` before: TypeScript reports
  `has no exported member`, ESM fails to link, and CommonJS reads `undefined`.
  [Step 2](#step-2-move-to-the-native-api) lists the replacement of each.
- **`CubridRemovedExportError` and the `RemovedFromRoot` type**, which existed
  only for those placeholders. Code that names either one, for example
  `error instanceof CubridRemovedExportError`, no longer compiles; delete it.
- **Guessing isolation support from `transaction()`'s parameters.** 0.3.3 to
  0.4.x accepted an isolation level on a client that does not declare
  `supportsTransactionIsolation` when its `transaction()` declares two or more
  parameters, with a `DRIZZLE_CUBRID_TRANSACTION_ISOLATION` deprecation
  warning. 1.0 refuses it before anything is sent; see
  [Isolation levels on a wrapped or instrumented client](#isolation-levels-on-a-wrapped-or-instrumented-client).

Unchanged in 1.0: the root entry and its alias `drizzle-cubrid/native`, the
migrator at `drizzle-cubrid/migrator` and its alias
`drizzle-cubrid/native/migrator` (both aliases stay through 1.x), Drizzle's
operators re-exported from the root (`and`, `asc`, `avg`, `count`, `desc`,
`eq`, `gt`, `gte`, `lt`, `lte`, `max`, `min`, `ne`, `not`, `or`,
`placeholder`, `sql`, `sum`), and Node.js 18 support
([ADR 0006](adr/0006-node-18-support-through-1x.md)).

## Choose a path

- **Your code uses only the native API** (it imports nothing from
  `drizzle-cubrid/legacy` and names no placeholder or
  `CubridRemovedExportError`): upgrade to 1.x, together with cubrid-client
  1.7.1 or later (1.x declares `cubrid-client` `>=1.7.1 <2.0.0`; 0.4.x
  accepted 1.4.0 or later).
- **Your code still uses the 0.x API**: stay on **0.4.x** (or 0.3.x), where
  [step 1](#step-1-keep-the-0x-api-on-03-or-04-one-import-change) keeps it
  working at `drizzle-cubrid/legacy`, and pin the dependency below 1.0
  (`"drizzle-cubrid": "~0.4.0"` or `">=0.4.0 <1.0.0"`; a caret range `^0.4.0`
  already excludes 1.0). Move to the native API
  ([step 2](#step-2-move-to-the-native-api)) before you upgrade to 1.x.
  1.x no longer ships the 0.x guides; read them as of v0.4.0:
  [SCHEMA.md](https://github.com/cubrid-lab/drizzle-cubrid/blob/v0.4.0/docs/SCHEMA.md), [QUERIES.md](https://github.com/cubrid-lab/drizzle-cubrid/blob/v0.4.0/docs/QUERIES.md) and
  [TROUBLESHOOTING.md](https://github.com/cubrid-lab/drizzle-cubrid/blob/v0.4.0/docs/TROUBLESHOOTING.md).
- **From 0.2.x:** no published release has both the 0.x root and
  `drizzle-cubrid/native`. Either upgrade to 0.4.x and do step 1 then step 2,
  or do step 2 directly and upgrade to 1.x. 1.x has no 0.x API.

## Step 1: keep the 0.x API on 0.3 or 0.4 (one import change)

This step applies to 0.3.x and 0.4.x only; 1.x has no `drizzle-cubrid/legacy`.
Replace every `'drizzle-cubrid'` import of the 0.x API with
`'drizzle-cubrid/legacy'`. Names, objects and behaviour are unchanged.

```diff
-import { cubridTable, drizzle, eq, int, varchar, cubridSet } from 'drizzle-cubrid';
+import { cubridTable, drizzle, eq, int, varchar, cubridSet } from 'drizzle-cubrid/legacy';
```

On 0.3.x and 0.4.x, loading `drizzle-cubrid/legacy` prints one warning per
process:

```text
(node:1234) [DRIZZLE_CUBRID_LEGACY] DeprecationWarning: drizzle-cubrid/legacy is the 0.x API built on Drizzle's MySQL classes. It is deprecated and will be removed in drizzle-cubrid 1.0. …
```

It is a standard Node.js deprecation warning, code `DRIZZLE_CUBRID_LEGACY`:

| To | Use |
| --- | --- |
| Silence all deprecation warnings | `node --no-deprecation`, or `NODE_OPTIONS=--no-deprecation` |
| Silence only this one (Node 20.11+/21.3+) | `node --disable-warning=DRIZZLE_CUBRID_LEGACY` |
| Find the code that imports it | `node --trace-deprecation` |
| Make it fail (CI) | `node --throw-deprecation`: Node throws the warning on the next tick, so the process ends with an uncaught `DeprecationWarning`. A `try`/`catch` around the import catches nothing |
| Check it in code | `process.on('warning', (w) => { if (w.code === 'DRIZZLE_CUBRID_LEGACY') … })` |

The root entry and `drizzle-cubrid/native` never print it. Editors show every
`drizzle-cubrid/legacy` export as deprecated (`@deprecated`), with the native
replacement in the hover text. (`mysqlEnum` is the one export whose note is not
in the published types; see ADR 0010.)

On 0.3.x and 0.4.x, 0.x code that imports from the root without step 1 fails
loudly instead of misbehaving:

- A name that the native API has too (`drizzle`, `cubridTable`, `int`,
  `varchar`, `timestamp`, `set`, …) now means the native one. Some 0.x usages
  fail to compile (`Property 'defaultNow' does not exist`), but **some
  compile unchanged and run with native semantics**; see
  [Behaviour differences](#behaviour-differences). Do step 1 rather than rely
  on the compiler to find them. This holds in 1.x too.
- A 0.x name the native API does not have (`cubridSet`, `cubridMultiset`,
  `cubridSequence`, `customType`, `tinyint`, `mediumint`, `serial`, `year`,
  `real`, `text`, `tinytext`, `mediumtext`, `longtext`,
  `CubridPreparedQuery`) is a placeholder on 0.3.x and 0.4.x: TypeScript
  refuses to call it and prints what to use (`Type 'RemovedFromRoot<"drizzle-cubrid: cubridSet() is a 0.x export that moved to 'drizzle-cubrid/legacy' in 0.3 (removed in 1.0). Use set({ element }) from 'drizzle-cubrid'.">' has no call signatures`);
  at run time it throws `CubridRemovedExportError` with the same message. In
  1.x these names are not exported ([What 1.0 removes](#what-10-removes)).
- `mysqlEnum` and the 0.x types `CubridQueryable`, `CubridExecuteResult`,
  `CubridRawQueryResult`, `CubridCollectionElement` and
  `Cubrid{Set,Multiset,Sequence}ColumnBuilder` are not exported by the root:
  `has no exported member` in TypeScript, an import error in ESM.
- Drizzle's operators (`and`, `asc`, `avg`, `count`, `desc`, `eq`, `gt`,
  `gte`, `lt`, `lte`, `max`, `min`, `ne`, `not`, `or`, `placeholder`, `sql`,
  `sum`) are still exported by the root; they are drizzle-orm's own objects.

Do not mix the two APIs in one schema: a 0.x table cannot be queried through
the native `drizzle()` and a native table cannot be queried through the 0.x
one.

## Step 2: move to the native API

### Imports

| 0.x (`drizzle-cubrid` ≤ 0.2, `drizzle-cubrid/legacy` in 0.3 and 0.4) | Native (`drizzle-cubrid` ≥ 0.3, and 1.x) |
| --- | --- |
| `drizzle(client, { schema, mode, binding, logger })` | `drizzle(client, { schema, binding, logger, relationalReads })` or, from 0.4.0, `drizzle({ client, schema, … })`; there is no `mode`, and no `connection` |
| `CubridDatabase`, `CubridSession`, `CubridTransaction` | Same names, native classes |
| `CubridPreparedQuery` | `prepare()` returns `CubridPreparedSelect`, `CubridPreparedWrite` or `CubridPreparedRelationalQuery` |
| `CubridQueryable` (client type) | `CubridNativeClient` |
| `CubridExecuteResult`, `CubridRawQueryResult` | `CubridDmlResult` (`{ affectedRows, lastInsertId? }`) for writes |
| `CubridSetColumnBuilder`, `CubridMultisetColumnBuilder`, `CubridSequenceColumnBuilder` (types) | `CubridCollectionBuilder`, one class for `set()`, `multiset()` and `sequence()`. It needs type arguments, so take the type from a built column: `const tags = set({ element: integer() })`, then `typeof tags` |
| `CubridCollectionElement` (type: union of element values) | None. The element type comes from the element builder: `CubridCollectionElementData<B> \| null` for builder type `B`; `CubridCollectionElementBuilder` is the type of the allowed builders |
| `CubridBinding` | `CubridBinding` (same values) |
| `cubridTable(name, columns, extra?)` | `cubridTable(name, columns, extra?)`, native table with `primaryKey`, `unique`, `index`, `uniqueIndex`, `foreignKey` |
| `int('id')` | `int('id')` or `integer()` (name defaults to the key) |
| `smallint`, `bigint('x', { mode })`, `decimal`, `float`, `double`, `char`, `varchar`, `boolean` | Same names; options below |
| `tinyint` | `smallint()` (CUBRID has no 8-bit integer) |
| `mediumint` | `integer()` |
| `serial` | `bigint({ mode: 'bigint' }).primaryKey().autoincrement()` (`.autoIncrement()` on 0.3.x). The TypeScript type changes from `number` to `bigint` (use `mode: 'number'` to keep `number`, exact only up to 2^53 − 1), and MySQL's `SERIAL` also meant `UNSIGNED` and `UNIQUE`: CUBRID has no unsigned integers, and a primary key is already unique |
| `year` | `smallint()` |
| `real` | `double()` |
| `text`, `tinytext`, `mediumtext`, `longtext` | `string()` (`STRING`) or `varchar({ length })` |
| `mysqlEnum` | `varchar({ length }).$type<'a' \| 'b'>()` (not enforced by the server) |
| `date`, `datetime`, `timestamp`, `time` | Same names; see [Behaviour differences](#behaviour-differences) and [Date and time](NATIVE_API.md#date-and-time) |
| `binary`, `varbinary` (always threw in 0.x, #216) | `binary({ length })`, `varbinary({ length })` with `Buffer` values |
| `cubridSet`, `set` | `set({ element })` |
| `cubridMultiset`, `multiset` | `multiset({ element })` |
| `cubridSequence`, `sequence` | `sequence({ element })` |
| `monetary` | `monetary()` |
| `customType` | No custom types: a built-in builder, or raw `sql` (see [NATIVE_API.md](NATIVE_API.md#not-supported-in-the-native-dialect)) |
| `eq`, `and`, `sql`, … | Unchanged (from `drizzle-cubrid` or `drizzle-orm`) |

### Schema

```diff
-import { cubridTable, cubridSet, int, timestamp, varchar } from 'drizzle-cubrid';
+import { cubridTable, integer, set, timestamp, varchar } from 'drizzle-cubrid';

 export const users = cubridTable('users', {
-  id: int('id').primaryKey().autoincrement(),
-  name: varchar('name', { length: 100 }).notNull(),
-  tags: cubridSet('tags', { element: varchar('tag', { length: 20 }) }),
-  createdAt: timestamp('created_at').defaultNow(),
+  id: integer().primaryKey().autoincrement(),
+  name: varchar({ length: 100 }).notNull(),
+  tags: set({ element: varchar({ length: 20 }) }),
+  createdAt: timestamp('created_at'), // no defaultNow(): DEFAULT comes from the DDL; see below
 });
```

- **Column names.** A native builder called without a name uses its key in
  the table (`id: integer()` is column `id`). Pass the name first when it
  differs (`createdAt: timestamp('created_at')`).
- **`.autoincrement()` stays `.autoincrement()`** from 0.4.0, on `smallint`,
  `integer`/`int` and `bigint`, as in drizzle-orm. The 0.3 native API spelled
  it `.autoIncrement()`; that spelling still works as a deprecated alias
  through 1.x.
- **`bigint` needs a mode:** `bigint({ mode: 'bigint' })` is exact over the
  whole 64-bit range; `mode: 'number'` throws beyond ±(2^53 − 1) instead of
  rounding.
- **No `defaultNow()`, `onUpdateNow()`, unsigned or MySQL-only options.**
  `.default(value)` writes the `DEFAULT` keyword, so the value comes from the
  table's DDL, as in Drizzle; use `$defaultFn(() => new Date())` for a value
  computed by the application.
- **`.generatedAlwaysAs()` throws:** CUBRID generated columns are not
  supported yet.
- **Collections** take an element builder whose type sets both the SQL
  element type and the TypeScript element type (no `<number>` type
  argument): `sequence({ element: integer() })` is `SEQUENCE(INTEGER)` of
  `(number | null)[]`.
- **DDL and migrations.** The 0.x API generates no DDL. The native API has
  `generateInitialMigration(schema)` and `migrate()` from
  `drizzle-cubrid/migrator` (also `drizzle-cubrid/native/migrator`); see
  [MIGRATIONS.md](MIGRATIONS.md). Drizzle Kit is not supported in any
  dialect, as before.
- **Identifiers** are double-quoted (`"users"."name"`) instead of MySQL
  backticks. CUBRID stores identifiers in lower case either way.

### Behaviour differences

| Area | 0.x | Native |
| --- | --- | --- |
| Dates | UTC wall clock; reads need a client that decodes in UTC | The same rule (`createClient({ …, timezone: 'utc' })` or `TZ=UTC`), checked before a select of a date or time column is sent. `date()` reads midnight UTC; `timestamp()` values outside 1970-01-01 00:00:01–2038-01-19 03:14:07 UTC and years outside 0001–9999 are refused before sending ([Date and time](NATIVE_API.md#date-and-time)) |
| Parameters | Typed binds by default, `binding: 'literal'` optional | The same choice, but every value goes through its column's codec: integers are range-checked, `NUMERIC` written exactly, `CHAR` values sent as `cast(? as CHAR(n))`; an array parameter is refused ([Binding](NATIVE_API.md#binding)) |
| Unsupported SQL | Some MySQL constructs refused (#189), others sent | Refused before anything is sent: FULL/LATERAL joins, `for('share')`, `offset()` without `limit()`, comparing a collection with a value, … ([Errors and refusals](NATIVE_API.md#errors-and-refusals)) |
| Binary data | `binary()`/`varbinary()` throw | `BIT(n*8)`/`BIT VARYING(n*8)` with `Buffer` values, length-checked ([Binary](NATIVE_API.md#binary)) |
| `int()`, `smallint()`, `integer()` writes | Sent as given | Integers only, range-checked: `1.5` throws a `TypeError` before sending instead of being rounded by the server |
| `boolean()` | MySQL boolean builder, `true`/`false` sent as given | `true`/`false` written as `1`/`0` (`SMALLINT`); any other value throws on write, and any stored value other than 0/1 throws on read |
| `date()` writes (`mode: 'date'`) | The `Date` object, as cubrid-client encodes it (with its time of day) | Only `YYYY-MM-DD` of the `Date`'s UTC fields |
| `timestamp()` writes (`mode: 'date'`) | Text with milliseconds, which the server drops | Whole seconds `YYYY-MM-DD HH:MM:SS` sent; range 1970-01-01 00:00:01–2038-01-19 03:14:07 UTC checked first |
| `monetary()` | String | String (double precision on the server, as before) |
| Relational queries | `findMany`/`findFirst` without `with`; `with` refused (#200) | `with` to any depth, without `LATERAL` or JSON; `relationalReads` decides the snapshot ([Relational queries](NATIVE_API.md#relational-queries)) |
| Write results | Array with `affectedRows`/`lastInsertId` | `CubridDmlResult` `{ affectedRows, lastInsertId? }`; `$returningId()` as before ([Results](NATIVE_API.md#results)) |
| `db.execute(sql\`…\`)` | Rows, or for a write an array carrying `affectedRows`/`lastInsertId` | Rows as cubrid-client returns them, not decoded; for a write there is no `affectedRows` on the result (it is `undefined` in plain JavaScript, a type error in TypeScript): use `db.insert()`/`update()`/`delete()` for write counts |
| Transactions | `transaction()` of the client, or `BEGIN`/`COMMIT` on a client without it | `transaction()` of the client is required (a client without it is refused, #185; see [Transactions on a client without `transaction()`](#transactions-on-a-client-without-transaction)); nested transactions are savepoints; `tx.rollback()` throws `CubridTransactionRollbackError` ([Transactions](NATIVE_API.md#transactions)) |
| `db.$count(table, where?)` | Counted rows with a table and an optional condition | No such method (`db.$count is not a function`). Use `count()`, exported by `drizzle-cubrid`: `const [{ n }] = await db.select({ n: count() }).from(users).where(eq(users.name, 'Ann'))`; leave out `.where()` to count every row. `n` is a JavaScript number |
| Streaming | `iterator()` throws | `iterator()` on selects and set operations ([Streaming](NATIVE_API.md#streaming)) |
| Prepared queries | `prepare()` | `prepare()` on every query, relational ones included ([Prepared queries](NATIVE_API.md#prepared-queries)) |

### Transactions on a client without `transaction()`

The 0.x API (`drizzle-cubrid/legacy` in 0.3 and 0.4) runs
`db.transaction(callback)` on the client's `transaction()` when it has one.
Otherwise it falls back to the client's own `beginTransaction()`, `commit()`
and `rollback()`, or, when the client has no `beginTransaction()`, to SQL
`BEGIN` and `COMMIT`. The native entry has no such fallback and none is
planned (#185), so 1.0, which removes the 0.x API, removes the fallback
with it. Code that relies on it must move to one of the native replacements
below before upgrading to 1.x; there is no 1.x setting that restores it
([cubrid-client#304](https://github.com/cubrid-lab/cubrid-client/issues/304)
tracked this consumer of the driver's manual transaction methods).

Every cubrid-client `CubridClient` and `CubridPool` in the supported peer
range (1.7.1 or later) has `transaction()`, so only these clients reach the
fallback:

- a wrapper of your own that forwards the statement methods but not
  `transaction()`;
- an object from cubrid-client that holds one connection: the `tx` of
  `client.transaction()` or `pool.transaction()`, a
  `beginTransactionScope()` handle, or the connection of `pool.connection()`.

Checked on CUBRID 11.4.7.1995 with cubrid-client 1.4.0 and 1.6.0 and
drizzle-orm 0.45.4, with drizzle-cubrid 0.4.0 for the `drizzle-cubrid/legacy`
column. Since 1.0 the live tests `a client without transaction() under the
native entry` in `tests/integration.test.ts` keep checking the native column
on CUBRID 11.4 and 11.2; the 0.x tests were removed with the 0.x API:

| Client passed to `drizzle()` | `drizzle-cubrid/legacy` `db.transaction()` | Native `db.transaction()` |
| --- | --- | --- |
| Wrapper with `beginTransaction()`, `commit()` and `rollback()` of a `CubridClient` | Commits and rolls back, on the client's shared connection: a statement sent through the same client while the callback runs joins the transaction and is committed or rolled back with it | Throws `db.transaction() needs a client or pool with transaction() …` before calling the client |
| Wrapper or cubrid-client object without `beginTransaction()` | Sends `begin`, which CUBRID rejects as a syntax error: `SqlSyntaxError` from a wrapper of a `CubridClient` and from a `pool.connection()` connection, `TransactionError` from the `tx` of `client.transaction()` and from a `beginTransactionScope()` handle. The callback never runs and nothing is written | The same refusal as above, before the callback runs; nothing is written |

With an `isolationLevel`, the legacy fallback first sends
`set transaction isolation level …` on that connection, in both rows. Without
`beginTransaction()` that statement succeeds before `begin` fails, so the
connection keeps the new isolation level.

The native `drizzle()` accepts both kinds of client for `select` and
`execute`. `insert`, `update` and `delete` need the client's
`executePrepared()` (`execute()` under `binding: 'literal'`) and throw
`The CUBRID client has no executePrepared() …` without it (`The CUBRID client
has no execute() …` under `binding: 'literal'`), so a wrapper must forward that
method too. The legacy entry wrote through `executePrepared()` (`execute()`
under `binding: 'literal'`) when the client had it, and otherwise through
`queryPrepared()` (`query()` under `binding: 'literal'`); it refused a client
with `execute()` but no `executePrepared()` under the default binding. A
relational query with `with` also needs `transaction()` unless you pass
`relationalReads: 'separate'` ([Relational queries](NATIVE_API.md#relational-queries)).

To move such code to the native entry:

| 0.x code | Native replacement |
| --- | --- |
| `db.transaction(callback)` on a wrapper of a `CubridClient` or `CubridPool` | Pass the client or pool itself, or forward its `transaction()` from the wrapper, and keep `db.transaction(callback)`. The callback runs on a connection of its own, so unrelated statements no longer join it |
| A wrapper of your own that cannot forward a driver's `transaction()` | Give it `transaction(callback, options?)` that runs the callback on a connection of its own and commits or rolls back. Declare `supportsTransactionIsolation: true` only if it applies `options.isolationLevel` ([Transactions](NATIVE_API.md#transactions)) |
| Commit or rollback decided outside a callback (`client.beginTransaction()` … `client.commit()`) | `const scope = await client.beginTransactionScope()` (also on a pool), `drizzle(scope)` for the statements, then `scope.commit()` or `scope.rollback()`. `db.transaction()` on `drizzle(scope)` is refused, so savepoints are not available there |
| `db.transaction()` on the `tx` of `client.transaction()` or a scope | It never ran on CUBRID (`begin` is rejected), so there is nothing to keep: use `drizzle(tx)` for the statements of the outer transaction, or the outer native `db.transaction()` with nested `tx.transaction()` savepoints |
| `db.transaction()` on a `pool.connection()` connection | It never ran on CUBRID (`begin` is rejected), so there is nothing to keep. The connection autocommits each statement and has no outer transaction, so `drizzle(connection)` gives none: use the native `db.transaction()` on `drizzle(pool)`, with nested `tx.transaction()` savepoints |

Calling cubrid-client's deprecated `client.beginTransaction()`, `commit()` and
`rollback()` yourself around native statements on the same client is not a
supported replacement. The native entry does not refuse it, and the statements
do run inside that transaction, but so does any other statement on the client
at the same time ([cubrid-client#112](https://github.com/cubrid-lab/cubrid-client/issues/112)). Those methods stay in cubrid-client 1.x;
the native entry does not use them.

### Isolation levels on a wrapped or instrumented client

This applies to the native API on 0.3.3 and 0.4.x as well. An isolation
level, given as `db.transaction(cb, { isolationLevel })` or used by a
relational query's default snapshot (`relationalReads: 'snapshot'`), needs a
client whose `transaction()` applies it. cubrid-client's `CubridClient` and
`CubridPool` with their standard `transaction()` qualify. A wrapper of your
own, or a client or pool whose `transaction()` instrumentation, a bundler or
a minifier replaced, qualifies only by declaring it. 0.3.3 to 0.4.x also
accepted such a client when its `transaction()` declares two or more
parameters, and warned with `DRIZZLE_CUBRID_TRANSACTION_ISOLATION`. 1.0
refuses it before anything is sent, with an error that names the
declaration.

If you saw that warning, or your isolation levels or relational queries
with `with` now fail with `isolationLevel needs …` or `… must declare with
supportsTransactionIsolation: true`, declare the capability as an own
property when the `transaction()` applies `options.isolationLevel`:

```ts
const db = drizzle(Object.defineProperty(pool, 'supportsTransactionIsolation', { value: true }));
```

If it does not apply the level, do not declare it: run transactions without
an isolation level, and pass `relationalReads: 'separate'` (or `'client'`)
to `drizzle()` for relational queries with `with`
([Transactions](NATIVE_API.md#transactions),
[Relational queries](NATIVE_API.md#relational-queries)).

### Checklist

1. On 0.2.x or with 0.x code: install 0.4.x (or 0.3.1 or later), keep the
   dependency below 1.0, and change `'drizzle-cubrid'` imports of the 0.x API
   to `'drizzle-cubrid/legacy'` (step 1). Run your tests.
2. Rewrite one schema module at a time with the native builders and import
   them from `'drizzle-cubrid'`. Queries over those tables must use the native
   `drizzle()`.
3. Compare the generated SQL (`.toSQL()`) and the results of your important
   queries against a CUBRID test database.
4. When nothing imports `drizzle-cubrid/legacy` any more, run with
   `--throw-deprecation` in CI (the run then fails with an uncaught
   `DeprecationWarning` if anything loads it), or fail a test from a
   `process.on('warning')` listener, to keep it that way. Remove any use of
   `CubridRemovedExportError` or `RemovedFromRoot`. If the
   `DRIZZLE_CUBRID_TRANSACTION_ISOLATION` warning appears, declare
   `supportsTransactionIsolation` as
   [described above](#isolation-levels-on-a-wrapped-or-instrumented-client).
5. Upgrade to 1.x, and cubrid-client to 1.7.1 or later in the same change
   (1.x declares `cubrid-client` `>=1.7.1 <2.0.0`; with an older driver npm
   reports a peer dependency conflict). `drizzle-cubrid/legacy`, the root's placeholders,
   `CubridRemovedExportError` and `RemovedFromRoot` are gone there, so a
   reference to one of them that you missed fails to compile or to load
   instead of running. A missed 0.x use of a name the native API shares (such
   as `int`) is not caught this way: it can still compile and run with native
   semantics ([above](#behaviour-differences)), which is why step 1 comes
   first.

See [NATIVE_API.md](NATIVE_API.md) for the full native reference and
[COMPATIBILITY.md](COMPATIBILITY.md) for what is verified.

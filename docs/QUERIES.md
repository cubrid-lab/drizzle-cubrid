# Queries Guide

> **Deprecated 0.x API.** This guide describes the MySQL-based 0.x API. Since 0.3 it is imported from `drizzle-cubrid/legacy` (deprecated, removed in 1.0); the root entry `drizzle-cubrid` is the CUBRID-native dialect, documented in [NATIVE_API.md](NATIVE_API.md). See [MIGRATING_FROM_0X.md](MIGRATING_FROM_0X.md).

This guide covers all query operations in `drizzle-cubrid` — SELECT, INSERT, UPDATE, DELETE, transactions, and raw SQL.

## Setup

```ts
import { createClient } from "cubrid-client";
import { drizzle } from "drizzle-cubrid/legacy";
import { cubridTable, int, varchar, timestamp } from "drizzle-cubrid/legacy";
import { eq, gt, lt, gte, lte, ne, and, or, not, sql } from "drizzle-cubrid/legacy";

// Define schema
const users = cubridTable("users", {
  id: int("id").primaryKey().autoincrement(),
  name: varchar("name", { length: 100 }).notNull(),
  email: varchar("email", { length: 200 }).notNull().unique(),
  age: int("age"),
  created_at: timestamp("created_at").defaultNow(),
});

// Create client and Drizzle instance
const client = createClient({
  host: "localhost",
  port: 33000,
  database: "demodb",
  user: "dba",
  // Required to read date and time columns; see "Date and time columns".
  timezone: "utc",
});

const db = drizzle(client);
```

## SELECT

### Select All Columns

```ts
const allUsers = await db.select().from(users);
// SELECT `id`, `name`, `email`, `age`, `created_at` FROM `users`
```

### Select Specific Columns

```ts
const names = await db
  .select({ id: users.id, name: users.name })
  .from(users);
// SELECT `id`, `name` FROM `users`
```

### WHERE Clause

```ts
// Single condition
const alice = await db
  .select()
  .from(users)
  .where(eq(users.name, "Alice"));
// SELECT ... FROM `users` WHERE `name` = 'Alice'

// Multiple conditions with AND
const result = await db
  .select()
  .from(users)
  .where(and(gt(users.age, 18), lt(users.age, 65)));
// SELECT ... FROM `users` WHERE `age` > 18 AND `age` < 65

// OR conditions
const result2 = await db
  .select()
  .from(users)
  .where(or(eq(users.name, "Alice"), eq(users.name, "Bob")));
// SELECT ... FROM `users` WHERE `name` = 'Alice' OR `name` = 'Bob'
```

### Available Operators

| Function | SQL | Example |
|----------|-----|---------|
| `eq(col, val)` | `=` | `eq(users.name, "Alice")` |
| `ne(col, val)` | `<>` | `ne(users.name, "Bob")` |
| `gt(col, val)` | `>` | `gt(users.age, 18)` |
| `gte(col, val)` | `>=` | `gte(users.age, 18)` |
| `lt(col, val)` | `<` | `lt(users.age, 65)` |
| `lte(col, val)` | `<=` | `lte(users.age, 65)` |
| `and(...conds)` | `AND` | `and(eq(...), gt(...))` |
| `or(...conds)` | `OR` | `or(eq(...), eq(...))` |
| `not(cond)` | `NOT` | `not(eq(users.name, "Alice"))` |

`drizzle-cubrid/legacy` re-exports only these operators plus `asc`, `desc`, `count`,
`sum`, `avg`, `min`, `max`, `sql` and `placeholder`. Import any other Drizzle
helper, such as `like`, `inArray`, `isNull`, `between` or `relations`, from
`drizzle-orm`.

### ORDER BY

```ts
import { asc, desc } from "drizzle-cubrid/legacy";

const sorted = await db
  .select()
  .from(users)
  .orderBy(asc(users.name));
// SELECT ... FROM `users` ORDER BY `name` ASC

const newest = await db
  .select()
  .from(users)
  .orderBy(desc(users.created_at));
```

### LIMIT and OFFSET

```ts
const page = await db
  .select()
  .from(users)
  .limit(10)
  .offset(20);
// SELECT ... FROM `users` LIMIT 10 OFFSET 20
```

CUBRID accepts `OFFSET` only after `LIMIT`, so `.offset()` without `.limit()`
(also in `db.query` and set operations) is refused; see below.

### SQL that CUBRID rejects

Drizzle's MySQL builders can produce some SQL that CUBRID 11.4 always rejects
with a generic syntax error (-493). drizzle-cubrid refuses these before
anything is sent, with an error that says what to use instead
([#189](https://github.com/cubrid-lab/drizzle-cubrid/issues/189)). The error is
thrown while the query is built: `await` turns it into a rejection, but calling
`.then()`, `.catch()`, `.execute()`, `.prepare()` or `db.execute()` on such a
query throws synchronously, because Drizzle builds the SQL there. The ILIKE
check also applies to raw SQL passed to `db.execute()`, outside quoted names,
string literals and comments.

| Refused | Use instead |
|---|---|
| `ilike()`, `notIlike()` | `like()`, whose case sensitivity follows the column's collation, or ``like(sql`lower(${col})`, value.toLowerCase())`` |
| `.offset()` without `.limit()` | add a `.limit()` |
| `leftJoinLateral()`, `innerJoinLateral()`, `crossJoinLateral()` | a join on a subquery without `LATERAL`, or a separate query |
| `.for('share')`, `.for('update', { noWait })`, `.for('update', { skipLocked })` | `.for('update')` |
| `insert().ignore()` | `onDuplicateKeyUpdate()`, or check for the row first |
| `delete().orderBy()` | `delete().where(...).limit(n)`, or select the keys in order and delete by key |

Not refused, because it is written as raw `sql`: MySQL's `values(col)` inside
`onDuplicateKeyUpdate({ set })` is rejected by CUBRID. Repeat the inserted
value instead: `onDuplicateKeyUpdate({ set: { n: 43 } })`.

### Aggregations

```ts
import { count, sum, avg, min, max } from "drizzle-cubrid/legacy";

const stats = await db
  .select({
    total: count(),
    avg_age: avg(users.age),
    max_age: max(users.age),
    min_age: min(users.age),
  })
  .from(users);
// SELECT COUNT(*), AVG(`age`), MAX(`age`), MIN(`age`) FROM `users`
```

### Counting rows with `$count()`

```ts
const total = await db.$count(users);
const adults = await db.$count(users, gte(users.age, 18));
// select count(*) from `users` where `users`.`age` >= ?

// As a correlated subquery in a select:
const withPosts = await db
  .select({ id: users.id, posts: db.$count(posts, eq(posts.author_id, users.id)) })
  .from(users);
```

`$count()` returns a `number`. Drizzle's MySQL builder names the column
`count`, a reserved word in CUBRID, so drizzle-cubrid sends the statement
without that alias and reads the count by position.

### GROUP BY

```ts
const byAge = await db
  .select({
    age: users.age,
    cnt: count(),
  })
  .from(users)
  .groupBy(users.age);
// SELECT `age`, COUNT(*) FROM `users` GROUP BY `age`
```

### Joins

```ts
const posts = cubridTable("posts", {
  id: int("id").primaryKey().autoincrement(),
  title: varchar("title", { length: 200 }).notNull(),
  author_id: int("author_id").notNull(),
});

// Inner join
const result = await db
  .select({
    userName: users.name,
    postTitle: posts.title,
  })
  .from(users)
  .innerJoin(posts, eq(users.id, posts.author_id));
// SELECT `users`.`name`, `posts`.`title`
// FROM `users` INNER JOIN `posts` ON `users`.`id` = `posts`.`author_id`

// Left join
const result2 = await db
  .select()
  .from(users)
  .leftJoin(posts, eq(users.id, posts.author_id));
```

### Subqueries

```ts
const sq = db
  .select({ author_id: posts.author_id, cnt: count().as("cnt") })
  .from(posts)
  .groupBy(posts.author_id)
  .as("post_counts");

const activeAuthors = await db
  .select({
    name: users.name,
    postCount: sq.cnt,
  })
  .from(users)
  .innerJoin(sq, eq(users.id, sq.author_id));
```

## INSERT

### Single Row

```ts
await db.insert(users).values({
  name: "Alice",
  email: "alice@example.com",
  age: 30,
});
// INSERT INTO `users` (`name`, `email`, `age`) VALUES ('Alice', 'alice@example.com', 30)
```

### Multiple Rows

```ts
await db.insert(users).values([
  { name: "Alice", email: "alice@example.com", age: 30 },
  { name: "Bob", email: "bob@example.com", age: 25 },
  { name: "Charlie", email: "charlie@example.com", age: 35 },
]);
```

### Insert with Default Values

Columns with `.default()` or `.defaultNow()` are optional:

```ts
await db.insert(users).values({
  name: "Alice",
  email: "alice@example.com",
  // age defaults to null, created_at defaults to now()
});
```

### Affected rows and generated keys

`insert`, `update` and `delete` run through cubrid-client's `execute()`. The
result is an empty array that carries `affectedRows`, and for an INSERT that
generated an AUTO_INCREMENT value, `lastInsertId` (a `bigint` when it is beyond
`Number.MAX_SAFE_INTEGER`):

```ts
const result = await db.update(users).set({ age: 31 }).where(eq(users.id, 1));
result.affectedRows; // 1

const inserted = await db.insert(users).values({ name: "Alice", email: "a@example.com" });
inserted.lastInsertId; // 42
```

`$returningId()` returns the keys of the inserted rows:

```ts
const [{ id }] = await db.insert(users).values({ name: "Alice", email: "a@example.com" }).$returningId();
```

- An AUTO_INCREMENT key is reported only for an INSERT of **one row**. CUBRID
  reports just the first key of a multi-row INSERT and does not promise the
  others are consecutive, so a multi-row `$returningId()` with an
  AUTO_INCREMENT key is refused before anything is inserted. Insert those rows
  one at a time.
- The key is left out when the server reports none: when the INSERT sets the
  key itself, and when its values contain SQL functions or subqueries
  (cubrid-client reads the key only for a plain `INSERT ... VALUES`).
- With `onDuplicateKeyUpdate()`, an INSERT that updated an existing row reports
  `affectedRows: 2` and a `lastInsertId` CUBRID consumed without inserting; that
  value is no row's key, so `$returningId()` leaves it out.
- `INSERT ... SELECT` cannot report AUTO_INCREMENT keys and is refused.
- The key is returned in the column's JavaScript type: `bigint` for
  `bigint({ mode: "bigint" })`. When a `number` column cannot hold the key
  exactly, the row is still inserted and `$returningId()` then throws; declare
  the column with `{ mode: "bigint" }`.
- Keys from `$defaultFn()` are returned for every row.

`db.execute(sql\`...\`)` returns rows and reports no counts; use the query
builders when you need `affectedRows`.

## UPDATE

```ts
// Update specific rows
await db
  .update(users)
  .set({ name: "Alicia", age: 31 })
  .where(eq(users.id, 1));
// UPDATE `users` SET `name` = 'Alicia', `age` = 31 WHERE `id` = 1

// Update with expression
await db
  .update(users)
  .set({ age: sql`${users.age} + 1` })
  .where(gt(users.age, 0));
```

## DELETE

```ts
// Delete specific rows
await db.delete(users).where(eq(users.id, 1));
// DELETE FROM `users` WHERE `id` = 1

// Delete with conditions
await db.delete(users).where(lt(users.age, 18));
```

## Transactions

### Automatic Transaction

The callback pattern auto-commits on success and auto-rolls back on error:

```ts
await db.transaction(async (tx) => {
  await tx.insert(users).values({ name: "Alice", email: "a@example.com" });
  await tx.insert(users).values({ name: "Bob", email: "b@example.com" });
  // Auto-committed
});
```

Each `db.transaction()` runs on its own connection, taken through
`cubrid-client`'s `transaction(callback, options)` on a `CubridClient` or a
`CubridPool`. Queries made through `db` outside the callback, including from
concurrent requests, never join, commit or roll back that transaction. The
error the callback throws (including the `TransactionRollbackError` from
`tx.rollback()`) is rethrown as the same object. The driver's own error is
added to it as `error.transactionError`, and a failed rollback also as
`error.rollbackError`.

`isolationLevel` accepts `"read committed"`, `"repeatable read"` and
`"serializable"`, and needs cubrid-client 1.3.0 or later (`createPool()` needs
1.4.0). Custom transaction wrappers that apply the requested level should
declare `supportsTransactionIsolation: true`; an undeclared wrapper is still
accepted if its `transaction()` declares two parameters, with a deprecation
warning. Declare it with `Object.defineProperty`, which also works on a
cubrid-client instance whose capability is a read-only getter, where
`Object.assign` throws (see [Transactions](NATIVE_API.md#transactions)):

```ts
const db = drizzle(Object.defineProperty(pool, "supportsTransactionIsolation", { value: true }));
```

CUBRID has no `"read uncommitted"` level, read-only mode or consistent-snapshot
start, so `accessMode`, `withConsistentSnapshot` and
`"read uncommitted"` are rejected before the transaction starts:

```ts
await db.transaction(async (tx) => {
  // ...
}, { isolationLevel: "serializable" });
```

A custom client object passed to `drizzle()` must return each row as an array
of its values in select-list order from `query(sql, params, { rowMode: "array" })`,
as cubrid-client 1.4.0 and later do; selects that map fields refuse object rows, because
a column label shared by two tables keeps only one value in an object. A custom
client with a `transaction(callback, options?)` method must
run `callback` with a client for the transaction's connection, commit when it
resolves and roll back when it rejects. One without `transaction()` falls back
to `BEGIN`/`COMMIT` on its single connection, which is only safe if nothing
else uses that connection at the same time.

### Transaction with Rollback

```ts
try {
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ name: "Alice", email: "a@example.com" });

    // Force rollback
    throw new Error("Something went wrong");
    // Auto-rolled back
  });
} catch (error) {
  console.error("Transaction failed:", (error as Error).message);
}
```

### Nested Transactions (Savepoints)

`drizzle-cubrid` supports nested transactions via CUBRID savepoints:

```ts
await db.transaction(async (tx) => {
  await tx.insert(users).values({ name: "Alice", email: "a@example.com" });

  // Nested transaction — creates SAVEPOINT sp1
  try {
    await tx.transaction(async (tx2) => {
      await tx2.insert(users).values({ name: "Bob", email: "b@example.com" });
      throw new Error("Inner failed");
      // ROLLBACK TO SAVEPOINT sp1
    });
  } catch {
    // Inner transaction rolled back, outer continues
  }

  // This still executes
  await tx.insert(users).values({ name: "Charlie", email: "c@example.com" });
  // Alice and Charlie are committed; Bob is rolled back
});
```

## Raw SQL

Use `sql` tagged template for raw SQL expressions:

```ts
import { sql } from "drizzle-cubrid/legacy";

// Raw query
const result = await db.execute(sql`SELECT COUNT(*) as cnt FROM users WHERE age > ${18}`);

// Raw expression in select
const result2 = await db
  .select({
    id: users.id,
    upper_name: sql<string>`UPPER(${users.name})`.as("upper_name"),
  })
  .from(users);
```

## How values reach the server

By default every value travels as a **typed bind** through cubrid-client's
`queryPrepared()` and `executePrepared()`: the SQL text keeps its `?` markers,
so no value ever becomes part of the SQL. Pass `binding: "literal"` to have the
driver write each value into the SQL text as an escaped literal instead, which
saves one round trip per statement:

```ts
const db = drizzle(client);                          // typed binds (default)
const fast = drizzle(client, { binding: "literal" }); // SQL literals
```

Both store the same values for the column types tested on CUBRID 11.4
(integers, `bigint` beyond 2^53, decimals, doubles, strings with quotes,
backslashes, `--` and UTF-8, NULL, `Buffer` bytes, dates, booleans), and both keep
`WHERE` predicates intact for a negative number after `-` and for quote or
comment payloads. The differences come from cubrid-client
([prepared binding](https://github.com/cubrid-lab/cubrid-client/blob/main/docs/TYPES.md#prepared-binding)):
`` sql`SELECT ${1.5}` `` returns the number `1.5` with typed binds and the
string `"1.5"` with literals, an empty `Buffer` is refused with typed binds,
a fraction written to a TIME column is rounded with typed binds and refused
with literals, some value errors report a different code (an ENUM value that
does not fit is `-181` rather than `-494`), and typed binds take more round
trips per statement.

A string compared with or written to a `char()` column is sent as
`cast(? as CHAR(n))` under both bindings (`inArray(t.code, ['ab', 'cd'])` is
`` `code` in (cast(? as CHAR(10)), cast(? as CHAR(10))) ``). CUBRID 11.4 types
the bound values of an `IN` list of two or more as `VARCHAR` and compares a
`CHAR` column with `VARCHAR` values without space padding, so with typed binds
`inArray()` matched no row and `notInArray()` every row; typed `CHAR`, they
compare padded, as `eq()` always did. A value longer than the column is cast
to its own length, so it never matches by truncation
([#237](https://github.com/cubrid-lab/drizzle-cubrid/issues/237)).

`sql.placeholder()` values are not cast (their value is not known when the SQL
is built). With typed binds (the default), an `inArray()` or `notInArray()`
list of two or more elements, one of them a placeholder, on a `char()` column
is sent as `` (`t`.`code` = ? or `t`.`code` = ?) `` and
`` (`t`.`code` <> ? and `t`.`code` <> ?) `` instead, in `where` and in selected fields,
where each `= ?` compares padded. On CUBRID 11.4 this gave the same rows and
the same true/false/NULL values as `IN`/`NOT IN` in every case tested, NULL
placeholder values and `not(...)` of the list included; a value longer than
the column matches nothing. Under `binding: "literal"` the list is sent
unchanged: literal lists compare padded already, and with literals CUBRID
takes `code = NULL` inside `OR` as false rather than unknown. `eq()` with a
placeholder and a one-element list need nothing. Only the exact `inArray()`
shape is expanded; in other `sql` templates write the `=`/`or` form yourself
for typed binds ([#239](https://github.com/cubrid-lab/drizzle-cubrid/issues/239)).
A selected field is expanded by the `drizzle()` instance that builds the
select, so a subquery built by one instance and used in another with a
different `binding` keeps the first one's form for its selected fields.

Any other `VARCHAR` operand also compares with a `CHAR` column without space
padding, under both bindings: `` eq(t.code, sql`concat(…)`) `` and
`` inArray(t.code, sql`(select varcharCol …)`) `` match no row. Cast such an
expression or subquery column to `CHAR` (`` sql`cast(concat(…) as CHAR(10))` ``).

`binary()` and `varbinary()` throw in the 0.x API (#216); use the
`Buffer`-based builders of the native `drizzle-cubrid` (see
[SCHEMA.md](SCHEMA.md#binary-types)).

A custom client passed to `drizzle()` needs `queryPrepared()` (and
`executePrepared()` for write counts) for the default; without them it is
refused, and you can pass `binding: "literal"`. `.prepare()` builds the SQL once
on the Drizzle side; each `execute()` still prepares and releases its own
statement on the server.

## Placeholders (Prepared Statements)

Use `placeholder()` to create reusable prepared queries:

```ts
import { placeholder } from "drizzle-cubrid/legacy";

const prepared = db
  .select()
  .from(users)
  .where(eq(users.id, placeholder("id")))
  .prepare();

// Execute with different values
const user1 = await prepared.execute({ id: 1 });
const user2 = await prepared.execute({ id: 2 });
```

## Logging

Enable SQL logging to see generated queries:

```ts
const db = drizzle(client, { logger: true });
// All queries will be logged to console
```

Or provide a custom logger:

```ts
import type { Logger } from "drizzle-orm";

class MyLogger implements Logger {
  logQuery(query: string, params: unknown[]): void {
    console.log({ query, params });
  }
}

const db = drizzle(client, { logger: new MyLogger() });
```

## CUBRID-Specific Notes

### No RETURNING Clause

CUBRID does not support `INSERT ... RETURNING`. Use separate queries to fetch inserted rows:

```ts
// Insert then fetch
await db.insert(users).values({ name: "Alice", email: "a@example.com" });
const [inserted] = await db
  .select()
  .from(users)
  .where(eq(users.email, "a@example.com"));
```

### No Streaming

drizzle-cubrid does not implement streaming: calling `.iterator()` on a prepared query throws `Streaming is not supported by the CUBRID driver`. Use `LIMIT`/`OFFSET` for pagination instead. Streaming support is tracked in [#165](https://github.com/cubrid-lab/drizzle-cubrid/issues/165).

### Identifier Case

CUBRID folds unquoted identifiers to lowercase. Column names in results will be lowercase:

```ts
const rows = await db.execute(sql`SELECT Name FROM users`);
// Column key is "name" (lowercase), not "Name"
```

## Next Steps

- [Schema Definition](./SCHEMA.md) — Column types, CUBRID-specific types, relations
- [Troubleshooting](./TROUBLESHOOTING.md) — Common errors and solutions

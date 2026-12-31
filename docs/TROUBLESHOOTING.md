# Troubleshooting

Solutions for common issues when using `drizzle-cubrid`.

All examples use the CUBRID-native API of the root entry, `drizzle-cubrid`
([NATIVE_API.md](NATIVE_API.md)).

## Since 1.0: the 0.x API is removed

### `ERR_PACKAGE_PATH_NOT_EXPORTED` or `TS2307: Cannot find module 'drizzle-cubrid/legacy'`

The code imports `drizzle-cubrid/legacy`, the deprecated 0.x API of 0.3.x and
0.4.x, which 1.0 removes. Move that code to the native API, or stay on 0.4.x
until you have ([MIGRATING_FROM_0X.md](MIGRATING_FROM_0X.md)).

### `Module '"drizzle-cubrid"' has no exported member 'cubridSet'` (or `serial`, `text`, `CubridRemovedExportError`, …)

0.3.x and 0.4.x exported placeholders for 0.x names from the root, which threw
`CubridRemovedExportError` with the native replacement. 1.0 removes the
placeholders and the error class. The replacement of each name is listed in
[MIGRATING_FROM_0X.md](MIGRATING_FROM_0X.md#imports).

## Installation Issues

### Peer dependency warnings

```
npm warn peer drizzle-orm@">=0.44.1 <0.46.0" from drizzle-cubrid
```

Installing a version outside the supported ranges directly fails with
`npm error code ERESOLVE` instead. Install all required peer dependencies within
the supported ranges (see [peer dependency compatibility](COMPATIBILITY.md)):

```bash
npm install drizzle-cubrid drizzle-orm cubrid-client
```

The dependency chain is:

```mermaid
flowchart TD
    A[drizzle-cubrid] --> B[drizzle-orm<br/>query building]
    A --> C[cubrid-client<br/>native CAS protocol]
```

### `Cannot find module 'drizzle-cubrid'`

Ensure your `tsconfig.json` has proper module resolution:

```json
{
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "bundler",
    "esModuleInterop": true
  }
}
```

## Connection Issues

### `Failed to connect to CUBRID`

The CUBRID broker must be running and accessible:

```bash
# Check if CUBRID is running
docker ps | grep cubrid

# Start a disposable CUBRID with Docker
docker run -d --name cubrid-test -e CUBRID_DB=testdb -p 33000:33000 cubrid/cubrid:11.4
```

Connection config:

```ts
const client = createClient({
  host: "localhost",   // or container hostname
  port: 33000,         // CUBRID broker port (NOT the database port)
  database: "testdb",  // must exist
  user: "dba",
  password: "",
});
```

### `drizzle()` does not take connection settings

Pass a `cubrid-client` client or pool. `drizzle({ connection })` and an object
of connection settings without `query()` are both refused by `drizzle()`
itself, before any query runs:

```ts
// ❌ Wrong — passing config directly
const db = drizzle({
  host: "localhost",
  database: "demodb",
  user: "dba",
});

// ✅ Correct — pass client instance
const client = createClient({
  host: "localhost",
  database: "demodb",
  user: "dba",
});
const db = drizzle(client);

// ✅ Also correct — client in config
const db2 = drizzle({ client });
```

## Schema Issues

### `cubridTable is not a function`

Import `cubridTable` and the column builders from `drizzle-cubrid`, not from
`drizzle-orm/mysql-core` or another dialect; tables of another dialect are
not native tables and are refused:

```ts
import { cubridTable, integer, varchar } from "drizzle-cubrid";
```

### CUBRID-specific types not available

The CUBRID collection and money types come from `drizzle-cubrid`
([Collections](NATIVE_API.md#collections)):

```ts
import { monetary, multiset, sequence, set } from "drizzle-cubrid";
```

### Collection type format errors

Pass collection values as arrays. drizzle-cubrid writes them as typed
collection literals with one parameter per element (such as `SET{?, ?}`); a
string is refused:

```ts
// ✅ Correct — pass an array; the column's element codec encodes each value
await db.insert(table).values({ tags: ["a", "b", "c"] });
```

## Query Issues

### What INSERT/UPDATE/DELETE return

`insert`, `update` and `delete` resolve to `CubridDmlResult`,
`{ affectedRows, lastInsertId? }`, where `lastInsertId` is set only for an
INSERT that generated an AUTO_INCREMENT value
([Results](NATIVE_API.md#results)):

```ts
const result = await db.insert(users).values({ name: "Alice", email: "a@example.com" });
result.affectedRows; // 1
```

### `drizzle-cubrid reads DATETIME, TIMESTAMP, DATE and TIME columns as a UTC wall clock, but this client decodes them in the process's local time zone`

The query selects a `datetime`, `timestamp`, `date` or `time` column (or a
collection of them), and the client decodes those values in a time zone other
than UTC. drizzle-cubrid stores the wall clock as UTC, so the values would be
shifted by the zone's offset. Create the client with `timezone: "utc"`:

```ts
const client = createClient({ host, port, database, user, timezone: "utc" });
```

or run the process with `TZ=UTC`. See
[Date and time](NATIVE_API.md#date-and-time).

### A `timestamp()` or `time()` value lost its milliseconds

CUBRID's TIMESTAMP and TIME hold whole seconds and drop fractions without an
error. Use a `datetime()` column when milliseconds matter.

### Result keys keep the case you wrote

`select()` and relational queries map rows by position to the keys used in the
code, so their case is kept:

```ts
const rows = await db.select({ Name: users.name }).from(users);
// Access as rows[0].Name — the key you chose
```

Only `db.execute()` returns the driver's rows unchanged, with the server's
column labels. CUBRID stores identifiers in lower case, so read `rows[0].name`
there, whatever case the SQL used.

### `RETURNING` not supported

CUBRID doesn't support `INSERT ... RETURNING`, so there is no `.returning()`.
`$returningId()` reports the generated keys
([`$returningId()`](NATIVE_API.md#returningid)); for the whole row, query it
separately:

```ts
await db.insert(users).values({ name: "Alice", email: "a@example.com" });

// Fetch the inserted row
const [alice] = await db
  .select()
  .from(users)
  .where(eq(users.email, "a@example.com"));
```

## Transaction Issues

### Transaction not committing

Ensure you're using the `tx` parameter inside the callback, not the outer `db`:

```ts
// ❌ Wrong — operations run outside the transaction
await db.transaction(async (tx) => {
  await db.insert(users).values({ name: "Alice", email: "a@example.com" }); // Uses db, not tx!
});

// ✅ Correct — use tx for all operations
await db.transaction(async (tx) => {
  await tx.insert(users).values({ name: "Alice", email: "a@example.com" }); // Uses tx
});
```

### Savepoint names

Nested transactions use savepoints named `"spN"`, where N is the depth. They
are managed automatically, and CUBRID has no `RELEASE SAVEPOINT`, so each
stays until the transaction ends ([Transactions](NATIVE_API.md#transactions)):

```ts
await db.transaction(async (tx) => {
  // Outer transaction
  await tx.transaction(async (tx2) => {
    // savepoint "sp1"
  });
});
```

### `db.transaction() needs a client or pool with transaction()`

`db.transaction()` runs on the client's own `transaction()`, so the callback
gets a connection of its own. A wrapper that forwards only the statement
methods, the `tx` of `client.transaction()`, a `beginTransactionScope()`
handle and a `pool.connection()` connection have none and are refused. There
is no `BEGIN`/`COMMIT` fallback; see
[Transactions on a client without `transaction()`](MIGRATING_FROM_0X.md#transactions-on-a-client-without-transaction).

## Relations Issues

### `Cannot read properties of undefined (reading 'findMany')`

Pass `schema` to `drizzle()` to use relational queries:

```ts
import * as schema from "./schema";

// ❌ Wrong — no schema, relational queries won't work
const db = drizzle(client);

// ✅ Correct — pass the schema
const db = drizzle(client, { schema });

const firstUsers = await db.query.users.findMany({ limit: 10, with: { posts: true } });
```

Relational queries with `with` load each level with its own statement; see
[Relational queries](NATIVE_API.md#relational-queries) for what they need from
the client and what they refuse.

### A query is refused before it is sent

Some builder features have SQL that CUBRID always rejects, such as
`.offset()` without `.limit()` or `.for('share')`; FULL and lateral joins have
no method at all. The native dialect refuses them before anything is sent; the
error says why, and [Errors and refusals](NATIVE_API.md#errors-and-refusals)
lists them all.

### Relations not showing up in `db.query`

Make sure you export the `relations()` definitions alongside your tables:

```ts
// schema.ts
export const users = cubridTable("users", { ... });
export const posts = cubridTable("posts", { ... });

// These MUST be exported too
export const usersRelations = relations(users, ({ many }) => ({
  posts: many(posts),
}));

export const postsRelations = relations(posts, ({ one }) => ({
  author: one(users, {
    fields: [posts.authorId],
    references: [users.id],
  }),
}));
```

## TypeScript Issues

### Type mismatch with `bigint` mode

The `bigint` column requires a `mode` option:

```ts
// JavaScript number; throws beyond ±(2^53 − 1) instead of rounding
bigint({ mode: "number" })

// JavaScript bigint, exact over the whole 64-bit range
bigint({ mode: "bigint" })
```

### Collection and money types

The TypeScript element type of a collection comes from its element builder
([Collections](NATIVE_API.md#collections)):

| Column | TypeScript Type |
|--------|----------------|
| `set({ element: integer() })` | `(number \| null)[]` |
| `multiset({ element: varchar({ length: 10 }) })` | `(string \| null)[]` |
| `sequence({ element: … })` | `(E \| null)[]` for the element's type `E` |
| `monetary()` | `string` |

## Performance Tips

### Reuse the Drizzle instance

Create `drizzle()` once and reuse:

```ts
// db.ts
import { createClient } from "cubrid-client";
import { drizzle } from "drizzle-cubrid";

const client = createClient({
  host: "localhost",
  database: "myapp",
  user: "dba",
  timezone: "utc",
});

export const db = drizzle(client);
```

### Reuse a built query

`.prepare()` builds the SQL once on the Drizzle side. With the default typed
binding, each `execute()` still prepares and releases its own statement on the
server, so this saves the query building, not a server round trip
([Prepared queries](NATIVE_API.md#prepared-queries)).

```ts
import { eq, placeholder } from "drizzle-cubrid";

const getUserById = db
  .select()
  .from(users)
  .where(eq(users.id, placeholder("id")))
  .prepare();

// Reuse across requests
const user = await getUserById.execute({ id: req.params.id });
```

### Select only needed columns

```ts
// ❌ Fetches all columns
const allUsers = await db.select().from(users);

// ✅ Fetches only what you need
const names = await db.select({ name: users.name }).from(users);
```

## Getting Help

- [GitHub Issues](https://github.com/cubrid-lab/drizzle-cubrid/issues) — Bug reports and feature requests
- [Native API](./NATIVE_API.md) — Tables, column types, queries, transactions and relational queries
- [Drizzle ORM Docs](https://orm.drizzle.team/) — General Drizzle ORM documentation
- [CUBRID Manual](https://www.cubrid.org/manual/) — CUBRID SQL reference

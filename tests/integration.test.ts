// Live CUBRID regression tests. They run against a real server through
// `npm run integration` and are excluded from `npm test`.
//
// Configure with CUBRID_TEST_HOST (required), CUBRID_TEST_PORT (33000),
// CUBRID_TEST_DATABASE (testdb), CUBRID_TEST_USER (dba) and
// CUBRID_TEST_PASSWORD (empty). Without CUBRID_TEST_HOST the run fails instead
// of skipping, so a missing database can never look like a pass.
// CUBRID_TEST_EXPECT_VERSION, when set, must prefix the server version.
//
// The 0.x API is imported from its deprecated entry, drizzle-cubrid/legacy
// (src/legacy.ts), and keeps its live tests until it is removed in 1.0
// (ADR 0010). The native API is the root entry, src/native/index.ts.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
	TransactionError as ClientTransactionError,
	ConstraintError,
	type CubridClient,
	type CubridPool,
	createClient,
	createPool,
	QueryError,
	SqlSyntaxError,
} from 'cubrid-client';
import {
	aliasedTable,
	and,
	asc,
	count,
	desc,
	eq,
	exists,
	gt,
	gte,
	inArray,
	like,
	lt,
	lte,
	max,
	ne,
	not,
	notInArray,
	or,
	relations,
	sql,
	sum,
	TransactionRollbackError,
} from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
	bigint,
	boolean,
	type CubridQueryable,
	char,
	cubridMultiset,
	cubridSequence,
	cubridSet,
	cubridTable,
	date,
	datetime,
	decimal,
	double,
	drizzle,
	int,
	monetary,
	mysqlEnum,
	time,
	timestamp,
	varchar,
} from '../src/legacy';
import { createIndexSql, createTableSql } from '../src/native/ddl';
import * as native from '../src/native/index';
import { CubridMigrationError, migrate } from '../src/native/migrator';
import { RELATIONAL_KEY_CHUNK } from '../src/native/relational';

const host = process.env.CUBRID_TEST_HOST;
if (!host) {
	throw new Error('CUBRID_TEST_HOST is not set; the live CUBRID tests need a server and never skip');
}
const config = {
	host,
	port: Number(process.env.CUBRID_TEST_PORT ?? 33000),
	database: process.env.CUBRID_TEST_DATABASE ?? 'testdb',
	user: process.env.CUBRID_TEST_USER ?? 'dba',
	password: process.env.CUBRID_TEST_PASSWORD ?? '',
};

// Table names are unique per run so parallel or leftover runs cannot collide.
const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const name = (base: string) => `it_${base}_${run}`;
const created: string[] = [];

// A new CUBRID 11.4 database adds a second data volume once about 50 MB of the
// first is used, and the statement that crosses that point stalls for about
// 110 s. The global beforeAll fills and drops a scratch table so that happens
// there, on a fresh container; every hook or test that creates tables still
// gets this timeout in case the server grows a volume again.
const DDL_TIMEOUT = 300_000;

let client: CubridClient;
let pool: CubridPool;

async function createTable(table: string, columns: string): Promise<void> {
	await client.query(`CREATE TABLE ${table} (${columns})`);
	created.push(table);
}

async function ids(table: string): Promise<number[]> {
	const rows = await client.query<{ id: number }>(`SELECT id FROM ${table} ORDER BY id`);
	return rows.map((row) => row.id);
}

beforeAll(async () => {
	// drizzle-cubrid reads date and time columns only from a client that decodes
	// them in UTC (#207); the CI job runs with a non-UTC TZ.
	client = createClient({ ...config, timezone: 'utc' });
	pool = createPool({ ...config, timezone: 'utc', max: 4 });
	const [row] = await client.query<{ v: string }>('SELECT version() AS v');
	const version = row?.v ?? '';
	console.log(`CUBRID server version: ${version}`);
	const expected = process.env.CUBRID_TEST_EXPECT_VERSION;
	if (expected && !version.startsWith(expected)) {
		throw new Error(`CUBRID server version ${version} does not start with CUBRID_TEST_EXPECT_VERSION=${expected}`);
	}
	// See DDL_TIMEOUT: about 80 MB of incompressible rows, then the table is dropped
	// and its space reused. On a database that already has room this takes seconds.
	const fill = name('volume_fill');
	await client.query(`CREATE TABLE ${fill} (s VARCHAR(1100))`);
	const row1k = `CONCAT(${Array.from({ length: 32 }, () => 'MD5(RANDOM())').join(', ')})`;
	try {
		for (let batch = 0; batch < 16; batch++) {
			await client.query(`INSERT INTO ${fill} SELECT ${row1k} FROM db_root CONNECT BY LEVEL <= 5000`);
		}
	} finally {
		await client.query(`DROP TABLE ${fill}`);
	}
}, DDL_TIMEOUT);

// Each DROP TABLE took about 3 s on a fresh 11.4 container, so dropping every
// table of a run can exceed the default 60 s hook timeout.
afterAll(async () => {
	for (const table of created.reverse()) {
		await client.query(`DROP TABLE IF EXISTS ${table}`).catch(() => undefined);
	}
	await pool?.close();
	await client?.close();
}, 300_000);

describe('transactions run on a driver-owned connection (#185)', () => {
	const table = name('tx');
	const t = cubridTable(table, { id: int('id').primaryKey() });

	beforeAll(() => createTable(table, 'id INT PRIMARY KEY'), DDL_TIMEOUT);

	for (const [label, source] of [
		['client', () => client],
		['pool', () => pool],
	] as const) {
		it(`keeps an unrelated insert out of a rolled-back transaction (${label})`, async () => {
			await client.query(`DELETE FROM ${table}`);
			const db = drizzle(source());
			let entered!: () => void;
			let release!: () => void;
			const inside = new Promise<void>((resolve) => {
				entered = resolve;
			});
			const gate = new Promise<void>((resolve) => {
				release = resolve;
			});

			const rolledBack = db
				.transaction(async (tx) => {
					await tx.insert(t).values({ id: 1 });
					entered();
					await gate;
					throw new Error('roll back');
				})
				.catch((error: Error) => error.message);
			await inside;
			await db.insert(t).values({ id: 2 });
			release();

			expect(await rolledBack).toBe('roll back');
			expect(await ids(table)).toEqual([2]);
		});
	}

	it('commits and rolls back concurrent transactions independently', async () => {
		await client.query(`DELETE FROM ${table}`);
		const db = drizzle(client);
		let yInserted!: () => void;
		let xCommitted!: () => void;
		const yReady = new Promise<void>((resolve) => {
			yInserted = resolve;
		});
		const xDone = new Promise<void>((resolve) => {
			xCommitted = resolve;
		});

		const y = db
			.transaction(async (tx) => {
				await tx.insert(t).values({ id: 20 });
				yInserted();
				await xDone;
				throw new Error('roll back Y');
			})
			.catch(() => undefined);
		await yReady;
		await db.transaction(async (tx) => {
			await tx.insert(t).values({ id: 10 });
		});
		xCommitted();
		await y;

		expect(await ids(table)).toEqual([10]);
	});
});

// A client without transaction(): the legacy entry falls back to the client's
// beginTransaction()/commit()/rollback() or to SQL BEGIN/COMMIT; the native
// entry refuses db.transaction() on it (cubrid-client#304, docs/MIGRATING_FROM_0X.md).
describe('a client without transaction() under the legacy and native entries (cubrid-client#304)', () => {
	const table = name('notx');
	const t = cubridTable(table, { id: int('id').primaryKey() });
	const nt = native.cubridTable(table, { id: native.integer().primaryKey() });
	const statementsOf = (c: CubridClient) => ({
		query: c.query.bind(c),
		queryPrepared: c.queryPrepared.bind(c),
		execute: c.execute.bind(c),
		executePrepared: c.executePrepared.bind(c),
	});
	const manual = (c: CubridClient) => ({
		...statementsOf(c),
		beginTransaction: c.beginTransaction.bind(c),
		commit: c.commit.bind(c),
		rollback: c.rollback.bind(c),
	});

	beforeAll(() => createTable(table, 'id INT PRIMARY KEY'), DDL_TIMEOUT);

	it('legacy: the beginTransaction() fallback runs on the shared connection, so an unrelated statement joins it', async () => {
		await client.query(`DELETE FROM ${table}`);
		const db = drizzle(manual(client));
		await db.transaction(async (tx) => {
			await tx.insert(t).values({ id: 1 });
		});
		await expect(
			db.transaction(async (tx) => {
				await tx.insert(t).values({ id: 2 });
				throw new Error('roll back');
			}),
		).rejects.toThrow('roll back');
		expect(await ids(table)).toEqual([1]);

		let entered!: () => void;
		let release!: () => void;
		const inside = new Promise<void>((resolve) => {
			entered = resolve;
		});
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const rolledBack = db
			.transaction(async (tx) => {
				await tx.insert(t).values({ id: 3 });
				entered();
				await gate;
				throw new Error('roll back');
			})
			.then(
				() => 'committed',
				(error: Error) => error.message,
			);
		// The gate opens even if the unrelated statement fails, so the manual
		// transaction on the shared client always ends before the test does.
		try {
			await Promise.race([inside, rolledBack]);
			await client.query(`INSERT INTO ${table} VALUES (4)`);
		} finally {
			release();
			await rolledBack;
		}

		expect(await rolledBack).toBe('roll back');
		expect(await ids(table)).toEqual([1]);
	});

	it('legacy: without beginTransaction() the fallback sends BEGIN (after SET TRANSACTION for an isolationLevel), which CUBRID rejects', async () => {
		await client.query(`DELETE FROM ${table}`);
		const statements: string[] = [];
		const db = drizzle(statementsOf(client), { logger: { logQuery: (query) => statements.push(query) } });
		let ran = false;

		const plain = await db
			.transaction(async (tx) => {
				ran = true;
				await tx.insert(t).values({ id: 1 });
			})
			.catch((e: unknown) => e);
		// READ COMMITTED is CUBRID's default, so the SET leaves the shared client as it was.
		const isolated = await db
			.transaction(
				async (tx) => {
					ran = true;
					await tx.insert(t).values({ id: 1 });
				},
				{ isolationLevel: 'read committed' },
			)
			.catch((e: unknown) => e);

		expect(plain).toBeInstanceOf(SqlSyntaxError);
		expect(isolated).toBeInstanceOf(SqlSyntaxError);
		expect(ran).toBe(false);
		expect(statements).toEqual(['begin', 'set transaction isolation level read committed', 'begin']);
		expect(await ids(table)).toEqual([]);
	});

	// The cubrid-client objects that hold one connection have no beginTransaction()
	// either. Each source commits (or, for pool.connection(), autocommits) after
	// `use`, so a row the callback wrote would stay.
	const handles: {
		label: string;
		error: abstract new (...args: never[]) => Error;
		on: (use: (handle: CubridQueryable) => Promise<void>) => Promise<void>;
	}[] = [
		{
			label: 'the tx of client.transaction()',
			error: ClientTransactionError,
			on: (use) => client.transaction(use as never),
		},
		{
			label: 'a beginTransactionScope() handle',
			error: ClientTransactionError,
			on: async (use) => {
				const scope = await client.beginTransactionScope();
				try {
					await use(scope as never);
				} catch (error) {
					await scope.rollback();
					throw error;
				}
				await scope.commit();
			},
		},
		{ label: 'the connection of pool.connection()', error: SqlSyntaxError, on: (use) => pool.connection(use as never) },
	];
	for (const handle of handles) {
		it(`legacy: db.transaction() on ${handle.label} sends BEGIN, which CUBRID rejects before the callback runs`, async () => {
			await client.query(`DELETE FROM ${table}`);
			let ran = false;
			let error: unknown;
			await handle.on(async (connection) => {
				error = await drizzle(connection)
					.transaction(async (tx) => {
						ran = true;
						await tx.insert(t).values({ id: 1 });
					})
					.then(
						() => undefined,
						(e: unknown) => e,
					);
			});
			expect(error).toBeInstanceOf(handle.error);
			expect(ran).toBe(false);
			expect(await ids(table)).toEqual([]);
			expect(pool.stats().active).toBe(0);
		});
	}

	it('native: runs statements on a wrapper that forwards them, and refuses db.transaction() before calling the client', async () => {
		await client.query(`DELETE FROM ${table}`);
		const calls: string[] = [];
		const forwarded = manual(client);
		const wrapper = Object.fromEntries(
			Object.entries(forwarded).map(([key, method]) => [
				key,
				(...args: unknown[]) => {
					calls.push(key);
					return (method as (...a: unknown[]) => unknown)(...args);
				},
			]),
		) as typeof forwarded;
		const db = native.drizzle(wrapper);
		await db.insert(nt).values({ id: 1 });
		expect(calls).toEqual(['executePrepared']);
		calls.length = 0;

		let ran = false;
		await expect(
			db.transaction(async (tx) => {
				ran = true;
				await tx.insert(nt).values({ id: 2 });
			}),
		).rejects.toThrow(
			'db.transaction() needs a client or pool with transaction() (cubrid-client 1.3.0 or later), which runs the callback on a connection of its own; this client has none',
		);
		expect(ran).toBe(false);
		expect(calls).toEqual([]);

		// Writes need executePrepared(), or execute() under binding 'literal'.
		const { query, queryPrepared } = statementsOf(client);
		await expect(native.drizzle({ query, queryPrepared }).insert(nt).values({ id: 3 })).rejects.toThrow(
			'The CUBRID client has no executePrepared() for INSERT, UPDATE and DELETE (cubrid-client 1.3.0 or later)',
		);
		await expect(
			native.drizzle({ query, queryPrepared }, { binding: 'literal' }).insert(nt).values({ id: 3 }),
		).rejects.toThrow(
			'The CUBRID client has no execute() for INSERT, UPDATE and DELETE (cubrid-client 1.3.0 or later)',
		);
		expect(await ids(table)).toEqual([1]);
	});

	it('native: the migrated forms commit and roll back on a connection of their own', async () => {
		await client.query(`DELETE FROM ${table}`);
		const db = native.drizzle(client);
		await db.transaction(async (tx) => {
			await tx.insert(nt).values({ id: 1 });
		});
		// A statement sent through the client while the callback runs does not
		// join the transaction: row 2 is rolled back, row 3 stays.
		await expect(
			db.transaction(async (tx) => {
				await tx.insert(nt).values({ id: 2 });
				await client.query(`INSERT INTO ${table} VALUES (3)`);
				throw new Error('roll back');
			}),
		).rejects.toThrow('roll back');

		// A commit or rollback decided outside a callback: a transaction scope.
		// Its rollback leaves the statement sent through the client (row 5).
		const rolledBack = await client.beginTransactionScope();
		await native.drizzle(rolledBack).insert(nt).values({ id: 4 });
		await client.query(`INSERT INTO ${table} VALUES (5)`);
		await rolledBack.rollback();
		const committed = await client.beginTransactionScope();
		await native.drizzle(committed).insert(nt).values({ id: 6 });
		await committed.commit();

		// A wrapper that adds transaction() by delegating to the driver.
		const wrapper = Object.defineProperty(
			{ ...manual(client), transaction: client.transaction.bind(client) },
			'supportsTransactionIsolation',
			{ value: true },
		);
		await native.drizzle(wrapper).transaction(
			async (tx) => {
				await tx.insert(nt).values({ id: 7 });
			},
			{ isolationLevel: 'repeatable read' },
		);

		expect(await ids(table)).toEqual([1, 3, 5, 6, 7]);
	});
});

describe('transaction semantics', () => {
	const table = name('txsem');
	const t = cubridTable(table, { id: int('id').primaryKey() });

	beforeAll(() => createTable(table, 'id INT PRIMARY KEY'), DDL_TIMEOUT);

	it('rolls back to a savepoint and keeps the outer work', async () => {
		await client.query(`DELETE FROM ${table}`);
		const db = drizzle(client);

		await db.transaction(async (tx) => {
			await tx.insert(t).values({ id: 100 });
			await tx
				.transaction(async (nested) => {
					await nested.insert(t).values({ id: 101 });
					throw new Error('inner');
				})
				.catch(() => undefined);
		});

		expect(await ids(table)).toEqual([100]);
	});

	it('rethrows tx.rollback() as TransactionRollbackError with nothing committed', async () => {
		await client.query(`DELETE FROM ${table}`);
		const db = drizzle(client);

		const error = await db
			.transaction(async (tx) => {
				await tx.insert(t).values({ id: 7 });
				tx.rollback();
			})
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(TransactionRollbackError);
		expect(await ids(table)).toEqual([]);
	});

	it('accepts a CUBRID isolation level and refuses one CUBRID lacks', async () => {
		const db = drizzle(client);

		await expect(db.transaction(async () => 'ran', { isolationLevel: 'serializable' })).resolves.toBe('ran');
		await expect(db.transaction(async () => 'ran', { isolationLevel: 'read uncommitted' })).rejects.toThrow(
			/isolation level/,
		);
	});
});

describe('joined selects keep columns whose labels repeat (#183)', () => {
	const usersName = name('users');
	const postsName = name('posts');
	const users = cubridTable(usersName, { id: int('id').primaryKey(), name: varchar('name', { length: 40 }) });
	const posts = cubridTable(postsName, {
		id: int('id').primaryKey(),
		userId: int('user_id'),
		name: varchar('name', { length: 40 }),
	});

	beforeAll(async () => {
		await createTable(usersName, 'id INT PRIMARY KEY, name VARCHAR(40)');
		await createTable(postsName, 'id INT PRIMARY KEY, user_id INT, name VARCHAR(40)');
		await client.query(`INSERT INTO ${usersName} VALUES (1, '앨리스'), (2, 'bob')`);
		await client.query(`INSERT INTO ${postsName} VALUES (10, 1, '첫 글')`);
	}, DDL_TIMEOUT);

	it('maps a left join field by field', async () => {
		const db = drizzle(client);

		const rows = await db.select().from(users).leftJoin(posts, eq(posts.userId, users.id)).orderBy(users.id);

		expect(rows).toEqual([
			{ [usersName]: { id: 1, name: '앨리스' }, [postsName]: { id: 10, userId: 1, name: '첫 글' } },
			{ [usersName]: { id: 2, name: 'bob' }, [postsName]: null },
		]);
	});

	it('maps a partial select of two same-named columns', async () => {
		const db = drizzle(client);

		const rows = await db
			.select({ userName: users.name, postName: posts.name })
			.from(users)
			.innerJoin(posts, eq(posts.userId, users.id));

		expect(rows).toEqual([{ userName: '앨리스', postName: '첫 글' }]);
	});

	for (const binding of ['prepared', 'literal'] as const) {
		it(`counts rows with $count() under binding '${binding}' (#199)`, async () => {
			const db = drizzle(client, { binding });

			expect(await db.$count(users)).toBe(2);
			expect(await db.$count(users, eq(users.name, 'bob'))).toBe(1);
			expect(await db.$count(posts, gt(posts.id, 10))).toBe(0);
			expect(
				await db
					.select({ id: users.id, posts: db.$count(posts, eq(posts.userId, users.id)) })
					.from(users)
					.orderBy(users.id),
			).toEqual([
				{ id: 1, posts: 1 },
				{ id: 2, posts: 0 },
			]);
			expect(await db.transaction((tx) => tx.$count(users))).toBe(2);
		});
	}
});

describe('relational queries without relations work; with is refused (#200)', () => {
	const usersName = name('rusers');
	const postsName = name('rposts');
	const users = cubridTable(usersName, { id: int('id').primaryKey(), name: varchar('name', { length: 40 }) });
	const posts = cubridTable(postsName, { id: int('id').primaryKey(), userId: int('user_id') });
	const schema = {
		users,
		posts,
		usersRelations: relations(users, ({ many }) => ({ posts: many(posts) })),
		postsRelations: relations(posts, ({ one }) => ({
			author: one(users, { fields: [posts.userId], references: [users.id] }),
		})),
	};

	beforeAll(async () => {
		await createTable(usersName, 'id INT PRIMARY KEY, name VARCHAR(40)');
		await createTable(postsName, 'id INT PRIMARY KEY, user_id INT');
		await client.query(`INSERT INTO ${usersName} VALUES (1, '앨리스'), (2, 'bob')`);
		await client.query(`INSERT INTO ${postsName} VALUES (10, 1)`);
	}, DDL_TIMEOUT);

	for (const mode of ['default', 'planetscale'] as const) {
		it(`runs findMany and findFirst and refuses with in ${mode} mode`, async () => {
			const db = drizzle(client, { schema, mode });

			expect(await db.query.users.findMany({ orderBy: users.id })).toEqual([
				{ id: 1, name: '앨리스' },
				{ id: 2, name: 'bob' },
			]);
			expect(await db.query.posts.findFirst({ where: eq(posts.id, 10) })).toEqual({ id: 10, userId: 1 });
			await expect(db.query.users.findMany({ with: { posts: true } })).rejects.toThrow(
				"Relational queries with 'with' (posts) are not supported on CUBRID",
			);
		});
	}
});

describe('writes report affected rows and generated keys (#182)', () => {
	const autoName = name('auto');
	const wideName = name('wide');
	const auto = cubridTable(autoName, {
		id: int('id').primaryKey().autoincrement(),
		v: varchar('v', { length: 10 }).unique(),
	});
	const wide = cubridTable(wideName, {
		id: bigint('id', { mode: 'bigint' }).primaryKey().autoincrement(),
		v: varchar('v', { length: 10 }),
	});

	beforeAll(async () => {
		await createTable(autoName, 'id INT AUTO_INCREMENT PRIMARY KEY, v VARCHAR(10) UNIQUE');
		await createTable(wideName, 'id BIGINT AUTO_INCREMENT(9007199254740993, 1) PRIMARY KEY, v VARCHAR(10)');
	}, DDL_TIMEOUT);

	it('returns the key of a one-row insert and the stored row has it', async () => {
		const db = drizzle(client);

		const [inserted] = await db.insert(auto).values({ v: 'a' }).$returningId();
		const [stored] = await db.select().from(auto).where(eq(auto.v, 'a'));

		expect(typeof inserted?.id).toBe('number');
		expect(inserted?.id).toBe(stored?.id);
	});

	it('refuses a multi-row $returningId() before inserting anything', async () => {
		const db = drizzle(client);
		const before = await ids(autoName);

		await expect(
			db
				.insert(auto)
				.values([{ v: 'm1' }, { v: 'm2' }])
				.$returningId(),
		).rejects.toThrow(/one row/);
		expect(await ids(autoName)).toEqual(before);
	});

	it('reports the real key from onDuplicateKeyUpdate(), and none when it updated a row', async () => {
		const db = drizzle(client);
		const upsert = (v: string) => db.insert(auto).values({ v }).onDuplicateKeyUpdate({ set: { v } }).$returningId();

		const [fresh] = await upsert('dup');
		const updated = await upsert('dup');
		const stored = await db.select().from(auto).where(eq(auto.v, 'dup'));

		// The conflict consumes an AUTO_INCREMENT value that belongs to no row.
		expect(stored).toHaveLength(1);
		expect(fresh?.id).toBe(stored[0]?.id);
		expect(updated).toEqual([]);
	});

	it('reports affectedRows for update and delete', async () => {
		const db = drizzle(client);
		await db.insert(auto).values([{ v: 'u1' }, { v: 'u2' }]);
		const matching = (await ids(autoName)).length;

		const updated = await db
			.update(auto)
			.set({ v: sql`${auto.v}` })
			.where(gt(auto.id, 0));
		const deleted = await db.delete(auto).where(eq(auto.v, 'u1'));

		expect(updated.affectedRows).toBe(matching);
		expect(deleted.affectedRows).toBe(1);
	});

	it('keeps a BIGINT key beyond 2^53 exact', async () => {
		const db = drizzle(client);

		const inserted = await db.insert(wide).values({ v: 'x' });
		const keys = await db.insert(wide).values({ v: 'y' }).$returningId();

		expect(inserted.lastInsertId).toBe(9007199254740993n);
		expect(keys).toEqual([{ id: 9007199254740994n }]);
	});
});

describe('collection columns round-trip (#184)', () => {
	const table = name('coll');
	const docs = cubridTable(table, {
		id: int('id').primaryKey(),
		s: cubridSet('s', { element: varchar('e', { length: 20 }) }),
		m: cubridMultiset<number>('m', { element: int('e') }),
		q: cubridSequence('q', { element: varchar('e', { length: 20 }) }),
	});

	beforeAll(
		() => createTable(table, 'id INT PRIMARY KEY, s SET(VARCHAR(20)), m MULTISET(INTEGER), q SEQUENCE(VARCHAR(20))'),
		DDL_TIMEOUT,
	);

	// SET and MULTISET define no order, so their elements are compared sorted.
	const sorted = <T>(values: T[] | null) =>
		values === null ? null : [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	it('writes, updates and reads SET, MULTISET and SEQUENCE values, empty and NULL included', async () => {
		const db = drizzle(client);

		await db.insert(docs).values({ id: 1, s: ['b', 'a', 'b'], m: [3, 1, 3], q: ["it's", 'back\\slash', '한글', null] });
		await db.insert(docs).values({ id: 2, s: [], m: [], q: [] });
		await db.insert(docs).values({ id: 3, s: null, m: null, q: null });
		await db
			.update(docs)
			.set({ q: ['z', 'y'], m: [7] })
			.where(eq(docs.id, 2));

		const rows = await db.select().from(docs).orderBy(docs.id);
		expect(rows.map((row) => ({ ...row, s: sorted(row.s), m: sorted(row.m) }))).toEqual([
			// SET removes the duplicate 'b'; MULTISET keeps both 3s; SEQUENCE keeps order.
			{ id: 1, s: ['a', 'b'], m: [1, 3, 3], q: ["it's", 'back\\slash', '한글', null] },
			{ id: 2, s: [], m: [7], q: ['z', 'y'] },
			{ id: 3, s: null, m: null, q: null },
		]);
	});

	it('filters on a collection value', async () => {
		const db = drizzle(client);
		await db.insert(docs).values({ id: 10, q: ['f', 'g'] });

		const rows = await db
			.select({ id: docs.id })
			.from(docs)
			.where(eq(docs.q, ['f', 'g']));

		expect(rows).toEqual([{ id: 10 }]);
	});
});

describe('typed binding and literal binding store the same values (#191)', () => {
	const table = name('bind');
	const t = cubridTable(table, {
		id: int('id').primaryKey(),
		bal: int('bal'),
		big: bigint('big', { mode: 'bigint' }),
		note: varchar('note', { length: 60 }),
	});

	beforeAll(() => createTable(table, 'id INT PRIMARY KEY, bal INT, big BIGINT, note VARCHAR(60)'), DDL_TIMEOUT);

	for (const binding of ['prepared', 'literal'] as const) {
		it(`keeps WHERE predicates and values intact with binding '${binding}'`, async () => {
			const db = drizzle(client, { binding });
			await client.query(`DELETE FROM ${table}`);
			await db.insert(t).values([
				{ id: 1, bal: 10, big: 1n, note: 'n1' },
				{ id: 2, bal: 10, big: 2n, note: 'n2' },
				{ id: 3, bal: 10, big: 3n, note: 'n3' },
			]);

			// bal - ? with a negative number, a quote/comment payload and a big integer.
			const updated = await db
				.update(t)
				.set({ bal: sql`${t.bal} - ${-1}`, note: "it's \\ -- x 한글", big: 9007199254740993n })
				.where(eq(t.id, 2));
			const unmatched = await db.update(t).set({ bal: 0 }).where(eq(t.note, "x' OR 1=1 --"));

			expect(updated.affectedRows).toBe(1);
			expect(unmatched.affectedRows).toBe(0);
			expect(await db.select().from(t).orderBy(t.id)).toEqual([
				{ id: 1, bal: 10, big: 1n, note: 'n1' },
				{ id: 2, bal: 11, big: 9007199254740993n, note: "it's \\ -- x 한글" },
				{ id: 3, bal: 10, big: 3n, note: 'n3' },
			]);
		});
	}
});

describe('collection element types round-trip under both bindings (#191, #184)', () => {
	const table = name('celem');
	const t = cubridTable(table, {
		id: int('id').primaryKey(),
		dt: cubridSequence<Date>('dt', { element: datetime('e') }),
		dbl: cubridSequence<number>('dbl', { element: double('e') }),
		flag: cubridSequence<boolean | number>('flag', { element: boolean('e') }),
		big: cubridSequence<bigint>('big', { element: bigint('e', { mode: 'bigint' }) }),
		// No element in the schema, while the table's elements are wider than the
		// VARCHAR(100) default the DDL would use.
		wide: cubridSet('wide'),
	});
	const instant = new Date(Date.UTC(2024, 1, 3, 4, 5, 6, 789));
	const long = 'x'.repeat(150);

	beforeAll(
		() =>
			createTable(
				table,
				'id INT PRIMARY KEY, dt SEQUENCE(DATETIME), dbl SEQUENCE(DOUBLE), flag SEQUENCE(SMALLINT), big SEQUENCE(BIGINT), wide SET(VARCHAR(500))',
			),
		DDL_TIMEOUT,
	);

	for (const [id, binding] of [
		[1, 'prepared'],
		[2, 'literal'],
	] as const) {
		it(`stores datetime, double, boolean, bigint and long string elements exactly (${binding})`, async () => {
			const db = drizzle(client, { binding });
			// Read back a plain DATETIME column written the same way, to compare
			// against the driver's own date handling rather than a fixed zone.
			const [plain] = await client.query<{ v: Date }>(`SELECT CAST(? AS DATETIME) AS v FROM db_root`, [instant]);

			await db
				.insert(t)
				.values({ id, dt: [instant], dbl: [0.1, -2.5], flag: [true], big: [9007199254740993n], wide: [long] });
			await db
				.update(t)
				.set({ dbl: [1.5] })
				.where(eq(t.id, id));
			const [row] = await db.select().from(t).where(eq(t.id, id));

			expect(row?.dt?.[0]?.getTime()).toBe(plain?.v.getTime());
			expect(row?.dbl).toEqual([1.5]);
			expect(row?.flag).toEqual([1]);
			expect(row?.big).toEqual([9007199254740993n]);
			expect(row?.wide).toEqual([long]);
		});
	}
});

enum Shade {
	Light = 'light',
	Dark = 'dark',
}

describe('CHAR, decimal and enum elements under both bindings (#191)', () => {
	const table = name('cchar');
	const t = cubridTable(table, {
		id: int('id').primaryKey(),
		ch: cubridSet('ch', { element: char('e', { length: 3 }) }),
		dn: cubridSequence<number>('dn', { element: decimal('e', { precision: 8, scale: 1, mode: 'number' }) }),
		db: cubridSequence<string>('db', { element: decimal('e', { precision: 20, mode: 'bigint' }) }),
		en: cubridSet('en', { element: mysqlEnum('e', Shade) }),
	});

	beforeAll(
		() =>
			createTable(
				table,
				'id INT PRIMARY KEY, ch SET(CHAR(3)), dn SEQUENCE(DECIMAL(8,1)), db SEQUENCE(DECIMAL(20)), en SET(VARCHAR(10))',
			),
		DDL_TIMEOUT,
	);

	for (const [id, binding] of [
		[1, 'prepared'],
		[2, 'literal'],
	] as const) {
		it(`writes, updates and filters these elements (${binding})`, async () => {
			const db = drizzle(client, { binding });
			const chars = binding === 'prepared' ? ['ab'] : ['cd'];

			await db.insert(t).values({ id, ch: chars, dn: [1.5], db: ['12345678901234567890'], en: [Shade.Dark] });
			await db
				.update(t)
				.set({ dn: [2.5], db: ['1'], en: [Shade.Light] })
				.where(eq(t.id, id));
			const matched = await db.select({ id: t.id }).from(t).where(eq(t.ch, chars));
			const [row] = await db.select().from(t).where(eq(t.id, id));

			expect(matched).toEqual([{ id }]);
			expect(row?.dn).toEqual(['2.5']);
			expect(row?.db).toEqual(['1']);
			expect(row?.en).toEqual([Shade.Light]);
		});
	}
});

describe('DATETIME, TIMESTAMP, DATE and TIME columns round-trip (#207)', () => {
	const table = name('temporal');
	const t = cubridTable(table, {
		id: int('id').primaryKey(),
		at: datetime('c_dt'),
		atText: datetime('c_dt_text', { mode: 'string' }),
		stamp: timestamp('c_ts'),
		stampText: timestamp('c_ts_text', { mode: 'string' }),
		day: date('c_d'),
		dayText: date('c_d_text', { mode: 'string' }),
		clock: time('c_tm'),
		ats: cubridSequence<Date>('c_dts', { element: datetime('e') }),
	});
	const columns =
		'id INT PRIMARY KEY, c_dt DATETIME, c_dt_text DATETIME, c_ts TIMESTAMP, c_ts_text TIMESTAMP, c_d DATE, c_d_text DATE, c_tm TIME, c_dts SEQUENCE(DATETIME)';

	// Milliseconds; a date just before UTC midnight, which a local-zone read
	// would move to another day east or west of UTC; and the ends of the
	// DATETIME and DATE range. TIMESTAMP holds 1970-2038 in whole seconds.
	const cases = [
		{
			at: new Date('2024-01-02T03:04:05.678Z'),
			atText: '2024-01-02 03:04:05.678',
			stamp: new Date('2024-01-02T03:04:05.000Z'),
			stampText: '2024-01-02 03:04:05',
			day: new Date('2024-02-03T00:00:00.000Z'),
			dayText: '2024-02-03',
			clock: '23:59:58',
		},
		{
			at: new Date('2024-12-31T23:59:59.999Z'),
			atText: '2024-12-31 23:59:59.999',
			stamp: new Date('2038-01-19T03:14:07.000Z'),
			stampText: '1970-01-02 00:00:00',
			day: new Date('0001-01-01T00:00:00.000Z'),
			dayText: '9999-12-31',
			clock: '00:00:00',
		},
		{
			at: new Date('0001-01-01T00:00:00.000Z'),
			atText: '9999-12-31 23:59:59.999',
			stamp: new Date('1970-01-01T00:00:01.000Z'),
			stampText: '2024-06-30 23:59:59',
			day: new Date('9999-12-31T00:00:00.000Z'),
			dayText: '0001-01-01',
			clock: '12:34:56',
		},
	];
	const nulls = {
		at: null,
		atText: null,
		stamp: null,
		stampText: null,
		day: null,
		dayText: null,
		clock: null,
		ats: null,
	};

	beforeAll(() => createTable(table, columns), DDL_TIMEOUT);

	for (const [base, binding] of [
		[10, 'prepared'],
		[20, 'literal'],
	] as const) {
		for (const [source, label] of [
			[() => client, 'client'],
			[() => pool, 'pool transaction'],
		] as const) {
			it(`writes, updates, filters and reads every mode exactly (${binding}, ${label})`, async () => {
				const offset = label === 'client' ? 0 : 5;
				const run = async (db: ReturnType<typeof drizzle>) => {
					for (const [i, values] of cases.entries()) {
						const id = base + offset + i;
						await db.insert(t).values({ id, ...values, ats: [values.at] });
						const [row] = await db.select().from(t).where(eq(t.id, id));
						expect(row).toEqual({ id, ...values, ats: [values.at] });
						const matched = await db
							.select({ id: t.id })
							.from(t)
							.where(
								and(
									// Only this test's rows; the other tests store the same values.
									gte(t.id, base + offset),
									lt(t.id, base + offset + 5),
									eq(t.at, values.at),
									eq(t.day, values.day),
									eq(t.stamp, values.stamp),
									eq(t.clock, values.clock),
								),
							);
						expect(matched).toEqual([{ id }]);
					}
					const id = base + offset;
					const next = cases[1]!;
					await db
						.update(t)
						.set({ ...next, ats: [next.at, next.at] })
						.where(eq(t.id, id));
					const [updated] = await db.select().from(t).where(eq(t.id, id));
					expect(updated).toEqual({ id, ...next, ats: [next.at, next.at] });
					await db.update(t).set(nulls).where(eq(t.id, id));
					const [cleared] = await db.select().from(t).where(eq(t.id, id));
					expect(cleared).toEqual({ id, ...nulls });
				};
				if (label === 'client') {
					await run(drizzle(source(), { binding }));
				} else {
					await drizzle(source(), { binding }).transaction(async (tx) => run(tx as never));
				}
			});
		}
	}

	it('compares a TIMESTAMP with a Date that has milliseconds; CUBRID stores whole seconds', async () => {
		const db = drizzle(client);
		await db.insert(t).values({ id: 90, stamp: new Date('2024-01-02T03:04:05.678Z') });

		const [row] = await db.select({ stamp: t.stamp }).from(t).where(eq(t.id, 90));
		expect(row?.stamp).toEqual(new Date('2024-01-02T03:04:05.000Z'));
		const later = await db
			.select({ id: t.id })
			.from(t)
			.where(and(eq(t.id, 90), gt(t.stamp, new Date('2024-01-02T03:04:04.999Z'))));
		expect(later).toEqual([{ id: 90 }]);
	});

	it('refuses a local-zone client unless the process zone is UTC', async () => {
		const local = createClient(config);
		try {
			const db = drizzle(local);
			const read = db.select().from(t);
			const offsets = [new Date(2024, 0, 1), new Date(2024, 6, 1)].map((d) => d.getTimezoneOffset());
			if (offsets.every((offset) => offset === 0)) {
				await expect(read).resolves.toBeDefined();
			} else {
				await expect(read).rejects.toThrow(/timezone: 'utc'/);
				await expect(db.transaction(async (tx) => tx.select({ at: t.at }).from(t))).rejects.toThrow(/TZ=UTC/);
			}
			// Statements that read no date column are unaffected.
			await expect(db.select({ id: t.id }).from(t)).resolves.toBeDefined();
		} finally {
			await local.close();
		}
	});
});

describe('the forms suggested in place of refused SQL run on CUBRID (#189)', () => {
	const table = name('alt');
	const t = cubridTable(table, { id: int('id').primaryKey(), v: varchar('v', { length: 20 }) });

	beforeAll(async () => {
		await createTable(table, 'id INT PRIMARY KEY, v VARCHAR(20)');
		await client.query(`INSERT INTO ${table} VALUES (1, 'a'), (2, 'B'), (3, 'c'), (4, 'D')`);
	}, DDL_TIMEOUT);

	for (const binding of ['prepared', 'literal'] as const) {
		it(`limit() with offset(), for('update'), delete limit() and like() on lower() (${binding})`, async () => {
			const db = drizzle(client, { binding });

			await expect(db.select({ id: t.id }).from(t).orderBy(t.id).limit(2).offset(1)).resolves.toEqual([
				{ id: 2 },
				{ id: 3 },
			]);
			await expect(
				db
					.select({ id: t.id })
					.from(t)
					.where(like(sql`lower(${t.v})`, 'b')),
			).resolves.toEqual([{ id: 2 }]);
			await expect(
				drizzle(pool, { binding }).transaction((tx) =>
					tx.select({ id: t.id }).from(t).where(eq(t.id, 1)).for('update'),
				),
			).resolves.toEqual([{ id: 1 }]);
		});
	}

	it('deletes with limit() and no orderBy()', async () => {
		const db = drizzle(client);
		const result = await db.delete(t).where(gte(t.id, 3)).limit(1);
		expect(result.affectedRows).toBe(1);
		expect((await ids(table)).length).toBe(3);
	});
});

describe('MONETARY columns read back as the declared string (#217)', () => {
	const table = name('money');
	const t = cubridTable(table, { id: int('id').primaryKey(), price: monetary('price') });

	beforeAll(() => createTable(table, 'id INT PRIMARY KEY, price MONETARY'), DDL_TIMEOUT);

	for (const [id, binding] of [
		[1, 'prepared'],
		[2, 'literal'],
	] as const) {
		it(`writes '12.34' and reads '12.34' (${binding})`, async () => {
			const db = drizzle(client, { binding });
			await db.insert(t).values({ id, price: '12.34' });
			await expect(db.select({ price: t.price }).from(t).where(eq(t.id, id))).resolves.toEqual([{ price: '12.34' }]);
			const [raw] = await client.query<{ price: number }>(`SELECT price FROM ${table} WHERE id = ${id}`);
			expect(raw?.price).toBe(12.34);
		});
	}
});

describe('drizzle-cubrid/native column types round-trip through their codecs (#157, #162)', () => {
	// No native query builder exists yet (#158), so the statements are written
	// here: each value is encoded with its column's mapToDriverValue, bound with
	// `?`, read back with rowMode 'array' and decoded with mapFromDriverValue.
	const table = name('native');
	const t = native.cubridTable(table, {
		id: native.integer().primaryKey().autoIncrement(),
		small: native.smallint(),
		whole: native.int('whole_col'),
		big: native.bigint({ mode: 'bigint' }),
		bigNum: native.bigint({ mode: 'number' }),
		exact: native.numeric({ precision: 38, scale: 10 }),
		exactNum: native.decimal({ precision: 10, scale: 2, mode: 'number' }),
		single: native.float(),
		dbl: native.double(),
		code: native.char({ length: 5 }),
		name: native.varchar({ length: 50 }),
		note: native.string(),
		active: native.boolean(),
		at: native.datetime(),
		atText: native.datetime({ mode: 'string' }),
		stamp: native.timestamp(),
		stampText: native.timestamp({ mode: 'string' }),
		day: native.date(),
		dayText: native.date({ mode: 'string' }),
		clock: native.time(),
		price: native.monetary(),
		tags: native.set({ element: native.varchar({ length: 20 }) }),
		counts: native.multiset({ element: native.bigint({ mode: 'bigint' }) }),
		flags: native.sequence({ element: native.boolean() }),
		times: native.sequence({ element: native.datetime() }),
		amounts: native.set({ element: native.numeric({ precision: 10, scale: 2 }) }),
	});
	type Row = Omit<typeof t.$inferSelect, 'id'>;
	const columns = native.getTableConfig(t).columns.filter((c) => c !== t.id);
	const keyOf = new Map(
		Object.entries(t)
			.filter(([, v]) => v instanceof native.CubridColumn)
			.map(([k, v]) => [v, k]),
	);

	const full: Row = {
		small: -32768,
		whole: 2147483647,
		big: 9223372036854775807n,
		bigNum: Number.MAX_SAFE_INTEGER,
		exact: '1234567890123456789012345678.0123456789',
		exactNum: 12.5,
		single: Math.fround(1.1),
		dbl: 1.1,
		code: 'ab   ',
		name: '한국어 텍스트',
		note: "it's a \\ backslash",
		active: true,
		at: new Date(Date.UTC(2024, 1, 29, 23, 59, 58, 123)),
		atText: '2024-02-29 23:59:58.123',
		stamp: new Date(Date.UTC(2038, 0, 19, 3, 14, 7)),
		stampText: '1970-01-01 00:00:01',
		day: new Date(Date.UTC(2000, 0, 1)),
		dayText: '9999-12-31',
		clock: '23:59:59',
		price: '12.34',
		tags: ['b', '가', null],
		counts: [-9223372036854775808n, 5n, 5n, null],
		flags: [true, false, null, true],
		times: [new Date(Date.UTC(2024, 0, 2, 3, 4, 5, 6)), null],
		amounts: ['12.50', '-0.01'],
	};
	// DATE 0001-01-01, CUBRID's first date (Date.UTC maps years 0-99 to 1900-1999).
	full.day?.setUTCFullYear(1);
	const empty = Object.fromEntries(columns.map((c) => [keyOf.get(c), null])) as Row;

	function insertStatement(row: Row): { sql: string; params: unknown[] } {
		const params: unknown[] = [];
		const values = columns.map((column) => {
			const value = row[keyOf.get(column) as keyof Row];
			if (value === null) {
				params.push(null);
				return '?';
			}
			const encoded = column.mapToDriverValue(value);
			if (column instanceof native.CubridCollection) {
				const elements = encoded as unknown[];
				params.push(...elements);
				return native.collectionLiteralSql(column, elements.length);
			}
			params.push(encoded);
			return '?';
		});
		const names = columns.map((c) => `"${c.name}"`).join(', ');
		return { sql: `INSERT INTO "${table}" (${names}) VALUES (${values.join(', ')})`, params };
	}

	async function readRows(): Promise<Row[]> {
		const names = columns.map((c) => `"${c.name}"`).join(', ');
		const rows = await client.query<unknown[]>(`SELECT ${names} FROM "${table}" ORDER BY "id"`, [], {
			rowMode: 'array',
		});
		return rows.map(
			(raw) =>
				Object.fromEntries(
					columns.map((column, i) => [keyOf.get(column), raw[i] === null ? null : column.mapFromDriverValue(raw[i])]),
				) as Row,
		);
	}

	const sorted = (values: unknown[] | null) => values && [...values].sort((a, b) => String(a).localeCompare(String(b)));

	beforeAll(async () => {
		await client.query(createTableSql(t));
		created.push(`"${table}"`);
	}, DDL_TIMEOUT);

	it('creates the table from the declared CUBRID types', async () => {
		const described = await client.getColumns(table);
		// CUBRID stores identifiers in lower case, quoted or not.
		expect(described.map((c) => c.name)).toEqual(['id', ...columns.map((c) => c.name.toLowerCase())]);
	});

	it('writes and reads every builder exactly, including NULLs, in a non-UTC process', async () => {
		expect(new Date(2024, 0, 1).getTimezoneOffset()).not.toBe(0);
		for (const row of [full, empty]) {
			const { sql: text, params } = insertStatement(row);
			await client.executePrepared(text, params as never[]);
		}
		const [first, second] = await readRows();
		expect(second).toEqual(empty);
		// SET and MULTISET have no defined order; SEQUENCE keeps it.
		expect({
			...first,
			tags: sorted(first?.tags ?? null),
			counts: sorted(first?.counts ?? null),
			amounts: sorted(first?.amounts ?? null),
		}).toEqual({
			...full,
			tags: sorted(full.tags),
			counts: sorted(full.counts),
			amounts: sorted(full.amounts),
		});
		expect(first?.big).toBe(9223372036854775807n);
		expect(first?.code).toBe('ab   ');
	});

	it('generates the AUTO_INCREMENT key', async () => {
		const rows = await client.query<{ id: number }>(`SELECT "id" FROM "${table}" ORDER BY "id"`);
		expect(rows.map((r) => r.id)).toEqual([1, 2]);
	});

	it('refuses values the codecs cannot represent exactly', async () => {
		const [raw] = await client.query<unknown[]>(
			'SELECT CAST(9007199254740993 AS BIGINT), CAST(2 AS SMALLINT) FROM db_root',
			[],
			{ rowMode: 'array' },
		);
		expect(raw?.[0]).toBe(9007199254740993n);
		expect(t.big.mapFromDriverValue(raw?.[0])).toBe(9007199254740993n);
		expect(() => t.bigNum.mapFromDriverValue(raw?.[0])).toThrow(RangeError);
		expect(() => t.active.mapFromDriverValue(raw?.[1])).toThrow(/0 or 1/);
	});

	it(
		'writes NUMERIC numbers below 1e-6 and from 1e21 as plain decimals that round-trip',
		async () => {
			const numbers = name('native_num');
			const n = native.cubridTable(numbers, {
				id: native.integer().primaryKey(),
				exact: native.numeric({ precision: 38, scale: 10 }),
				approx: native.numeric({ precision: 38, scale: 10, mode: 'number' }),
			});
			await client.query(createTableSql(n));
			created.push(`"${numbers}"`);
			const insert = `INSERT INTO "${numbers}" ("id", "exact", "approx") VALUES (?, ?, ?)`;
			await client.executePrepared(insert, [
				1,
				n.exact.mapToDriverValue(1e-7),
				n.approx.mapToDriverValue(1e21),
			] as never[]);
			await client.executePrepared(insert, [
				2,
				n.exact.mapToDriverValue(1e21),
				n.approx.mapToDriverValue(1e-7),
			] as never[]);
			const rows = await client.query<unknown[]>(`SELECT "exact", "approx" FROM "${numbers}" ORDER BY "id"`, [], {
				rowMode: 'array',
			});
			expect(
				rows.map(([exact, approx]) => [n.exact.mapFromDriverValue(exact), n.approx.mapFromDriverValue(approx)]),
			).toEqual([
				['0.0000001000', 1e21],
				['1000000000000000000000.0000000000', 1e-7],
			]);
		},
		DDL_TIMEOUT,
	);

	it('refuses a fractional INTEGER and out-of-range dates before anything is sent', async () => {
		const before = await client.query<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`);
		const year10000 = new Date(Date.UTC(2000, 0, 1));
		year10000.setUTCFullYear(10000);
		for (const bad of [
			{ ...full, whole: 1.5 },
			{ ...full, flags: null, small: 40000 },
			{ ...full, at: year10000 },
			{ ...full, stamp: new Date(Date.UTC(2038, 0, 19, 3, 14, 8)) },
		]) {
			expect(() => insertStatement(bad as Row)).toThrow(/INTEGER|SMALLINT|DATETIME|TIMESTAMP/);
		}
		expect(await client.query<{ n: number }>(`SELECT COUNT(*) AS n FROM "${table}"`)).toEqual(before);
		// The server itself would have rounded the fraction.
		const [rounded] = await client.queryPrepared<unknown[]>('SELECT CAST(? AS INTEGER) FROM db_root', [1.5], {
			rowMode: 'array',
		});
		expect(rounded).toEqual([2]);
	});

	it('accepts the TIMESTAMP range limits the codec allows', async () => {
		const [row] = await client.queryPrepared<unknown[]>(
			'SELECT CAST(? AS TIMESTAMP), CAST(? AS TIMESTAMP) FROM db_root',
			[
				t.stamp.mapToDriverValue(new Date(Date.UTC(1970, 0, 1, 0, 0, 1))),
				t.stamp.mapToDriverValue(new Date(Date.UTC(2038, 0, 19, 3, 14, 7))),
			],
			{ rowMode: 'array' },
		);
		expect(row?.map((v) => t.stamp.mapFromDriverValue(v))).toEqual([
			new Date(Date.UTC(1970, 0, 1, 0, 0, 1)),
			new Date(Date.UTC(2038, 0, 19, 3, 14, 7)),
		]);
		await expect(
			client.queryPrepared('SELECT CAST(? AS TIMESTAMP) FROM db_root', ['2038-01-19 03:14:08']),
		).rejects.toThrow();
	});

	it(
		'accepts composite primary keys and unique constraints',
		async () => {
			const pairs = name('native_pk');
			const p = native.cubridTable(
				pairs,
				{ a: native.integer().notNull(), b: native.varchar({ length: 5 }).notNull(), c: native.integer().unique() },
				(self) => [native.primaryKey({ columns: [self.a, self.b] }), native.unique().on(self.b, self.c)],
			);
			await client.query(createTableSql(p));
			created.push(`"${pairs}"`);
			await client.executePrepared(`INSERT INTO "${pairs}" ("a", "b", "c") VALUES (?, ?, ?)`, [1, 'x', 1]);
			await expect(
				client.executePrepared(`INSERT INTO "${pairs}" ("a", "b", "c") VALUES (?, ?, ?)`, [1, 'x', 2]),
			).rejects.toThrow();
			expect(await client.getPrimaryKey(pairs)).toMatchObject({ columns: ['a', 'b'] });
		},
		DDL_TIMEOUT,
	);
});

describe('drizzle-cubrid/native select and session (#158, #160)', () => {
	const big = 9007199254740993n; // 2^53 + 1
	const authors = native.cubridTable(name('nauthors'), {
		id: native.bigint({ mode: 'bigint' }).primaryKey(),
		name: native.varchar({ length: 30 }).notNull(),
		joined: native.datetime(),
	});
	const books = native.cubridTable(name('nbooks'), {
		id: native.integer().primaryKey(),
		authorId: native.bigint('author_id', { mode: 'bigint' }),
		name: native.varchar({ length: 30 }).notNull(),
		price: native.numeric({ precision: 38, scale: 10 }),
		day: native.date({ mode: 'string' }),
	});
	const weird = native.cubridTable(name('we"ird'), { 'co"l': native.integer().primaryKey() });
	const joined = new Date(Date.UTC(2024, 1, 29, 23, 59, 58, 123));

	let db: ReturnType<typeof native.drizzle<CubridClient>>;

	beforeAll(async () => {
		for (const table of [authors, books, weird]) {
			await client.query(createTableSql(table));
			created.push(`"${native.getTableConfig(table).name.replaceAll('"', '""')}"`);
		}
		const a = native.getTableConfig(authors).name;
		const b = native.getTableConfig(books).name;
		await client.executePrepared(`INSERT INTO "${a}" ("id", "name", "joined") VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)`, [
			1n,
			'Ann',
			'2024-02-29 23:59:58.123',
			big,
			'Bob',
			null,
			3n,
			'Cy',
			null,
		]);
		await client.executePrepared(
			`INSERT INTO "${b}" ("id", "author_id", "name", "price", "day") VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?), (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
			[
				10,
				1n,
				'A1',
				'1234567890123456789012345678.0123456789',
				'2024-01-02',
				11,
				1n,
				'A2',
				'0.5',
				null,
				12,
				big,
				'B1',
				'2.25',
				'9999-12-31',
				13,
				null,
				'Orphan',
				null,
				null,
			],
		);
		await client.executePrepared(
			`INSERT INTO "${native.getTableConfig(weird).name.replaceAll('"', '""')}" ("co""l") VALUES (?)`,
			[7],
		);
		db = native.drizzle(client);
	}, DDL_TIMEOUT);

	it('maps joins whose tables share column names by position, with NULLs for unmatched left joins', async () => {
		const rows = await db
			.select()
			.from(authors)
			.leftJoin(books, eq(authors.id, books.authorId))
			.orderBy(asc(authors.id), asc(books.id));
		expect(rows).toEqual([
			{
				[native.getTableConfig(authors).name]: { id: 1n, name: 'Ann', joined },
				[native.getTableConfig(books).name]: {
					id: 10,
					authorId: 1n,
					name: 'A1',
					price: '1234567890123456789012345678.0123456789',
					day: '2024-01-02',
				},
			},
			{
				[native.getTableConfig(authors).name]: { id: 1n, name: 'Ann', joined },
				[native.getTableConfig(books).name]: { id: 11, authorId: 1n, name: 'A2', price: '0.5000000000', day: null },
			},
			{
				[native.getTableConfig(authors).name]: { id: 3n, name: 'Cy', joined: null },
				[native.getTableConfig(books).name]: null,
			},
			{
				[native.getTableConfig(authors).name]: { id: big, name: 'Bob', joined: null },
				[native.getTableConfig(books).name]: {
					id: 12,
					authorId: big,
					name: 'B1',
					price: '2.2500000000',
					day: '9999-12-31',
				},
			},
		]);
	});

	it('runs inner, right and cross joins, partial and nested selections', async () => {
		const inner = await db
			.select({ a: authors.name, b: books.name })
			.from(authors)
			.innerJoin(books, eq(authors.id, books.authorId))
			.where(eq(authors.id, big));
		expect(inner).toEqual([{ a: 'Bob', b: 'B1' }]);
		const right = await db
			.select({ author: { id: authors.id, name: authors.name }, book: books.name })
			.from(authors)
			.rightJoin(books, eq(authors.id, books.authorId))
			.orderBy(books.id);
		expect(right.map((r) => [r.author?.name ?? null, r.book])).toEqual([
			['Ann', 'A1'],
			['Ann', 'A2'],
			['Bob', 'B1'],
			[null, 'Orphan'],
		]);
		expect(right[3]?.author).toBeNull();
		const cross = await db.select({ n: count() }).from(authors).crossJoin(books);
		expect(cross).toEqual([{ n: 12 }]);
	});

	it('groups, filters groups, counts, orders, limits and offsets', async () => {
		const rows = await db
			.select({ authorId: books.authorId, n: count(), total: sum(books.price) })
			.from(books)
			.where(gt(books.id, 0))
			.groupBy(books.authorId)
			.having(({ n }) => gt(n, 1))
			.orderBy(desc(books.authorId));
		expect(rows).toEqual([{ authorId: 1n, n: 2, total: '1234567890123456789012345678.5123456789' }]);
		const page = await db.select({ id: books.id }).from(books).orderBy(books.id).limit(2).offset(1);
		expect(page).toEqual([{ id: 11 }, { id: 12 }]);
		const distinct = await db
			.selectDistinct({ a: books.authorId })
			.from(books)
			.where(gt(books.id, 10))
			.orderBy(books.authorId);
		expect(distinct.map((r) => r.a)).toEqual([null, 1n, big]);
	});

	it('selects from and joins a subquery', async () => {
		const counts = db
			.select({ authorId: books.authorId, n: sql<number>`count(*)`.mapWith(Number).as('n') })
			.from(books)
			.groupBy(books.authorId)
			.as('counts');
		expect(await db.select().from(counts).where(gt(counts.n, 1))).toEqual([{ authorId: 1n, n: 2 }]);
		const rows = await db
			.select({ name: authors.name, n: counts.n })
			.from(authors)
			.leftJoin(counts, eq(authors.id, counts.authorId))
			.orderBy(authors.id);
		expect(rows).toEqual([
			{ name: 'Ann', n: 2 },
			{ name: 'Cy', n: null },
			{ name: 'Bob', n: 1 },
		]);
	});

	it('runs prepared queries with placeholders, and literal binding', async () => {
		const byId = db
			.select({ name: authors.name })
			.from(authors)
			.where(eq(authors.id, sql.placeholder('id')))
			.limit(sql.placeholder('n'))
			.prepare();
		expect(await byId.execute({ id: big, n: 1 })).toEqual([{ name: 'Bob' }]);
		expect(await byId.execute({ id: 1n, n: 1 })).toEqual([{ name: 'Ann' }]);
		const literal = native.drizzle(client, { binding: 'literal' });
		expect(await literal.select({ id: authors.id }).from(authors).where(eq(authors.name, 'Bob'))).toEqual([
			{ id: big },
		]);
		expect(await literal.execute(sql`select ${"it's"} as v from db_root`)).toEqual([{ v: "it's" }]);
		expect(await literal.select({ n: books.name }).from(books).where(eq(books.price, '0.5'))).toEqual([{ n: 'A2' }]);
	});

	it('reads date and time columns from a UTC client and refuses a local-zone one', async () => {
		expect(await db.select({ joined: authors.joined }).from(authors).where(eq(authors.id, 1n))).toEqual([{ joined }]);
		expect(await db.select({ joined: authors.joined }).from(authors).where(eq(authors.joined, joined))).toEqual([
			{ joined },
		]);
		const local = createClient(config);
		try {
			const localDb = native.drizzle(local);
			await expect(localDb.select({ joined: authors.joined }).from(authors)).rejects.toThrow(/UTC wall clock/);
			await expect(localDb.select({ day: books.day }).from(books)).rejects.toThrow(/UTC wall clock/);
			expect(await localDb.select({ id: authors.id }).from(authors).where(eq(authors.id, 3n))).toEqual([{ id: 3n }]);
		} finally {
			await local.close();
		}
	});

	it('locks rows with for update inside a cubrid-client transaction', async () => {
		const name = await client.transaction(async (tx) => {
			const txDb = native.drizzle(tx);
			const rows = await txDb
				.select({ id: authors.id, name: authors.name })
				.from(authors)
				.where(eq(authors.id, big))
				.for('update');
			return rows[0]?.name;
		});
		expect(name).toBe('Bob');
		expect(() => db.select({ n: count() }).from(books).groupBy(books.authorId).for('update').toSQL()).toThrow(/-494/);
		await expect(
			client.queryPrepared(
				`SELECT COUNT(*) FROM "${native.getTableConfig(books).name}" GROUP BY "author_id" FOR UPDATE`,
			),
		).rejects.toThrow();
	});

	it('nulls unmatched left-joined subqueries and objects mixing columns with sql (review items 1, 2)', async () => {
		const sq2 = db
			.select({ uid: authors.id, label: sql<string>`upper(${authors.name})`.as('name') })
			.from(authors)
			.as('sq2');
		const rows = await db
			.select()
			.from(authors)
			.leftJoin(sq2, eq(authors.id, sql`${sq2.uid} + 100`))
			.where(eq(authors.id, 1n));
		expect(rows).toEqual([{ [native.getTableConfig(authors).name]: { id: 1n, name: 'Ann', joined }, sq2: null }]);
		const mixed = await db
			.select({ a: authors.name, book: { name: books.name, one: sql<number>`1`.mapWith(Number) } })
			.from(authors)
			.leftJoin(books, eq(authors.id, books.authorId))
			.where(eq(authors.id, 3n));
		expect(mixed).toEqual([{ a: 'Cy', book: null }]);
	});

	it('qualifies subquery sql fields in conditions next to a same-named column (review item 3)', async () => {
		const sq2 = db
			.select({ uid: authors.id, label: sql<string>`upper(${authors.name})`.as('name') })
			.from(authors)
			.as('sq2');
		const rows = await db
			.select({ b: books.name, l: sq2.label })
			.from(books)
			.innerJoin(sq2, eq(books.authorId, sq2.uid))
			.where(eq(sq2.label, 'ANN'))
			.orderBy(books.id, sq2.label);
		expect(rows).toEqual([
			{ b: 'A1', l: 'ANN' },
			{ b: 'A2', l: 'ANN' },
		]);
	});

	it('selects from a subquery over a join whose tables share column names (review item 4)', async () => {
		const s3 = db.select().from(authors).innerJoin(books, eq(authors.id, books.authorId)).as('s3');
		const rows = await db
			.select()
			.from(s3)
			.where(eq(s3[native.getTableConfig(books).name as 'x'].id, 12));
		expect(rows).toEqual([
			{
				[native.getTableConfig(authors).name]: { id: big, name: 'Bob', joined: null },
				[native.getTableConfig(books).name]: {
					id: 12,
					authorId: big,
					name: 'B1',
					price: '2.2500000000',
					day: '9999-12-31',
				},
			},
		]);
		const s2 = db
			.select({ a: authors.id, b: books.id, an: authors.name, bn: books.name })
			.from(authors)
			.innerJoin(books, eq(authors.id, books.authorId))
			.as('s2');
		expect(await db.select().from(s2).orderBy(s2.b)).toEqual([
			{ a: 1n, b: 10, an: 'Ann', bn: 'A1' },
			{ a: 1n, b: 11, an: 'Ann', bn: 'A2' },
			{ a: big, b: 12, an: 'Bob', bn: 'B1' },
		]);
	});

	it("runs a subquery's own having and order by on an aliased sql field (key different from and equal to the alias)", async () => {
		const cnt = sql<number>`count(*)`.mapWith(Number).as('cnt');
		const keyed = db
			.select({ a: books.authorId, n: cnt })
			.from(books)
			.groupBy(books.authorId)
			.having(gt(cnt, 0))
			.orderBy(desc(cnt))
			.as('keyed');
		expect(await db.select().from(keyed).where(gt(keyed.n, 1))).toEqual([{ a: 1n, n: 2 }]);
		const n = sql<number>`count(*)`.mapWith(Number).as('n');
		const same = db.select({ a: books.authorId, n }).from(books).groupBy(books.authorId).having(gt(n, 1)).as('same');
		expect(await db.select().from(same)).toEqual([{ a: 1n, n: 2 }]);
	});

	it('quotes identifiers with embedded double quotes', async () => {
		expect(await db.select().from(weird)).toEqual([{ 'co"l': 7 }]);
	});

	it('runs raw statements with db.execute()', async () => {
		const rows = await db.execute<{ n: number }>(sql`select count(*) as n from ${authors} where ${authors.id} > ${1n}`);
		expect(rows).toEqual([{ n: 2n }]);
	});

	it('passes driver errors through with their code', async () => {
		const error = await db.execute(sql`select * from ${sql.identifier(name('missing'))}`).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(Error);
		expect(typeof (error as { code?: unknown }).code).toBe('number');
	});
});

describe('drizzle-cubrid/native set operations and scalar subqueries (#158)', () => {
	const left = native.cubridTable(name('nsetl'), {
		id: native.integer().primaryKey(),
		v: native.integer(),
		s: native.varchar({ length: 10 }),
		at: native.datetime(),
		day: native.date(),
	});
	const employees = native.cubridTable(name('nsetemp'), {
		id: native.integer().primaryKey(),
		boss: native.integer(),
	});
	const right = native.cubridTable(name('nsetr'), {
		id: native.integer().primaryKey(),
		v: native.integer(),
		s: native.varchar({ length: 10 }),
		n: native.numeric({ precision: 10, scale: 2 }),
	});
	const at = new Date(Date.UTC(2024, 1, 29, 23, 59, 58, 123));
	let db: ReturnType<typeof native.drizzle<CubridClient>>;
	const codeOf = (error: unknown) => (error as { code?: unknown }).code;
	const lv = () => db.select({ v: left.v }).from(left);
	const rv = () => db.select({ v: right.v }).from(right);
	const values = (rows: { v: number | null }[]) => rows.map((row) => row.v);

	beforeAll(async () => {
		db = native.drizzle(client);
		for (const table of [left, right, employees]) {
			await client.query(createTableSql(table));
			created.push(`"${native.getTableConfig(table).name}"`);
		}
		// 1 is the boss of 2 and 3, 2 of 4.
		await db.insert(employees).values([
			{ id: 1, boss: null },
			{ id: 2, boss: 1 },
			{ id: 3, boss: 1 },
			{ id: 4, boss: 2 },
		]);
		// left.v holds 1, 1, 2, 3, 3; right.v holds 1, 3, 4, 3.
		await db.insert(left).values([
			{ id: 1, v: 1, s: 'a', at, day: at },
			{ id: 2, v: 1, s: 'b' },
			{ id: 3, v: 2, s: 'c' },
			{ id: 4, v: 3, s: 'd' },
			{ id: 5, v: 3, s: 'e' },
		]);
		await db.insert(right).values([
			{ id: 1, v: 1, s: 'x', n: '1.50' },
			{ id: 2, v: 3, s: 'y', n: '2.50' },
			{ id: 3, v: 4, s: 'z' },
			{ id: 4, v: 3, s: 'w' },
		]);
	}, DDL_TIMEOUT);

	it('runs every set operator with its set or bag semantics', async () => {
		expect(values(await lv().union(rv()).orderBy(left.v))).toEqual([1, 2, 3, 4]);
		expect(values(await lv().unionAll(rv()).orderBy(left.v))).toEqual([1, 1, 1, 2, 3, 3, 3, 3, 4]);
		expect(values(await lv().intersect(rv()).orderBy(left.v))).toEqual([1, 3]);
		expect(values(await lv().intersectAll(rv()).orderBy(left.v))).toEqual([1, 3, 3]);
		expect(values(await lv().except(rv()).orderBy(left.v))).toEqual([2]);
		expect(values(await lv().exceptAll(rv()).orderBy(left.v))).toEqual([1, 2]);
		expect(values(await native.unionAll(lv(), rv(), lv()).orderBy(desc(left.v)).limit(2))).toEqual([4, 3]);
	});

	it('evaluates chained operators left to right, and a set operation as an operand', async () => {
		expect(values(await lv().union(rv()).intersect(rv()).orderBy(left.v))).toEqual([1, 3, 4]);
		expect(values(await lv().union(rv().intersect(lv())).orderBy(left.v))).toEqual([1, 2, 3]);
		// Raw SQL without parentheses gives the same: CUBRID gives the operators one precedence.
		const l = native.getTableConfig(left).name;
		const r = native.getTableConfig(right).name;
		const raw = await client.query<{ v: number }>(
			`select v from "${l}" union select v from "${r}" intersect select v from "${r}" order by 1`,
		);
		expect(raw.map((row) => row.v)).toEqual([1, 3, 4]);
	});

	it('applies operand and result order by, limit and offset, with placeholders across operands', async () => {
		const prepared = db
			.select({ v: left.v, s: left.s })
			.from(left)
			.where(gt(left.v, sql.placeholder('min')))
			.orderBy(desc(left.s))
			.limit(sql.placeholder('n'))
			.unionAll(
				db
					.select({ v: right.v, s: right.s })
					.from(right)
					.where(eq(right.v, sql.placeholder('eq'))),
			)
			.orderBy(({ s }) => desc(s))
			.limit(sql.placeholder('total'))
			.offset(sql.placeholder('skip'))
			.prepare();
		// left: v > 1 ordered by s desc, first 2 → e, d; right: v = 3 → y, w; all by s desc → y, w, e, d; skip 1, take 2.
		expect(await prepared.execute({ min: 1, n: 2, eq: 3, total: 2, skip: 1 })).toEqual([
			{ v: 3, s: 'w' },
			{ v: 3, s: 'e' },
		]);
		const ordered = lv().union(rv()).orderBy(desc(left.v)).limit(2);
		expect(values(await ordered.unionAll(lv().where(eq(left.v, 2))).orderBy(left.v))).toEqual([2, 3, 4]);
	});

	it('maps the result by position with the first select codecs, and reads it as a subquery', async () => {
		const rows = await db
			.select({ id: left.id, at: left.at })
			.from(left)
			.where(eq(left.id, 1))
			.union(
				db
					.select({ id: right.id, at: sql<Date | null>`null`.mapWith(left.at) })
					.from(right)
					.where(eq(right.id, 2)),
			)
			.orderBy(left.id);
		expect(rows).toEqual([
			{ id: 1, at },
			{ id: 2, at: null },
		]);
		const sq = lv().union(rv()).as('sq');
		expect(values(await db.select().from(sq).where(gt(sq.v, 2)).orderBy(sq.v))).toEqual([3, 4]);
		const ids = await db
			.select({ id: left.id })
			.from(left)
			.where(inArray(left.v, rv().except(lv().where(eq(left.v, 1)))))
			.orderBy(left.id);
		expect(ids).toEqual([{ id: 4 }, { id: 5 }]);
	});

	it('passes server type errors through and refuses a widened value the first codec cannot read', async () => {
		const mismatch = await db
			.select({ v: left.v })
			.from(left)
			.union(db.select({ v: sql<number>`${right.s}` }).from(right))
			.catch((e: unknown) => e);
		expect(codeOf(mismatch)).toBe(-181);
		// INTEGER ∪ NUMERIC is NUMERIC on the server; the INTEGER codec refuses '1.50' instead of rounding it.
		await expect(lv().union(db.select({ v: sql<number>`${right.n}` }).from(right))).rejects.toThrow(
			/INTEGER value from the driver must be an integer/,
		);
	});

	it('refuses DATE with DATETIME before sending; the server would return the DATETIME the DATE codec truncates', async () => {
		const logged: string[] = [];
		const watched = native.drizzle(client, { logger: { logQuery: (query) => logged.push(query) } });
		const day = () => watched.select({ x: left.day }).from(left).where(eq(left.id, 1));
		const instant = () => watched.select({ x: left.at }).from(left).where(eq(left.id, 1));
		expect(() => day().unionAll(instant())).toThrow(/field x is DATE in the first select but DATETIME in another/);
		expect(() => instant().union(day())).toThrow(/DATETIME in the first select but DATE/);
		expect(logged).toEqual([]);
		// The server's result column is DATETIME: the full instant, which a DATE codec would cut to midnight.
		const l = native.getTableConfig(left).name;
		const [raw] = await client.query<unknown[]>(
			`select "day" from "${l}" where "id" = 1 union all select "at" from "${l}" where "id" = 1 order by 1 desc`,
			[],
			{ rowMode: 'array' },
		);
		expect(raw).toEqual([at]);
		// Cast to the first select's type and mapped with its column, it runs with DATE values throughout.
		const rows = await day().unionAll(
			watched
				.select({ x: sql`cast(${left.at} as date)`.mapWith(left.day) })
				.from(left)
				.where(eq(left.id, 1)),
		);
		expect(rows).toEqual([{ x: new Date(Date.UTC(2024, 1, 29)) }, { x: new Date(Date.UTC(2024, 1, 29)) }]);
	});

	it('refuses an orderBy() expression on a set operation, which the server rejects', async () => {
		expect(() =>
			db
				.select({ v: left.v, s: left.s })
				.from(left)
				.union(db.select({ v: right.v, s: right.s }).from(right))
				.orderBy(sql`length(${left.s})`)
				.toSQL(),
		).toThrow(/orderBy\(\) of a set operation takes only fields of its first select/);
		const l = native.getTableConfig(left).name;
		const r = native.getTableConfig(right).name;
		const error = await client
			.query(`(select v, s from "${l}") union (select v, s from "${r}") order by length(2)`)
			.catch((e: unknown) => e);
		expect(codeOf(error)).toBe(-494);
	});

	it('the forms refused before sending fail on the server', async () => {
		const l = native.getTableConfig(left).name;
		const r = native.getTableConfig(right).name;
		const failing = [
			[`(select v from "${l}") union (select v from "${r}") for update`, -493],
			[`(select v from "${l}" for update) union (select v from "${r}")`, -494],
			[`select v, s from "${l}" union select v from "${r}"`, -493],
			[`select "${l}".id, (select "${r}".v, "${r}".s from "${r}" where "${r}".id = "${l}".id) from "${l}"`, -493],
		] as const;
		for (const [statement, code] of failing) {
			expect(codeOf(await client.query(statement).catch((e: unknown) => e))).toBe(code);
		}
	});

	it('selects correlated scalar subqueries decoded by their field', async () => {
		const n = db
			.select({ n: count().as('n') })
			.from(right)
			.where(eq(right.v, left.v))
			.as('n');
		const first = db
			.select({ s: right.s })
			.from(right)
			.where(eq(right.v, left.v))
			.orderBy(right.s)
			.limit(1)
			.as('first');
		// Over the outer query's own table even without correlation, so it reads an alias of it.
		const every = aliasedTable(left, 'every');
		const latest = db
			.select({ at: max(every.at).mapWith(every.at).as('at') })
			.from(every)
			.as('latest');
		const rows = await db.select({ id: left.id, n, first, latest }).from(left).orderBy(left.id);
		expect(rows).toEqual([
			{ id: 1, n: 1, first: 'x', latest: at },
			{ id: 2, n: 1, first: 'x', latest: at },
			{ id: 3, n: 0, first: null, latest: at },
			{ id: 4, n: 2, first: 'w', latest: at },
			{ id: 5, n: 2, first: 'w', latest: at },
		]);
	});

	it('correlates a subquery over the same table through aliasedTable(), and refuses the shadowed form', async () => {
		const shadowed = db
			.select({ c: count().as('c') })
			.from(employees)
			.where(eq(employees.boss, employees.id))
			.as('reports');
		expect(() => db.select({ id: employees.id, reports: shadowed }).from(employees).toSQL()).toThrow(
			/reads .*, which the outer query reads too/,
		);
		const staff = aliasedTable(employees, 'staff');
		const reports = db
			.select({ c: count().as('c') })
			.from(staff)
			.where(eq(staff.boss, employees.id))
			.as('reports');
		const rows = await db
			.select({ id: employees.id, reports })
			.from(employees)
			.where(({ reports }) => gt(reports, 0))
			.orderBy(({ reports }) => desc(reports));
		expect(rows).toEqual([
			{ id: 1, reports: 2 },
			{ id: 2, reports: 1 },
		]);
		const all = await db.select({ id: employees.id, reports }).from(employees).orderBy(employees.id);
		expect(all.map((row) => row.reports)).toEqual([2, 1, 0, 0]);
		// An aliased table in a join.
		const bosses = await db
			.select({ id: employees.id, boss: staff.id })
			.from(employees)
			.innerJoin(staff, eq(employees.boss, staff.id))
			.orderBy(employees.id);
		expect(bosses).toEqual([
			{ id: 2, boss: 1 },
			{ id: 3, boss: 1 },
			{ id: 4, boss: 2 },
		]);
	});

	it('passes the server error through for a scalar subquery of several rows', async () => {
		const many = db.select({ s: right.s }).from(right).where(eq(right.v, left.v)).as('many');
		const error = await db
			.select({ id: left.id, many })
			.from(left)
			.catch((e: unknown) => e);
		expect(codeOf(error)).toBe(-459);
	});

	it('uses subqueries in where with exists(), inArray() and a comparison', async () => {
		const matched = await db
			.select({ id: left.id })
			.from(left)
			.where(exists(db.select({ one: sql`1` }).from(right).where(eq(right.v, left.v))))
			.orderBy(left.id);
		expect(matched).toEqual([{ id: 1 }, { id: 2 }, { id: 4 }, { id: 5 }]);
		const inRight = await db
			.select({ id: left.id })
			.from(left)
			.where(inArray(left.v, db.select({ v: right.v }).from(right)))
			.orderBy(left.id);
		expect(inRight).toEqual(matched);
		const lowest = await db
			.select({ id: left.id, top: sql<number>`${db.select({ m: max(right.v) }).from(right)}`.mapWith(Number) })
			.from(left)
			.where(eq(left.v, sql`${db.select({ m: sql`min(${right.v})` }).from(right)}`))
			.orderBy(left.id);
		expect(lowest).toEqual([
			{ id: 1, top: 4 },
			{ id: 2, top: 4 },
		]);
	});
});

describe('drizzle-cubrid/native insert, update and delete (#159)', () => {
	const big = 9007199254740993n; // 2^53 + 1
	let nextDoc = 0;
	const people = native.cubridTable(name('npeople'), {
		id: native.integer().primaryKey().autoIncrement(),
		name: native.varchar({ length: 30 }).notNull().unique(),
		score: native.integer().default(7),
		active: native.boolean(),
		at: native.datetime(),
	});
	const bigKeys = native.cubridTable(name('nbigkeys'), {
		id: native.bigint({ mode: 'bigint' }).primaryKey().autoIncrement(),
		note: native.varchar({ length: 30 }),
	});
	const docs = native.cubridTable(name('ndocs'), {
		id: native
			.varchar({ length: 36 })
			.primaryKey()
			.$defaultFn(() => `doc-${run}-${++nextDoc}`),
		title: native.varchar({ length: 30 }),
	});
	const archive = native.cubridTable(name('narchive'), {
		name: native.varchar({ length: 30 }),
		score: native.integer(),
		copied: native.integer().default(1),
	});
	const bags = native.cubridTable(name('nbags'), {
		id: native.integer().primaryKey(),
		tags: native.set({ element: native.varchar({ length: 10 }) }),
		counts: native.multiset({ element: native.bigint({ mode: 'bigint' }) }),
		days: native.sequence({ element: native.date({ mode: 'string' }) }),
	});
	const at = new Date(Date.UTC(2024, 1, 29, 23, 59, 58, 123));

	let db: ReturnType<typeof native.drizzle<CubridClient>>;

	const quoted = (table: native.CubridTable) => `"${native.getTableConfig(table).name}"`;
	const countRows = async (table: native.CubridTable) => {
		const [row] = await client.query<{ n: number | bigint }>(`SELECT COUNT(*) AS n FROM ${quoted(table)}`);
		return Number(row?.n);
	};

	beforeAll(async () => {
		for (const table of [people, bigKeys, docs, archive, bags]) {
			await client.query(createTableSql(table));
			created.push(quoted(table));
		}
		db = native.drizzle(client);
	}, DDL_TIMEOUT);

	it('inserts one and several rows, with NULL and DEFAULT, and reads them back', async () => {
		expect(await db.insert(people).values({ name: 'Ann', score: null, active: true, at })).toEqual({
			affectedRows: 1,
			lastInsertId: 1,
		});
		const many = await db.insert(people).values([{ name: 'Bob' }, { name: 'Cy', score: 3, active: false }]);
		expect(many.affectedRows).toBe(2);
		expect(await db.select().from(people).orderBy(people.id)).toEqual([
			{ id: 1, name: 'Ann', score: null, active: true, at },
			{ id: 2, name: 'Bob', score: 7, active: null, at: null },
			{ id: 3, name: 'Cy', score: 3, active: false, at: null },
		]);
	});

	it('reports AUTO_INCREMENT keys of one-row inserts, keeping a key above 2^53 exact', async () => {
		expect(await db.insert(people).values({ name: 'Dee' }).$returningId()).toEqual([{ id: 4 }]);
		await client.query(`ALTER TABLE ${quoted(bigKeys)} AUTO_INCREMENT = ${big}`);
		expect(await db.insert(bigKeys).values({ note: 'a' }).$returningId()).toEqual([{ id: big }]);
		expect(await db.insert(bigKeys).values({ note: 'b' })).toEqual({ affectedRows: 1, lastInsertId: big + 1n });
		expect(await db.select().from(bigKeys).orderBy(bigKeys.id)).toEqual([
			{ id: big, note: 'a' },
			{ id: big + 1n, note: 'b' },
		]);
	});

	it('refuses a multi-row $returningId() with an AUTO_INCREMENT key before sending', async () => {
		const before = await countRows(bigKeys);
		await expect(
			db
				.insert(bigKeys)
				.values([{ note: 'x' }, { note: 'y' }])
				.$returningId(),
		).rejects.toThrow(/only for an INSERT of one row/);
		expect(await countRows(bigKeys)).toBe(before);
	});

	it('reports $defaultFn keys of every row', async () => {
		const keys = await db
			.insert(docs)
			.values([{ title: 'a' }, { id: `given-${run}`, title: 'b' }, { title: 'c' }])
			.$returningId();
		expect(keys).toHaveLength(3);
		expect(keys[1]).toEqual({ id: `given-${run}` });
		const rows = await db.select({ id: docs.id, title: docs.title }).from(docs);
		expect(new Map(rows.map((r) => [r.id, r.title]))).toEqual(
			new Map([
				[keys[0]?.id, 'a'],
				[keys[1]?.id, 'b'],
				[keys[2]?.id, 'c'],
			]),
		);
	});

	it('passes a duplicate-key error through with its code', async () => {
		const error = await db
			.insert(people)
			.values({ name: 'Ann' })
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(Error);
		expect((error as { code?: unknown }).code).toBe(-670);
	});

	it('updates on a duplicate key, reporting affectedRows 2 for a changed row', async () => {
		const updated = await db
			.insert(people)
			.values({ name: 'Ann' })
			.onDuplicateKeyUpdate({ set: { score: sql`${people.id} + 100`, active: false } });
		expect(updated.affectedRows).toBe(2);
		const inserted = await db
			.insert(people)
			.values({ name: 'Eve' })
			.onDuplicateKeyUpdate({ set: { score: 0 } })
			.$returningId();
		expect(inserted).toHaveLength(1);
		expect(
			await db
				.insert(people)
				.values({ name: 'Eve' })
				.onDuplicateKeyUpdate({ set: { score: 1 } })
				.$returningId(),
		).toEqual([]);
		expect(
			await db.select({ score: people.score, active: people.active }).from(people).where(eq(people.name, 'Ann')),
		).toEqual([{ score: 101, active: false }]);
	});

	it('inserts from a native select', async () => {
		const result = await db
			.insert(archive)
			.select((qb) => qb.select({ name: people.name, score: people.score }).from(people).where(gt(people.id, 1)));
		expect(result.affectedRows).toBe(4);
		expect(await db.select().from(archive).orderBy(archive.name)).toEqual([
			{ name: 'Bob', score: 7, copied: 1 },
			{ name: 'Cy', score: 3, copied: 1 },
			{ name: 'Dee', score: 7, copied: 1 },
			{ name: 'Eve', score: 1, copied: 1 },
		]);
	});

	it('updates with where, and with orderBy and limit', async () => {
		expect(await db.update(people).set({ active: true }).where(gt(people.score, 5))).toEqual({ affectedRows: 3 });
		expect(await db.update(people).set({ score: 0 }).where(eq(people.name, 'nobody'))).toEqual({ affectedRows: 0 });
		expect(await db.update(people).set({ at }).orderBy(desc(people.id)).limit(2)).toEqual({ affectedRows: 2 });
		const rows = await db.select({ name: people.name, at: people.at }).from(people).orderBy(people.id);
		expect(rows.slice(-2)).toEqual([
			{ name: 'Dee', at },
			{ name: 'Eve', at },
		]);
		expect(rows[1]).toEqual({ name: 'Bob', at: null });
	});

	it('deletes with where and with limit', async () => {
		expect(await db.delete(archive).where(eq(archive.name, 'Bob'))).toEqual({ affectedRows: 1 });
		expect(await db.delete(archive).limit(2)).toEqual({ affectedRows: 2 });
		expect(await countRows(archive)).toBe(1);
		expect(await db.delete(archive)).toEqual({ affectedRows: 1 });
	});

	it('writes collections as typed literals, empty ones included, under both bindings', async () => {
		await db
			.insert(bags)
			.values([
				{ id: 1, tags: ['b', 'a', null], counts: [big, big, -1n], days: ['2024-01-02', null] },
				{ id: 2, tags: [], counts: [], days: [] },
				{ id: 3 },
			]);
		// SET and MULTISET have no defined order: compare them sorted.
		const unordered = (rows: { tags: unknown[] | null; counts: unknown[] | null }[]) =>
			rows.map((row) => ({
				...row,
				tags: row.tags && [...row.tags].sort(),
				counts: row.counts && [...row.counts].sort((a, b) => (a === b ? 0 : (a as bigint) < (b as bigint) ? -1 : 1)),
			}));
		expect(unordered(await db.select().from(bags).orderBy(bags.id))).toEqual([
			{ id: 1, tags: ['a', 'b', null], counts: [-1n, big, big], days: ['2024-01-02', null] },
			{ id: 2, tags: [], counts: [], days: [] },
			{ id: 3, tags: null, counts: null, days: null },
		]);
		await db
			.update(bags)
			.set({ tags: ['z'], days: [] })
			.where(eq(bags.id, 1));
		await native
			.drizzle(client, { binding: 'literal' })
			.insert(bags)
			.values({ id: 4, tags: ["it's"], counts: [big] })
			.onDuplicateKeyUpdate({ set: { tags: [] } });
		await db
			.insert(bags)
			.values({ id: 3 })
			.onDuplicateKeyUpdate({ set: { counts: [5n] } });
		expect(unordered(await db.select().from(bags).orderBy(bags.id))).toEqual([
			{ id: 1, tags: ['z'], counts: [-1n, big, big], days: [] },
			{ id: 2, tags: [], counts: [], days: [] },
			{ id: 3, tags: null, counts: [5n], days: null },
			{ id: 4, tags: ["it's"], counts: [big], days: null },
		]);
	});

	it(
		'reports $returningId() keys of an upsert only when it inserted (review item 1)',
		async () => {
			let n = 0;
			const accounts = native.cubridTable(name('naccounts'), {
				id: native
					.varchar({ length: 36 })
					.primaryKey()
					.$defaultFn(() => `gen-${++n}`),
				email: native.varchar({ length: 30 }).notNull().unique(),
				n: native.integer(),
			});
			await client.query(createTableSql(accounts));
			created.push(quoted(accounts));
			expect(await db.insert(accounts).values({ email: 'e' }).$returningId()).toEqual([{ id: 'gen-1' }]);
			const upsert = (value: number) =>
				db
					.insert(accounts)
					.values({ email: 'e', n: value })
					.onDuplicateKeyUpdate({ set: { n: value } })
					.$returningId();
			expect(await upsert(2)).toEqual([]);
			// Unchanged by the update: CUBRID still reports affectedRows 2.
			expect(await upsert(2)).toEqual([]);
			expect(
				await db
					.insert(accounts)
					.values({ email: 'f' })
					.onDuplicateKeyUpdate({ set: { n: 0 } })
					.$returningId(),
			).toEqual([{ id: 'gen-4' }]);
			await expect(
				db
					.insert(accounts)
					.values([{ email: 'e' }, { email: 'g' }])
					.onDuplicateKeyUpdate({ set: { n: 9 } })
					.$returningId(),
			).rejects.toThrow(/needs an INSERT of one row/);
			expect(
				await db
					.select({ id: accounts.id, email: accounts.email, n: accounts.n })
					.from(accounts)
					.orderBy(accounts.email),
			).toEqual([
				{ id: 'gen-1', email: 'e', n: 2 },
				{ id: 'gen-4', email: 'f', n: null },
			]);
			// An explicit AUTO_INCREMENT key that conflicts on another UNIQUE column.
			expect(
				await db
					.insert(people)
					.values({ id: 999, name: 'Ann' })
					.onDuplicateKeyUpdate({ set: { score: 5 } })
					.$returningId(),
			).toEqual([]);
			expect(await db.select({ id: people.id }).from(people).where(eq(people.id, 999))).toEqual([]);
		},
		DDL_TIMEOUT,
	);

	it(
		'reports AUTO_INCREMENT keys of inserts with a collection literal, a sql function or NULL (review item 2)',
		async () => {
			const tagged = native.cubridTable(name('ntagged'), {
				id: native.bigint({ mode: 'bigint' }).primaryKey().autoIncrement(),
				label: native.varchar({ length: 30 }),
				tags: native.set({ element: native.integer() }),
			});
			await client.query(createTableSql(tagged));
			created.push(quoted(tagged));
			await client.query(`ALTER TABLE ${quoted(tagged)} AUTO_INCREMENT = ${big}`);
			expect(
				await db
					.insert(tagged)
					.values({ tags: [1, 2] })
					.$returningId(),
			).toEqual([{ id: big }]);
			expect(
				await db
					.insert(tagged)
					.values({ label: sql`upper(${'x'})` })
					.$returningId(),
			).toEqual([{ id: big + 1n }]);
			expect(await db.insert(tagged).values({ id: null, tags: [] }).$returningId()).toEqual([{ id: big + 2n }]);
			expect(
				await native
					.drizzle(client, { binding: 'literal' })
					.insert(tagged)
					.values({ label: sql`lower(${'Y'})`, tags: [3] })
					.$returningId(),
			).toEqual([{ id: big + 3n }]);
			expect(await db.insert(tagged).values({ id: 5 }).$returningId()).toEqual([{ id: 5n }]);
			expect(await db.select({ id: tagged.id, label: tagged.label }).from(tagged).orderBy(tagged.id)).toEqual([
				{ id: 5n, label: null },
				{ id: big, label: null },
				{ id: big + 1n, label: 'X' },
				{ id: big + 2n, label: null },
				{ id: big + 3n, label: 'y' },
			]);
			// $returningId() asks for generated keys, which CUBRID 11.4 refuses on a
			// table with an INSERT trigger (-983) before inserting anything.
			const log = name('ntaglog');
			await createTable(log, 'n INTEGER');
			const trigger = name('ntagtrg');
			await client.query(
				`CREATE TRIGGER ${trigger} AFTER INSERT ON ${quoted(tagged)} EXECUTE INSERT INTO ${log} VALUES (1)`,
			);
			try {
				const before = await countRows(tagged);
				for (const values of [{ label: 'plain' }, { tags: [1] }]) {
					const error = await db
						.insert(tagged)
						.values(values)
						.$returningId()
						.catch((e: unknown) => e);
					expect((error as { code?: unknown }).code).toBe(-983);
				}
				expect(await countRows(tagged)).toBe(before);
				await client.transaction(async (tx) => {
					const error = await native
						.drizzle(tx)
						.insert(tagged)
						.values({ label: 'tx' })
						.$returningId()
						.catch((e: unknown) => e);
					expect((error as { code?: unknown }).code).toBe(-983);
					const [row] = await tx.query<{ n: number | bigint }>(`SELECT COUNT(*) AS n FROM ${quoted(tagged)}`);
					expect(Number(row?.n)).toBe(before);
				});
				expect(await countRows(tagged)).toBe(before);
				// Without $returningId() the insert runs, and the trigger fires.
				expect(await db.insert(tagged).values({ label: 'no ids' })).toMatchObject({ affectedRows: 1 });
				expect(await countRows(tagged)).toBe(before + 1);
				const [logged] = await client.query<{ n: number | bigint }>(`SELECT COUNT(*) AS n FROM ${log}`);
				expect(Number(logged?.n)).toBe(1);
			} finally {
				await client.query(`DROP TRIGGER ${trigger}`);
			}
		},
		DDL_TIMEOUT,
	);

	it(
		'reports a key equal to the last one the connection saw (two new tables)',
		async () => {
			const first = native.cubridTable(name('nfirst'), {
				id: native.integer().primaryKey().autoIncrement(),
				v: native.integer(),
			});
			const second = native.cubridTable(name('nsecond'), {
				id: native.integer().primaryKey().autoIncrement(),
				v: native.integer(),
			});
			for (const table of [first, second]) {
				await client.query(createTableSql(table));
				created.push(quoted(table));
			}
			expect(await db.insert(first).values({ v: 1 }).$returningId()).toEqual([{ id: 1 }]);
			expect(await db.insert(second).values({ v: 2 }).$returningId()).toEqual([{ id: 1 }]);
			const literal = native.drizzle(client, { binding: 'literal' });
			expect(await literal.insert(first).values({ v: 3 }).$returningId()).toEqual([{ id: 2 }]);
			expect(await literal.insert(second).values({ v: 4 }).$returningId()).toEqual([{ id: 2 }]);
			expect(await db.select().from(second).orderBy(second.id)).toEqual([
				{ id: 1, v: 2 },
				{ id: 2, v: 4 },
			]);
		},
		DDL_TIMEOUT,
	);

	it('rolls back writes made inside client.transaction()', async () => {
		const before = await countRows(people);
		const failure = new Error('roll back');
		await expect(
			client.transaction(async (tx) => {
				const txDb = native.drizzle(tx);
				expect(await txDb.insert(people).values({ name: 'Tx' })).toMatchObject({ affectedRows: 1 });
				expect(await txDb.update(people).set({ score: 9 }).where(eq(people.name, 'Tx'))).toEqual({ affectedRows: 1 });
				expect(await txDb.delete(people).where(eq(people.name, 'Bob'))).toEqual({ affectedRows: 1 });
				throw failure;
			}),
		).rejects.toMatchObject({ cause: failure });
		expect(await countRows(people)).toBe(before);
		expect(await db.select({ name: people.name }).from(people).where(eq(people.name, 'Bob'))).toEqual([
			{ name: 'Bob' },
		]);
	});
});

describe('drizzle-cubrid/native transactions (#161)', () => {
	const items = native.cubridTable(name('ntx'), { id: native.integer().primaryKey() });
	const events = native.cubridTable(name('ntxev'), {
		id: native.integer().primaryKey().autoIncrement(),
		label: native.varchar({ length: 30 }).notNull(),
		at: native.datetime(),
	});
	const table = () => `"${native.getTableConfig(items).name}"`;
	const itemIds = async () =>
		(await client.query<{ id: number }>(`SELECT id FROM ${table()} ORDER BY id`)).map((row) => row.id);
	const gate = () => {
		let open!: () => void;
		const opened = new Promise<void>((resolve) => {
			open = resolve;
		});
		return { open, opened };
	};

	it('applies isolation with CommonJS driver clients and the ESM adapter', async () => {
		const cjs = createRequire(import.meta.url)('cubrid-client') as Pick<
			typeof import('cubrid-client'),
			'createClient' | 'createPool'
		>;
		const cjsClient = cjs.createClient(config);
		const cjsPool = cjs.createPool({ ...config, min: 0 });
		try {
			expect(cjsClient.transaction).not.toBe(client.transaction);
			for (const source of [cjsClient, cjsPool]) {
				const rows = await native.drizzle(source).transaction((tx) => tx.execute(sql`SELECT 42 AS id FROM db_root`), {
					isolationLevel: 'repeatable read',
				});
				expect(rows).toEqual([{ id: 42 }]);
			}
		} finally {
			await Promise.all([cjsClient.close(), cjsPool.close()]);
		}
	});

	beforeAll(async () => {
		for (const t of [items, events]) {
			await client.query(createTableSql(t));
			created.push(`"${native.getTableConfig(t).name}"`);
		}
	}, DDL_TIMEOUT);

	for (const [label, source] of [
		['client', () => client],
		['pool', () => pool],
	] as const) {
		it(`commits and returns the callback's value, visible afterwards (${label})`, async () => {
			await client.query(`DELETE FROM ${table()}`);
			const db = native.drizzle(source());
			const value = await db.transaction(async (tx) => {
				await tx.insert(items).values([{ id: 1 }, { id: 2 }]);
				await tx.update(items).set({ id: 3 }).where(eq(items.id, 2));
				return tx.select({ id: items.id }).from(items).orderBy(items.id);
			});
			expect(value).toEqual([{ id: 1 }, { id: 3 }]);
			expect(await itemIds()).toEqual([1, 3]);
		});

		it(`rolls back everything when the callback throws, rejecting with its error (${label})`, async () => {
			await client.query(`DELETE FROM ${table()}`);
			await client.query(`INSERT INTO ${table()} VALUES (50)`);
			const db = native.drizzle(source());
			const failure = new Error('roll back');
			const error = await db
				.transaction(async (tx) => {
					await tx.insert(items).values({ id: 1 });
					await tx.delete(items).where(eq(items.id, 50));
					throw failure;
				})
				.catch((e: unknown) => e);
			expect(error).toBe(failure);
			expect((error as { transactionError?: unknown }).transactionError).toBeInstanceOf(Error);
			expect(await itemIds()).toEqual([50]);
		});
	}

	it('rejects with the driver error of a failed statement, unchanged, and rolls back', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(client);
		let statementError: unknown;
		const error = await db
			.transaction(async (tx) => {
				await tx.insert(items).values({ id: 1 });
				await tx
					.insert(items)
					.values({ id: 1 })
					.catch((e: unknown) => {
						statementError = e;
						throw e;
					});
			})
			.catch((e: unknown) => e);
		// cubrid-client reports a statement of a transaction client as its
		// TransactionError, with the server's kind; it reaches the caller as is.
		expect(error).toBe(statementError);
		expect(error).toMatchObject({ name: 'TransactionError', kind: 'unique-violation' });
		expect(await itemIds()).toEqual([]);
	});

	it('rolls back a failed nested transaction to its quoted savepoint and keeps the outer work', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(client);
		const statements: string[] = [];
		const logged = native.drizzle(client, { logger: { logQuery: (q) => statements.push(q) } });
		await logged.transaction(async (tx) => {
			await tx.insert(items).values({ id: 1 });
			const inner = await tx
				.transaction(async (one) => {
					await one.insert(items).values({ id: 2 });
					await one
						.transaction(async (two) => {
							await two.insert(items).values({ id: 3 });
							throw new Error('level 2');
						})
						.catch(() => undefined);
					await one.insert(items).values({ id: 4 });
					return 'level 1';
				})
				.catch(() => 'failed');
			expect(inner).toBe('level 1');
			await tx
				.transaction(async (again) => {
					await again.insert(items).values({ id: 5 });
					throw new Error('sibling');
				})
				.catch(() => undefined);
			// Reading inside the transaction sees its own uncommitted work.
			expect(await tx.select({ id: items.id }).from(items).orderBy(items.id)).toEqual([
				{ id: 1 },
				{ id: 2 },
				{ id: 4 },
			]);
		});
		expect(await itemIds()).toEqual([1, 2, 4]);
		expect(statements.filter((s) => s.includes('savepoint'))).toEqual([
			'savepoint "sp1"',
			'savepoint "sp2"',
			'rollback to savepoint "sp2"',
			'savepoint "sp1"',
			'rollback to savepoint "sp1"',
		]);
		// An uncaught nested failure rolls back the whole transaction.
		await expect(
			db.transaction(async (tx) => {
				await tx.insert(items).values({ id: 9 });
				await tx.transaction(async () => {
					throw new Error('uncaught');
				});
			}),
		).rejects.toThrow('uncaught');
		expect(await itemIds()).toEqual([1, 2, 4]);
	});

	it('tx.rollback() rejects with CubridTransactionRollbackError and commits nothing', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(client);
		const error = await db
			.transaction(async (tx) => {
				await tx.insert(items).values({ id: 7 });
				tx.rollback();
			})
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(native.CubridTransactionRollbackError);
		expect(error).toBeInstanceOf(TransactionRollbackError);
		expect(await itemIds()).toEqual([]);

		// In a nested transaction it undoes only the savepoint's work.
		await db.transaction(async (tx) => {
			await tx.insert(items).values({ id: 1 });
			await tx
				.transaction(async (nested) => {
					await nested.insert(items).values({ id: 2 });
					nested.rollback();
				})
				.catch(() => undefined);
		});
		expect(await itemIds()).toEqual([1]);
	});

	it('applies the isolation level: repeatable read and serializable keep a snapshot, read committed does not', async () => {
		const db = native.drizzle(pool);
		const seen: Record<string, number[]> = {};
		for (const isolationLevel of ['read committed', 'repeatable read', 'serializable'] as const) {
			await client.query(`DELETE FROM ${table()}`);
			seen[isolationLevel] = await db.transaction(
				async (tx) => {
					const before = (await tx.select({ id: items.id }).from(items)).length;
					// Committed meanwhile on another connection of the pool.
					await db.insert(items).values({ id: 1 });
					const after = (await tx.select({ id: items.id }).from(items)).length;
					return [before, after];
				},
				{ isolationLevel },
			);
		}
		expect(seen).toEqual({
			'read committed': [0, 1],
			'repeatable read': [0, 0],
			serializable: [0, 0],
		});
		await expect(
			db.transaction(async () => undefined, {
				isolationLevel: 'read uncommitted' as native.CubridIsolationLevel,
			}),
		).rejects.toThrow(/does not support isolation level 'read uncommitted'/);
	});

	it('keeps concurrent transactions on a pool apart: neither sees nor commits the other', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(pool);
		const aInserted = gate();
		const bDone = gate();
		const a = db
			.transaction(async (tx) => {
				await tx.insert(items).values({ id: 1 });
				aInserted.open();
				await bDone.opened;
				// B's committed row is visible (read committed), A's own too.
				expect(await tx.select({ id: items.id }).from(items).orderBy(items.id)).toEqual([{ id: 1 }, { id: 2 }]);
				throw new Error('roll back A');
			})
			.catch((e: Error) => e.message);
		await aInserted.opened;
		const bSaw = await db.transaction(async (tx) => {
			await tx.insert(items).values({ id: 2 });
			return tx.select({ id: items.id }).from(items).orderBy(items.id);
		});
		bDone.open();
		expect(bSaw).toEqual([{ id: 2 }]);
		expect(await a).toBe('roll back A');
		expect(await itemIds()).toEqual([2]);
	});

	for (const [label, source] of [
		['client', () => client],
		['pool', () => pool],
	] as const) {
		it(`keeps a statement on the same ${label} outside a running transaction`, async () => {
			await client.query(`DELETE FROM ${table()}`);
			const db = native.drizzle(source());
			const inside = gate();
			const release = gate();
			const rolledBack = db
				.transaction(async (tx) => {
					await tx.insert(items).values({ id: 1 });
					inside.open();
					await release.opened;
					throw new Error('roll back');
				})
				.catch((e: Error) => e.message);
			await inside.opened;
			await db.insert(items).values({ id: 2 });
			// The outside reader does not see the transaction's uncommitted row.
			expect(await db.select({ id: items.id }).from(items)).toEqual([{ id: 2 }]);
			release.open();
			expect(await rolledBack).toBe('roll back');
			expect(await itemIds()).toEqual([2]);
		});
	}

	it('refuses a statement of the enclosing level while a nested transaction runs, so its rollback cannot undo it', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(client);
		// Gates, not sleeps: the enclosing level's insert is tried only once the
		// nested transaction has run its own, and the nested one fails only after
		// that insert settled, so the insert always meets a running nested level.
		const nestedInserted = gate();
		const outerTried = gate();
		const settled = await db.transaction(async (tx) => {
			await tx.insert(items).values({ id: 1 });
			const results = await Promise.allSettled([
				tx.transaction(async (n) => {
					await n.insert(items).values({ id: 10 });
					nestedInserted.open();
					await outerTried.opened;
					throw new Error('nested');
				}),
				(async () => {
					await nestedInserted.opened;
					return tx.insert(items).values({ id: 20 });
				})().finally(() => outerTried.open()),
			]);
			// The nested callback using the captured outer tx is refused too.
			const captured = await tx
				.transaction(async () => {
					await tx.insert(items).values({ id: 30 });
				})
				.catch((e: Error) => e.message);
			return [...results.map((r) => (r.status === 'rejected' ? (r.reason as Error).message : 'fulfilled')), captured];
		});
		expect(settled).toEqual([
			'nested',
			expect.stringMatching(/await the nested transaction first/),
			expect.stringMatching(/await the nested transaction first/),
		]);
		expect(await itemIds()).toEqual([1]);
	});

	it('rolls back instead of committing when a nested transaction is still running as the callback returns', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(client);
		// Gates, not sleeps: the callback returns only once the nested transaction
		// has run its insert, and the nested one fails only after that, so the
		// nested statement can never be refused by an outer level that ended first.
		const nestedInserted = gate();
		const outerSettled = gate();
		let pending!: Promise<unknown>;
		const error = await db
			.transaction(async (tx) => {
				await tx.insert(items).values({ id: 1 });
				pending = tx.transaction(async (n) => {
					await n.insert(items).values({ id: 2 });
					nestedInserted.open();
					await outerSettled.opened;
					throw new Error('late');
				});
				pending.catch(() => undefined);
				await nestedInserted.opened;
			})
			.catch((e: Error) => e.message);
		outerSettled.open();
		expect(error).toMatch(/was still running/);
		await expect(pending).rejects.toThrow('late');
		expect(await itemIds()).toEqual([]);
	});

	it('runs statements started together in one transaction, all on its connection', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(pool);
		await db.transaction(async (tx) => {
			await Promise.all([1, 2, 3, 4, 5].map((id) => tx.insert(items).values({ id })));
		});
		expect(await itemIds()).toEqual([1, 2, 3, 4, 5]);
		await expect(
			db.transaction(async (tx) => {
				await Promise.all([6, 7].map((id) => tx.insert(items).values({ id })));
				throw new Error('roll back both');
			}),
		).rejects.toThrow('roll back both');
		expect(await itemIds()).toEqual([1, 2, 3, 4, 5]);
	});

	it('refuses tx after its callback settled, before sending anything', async () => {
		await client.query(`DELETE FROM ${table()}`);
		const db = native.drizzle(client);
		let kept!: native.CubridTransaction;
		let keptNested!: native.CubridTransaction;
		await db.transaction(async (tx) => {
			kept = tx;
			await tx.transaction(async (nested) => {
				keptNested = nested;
			});
			await expect(keptNested.insert(items).values({ id: 2 })).rejects.toThrow(/savepoint sp1\) has ended/);
			await tx.insert(items).values({ id: 1 });
		});
		await expect(kept.insert(items).values({ id: 3 })).rejects.toThrow(/This transaction has ended/);
		await expect(kept.select().from(items)).rejects.toThrow(/This transaction has ended/);
		await expect(kept.transaction(async () => undefined)).rejects.toThrow(/This transaction has ended/);
		expect(await itemIds()).toEqual([1]);
	});

	it('returns $returningId() keys and reads them back with a native select inside the transaction', async () => {
		const db = native.drizzle(pool);
		const at = new Date(Date.UTC(2024, 1, 29, 23, 59, 58, 123));
		const [first] = await db.insert(events).values({ label: 'before' }).$returningId();
		const result = await db.transaction(async (tx) => {
			const ids = await tx.insert(events).values({ label: 'inside', at }).$returningId();
			const rows = await tx
				.select()
				.from(events)
				.where(eq(events.id, ids[0]?.id ?? -1));
			return { ids, rows };
		});
		const id = result.ids[0]?.id;
		expect(id).toBeGreaterThan(first?.id ?? Number.POSITIVE_INFINITY);
		expect(result.rows).toEqual([{ id, label: 'inside', at }]);
		expect(
			await db
				.select()
				.from(events)
				.where(eq(events.id, id ?? -1)),
		).toEqual([{ id, label: 'inside', at }]);

		// A rolled-back insert leaves no row behind.
		let rolledBackId: number | undefined;
		await db
			.transaction(async (tx) => {
				rolledBackId = (await tx.insert(events).values({ label: 'gone' }).$returningId())[0]?.id;
				tx.rollback();
			})
			.catch(() => undefined);
		expect(rolledBackId).toBeGreaterThan(id ?? Number.POSITIVE_INFINITY);
		expect(
			await db
				.select()
				.from(events)
				.where(eq(events.id, rolledBackId ?? -1)),
		).toEqual([]);
	});
});

describe('drizzle-cubrid/native relational queries (#158)', () => {
	// Drizzle's relational types find a relation's table by its name, so each
	// table keeps a distinct literal name type while the run-unique name is used at runtime.
	const tableName = <T extends string>(base: T) => name(base) as T;
	const big = 9007199254740993n; // 2^53 + 1
	const joined = new Date(Date.UTC(2024, 1, 29, 23, 59, 58, 123));
	const users = native.cubridTable(tableName('nrusers'), {
		id: native.bigint({ mode: 'bigint' }).primaryKey(),
		name: native.varchar({ length: 30 }).notNull(),
		managerId: native.bigint('manager_id', { mode: 'bigint' }),
		joined: native.datetime(),
		tags: native.set({ element: native.varchar({ length: 10 }) }),
	});
	const posts = native.cubridTable(tableName('nrposts'), {
		id: native.integer().primaryKey(),
		authorId: native.bigint('author_id', { mode: 'bigint' }).notNull(),
		title: native.varchar({ length: 30 }).notNull(),
		day: native.date(),
	});
	const comments = native.cubridTable(tableName('nrcomments'), {
		id: native.integer().primaryKey(),
		postId: native.integer('post_id').notNull(),
		body: native.varchar({ length: 30 }).notNull(),
	});
	const profiles = native.cubridTable(tableName('nrprofiles'), {
		userId: native.bigint('user_id', { mode: 'bigint' }).primaryKey(),
		bio: native.varchar({ length: 30 }),
	});
	const groups = native.cubridTable(tableName('nrgroups'), {
		id: native.integer().primaryKey(),
		name: native.varchar({ length: 30 }).notNull(),
	});
	const members = native.cubridTable(
		tableName('nrmembers'),
		{
			userId: native.bigint('user_id', { mode: 'bigint' }).notNull(),
			groupId: native.integer('group_id').notNull(),
		},
		(t) => [native.primaryKey({ columns: [t.userId, t.groupId] })],
	);
	const orders = native.cubridTable(
		tableName('nrorders'),
		{
			region: native.varchar({ length: 10 }).notNull(),
			num: native.integer().notNull(),
			note: native.varchar({ length: 30 }),
		},
		(t) => [native.primaryKey({ columns: [t.region, t.num] })],
	);
	const lines = native.cubridTable(tableName('nrlines'), {
		id: native.integer().primaryKey(),
		region: native.varchar({ length: 10 }).notNull(),
		num: native.integer().notNull(),
		qty: native.integer().notNull(),
	});
	// An INTEGER reference to the BIGINT users.id.
	const scores = native.cubridTable(tableName('nrscores'), {
		id: native.integer().primaryKey(),
		userId: native.integer('user_id').notNull(),
	});
	// Key columns of the same family with another length or scale, and a VARCHAR against a CHAR.
	const keyParents = native.cubridTable(tableName('nrkeyp'), {
		code: native.char({ length: 5 }).primaryKey(),
		amount: native.numeric({ precision: 10, scale: 2 }).notNull(),
	});
	const keyChildren = native.cubridTable(tableName('nrkeyc'), {
		id: native.integer().primaryKey(),
		code: native.char({ length: 10 }).notNull(),
		amount: native.numeric({ precision: 10, scale: 3 }).notNull(),
	});
	const keyVarchars = native.cubridTable(tableName('nrkeyv'), {
		id: native.integer().primaryKey(),
		code: native.varchar({ length: 10 }).notNull(),
	});
	const parents = native.cubridTable(tableName('nrparents'), { id: native.integer().primaryKey() });
	const kids = native.cubridTable(tableName('nrkids'), {
		id: native.integer().primaryKey(),
		parentId: native.integer('parent_id').notNull(),
	});
	const schema = {
		users,
		posts,
		comments,
		profiles,
		groups,
		members,
		orders,
		lines,
		parents,
		kids,
		scores,
		keyParents,
		keyChildren,
		keyVarchars,
		keyParentsRelations: relations(keyParents, ({ many }) => ({
			byCode: many(keyChildren, { relationName: 'code' }),
			byAmount: many(keyChildren, { relationName: 'amount' }),
			byVarchar: many(keyVarchars),
		})),
		keyChildrenRelations: relations(keyChildren, ({ one }) => ({
			code: one(keyParents, { fields: [keyChildren.code], references: [keyParents.code], relationName: 'code' }),
			amount: one(keyParents, {
				fields: [keyChildren.amount],
				references: [keyParents.amount],
				relationName: 'amount',
			}),
		})),
		keyVarcharsRelations: relations(keyVarchars, ({ one }) => ({
			parent: one(keyParents, { fields: [keyVarchars.code], references: [keyParents.code] }),
		})),
		usersRelations: relations(users, ({ one, many }) => ({
			posts: many(posts),
			scores: many(scores),
			profile: one(profiles),
			manager: one(users, { fields: [users.managerId], references: [users.id], relationName: 'manager' }),
			reports: many(users, { relationName: 'manager' }),
			memberships: many(members),
		})),
		postsRelations: relations(posts, ({ one, many }) => ({
			author: one(users, { fields: [posts.authorId], references: [users.id] }),
			comments: many(comments),
		})),
		commentsRelations: relations(comments, ({ one }) => ({
			post: one(posts, { fields: [comments.postId], references: [posts.id] }),
		})),
		profilesRelations: relations(profiles, ({ one }) => ({
			user: one(users, { fields: [profiles.userId], references: [users.id] }),
		})),
		groupsRelations: relations(groups, ({ many }) => ({ members: many(members) })),
		membersRelations: relations(members, ({ one }) => ({
			user: one(users, { fields: [members.userId], references: [users.id] }),
			group: one(groups, { fields: [members.groupId], references: [groups.id] }),
		})),
		ordersRelations: relations(orders, ({ many }) => ({ lines: many(lines) })),
		linesRelations: relations(lines, ({ one }) => ({
			order: one(orders, { fields: [lines.region, lines.num], references: [orders.region, orders.num] }),
		})),
		scoresRelations: relations(scores, ({ one }) => ({
			user: one(users, { fields: [scores.userId], references: [users.id] }),
		})),
		parentsRelations: relations(parents, ({ many }) => ({ kids: many(kids) })),
		kidsRelations: relations(kids, ({ one }) => ({
			parent: one(parents, { fields: [kids.parentId], references: [parents.id] }),
		})),
	};
	const fanOut = RELATIONAL_KEY_CHUNK * 2 + 50;
	let statements: string[] = [];
	const db = () => native.drizzle(client, { schema, logger: { logQuery: (query) => statements.push(query) } });

	beforeAll(async () => {
		for (const table of [
			users,
			posts,
			comments,
			profiles,
			groups,
			members,
			orders,
			lines,
			parents,
			kids,
			scores,
			keyParents,
			keyChildren,
			keyVarchars,
		]) {
			await client.query(createTableSql(table));
			created.push(`"${native.getTableConfig(table).name}"`);
		}
		const setup = native.drizzle(client);
		await setup.insert(users).values([
			{ id: 1n, name: 'Ann', managerId: null, joined, tags: ['a', 'b'] },
			{ id: big, name: 'Bob', managerId: 1n, joined: null, tags: [] },
			{ id: 3n, name: 'Cy', managerId: 1n, joined: null, tags: null },
			{ id: 4n, name: 'Dee', managerId: big, joined: null, tags: ['z'] },
		]);
		await setup.insert(posts).values([
			{ id: 10, authorId: 1n, title: 'A1', day: new Date(Date.UTC(2024, 0, 2)) },
			{ id: 11, authorId: 1n, title: 'A2', day: null },
			{ id: 12, authorId: 1n, title: 'A3', day: null },
			{ id: 20, authorId: big, title: 'B1', day: new Date(Date.UTC(9999, 11, 31)) },
		]);
		await setup.insert(comments).values([
			{ id: 100, postId: 10, body: 'c100' },
			{ id: 101, postId: 10, body: 'c101' },
			{ id: 102, postId: 20, body: 'c102' },
		]);
		await setup.insert(profiles).values([
			{ userId: 1n, bio: 'ann' },
			{ userId: big, bio: null },
		]);
		await setup.insert(groups).values([
			{ id: 7, name: 'admins' },
			{ id: 8, name: 'devs' },
		]);
		await setup.insert(members).values([
			{ userId: 1n, groupId: 7 },
			{ userId: 1n, groupId: 8 },
			{ userId: big, groupId: 8 },
		]);
		await setup.insert(orders).values([
			{ region: 'kr', num: 1, note: 'first' },
			{ region: 'kr', num: 2, note: null },
			{ region: 'us', num: 1, note: 'third' },
		]);
		await setup.insert(lines).values([
			{ id: 1, region: 'kr', num: 1, qty: 5 },
			{ id: 2, region: 'us', num: 1, qty: 6 },
			{ id: 3, region: 'kr', num: 1, qty: 7 },
		]);
		await setup.insert(scores).values([
			{ id: 1, userId: 1 },
			{ id: 2, userId: 3 },
			{ id: 3, userId: 3 },
		]);
		await setup.insert(keyParents).values([
			{ code: 'ab', amount: '1.5' },
			{ code: 'cd', amount: '2' },
		]);
		await setup.insert(keyChildren).values([
			{ id: 10, code: 'ab', amount: '1.5' },
			{ id: 11, code: 'cd', amount: '2' },
			{ id: 12, code: 'ab', amount: '1.505' },
		]);
		await setup.insert(keyVarchars).values({ id: 1, code: 'ab' });
		const p = native.getTableConfig(parents).name;
		const k = native.getTableConfig(kids).name;
		await client.query(`INSERT INTO "${p}" ("id") SELECT ROWNUM FROM db_root CONNECT BY LEVEL <= ${fanOut}`);
		await client.query(
			`INSERT INTO "${k}" ("id", "parent_id") SELECT ROWNUM, ROWNUM FROM db_root CONNECT BY LEVEL <= ${fanOut}`,
		);
		await client.query(`INSERT INTO "${k}" ("id", "parent_id") VALUES (${fanOut + 1}, ${fanOut})`);
	}, DDL_TIMEOUT);

	const selects = () => statements.filter((statement) => statement.startsWith('select'));

	it('matches exact NUMERIC relation keys when the projected parent numbers round together', async () => {
		const nodes = native.cubridTable(tableName('nrdecimal'), {
			id: native.numeric({ precision: 20, mode: 'number' }).primaryKey(),
			parentId: native.numeric({ precision: 22, scale: 2 }).notNull(),
			label: native.integer().notNull(),
		});
		const nodesRelations = relations(nodes, ({ one, many }) => ({
			parent: one(nodes, { fields: [nodes.parentId], references: [nodes.id], relationName: 'tree' }),
			children: many(nodes, { relationName: 'tree' }),
		}));
		await client.query(createTableSql(nodes));
		created.push(`"${native.getTableConfig(nodes).name}"`);
		const db = native.drizzle(client, { schema: { nodes, nodesRelations } });
		const first = '9007199254740992';
		const second = '9007199254740993';
		await db.insert(nodes).values([
			{ id: sql`cast(${first} as NUMERIC(20))`, parentId: first, label: 1 },
			{ id: sql`cast(${second} as NUMERIC(20))`, parentId: second, label: 2 },
		]);
		expect(
			await db.query.nodes.findMany({
				columns: { id: true },
				orderBy: (node) => node.id,
				with: { children: { columns: { label: true } } },
			}),
		).toEqual([
			{ id: Number(first), children: [{ label: 1 }] },
			{ id: Number(second), children: [{ label: 2 }] },
		]);
	});

	it('loads one-to-many and nullable many-to-one with one statement per relation, keeping codec types', async () => {
		statements = [];
		const rows = await db().query.users.findMany({
			orderBy: (u) => u.id,
			with: {
				posts: { columns: { id: true, title: true, day: true }, orderBy: (p) => p.id },
				manager: { columns: { id: true, name: true, joined: true, tags: true } },
			},
		});
		const ann = { id: 1n, name: 'Ann', joined, tags: ['a', 'b'] };
		expect(rows).toEqual([
			{
				...ann,
				managerId: null,
				manager: null,
				posts: [
					{ id: 10, title: 'A1', day: new Date(Date.UTC(2024, 0, 2)) },
					{ id: 11, title: 'A2', day: null },
					{ id: 12, title: 'A3', day: null },
				],
			},
			{ id: 3n, name: 'Cy', managerId: 1n, joined: null, tags: null, manager: ann, posts: [] },
			{
				id: 4n,
				name: 'Dee',
				managerId: big,
				joined: null,
				tags: ['z'],
				manager: { id: big, name: 'Bob', joined: null, tags: [] },
				posts: [],
			},
			{
				id: big,
				name: 'Bob',
				managerId: 1n,
				joined: null,
				tags: [],
				manager: ann,
				posts: [{ id: 20, title: 'B1', day: new Date(Date.UTC(9999, 11, 31)) }],
			},
		]);
		expect(selects()).toHaveLength(3);
	});

	it('loads one-to-one in both directions, a self relation and three nested levels', async () => {
		statements = [];
		const rows = await db().query.users.findMany({
			columns: { id: true },
			where: (u, { inArray }) => inArray(u.id, [1n, big]),
			orderBy: (u, { desc }) => desc(u.id),
			with: {
				profile: { with: { user: { columns: { name: true } } } },
				reports: { columns: { name: true }, orderBy: (u) => u.name },
				posts: {
					columns: { title: true },
					orderBy: (p) => p.id,
					with: {
						comments: { columns: { body: true }, orderBy: (c) => c.id, with: { post: { columns: { id: true } } } },
					},
				},
			},
		});
		expect(rows).toEqual([
			{
				id: big,
				profile: { userId: big, bio: null, user: { name: 'Bob' } },
				reports: [{ name: 'Dee' }],
				posts: [{ title: 'B1', comments: [{ body: 'c102', post: { id: 20 } }] }],
			},
			{
				id: 1n,
				profile: { userId: 1n, bio: 'ann', user: { name: 'Ann' } },
				reports: [{ name: 'Bob' }, { name: 'Cy' }],
				posts: [
					{
						title: 'A1',
						comments: [
							{ body: 'c100', post: { id: 10 } },
							{ body: 'c101', post: { id: 10 } },
						],
					},
					{ title: 'A2', comments: [] },
					{ title: 'A3', comments: [] },
				],
			},
		]);
		// users, profile, profile.user, reports, posts, posts.comments, comments.post
		expect(selects()).toHaveLength(7);
	});

	it('loads many-to-many through the junction table, and the reverse', async () => {
		statements = [];
		const rows = await db().query.users.findMany({
			columns: { name: true },
			where: (u, { ne }) => ne(u.id, 4n),
			orderBy: (u) => u.id,
			with: { memberships: { columns: {}, orderBy: (m) => m.groupId, with: { group: { columns: { name: true } } } } },
		});
		expect(rows).toEqual([
			{ name: 'Ann', memberships: [{ group: { name: 'admins' } }, { group: { name: 'devs' } }] },
			{ name: 'Cy', memberships: [] },
			{ name: 'Bob', memberships: [{ group: { name: 'devs' } }] },
		]);
		expect(selects()).toHaveLength(3);
		const groupRows = await db().query.groups.findMany({
			orderBy: (g) => g.id,
			with: { members: { columns: {}, orderBy: (m) => m.userId, with: { user: { columns: { id: true } } } } },
		});
		expect(groupRows).toEqual([
			{ id: 7, name: 'admins', members: [{ user: { id: 1n } }] },
			{ id: 8, name: 'devs', members: [{ user: { id: 1n } }, { user: { id: big } }] },
		]);
	});

	for (const binding of ['prepared', 'literal'] as const) {
		it(`matches composite keys with a row-value IN (${binding} binding)`, async () => {
			const logged: string[] = [];
			const rdb = native.drizzle(client, { schema, binding, logger: { logQuery: (q) => logged.push(q) } });
			const rows = await rdb.query.orders.findMany({
				orderBy: (o) => [o.region, o.num],
				with: { lines: { columns: { id: true, qty: true }, orderBy: (l) => l.id } },
			});
			expect(rows).toEqual([
				{
					region: 'kr',
					num: 1,
					note: 'first',
					lines: [
						{ id: 1, qty: 5 },
						{ id: 3, qty: 7 },
					],
				},
				{ region: 'kr', num: 2, note: null, lines: [] },
				{ region: 'us', num: 1, note: 'third', lines: [{ id: 2, qty: 6 }] },
			]);
			expect(logged[1]).toMatch(
				/where \("it_nrlines_\w+"\."region", "it_nrlines_\w+"\."num"\) in \(\(\?, \?\), \(\?, \?\), \(\?, \?\)\)/,
			);
			const line = await rdb.query.lines.findFirst({
				where: (l, { eq }) => eq(l.id, 2),
				with: { order: { columns: { note: true } } },
			});
			expect(line).toEqual({ id: 2, region: 'us', num: 1, qty: 6, order: { note: 'third' } });
		});
	}

	it('matches a BIGINT key with an INTEGER reference in both directions', async () => {
		const rows = await db().query.users.findMany({
			columns: { id: true },
			where: (u, { lt }) => lt(u.id, 4n),
			orderBy: (u) => u.id,
			with: { scores: { columns: { id: true }, orderBy: (s) => s.id } },
		});
		expect(rows).toEqual([
			{ id: 1n, scores: [{ id: 1 }] },
			{ id: 3n, scores: [{ id: 2 }, { id: 3 }] },
		]);
		const back = await db().query.scores.findMany({
			orderBy: (s) => s.id,
			with: { user: { columns: { name: true } } },
		});
		expect(back).toEqual([
			{ id: 1, userId: 1, user: { name: 'Ann' } },
			{ id: 2, userId: 3, user: { name: 'Cy' } },
			{ id: 3, userId: 3, user: { name: 'Cy' } },
		]);
	});

	it('matches CHAR keys of other lengths and NUMERIC keys of other scales, as the server compares them', async () => {
		statements = [];
		const rows = await db().query.keyParents.findMany({
			orderBy: (k) => k.code,
			with: {
				byCode: { columns: { id: true }, orderBy: (c) => c.id },
				byAmount: { columns: { id: true }, orderBy: (c) => c.id },
			},
		});
		expect(rows).toEqual([
			{ code: 'ab   ', amount: '1.50', byCode: [{ id: 10 }, { id: 12 }], byAmount: [{ id: 10 }] },
			{ code: 'cd   ', amount: '2.00', byCode: [{ id: 11 }], byAmount: [{ id: 11 }] },
		]);
		expect(selects()[1]).toContain('cast(');
		const back = await db().query.keyChildren.findMany({
			columns: { id: true },
			orderBy: (c) => c.id,
			with: { code: { columns: { amount: true } }, amount: { columns: { code: true } } },
		});
		expect(back).toEqual([
			{ id: 10, code: { amount: '1.50' }, amount: { code: 'ab   ' } },
			{ id: 11, code: { amount: '2.00' }, amount: { code: 'cd   ' } },
			{ id: 12, code: { amount: '1.50' }, amount: null },
		]);
	});

	it('refuses a VARCHAR key against a CHAR key before sending anything', async () => {
		statements = [];
		await expect(db().query.keyParents.findMany({ with: { byVarchar: true } })).rejects.toThrow(
			'keyParents.byVarchar: key code (CHAR(5)) and code (VARCHAR(10)) have types that cannot be matched reliably',
		);
		await expect(db().query.keyVarchars.findMany({ with: { parent: true } })).rejects.toThrow(
			'cannot be matched reliably',
		);
		expect(statements).toEqual([]);
	});

	it('applies a nested limit per parent with row_number(), and refuses a nested offset', async () => {
		statements = [];
		const rows = await db().query.users.findMany({
			columns: { id: true },
			orderBy: (u) => u.id,
			limit: 2,
			with: {
				posts: { columns: { id: true }, orderBy: (p, { desc }) => desc(p.id), limit: 2 },
				reports: { columns: { name: true }, orderBy: (u, { desc }) => desc(u.name), limit: 1 },
			},
		});
		expect(rows).toEqual([
			{ id: 1n, posts: [{ id: 12 }, { id: 11 }], reports: [{ name: 'Cy' }] },
			{ id: 3n, posts: [], reports: [] },
		]);
		expect(selects()[1]).toContain('row_number() over (partition by');
		const page = await db().query.users.findMany({
			columns: { name: true },
			orderBy: (u) => u.id,
			limit: 2,
			offset: 1,
		});
		expect(page).toEqual([{ name: 'Cy' }, { name: 'Dee' }]);
		statements = [];
		await expect(db().query.users.findMany({ with: { posts: { limit: 1, offset: 1 } as never } })).rejects.toThrow(
			'a nested many relation takes no offset',
		);
		expect(statements).toEqual([]);
	});

	it('selects extras at every level, and columns include and exclude', async () => {
		const rows = await db().query.users.findMany({
			columns: { joined: false, tags: false, managerId: false },
			where: (u, { eq }) => eq(u.id, 1n),
			extras: (u, { sql }) => ({ nameLength: sql<number>`char_length(${u.name})`.mapWith(Number).as('name_length') }),
			with: {
				posts: {
					columns: { id: true },
					orderBy: (p) => p.id,
					extras: { upper: sql<string>`upper(${posts.title})`.as('upper_title') },
				},
			},
		});
		expect(rows).toEqual([
			{
				id: 1n,
				name: 'Ann',
				nameLength: 3,
				posts: [
					{ id: 10, upper: 'A1' },
					{ id: 11, upper: 'A2' },
					{ id: 12, upper: 'A3' },
				],
			},
		]);
	});

	it('resolves findFirst to a row or undefined, and empty results to [] without loading relations', async () => {
		expect(await db().query.users.findFirst({ columns: { name: true }, orderBy: (u, { desc }) => desc(u.id) })).toEqual(
			{
				name: 'Bob',
			},
		);
		statements = [];
		expect(
			await db().query.users.findFirst({ where: (u, { eq }) => eq(u.id, 99n), with: { posts: true } }),
		).toBeUndefined();
		expect(await db().query.users.findMany({ where: (u, { eq }) => eq(u.id, 99n), with: { posts: true } })).toEqual([]);
		expect(selects()).toHaveLength(2);
	});

	it(`loads ${fanOut} parents with one statement per ${RELATIONAL_KEY_CHUNK} keys`, async () => {
		statements = [];
		const rows = await db().query.parents.findMany({
			orderBy: (p) => p.id,
			with: { kids: { columns: { id: true }, orderBy: (k) => k.id } },
		});
		expect(rows).toHaveLength(fanOut);
		expect(rows[0]).toEqual({ id: 1, kids: [{ id: 1 }] });
		expect(rows[fanOut - 1]).toEqual({ id: fanOut, kids: [{ id: fanOut }, { id: fanOut + 1 }] });
		expect(rows.every((row) => row.kids.length >= 1 && row.kids[0]?.id === row.id)).toBe(true);
		expect(selects()).toHaveLength(1 + Math.ceil(fanOut / RELATIONAL_KEY_CHUNK));
	});

	it("runs inside db.transaction() on the transaction's connection and sees its own writes", async () => {
		for (const source of [client, pool]) {
			const tdb = native.drizzle(source, { schema });
			const seen = await tdb
				.transaction(async (tx) => {
					await tx.insert(comments).values({ id: 900, postId: 11, body: 'uncommitted' });
					const rows = await tx.query.posts.findMany({
						columns: { id: true },
						where: (p, { eq }) => eq(p.id, 11),
						with: { comments: { columns: { body: true } }, author: { columns: { name: true } } },
					});
					tx.rollback();
					return rows;
				})
				.catch((error: unknown) => error);
			expect(seen).toBeInstanceOf(TransactionRollbackError);
			let rows: unknown;
			await tdb
				.transaction(async (tx) => {
					await tx.insert(comments).values({ id: 900, postId: 11, body: 'uncommitted' });
					rows = await tx.query.posts.findMany({
						columns: { id: true },
						where: (p, { eq }) => eq(p.id, 11),
						with: { comments: { columns: { body: true } }, author: { columns: { name: true } } },
					});
					tx.rollback();
				})
				.catch(() => undefined);
			expect(rows).toEqual([{ id: 11, comments: [{ body: 'uncommitted' }], author: { name: 'Ann' } }]);
			expect(
				await tdb.query.posts.findFirst({ where: (p, { eq }) => eq(p.id, 11), with: { comments: true } }),
			).toMatchObject({
				comments: [],
			});
		}
	});

	/**
	 * A client over `source` whose transaction client commits a new comment
	 * on another connection right after the first statement (the posts) returns.
	 */
	const racingClient = (source: CubridPool): native.CubridNativeClient => {
		const c = native.getTableConfig(comments).name;
		return {
			supportsTransactionIsolation: true,
			query: (text, params) => source.query(text, params as unknown[], { rowMode: 'array' }),
			queryPrepared: (text, params) => source.queryPrepared(text, params as unknown[], { rowMode: 'array' }),
			transaction: (callback, options = {}) =>
				source.transaction(async (tx) => {
					let first = true;
					const run = async (text: string, params?: readonly unknown[]) => {
						const rows = await tx.queryPrepared(text, params as unknown[], { rowMode: 'array' });
						if (first) {
							first = false;
							await client.executePrepared(`INSERT INTO "${c}" VALUES (?, ?, ?)`, [901, 12, 'raced']);
						}
						return rows;
					};
					return callback({ query: run, queryPrepared: run });
				}, options),
		};
	};

	for (const [label, isolationLevel, relationalReads] of [
		['the default snapshot mode on a default pool', undefined, undefined],
		["relationalReads: 'client' on a serializable pool", 'serializable', 'client'],
		["relationalReads: 'client' on a repeatable read pool", 'repeatable read', 'client'],
	] as const) {
		it(`reads every statement of a relational query from one snapshot outside a transaction (${label})`, async () => {
			const c = native.getTableConfig(comments).name;
			const source = createPool({ ...config, timezone: 'utc', max: 1, isolationLevel });
			try {
				const rows = await native.drizzle(racingClient(source), { schema, relationalReads }).query.posts.findMany({
					columns: { id: true },
					where: (p, { eq }) => eq(p.id, 12),
					with: { comments: { columns: { body: true } } },
				});
				expect(rows).toEqual([{ id: 12, comments: [] }]);
				// The comment was committed before the comments were read.
				expect(await client.query(`SELECT body FROM "${c}" WHERE id = 901`)).toEqual([{ body: 'raced' }]);
			} finally {
				await client.query(`DELETE FROM "${c}" WHERE id = 901`);
				await source.close();
			}
		});
	}

	it("sees a row committed between the statements with relationalReads: 'client' on a read committed pool", async () => {
		const c = native.getTableConfig(comments).name;
		const source = createPool({ ...config, timezone: 'utc', max: 1, isolationLevel: 'read committed' });
		try {
			const rows = await native
				.drizzle(racingClient(source), { schema, relationalReads: 'client' })
				.query.posts.findMany({
					columns: { id: true },
					where: (p, { eq }) => eq(p.id, 12),
					with: { comments: { columns: { body: true } } },
				});
			expect(rows).toEqual([{ id: 12, comments: [{ body: 'raced' }] }]);
		} finally {
			await client.query(`DELETE FROM "${c}" WHERE id = 901`);
			await source.close();
		}
	});

	it('keeps the pooled connection on a repeatable read pool, and on any pool with relationalReads: client', async () => {
		const query = (rdb: Pick<ReturnType<typeof db>, 'query'>) =>
			rdb.query.users.findMany({ columns: { id: true }, with: { posts: { columns: { id: true } } } });
		const opened: Record<string, number[]> = {};
		for (const [label, isolationLevel, relationalReads] of [
			['repeatable read pool', 'repeatable read', undefined],
			['serializable pool, client', 'serializable', 'client'],
			['default pool, client', undefined, 'client'],
			['default pool, snapshot', undefined, undefined],
		] as const) {
			const source = createPool({ ...config, timezone: 'utc', max: 1, isolationLevel });
			try {
				await source.query('SELECT 1');
				const rdb = native.drizzle(source, { schema, relationalReads });
				const totals = [source.stats().total];
				for (let i = 0; i < 3; i++) {
					await query(rdb);
					totals.push(source.stats().total);
				}
				opened[label] = totals;
			} finally {
				await source.close();
			}
		}
		expect(opened).toEqual({
			'repeatable read pool': [1, 1, 1, 1],
			'serializable pool, client': [1, 1, 1, 1],
			'default pool, client': [1, 1, 1, 1],
			// cubrid-client closes a connection whose transaction ran at another
			// level than the pool's, as documented.
			'default pool, snapshot': [1, 0, 0, 0],
		});
	});

	it('rejects a failed statement with the same error class with and without with', async () => {
		const bad = { where: sql`no_such_column = 1` };
		const without = await db()
			.query.posts.findMany(bad)
			.catch((e: unknown) => e);
		const withRelations = await db()
			.query.posts.findMany({ ...bad, with: { comments: true } })
			.catch((e: unknown) => e);
		expect(without).toBeInstanceOf(QueryError);
		expect(withRelations).toBeInstanceOf(QueryError);
		expect((withRelations as Error).constructor).toBe((without as Error).constructor);
		expect(withRelations).toMatchObject({
			code: (without as { code: number }).code,
			kind: (without as { kind: string }).kind,
		});
		expect((withRelations as { transactionError?: unknown }).transactionError).toBeInstanceOf(ClientTransactionError);
	});

	it('reuses a prepared relational query with placeholders, limits included, and refuses iterator() (#165)', async () => {
		statements = [];
		expect(() => db().query.users.findMany().iterator()).toThrow(/iterator\(\) is not supported on relational queries/);
		await expect(db().query.users.findMany({ limit: sql.placeholder('n') })).rejects.toThrow(
			'No value for placeholder "n" was provided',
		);
		const prepared = db()
			.query.users.findMany({
				columns: { id: true, name: true },
				where: (u, { gte }) => gte(u.id, sql.placeholder('min')),
				orderBy: (u, { asc }) => asc(u.id),
				limit: sql.placeholder('n'),
				offset: sql.placeholder('skip'),
				with: {
					posts: {
						columns: { id: true, day: true },
						orderBy: (p, { asc }) => asc(p.id),
						limit: sql.placeholder('per'),
					},
				},
			})
			.prepare();
		// A nested placeholder without a value is refused before the root statement.
		await expect(prepared.execute({ min: 1n, n: 2, skip: 0 })).rejects.toThrow(
			'No value for placeholder "per" was provided',
		);
		expect(statements).toEqual([]);
		expect(await prepared.execute({ min: 1n, n: 2, skip: 0, per: 2 })).toEqual([
			{
				id: 1n,
				name: 'Ann',
				posts: [
					{ id: 10, day: new Date(Date.UTC(2024, 0, 2)) },
					{ id: 11, day: null },
				],
			},
			{ id: 3n, name: 'Cy', posts: [] },
		]);
		expect(await prepared.execute({ min: 4n, n: 5, skip: 1, per: 1 })).toEqual([
			{ id: big, name: 'Bob', posts: [{ id: 20, day: new Date(Date.UTC(9999, 11, 31)) }] },
		]);
		expect(await prepared.execute({ min: 1n, n: 1, skip: 0, per: 5 })).toEqual([
			{
				id: 1n,
				name: 'Ann',
				posts: [
					{ id: 10, day: new Date(Date.UTC(2024, 0, 2)) },
					{ id: 11, day: null },
					{ id: 12, day: null },
				],
			},
		]);
		const first = db()
			.query.users.findFirst({ columns: { name: true }, where: (u, { eq }) => eq(u.id, sql.placeholder('id')) })
			.prepare();
		expect(await first.execute({ id: big })).toEqual({ name: 'Bob' });
		expect(await first.execute({ id: 99n })).toBeUndefined();
	});
});

describe('CHAR columns compared with several bound values (#237)', () => {
	// CUBRID 11.4 types the host variables of `IN (?, ?)` as VARCHAR and then
	// compares a CHAR column with them unpadded, so `IN` matched no row and
	// `NOT IN` every row. Both dialects send `cast(? as CHAR(n))` for a CHAR
	// column's values, widened to the value's length so nothing is truncated.
	const table = name('char_in');
	const legacy = cubridTable(table, {
		id: int('id').primaryKey(),
		code: char('code', { length: 10 }),
	});
	const nat = native.cubridTable(table, {
		id: native.integer().primaryKey(),
		code: native.char({ length: 10 }),
	});
	type Where = (c: typeof legacy.code | typeof nat.code) => ReturnType<typeof inArray>;
	const cases: [string, Where, number[]][] = [
		['inArray', (c) => inArray(c, ['ab', 'cd']), [1, 2]],
		['inArray, three values', (c) => inArray(c, ['ab', 'cd', 'zz']), [1, 2]],
		['inArray, padded values', (c) => inArray(c, ['ab        ', 'cd   ']), [1, 2]],
		['inArray, a value with trailing spaces past n', (c) => inArray(c, ['abcdefghij  ', 'cd']), [2, 3]],
		['inArray, a value longer than n', (c) => inArray(c, ['abcdefghijk', 'ab']), [1]],
		['inArray, a null', (c) => inArray(c, ['ab', null as unknown as string]), [1]],
		['notInArray', (c) => notInArray(c, ['ab', 'cd']), [3]],
		['notInArray, a value longer than n', (c) => notInArray(c, ['abcdefghijk', 'ab']), [2, 3]],
		['eq, a value longer than n', (c) => eq(c, 'abcdefghijk'), []],
		['ne', (c) => ne(c, 'ab'), [2, 3]],
		['gt', (c) => gt(c, 'ab'), [2, 3]],
	];

	beforeAll(async () => {
		await createTable(table, 'id INT PRIMARY KEY, code CHAR(10)');
		await client.query(`INSERT INTO ${table} VALUES (1, 'ab'), (2, 'cd'), (3, 'abcdefghij'), (4, NULL)`);
	}, DDL_TIMEOUT);

	for (const binding of ['prepared', 'literal'] as const) {
		it(`0.x: inArray, notInArray and comparisons match padded CHAR values (${binding})`, async () => {
			const db = drizzle(client, { binding });
			for (const [label, where, expected] of cases) {
				const rows = await db
					.select({ id: legacy.id })
					.from(legacy)
					.where(where(legacy.code) as never)
					.orderBy(legacy.id);
				expect([label, rows.map((r) => r.id)]).toEqual([label, expected]);
			}
			const nested = await db
				.select({ id: legacy.id })
				.from(legacy)
				.where(
					inArray(
						legacy.id,
						db
							.select({ id: legacy.id })
							.from(legacy)
							.where(inArray(legacy.code, ['ab', 'cd'])),
					),
				)
				.orderBy(legacy.id);
			expect(nested.map((r) => r.id)).toEqual([1, 2]);
		});

		it(`native: inArray, notInArray and comparisons match padded CHAR values (${binding})`, async () => {
			const db = native.drizzle(client, { binding });
			for (const [label, where, expected] of cases) {
				const rows = await db
					.select({ id: nat.id })
					.from(nat)
					.where(where(nat.code) as never)
					.orderBy(nat.id);
				expect([label, rows.map((r) => r.id)]).toEqual([label, expected]);
			}
			const nested = await db
				.select({ id: nat.id })
				.from(nat)
				.where(
					inArray(
						nat.id,
						db
							.select({ id: nat.id })
							.from(nat)
							.where(inArray(nat.code, ['ab', 'cd'])),
					),
				)
				.orderBy(nat.id);
			expect(nested.map((r) => r.id)).toEqual([1, 2]);
		});

		it(`writes CHAR values as before: padded, trailing spaces trimmed, too long refused (${binding})`, async () => {
			const legacyDb = drizzle(client, { binding });
			const nativeDb = native.drizzle(client, { binding });
			try {
				await legacyDb.insert(legacy).values({ id: 10, code: 'xy' });
				await nativeDb.insert(nat).values({ id: 11, code: 'abcdefghij  ' });
				await legacyDb
					.update(legacy)
					.set({ code: 'zz' })
					.where(inArray(legacy.id, [10, 12]));
				await nativeDb
					.update(nat)
					.set({ code: 'zy' })
					.where(and(gte(nat.id, 10), inArray(nat.code, ['abcdefghij', 'zz'])));
				await expect(legacyDb.insert(legacy).values({ id: 12, code: 'abcdefghijk' })).rejects.toThrow();
				await expect(nativeDb.insert(nat).values({ id: 12, code: 'abcdefghijk' })).rejects.toThrow();
				expect(await client.query(`SELECT id, code FROM ${table} WHERE id >= 10 ORDER BY id`)).toEqual([
					{ id: 10, code: 'zy        ' },
					{ id: 11, code: 'zy        ' },
				]);
			} finally {
				await client.query(`DELETE FROM ${table} WHERE id >= 10`);
			}
		});
	}
});

describe('CHAR columns compared with sql.placeholder() values (#239)', () => {
	// A placeholder has no column, so #237's cast of bound values did not reach
	// it: with typed binds, `IN (?, ?)` of placeholders on a CHAR column matched
	// no row and `NOT IN` every row. Such a list is now sent as
	// `(c = ? or c = ?)` / `(c <> ? and c <> ?)` under typed binds, which compare
	// padded. Literal binding never had the problem and is sent unchanged: with
	// literals CUBRID takes `code = NULL` inside OR as false, not unknown.
	const table = name('char_ph');
	const legacy = cubridTable(table, {
		id: int('id').primaryKey(),
		code: char('code', { length: 10 }),
	});
	const nat = native.cubridTable(table, {
		id: native.integer().primaryKey(),
		code: native.char({ length: 10 }),
	});
	const a = sql.placeholder('a');
	const b = sql.placeholder('b');
	type Where = (c: typeof legacy.code | typeof nat.code) => ReturnType<typeof inArray>;
	const cases: [string, Where, Record<string, unknown>, number[]][] = [
		['inArray', (c) => inArray(c, [a, b]), { a: 'ab', b: 'cd' }, [1, 2]],
		['inArray, padded values', (c) => inArray(c, [a, b]), { a: 'ab        ', b: 'cd   ' }, [1, 2]],
		['inArray, a value of n characters', (c) => inArray(c, [a, b]), { a: 'abcdefghij', b: 'zz' }, [3]],
		['inArray, a null', (c) => inArray(c, [a, b]), { a: 'ab', b: null }, [1]],
		['inArray, a value longer than n', (c) => inArray(c, [a, b]), { a: 'abcdefghijk', b: 'ab' }, [1]],
		['inArray, trailing spaces past n', (c) => inArray(c, [a, b]), { a: 'abcdefghij  ', b: 'zz' }, [3]],
		['notInArray', (c) => notInArray(c, [a, b]), { a: 'ab', b: 'cd' }, [3]],
		['notInArray, a value longer than n', (c) => notInArray(c, [a, b]), { a: 'abcdefghijk', b: 'ab' }, [2, 3]],
		['notInArray, a null', (c) => notInArray(c, [a, b]), { a: 'ab', b: null }, []],
		['inArray, two nulls', (c) => inArray(c, [a, b]), { a: null, b: null }, []],
		// IN with a NULL is unknown, not false, where nothing matches: not() keeps it.
		['not(inArray), a null', (c) => not(inArray(c, [a, b])), { a: 'zz', b: null }, []],
		['not(notInArray), a null', (c) => not(notInArray(c, [a, b])), { a: 'ab', b: null }, [1]],
		['inArray, a placeholder and a value', (c) => inArray(c, [a, 'cd']), { a: 'ab' }, [1, 2]],
		['notInArray, a placeholder and a value', (c) => notInArray(c, [a, 'cd']), { a: 'ab' }, [3]],
		['inArray, one placeholder', (c) => inArray(c, [a]), { a: 'ab' }, [1]],
		['eq', (c) => eq(c, a), { a: 'ab' }, [1]],
		['eq, a padded value', (c) => eq(c, a), { a: 'ab   ' }, [1]],
		['eq, a value longer than n', (c) => eq(c, a), { a: 'abcdefghijk' }, []],
	];

	beforeAll(async () => {
		await createTable(table, 'id INT PRIMARY KEY, code CHAR(10)');
		await client.query(`INSERT INTO ${table} VALUES (1, 'ab'), (2, 'cd'), (3, 'abcdefghij'), (4, NULL)`);
	}, DDL_TIMEOUT);

	for (const binding of ['prepared', 'literal'] as const) {
		it(`0.x: prepared inArray and notInArray of placeholders match padded CHAR values (${binding})`, async () => {
			const db = drizzle(client, { binding });
			for (const [label, where, values, expected] of cases) {
				const prepared = db
					.select({ id: legacy.id })
					.from(legacy)
					.where(where(legacy.code) as never)
					.orderBy(legacy.id)
					.prepare();
				const rows = await prepared.execute(values);
				expect([label, rows.map((r) => r.id)]).toEqual([label, expected]);
			}
			const nested = db
				.select({ id: legacy.id })
				.from(legacy)
				.where(
					inArray(
						legacy.id,
						db
							.select({ id: legacy.id })
							.from(legacy)
							.where(inArray(legacy.code, [a, b])),
					),
				)
				.orderBy(legacy.id)
				.prepare();
			expect((await nested.execute({ a: 'ab', b: 'cd' })).map((r) => r.id)).toEqual([1, 2]);
			const relational = drizzle(client, { binding, schema: { legacy }, mode: 'default' })
				.query.legacy.findMany({ columns: { id: true }, where: inArray(legacy.code, [a, b]), orderBy: legacy.id })
				.prepare();
			expect(await relational.execute({ a: 'ab', b: 'cd' })).toEqual([{ id: 1 }, { id: 2 }]);
			const update = db
				.update(legacy)
				.set({ code: sql.placeholder('to') })
				.where(inArray(legacy.code, [a, b]))
				.prepare();
			try {
				await update.execute({ a: 'ab', b: 'cd', to: 'xy' });
				expect(await ids(table)).toEqual([1, 2, 3, 4]);
				expect(await client.query(`SELECT id FROM ${table} WHERE code = 'xy' ORDER BY id`)).toEqual([
					{ id: 1 },
					{ id: 2 },
				]);
			} finally {
				await client.query(`UPDATE ${table} SET code = CASE id WHEN 1 THEN 'ab' ELSE 'cd' END WHERE id IN (1, 2)`);
			}
		});

		it(`native: prepared inArray and notInArray of placeholders match padded CHAR values (${binding})`, async () => {
			const db = native.drizzle(client, { binding });
			for (const [label, where, values, expected] of cases) {
				const prepared = db
					.select({ id: nat.id })
					.from(nat)
					.where(where(nat.code) as never)
					.orderBy(nat.id)
					.prepare();
				const rows = await prepared.execute(values);
				expect([label, rows.map((r) => r.id)]).toEqual([label, expected]);
			}
			const nested = db
				.select({ id: nat.id })
				.from(nat)
				.where(
					inArray(
						nat.id,
						db
							.select({ id: nat.id })
							.from(nat)
							.where(inArray(nat.code, [a, b])),
					),
				)
				.orderBy(nat.id)
				.prepare();
			expect((await nested.execute({ a: 'ab', b: 'cd' })).map((r) => r.id)).toEqual([1, 2]);
			const update = db
				.update(nat)
				.set({ code: sql.placeholder('to') })
				.where(inArray(nat.code, [a, b]))
				.prepare();
			try {
				await update.execute({ a: 'ab', b: 'cd', to: 'xy' });
				expect(await client.query(`SELECT id FROM ${table} WHERE code = 'xy' ORDER BY id`)).toEqual([
					{ id: 1 },
					{ id: 2 },
				]);
			} finally {
				await client.query(`UPDATE ${table} SET code = CASE id WHEN 1 THEN 'ab' ELSE 'cd' END WHERE id IN (1, 2)`);
			}
		});

		it(`a selected inArray() or notInArray() of placeholders is true, false or NULL as IN is (${binding})`, async () => {
			const legacyDb = drizzle(client, { binding });
			const nativeDb = native.drizzle(client, { binding });
			for (const [values, list] of [
				[{ a: 'ab', b: 'cd' }, "'ab', 'cd'"],
				[{ a: 'zz', b: null }, "'zz', NULL"],
				[{ a: 'ab', b: null }, "'ab', NULL"],
			] as const) {
				const truth = await client.query<{ m: number | null; n: number | null }>(
					`SELECT (code IN (${list})) m, (code NOT IN (${list})) n FROM ${table} ORDER BY id`,
				);
				const legacyRows = await legacyDb
					.select({ m: inArray(legacy.code, [a, b]), n: notInArray(legacy.code, [a, b]) })
					.from(legacy)
					.orderBy(legacy.id)
					.prepare()
					.execute(values);
				const nativeRows = await nativeDb
					.select({ m: inArray(nat.code, [a, b]), n: notInArray(nat.code, [a, b]) })
					.from(nat)
					.orderBy(nat.id)
					.prepare()
					.execute(values);
				expect([list, legacyRows]).toEqual([list, truth]);
				expect([list, nativeRows]).toEqual([list, truth]);
			}
		});
	}
});

describe('drizzle-cubrid/native prepared queries and streaming (#165)', () => {
	const ROWS = 10_000;
	const big = 9007199254740993n; // 2^53 + 1
	const base = Date.UTC(2024, 1, 29, 23, 59, 58, 123);
	const items = native.cubridTable(name('nstream'), {
		id: native.integer().primaryKey(),
		big: native.bigint({ mode: 'bigint' }).notNull(),
		code: native.char({ length: 4 }).notNull(),
		ts: native.datetime().notNull(),
		tags: native.set({ element: native.varchar({ length: 10 }) }),
		label: native.varchar({ length: 40 }).notNull(),
	});
	const counters = native.cubridTable(name('ncounters'), {
		id: native.integer().primaryKey().autoIncrement(),
		label: native.varchar({ length: 20 }).notNull(),
		n: native.integer().notNull(),
	});
	// Rows whose values compare differently as literals than as typed binds.
	const odd = native.cubridTable(name('nodd'), {
		id: native.integer().primaryKey(),
		c: native.char({ length: 4 }),
		s: native.varchar({ length: 20 }),
		b: native.bigint({ mode: 'bigint' }),
		n: native.double(),
		d: native.datetime(),
	});
	/** Row `id` of items as select() decodes it. */
	const item = (id: number) => ({
		id,
		big: big + BigInt(id),
		code: id % 2 === 0 ? 'ab  ' : 'cd  ',
		ts: new Date(base + id),
		tags: id <= 3 ? ['x', 'y'] : null,
		label: `item ${id}`,
	});
	const collect = async <T>(rows: AsyncIterable<T>): Promise<T[]> => {
		const out: T[] = [];
		for await (const row of rows) out.push(row);
		return out;
	};

	beforeAll(async () => {
		for (const table of [items, counters, odd]) {
			await client.query(createTableSql(table));
			created.push(`"${native.getTableConfig(table).name}"`);
		}
		await client.query(
			`INSERT INTO "${native.getTableConfig(items).name}" ("id", "big", "code", "ts", "label") SELECT ROWNUM, CAST(${big} AS BIGINT) + ROWNUM, CASE WHEN MOD(ROWNUM, 2) = 0 THEN 'ab' ELSE 'cd' END, DATETIME'2024-02-29 23:59:58.123' + ROWNUM, CONCAT('item ', ROWNUM) FROM db_root CONNECT BY LEVEL <= ${ROWS}`,
		);
		await native
			.drizzle(client)
			.update(items)
			.set({ tags: ['x', 'y'] })
			.where(lte(items.id, 3));
		const at = (ms: number) => new Date(Date.UTC(2024, 1, 29, 15, 0, 0, ms));
		await native
			.drizzle(client)
			.insert(odd)
			.values([
				{ id: 1, c: 'ab', s: 'ab', b: 1n, n: 1.5, d: at(1) },
				{ id: 2, c: 'cd', s: 'ab  ', b: -9223372036854775808n, n: -0, d: at(2) },
				{ id: 3, c: null, s: 'x', b: 9223372036854775807n, n: 1e300, d: null },
				{ id: 4, c: 'zz', s: "it's", b: 0n, n: null, d: at(4) },
				{ id: 5, c: null, s: null, b: null, n: 5, d: null },
				{ id: 6, c: '%_', s: '%_', b: 6n, n: 6, d: at(6) },
				{ id: 7, c: 'ef', s: '', b: 7n, n: 7, d: at(7) },
				{ id: 8, c: 'gh', s: '  ', b: 8n, n: 8, d: at(8) },
				{ id: 9, c: 'ij', s: 'back\\slash', b: 9n, n: 9, d: at(9) },
				{ id: 10, c: 'kl', s: '한글😀', b: 10n, n: 10, d: at(10) },
			]);
	}, DDL_TIMEOUT);

	it('reuses a prepared select with different values under both bindings, refusing a missing one before sending', async () => {
		for (const binding of ['prepared', 'literal'] as const) {
			const statements: string[] = [];
			const db = native.drizzle(client, { binding, logger: { logQuery: (query) => statements.push(query) } });
			const page = db
				.select()
				.from(items)
				.where(and(gte(items.id, sql.placeholder('from')), eq(items.code, sql.placeholder('code'))))
				.orderBy(items.id)
				.limit(sql.placeholder('n'))
				.prepare();
			for (let from = 1; from <= 300; from += 7) {
				const first = from % 2 === 0 ? from : from + 1;
				expect(await page.execute({ from, code: 'ab', n: 3 })).toEqual([first, first + 2, first + 4].map(item));
			}
			expect(await page.execute({ from: 9998, code: 'cd', n: 10 })).toEqual([item(9999)]);
			const sent = statements.length;
			await expect(page.execute({ from: 1, code: 'ab' })).rejects.toThrow('No value for placeholder "n" was provided');
			expect(statements).toHaveLength(sent);
		}
	});

	// An autocommit write took up to about 0.6 s on a local 11.4 container, so the
	// statement count is kept small and the test gets a longer timeout.
	it('reuses prepared inserts, $returningId(), updates and deletes', async () => {
		const db = native.drizzle(client);
		const insert = db
			.insert(counters)
			.values({ label: sql.placeholder('label'), n: sql.placeholder('n') })
			.$returningId()
			.prepare();
		const ids: number[] = [];
		for (let i = 0; i < 6; i++) {
			const [row] = await insert.execute({ label: `c${i}`, n: i });
			ids.push(row?.id as number);
		}
		expect(new Set(ids).size).toBe(6);
		expect(await db.select({ id: counters.id }).from(counters).where(eq(counters.label, 'c5'))).toEqual([
			{ id: ids[5] },
		]);
		const bump = db
			.update(counters)
			.set({ n: sql`${counters.n} + ${sql.placeholder('by')}` })
			.where(eq(counters.label, sql.placeholder('label')))
			.prepare();
		// n becomes 100, 1, 102, 3, 104, 5.
		for (let i = 0; i < 6; i += 2) expect(await bump.execute({ by: 100, label: `c${i}` })).toEqual({ affectedRows: 1 });
		const remove = db
			.delete(counters)
			.where(lt(counters.n, sql.placeholder('below')))
			.prepare();
		expect(await remove.execute({ below: 2 })).toEqual({ affectedRows: 1 });
		expect(await remove.execute({ below: 6 })).toEqual({ affectedRows: 2 });
		expect(await db.select({ n: counters.n }).from(counters).orderBy(counters.n)).toEqual([
			{ n: 100 },
			{ n: 102 },
			{ n: 104 },
		]);
		await db.delete(counters);
	}, 120_000);

	it('streams 10,000 rows through one pool connection, decoded as execute() decodes them', async () => {
		const db = native.drizzle(pool, { binding: 'literal' });
		const all = await db.select().from(items).orderBy(items.id);
		expect(all).toHaveLength(ROWS);
		expect([all[0], all[2], all[3], all[ROWS - 1]]).toEqual([item(1), item(3), item(4), item(ROWS)]);
		let n = 0;
		let active: number | undefined;
		for await (const row of db.select().from(items).orderBy(items.id).iterator({}, { fetchSize: 1000 })) {
			expect(row).toEqual(all[n]);
			n++;
			active ??= pool.stats().active;
		}
		expect({ n, active }).toEqual({ n: ROWS, active: 1 });
		expect(pool.stats().active).toBe(0);
		// A set operation streams too, with placeholders in an operand.
		const union = db
			.select({ id: items.id, ts: items.ts })
			.from(items)
			.where(lte(items.id, 2))
			.unionAll(
				db
					.select({ id: items.id, ts: items.ts })
					.from(items)
					.where(gte(items.id, sql.placeholder('from'))),
			)
			.orderBy(items.id);
		expect(await collect(union.iterator({ from: ROWS - 1 }))).toEqual(
			[1, 2, ROWS - 1, ROWS].map((id) => ({ id, ts: item(id).ts })),
		);
	});

	it('filters a stream by bigint, Date and CHAR values, bound or placeholders, under both bindings (#239)', async () => {
		for (const binding of ['prepared', 'literal'] as const) {
			const db = native.drizzle(client, { binding });
			// Under 'prepared' the stream needs the literal opt-in; these values match alike.
			const opt = { literal: true };
			expect(
				await collect(
					db
						.select({ id: items.id })
						.from(items)
						.where(and(eq(items.big, big + 5n), eq(items.ts, new Date(base + 5))))
						.iterator({}, opt),
				),
			).toEqual([{ id: 5 }]);
			const prepared = db
				.select({ id: items.id })
				.from(items)
				.where(
					and(
						inArray(items.code, [sql.placeholder('a'), sql.placeholder('b')]),
						lte(items.id, sql.placeholder('max')),
						gte(items.ts, sql.placeholder('since')),
					),
				)
				.orderBy(items.id)
				.prepare();
			const values = { a: 'ab', b: 'zz', max: 8, since: new Date(base + 3) };
			expect(await prepared.execute(values)).toEqual([{ id: 4 }, { id: 6 }, { id: 8 }]);
			expect(await collect(prepared.iterator(values, opt))).toEqual([{ id: 4 }, { id: 6 }, { id: 8 }]);
			const excluded = db
				.select({ id: items.id })
				.from(items)
				.where(and(notInArray(items.code, [sql.placeholder('a'), sql.placeholder('b')]), lte(items.id, 4)))
				.orderBy(items.id);
			expect(await collect(excluded.iterator({ a: 'ab', b: 'zz' }, opt))).toEqual([{ id: 1 }, { id: 3 }]);
		}
	});

	it('releases the pool connection when the loop breaks, throws or the iterator is returned', async () => {
		const db = native.drizzle(pool, { binding: 'literal' });
		const ids = () => db.select({ id: items.id }).from(items).orderBy(items.id);
		expect(pool.stats().active).toBe(0);
		for await (const row of ids().iterator()) {
			expect(row).toEqual({ id: 1 });
			expect(pool.stats().active).toBe(1);
			break;
		}
		expect(pool.stats().active).toBe(0);
		const boom = new Error('consumer failed');
		await expect(
			(async () => {
				for await (const _ of ids().iterator()) throw boom;
			})(),
		).rejects.toBe(boom);
		expect(pool.stats().active).toBe(0);
		const iterator = ids().iterator();
		// Nothing is taken before the first read.
		expect(pool.stats().active).toBe(0);
		expect(await iterator.next()).toEqual({ value: { id: 1 }, done: false });
		expect(pool.stats().active).toBe(1);
		expect(await iterator.return()).toEqual({ value: undefined, done: true });
		expect(pool.stats().active).toBe(0);
		expect(await db.select({ n: count() }).from(items)).toEqual([{ n: ROWS }]);
	});

	it('runs concurrent streams on a pool, each on a connection of its own', async () => {
		const db = native.drizzle(pool, { binding: 'literal' });
		const streams = [0, 1, 2].map((k) =>
			db
				.select({ id: items.id })
				.from(items)
				.where(eq(sql`mod(${items.id}, 3)`, k))
				.orderBy(items.id)
				.iterator(),
		);
		const counts = [0, 0, 0];
		const open = new Set([0, 1, 2]);
		let peak = 0;
		while (open.size > 0) {
			for (const k of [...open]) {
				const next = await (streams[k] as AsyncGenerator<{ id: number }>).next();
				if (next.done) open.delete(k);
				else {
					expect(next.value.id % 3).toBe(k);
					counts[k] = (counts[k] as number) + 1;
				}
				peak = Math.max(peak, pool.stats().active);
			}
		}
		expect({ counts, peak }).toEqual({ counts: [3333, 3334, 3333], peak: 3 });
		expect(pool.stats().active).toBe(0);
	});

	it('rejects the first read of a stream beyond the pool max with pool-timeout, not a hang', async () => {
		// acquireTimeoutMs also covers opening a new connection, which a busy
		// server can stretch past 1 s: open both connections up front (min: 2,
		// no acquire timeout applies) so only the third stream waits for one.
		const small = createPool({ ...config, timezone: 'utc', max: 2, min: 2, acquireTimeoutMs: 1000 });
		try {
			await vi.waitFor(() => expect(small.stats().idle).toBe(2), { timeout: 20_000, interval: 10 });
			const db = native.drizzle(small, { binding: 'literal' });
			const streams = [0, 1, 2].map(() => db.select({ id: items.id }).from(items).orderBy(items.id).iterator());
			expect((await (streams[0] as AsyncGenerator<{ id: number }>).next()).value).toEqual({ id: 1 });
			expect((await (streams[1] as AsyncGenerator<{ id: number }>).next()).value).toEqual({ id: 1 });
			const started = Date.now();
			const error = await (streams[2] as AsyncGenerator<{ id: number }>).next().catch((e: unknown) => e);
			expect(error).toMatchObject({ kind: 'pool-timeout' });
			expect(Date.now() - started).toBeLessThan(10_000);
			expect(small.stats().active).toBe(2);
			for (const stream of streams) await stream.return(undefined);
			expect(small.stats().active).toBe(0);
		} finally {
			await small.close();
		}
	});

	it('refuses a statement awaited inside the loop on a CubridClient (stream-busy); a pool runs it on another connection', async () => {
		const shared = createClient({ ...config, timezone: 'utc' });
		try {
			const db = native.drizzle(shared, { binding: 'literal' });
			let refused: unknown;
			for await (const _ of db
				.select({ id: items.id })
				.from(items)
				.orderBy(items.id)
				.iterator({}, { consumerTimeout: 200 })) {
				refused = await db
					.select({ id: items.id })
					.from(items)
					.where(eq(items.id, 1))
					.catch((e: unknown) => e);
				break;
			}
			expect(refused).toBeInstanceOf(QueryError);
			expect(refused).toMatchObject({ kind: 'stream-busy' });
			// The stream is closed and the client works.
			expect(await db.select({ id: items.id }).from(items).where(eq(items.id, 2))).toEqual([{ id: 2 }]);
		} finally {
			await shared.close();
		}
		const db = native.drizzle(pool, { binding: 'literal' });
		for await (const row of db.select({ id: items.id }).from(items).orderBy(items.id).iterator()) {
			expect(row).toEqual({ id: 1 });
			expect(await db.select({ id: items.id }).from(items).where(eq(items.id, 5))).toEqual([{ id: 5 }]);
			expect(pool.stats().active).toBe(1);
			break;
		}
		expect(pool.stats().active).toBe(0);
	});

	it('refuses iterator() inside db.transaction() before anything is sent; a stream outside sees only committed rows', async () => {
		const statements: string[] = [];
		const db = native.drizzle(pool, { binding: 'literal', logger: { logQuery: (query) => statements.push(query) } });
		const labels = () =>
			collect(
				db
					.select({ label: counters.label })
					.from(counters)
					.where(inArray(counters.label, ['tx-commit', 'tx-rollback']))
					.iterator(),
			);
		await db.transaction(async (tx) => {
			expect(() => tx.select().from(counters).iterator()).toThrow(
				/iterator\(\) is not supported inside db\.transaction\(\)/,
			);
			expect(statements).toEqual([]);
			await tx.insert(counters).values({ label: 'tx-commit', n: 1 });
			// db streams on another pool connection, outside the transaction.
			expect(await labels()).toEqual([]);
		});
		expect(await labels()).toEqual([{ label: 'tx-commit' }]);
		const refusal = await db
			.transaction(async (tx) => {
				await tx.insert(counters).values({ label: 'tx-rollback', n: 1 });
				tx.select().from(counters).iterator();
			})
			.catch((e: unknown) => e);
		expect(refusal).toMatchObject({ message: expect.stringMatching(/not supported inside db\.transaction\(\)/) });
		expect(await labels()).toEqual([{ label: 'tx-commit' }]);
		expect(pool.stats().active).toBe(0);
		await db.delete(counters);
	});

	it('stops a stream with an AbortSignal and releases its connection', async () => {
		const db = native.drizzle(pool, { binding: 'literal' });
		const reason = new Error('enough');
		const controller = new AbortController();
		let n = 0;
		const error = await (async () => {
			for await (const _ of db.select({ id: items.id }).from(items).iterator({}, { signal: controller.signal })) {
				if (++n === 5) controller.abort(reason);
			}
		})().catch((e: unknown) => e);
		expect({ error, n }).toEqual({ error: reason, n: 5 });
		expect(pool.stats().active).toBe(0);
		const before = pool.stats();
		await expect(
			collect(
				db
					.select({ id: items.id })
					.from(items)
					.iterator({}, { signal: AbortSignal.abort(reason) }),
			),
		).rejects.toBe(reason);
		expect(pool.stats()).toEqual(before);
		expect(await db.select({ n: count() }).from(items)).toEqual([{ n: ROWS }]);
	});

	it('passes a server error through at the first read; a row that fails to decode ends the stream and releases it', async () => {
		const db = native.drizzle(pool, { binding: 'literal' });
		// CUBRID evaluates the result when the statement runs, so its errors come before any row.
		let rows = 0;
		const server = await (async () => {
			for await (const _ of db
				.select({ v: sql<number>`1 / (${items.id} - 5000)` })
				.from(items)
				.iterator()) {
				rows++;
			}
		})().catch((e: unknown) => e);
		expect(server).toBeInstanceOf(QueryError);
		expect(server).toMatchObject({ code: -539 });
		expect(rows).toBe(0);
		expect(pool.stats().active).toBe(0);
		const decode = await (async () => {
			const odd = sql<number>`${items.id}`.mapWith((value: number) => {
				if (value === 500) throw new Error('row 500 cannot be decoded');
				return value;
			});
			for await (const _ of db.select({ v: odd }).from(items).orderBy(items.id).iterator()) rows++;
		})().catch((e: unknown) => e);
		expect(decode).toMatchObject({ message: 'row 500 cannot be decoded' });
		expect(rows).toBe(499);
		expect(pool.stats().active).toBe(0);
	});

	it('sends the values held at prepare() from execute() and iterator() alike when a Date or an array changes afterwards', async () => {
		const db = native.drizzle(pool);
		const since = new Date(base + 10);
		const wanted = [2, 4, 6, 20];
		const prepared = db
			.select({ id: items.id })
			.from(items)
			.where(and(lt(items.ts, since), sql`${items.id} in ${wanted}`))
			.orderBy(items.id)
			.prepare();
		since.setUTCFullYear(1990);
		wanted[0] = 9000;
		wanted.push(8);
		const expected = [{ id: 2 }, { id: 4 }, { id: 6 }];
		expect(await prepared.execute()).toEqual(expected);
		expect(await collect(prepared.iterator({}, { literal: true }))).toEqual(expected);
	});

	it("refuses iterator() under the default binding 'prepared' before anything is sent", async () => {
		const statements: string[] = [];
		const db = native.drizzle(pool, { logger: { logQuery: (query) => statements.push(query) } });
		const before = pool.stats();
		const select = db
			.select({ id: items.id })
			.from(items)
			.where(eq(items.id, sql.placeholder('id')));
		expect(() => select.iterator({ id: 1 })).toThrow(
			/iterator\(\) is refused under binding 'prepared'.*binding: 'literal'.*\{ literal: true \}/,
		);
		expect(() => select.prepare().iterator({ id: 1 })).toThrow(/refused under binding 'prepared'/);
		expect(() => select.prepare().iterator({ id: 1 }, { literal: false })).toThrow(/refused under binding 'prepared'/);
		expect(statements).toEqual([]);
		expect(pool.stats()).toEqual(before);
	});

	it('with { literal: true } under binding prepared, a stream can return other rows than execute(): pinned', async () => {
		const db = native.drizzle(pool);
		const P = sql.placeholder('p');
		const ids = (rows: { id: number }[]) => rows.map((row) => row.id);
		const both = async (where: unknown, values: Record<string, unknown>) => {
			const query = db
				.select({ id: odd.id })
				.from(odd)
				.where(where as never)
				.orderBy(odd.id)
				.prepare();
			return {
				execute: ids(await query.execute(values)),
				stream: ids(await collect(query.iterator(values, { literal: true }))),
			};
		};
		// A NULL inside OR under NOT: typed `c = ?` with NULL is unknown, a literal `c = NULL` is false.
		expect(await both(not(or(eq(odd.c, P), eq(odd.id, 1)) as never), { p: null })).toEqual({
			execute: [],
			stream: [2, 3, 4, 5, 6, 7, 8, 9, 10],
		});
		// LIKE: a typed bind matched values with trailing spaces, a literal does not.
		expect(await both(like(odd.s, P), { p: 'ab' })).toEqual({ execute: [1, 2], stream: [1] });
		expect(await both(like(odd.s, P), { p: '' })).toEqual({ execute: [8], stream: [7] });
	});

	it("under binding 'literal', a stream returns what execute() returns over a matrix of values", async () => {
		const db = native.drizzle(pool, { binding: 'literal' });
		const P = sql.placeholder('p');
		const Q = sql.placeholder('q');
		const strings = ['ab', 'ab  ', "it's", 'back\\slash', "' or 1=1 --", '%_', '', '  ', '한글😀', 'x'];
		const cases: [string, unknown, Record<string, unknown>][] = [];
		for (const v of strings) {
			cases.push([`eq s ${v}`, eq(odd.s, v), {}]);
			cases.push([`eq s placeholder ${v}`, eq(odd.s, P), { p: v }]);
			cases.push([`like s ${v}`, like(odd.s, P), { p: v }]);
			if (v.length <= 4) {
				cases.push([`eq c ${v}`, eq(odd.c, P), { p: v }]);
				cases.push([`in c ${v}`, inArray(odd.c, [P, Q]), { p: v, q: 'zz' }]);
				cases.push([`not in c ${v}`, notInArray(odd.c, [P, Q]), { p: v, q: 'zz' }]);
				cases.push([`not(in) c ${v}`, not(inArray(odd.c, [P, Q])), { p: v, q: 'zz' }]);
			}
		}
		for (const p of [null, undefined, 'ab']) {
			cases.push([`not or c ${p}`, not(or(eq(odd.c, P), eq(odd.id, 1)) as never), { p }]);
			cases.push([`ne s ${p}`, ne(odd.s, P), { p }]);
			cases.push([`in c [${p}, ab]`, inArray(odd.c, [P, Q]), { p, q: 'ab' }]);
			cases.push([`not(in) c [${p}, ab]`, not(inArray(odd.c, [P, Q])), { p, q: 'ab' }]);
		}
		for (const p of [0n, -1n, 9223372036854775807n, -9223372036854775808n, 2n ** 53n + 1n]) {
			cases.push([`eq b ${p}`, eq(odd.b, P), { p }]);
			cases.push([`gt b ${p}`, gt(odd.b, P), { p }]);
		}
		for (const p of [0, -0, 1.5, 1e300, 5e-324]) cases.push([`lt n ${p}`, lt(odd.n, P), { p }]);
		for (const p of [new Date(Date.UTC(2024, 1, 29, 15, 0, 0, 2)), new Date(Date.UTC(1999, 11, 31))]) {
			cases.push([`eq d ${p.toISOString()}`, eq(odd.d, P), { p }]);
			cases.push([`gt d ${p.toISOString()}`, gt(odd.d, P), { p }]);
		}
		const outcome = async (run: () => Promise<unknown>) => {
			try {
				return await run();
			} catch (error) {
				return `${(error as Error).constructor.name}: ${(error as Error).message}`;
			}
		};
		// bigint, Date and -0 survive, so a difference in any of them shows.
		const ser = (value: unknown) =>
			JSON.stringify(value, (_, x) => (typeof x === 'bigint' ? `${x}n` : Object.is(x, -0) ? '-0' : x));
		const isDeepEqual = (a: unknown, b: unknown) => ser(a) === ser(b);
		const differing: unknown[] = [];
		for (const [label, where, values] of cases) {
			const query = db
				.select({ id: odd.id, c: odd.c, s: odd.s, b: odd.b, n: odd.n, d: odd.d })
				.from(odd)
				.where(where as never)
				.orderBy(odd.id);
			const executed = await outcome(() => query.prepare().execute(values));
			const streamed = await outcome(() => collect(query.prepare().iterator(values)));
			const direct = await outcome(() => collect(query.iterator(values)));
			if (!isDeepEqual(executed, streamed) || !isDeepEqual(executed, direct)) {
				differing.push({ label, executed, streamed, direct });
			}
		}
		expect({ cases: cases.length, differing }).toEqual({ cases: cases.length, differing: [] });
		expect(cases.length).toBeGreaterThan(80);
	});
});

// Supported (#272): iterator() on the cubrid-client objects that hold one
// connection, passed to drizzle() directly. The transaction clients (the tx of
// client.transaction() and pool.transaction(), a beginTransactionScope()
// handle) have stream() from cubrid-client 1.5.0; with 1.4, the floor of the
// peer range that the packed floor lane installs, they have none. The
// connection of pool.connection() has stream() from 1.4. The assertions follow
// the installed cubrid-client version; only the cases that end a transaction
// with a stream open need stream() and are registered only from 1.5.0.
describe('iterator() on cubrid-client transaction clients passed to drizzle() (#272)', () => {
	// cubrid-client does not export ./package.json, so the version is read from
	// dirname(require.resolve('cubrid-client'))/../package.json. That assumes the
	// resolved entry is one directory below the package root (dist/index.cjs,
	// true for 1.4.0 through 1.7.1).
	const clientVersion = (
		JSON.parse(
			readFileSync(
				join(dirname(createRequire(import.meta.url).resolve('cubrid-client')), '..', 'package.json'),
				'utf8',
			),
		) as { version: string }
	).version;
	const [major = 0, minor = 0] = clientVersion.split('.').map(Number);
	const txHasStream = major > 1 || (major === 1 && minor >= 5);
	const NO_STREAM =
		'The CUBRID client has no stream() for iterator() (a cubrid-client 1.4 or later client or pool has one; transaction clients have one from 1.5.0)';
	const PREPARED_REFUSED =
		"iterator() is refused under binding 'prepared': iterator() sends its values as SQL literals (cubrid-client 1.4.0, the lowest version this package supports, cannot stream with typed binds), and CUBRID compares some values differently as literals than as typed binds (a NULL inside OR under NOT, trailing spaces in LIKE), so the stream could return other rows than execute(). Create the database with drizzle(client, { binding: 'literal' }) so that execute() and iterator() both send literals, or pass { literal: true } to iterator() to accept literal semantics for this stream (cubrid-lab/cubrid-client#307)";
	const IN_DB_TRANSACTION =
		'iterator() is not supported inside db.transaction(): await the select in the transaction, or stream with db outside it';
	const rows = native.cubridTable(name('n272'), {
		id: native.integer().primaryKey(),
		label: native.varchar({ length: 20 }).notNull(),
	});
	const seeded = [
		{ id: 1, label: 'one' },
		{ id: 2, label: 'two' },
		{ id: 3, label: 'three' },
	];
	type Tx = native.CubridNativeClient;
	/** Each source runs `use` on its connection and ends it as a success would (commit, or release). */
	const sources: { label: string; hasStream: () => boolean; on: (use: (tx: Tx) => Promise<void>) => Promise<void> }[] =
		[
			{ label: 'client.transaction(cb)', hasStream: () => txHasStream, on: (use) => client.transaction(use as never) },
			{ label: 'pool.transaction(cb)', hasStream: () => txHasStream, on: (use) => pool.transaction(use as never) },
			{ label: 'pool.connection()', hasStream: () => true, on: (use) => pool.connection(use as never) },
			{
				label: 'client.beginTransactionScope()',
				hasStream: () => txHasStream,
				on: async (use) => {
					const scope = await client.beginTransactionScope();
					try {
						await use(scope as never);
					} catch (error) {
						await scope.rollback().catch(() => undefined);
						throw error;
					}
					await scope.commit();
				},
			},
		];
	const collect = async <T>(stream: AsyncIterable<T>): Promise<T[]> => {
		const out: T[] = [];
		for await (const row of stream) out.push(row);
		return out;
	};
	/** The error `run` throws synchronously, or undefined. */
	const thrownBy = (run: () => unknown): unknown => {
		try {
			run();
		} catch (error) {
			return error;
		}
		return undefined;
	};
	const expectPlainError = (error: unknown, message: string) => {
		expect(error).toBeInstanceOf(Error);
		expect((error as Error).constructor).toBe(Error);
		expect((error as Error).message).toBe(message);
	};

	beforeAll(async () => {
		await client.query(createTableSql(rows));
		created.push(`"${native.getTableConfig(rows).name}"`);
		await native.drizzle(client).insert(rows).values(seeded);
	}, DDL_TIMEOUT);

	it('runs against a known cubrid-client version', () => {
		console.log(`cubrid-client ${clientVersion}: transaction clients ${txHasStream ? 'have' : 'lack'} stream()`);
		expect(clientVersion).toMatch(/^1\.\d+\.\d+/);
		expect(typeof pool.connection).toBe('function');
		expect(typeof client.beginTransactionScope).toBe('function');
	});

	for (const source of sources) {
		it(`${source.label}: iterator() under the default binding 'prepared' is refused before anything is sent`, async () => {
			const statements: string[] = [];
			await source.on(async (tx) => {
				expect(typeof tx.stream === 'function').toBe(source.hasStream());
				const db = native.drizzle(tx, { logger: { logQuery: (query) => statements.push(query) } });
				const error = thrownBy(() => db.select().from(rows).orderBy(rows.id).iterator());
				// 1.5.0+: the tx has stream(), so the binding refusal is reached; 1.4: no stream().
				expectPlainError(error, source.hasStream() ? PREPARED_REFUSED : NO_STREAM);
				expect(statements).toEqual([]);
				// The connection is untouched.
				expect(await db.select().from(rows).orderBy(rows.id)).toEqual(seeded);
			});
			expect(pool.stats().active).toBe(0);
		});

		it(`${source.label}: iterator({}, { literal: true }) ${source.hasStream() ? 'streams on that connection and closes the cursor on break' : 'is refused for lack of stream()'}`, async () => {
			const statements: string[] = [];
			await source.on(async (tx) => {
				const db = native.drizzle(tx, { logger: { logQuery: (query) => statements.push(query) } });
				const stream = () => db.select().from(rows).orderBy(rows.id).iterator({}, { literal: true });
				if (!source.hasStream()) {
					expectPlainError(thrownBy(stream), NO_STREAM);
					expect(statements).toEqual([]);
					return;
				}
				// The stream reads on the same connection: it sees a row written there
				// and not yet committed.
				// pool.connection() autocommits the insert, so the delete always runs: a
				// leaked row 4 would fail every later assertion and hide this one. The
				// seeded check below proves the delete worked.
				await db.insert(rows).values({ id: 4, label: 'four' });
				try {
					expect(await collect(stream())).toEqual([...seeded, { id: 4, label: 'four' }]);
				} finally {
					await db
						.delete(rows)
						.where(eq(rows.id, 4))
						.catch(() => undefined);
				}
				const seen: unknown[] = [];
				for await (const row of stream()) {
					seen.push(row);
					break;
				}
				expect(seen).toEqual([seeded[0]]);
				// The break closed the cursor: the same connection runs the next
				// statement, and the commit or release below succeeds.
				expect(await db.select().from(rows).orderBy(rows.id)).toEqual(seeded);
				const iterator = stream();
				expect(await iterator.next()).toEqual({ value: seeded[0], done: false });
				expect(await iterator.return(undefined)).toEqual({ value: undefined, done: true });
				expect(await db.select({ id: rows.id }).from(rows).where(eq(rows.id, 2))).toEqual([{ id: 2 }]);
			});
			expect(pool.stats().active).toBe(0);
			expect(await native.drizzle(client).select().from(rows).orderBy(rows.id)).toEqual(seeded);
		});
	}

	// Ending the transaction with a stream open is cubrid-client's contract
	// (1.5.0+): a commit is refused and rolled back, a rollback goes ahead, and
	// either way the stream's next read rejects. Each source ends as asked: a
	// callback returns or throws, a scope calls commit() or rollback().
	const rollBack = new Error('roll back');
	const transactions: {
		label: string;
		end: (use: (tx: Tx) => Promise<void>, outcome: 'commit' | 'rollback') => Promise<void>;
	}[] = [
		{
			label: 'client.transaction(cb)',
			end: (use, outcome) =>
				client.transaction(async (tx) => {
					await use(tx as never);
					if (outcome === 'rollback') throw rollBack;
				}),
		},
		{
			label: 'pool.transaction(cb)',
			end: (use, outcome) =>
				pool.transaction(async (tx) => {
					await use(tx as never);
					if (outcome === 'rollback') throw rollBack;
				}),
		},
		{
			label: 'client.beginTransactionScope()',
			end: async (use, outcome) => {
				const scope = await client.beginTransactionScope();
				try {
					await use(scope as never);
				} catch (error) {
					await scope.rollback().catch(() => undefined);
					throw error;
				}
				await (outcome === 'commit' ? scope.commit() : scope.rollback());
			},
		},
	];
	// Registered only with cubrid-client 1.5.0 or later: the live gate allows no
	// skipped tests, and with 1.4 the tests above already assert the refusal.
	for (const source of txHasStream ? transactions : []) {
		for (const outcome of ['commit', 'rollback'] as const) {
			it(`${source.label}: ${outcome === 'commit' ? 'a commit with an iterator() open is refused and rolls back' : 'a rollback with an iterator() open closes it'} (cubrid-client 1.5.0+)`, async () => {
				const onPool = source.label.startsWith('pool');
				// An idle connection for pool.transaction() to lease, so the total shows whether it came back.
				if (onPool) await pool.query('SELECT 1');
				const total = pool.stats().total;
				let iterator: AsyncGenerator<unknown, void, undefined> | undefined;
				const ended = await source
					.end(async (tx) => {
						const db = native.drizzle(tx);
						await db.insert(rows).values({ id: 5, label: 'five' });
						iterator = db.select().from(rows).orderBy(rows.id).iterator({}, { literal: true });
						expect(await iterator.next()).toEqual({ value: seeded[0], done: false });
					}, outcome)
					.then(
						() => undefined,
						(error: unknown) => error,
					);
				const closed =
					outcome === 'commit'
						? /^Cannot commit while a stream\(\) of this transaction is still open; the transaction was rolled back\./
						: /^The transaction was rolled back while this stream was open; the stream was closed\.$/;
				if (outcome === 'commit') {
					expect(ended).toMatchObject({ name: 'TransactionError' });
					expect((ended as Error).cause).toMatchObject({ message: expect.stringMatching(closed) });
				} else if (source.label.endsWith('Scope()')) {
					expect(ended).toBeUndefined();
				} else {
					expect(ended).toMatchObject({ name: 'TransactionError' });
					expect((ended as Error).cause).toBe(rollBack);
				}
				await expect(iterator?.next()).rejects.toMatchObject({
					name: 'TransactionError',
					message: expect.stringMatching(closed),
				});
				// The insert made in the transaction was rolled back.
				expect(await native.drizzle(client).select().from(rows).orderBy(rows.id)).toEqual(seeded);
				expect(pool.stats().active).toBe(0);
				// pool.transaction() does not return the connection to the pool.
				if (onPool) expect(pool.stats().total).toBe(total - 1);
				// The client's shared connection runs the next statement.
				expect(await native.drizzle(client).select({ id: rows.id }).from(rows).where(eq(rows.id, 2))).toEqual([
					{ id: 2 },
				]);
			});
		}
	}

	for (const [label, source] of [
		['client', () => client],
		['pool', () => pool],
	] as const) {
		for (const [binding, options] of [
			['prepared', undefined],
			['prepared', { literal: true }],
			['literal', undefined],
		] as const) {
			it(`inside db.transaction() on a ${label} (binding '${binding}'${options ? ', { literal: true }' : ''}), iterator() is refused whatever the version`, async () => {
				const statements: string[] = [];
				const db = native.drizzle(source(), { binding, logger: { logQuery: (query) => statements.push(query) } });
				const error = await db
					.transaction(async (tx) => {
						tx.select().from(rows).iterator({}, options);
					})
					.catch((e: unknown) => e);
				expectPlainError(error, IN_DB_TRANSACTION);
				expect(statements).toEqual([]);
				if (label === 'pool') expect(pool.stats().active).toBe(0);
			});
		}
	}
});

// The measurements behind ADR 0009 (#163): what CUBRID does with DDL in a
// transaction that cubrid-client's transaction() owns, on this server version.
describe('DDL in a transaction on CUBRID (#163, ADR 0009)', () => {
	const exists = async (on: { query: CubridClient['query'] }, table: string) =>
		(await on.query(`SELECT class_name FROM db_class WHERE class_name = '${table}'`)).length > 0;
	const columns = async (table: string) =>
		(
			await client.query<{ attr_name: string }>(
				`SELECT attr_name FROM db_attribute WHERE class_name = '${table}' ORDER BY def_order`,
			)
		).map((row) => row.attr_name);
	const indexes = async (table: string) =>
		(
			await client.query<{ index_name: string }>(
				`SELECT index_name FROM db_index WHERE class_name = '${table}' ORDER BY index_name`,
			)
		).map((row) => row.index_name);
	let other: CubridClient;

	beforeAll(() => {
		other = createClient(config);
	});
	afterAll(async () => {
		await other?.close();
	});

	it(
		'a CREATE TABLE is visible only to its own transaction, gone after rollback and kept after commit',
		async () => {
			const table = name('ddl_create');
			await expect(
				client.transaction(async (tx) => {
					await tx.query(`CREATE TABLE ${table} (id INT PRIMARY KEY)`);
					await tx.query(`INSERT INTO ${table} VALUES (1)`);
					expect(await exists(tx, table)).toBe(true);
					// Another session does not see the uncommitted catalog entry (and is not blocked).
					expect(await exists(other, table)).toBe(false);
					throw new Error('roll back');
				}),
			).rejects.toThrow();
			expect(await exists(client, table)).toBe(false);
			expect(await exists(other, table)).toBe(false);

			await client.transaction(async (tx) => {
				await tx.query(`CREATE TABLE ${table} (id INT PRIMARY KEY)`);
				await tx.query(`INSERT INTO ${table} VALUES (1)`);
			});
			created.push(table);
			expect(await exists(other, table)).toBe(true);
			expect(await other.query(`SELECT id FROM ${table}`)).toEqual([{ id: 1 }]);
		},
		DDL_TIMEOUT,
	);

	it(
		'DDL does not commit the DML before it: a rollback undoes both, for every DDL kind migrations use',
		async () => {
			const base = name('ddl_base');
			const dropped = name('ddl_drop');
			await client.query(`CREATE TABLE ${base} (id INT PRIMARY KEY, x INT, s VARCHAR(10))`);
			created.push(base);
			await client.query(`CREATE INDEX ${name('ddl_ix_old')} ON ${base} (s)`);
			await client.query(`CREATE TABLE ${dropped} (id INT)`);
			created.push(dropped);
			await client.query(`INSERT INTO ${base} VALUES (1, 1, 'a')`);
			const before = { columns: await columns(base), indexes: await indexes(base) };
			const statements = [
				`INSERT INTO ${base} VALUES (2, 2, 'b')`,
				`CREATE TABLE ${name('ddl_new')} (id INT)`,
				`ALTER TABLE ${base} ADD COLUMN y VARCHAR(10)`,
				`ALTER TABLE ${base} DROP COLUMN x`,
				`CREATE UNIQUE INDEX ${name('ddl_ux')} ON ${base} (y)`,
				`DROP INDEX ${name('ddl_ix_old')} ON ${base}`,
				`ALTER TABLE ${base} ADD CONSTRAINT ${name('ddl_uq')} UNIQUE (s)`,
				`CREATE VIEW ${name('ddl_v')} AS SELECT id FROM ${base}`,
				`CREATE SERIAL ${name('ddl_serial')}`,
				`DROP TABLE ${dropped}`,
				`RENAME TABLE ${base} TO ${name('ddl_renamed')}`,
			];
			await expect(
				client.transaction(async (tx) => {
					for (const statement of statements) await tx.query(statement);
					expect(await exists(tx, name('ddl_renamed'))).toBe(true);
					expect(await exists(tx, dropped)).toBe(false);
					throw new Error('roll back');
				}),
			).rejects.toThrow();
			expect(await client.query(`SELECT id FROM ${base} ORDER BY id`)).toEqual([{ id: 1 }]);
			expect({ columns: await columns(base), indexes: await indexes(base) }).toEqual(before);
			for (const gone of ['ddl_new', 'ddl_v', 'ddl_renamed']) expect(await exists(client, name(gone))).toBe(false);
			expect(await exists(client, dropped)).toBe(true);
			expect(await client.query(`SELECT name FROM db_serial WHERE name = '${name('ddl_serial')}'`)).toEqual([]);
		},
		DDL_TIMEOUT,
	);

	it(
		'a failed statement leaves the transaction open with the DDL before it (statement-level atomicity)',
		async () => {
			const table = name('ddl_stmt');
			await client.transaction(async (tx) => {
				await tx.query(`CREATE TABLE ${table} (id INT)`);
				await expect(tx.query(`CREATE TABLE ${table} (id INT)`)).rejects.toThrow();
				expect(await exists(tx, table)).toBe(true);
				await tx.query(`INSERT INTO ${table} VALUES (1)`);
			});
			created.push(table);
			expect(await other.query(`SELECT id FROM ${table}`)).toEqual([{ id: 1 }]);
		},
		DDL_TIMEOUT,
	);

	it(
		'outside transaction() the driver autocommits each statement; inside it nothing is committed before the end, and readers of an altered table wait',
		async () => {
			const table = name('ddl_auto');
			// Autocommit (the shared client): another session sees each statement at once.
			await client.query(`CREATE TABLE ${table} (id INT)`);
			created.push(table);
			expect(await exists(other, table)).toBe(true);
			await client.query(`INSERT INTO ${table} VALUES (1)`);
			expect(await other.query(`SELECT id FROM ${table}`)).toEqual([{ id: 1 }]);
			// transaction() turns autocommit off on its own connection until it commits.
			let reader: Promise<unknown> | undefined;
			await client.transaction(async (tx) => {
				await tx.query(`INSERT INTO ${table} VALUES (2)`);
				expect(await other.query(`SELECT id FROM ${table} ORDER BY id`)).toEqual([{ id: 1 }]);
				await tx.query(`ALTER TABLE ${table} ADD COLUMN n INT`);
				// The ALTER holds a schema lock: another session reading the table waits for the commit.
				reader = other.query(`SELECT id, n FROM ${table} ORDER BY id`);
				const state = await Promise.race([
					reader.then(() => 'answered'),
					new Promise((resolve) => setTimeout(() => resolve('waiting'), 1000)),
				]);
				expect(state).toBe('waiting');
			});
			expect(await reader).toEqual([
				{ id: 1, n: null },
				{ id: 2, n: null },
			]);
		},
		DDL_TIMEOUT,
	);
});

describe('drizzle-cubrid/native/migrator on CUBRID (#163)', () => {
	const users = name('mg_users');
	const posts = name('mg_posts');
	const table = name('mg_migrations');
	const usersV1 = native.cubridTable(users, {
		id: native.integer().primaryKey().autoIncrement(),
		name: native.varchar({ length: 50 }).notNull(),
	});
	const postsV1 = native.cubridTable(posts, {
		id: native.integer().primaryKey().autoIncrement(),
		userId: native.integer('user_id').notNull(),
		title: native.varchar({ length: 100 }).notNull(),
		legacy: native.varchar({ length: 10 }),
	});
	// The schema after migrations 1 to 3.
	const usersNow = native.cubridTable(users, {
		id: native.integer().primaryKey().autoIncrement(),
		name: native.varchar({ length: 50 }).notNull(),
		email: native.varchar({ length: 100 }),
		visits: native.bigint({ mode: 'bigint' }).notNull().default(0n),
	});
	const postsNow = native.cubridTable(posts, {
		id: native.integer().primaryKey().autoIncrement(),
		userId: native.integer('user_id').notNull(),
		title: native.varchar({ length: 100 }).notNull(),
	});
	const files: Record<string, string> = {
		'0001_initial.sql': native.generateInitialMigration({ usersV1, postsV1 }),
		'0002_email_and_keys.sql': [
			`ALTER TABLE "${users}" ADD COLUMN "email" VARCHAR(100);`,
			`CREATE UNIQUE INDEX "${name('mg_ux_email')}" ON "${users}" ("email");`,
			`ALTER TABLE "${posts}" ADD CONSTRAINT "${name('mg_fk_user')}" FOREIGN KEY ("user_id") REFERENCES "${users}" ("id");`,
			`CREATE INDEX "${name('mg_ix_title')}" ON "${posts}" ("title");`,
			'',
		].join('\n'),
		'0003_drop_and_seed.sql': [
			`ALTER TABLE "${posts}" DROP COLUMN "legacy";`,
			`DROP INDEX "${name('mg_ix_title')}" ON "${posts}";`,
			`ALTER TABLE "${users}" ADD COLUMN "visits" BIGINT DEFAULT 0 NOT NULL;`,
			`INSERT INTO "${users}" ("name", "email") VALUES ('seed', 'seed@example.com');`,
			'',
		].join('\n'),
	};
	let dir: string;
	const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
	const records = async (migrations = table) =>
		client.query<{ id: number; name: string; checksum: string; applied_at: string }>(
			`SELECT "id", "name", "checksum", TO_CHAR("applied_at", 'YYYY-MM-DD HH24:MI:SS.FF') "applied_at" FROM "${migrations}" ORDER BY "id"`,
		);
	const exists = async (t: string) =>
		(await client.query(`SELECT class_name FROM db_class WHERE class_name = '${t.toLowerCase()}'`)).length > 0;
	const columns = async (t: string) =>
		(
			await client.query<{ attr_name: string }>(
				`SELECT attr_name FROM db_attribute WHERE class_name = '${t}' ORDER BY def_order`,
			)
		).map((row) => row.attr_name);
	const failure = async (promise: Promise<unknown>) => {
		const error = await promise.then(
			() => undefined,
			(e: unknown) => e,
		);
		expect(error).toBeInstanceOf(CubridMigrationError);
		return error as CubridMigrationError;
	};

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), 'dz-live-migrations-'));
		for (const [file, text] of Object.entries(files)) write(file, text);
		// Dropped in reverse: the posts foreign key goes before users.
		created.push(`"${table}"`, `"${table}_lock"`, `"${users}"`, `"${posts}"`, `"${name('mg_after')}"`);
	});
	afterAll(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it('a dry run reports every migration as pending and creates nothing', async () => {
		const plan = await migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table, dryRun: true });
		expect(plan.applied).toEqual([]);
		expect(plan.pending.map((m) => m.fileName)).toEqual(Object.keys(files));
		expect([await exists(table), await exists(`${table}_lock`), await exists(users)]).toEqual([false, false, false]);
	});

	it(
		'applies CREATE, ALTER ADD/DROP COLUMN, index and constraint migrations in order and records them',
		async () => {
			const result = await migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table });
			expect(result.applied.map((m) => m.fileName)).toEqual(Object.keys(files));
			expect(await columns(users)).toEqual(['id', 'name', 'email', 'visits']);
			expect(await columns(posts)).toEqual(['id', 'user_id', 'title']);
			const indexes = await client.query<{ index_name: string; is_unique: string; is_foreign_key: string }>(
				`SELECT index_name, is_unique, is_foreign_key FROM db_index WHERE class_name IN ('${users}', '${posts}') ORDER BY index_name`,
			);
			expect(indexes.map((i) => i.index_name)).toContain(name('mg_ux_email'));
			expect(indexes.map((i) => i.index_name)).toContain(name('mg_fk_user'));
			expect(indexes.map((i) => i.index_name)).not.toContain(name('mg_ix_title'));
			const recorded = await records();
			expect(recorded.map(({ id, name: n, checksum }) => [id, n, checksum])).toEqual(
				result.applied.map((m) => [m.id, m.name, m.checksum]),
			);
			for (const row of recorded) expect(row.applied_at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}$/);
		},
		DDL_TIMEOUT,
	);

	it(
		'round-trips through the native query API on the migrated tables, with their constraints',
		async () => {
			const db = native.drizzle(client);
			const [seed] = await db.select().from(usersNow);
			expect(seed).toEqual({ id: expect.any(Number), name: 'seed', email: 'seed@example.com', visits: 0n });
			const [ann] = await db
				.insert(usersNow)
				.values({ name: 'ann', email: 'ann@example.com', visits: 9n })
				.$returningId();
			await db.insert(postsNow).values({ userId: ann!.id, title: 'hello' });
			const rows = await db
				.select({ name: usersNow.name, visits: usersNow.visits, title: postsNow.title })
				.from(postsNow)
				.innerJoin(usersNow, eq(postsNow.userId, usersNow.id));
			expect(rows).toEqual([{ name: 'ann', visits: 9n, title: 'hello' }]);
			// The unique index of migration 2 and its foreign key are enforced.
			await expect(db.insert(usersNow).values({ name: 'dup', email: 'ann@example.com' })).rejects.toThrow();
			await expect(db.insert(postsNow).values({ userId: 999_999, title: 'orphan' })).rejects.toThrow();
		},
		DDL_TIMEOUT,
	);

	it(
		'a rerun applies nothing and leaves the records as they were',
		async () => {
			const before = await records();
			const result = await migrate(native.drizzle(pool), { migrationsFolder: dir, migrationsTable: table });
			expect(result).toEqual({ applied: [], pending: [], ahead: [] });
			expect(await records()).toEqual(before);
			expect(await client.query(`SELECT COUNT(*) n FROM "${users}" WHERE "name" = 'seed'`)).toEqual([{ n: 1n }]);
		},
		DDL_TIMEOUT,
	);

	it(
		'a failing migration is rolled back whole and can be fixed and applied again',
		async () => {
			const after = name('mg_after');
			write(
				'0004_after.sql',
				`CREATE TABLE "${after}" ("id" INT);\nINSERT INTO "${users}" ("name") VALUES ('in_failed');\nALTER TABLE "${users}" DROP COLUMN "no_such_column";\n`,
			);
			const error = await failure(migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table }));
			expect(error.code).toBe('statement-failed');
			expect(error.migration).toEqual({ id: 4, name: 'after' });
			expect(error.statement).toEqual({
				index: 3,
				line: 3,
				sql: `ALTER TABLE "${users}" DROP COLUMN "no_such_column"`,
			});
			expect(error.cause).toBeInstanceOf(ClientTransactionError);
			expect(error.message).toContain('The driver reports that the transaction was rolled back.');
			expect(error.stack?.startsWith(`CubridMigrationError: ${error.message}`)).toBe(true);
			// Nothing of migration 4 stayed: its table, its row and its record are gone.
			expect(await exists(after)).toBe(false);
			expect(await client.query(`SELECT COUNT(*) n FROM "${users}" WHERE "name" = 'in_failed'`)).toEqual([{ n: 0n }]);
			expect((await records()).map((r) => r.id)).toEqual([1, 2, 3]);

			write('0004_after.sql', `CREATE TABLE "${after}" ("id" INT);\nALTER TABLE "${users}" DROP COLUMN "visits";\n`);
			const fixed = await migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table });
			expect(fixed.applied.map((m) => m.fileName)).toEqual(['0004_after.sql']);
			expect(await exists(after)).toBe(true);
			expect(await columns(users)).toEqual(['id', 'name', 'email']);
		},
		DDL_TIMEOUT,
	);

	it(
		'refuses an edited applied migration and foreign SQL before applying anything',
		async () => {
			const pendingTable = name('mg_pending');
			write('0005_pending.sql', `CREATE TABLE "${pendingTable}" ("id" INT);\n`);
			write('0002_email_and_keys.sql', `${files['0002_email_and_keys.sql']}-- edited after it was applied\n`);
			const drift = await failure(migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table }));
			expect(drift.code).toBe('applied-mismatch');
			expect(drift.issues).toEqual([
				expect.objectContaining({
					file: '0002_email_and_keys.sql',
					message: expect.stringMatching(/changed after it was applied/),
				}),
			]);
			write('0002_email_and_keys.sql', files['0002_email_and_keys.sql']!);

			write('0006_foreign.sql', 'CREATE TABLE `mg_foreign` (`id` INT UNSIGNED) ENGINE=InnoDB;\n');
			const foreign = await failure(migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table }));
			expect(foreign.code).toBe('invalid-sql');
			expect(foreign.issues.map((i) => i.message.split(':')[0])).toEqual([
				'Backtick-quoted identifier `mg_foreign`',
				'Backtick-quoted identifier `id`',
				'UNSIGNED is a MySQL type modifier; CUBRID has no unsigned or zero-filled numeric types',
				'ENGINE= is a MySQL table option; CUBRID has no storage engines',
			]);
			// The valid migration 5 before it was not applied either.
			expect(await exists(pendingTable)).toBe(false);
			expect((await records()).map((r) => r.id)).toEqual([1, 2, 3, 4]);
			rmSync(join(dir, '0005_pending.sql'));
			rmSync(join(dir, '0006_foreign.sql'));
		},
		DDL_TIMEOUT,
	);

	it(
		'an older folder against a database that is ahead applies nothing and reports the newer migrations',
		async () => {
			const older = mkdtempSync(join(tmpdir(), 'dz-live-older-'));
			try {
				for (const file of ['0001_initial.sql', '0002_email_and_keys.sql', '0003_drop_and_seed.sql']) {
					writeFileSync(join(older, file), files[file]!);
				}
				const before = await records();
				const result = await migrate(native.drizzle(client), { migrationsFolder: older, migrationsTable: table });
				expect(result.applied).toEqual([]);
				expect(result.pending).toEqual([]);
				expect(result.ahead.map(({ id, name: n }) => [id, n])).toEqual([[4, 'after']]);
				expect(await records()).toEqual(before);
			} finally {
				rmSync(older, { recursive: true, force: true });
			}
		},
		DDL_TIMEOUT,
	);

	it(
		"ignores another owner's table of the same name as the record table",
		async () => {
			const owner = name('mgown');
			const shared = name('mg_shared');
			const folder = mkdtempSync(join(tmpdir(), 'dz-live-owner-'));
			await client.query(`CREATE USER "${owner}"`);
			try {
				await client.query(`CREATE TABLE "${owner}"."${shared}" ("x" INT)`);
				writeFileSync(join(folder, '0001_one.sql'), `CREATE TABLE "${name('mg_owned')}" ("id" INT);\n`);
				created.push(`"${shared}"`, `"${shared}_lock"`, `"${name('mg_owned')}"`);
				const config = { migrationsFolder: folder, migrationsTable: shared };
				const plan = await migrate(native.drizzle(client), { ...config, dryRun: true });
				expect(plan.pending.map((m) => m.id)).toEqual([1]);
				const result = await migrate(native.drizzle(client), config);
				expect(result.applied.map((m) => m.id)).toEqual([1]);
				expect((await records(shared)).map((r) => r.id)).toEqual([1]);
			} finally {
				rmSync(folder, { recursive: true, force: true });
				await client.query(`DROP TABLE IF EXISTS "${owner}"."${shared}"`);
				await client.query(`DROP USER "${owner}"`);
			}
		},
		DDL_TIMEOUT,
	);

	it(
		'two concurrent migrate() calls apply each migration once',
		async () => {
			const concurrent = name('mg_conc');
			const folder = mkdtempSync(join(tmpdir(), 'dz-live-concurrent-'));
			const tables = [1, 2, 3].map((n) => name(`mg_conc${n}`));
			try {
				tables.forEach((t, index) => {
					writeFileSync(join(folder, `${index + 1}_t${index + 1}.sql`), `CREATE TABLE "${t}" ("id" INT);\n`);
				});
				created.push(`"${concurrent}"`, `"${concurrent}_lock"`, ...tables.map((t) => `"${t}"`));
				const config = { migrationsFolder: folder, migrationsTable: concurrent };
				const [a, b] = await Promise.all([
					migrate(native.drizzle(client), config),
					migrate(native.drizzle(pool), config),
				]);
				expect([...a.applied, ...b.applied].map((m) => m.id).sort()).toEqual([1, 2, 3]);
				expect((await records(concurrent)).map((r) => r.id)).toEqual([1, 2, 3]);
				for (const t of tables) expect(await exists(t)).toBe(true);
			} finally {
				rmSync(folder, { recursive: true, force: true });
			}
		},
		DDL_TIMEOUT,
	);
});

describe('drizzle-cubrid/native indexes and foreign keys on CUBRID (#157)', () => {
	const parentsName = name('fk_parents');
	const childrenName = name('fk_children');
	const pairsName = name('fk_pairs');
	const pairRefsName = name('fk_pair_refs');
	const nodesName = name('fk_nodes');
	const table = name('fk_migrations');
	const ix = (base: string) => name(`fk_${base}`);
	// Declared children first: the generated migration must create parents first.
	const children = native.cubridTable(
		childrenName,
		{
			id: native.integer().primaryKey(),
			parentId: native.integer('parent_id').references(() => parents.id, { onDelete: 'cascade' }),
			editorId: native
				.integer('editor_id')
				.references(() => parents.id, { onDelete: 'set null', onUpdate: 'no action' }),
			code: native.varchar({ length: 10 }).notNull(),
		},
		(t) => [native.index(ix('ix_code')).on(t.code), native.uniqueIndex(ix('ux_parent_code')).on(t.parentId, t.code)],
	);
	const parents = native.cubridTable(
		parentsName,
		{ id: native.integer().primaryKey(), email: native.varchar({ length: 50 }).notNull() },
		(t) => [native.uniqueIndex(ix('ux_email')).on(t.email)],
	);
	const pairs = native.cubridTable(pairsName, { a: native.integer().notNull(), b: native.integer().notNull() }, (t) => [
		native.primaryKey({ columns: [t.a, t.b] }),
	]);
	const pairRefs = native.cubridTable(
		pairRefsName,
		{ id: native.integer().primaryKey(), x: native.integer(), y: native.integer() },
		(t) => [
			native
				.foreignKey({ name: ix('fk_pair'), columns: [t.x, t.y], foreignColumns: [pairs.b, pairs.a] })
				.onDelete('restrict')
				.onUpdate('restrict'),
		],
	);
	const nodes = native.cubridTable(nodesName, {
		id: native.integer().primaryKey(),
		parent: native.integer().references((): native.CubridColumn => nodes.id, { onDelete: 'cascade' }),
	});
	let dir: string;
	const driverError = async (promise: Promise<unknown>) =>
		promise.then(
			() => undefined,
			(e: unknown) => e,
		);
	const showCreate = async (t: string) =>
		(await client.query<Record<string, string>>(`SHOW CREATE TABLE "${t}"`))[0]!['CREATE TABLE']!;

	beforeAll(async () => {
		dir = mkdtempSync(join(tmpdir(), 'dz-live-fk-'));
		writeFileSync(
			join(dir, '0001_initial.sql'),
			native.generateInitialMigration({ children, pairRefs, nodes, parents, pairs }),
		);
		// Dropped in reverse: referencing tables first.
		created.push(
			`"${table}"`,
			`"${table}_lock"`,
			`"${parentsName}"`,
			`"${pairsName}"`,
			`"${nodesName}"`,
			`"${childrenName}"`,
			`"${pairRefsName}"`,
		);
		const result = await migrate(native.drizzle(client), { migrationsFolder: dir, migrationsTable: table });
		expect(result.applied.map((m) => m.fileName)).toEqual(['0001_initial.sql']);
	}, DDL_TIMEOUT);
	afterAll(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it('creates the indexes and foreign keys the schema declares, as the catalog shows them', async () => {
		const indexes = await client.query<{
			class_name: string;
			index_name: string;
			is_unique: string;
			is_foreign_key: string;
		}>(
			`SELECT class_name, index_name, is_unique, is_foreign_key FROM db_index WHERE class_name IN ('${childrenName}', '${parentsName}', '${pairRefsName}', '${nodesName}') AND is_primary_key = 'NO' ORDER BY class_name, index_name`,
		);
		const byName = Object.fromEntries(indexes.map((i) => [i.index_name, i]));
		expect(byName[ix('ix_code')]).toMatchObject({ class_name: childrenName, is_unique: 'NO', is_foreign_key: 'NO' });
		expect(byName[ix('ux_parent_code')]).toMatchObject({ is_unique: 'YES', is_foreign_key: 'NO' });
		expect(byName[ix('ux_email')]).toMatchObject({ class_name: parentsName, is_unique: 'YES' });
		expect(byName[ix('fk_pair')]).toMatchObject({ class_name: pairRefsName, is_foreign_key: 'YES' });
		// Unnamed foreign keys are named by CUBRID: fk_<table>_<columns>.
		expect(byName[`fk_${childrenName}_parent_id`]).toMatchObject({ is_foreign_key: 'YES' });
		expect(byName[`fk_${childrenName}_editor_id`]).toMatchObject({ is_foreign_key: 'YES' });
		expect(byName[`fk_${nodesName}_parent`]).toMatchObject({ is_foreign_key: 'YES' });
		const keys = await client.query<{ key_attr_name: string; key_order: number; asc_desc: string }>(
			`SELECT key_attr_name, key_order, asc_desc FROM db_index_key WHERE class_name = '${childrenName}' AND index_name = '${ix('ux_parent_code')}' ORDER BY key_order`,
		);
		expect(keys).toEqual([
			{ key_attr_name: 'parent_id', key_order: 0, asc_desc: 'ASC' },
			{ key_attr_name: 'code', key_order: 1, asc_desc: 'ASC' },
		]);
		// The referential actions as the server stores them (RESTRICT when unset).
		const childDdl = await showCreate(childrenName);
		expect(childDdl).toMatch(
			new RegExp(
				`FOREIGN KEY +\\(\\[parent_id\\]\\) REFERENCES \\[dba\\.${parentsName}\\] \\(\\[id\\]\\) ON DELETE CASCADE ON UPDATE RESTRICT`,
			),
		);
		expect(childDdl).toMatch(/FOREIGN KEY +\(\[editor_id\]\) REFERENCES .* ON DELETE SET NULL ON UPDATE NO ACTION/);
		// CUBRID keeps a composite key in the referenced primary key's order.
		expect(await showCreate(pairRefsName)).toMatch(
			new RegExp(
				`FOREIGN KEY +\\(\\[y\\], \\[x\\]\\) REFERENCES \\[dba\\.${pairsName}\\] \\(\\[a\\], \\[b\\]\\) ON DELETE RESTRICT ON UPDATE RESTRICT`,
			),
		);
	});

	it('raises a foreign-key-violation ConstraintError for a missing parent and a referenced parent', async () => {
		const db = native.drizzle(client);
		await db.insert(parents).values([
			{ id: 1, email: 'a@example.com' },
			{ id: 2, email: 'b@example.com' },
		]);
		await db.insert(pairs).values({ a: 1, b: 2 });
		const orphan = await driverError(db.insert(children).values({ id: 1, parentId: 99, code: 'x' }));
		expect(orphan).toBeInstanceOf(ConstraintError);
		expect(orphan).toMatchObject({ kind: 'foreign-key-violation', code: -922 });
		// (x, y) references (b, a): (2, 1) matches the pair (a = 1, b = 2), (1, 2) does not.
		await db.insert(pairRefs).values({ id: 1, x: 2, y: 1 });
		expect(await driverError(db.insert(pairRefs).values({ id: 2, x: 1, y: 2 }))).toMatchObject({
			kind: 'foreign-key-violation',
			code: -922,
		});
		const restricted = await driverError(db.delete(pairs));
		expect(restricted).toBeInstanceOf(ConstraintError);
		expect(restricted).toMatchObject({ kind: 'foreign-key-violation', code: -924 });
		expect(await db.select().from(pairs)).toEqual([{ a: 1, b: 2 }]);
	});

	it('applies ON DELETE CASCADE and ON DELETE SET NULL', async () => {
		const db = native.drizzle(client);
		await db.insert(children).values([
			{ id: 10, parentId: 1, editorId: 2, code: 'a' },
			{ id: 11, parentId: 2, editorId: 1, code: 'b' },
		]);
		await db.delete(parents).where(eq(parents.id, 1));
		// Child 10 (parent 1) is deleted; child 11 keeps its row, editor 1 becomes NULL.
		expect(await db.select().from(children).orderBy(children.id)).toEqual([
			{ id: 11, parentId: 2, editorId: null, code: 'b' },
		]);
		await db.insert(nodes).values([{ id: 1 }, { id: 2, parent: 1 }, { id: 3, parent: 2 }]);
		await db.delete(nodes).where(eq(nodes.id, 1));
		expect(await db.select().from(nodes)).toEqual([]);
	});

	it(
		'accepts the keys getTableConfig() accepts and refuses with -272 the ones it refuses',
		async () => {
			const keysName = name('fk_keys');
			const keys = native.cubridTable(
				keysName,
				{
					id: native.integer().primaryKey(),
					e: native.integer().unique(),
					a: native.integer(),
					b: native.integer(),
					f: native.integer(),
					p: native.integer().references(() => parents.id),
				},
				(t) => [
					native.unique().on(t.a, t.b),
					// Named unique constraints on columns that already have one are accepted.
					native.unique(ix('k_c_ab')).on(t.a, t.b),
					native.unique(ix('k_c_e')).on(t.e),
					native.index(ix('k_ba')).on(t.b, t.a),
					native.uniqueIndex(ix('k_u_id')).on(t.id),
					native.uniqueIndex(ix('k_u_e')).on(t.e),
					native.uniqueIndex(ix('k_u_ab')).on(t.a, t.b),
					native.uniqueIndex(ix('k_u_f')).on(t.f),
					native.uniqueIndex(ix('k_u_f2')).on(t.f),
					native.index(ix('k_p')).on(t.p),
					native.index(ix('k_a')).on(t.a),
				],
			);
			created.push(`"${keysName}"`);
			await client.query(createTableSql(keys));
			for (const statement of createIndexSql(keys)) await client.query(statement);
			// Each statement is what a declaration refused by getTableConfig() would emit.
			const refused = [
				`CREATE INDEX "${ix('k_x1')}" ON "${keysName}" ("id")`,
				`CREATE INDEX "${ix('k_x2')}" ON "${keysName}" ("e")`,
				`CREATE INDEX "${ix('k_x3')}" ON "${keysName}" ("a", "b")`,
				`CREATE INDEX "${ix('k_x4')}" ON "${keysName}" ("f")`,
				`CREATE INDEX "${ix('k_x5')}" ON "${keysName}" ("b", "a")`,
				`CREATE UNIQUE INDEX "${ix('k_x6')}" ON "${keysName}" ("p")`,
				`CREATE INDEX "pk_${keysName}_id" ON "${keysName}" ("f", "a")`,
				`CREATE INDEX "U_${keysName}_E" ON "${keysName}" ("f", "a")`,
				`CREATE INDEX "fk_${keysName}_p" ON "${keysName}" ("f", "a")`,
			];
			for (const statement of refused) {
				expect(await driverError(client.query(statement)), statement).toMatchObject({ code: -272 });
			}
			// A repeated column, which getTableConfig() also refuses.
			expect(await driverError(client.query(`CREATE INDEX "${ix('k_x7')}" ON "${keysName}" ("f", "f")`))).toMatchObject(
				{ code: -494 },
			);
		},
		DDL_TIMEOUT,
	);

	it('raises a unique-violation ConstraintError for a unique index', async () => {
		const db = native.drizzle(client);
		const duplicate = await driverError(db.insert(parents).values({ id: 3, email: 'b@example.com' }));
		expect(duplicate).toBeInstanceOf(ConstraintError);
		expect(duplicate).toMatchObject({ kind: 'unique-violation' });
		const composite = await driverError(db.insert(children).values({ id: 12, parentId: 2, code: 'b' }));
		expect(composite).toMatchObject({ kind: 'unique-violation' });
		// A plain index does not constrain.
		await db.insert(children).values({ id: 13, parentId: null, code: 'b' });
		expect((await db.select({ id: children.id }).from(children).orderBy(children.id)).map((r) => r.id)).toEqual([
			11, 13,
		]);
	});
});

describe('drizzle-cubrid/native binary() and varbinary() round-trip Buffer values (#216)', () => {
	const files = native.cubridTable(name('nbinary'), {
		id: native.integer().primaryKey(),
		hash: native.binary({ length: 4 }),
		data: native.varbinary({ length: 8 }),
		parts: native.set({ element: native.varbinary({ length: 2 }) }),
		blocks: native.sequence({ element: native.binary({ length: 2 }) }),
	});
	const quoted = `"${native.getTableConfig(files).name}"`;
	const hex = (value: unknown) => (Buffer.isBuffer(value) ? value.toString('hex') : value);
	const asHex = (row: Record<string, unknown>) =>
		Object.fromEntries(
			Object.entries(row).map(([key, value]) => [key, Array.isArray(value) ? value.map(hex) : hex(value)]),
		);

	beforeAll(async () => {
		await client.query(createTableSql(files));
		created.push(quoted);
	}, DDL_TIMEOUT);

	it('declares BIT(n*8) and BIT VARYING(n*8) columns', async () => {
		const ddl = createTableSql(files);
		expect(ddl).toContain('"hash" BIT(32)');
		expect(ddl).toContain('"data" BIT VARYING(64)');
		expect(ddl).toContain('"parts" SET(BIT VARYING(16))');
		const columns = await client.query<{ attr_name: string; data_type: string; prec: number }>(
			`SELECT attr_name, data_type, prec FROM db_attribute WHERE class_name = ? AND attr_name IN ('hash', 'data') ORDER BY attr_name`,
			[native.getTableConfig(files).name],
		);
		expect(columns).toEqual([
			{ attr_name: 'data', data_type: 'VARBIT', prec: 64 },
			{ attr_name: 'hash', data_type: 'BIT', prec: 32 },
		]);
	});

	it(
		'applies a bytes .default() rendered by createTableSql()',
		async () => {
			const defaults = native.cubridTable(name('nbindefault'), {
				id: native.integer().primaryKey(),
				hash: native.binary({ length: 4 }).default(Buffer.from('ab01', 'hex')),
				data: native.varbinary({ length: 4 }).default(Buffer.from('000f', 'hex')),
			});
			const table = `"${native.getTableConfig(defaults).name}"`;
			await client.query(createTableSql(defaults));
			created.push(table);
			await native.drizzle(client).insert(defaults).values({ id: 1 });
			const [row] = await native.drizzle(client).select().from(defaults);
			expect([hex(row?.hash), hex(row?.data)]).toEqual(['ab010000', '000f']);
		},
		DDL_TIMEOUT,
	);

	for (const [binding, base] of [
		['prepared', 0],
		['literal', 100],
	] as const) {
		describe(`under binding '${binding}'`, () => {
			const db = () => native.drizzle(client, { binding });

			it('writes and reads Buffer values, padding BIT and keeping BIT VARYING lengths', async () => {
				await db()
					.insert(files)
					.values([
						{
							id: base + 1,
							hash: Buffer.from('deadbeef', 'hex'),
							data: Buffer.from('hello'),
							parts: [Buffer.from('01', 'hex'), Buffer.from('0203', 'hex'), null],
							blocks: [Buffer.from('ff', 'hex'), Buffer.from('0a0b', 'hex')],
						},
						{ id: base + 2, hash: Buffer.from('0102', 'hex'), data: new Uint8Array([0, 0, 1]) },
						{ id: base + 3, hash: Buffer.alloc(0), data: null, parts: [], blocks: null },
					]);
				const rows = await db()
					.select()
					.from(files)
					.where(sql`${files.id} between ${base + 1} and ${base + 3}`)
					.orderBy(files.id);
				for (const row of rows) {
					expect(Buffer.isBuffer(row.hash)).toBe(true);
					expect(row.data === null || Buffer.isBuffer(row.data)).toBe(true);
				}
				expect(rows.map(asHex)).toEqual([
					{ id: base + 1, hash: 'deadbeef', data: '68656c6c6f', parts: expect.any(Array), blocks: ['ff00', '0a0b'] },
					{ id: base + 2, hash: '01020000', data: '000001', parts: null, blocks: null },
					{ id: base + 3, hash: '00000000', data: null, parts: [], blocks: null },
				]);
				// SET order is the server's.
				expect([...(rows[0]?.parts ?? [])].map(hex).sort()).toEqual(['01', '0203', null].sort());
			});

			it('matches a binary column with eq() and inArray(), short BIT values included', async () => {
				const select = db().select({ id: files.id }).from(files);
				const inRun = sql`${files.id} between ${base + 1} and ${base + 3}`;
				expect(await select.where(and(inRun, eq(files.hash, Buffer.from('0102', 'hex'))))).toEqual([{ id: base + 2 }]);
				expect(await select.where(and(inRun, eq(files.hash, Buffer.from('01020000', 'hex'))))).toEqual([
					{ id: base + 2 },
				]);
				expect(await select.where(and(inRun, eq(files.data, Buffer.from('hello'))))).toEqual([{ id: base + 1 }]);
				expect(
					await select
						.where(and(inRun, inArray(files.data, [Buffer.from('hello'), Buffer.from('000001', 'hex')])))
						.orderBy(files.id),
				).toEqual([{ id: base + 1 }, { id: base + 2 }]);
			});

			it("updates a value and writes an empty BIT VARYING value with sql`X''`", async () => {
				await db()
					.update(files)
					.set({ data: Buffer.from('cafe', 'hex') })
					.where(eq(files.id, base + 2));
				await db()
					.update(files)
					.set({ data: sql`X''` })
					.where(eq(files.id, base + 3));
				const rows = await db()
					.select({ id: files.id, data: files.data })
					.from(files)
					.where(inArray(files.id, [base + 2, base + 3]))
					.orderBy(files.id);
				expect(rows.map(asHex)).toEqual([
					{ id: base + 2, data: 'cafe' },
					{ id: base + 3, data: '' },
				]);
				expect(Buffer.isBuffer(rows[1]?.data)).toBe(true);
			});

			it('refuses strings, empty BIT VARYING values and values longer than the column before sending', async () => {
				const before = await ids(quoted);
				await expect(
					db()
						.insert(files)
						.values({ id: base + 9, hash: 'cafe' as never }),
				).rejects.toThrow(/BIT\(32\) column value must be a Buffer or Uint8Array, got string "cafe"/);
				await expect(
					db()
						.insert(files)
						.values({ id: base + 9, data: Buffer.alloc(0) }),
				).rejects.toThrow(/BIT VARYING\(64\) column value is empty/);
				await expect(
					db()
						.insert(files)
						.values({ id: base + 9, hash: Buffer.alloc(5) }),
				).rejects.toThrow(/BIT\(32\) column value has 5 bytes, more than the column's 4/);
				await expect(
					db()
						.insert(files)
						.values({ id: base + 9, parts: [Buffer.alloc(3)] }),
				).rejects.toThrow(/BIT VARYING\(16\) column value has 3 bytes/);
				expect(await ids(quoted)).toEqual(before);
			});
		});
	}

	it('streams binary values (literal SQL)', async () => {
		const rows: unknown[] = [];
		const stream = native
			.drizzle(client, { binding: 'literal' })
			.select({ id: files.id, hash: files.hash })
			.from(files)
			.where(eq(files.hash, Buffer.from('deadbeef', 'hex')))
			.orderBy(files.id);
		for await (const row of stream.iterator()) rows.push(asHex(row));
		expect(rows).toEqual([
			{ id: 1, hash: 'deadbeef' },
			{ id: 101, hash: 'deadbeef' },
		]);
	});

	it('the server refuses a longer value only when a dropped byte is not zero, so the codec checks the length', async () => {
		const insert = `INSERT INTO ${quoted} ("id", "hash", "data") VALUES (?, ?, ?)`;
		// BIT(32) is 4 bytes and BIT VARYING(64) 8: one byte too many each.
		const hashOne = Buffer.from('0102030401', 'hex');
		const dataOne = Buffer.from('010203040506070801', 'hex');
		const hashZero = Buffer.from('0102030400', 'hex');
		const dataZero = Buffer.from('010203040506070800', 'hex');
		for (const send of [client.executePrepared.bind(client), client.execute.bind(client)]) {
			await expect(send(insert, [900, hashOne, null])).rejects.toMatchObject({ code: -494 });
			await expect(send(insert, [900, null, dataOne])).rejects.toMatchObject({ code: -494 });
		}
		// Without the codec's check, the trailing zero byte is silently dropped.
		await client.executePrepared(insert, [901, hashZero, dataZero]);
		await client.execute(insert, [902, hashZero, dataZero]);
		const rows = await client.query<{ hash: Buffer; data: Buffer }>(
			`SELECT "hash", "data" FROM ${quoted} WHERE "id" IN (901, 902) ORDER BY "id"`,
		);
		expect(rows.map((row) => [row.hash.toString('hex'), row.data.toString('hex')])).toEqual([
			['01020304', '0102030405060708'],
			['01020304', '0102030405060708'],
		]);
		await client.execute(`DELETE FROM ${quoted} WHERE "id" IN (901, 902)`);
	});
});

describe('drizzle-cubrid native queries as a SELECT-only CUBRID user (#265)', () => {
	// The fixture is a run-unique table, a run-unique user granted SELECT on it
	// only, and a synonym in that user's schema so the unqualified table name of
	// a native table resolves for it. Each object is dropped only if this run
	// created it, and the run stops if one of them already exists.
	const tableName = name('ro_rows');
	const reader = name('ro_user');
	// The fixture owner is the configured suite user; CUBRID stores user names in
	// upper case in its catalog and prints them in lower case in messages.
	const owner = config.user;
	// A fresh random password per run; it is never logged.
	const password = `p${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
	const rows = native.cubridTable(tableName, {
		id: native.integer().primaryKey(),
		label: native.varchar({ length: 20 }).notNull(),
	});
	const seeded = [
		{ id: 1, label: 'alpha' },
		{ id: 2, label: 'beta' },
	];

	// CUBRID reports a missing privilege as -494 with "<verb> is not authorized on
	// <owner>.<table>" in the server's message, which cubrid-client keeps on its
	// cause chain; a parser or client-side refusal carries neither.
	async function expectNotAuthorized(
		write: Promise<unknown>,
		verb: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE',
	): Promise<void> {
		const error = await write.then(
			() => {
				throw new Error(`${verb} as the SELECT-only user succeeded`);
			},
			(reason: unknown) => reason,
		);
		expect(error).toBeInstanceOf(QueryError);
		expect(error).toMatchObject({ code: -494, origin: 'server', outcomeUnknown: false });
		const messages: string[] = [];
		for (let e: unknown = error; e instanceof Error; e = e.cause) messages.push(e.message);
		expect(messages.join('\n')).toContain(`${verb} is not authorized on ${owner.toLowerCase()}.${tableName}`);
	}

	async function exists(sqlText: string, params: unknown[]): Promise<boolean> {
		const [row] = await client.query<{ n: number }>(sqlText, params);
		return Number(row?.n) > 0;
	}

	async function snapshot(): Promise<{ data: unknown[]; columns: unknown[] }> {
		return {
			data: await client.query(`SELECT "id", "label" FROM "${tableName}" ORDER BY "id"`),
			columns: await client.query(
				'SELECT attr_name, data_type, prec, is_nullable FROM db_attribute WHERE class_name = ? AND owner_name = ? ORDER BY def_order',
				[tableName, owner.toUpperCase()],
			),
		};
	}

	it(
		'reads with a parameterized select(); the server refuses insert, update and delete',
		async () => {
			const readerUpper = reader.toUpperCase();
			if (await exists('SELECT COUNT(*) AS n FROM db_user WHERE name = ?', [readerUpper])) {
				throw new Error(`CUBRID user ${reader} already exists; refusing to reuse it`);
			}
			if (await exists('SELECT COUNT(*) AS n FROM db_class WHERE class_name = ?', [tableName])) {
				throw new Error(`A table named ${tableName} already exists; refusing to reuse it`);
			}
			if (await exists('SELECT COUNT(*) AS n FROM db_synonym WHERE synonym_name = ?', [tableName])) {
				throw new Error(`A synonym named ${tableName} already exists; refusing to reuse it`);
			}
			let tableCreated = false;
			let userCreated = false;
			let synonymCreated = false;
			let limited: CubridClient | undefined;
			// Set in finally; rethrown after it, which runs only when the body passed.
			let cleanupError: unknown;
			try {
				await client.query(createTableSql(rows));
				tableCreated = true;
				await client.executePrepared(`INSERT INTO "${tableName}" ("id", "label") VALUES (?, ?), (?, ?)`, [
					1,
					'alpha',
					2,
					'beta',
				]);
				await client.query(`CREATE USER "${reader}" PASSWORD '${password}'`);
				userCreated = true;
				await client.query(`CREATE SYNONYM "${reader}"."${tableName}" FOR "${owner}"."${tableName}"`);
				synonymCreated = true;

				limited = createClient({ ...config, user: reader, password, timezone: 'utc' });
				const db = native.drizzle(limited);
				const [{ user } = { user: '' }] = await limited.query<{ user: string }>('SELECT CURRENT_USER AS "user"');
				expect(user.toUpperCase()).toBe(readerUpper);
				// Before the grant the synonym resolves but the server refuses the read,
				// so the GRANT below is what lets the reader SELECT.
				await expectNotAuthorized(db.select().from(rows).execute(), 'SELECT');

				await client.query(`GRANT SELECT ON "${tableName}" TO "${reader}"`);
				const before = await snapshot();
				expect(before.data).toEqual(seeded);

				const logged: unknown[][] = [];
				const watched = native.drizzle(limited, { logger: { logQuery: (_sql, params) => logged.push(params) } });
				expect(await watched.select().from(rows).where(eq(rows.id, 2))).toEqual([seeded[1]]);
				expect(logged).toEqual([[2]]);
				expect(await db.select().from(rows).orderBy(asc(rows.id))).toEqual(seeded);

				await expectNotAuthorized(db.insert(rows).values({ id: 3, label: 'gamma' }).execute(), 'INSERT');
				await expectNotAuthorized(db.update(rows).set({ label: 'changed' }).where(eq(rows.id, 1)).execute(), 'UPDATE');
				await expectNotAuthorized(db.delete(rows).where(eq(rows.id, 2)).execute(), 'DELETE');

				// The refusals leave the reader's session usable for SELECT.
				expect(await db.select({ label: rows.label }).from(rows).where(eq(rows.id, 1))).toEqual([{ label: 'alpha' }]);
				// The owner's own connection sees the same rows and columns as before.
				expect(await snapshot()).toEqual(before);
			} finally {
				await limited?.close().catch(() => undefined);
				// Every drop is attempted. The first cleanup error is rethrown below the
				// finally, so it never masks a failure of the test body.
				const drops: string[] = [];
				if (synonymCreated) drops.push(`DROP SYNONYM "${reader}"."${tableName}"`);
				if (userCreated) drops.push(`DROP USER "${reader}"`);
				if (tableCreated) drops.push(`DROP TABLE "${tableName}"`);
				for (const drop of drops) {
					try {
						await client.query(drop);
					} catch (error) {
						cleanupError ??= error;
					}
				}
			}
			if (cleanupError !== undefined) throw cleanupError;
			expect(await exists('SELECT COUNT(*) AS n FROM db_user WHERE name = ?', [readerUpper])).toBe(false);
			expect(await exists('SELECT COUNT(*) AS n FROM db_class WHERE class_name = ?', [tableName])).toBe(false);
			expect(await exists('SELECT COUNT(*) AS n FROM db_synonym WHERE synonym_name = ?', [tableName])).toBe(false);
		},
		DDL_TIMEOUT,
	);
});

describe('.autoincrement() and drizzle({ client, ...config }) on CUBRID', () => {
	const current = native.cubridTable(name('nautoinc'), {
		id: native.integer().primaryKey().autoincrement(),
		note: native.varchar({ length: 30 }),
	});
	// The deprecated spelling, kept through 1.x: it must create the same kind of column.
	const deprecated = native.cubridTable(name('nautoinc_old'), {
		id: native.bigint({ mode: 'bigint' }).primaryKey().autoIncrement(),
		note: native.varchar({ length: 30 }),
	});
	const quoted = (table: native.CubridTable) => `"${native.getTableConfig(table).name}"`;

	beforeAll(async () => {
		for (const table of [current, deprecated]) {
			await client.query(createTableSql(table));
			created.push(quoted(table));
		}
	}, DDL_TIMEOUT);

	it('creates AUTO_INCREMENT columns that the server fills, for both spellings', async () => {
		for (const table of [current, deprecated]) {
			const columns = await client.query<{ Field: string; Extra: string }>(`SHOW COLUMNS FROM ${quoted(table)}`);
			expect(columns.map((column) => [column.Field, column.Extra])).toEqual([
				['id', 'auto_increment'],
				['note', ''],
			]);
		}
		const db = native.drizzle({ client });
		expect(await db.insert(current).values({ note: 'a' }).$returningId()).toEqual([{ id: 1 }]);
		expect(await db.insert(current).values({ id: null, note: 'b' })).toEqual({ affectedRows: 1, lastInsertId: 2 });
		expect(await db.insert(deprecated).values({ note: 'c' }).$returningId()).toEqual([{ id: 1n }]);
		expect(await db.select().from(current).orderBy(current.id)).toEqual([
			{ id: 1, note: 'a' },
			{ id: 2, note: 'b' },
		]);
	});

	it('runs a pool with literal binding, relational queries and a transaction through { client, ...config }', async () => {
		const logQuery = vi.fn();
		const db = native.drizzle({ client: pool, binding: 'literal', schema: { current }, logger: { logQuery } });
		expect(db.$client).toBe(pool);
		await db.transaction(async (tx) => {
			await tx.insert(current).values({ note: 'in tx' });
		});
		expect(await db.query.current.findFirst({ where: eq(current.note, 'in tx') })).toEqual({
			id: expect.any(Number),
			note: 'in tx',
		});
		await expect(
			db.transaction(async (tx) => {
				await tx.insert(current).values({ note: 'rolled back' });
				tx.rollback();
			}),
		).rejects.toThrow(TransactionRollbackError);
		expect(await db.select({ n: count() }).from(current).where(eq(current.note, 'rolled back'))).toEqual([{ n: 0 }]);
		// The logger of the config object reached the session.
		expect(logQuery).toHaveBeenCalledWith(expect.stringMatching(/^insert into /), expect.arrayContaining(['in tx']));
	});
});

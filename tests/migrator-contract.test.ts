// The migrator's 1.x stability contract (ADR 0009 status notes, 2026-12-08;
// docs/MIGRATIONS.md#stability-in-1x). The migrator is stable at 1.0: the
// checksum, the record and lock tables, and the set of refusals are frozen for
// every 1.x release, so a database migrated by one 1.x version is read by every
// later one, and a migrations folder that one 1.x version accepts is accepted
// by every later one.
//
// These tests pin those parts with literal values instead of recomputing them
// with the code under test. Two kinds of assertion are mixed here:
// - Frozen by the decision: the checksum vectors, the record- and lock-table
//   DDL and the lock-row update, which inputs are refused (with their error
//   code) and which are accepted. A failure there means a change that needs
//   a drizzle-cubrid 2.0, not a test to update. Adding a case is fine;
//   changing or removing one is not, except to fix a test that was wrong.
// - Guard rails, not frozen: the issue positions (line, column), the part of
//   each message matched, and the exact text and order of the other
//   statements (the lock-row probe, the record reads, the dry run's catalog
//   query). A 1.x release may change them in a reviewed change that says why.
// The error codes and the shape of migrate()'s config and result are pinned
// at the type level in tests/native/migrator.test-d.ts; one 'read committed'
// transaction per migration in tests/migrator.test.ts ("applies pending
// migrations in order with their records").
//
// The values below were checked against drizzle-cubrid 0.4.0, the last 0.x
// release: its migrate(), run on CUBRID 11.4.7, wrote these checksums and sent
// these record- and lock-table statements. The live test "reads the record
// and lock tables that drizzle-cubrid 0.4.0 wrote" in tests/integration.test.ts
// replays them on a real server.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { drizzle } from '../src/native/index';
import { parseMigrationSql } from '../src/native/migration-sql';
import { CubridMigrationError, migrate, readMigrationFiles } from '../src/native/migrator';

const folders: string[] = [];
afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), 'dz-migrator-contract-'));
	folders.push(dir);
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(join(dir, name, '..'), { recursive: true });
		writeFileSync(join(dir, name), text);
	}
	return dir;
}

async function rejection(promise: Promise<unknown>): Promise<CubridMigrationError> {
	const error = await promise.then(
		() => undefined,
		(e: unknown) => e,
	);
	expect(error).toBeInstanceOf(CubridMigrationError);
	return error as CubridMigrationError;
}

describe('migration checksums are frozen for 1.x: SHA-256 vectors', () => {
	// [file bytes as written to disk, checksum migrate() records]. The checksum
	// is the SHA-256 hex of the UTF-8 text after a leading BOM is dropped and
	// CRLF is read as LF; nothing else is normalized.
	const vectors: [string, string, string][] = [
		[
			'LF file (written by 0.4.0)',
			'CREATE TABLE "v040_t" ("id" INT PRIMARY KEY);\n',
			'495889afb262aaea864c4fb87fd228d343d5348b4befe70c605abf1ea4349573',
		],
		[
			'CRLF file (written by 0.4.0): CRLF is read as LF',
			'ALTER TABLE "v040_t" ADD COLUMN "n" INT;\r\n',
			'64587350495896b9f99a65845dfc20a662fc5de58129929ea579bfd7843327f6',
		],
		[
			'the same file with LF',
			'ALTER TABLE "v040_t" ADD COLUMN "n" INT;\n',
			'64587350495896b9f99a65845dfc20a662fc5de58129929ea579bfd7843327f6',
		],
		[
			'a leading UTF-8 byte order mark is dropped',
			'\uFEFFCREATE TABLE "v040_t" ("id" INT PRIMARY KEY);\r\n',
			'495889afb262aaea864c4fb87fd228d343d5348b4befe70c605abf1ea4349573',
		],
		[
			'non-ASCII text is hashed as UTF-8',
			'INSERT INTO "t" ("s") VALUES (\'café ✓\');\n',
			'd3dfacbb4cffa301ce40830152e26cc9c643b882080f3f2250b5a5e86ea56dba',
		],
		['no final line end', 'SELECT 1', 'e004ebd5b5532a4b85984a62f8ad48a81aa3460c1ca07701f386135d72cdecf5'],
		['a final LF', 'SELECT 1;\n', 'b4e0497804e46e0a0b0b8c31975b062152d551bac49c3c2e80932567b4085dcd'],
		['a lone CR is kept', 'SELECT 1;\r', 'de7f0e0c877d54772955e5b0dea83fdb86bd5d30df12d2f6b26630a5173cb241'],
		[
			'trailing blank lines are kept',
			'SELECT 1;\n\n',
			'b7be96acdff36b2dda2ac5d6a8bb06dde6bf9245958dbed5ead9c1a7ed1f22f9',
		],
	];

	it.each(vectors)('%s', async (_, text, checksum) => {
		const [file] = await readMigrationFiles(folder({ '0001_vector.sql': text }));
		expect(file!.checksum).toBe(checksum);
	});
});

/**
 * A stand-in for the native database that logs every statement with its bound
 * values and keeps the record table in memory, enough for migrate() to run.
 */
function loggingDatabase() {
	const log: [string, unknown[]][] = [];
	const records: { id: number; name: string; checksum: string }[] = [];
	let lockRow = false;
	const client = {
		supportsTransactionIsolation: true,
		async query(sql: string, params: unknown[] = []): Promise<unknown[]> {
			log.push([sql.replace(/DATETIME'[^']*'/, "DATETIME'<now>'"), params]);
			if (sql.startsWith('select 1 from')) return lockRow ? [{ 1: 1 }] : [];
			if (sql.startsWith('insert into "__drizzle_cubrid_migrations_lock"')) lockRow = true;
			if (sql.startsWith('select "id", "name", "checksum"')) return records.map((r) => ({ ...r }));
			if (sql.startsWith('insert into "__drizzle_cubrid_migrations" ')) {
				records.push({ id: Number(params[0]), name: String(params[1]), checksum: String(params[2]) });
			}
			return [];
		},
		execute: async () => ({ affectedRows: 0 }),
		async transaction<T>(callback: (tx: typeof client) => Promise<T>): Promise<T> {
			return callback(client);
		},
	};
	return { db: drizzle(client, { binding: 'literal' }), log };
}

describe('the record and lock tables are frozen for 1.x: golden statements', () => {
	const table = '"__drizzle_cubrid_migrations"';
	const lock = '"__drizzle_cubrid_migrations_lock"';
	const createRecordTable = `create table if not exists ${table} ("id" INTEGER NOT NULL PRIMARY KEY, "name" VARCHAR(255) NOT NULL, "checksum" VARCHAR(64) NOT NULL, "applied_at" DATETIME NOT NULL)`;
	const createLockTable = `create table if not exists ${lock} ("id" INTEGER NOT NULL PRIMARY KEY, "generation" BIGINT NOT NULL)`;
	const readRecords = `select "id", "name", "checksum" from ${table} order by "id"`;
	const takeLock = `update ${lock} set "generation" = "generation" + 1 where "id" = 1`;
	const record = `insert into ${table} ("id", "name", "checksum", "applied_at") values (?, ?, ?, DATETIME'<now>')`;
	const create = 'CREATE TABLE "v040_t" ("id" INT PRIMARY KEY);\n';
	const alter = 'ALTER TABLE "v040_t" ADD COLUMN "n" INT;\r\n';
	const createSum = '495889afb262aaea864c4fb87fd228d343d5348b4befe70c605abf1ea4349573';
	const alterSum = '64587350495896b9f99a65845dfc20a662fc5de58129929ea579bfd7843327f6';

	it('a first migrate() creates the tables and the lock row, then applies each migration under the lock', async () => {
		const { db, log } = loggingDatabase();
		await migrate(db, { migrationsFolder: folder({ '0001_create.sql': create, '0002_alter.sql': alter }) });
		// The same statements, in the same order, as drizzle-cubrid 0.4.0 sent.
		expect(log).toEqual([
			[createRecordTable, []],
			[createLockTable, []],
			[`select 1 from ${lock} where "id" = 1`, []],
			[`insert into ${lock} ("id", "generation") values (1, 0)`, []],
			[readRecords, []],
			[takeLock, []],
			[readRecords, []],
			['CREATE TABLE "v040_t" ("id" INT PRIMARY KEY)', []],
			[record, [1, 'create', createSum]],
			[takeLock, []],
			[readRecords, []],
			['ALTER TABLE "v040_t" ADD COLUMN "n" INT', []],
			[record, [2, 'alter', alterSum]],
		]);
	});

	it('a dry run looks the record table up in the catalog, owned by the current user', async () => {
		const { db, log } = loggingDatabase();
		await migrate(db, { migrationsFolder: folder({ '0001_create.sql': create }), dryRun: true });
		expect(log).toEqual([
			[
				'select "class_name" from "db_class" where "class_name" = ? and "owner_name" = upper(current_user)',
				['__drizzle_cubrid_migrations'],
			],
		]);
	});

	it('migrationsTable names the record table and <migrationsTable>_lock the lock table', async () => {
		const { db, log } = loggingDatabase();
		await migrate(db, { migrationsFolder: folder({ '0001_create.sql': create }), migrationsTable: 'App_Migrations' });
		expect(log.slice(0, 2).map(([sql]) => sql)).toEqual([
			createRecordTable.replace(table, '"App_Migrations"'),
			createLockTable.replace(lock, '"App_Migrations_lock"'),
		]);
	});
});

describe('refusals are frozen for 1.x: what is refused stays refused', () => {
	// [SQL, [line, column, a stable part of the message] for each issue]. The
	// corpus pins which input is refused, how many issues it reports and where;
	// the message is matched on the part that names the rule.
	const refused: [string, [number, number, string][]][] = [
		['CREATE TABLE `users` (id INT)', [[1, 14, 'Backtick-quoted identifier `users`']]],
		[
			'CREATE TABLE t (id INT);\n--> statement-breakpoint\nCREATE TABLE u (id INT)',
			[[2, 1, "'--> statement-breakpoint' is drizzle-kit's separator"]],
		],
		['CREATE TABLE t (id INT) /*!50100 PARTITION BY HASH(id) */', [[1, 25, "A '/*! … */' conditional comment"]]],
		['CREATE TABLE t (id INT) # note', [[1, 25, "A '#' comment is MySQL syntax"]]],
		['INSERT INTO t VALUES (?)', [[1, 23, "A '?' parameter"]]],
		['BEGIN', [[1, 1, 'BEGIN controls the transaction']]],
		['START TRANSACTION', [[1, 1, 'START controls the transaction']]],
		['COMMIT', [[1, 1, 'COMMIT controls the transaction']]],
		['ROLLBACK WORK', [[1, 1, 'ROLLBACK controls the transaction']]],
		['SAVEPOINT s1', [[1, 1, 'SAVEPOINT controls the transaction']]],
		['SET TRANSACTION ISOLATION LEVEL 4', [[1, 1, 'SET controls the transaction']]],
		["XA START 'x'", [[1, 1, 'XA controls the transaction']]],
		['USE testdb', [[1, 1, 'USE is a MySQL statement or client command']]],
		['DELIMITER //', [[1, 1, 'DELIMITER is a MySQL statement or client command']]],
		['LOCK TABLES t WRITE', [[1, 1, 'LOCK is a MySQL statement or client command']]],
		['UNLOCK TABLES', [[1, 1, 'UNLOCK is a MySQL statement or client command']]],
		["SET SYSTEM PARAMETERS 'lock_timeout=5'", [[1, 1, 'SET SYSTEM PARAMETERS changes server or session settings']]],
		['ALTER TABLE t ENGINE = InnoDB', [[1, 15, 'ENGINE= is a MySQL table option']]],
		['CREATE TABLE t (id INT) ENGINE=InnoDB', [[1, 25, 'ENGINE= is a MySQL table option']]],
		['CREATE PROCEDURE p() AS BEGIN NULL', [[1, 1, 'CREATE PROCEDURE is not supported in migrations']]],
		[
			'create or replace function f() return int as begin return 1',
			[[1, 1, 'CREATE FUNCTION is not supported in migrations']],
		],
		['CREATE TABLE t (id INT UNSIGNED)', [[1, 24, 'UNSIGNED is a MySQL type modifier']]],
		['CREATE TABLE t (id INT ZEROFILL)', [[1, 24, 'ZEROFILL is a MySQL type modifier']]],
		['CREATE TABLE t (id INT) DEFAULT CHARSET=utf8', [[1, 25, 'DEFAULT CHARSET is a MySQL table option']]],
		['CREATE TABLE t (id INT) DEFAULT CHARACTER SET utf8', [[1, 25, 'DEFAULT CHARACTER is a MySQL table option']]],
		["INSERT INTO t VALUES ('open", [[1, 23, 'Unterminated string literal']]],
		['CREATE TABLE "open (id INT)', [[1, 14, 'Unterminated quoted identifier']]],
		['CREATE TABLE [open (id INT)', [[1, 14, 'Unterminated bracketed identifier']]],
		['CREATE TABLE t (id INT) /* open', [[1, 25, 'Unterminated /* comment']]],
		[
			'CREATE TABLE `open (id INT)',
			[
				[1, 14, 'Backtick-quoted identifier `open (id INT)`'],
				[1, 14, 'Unterminated backtick-quoted identifier'],
			],
		],
	];

	it.each(refused)('refuses %j', (text, expected) => {
		const issues = parseMigrationSql(text).issues.map(({ line, column, message }) => [line, column, message]);
		expect(issues).toEqual(expected.map(([line, column, rule]) => [line, column, expect.stringContaining(rule)]));
	});

	it.each(refused)('readMigrationFiles() refuses %j with invalid-sql, before any database', async (text, expected) => {
		const error = await rejection(readMigrationFiles(folder({ '0001_refused.sql': text })));
		expect(error.code).toBe('invalid-sql');
		expect(error.issues.map(({ file, line, column }) => [file, line, column])).toEqual(
			expected.map(([line, column]) => ['0001_refused.sql', line, column]),
		);
	});

	// [what, files, code, a stable part of each issue's message (or of the error's message when it lists no issue)]
	const refusedFolders: [string, Record<string, string>, string, string[]][] = [
		['no migration file', { 'README.md': 'x' }, 'invalid-folder', ['holds no migration file']],
		[
			'a drizzle-kit folder',
			{ '0000_init.sql': 'CREATE TABLE "a" (id int)', 'meta/_journal.json': '{}' },
			'invalid-folder',
			['is a drizzle-kit migrations folder'],
		],
		[
			'a down migration',
			{ '0001_a.sql': 'SELECT 1', '0002_a.down.sql': 'SELECT 1' },
			'invalid-folder',
			['Down migrations are not supported'],
		],
		[
			'a name that is not <number>_<name>.sql',
			{ '0001_a.sql': 'SELECT 1', 'a.sql': 'SELECT 1' },
			'invalid-folder',
			['Not a migration file name'],
		],
		['a name with a dot', { '0001_a.b.sql': 'SELECT 1' }, 'invalid-folder', ['Not a migration file name']],
		[
			'a first number that is not 1',
			{ '0002_a.sql': 'SELECT 1' },
			'invalid-sequence',
			['The first migration must be number 1, not 2'],
		],
		[
			'a gap',
			{ '0001_a.sql': 'SELECT 1', '0003_b.sql': 'SELECT 1' },
			'invalid-sequence',
			['Migration number 3 follows 1'],
		],
		[
			'a duplicate number',
			{ '0001_a.sql': 'SELECT 1', '1_b.sql': 'SELECT 1' },
			'invalid-sequence',
			['Migration number 1 is also used by'],
		],
		['an empty migration', { '0001_a.sql': '-- nothing yet\n' }, 'invalid-sql', ['The migration has no statement']],
	];

	it.each(refusedFolders)('refuses a folder with %s', async (_, files, code, rules) => {
		const error = await rejection(readMigrationFiles(folder(files)));
		expect(error.code).toBe(code);
		const messages = error.issues.length > 0 ? error.issues.map((issue) => issue.message) : [error.message];
		expect(messages).toEqual(rules.map((rule) => expect.stringContaining(rule)));
	});
});

describe('no new refusal in 1.x: what is accepted stays accepted', () => {
	// CUBRID SQL, including forms that look like MySQL, that 1.0 accepts. A 1.x
	// release must still accept each of them, and split it the same way.
	const accepted: [string, number][] = [
		[
			'CREATE TABLE "t" ("id" INTEGER AUTO_INCREMENT(10, 2) NOT NULL PRIMARY KEY, "engine" VARCHAR(5)) AUTO_INCREMENT = 100 CHARSET utf8 COLLATE utf8_bin',
			1,
		],
		['ALTER TABLE "t" CHANGE COLUMN "engine" "engine" VARCHAR(20)', 1],
		['RENAME TABLE "t" AS "t2"', 1],
		['CREATE OR REPLACE VIEW "v" AS SELECT "id" FROM "t"', 1],
		['CREATE SERIAL "s" START WITH 1', 1],
		['UPDATE "cars" SET "engine" = \'V8\' WHERE "engine" = \'V6\'', 1],
		['CREATE TABLE "t3" AS SELECT "id" FROM "t" WHERE "engine" = 1', 1],
		['INSERT INTO "t" ("s") VALUES (\'why? # not a comment; `not a name` /*! not a hint */ -- nor this\')', 1],
		['INSERT INTO "t" ("s") VALUES (\'C:\\path\\\')', 1],
		['-- a comment with ? and # and `ticks` and COMMIT\n// another; comment\n/* block ? */ SELECT 1', 1],
		['ALTER TABLE "t" ADD CONSTRAINT "fk" FOREIGN KEY ("p") REFERENCES "p" ("id") ON DELETE CASCADE', 1],
		['CREATE UNIQUE INDEX "ux" ON "t" ("s");\nDROP INDEX "ux" ON "t";', 2],
		['DROP TABLE IF EXISTS "t3";\nALTER TABLE "t" DROP COLUMN "s"', 2],
		['TRUNCATE TABLE "t";\nGRANT SELECT ON "t" TO PUBLIC;', 2],
		['CREATE TRIGGER "trg" BEFORE INSERT ON "t" EXECUTE UPDATE "audit" SET "n" = "n" + 1', 1],
		['SELECT [id] FROM [t]', 1],
		['UPDATE "t" SET "begin" = 1, "commit" = 2', 1],
		["CREATE TABLE \"a;b\" (s VARCHAR(10) DEFAULT 'x;y''z', [c;d] INT);;\n;", 1],
	];

	it.each(accepted)('accepts %j', (text, statements) => {
		const parsed = parseMigrationSql(text);
		expect(parsed.issues).toEqual([]);
		expect(parsed.statements).toHaveLength(statements);
	});
});

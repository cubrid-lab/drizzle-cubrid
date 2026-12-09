// The package's export map (ADR 0010): the root entry is the native dialect,
// drizzle-cubrid/native resolves to the very same files (one module instance,
// so one set of classes), and drizzle-cubrid/migrator is drizzle-cubrid/native/migrator.
// 1.0 removed the deprecated 0.x entry drizzle-cubrid/legacy and the root's
// placeholders for 0.x names (ADR 0010, #192). The packed tarball is
// exercised by scripts/packed-exports-smoke.cjs and scripts/packed-live*.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as root from '../src/native/index';
import * as migrator from '../src/native/migrator';
import tsup from '../tsup.config';

const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
const entry = (name: string) => ({
	import: { types: `./dist/${name}.d.ts`, default: `./dist/${name}.js` },
	require: { types: `./dist/${name}.d.cts`, default: `./dist/${name}.cjs` },
});

describe('package.json exports', () => {
	it('has exactly the root, its native alias and the migrator (two paths); no legacy entry (#192)', () => {
		expect(Object.keys(manifest.exports).sort()).toEqual(['.', './migrator', './native', './native/migrator'].sort());
	});

	it('maps the root and drizzle-cubrid/native to the same native build, for ESM, CJS and types', () => {
		expect(manifest.exports['.']).toEqual(entry('index'));
		expect(manifest.exports['./native']).toEqual(manifest.exports['.']);
	});

	it('maps drizzle-cubrid/migrator and drizzle-cubrid/native/migrator to the same files', () => {
		expect(manifest.exports['./native/migrator']).toEqual(entry('native-migrator'));
		expect(manifest.exports['./migrator']).toEqual(manifest.exports['./native/migrator']);
	});

	it('maps every subpath in typesVersions for moduleResolution node10, which ignores exports', () => {
		expect(manifest.typesVersions).toEqual({
			'*': {
				migrator: ['./dist/native-migrator.d.ts'],
				native: ['./dist/index.d.ts'],
				'native/migrator': ['./dist/native-migrator.d.ts'],
			},
		});
		const subpaths = Object.keys(manifest.exports)
			.filter((k) => k !== '.')
			.map((k) => k.slice(2));
		for (const sub of subpaths) {
			expect(manifest.typesVersions['*'][sub]).toEqual([manifest.exports[`./${sub}`].import.types]);
		}
	});

	it('keeps main, module and types on the root entry for tools that ignore exports', () => {
		expect([manifest.main, manifest.module, manifest.types]).toEqual([
			'./dist/index.cjs',
			'./dist/index.js',
			'./dist/index.d.ts',
		]);
	});

	it('builds only the root and the migrator from src/native, with no separate native or legacy bundle', () => {
		const config = Array.isArray(tsup) ? tsup[0] : tsup;
		expect(config.entry).toEqual({
			index: 'src/native/index.ts',
			'native-migrator': 'src/native/migrator.ts',
		});
		expect(config.format).toEqual(['esm', 'cjs']);
		expect(config.dts).toBe(true);
	});

	it('keeps Node 18 as the minimum runtime (ADR 0006)', () => {
		expect(manifest.engines.node).toBe('>=18.0.0');
	});
});

// ADR 0010 decision 4 and its 2026-12-08 status note: 1.0 removes the
// placeholders that 0.3 and 0.4 exported for 0.x names, together with
// CubridRemovedExportError and the RemovedFromRoot type, so these names are
// unknown exports of the root, as mysqlEnum always was.
describe('root entry without 0.x placeholders (#192)', () => {
	const removed = [
		'CubridRemovedExportError',
		'cubridSet',
		'cubridMultiset',
		'cubridSequence',
		'customType',
		'tinyint',
		'mediumint',
		'serial',
		'year',
		'real',
		'text',
		'tinytext',
		'mediumtext',
		'longtext',
		'CubridPreparedQuery',
	];

	it('does not export any removed 0.x name', () => {
		expect(removed.filter((name) => name in root)).toEqual([]);
	});

	it('keeps the native names and drizzle-orm operators that 0.x code imports from the root', () => {
		for (const name of [
			'drizzle',
			'cubridTable',
			'int',
			'integer',
			'varchar',
			'set',
			'multiset',
			'sequence',
			'eq',
			'sql',
		]) {
			expect(typeof (root as Record<string, unknown>)[name]).toBe('function');
		}
	});
});

// The run-time names of each entry (docs/NATIVE_API.md, What SemVer covers).
// From 1.0.0, removing or renaming one of them needs a 2.0; adding one is a
// minor release and adds it here. Type-only exports have no run-time name and
// are checked by the type-level tests and scripts/packed-types-check.mjs.
describe('the names each entry exports at run time', () => {
	it('drizzle-cubrid (and drizzle-cubrid/native)', () => {
		expect(Object.keys(root).sort()).toEqual(
			[
				'CubridAutoIncrementBuilder',
				'CubridBigInt',
				'CubridBigIntBuilder',
				'CubridBigIntNumber',
				'CubridBigIntNumberBuilder',
				'CubridBinary',
				'CubridBinaryBuilder',
				'CubridBoolean',
				'CubridBooleanBuilder',
				'CubridChar',
				'CubridCharBuilder',
				'CubridCollection',
				'CubridCollectionBuilder',
				'CubridColumn',
				'CubridColumnBuilder',
				'CubridDatabase',
				'CubridDelete',
				'CubridDialect',
				'CubridDouble',
				'CubridDoubleBuilder',
				'CubridFloat',
				'CubridFloatBuilder',
				'CubridForeignKey',
				'CubridIndex',
				'CubridInsert',
				'CubridInsertBuilder',
				'CubridInsertReturningId',
				'CubridInteger',
				'CubridIntegerBuilder',
				'CubridMonetary',
				'CubridMonetaryBuilder',
				'CubridNumeric',
				'CubridNumericBuilder',
				'CubridNumericNumber',
				'CubridNumericNumberBuilder',
				'CubridPreparedRelationalQuery',
				'CubridPreparedSelect',
				'CubridPreparedWrite',
				'CubridPrimaryKey',
				'CubridQueryBuilder',
				'CubridRelationalQuery',
				'CubridRelationalQueryBuilder',
				'CubridSelect',
				'CubridSelectBuilder',
				'CubridSession',
				'CubridSetOperation',
				'CubridSetOperationSource',
				'CubridSmallInt',
				'CubridSmallIntBuilder',
				'CubridString',
				'CubridStringBuilder',
				'CubridTable',
				'CubridTemporalDate',
				'CubridTemporalDateBuilder',
				'CubridTemporalString',
				'CubridTemporalStringBuilder',
				'CubridTransaction',
				'CubridTransactionRollbackError',
				'CubridTransactionScope',
				'CubridUniqueConstraint',
				'CubridUpdate',
				'CubridUpdateBuilder',
				'CubridVarbinary',
				'CubridVarbinaryBuilder',
				'CubridVarchar',
				'CubridVarcharBuilder',
				'and',
				'asc',
				'avg',
				'bigint',
				'binary',
				'boolean',
				'char',
				'collectionLiteralSql',
				'count',
				'cubridTable',
				'date',
				'datetime',
				'decimal',
				'desc',
				'double',
				'drizzle',
				'eq',
				'except',
				'exceptAll',
				'float',
				'foreignKey',
				'generateInitialMigration',
				'getTableConfig',
				'gt',
				'gte',
				'index',
				'int',
				'integer',
				'intersect',
				'intersectAll',
				'lt',
				'lte',
				'max',
				'min',
				'monetary',
				'multiset',
				'ne',
				'not',
				'numeric',
				'or',
				'placeholder',
				'primaryKey',
				'quoteIdentifier',
				'sequence',
				'set',
				'smallint',
				'sql',
				'string',
				'sum',
				'time',
				'timestamp',
				'union',
				'unionAll',
				'unique',
				'uniqueIndex',
				'varbinary',
				'varchar',
			].sort(),
		);
	});

	it('drizzle-cubrid/migrator (and drizzle-cubrid/native/migrator)', () => {
		expect(Object.keys(migrator).sort()).toEqual(['CubridMigrationError', 'migrate', 'readMigrationFiles']);
	});
});

// Offline smoke test of an installed drizzle-cubrid tarball's CommonJS and ESM
// exports, run on Node 18 by CI and the release gate. Copy it into the
// consumer project first, so require() and import() resolve from there.
//
// Export layout (ADR 0010): drizzle-cubrid is the CUBRID-native API and
// drizzle-cubrid/native is the same module; drizzle-cubrid/migrator and
// drizzle-cubrid/native/migrator are the same module. 1.0 removed the
// deprecated 0.x entry drizzle-cubrid/legacy and the root's placeholders for
// 0.x names (#192).
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const warnings = [];
process.on('warning', (warning) => warnings.push(warning));
// process.emitWarning() dispatches on the next tick.
const settle = () => new Promise((resolve) => setImmediate(resolve));

(async () => {
	// The root entry is the native API, and drizzle-cubrid/native is the very same module.
	const rootCjs = require('drizzle-cubrid');
	const rootEsm = await import('drizzle-cubrid');
	const nativeCjs = require('drizzle-cubrid/native');
	const nativeEsm = await import('drizzle-cubrid/native');
	assert.equal(rootCjs, nativeCjs, 'require: drizzle-cubrid/native must be the root module');
	assert.equal(rootEsm, nativeEsm, 'import: drizzle-cubrid/native must be the root module');
	for (const name of ['cubridTable', 'drizzle', 'CubridDatabase', 'CubridTable', 'CubridSession', 'integer', 'set']) {
		assert.equal(rootCjs[name], nativeCjs[name], `require: ${name} differs between the root and /native`);
		assert.equal(rootEsm[name], nativeEsm[name], `import: ${name} differs between the root and /native`);
	}
	for (const api of [rootCjs, rootEsm]) {
		assert.equal(typeof api.drizzle, 'function');
		assert.equal(typeof api.cubridTable, 'function');
		const table = api.cubridTable('node18_native_smoke', {
			id: api.integer().primaryKey().autoincrement(),
			old: api.integer().autoIncrement(),
			big: api.bigint({ mode: 'bigint' }),
			tags: api.set({ element: api.varchar({ length: 10 }) }),
		});
		assert.equal(table.id.name, 'id');
		// .autoincrement() and its deprecated alias .autoIncrement() declare the same column.
		assert.equal(table.id.autoIncrement, true);
		assert.equal(table.old.autoIncrement, true);
		// drizzle({ client, ...config }) is drizzle(client, config); nothing runs until a query.
		const client = { query: async () => [], queryPrepared: async () => [] };
		assert.equal(api.drizzle({ client }).$client, client);
		assert.equal(api.drizzle({ client, binding: 'literal' }, undefined).$client, client);
		assert.equal(api.drizzle(client).$client, client);
		assert.throws(() => api.drizzle({ client, connection: 'cubrid://localhost' }), TypeError);
		assert.equal(table.big.mapFromDriverValue(9223372036854775807n), 9223372036854775807n);
		assert.equal(table.tags.getSQLType(), 'SET(VARCHAR(10))');
		// A table built through the root is a table of drizzle-cubrid/native's class.
		assert.ok(table instanceof (api === rootCjs ? nativeCjs : nativeEsm).CubridTable);
		// Drizzle's operators, as the 0.x root exported them.
		const orm = api === rootCjs ? require('drizzle-orm') : await import('drizzle-orm');
		assert.equal(api.eq, orm.eq);
		assert.equal(api.sql, orm.sql);
		// The 0.3/0.4 placeholders for 0.x names and their error class are gone.
		for (const name of ['cubridSet', 'serial', 'text', 'CubridPreparedQuery', 'CubridRemovedExportError']) {
			assert.equal(api[name], undefined, `${name} must not be exported by the root`);
		}
	}
	// Native migrator entry (#163), under both of its paths: one module.
	const fs = require('node:fs');
	const os = require('node:os');
	const path = require('node:path');
	assert.equal(require('drizzle-cubrid/migrator'), require('drizzle-cubrid/native/migrator'));
	assert.equal(await import('drizzle-cubrid/migrator'), await import('drizzle-cubrid/native/migrator'));
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'node18-migrations-'));
	try {
		fs.writeFileSync(path.join(folder, '0001_init.sql'), 'CREATE TABLE "node18_smoke" ("id" INT);\n');
		for (const api of [require('drizzle-cubrid/migrator'), await import('drizzle-cubrid/migrator')]) {
			assert.equal(typeof api.migrate, 'function');
			const [file] = await api.readMigrationFiles(folder);
			assert.deepEqual([file.id, file.name, file.statements.length, file.checksum.length], [1, 'init', 1, 64]);
		}
		const table = rootCjs.cubridTable('node18_migration_smoke', { id: rootCjs.integer().primaryKey() });
		assert.match(rootCjs.generateInitialMigration([table]), /CREATE TABLE "node18_migration_smoke"/);
	} finally {
		fs.rmSync(folder, { recursive: true, force: true });
	}
	await settle();
	assert.deepEqual(
		warnings.map((w) => w.code ?? w.name),
		[],
		'loading the root, /native and the migrator must emit no warning',
	);

	// The removed 0.x entry is not exported: Node refuses it for require() and import().
	assert.throws(
		() => require('drizzle-cubrid/legacy'),
		(error) => error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED',
	);
	await assert.rejects(import('drizzle-cubrid/legacy'), (error) => error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED');

	// No deprecation on load, in a fresh process.
	const node = (flags, code) =>
		spawnSync(process.execPath, [...flags, '-e', code], { cwd: process.cwd(), encoding: 'utf8' });
	const quiet = node(['--throw-deprecation'], "require('drizzle-cubrid'); require('drizzle-cubrid/native');");
	assert.equal(quiet.status, 0, quiet.stderr);
	assert.equal(quiet.stderr, '');

	console.log(`Node ${process.version} packed CJS and ESM consumer assertions passed`);
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});

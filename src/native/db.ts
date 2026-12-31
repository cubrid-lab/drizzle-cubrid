// `drizzle()` for drizzle-cubrid/native (#160).

import { DefaultLogger, type Logger, TransactionRollbackError } from 'drizzle-orm';
import { entityKind, is } from 'drizzle-orm/entity';
import {
	createTableRelationsHelpers,
	type ExtractTablesWithRelations,
	extractTablesRelationalConfig,
	type RelationalSchemaConfig,
	type TableRelationalConfig,
	type TablesRelationalConfig,
} from 'drizzle-orm/relations';
import type { SQLWrapper } from 'drizzle-orm/sql/sql';
import { Table } from 'drizzle-orm/table';
import type { DrizzleTypeError } from 'drizzle-orm/utils';
import { CubridDialect } from './dialect.js';
import { CubridDelete, CubridInsertBuilder, CubridUpdateBuilder } from './dml.js';
import { CubridRelationalQueryBuilder } from './relational.js';
import { CubridSelectBuilder, type CubridSelectedFields } from './select.js';

export type { CubridSelectedFields };

import {
	type CubridBinding,
	type CubridNativeClient,
	type CubridRelationalReads,
	CubridSession,
	type CubridTransactionConfig,
} from './session.js';
import { CubridTable } from './table.js';

function assertTable(table: unknown, method: string): asserts table is CubridTable {
	if (!(table instanceof CubridTable)) throw new TypeError(`${method} needs a drizzle-cubrid/native table`);
}

export interface CubridDrizzleConfig<TSchema extends Record<string, unknown> = Record<string, never>> {
	/**
	 * `true` logs every statement with Drizzle's `DefaultLogger` (`console.log`).
	 * Statements are logged with their bound values, unredacted; a custom
	 * `Logger` receives them as `logQuery(sql, params)`.
	 */
	logger?: boolean | Logger;
	/** How values reach the server: `'prepared'` (typed binds, default) or `'literal'`. */
	binding?: CubridBinding;
	/** Native tables and Drizzle `relations()`, for `db.query` (relational queries). */
	schema?: TSchema;
	/**
	 * How a relational query with `with` runs its statements outside
	 * `db.transaction()`: `'snapshot'` (default), `'client'` or `'separate'`;
	 * see docs/NATIVE_API.md.
	 */
	relationalReads?: CubridRelationalReads;
}

/** `db.query`: a relational query builder per table of the schema given to `drizzle()`. */
export type CubridRelationalQueries<
	TFullSchema extends Record<string, unknown>,
	TSchema extends TablesRelationalConfig,
> =
	TFullSchema extends Record<string, never>
		? DrizzleTypeError<'Seems like the schema generic is missing - did you forget to add it to your DB type?'>
		: { [K in keyof TSchema]: CubridRelationalQueryBuilder<TSchema, TSchema[K]> };

export class CubridDatabase<
	TFullSchema extends Record<string, unknown> = Record<string, never>,
	TSchema extends TablesRelationalConfig = ExtractTablesWithRelations<TFullSchema>,
> {
	static readonly [entityKind]: string = 'CubridNativeDatabase';

	private readonly dialect: CubridDialect;

	/** Relational queries (`db.query.users.findMany({ with: … })`); needs `drizzle(client, { schema })`. */
	readonly query: CubridRelationalQueries<TFullSchema, TSchema>;

	constructor(
		protected readonly session: CubridSession,
		protected readonly schema?: RelationalSchemaConfig<TSchema>,
	) {
		this.dialect = new CubridDialect({ binding: session.binding });
		const query: Record<string, CubridRelationalQueryBuilder<TSchema, TableRelationalConfig>> = {};
		if (schema) {
			for (const [key, tableConfig] of Object.entries(schema.schema)) {
				query[key] = new CubridRelationalQueryBuilder(session, this.dialect, schema, tableConfig);
			}
		}
		this.query = query as CubridRelationalQueries<TFullSchema, TSchema>;
	}

	/** `select()` reads every column of the source; `select({ ... })` the given fields. */
	select(): CubridSelectBuilder<undefined>;
	select<TSelection extends CubridSelectedFields>(fields: TSelection): CubridSelectBuilder<TSelection>;
	select(fields?: CubridSelectedFields): CubridSelectBuilder<CubridSelectedFields | undefined> {
		return new CubridSelectBuilder(this.session, this.dialect, fields, false);
	}

	/** `SELECT DISTINCT`. */
	selectDistinct(): CubridSelectBuilder<undefined>;
	selectDistinct<TSelection extends CubridSelectedFields>(fields: TSelection): CubridSelectBuilder<TSelection>;
	selectDistinct(fields?: CubridSelectedFields): CubridSelectBuilder<CubridSelectedFields | undefined> {
		return new CubridSelectBuilder(this.session, this.dialect, fields, true);
	}

	/** `INSERT INTO table`: continue with `values()` or `select()`. */
	insert<TTable extends CubridTable>(table: TTable): CubridInsertBuilder<TTable> {
		assertTable(table, 'insert()');
		return new CubridInsertBuilder(table, this.session, this.dialect);
	}

	/** `UPDATE table`: continue with `set()`. */
	update<TTable extends CubridTable>(table: TTable): CubridUpdateBuilder<TTable> {
		assertTable(table, 'update()');
		return new CubridUpdateBuilder(table, this.session, this.dialect);
	}

	/** `DELETE FROM table`; without `where()` it deletes every row. */
	delete<TTable extends CubridTable>(table: TTable): CubridDelete<TTable> {
		assertTable(table, 'delete()');
		return new CubridDelete(this.session, this.dialect, table);
	}

	/**
	 * Runs a raw statement and returns its rows as cubrid-client returns them
	 * (objects keyed by column label), without decoding. Values in `sql`
	 * templates are bound like any other statement's.
	 */
	execute<TRow = Record<string, unknown>>(query: SQLWrapper | string): Promise<TRow[]> {
		const statement = typeof query === 'string' ? { sql: query, params: [] } : this.dialect.sqlToQuery(query);
		return this.session.rawRows(statement.sql, statement.params) as Promise<TRow[]>;
	}

	/**
	 * Runs `transaction` on a connection cubrid-client's `transaction()` owns,
	 * so every statement of `tx` belongs to it while statements of `db` stay
	 * outside. Commits when the callback resolves and resolves to its value;
	 * rolls back when it rejects and rejects with its error. A failed commit
	 * is cubrid-client's error, unchanged. `config.isolationLevel` is applied
	 * before the transaction starts.
	 */
	transaction<T>(
		transaction: (tx: CubridTransaction<TFullSchema, TSchema>) => Promise<T>,
		config?: CubridTransactionConfig,
	): Promise<T> {
		return this.session.transaction((session) => transaction(new CubridTransaction(session, this.schema)), config);
	}
}

/**
 * `tx.rollback()` throws it to roll back the transaction (or, in a nested
 * transaction, to its savepoint); `transaction()` then rejects with it. It is
 * Drizzle's `TransactionRollbackError`, so `instanceof` checks for either work.
 */
export class CubridTransactionRollbackError extends TransactionRollbackError {
	static override readonly [entityKind]: string = 'CubridNativeTransactionRollbackError';
}

/**
 * The `tx` of a native transaction: a database bound to the transaction's
 * connection. It refuses every statement once its callback has settled.
 */
export class CubridTransaction<
	TFullSchema extends Record<string, unknown> = Record<string, never>,
	TSchema extends TablesRelationalConfig = ExtractTablesWithRelations<TFullSchema>,
> extends CubridDatabase<TFullSchema, TSchema> {
	static override readonly [entityKind]: string = 'CubridNativeTransaction';

	/**
	 * A nested transaction: `SAVEPOINT "spN"`, and `ROLLBACK TO SAVEPOINT` when
	 * the callback rejects, which leaves the enclosing transaction's earlier
	 * work in place. The error is rethrown, so catch it to go on. It takes no
	 * config: the isolation level belongs to the outermost transaction.
	 */
	override transaction<T>(
		transaction: (tx: CubridTransaction<TFullSchema, TSchema>) => Promise<T>,
		config?: never,
	): Promise<T> {
		if (config !== undefined) {
			return Promise.reject(
				new Error('A nested transaction takes no config; set isolationLevel on the outermost transaction'),
			);
		}
		return this.session.savepoint((session) => transaction(new CubridTransaction(session, this.schema)));
	}

	/** Rolls back this transaction (or nested transaction) by throwing `CubridTransactionRollbackError`. */
	rollback(): never {
		this.session.assertActive();
		throw new CubridTransactionRollbackError();
	}
}

/** The relational config of `schema`, refusing tables that are not native. */
function relationalSchema<TSchema extends TablesRelationalConfig>(
	schema: Record<string, unknown>,
): RelationalSchemaConfig<TSchema> {
	for (const [key, value] of Object.entries(schema)) {
		if (is(value, Table) && !(value instanceof CubridTable)) {
			throw new TypeError(`schema.${key} is not a drizzle-cubrid/native table`);
		}
	}
	const tables = extractTablesRelationalConfig<TSchema>(schema, createTableRelationsHelpers);
	return { fullSchema: schema, schema: tables.tables, tableNamesMap: tables.tableNamesMap };
}

/**
 * A native database over a cubrid-client client or pool (experimental), as
 * `drizzle(client, config?)` or, like drizzle-orm's drivers,
 * `drizzle({ client, ...config })`. drizzle-cubrid takes no connection URL
 * or options: create the client with cubrid-client.
 * With the default `binding: 'prepared'` the client needs `queryPrepared()`.
 * `config.schema` (tables and `relations()`) enables `db.query`.
 *
 * An argument with a `query()` function is a client, so a config object must
 * not have one. `{ client, connection }` is refused: pass only the client.
 */
export function drizzle<
	TClient extends CubridNativeClient,
	TSchema extends Record<string, unknown> = Record<string, never>,
>(config: CubridDrizzleConfig<TSchema> & { client: TClient }): CubridDatabase<TSchema> & { $client: TClient };
// Last, so `Parameters<typeof drizzle>` stays the positional form for wrappers.
export function drizzle<
	TClient extends CubridNativeClient,
	TSchema extends Record<string, unknown> = Record<string, never>,
>(client: TClient, config?: CubridDrizzleConfig<TSchema>): CubridDatabase<TSchema> & { $client: TClient };
export function drizzle<
	TClient extends CubridNativeClient,
	TSchema extends Record<string, unknown> = Record<string, never>,
>(
	clientOrConfig: TClient | (CubridDrizzleConfig<TSchema> & { client: TClient }),
	secondConfig?: CubridDrizzleConfig<TSchema>,
): CubridDatabase<TSchema> & { $client: TClient } {
	// A client has query(); any other object is drizzle-orm's `{ client, ...config }` form, or a refused one.
	const settings =
		typeof clientOrConfig === 'object' &&
		clientOrConfig !== null &&
		typeof (clientOrConfig as { query?: unknown }).query !== 'function'
			? (clientOrConfig as Record<string, unknown>)
			: undefined;
	if (settings && 'connection' in settings) {
		throw new TypeError(
			'drizzle-cubrid takes a cubrid-client client or pool, not connection settings: pass drizzle({ client: createClient(...) })',
		);
	}
	let client: TClient;
	let config: CubridDrizzleConfig<TSchema>;
	if (settings && 'client' in settings) {
		if (secondConfig !== undefined) {
			throw new TypeError('drizzle({ client, ...config }) takes no second argument; put the config in the first');
		}
		// Read each option by name, so options a config object inherits (getters on a class) count too.
		const {
			client: given,
			logger,
			binding,
			schema,
			relationalReads,
		} = clientOrConfig as CubridDrizzleConfig<TSchema> & {
			client: TClient;
		};
		client = given;
		config = { logger, binding, schema, relationalReads };
	} else {
		client = clientOrConfig as TClient;
		config = secondConfig ?? {};
	}
	let logger: Logger | undefined;
	if (config.logger === true) {
		logger = new DefaultLogger();
	} else if (config.logger === false || config.logger === undefined) {
		logger = undefined;
	} else if (
		typeof config.logger === 'object' &&
		config.logger !== null &&
		typeof config.logger.logQuery === 'function'
	) {
		logger = config.logger;
	} else {
		throw new TypeError(
			'drizzle() logger must be true, false, undefined, or an object with a logQuery(sql, params) method',
		);
	}
	const schema = config.schema ? relationalSchema<ExtractTablesWithRelations<TSchema>>(config.schema) : undefined;
	const db = new CubridDatabase<TSchema>(
		new CubridSession(client, { logger, binding: config.binding, relationalReads: config.relationalReads }),
		schema,
	);
	return Object.assign(db, { $client: client });
}

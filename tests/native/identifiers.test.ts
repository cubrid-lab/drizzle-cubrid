// Identifier escaping (quoteIdentifier in src/native/dialect.ts) through every
// path that writes a caller's name into the SQL text: sql.identifier(), a
// selected field's .as(), a subquery's .as(alias) and aliasedTable(). An
// embedded " is doubled, so the name stays one quoted identifier and nothing
// after it becomes SQL. Drizzle's $with (CTE) does not exist in the native
// dialect, so there is no CTE name to escape.
import { aliasedTable, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { cubridTable, drizzle, integer, quoteIdentifier, varchar } from '../../src/native/index';

const NAME = 'a"b; drop table t; --';
const QUOTED = '"a""b; drop table t; --"';

const users = cubridTable('users', {
	id: integer().primaryKey(),
	name: varchar({ length: 50 }),
});

function fakeClient() {
	const calls: { sql: string; params?: readonly unknown[] }[] = [];
	const respond = async (text: string, params?: readonly unknown[]): Promise<never> => {
		calls.push({ sql: text, params });
		return [] as never;
	};
	return { calls, query: respond, queryPrepared: respond, timezone: 'utc' };
}

const db = drizzle(fakeClient());

describe('identifier escaping', () => {
	it('quoteIdentifier doubles an embedded double quote', () => {
		expect(quoteIdentifier(NAME)).toBe(QUOTED);
		expect(quoteIdentifier('""')).toBe('""""""');
	});

	it('escapes sql.identifier() in db.execute()', async () => {
		const client = fakeClient();
		await drizzle(client).execute(sql`select 1 as ${sql.identifier(NAME)} from ${sql.identifier(NAME)}`);
		expect(client.calls[0]?.sql).toBe(`select 1 as ${QUOTED} from ${QUOTED}`);
	});

	it('escapes sql.identifier() inside a builder', () => {
		expect(
			db
				.select({ id: users.id })
				.from(users)
				.where(sql`${sql.identifier(NAME)} = 1`)
				.toSQL().sql,
		).toBe(`select "users"."id" from "users" where ${QUOTED} = 1`);
	});

	it("escapes a selected field's .as() name", () => {
		expect(
			db
				.select({ n: sql<number>`1`.as(NAME) })
				.from(users)
				.toSQL().sql,
		).toBe(`select 1 as ${QUOTED} from "users"`);
	});

	it("escapes a subquery's .as(alias) in from() and in every reference to it", () => {
		const sq = db
			.select({ id: users.id, n: sql<number>`1`.as(NAME) })
			.from(users)
			.as(NAME);
		const { sql: text } = db.select({ id: sq.id, n: sq.n }).from(sq).where(eq(sq.id, 1)).toSQL();
		expect(text).toBe(
			`select ${QUOTED}."id", ${QUOTED}.${QUOTED} from (select "users"."id" as "id", 1 as ${QUOTED} from "users") ${QUOTED} where ${QUOTED}."id" = ?`,
		);
	});

	it('escapes an aliasedTable() alias in from(), joins and column references', () => {
		const other = aliasedTable(users, NAME);
		expect(
			db.select({ id: other.id, name: users.name }).from(users).innerJoin(other, eq(other.id, users.id)).toSQL().sql,
		).toBe(
			`select ${QUOTED}."id", "users"."name" from "users" inner join "users" ${QUOTED} on ${QUOTED}."id" = "users"."id"`,
		);
	});

	it('escapes table and column names declared with cubridTable()', () => {
		const odd = cubridTable(NAME, { id: integer(NAME) });
		expect(db.select({ id: odd.id }).from(odd).toSQL().sql).toBe(`select ${QUOTED}.${QUOTED} from ${QUOTED}`);
	});
});

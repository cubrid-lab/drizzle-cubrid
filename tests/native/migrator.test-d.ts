// Types of drizzle-cubrid/migrator that are frozen for 1.x (ADR 0009 status
// notes, 2026-12-08; docs/MIGRATIONS.md#stability-in-1x): migrate()'s
// signature, its config and result, and the error codes. A new error code, a
// removed one, or a changed parameter or result type fails here, and needs a
// drizzle-cubrid 2.0. The runtime parts of the contract are pinned in
// tests/migrator-contract.test.ts.
import { describe, expectTypeOf, it } from 'vitest';

import {
	type CubridAppliedMigration,
	type CubridMigrationConfig,
	type CubridMigrationDatabase,
	type CubridMigrationError,
	type CubridMigrationErrorCode,
	type CubridMigrationFile,
	type CubridMigrationIssue,
	type CubridMigrationResult,
	type CubridMigrationStatement,
	migrate,
	readMigrationFiles,
} from '../../src/native/migrator';

describe('drizzle-cubrid/migrator types frozen for 1.x', () => {
	it('has exactly the six error codes', () => {
		expectTypeOf<CubridMigrationErrorCode>().toEqualTypeOf<
			'invalid-config' | 'invalid-folder' | 'invalid-sequence' | 'invalid-sql' | 'applied-mismatch' | 'statement-failed'
		>();
		expectTypeOf<CubridMigrationError['code']>().toEqualTypeOf<CubridMigrationErrorCode>();
		expectTypeOf<CubridMigrationError>().toMatchTypeOf<Error>();
		expectTypeOf<CubridMigrationError['issues']>().toEqualTypeOf<readonly CubridMigrationIssue[]>();
		expectTypeOf<CubridMigrationError['migration']>().toEqualTypeOf<{ id: number; name: string } | undefined>();
		expectTypeOf<CubridMigrationError['statement']>().toEqualTypeOf<
			{ index: number; line: number; sql: string } | undefined
		>();
		expectTypeOf<CubridMigrationIssue>().toEqualTypeOf<{
			file?: string;
			line: number;
			column: number;
			message: string;
		}>();
	});

	it('migrate(db, config) resolves to { applied, pending, ahead }', () => {
		expectTypeOf(migrate).parameters.toEqualTypeOf<[CubridMigrationDatabase, CubridMigrationConfig]>();
		expectTypeOf(migrate).returns.toEqualTypeOf<Promise<CubridMigrationResult>>();
		expectTypeOf<CubridMigrationConfig>().toEqualTypeOf<{
			migrationsFolder: string;
			migrationsTable?: string;
			dryRun?: boolean;
		}>();
		expectTypeOf<CubridMigrationResult>().toEqualTypeOf<{
			applied: CubridMigrationFile[];
			pending: CubridMigrationFile[];
			ahead: CubridAppliedMigration[];
		}>();
		expectTypeOf<CubridAppliedMigration>().toEqualTypeOf<{ id: number; name: string; checksum: string }>();
	});

	it('readMigrationFiles(folder) resolves to the checked files', () => {
		expectTypeOf(readMigrationFiles).parameters.toEqualTypeOf<[string]>();
		expectTypeOf(readMigrationFiles).returns.toEqualTypeOf<Promise<CubridMigrationFile[]>>();
		expectTypeOf<CubridMigrationFile>().toEqualTypeOf<{
			id: number;
			name: string;
			fileName: string;
			checksum: string;
			statements: CubridMigrationStatement[];
		}>();
		expectTypeOf<CubridMigrationStatement>().toEqualTypeOf<{ sql: string; line: number }>();
	});

	it('refuses a code outside the six', () => {
		// @ts-expect-error: not a CubridMigrationErrorCode
		const code: CubridMigrationErrorCode = 'checksum-mismatch';
		expectTypeOf(code).toEqualTypeOf<CubridMigrationErrorCode>();
	});
});

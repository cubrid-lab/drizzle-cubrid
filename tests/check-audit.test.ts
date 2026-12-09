import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { blockingFindings, main, shippedPaths } from '../scripts/check-audit.mjs';

// The dependency audit of security.yml (docs/CI_VALIDATION.md#dependency-audit):
// a high or critical advisory fails it when it is in a dependency or peer users
// install, or in what those need, and not when it is in dev-only tooling.

const lock = {
	lockfileVersion: 3,
	packages: {
		'': {
			name: 'drizzle-cubrid',
			peerDependencies: { 'drizzle-orm': '*', 'cubrid-client': '*' },
			devDependencies: { 'drizzle-orm': '*', 'cubrid-client': '*', vitest: '*' },
		},
		'node_modules/drizzle-orm': {
			version: '0.45.4',
			dev: true,
			peerDependencies: { pg: '*' },
			peerDependenciesMeta: { pg: { optional: true } },
		},
		'node_modules/cubrid-client': { version: '1.7.1', dev: true, dependencies: { 'tiny-dep': '^2.0.0' } },
		'node_modules/cubrid-client/node_modules/tiny-dep': { version: '2.0.0', dev: true },
		'node_modules/tiny-dep': { version: '1.0.0', dev: true },
		'node_modules/vitest': { version: '5.1.2', dev: true, dependencies: { 'tiny-dep': '^1.0.0' } },
	},
};

function vulnerability(name: string, severity: string, nodes: string[]) {
	return {
		name,
		severity,
		range: '<9.9.9',
		nodes,
		via: [{ title: `Bad ${name}`, url: `https://github.com/advisories/${name}` }],
	};
}

function report(...vulnerabilities: ReturnType<typeof vulnerability>[]) {
	return { auditReportVersion: 2, vulnerabilities: Object.fromEntries(vulnerabilities.map((v) => [v.name, v])) };
}

describe('shippedPaths', () => {
	it('takes the peers and what they need, resolved as Node does, and leaves dev-only tooling out', () => {
		expect([...shippedPaths(lock)].sort()).toEqual([
			'node_modules/cubrid-client',
			'node_modules/cubrid-client/node_modules/tiny-dep',
			'node_modules/drizzle-orm',
		]);
	});

	it('takes runtime dependencies too', () => {
		const withDependency = structuredClone(lock);
		Object.assign(withDependency.packages[''], { dependencies: { 'tiny-dep': '^1.0.0' } });
		expect(shippedPaths(withDependency)).toContain('node_modules/tiny-dep');
	});

	it('refuses a peer that is not in the lockfile', () => {
		const missing = structuredClone(lock);
		delete (missing.packages as Record<string, unknown>)['node_modules/drizzle-orm'];
		expect(() => shippedPaths(missing)).toThrow(/drizzle-orm \(needed by the package\) is not in package-lock.json/);
	});
});

describe('blockingFindings', () => {
	const paths = shippedPaths(lock);

	it.each(['high', 'critical'])('reports a %s advisory in a peer or in what it needs', (severity) => {
		expect(
			blockingFindings(report(vulnerability('drizzle-orm', severity, ['node_modules/drizzle-orm'])), paths),
		).toEqual([`drizzle-orm (${severity}, <9.9.9): Bad drizzle-orm (https://github.com/advisories/drizzle-orm)`]);
		expect(
			blockingFindings(
				report(vulnerability('tiny-dep', severity, ['node_modules/cubrid-client/node_modules/tiny-dep'])),
				paths,
			),
		).toHaveLength(1);
	});

	it('ignores moderate and low advisories, and any in dev-only tooling', () => {
		expect(
			blockingFindings(
				report(
					vulnerability('drizzle-orm', 'moderate', ['node_modules/drizzle-orm']),
					vulnerability('cubrid-client', 'low', ['node_modules/cubrid-client']),
					vulnerability('tiny-dep', 'critical', ['node_modules/tiny-dep']),
					vulnerability('vitest', 'high', ['node_modules/vitest']),
				),
				paths,
			),
		).toEqual([]);
	});

	it('refuses an entry without paths instead of skipping it', () => {
		const entry = { name: 'drizzle-orm', severity: 'high', range: '*', via: [] };
		expect(() => blockingFindings({ vulnerabilities: { 'drizzle-orm': entry } }, paths)).toThrow(
			/no paths for drizzle-orm/,
		);
		const empty = { ...entry, nodes: [] };
		expect(() => blockingFindings({ vulnerabilities: { 'drizzle-orm': empty } }, paths)).toThrow(
			/no paths for drizzle-orm/,
		);
	});

	it('refuses an npm error instead of a report', () => {
		expect(() => blockingFindings({ error: { code: 'ENOTFOUND', summary: 'request failed' } }, paths)).toThrow(
			/npm audit gave no report: request failed/,
		);
	});
});

describe('main', () => {
	function run(auditReport: unknown) {
		const dir = mkdtempSync(join(tmpdir(), 'check-audit-'));
		try {
			writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lock));
			writeFileSync(join(dir, 'audit.json'), JSON.stringify(auditReport));
			const log = { log: vi.fn(), error: vi.fn() };
			const code = main([join(dir, 'audit.json')], { cwd: dir, log });
			return { code, out: log.log.mock.calls.flat().join('\n'), err: log.error.mock.calls.flat().join('\n') };
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}

	it('passes and names what it audited when nothing blocks', () => {
		const result = run(report(vulnerability('vitest', 'critical', ['node_modules/vitest'])));
		expect(result.code).toBe(0);
		expect(result.out).toMatch(/cubrid-client@1\.7\.1, .*drizzle-orm@0\.45\.4/);
		expect(result.err).toBe('');
	});

	it('fails with an annotation per finding', () => {
		const result = run(report(vulnerability('drizzle-orm', 'high', ['node_modules/drizzle-orm'])));
		expect(result.code).toBe(1);
		expect(result.err).toMatch(/^::error::drizzle-orm \(high/m);
	});

	it('fails when the report cannot be read', () => {
		const result = run('not a report');
		expect(result.code).toBe(1);
		expect(result.err).toMatch(/^::error::Dependency audit failed: npm audit gave no report/);
	});
});

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { compareVersions, decide, fetchLatest, main } from '../scripts/check-npm-latest.mjs';

// The latest dist-tag guard of publish.yml (docs/RELEASE_PROCESS.md): a
// version not higher than npm's latest is never published, and a registry
// that cannot be read stops the publish.

const NAME = 'drizzle-cubrid';

function registry(status: number, body?: unknown) {
	return vi.fn(async () => new Response(body === undefined ? 'oops' : JSON.stringify(body), { status }));
}

function document(latest: unknown, name = NAME) {
	return { name, 'dist-tags': { latest }, versions: {} };
}

async function run(argv: string[], fetchImpl: unknown) {
	const log = { log: vi.fn(), error: vi.fn() };
	const code = await main(argv, { registry: 'https://registry.example', fetchImpl, log });
	return { code, out: log.log.mock.calls.flat().join('\n'), err: log.error.mock.calls.flat().join('\n') };
}

describe('compareVersions', () => {
	it.each([
		['1.0.0', '0.4.0', 1],
		['0.4.1', '1.0.0', -1],
		['0.10.0', '0.9.9', 1],
		['1.0.0', '1.0.0', 0],
		['1.0.0', '1.0.0-rc.1', 1],
		['1.0.0-rc.1', '1.0.0', -1],
		['1.0.0-rc.2', '1.0.0-rc.10', -1],
		['1.0.0-alpha', '1.0.0-alpha.1', -1],
		['1.0.0-1', '1.0.0-alpha', -1],
		['1.0.0+build.1', '1.0.0', 0],
	])('%s vs %s', (a, b, expected) => {
		expect(Math.sign(compareVersions(a, b))).toBe(expected);
	});

	it('rejects a version that is not SemVer', () => {
		expect(() => compareVersions('v1.0.0', '1.0.0')).toThrow(/not a SemVer version/);
		expect(() => compareVersions('1.0', '1.0.0')).toThrow(/not a SemVer version/);
	});
});

describe('decide', () => {
	it('allows the first version of a package', () => {
		expect(decide(NAME, '0.1.0', null).ok).toBe(true);
	});

	it('allows a version higher than latest', () => {
		expect(decide(NAME, '1.0.0', '0.4.0').ok).toBe(true);
		expect(decide(NAME, '0.4.1', '0.4.0').ok).toBe(true);
	});

	it('refuses a version lower than latest', () => {
		const result = decide(NAME, '0.4.1', '1.0.0');
		expect(result.ok).toBe(false);
		expect(result.message).toMatch(/drizzle-cubrid@0\.4\.1 is lower than the current npm latest 1\.0\.0/);
	});

	it('refuses the version that is already latest', () => {
		expect(decide(NAME, '1.0.0', '1.0.0')).toMatchObject({
			ok: false,
			message: expect.stringMatching(/drizzle-cubrid@1\.0\.0 is already the npm latest/),
		});
	});
});

describe('fetchLatest', () => {
	it('reads the latest dist-tag', async () => {
		const fetchImpl = registry(200, document('0.4.0'));
		await expect(fetchLatest(NAME, { registry: 'https://registry.example/', fetchImpl })).resolves.toBe('0.4.0');
		expect(fetchImpl).toHaveBeenCalledWith('https://registry.example/drizzle-cubrid', expect.anything());
	});

	it('returns null for a package that does not exist', async () => {
		await expect(fetchLatest(NAME, { fetchImpl: registry(404, { error: 'Not found' }) })).resolves.toBeNull();
	});

	it.each([
		['a server error', registry(500, { error: 'boom' }), /HTTP 500/],
		['a rate limit', registry(429), /HTTP 429/],
		['a body that is not JSON', registry(200), /did not return JSON/],
		['a document for another package', registry(200, document('9.9.9', 'other')), /for another package/],
		['no latest dist-tag', registry(200, { name: NAME, 'dist-tags': {} }), /no latest dist-tag/],
		['a latest that is not SemVer', registry(200, document('latest')), /not a SemVer version/],
		[
			'a network failure',
			vi.fn(async () => {
				throw new TypeError('fetch failed');
			}),
			/Could not query .*: fetch failed/,
		],
	])('throws on %s', async (_label, fetchImpl, message) => {
		await expect(fetchLatest(NAME, { fetchImpl })).rejects.toThrow(message);
	});
});

describe('main', () => {
	it('passes for a higher version and for a first publish', async () => {
		expect(await run([NAME, '1.0.0'], registry(200, document('0.4.0')))).toMatchObject({ code: 0, err: '' });
		const first = await run([NAME, '0.1.0'], registry(404, { error: 'Not found' }));
		expect(first).toMatchObject({ code: 0, err: '' });
		expect(first.out).toMatch(/first version/);
	});

	it('fails with an error annotation for a lower version', async () => {
		const result = await run([NAME, '0.4.1'], registry(200, document('1.0.0')));
		expect(result.code).toBe(1);
		expect(result.err).toMatch(/^::error::drizzle-cubrid@0\.4\.1 is lower than the current npm latest 1\.0\.0/);
	});

	it('fails closed when the registry cannot be read', async () => {
		const result = await run([NAME, '1.0.0'], registry(503));
		expect(result.code).toBe(1);
		expect(result.err).toMatch(/^::error::Could not query .*HTTP 503\. Not publishing/);
	});

	it('keeps a multi-line registry error on one annotation line', async () => {
		const fetchImpl = vi.fn(async () => {
			throw new Error('boom\n::warning::injected');
		});
		const result = await run([NAME, '1.0.0'], fetchImpl);
		expect(result.code).toBe(1);
		expect(result.err).not.toMatch(/\n/);
		expect(result.err).toMatch(/^::error::Could not query .*: boom ::warning::injected\. Not publishing/);
	});

	it('encodes a scoped package name as the registry expects', async () => {
		const fetchImpl = registry(200, document('1.0.0', '@scope/pkg'));
		await expect(fetchLatest('@scope/pkg', { registry: 'https://registry.example', fetchImpl })).resolves.toBe('1.0.0');
		expect(fetchImpl).toHaveBeenCalledWith('https://registry.example/@scope%2Fpkg', expect.anything());
	});

	it('fails on a version that is not SemVer and on missing arguments', async () => {
		expect((await run([NAME, 'v1.0.0'], registry(200, document('0.4.0')))).code).toBe(1);
		expect((await run([NAME], registry(200, document('0.4.0')))).err).toMatch(/Usage/);
	});
});

describe('command line', () => {
	const SCRIPTS = join(__dirname, '..', 'scripts');

	it('fails closed when run through a symlinked path and the registry is unreachable', () => {
		const dir = mkdtempSync(join(tmpdir(), 'check-npm-latest-'));
		try {
			symlinkSync(SCRIPTS, join(dir, 'scripts'), 'dir');
			for (const script of [join(SCRIPTS, 'check-npm-latest.mjs'), join(dir, 'scripts', 'check-npm-latest.mjs')]) {
				const result = spawnSync(process.execPath, [script, NAME, '1.0.0'], {
					encoding: 'utf8',
					env: { ...process.env, NPM_LATEST_REGISTRY: 'http://127.0.0.1:9' },
				});
				expect(result.status).toBe(1);
				expect(result.stderr).toMatch(/^::error::Could not query .*Not publishing/);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

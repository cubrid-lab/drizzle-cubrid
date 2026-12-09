// Refuses to publish a version that is not higher than npm's current `latest`
// dist-tag. `npm publish` without `--tag` moves `latest` to the published
// version, so publishing 0.4.x after 1.0.0 would make `npm install
// drizzle-cubrid` install 0.4.x. Fails closed: when the registry cannot be
// read, nothing is published. A package that does not exist yet (HTTP 404)
// has no `latest`, so its first version is allowed.
// Usage: node scripts/check-npm-latest.mjs <package name> <version>
// NPM_LATEST_REGISTRY overrides https://registry.npmjs.org (for tests).
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEMVER =
	/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

/** Parses a SemVer 2.0.0 version; throws on anything else. */
export function parseVersion(version) {
	const match = typeof version === 'string' ? SEMVER.exec(version) : null;
	if (!match) throw new Error(`'${version}' is not a SemVer version`);
	return {
		core: [match[1], match[2], match[3]].map(BigInt),
		pre: match[4] === undefined ? [] : match[4].split('.'),
	};
}

function compareIdentifiers(a, b) {
	const aNumeric = /^\d+$/.test(a);
	const bNumeric = /^\d+$/.test(b);
	if (aNumeric && bNumeric) return BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0;
	if (aNumeric) return -1;
	if (bNumeric) return 1;
	return a < b ? -1 : a > b ? 1 : 0;
}

/** SemVer 2.0.0 precedence: negative, zero or positive. Build metadata is ignored. */
export function compareVersions(a, b) {
	const x = parseVersion(a);
	const y = parseVersion(b);
	for (let i = 0; i < 3; i++) {
		if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1;
	}
	// A version without a pre-release has higher precedence than one with.
	if (x.pre.length === 0 || y.pre.length === 0) return y.pre.length - x.pre.length;
	for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
		const order = compareIdentifiers(x.pre[i], y.pre[i]);
		if (order !== 0) return order;
	}
	return x.pre.length - y.pre.length;
}

/**
 * Whether `version` may be published as `latest`. `latest` is the current
 * dist-tag, or null when the package does not exist on the registry.
 */
export function decide(name, version, latest) {
	parseVersion(version);
	if (latest === null) {
		return { ok: true, message: `${name} is not on the registry yet; ${version} is its first version` };
	}
	const order = compareVersions(version, latest);
	if (order > 0) return { ok: true, message: `${name}@${version} is higher than the current latest ${latest}` };
	const why =
		order === 0
			? `${name}@${version} is already the npm latest`
			: `${name}@${version} is lower than the current npm latest ${latest}, and npm publish would move latest back to it`;
	return {
		ok: false,
		message: `${why}. Nothing is published: publish.yml only publishes a version higher than latest (docs/RELEASE_PROCESS.md#the-latest-dist-tag-guard).`,
	};
}

/** The registry's `latest` for `name`, or null for HTTP 404. Throws on anything else. */
export async function fetchLatest(name, { registry = 'https://registry.npmjs.org', fetchImpl = fetch } = {}) {
	const url = `${registry.replace(/\/+$/, '')}/${encodeURIComponent(name).replace(/^%40/, '@')}`;
	let response;
	try {
		response = await fetchImpl(url, {
			headers: { accept: 'application/vnd.npm.install-v1+json' },
			signal: AbortSignal.timeout(30_000),
		});
	} catch (error) {
		throw new Error(`Could not query ${url}: ${error?.message ?? error}`);
	}
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`Could not query ${url}: HTTP ${response.status}`);
	let document;
	try {
		document = await response.json();
	} catch (error) {
		throw new Error(`${url} did not return JSON: ${error?.message ?? error}`);
	}
	if (document?.name !== name) throw new Error(`${url} returned a document for another package, not '${name}'`);
	const latest = document['dist-tags']?.latest;
	if (typeof latest !== 'string') throw new Error(`${url} has no latest dist-tag`);
	parseVersion(latest);
	return latest;
}

export async function main(argv, { registry = process.env.NPM_LATEST_REGISTRY, fetchImpl, log = console } = {}) {
	const [name, version] = argv;
	let result;
	try {
		if (!name || !version || argv.length !== 2) throw new Error('Usage: check-npm-latest.mjs <package name> <version>');
		const latest = await fetchLatest(name, { registry: registry || undefined, fetchImpl });
		result = decide(name, version, latest);
	} catch (error) {
		result = {
			ok: false,
			message: `${error.message}. Not publishing: the latest dist-tag cannot be checked. Re-run the failed job once the registry answers.`,
		};
	}
	// One line, so text from the registry cannot start a workflow command.
	const message = result.message.replace(/[\r\n]+/g, ' ');
	if (result.ok) log.log(message);
	else log.error(`::error::${message}`);
	return result.ok ? 0 : 1;
}

// import.meta.url has symlinks resolved and argv[1] does not; compare both
// resolved, so a symlinked path cannot skip the check and exit 0.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
	process.exitCode = await main(process.argv.slice(2));
}

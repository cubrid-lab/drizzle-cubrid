// Fails on a high or critical npm advisory in what a user installs with
// drizzle-cubrid: its dependencies and peer dependencies at the versions in
// package-lock.json, and their own dependencies. Advisories in dev-only
// tooling are not counted. `npm audit --omit=dev` alone cannot do this here:
// the peers are locked as devDependencies, so it audits none of them.
// Usage: node scripts/check-audit.mjs [npm audit --json report]
// Without a report it runs `npm audit --json --package-lock-only` in the
// current directory. The policy is in docs/CI_VALIDATION.md#dependency-audit.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BLOCKING = new Set(['high', 'critical']);

/** Lockfile path of `name` as Node resolves it from the package at `from`. */
function resolve(packages, from, name) {
	let dir = from;
	for (;;) {
		const path = `${dir ? `${dir}/` : ''}node_modules/${name}`;
		if (packages[path]) return path;
		if (!dir) return undefined;
		const parent = dir.lastIndexOf('/node_modules/');
		dir = parent === -1 ? '' : dir.slice(0, parent);
	}
}

/** Names a package needs at run time: dependencies and non-optional peers. */
function needs(entry) {
	const optionalPeers = entry.peerDependenciesMeta ?? {};
	return [
		...Object.keys(entry.dependencies ?? {}),
		...Object.keys(entry.optionalDependencies ?? {}),
		...Object.keys(entry.peerDependencies ?? {}).filter((name) => !optionalPeers[name]?.optional),
	];
}

/**
 * Lockfile paths of the dependencies and peers of the root package and of
 * everything they need. Throws when one of them is not in the lockfile.
 */
export function shippedPaths(lock) {
	const packages = lock.packages ?? {};
	const root = packages[''];
	if (!root) throw new Error('package-lock.json has no root package (lockfileVersion 2 or later is needed)');
	const found = new Set();
	const queue = [['', needs(root)]];
	while (queue.length > 0) {
		const [from, names] = queue.shift();
		for (const name of names) {
			const path = resolve(packages, from, name);
			if (path === undefined) {
				// An optional dependency may be absent; anything else cannot be audited.
				if (packages[from]?.optionalDependencies?.[name] !== undefined) continue;
				throw new Error(`${name} (needed by ${from || 'the package'}) is not in package-lock.json`);
			}
			if (found.has(path)) continue;
			found.add(path);
			queue.push([path, needs(packages[path])]);
		}
	}
	return found;
}

/** High and critical vulnerabilities of the report that affect one of `paths`. */
export function blockingFindings(report, paths) {
	if (!report || typeof report.vulnerabilities !== 'object' || report.vulnerabilities === null) {
		throw new Error(`npm audit gave no report${report?.error ? `: ${report.error.summary ?? report.error.code}` : ''}`);
	}
	return Object.values(report.vulnerabilities)
		.filter((vulnerability) => BLOCKING.has(vulnerability.severity))
		.filter((vulnerability) => {
			// A malformed entry fails the check rather than being skipped.
			if (!Array.isArray(vulnerability.nodes) || vulnerability.nodes.length === 0)
				throw new Error(`npm audit gave no paths for ${vulnerability.name}`);
			return vulnerability.nodes.some((node) => paths.has(node));
		})
		.map((vulnerability) => {
			const via = vulnerability.via ?? [];
			const advisories = via.filter((via) => typeof via === 'object').map((via) => `${via.title} (${via.url})`);
			return `${vulnerability.name} (${vulnerability.severity}, ${vulnerability.range}): ${advisories.join('; ') || `through ${via.join(', ')}`}`;
		});
}

export function main(argv, { cwd = process.cwd(), log = console } = {}) {
	try {
		const lock = JSON.parse(readFileSync(`${cwd}/package-lock.json`, 'utf8'));
		const paths = shippedPaths(lock);
		let output;
		if (argv[0]) {
			output = readFileSync(argv[0], 'utf8');
		} else {
			// npm audit exits non-zero whenever it finds anything, so read its report instead.
			const audit = spawnSync('npm', ['audit', '--json', '--package-lock-only'], { cwd, encoding: 'utf8' });
			if (audit.error) throw audit.error;
			output = audit.stdout;
		}
		const findings = blockingFindings(JSON.parse(output), paths);
		const audited = [...paths]
			.map((path) => `${path.slice(path.lastIndexOf('node_modules/') + 13)}@${lock.packages[path].version}`)
			.sort();
		log.log(`Audited the dependencies and peers users install: ${audited.join(', ') || 'none'}`);
		if (findings.length > 0) {
			for (const finding of findings) log.error(`::error::${finding.replace(/[\r\n]+/g, ' ')}`);
			log.error(
				`::error::${findings.length} high or critical advisory(ies) in the dependencies or peers users install; see docs/CI_VALIDATION.md#dependency-audit`,
			);
			return 1;
		}
		log.log('No high or critical advisory in them');
		return 0;
	} catch (error) {
		log.error(`::error::Dependency audit failed: ${String(error?.message ?? error).replace(/[\r\n]+/g, ' ')}`);
		return 1;
	}
}

// import.meta.url has symlinks resolved and argv[1] does not; compare both resolved.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
	process.exitCode = main(process.argv.slice(2));
}

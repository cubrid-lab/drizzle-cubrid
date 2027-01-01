# Development setup — TypeScript Drizzle CUBRID adapter

> **Status:** Reviewed against committed manifests, not an executed setup test. [ADR 0005](adr/0005-development-setup.md) is Accepted. **Node.js developer toolchain and published consumer engine are different contracts.**

## Toolchain and fresh checkout

- Use Node.js **22 for local development** with the current Vitest and Biome toolchain. `package.json` still advertises **Node >=18** to consumers; do not silently change this engine just because newer development tooling requires Node 20+. The Node 18 CI failure, [#100](https://github.com/cubrid-lab/drizzle-cubrid/issues/100), was closed by PR #101: Vitest runs on Node 20/22 only, and the `node18-consumer` CI job tests the packed tarball on Node 18 ([ADR 0006](adr/0006-node-18-support-through-1x.md)).
- Clone the adapter only; a local clone of `cubrid-client` is **not** automatically required because `npm ci` resolves it from the registry/lockfile. To test unpublished driver changes, use an explicitly reviewed linked/workspace integration approach and record the actual versions.
- Committed `package-lock.json` is authoritative for reproducible installs.

```sh
git clone https://github.com/cubrid-lab/drizzle-cubrid.git
cd drizzle-cubrid
node --version
npm --version
npm ci
npm run typecheck
npm run build
npm test
```

The repository also declares `npm run test:cov` (95% thresholds in `vitest.config.ts`) and `npm run lint`, which runs the pinned Biome as `biome ci --error-on-warnings .` and changes nothing. Vitest/Node 18 incompatibility is known; record exact errors rather than claiming setup readiness or weakening coverage thresholds. `npm run format` is mutating (`biome check --write .`); do not run it as read-only validation.

## Node 18 runtime compatibility through 1.x

**Fixed compatibility rule:** `drizzle-cubrid@1.0.0` and **every 1.x release** must remain usable on Node 18, despite the project's Node 22 `.nvmrc` and newer Vitest/Biome development tools. The minimum supported Node runtime can only be reconsidered at a **future 2.0 major** with reviewed migration notes; this is not an allowance to drop it in 1.x. [ADR 0006](adr/0006-node-18-support-through-1x.md) records the decision. The `cubrid-client` driver also preserves Node 18 in 1.x.

Design CI in two parts: (1) on Node 22, build/typecheck/Vitest/coverage/lint using current tooling; (2) on **Node 18**, install a **clean packed `drizzle-cubrid` artifact** with explicitly compatible peer versions and run nonzero ESM/CJS import and representative runtime tests. An incompatible Vitest 4 startup on Node 18 is a developer-tooling failure, not evidence the built library cannot run on Node 18. Do not skip the Node 18 consumer check, lower coverage, or change `engines.node` to bypass [#100](https://github.com/cubrid-lab/drizzle-cubrid/issues/100).

## Real CUBRID integration

Run the live CUBRID tests on the local server that `make try` starts:

```bash
make try
CUBRID_TEST_HOST=127.0.0.1 node scripts/wait-for-cubrid.mjs 300
CUBRID_TEST_HOST=127.0.0.1 npm run integration
```

`tests/integration.test.ts` reads `CUBRID_TEST_HOST` (required), `CUBRID_TEST_PORT`,
`CUBRID_TEST_DATABASE`, `CUBRID_TEST_USER` and `CUBRID_TEST_PASSWORD`. Without a host
it fails instead of skipping. It creates uniquely named tables and drops them at
the end. CI runs it on every code change in the **Live CUBRID 11.4** job, and on
the packed tarball on CUBRID 11.4 and 11.2; each fails if any test was skipped. Mock-only unit tests are not database
evidence; cover database behavior here.

Fault-injection tests (`tests/faults.test.ts`, `npm run integration:faults`)
restart, pause and kill parts of the server, so they need a throwaway
container of their own, never the one of `make try`:

```bash
docker run -d --name cubrid-faults -e CUBRID_DB=testdb -p 127.0.0.1:33001:33000 cubrid/cubrid:11.4 &&
  CUBRID_TEST_HOST=127.0.0.1 CUBRID_TEST_PORT=33001 node scripts/wait-for-cubrid.mjs 300 &&
  CUBRID_TEST_HOST=127.0.0.1 CUBRID_TEST_PORT=33001 CUBRID_TEST_CONTAINER=cubrid-faults npm run integration:faults
```

If `docker run` reports that the name is taken, another run may be using that
container: stop there. Otherwise remove your container when you are done:

```bash
docker rm -f -v cubrid-faults
```

They fail instead of skipping without `CUBRID_TEST_HOST`, `CUBRID_TEST_CONTAINER`
or the Docker CLI, take about a minute, and run in CI in the **CUBRID 11.4
fault injection** and **CUBRID 11.2 fault injection** jobs, each on a container
of its own. Do not point them at a
server other tests are using.

The harness must use a disposable real CUBRID instance, the **actual** `cubrid-client` API, tagged supported database versions, and nonzero assertions of SQL/type/transaction/DDL behavior. Verify driver and Drizzle versions separately; neither passing SQL snapshots nor `cubrid-client`'s own integration CI certifies this adapter.

## Packaging and compatibility

```sh
npm run build
npm pack --dry-run
```

Review emitted ESM/CJS and `.d.ts` with an external TypeScript consumer (required for release; **not yet established as an automated check**). `peerDependencies` are `drizzle-orm >=0.44.1 <0.46.0` and `cubrid-client >=1.7.1 <2.0.0`, bounded by the measurements in [peer dependency compatibility](COMPATIBILITY.md); CI checks the lockfile version and the `drizzle-orm` floor offline, and runs the live suite on the packed tarball on CUBRID 11.4 and 11.2 with the lockfile versions and with both peer floors (`scripts/packed-live.mjs`; [what is verified](COMPATIBILITY.md#what-is-verified-and-what-is-not)). MySQL-based `examples/migration/drizzle.config.ts` is not a validated CUBRID migrator.

## Setup exit criteria

- [ ] Node 22 dev checks are reproduced from `npm ci` on a clean checkout, with observed CI/local outcomes.
- [ ] Node 18 consumer support is **retained for all 1.x releases**, with external packed ESM/CJS smoke tests. A runtime-floor increase may be proposed no earlier than a separately reviewed **2.0 MAJOR**.
- [x] Lint and formatting are enforced by the pinned Biome in CI (`npm run lint`), and CI checks that a misformatted file fails it.
- [x] Real CUBRID integration suite exists and runs in CI on CUBRID 11.4 and, on the packed tarball, 11.2 (other server versions are not covered).
- [ ] `docs/DESIGN_SIGNOFF.md` in [architecture draft PR #166](https://github.com/cubrid-lab/drizzle-cubrid/pull/166) covers the native-dialect feasibility and TDD plan; release policy PR must be approved first.

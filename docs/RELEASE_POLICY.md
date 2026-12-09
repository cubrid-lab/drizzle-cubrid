# Release and compatibility policy

> **Status.** This policy was drafted on 2026-11-07 (#168). Its parts now have different standing:
>
> - **Accepted decisions:** release governance ([ADR 0001](adr/0001-release-governance.md)), database correctness evidence ([ADR 0002](adr/0002-database-correctness-evidence.md)), the migration mechanics ([ADR 0009](adr/0009-cubrid-native-migrations.md)), Node 18 consumer support through 1.x ([ADR 0006](adr/0006-node-18-support-through-1x.md)), and the native root with removal of `drizzle-cubrid/legacy` in 1.0 ([ADR 0010](adr/0010-promote-native-root-deprecate-0x.md)). The [ADR index](adr/README.md) records when each was accepted. Detail in this policy that no accepted ADR states has not been separately accepted.
> - **Implemented automation:** Release Please Release PRs and the tag-triggered publication gate in `.github/workflows/publish.yml` ([RELEASE_PROCESS.md](RELEASE_PROCESS.md)).
> - **Decided by the maintainer on 2026-12-08:** 1.0 supports CUBRID 11.2 and 11.4 (10.2 and 11.0 are not supported targets; 11.2 was not yet in CI then and is now), and, later that day, the 1.0 `cubrid-client` range `>=1.7.1 <2.0.0` (it replaces `>=1.5.0`; declared in `package.json` on `main` for the 1.0 candidate after a lockfile-1.7.1 CI run passed on 11.4 and 11.2, not released), typed-bind streaming in 1.0 ([#298](https://github.com/cubrid-lab/drizzle-cubrid/issues/298)), the `drizzle-orm` range `>=0.44.1 <0.46.0` for 1.0, constructors of exported classes outside SemVer, removal of the deprecated isolation inference in 1.0, and the 1.0 stability contract of the migrator and `generateInitialMigration()`; see [COMPATIBILITY.md](COMPATIBILITY.md#cubrid-server-versions) and the [roadmap](../ROADMAP.md#decided-for-10-2026-12-08). Decided is not implemented: the roadmap says what is done.
> - **Still open, decided by the maintainer:** the rest of the reviewed 1.0 public API and the design sign-off items without evidence ([#155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155), [DESIGN_SIGNOFF.md](DESIGN_SIGNOFF.md)). The rules below that concern these remain proposed policy until those decisions are recorded.
>
> Package version, peer ranges and the Node engine are read from `package.json`; [COMPATIBILITY.md](COMPATIBILITY.md) records what was measured.

## TypeScript Drizzle adapter correctness and verification

Review [the repository-specific engineering invariants](ENGINEERING_INVARIANTS.md) before accepting behavioral CUBRID changes or declaring database compatibility. The checklist follows this repository's own API, implementation risks, and verifiable CUBRID behavior. **Written review rules are not executable checks**: the real-CUBRID release gate below remains mandatory, and any missing test coverage is tracked as implementation work rather than claimed complete.

## Reproducible development setup prerequisite

[Setup ADR 0005](adr/0005-development-setup.md) and the [language-specific development setup guide](DEVELOPMENT_SETUP.md) define the pre-implementation environment contract. A release candidate must be built from a clean checkout with the reviewed manifest and supported compiler/runtime, and must verify the **actual distributed artifact** independently of local workspace source. Setup ready, offline tests passed, live CUBRID verified, and registry publication confirmed are distinct outcomes. Document missing lint config, non-resolving module/crate dependency or absent integration harness as **blocking/unverified**, not green. A passing unit suite cannot waive the candidate's real-database gate. Changing the minimum supported consumer runtime/module path/MSRV is separately reviewed for SemVer impact; no such change is authorized by this setup documentation.

## Version numbers

Apply npm SemVer to `drizzle-cubrid` independently. Its public adapter API, SQL behavior and tested peer bounds determine compatibility, not another package's release number.

| Change | Before 1.0 | From 1.0 onward |
| --- | --- | --- |
| New backward-compatible functionality | MINOR (0.y+1.0) | MINOR |
| Incompatible public API, supported runtime, connection/result behavior, or SQL/migration contract | MINOR with explicit migration notes | MAJOR |
| Backward-compatible defect, security, documentation or tooling fix | PATCH when published behavior remains compatible | PATCH |
| Internal-only code/documentation without user-visible change | No release required unless part of a reviewed release batch | Same |

A severe correctness defect is repaired promptly; explain any observable change, regression tests and consumer impact. Do not conceal an incompatible change as PATCH. Do not infer compatibility from unchanged type signatures alone: SQL meaning, column value mapping and schema migration behavior can break applications.

A release's **version, supported runtime/database ranges, published package exports, immutable tag and release notes must agree**. The new version is not considered released merely because a manifest was edited or a draft PR merged.

## Node.js 18 compatibility for every 1.x adapter release

**Accepted in [ADR 0006](adr/0006-node-18-support-through-1x.md) (2026-11-20, #260):** The first stable `drizzle-cubrid@1.0.0` and **all subsequent 1.x MINOR/PATCH/maintenance releases** must retain **`engines.node >=18`**. A Node minimum above 18 is a possible future **2.0 MAJOR** change only, subject to separately reviewed breaking-change policy, migration notes and actual downstream/driver compatibility. `cubrid-client@1.x` retains Node 18 throughout its own 1.x generation. These compatibility promises do not force identical minor/patch numbers or automatic major bumps between packages.

A modern Node 22 compiler/Vitest/lint development job is independent of a required **Node 18 external npm-tarball ESM/CJS consumer smoke**, using tested `cubrid-client` and `drizzle-orm` versions. Incompatible Vitest toolchain under Node 18 does not justify raising the 1.x consumer minimum or counting a cancelled Node 18 lane as successful. Maintain modern toolchain/coverage checks separately and fail closed when the Node 18 consumer check does not run or fails. See [ADR 0006](adr/0006-node-18-support-through-1x.md) and [#100](https://github.com/cubrid-lab/drizzle-cubrid/issues/100).

## Drizzle adapter and npm peer compatibility

- Verify the actual supported `drizzle-orm` and `cubrid-client` peer dependency ranges by installing an **external npm consumer** and running typed SQL/result and ESM/CJS imports against each advertised range.
- Target a verified 1.x compatibility generation with supported `cubrid-client@1.x` and keep the adapter's own MINOR/PATCH independent. Neither package must follow another's release calendar or full version string.
- A driver MAJOR release requires a new adapter compatibility assessment, not an automatic adapter MAJOR; make an adapter breaking release only for its own incompatible API or support changes.
- Preserve Node.js 18 consumption for all adapter 1.x releases as documented separately. Development-tooling requirements do not silently change `engines.node`.
- Mark unsupported Drizzle APIs and untested database/peer combinations explicitly, and do not use MySQL SQL generation as a CUBRID correctness oracle.

## Workflow and release notes

1. Merge scoped code/test/documentation PRs with required final-head CI. Architectural notes and mocked tests are not substitutes for live CUBRID tests.
2. Review the **release candidate PR** that Release Please opens ([RELEASE_PROCESS.md](RELEASE_PROCESS.md)). It contains the proposed version in `package.json`, `package-lock.json` and `.release-please-manifest.json`, and the generated `CHANGELOG.md` section. The curated release notes in `docs/releases/vX.Y.Z.md`, with API/compatibility notes and any migration instructions, are merged in a separate reviewed PR before it; peer dependency changes come from ordinary PRs. No automatic publish directly from arbitrary feature PR merges.
3. Run an explicit **release preflight** on the exact candidate commit: quality/lint/tests, real supported database matrix where the release makes DB behavior claims, package/build artifact verification (including the provenance check and similarity scan in [PROVENANCE.md](PROVENANCE.md#rerun-before-a-release)), dependency lower-bound and consumer smoke tests, and security/secret checks. Fail closed for missing, failed, cancelled or skipped required release checks.
4. A maintainer approves the candidate and release notes. Release/publishing permission changes need independent security review. Only then create immutable tags and publish the reviewed npm package. Do not overwrite tags or re-publish an existing version.
5. Verify the public registry artifact and GitHub Release match the reviewed commit and tag. Record evidence and a release recovery/retry procedure; do not mask a partial publish as a success.

Recommended release-note headings (omit empty sections): **Highlights**, **Breaking changes / Migration**, **Fixes**, **Compatibility**, **Dependencies**, and **Contributors**. Attribute contributions inline with `by @username` where provenance is known; optionally welcome verified first-time contributors. Avoid broken Markdown line wrapping, misleading first-contribution claims, and autogenerated duplicate contributor credits.

Release automation may prepare a candidate PR, but **must not skip the review, release gate or registry verification**. Review the repository's npm release automation; do not borrow a different package's release workflow.

## Mandatory live-CUBRID release verification

**Release rule, not an existing CI claim:** Before publishing **any release that changes or claims database behavior**, run DB-backed tests against the exact candidate commit and packaged npm candidate tarball; before **1.0**, complete the full documented supported CUBRID version matrix. For ordinary doc-only or tooling PRs, lightweight checks may be sufficient, but the eventual **release candidate** must not use the docs-only shortcut to skip a required database gate.

**Minimum evidence by responsibility:**

| Verification category | Database driver | ORM/dialect adapter |
| --- | --- | --- |
| Connection and session | Broker/CAS handshake, version discovery, disconnect/reconnect, stale handles | Driver connection acquisition and correct transaction-bound session |
| Query behavior | Prepared/parameterized execution, SELECT and DML results, cursor/stream cleanup | Actual ORM-generated SELECT/JOIN/CRUD SQL, result mapping, associations |
| Data fidelity | NULL, BIGINT, decimal precision, text/Unicode, bytes, date/time, collections as supported | ORM-level round trips and type inference/conversion for the same supported types |
| Transactions | Commit, rollback, concurrent clients, failed/uncertain commit, isolation | Nested transactions/savepoints if advertised, rollback and error propagation |
| Failure/recovery | Timeout, CAS restart, broken connection, SQL/server errors, no unsafe replay | Failed queries/transactions, connection loss and no silent success |
| Schema/migration | Catalog or DDL only where the driver advertises support | Schema discovery and real CREATE/ALTER/index/constraint changes, destructive-change safety and recovery |

**Matrix and test validity:**

1. Identify actual CUBRID **server and broker** versions under test and the exact driver/ORM/runtime/dependency versions. A proposed range (e.g. 10.2–11.4) is not a verified range until each advertised version family is tested or its limits explicitly stated.
2. Provision an isolated CUBRID database with a reliable readiness probe. Create unique test tables or databases; clean up safely even after failures. Never run destructive migration tests on shared or production databases.
3. Run non-vacuous tests that **connect to the server, execute SQL and assert stored/read results**. A healthy Docker container, successful ping, mock test, query snapshot or passing job with zero integration tests is **not evidence**.
4. Include both success and failure-path evidence. Add selected JDBC-based semantic comparisons where valuable for rows, types and transaction outcomes, but do not depend on byte-for-byte parity or use JDBC as an implementation blueprint.
5. Record the tested commit SHA, CUBRID version and image/reference digest where possible, test command, counts of passed/failed/skipped cases, and artifacts/logs. Zero executed tests, missing environment, skipped required cases or failing required database jobs block the relevant release claim.
6. Run a **release-candidate-only full verification** even when change-impact routing skips DB jobs on docs-only pull requests. Fail closed for inconclusive evidence; rerun on the exact final candidate after a code or release-manifest change.
7. Run `npm pack` and install the **actual tarball** in clean ESM, CommonJS and TypeScript consumer projects, including the declared minimum Node.js 18 consumer and representative tested Drizzle/driver peer versions. In-repository tests alone cannot prove npm exports or compatibility.

**Scope:** This is a policy requirement. Existing green CI runs are not reclassified as complete integration evidence. Implementation of new CI jobs, server provisioning and tests must be separately reviewed. No automatic 1.0 release is authorized by this document.

**Drizzle-specific blocker:** `.github/workflows/ci.yml` runs the live suite (`tests/integration.test.ts`) against CUBRID 11.4 and, on the packed tarball, 11.2, the two supported versions. Release preflight must keep it on every server version claimed as supported and extend it to independently generated SQL, Drizzle type mapping, relational queries and any advertised migration behavior; [COMPATIBILITY.md](COMPATIBILITY.md) lists what it covers today. The available `cubrid-client@1.x` driver test matrix does **not** certify `drizzle-cubrid`.

The live 11.4 lanes came from [#164](https://github.com/cubrid-lab/drizzle-cubrid/issues/164) and the migrator from [#163](https://github.com/cubrid-lab/drizzle-cubrid/issues/163), both closed. CUBRID 11.2, a 1.0 target, runs the packed live suite (lockfile and floor peers) in CI and in the release gate, and the fault-injection suite in CI; 10.2 and 11.0 are not supported targets, and [#304](https://github.com/cubrid-lab/drizzle-cubrid/issues/304) records a known failure on 10.2.

## 1.0 release gate

A 1.0 release requires: a reviewed/frozen public interface, documented supported runtime and CUBRID matrix, real-database evidence for advertised database behavior, transaction/result/precision/error correctness, packaged consumer/install test, reproducible CI, explicit unsupported features, and upgrade instructions from 0.x. Documentation or test-count badges alone do not satisfy this gate.

Design PRs may be developed as drafts in parallel, but **must not be treated as implementing or approving a release contract**. Do not remove, overwrite or silently narrow an existing 0.x public feature while preparing this policy.

## TypeScript / Drizzle policy

- The declared package version and peer ranges are in `package.json`; [peer dependency compatibility](COMPATIBILITY.md) records which versions were measured and how.
- Target `drizzle-cubrid@1.0.0` only after its independent CUBRID SQL dialect, types, execution, transactions, and any advertised migrations are validated. The target driver-generation is verified `cubrid-client@1.x`; do not assume the full 1.x interval works without tests.
- Drizzle ORM API/SQL compiler compatibility is an **independent** axis from the driver version. Bound peer ranges after checking the oldest and newest versions actually verified.
- ESM/CJS exports, emitted `.d.ts`, public schema/query inference and Node.js minimum are versioned APIs. Test an installed `npm pack` tarball with real ESM/CJS/TypeScript consumers, not only in-repo imports.
- Categorize query semantics, generated keys and migrations as potentially breaking, even if TypeScript API signatures remain unchanged.
- `.github/workflows/publish.yml` publishes the exact tarball only after the live CUBRID 11.4 and 11.2 suites (lockfile and floor peers), TypeScript Cookbook recipes, Node 18 consumer, unit tests and lint have passed. Release Please (`.github/workflows/release-please.yml`) proposes the version, lockfile and CHANGELOG in a reviewed Release PR. A maintainer pushes the tag that triggers publication. Automatic tagging or publication changes require separate independent security review. [CI release gate](CI_VALIDATION.md#release-gate) · [Release process](RELEASE_PROCESS.md)
- Align the minimum tested npm consumer Node/Drizzle/driver versions with the build toolchain without silently dropping advertised Node support.

Related: [version/peer policy #151](https://github.com/cubrid-lab/drizzle-cubrid/issues/151) (closed), [native dialect and remaining 1.0 decisions #155](https://github.com/cubrid-lab/drizzle-cubrid/issues/155), [legacy removal #192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192), [architecture ADR 0003](adr/0003-native-architecture-boundaries.md) (first proposed in PR #166).

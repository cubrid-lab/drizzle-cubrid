# Contributing to drizzle-cubrid

## Pull request preparation and writing

- Before starting, verify the repository's current default branch (`main`), the owning issue/assignee, and existing open or recently merged PRs. Keep one coherent, independently reviewable change; coordinate overlap instead of duplicating work or rewriting a contributor's branch.
- Open ready PRs against the current default branch. A maintainer-approved release/backport or other integration branch is an explicit, documented exception. If work depends on an unmerged PR, keep it local or draft, name the prerequisite, and rebuild/rebase on the updated target after it merges (including squash merges); check the actual diff and rerun applicable final-head checks before requesting review.
- Follow this repository's existing PR title convention. Describe the concrete behavior or outcome in plain English, not a vague update, internal task ID, unexplained acronym, or agent narration.
- Write a concise, self-contained body: problem and before/after behavior, why the approach is needed, focused changes and non-goals, related issue/acceptance criteria and dependencies, and user-facing compatibility/risk when relevant. Use a closing keyword only when the change actually completes its linked issue.
- Report commands actually run, observed results (including failures/skips), applicable versions and final-head CI links; identify unrun checks and remaining limitations. Distinguish offline/mock checks from real system evidence. Never invent test, review, or approval results, or mark pending work complete. Disclose material agent involvement and actual human verification without generated boilerplate.
- For feature proposals, claimed gaps or significant design changes, separate observed behavior from inference. Test the strongest plausible existing alternative or counterexample, using the actual supported environment for environment-dependent claims where feasible. Prefer the least new contract; stop implementation and correct the issue if its premise is disproved.
- For maintainer-directed changes that add a stable public contract, runtime dependency, or material compatibility/support commitment, record the user need, alternatives, continuing maintenance cost and an explicit local product decision before implementation. Triage or green CI is not product approval; research is not implementation authorization. This does not restrict human-led outside contributors from proposing changes under local contribution rules or add a blanket approval gate for ordinary fixes.
- For a bug fix, include the minimal reproduction and a durable regression check when feasible, or explain why not. Report the environment and classify product, upstream/server or environment limitations; do not hide failures through broad skips or suppressions. For claims about another project, link its evidence as context; keep acceptance, validation and ownership local.
- If adding temporary tooling, identify its purpose, owner, local issue, evidence location and removal/review trigger. Prefer one-off manual execution over permanent CI for one-off work; justify new ongoing CI/test cost. Preserve stable supported tools and existing required checks.
- Before readiness and merge, recheck the base, head, focused diff, dependencies, actual CI/review results and unresolved findings. A skipped/stale/rate-limited bot review is not evidence of review. Preserve the repository's existing CI, security, contributor, independent review and release requirements; this guidance adds no new required check or merge authority.

**Issue titles** always start with a lowercase type-only prefix (`feat:`, `bug:`, `docs:`, `test:`, `chore:` or `ci:`) without a module scope; the issue forms prefill one. **PRs and commits** continue to use Conventional Commits and local CI. See [AGENTS.md](AGENTS.md) for evidence, triage and verification responsibilities.

Thank you for your interest in contributing! This document provides guidelines
and instructions for contributing to the project.


## Share improvement ideas and recognize problem discovery

Noticed confusing documentation, onboarding friction, a missing test,
unexpected behavior, or an improvement while using this project? File an
**Improvement Idea** through [New issue](https://github.com/cubrid-lab/drizzle-cubrid/issues/new/choose).
A short observed problem is enough: you do **not** need to know the cause,
design the fix or provide full acceptance criteria to suggest it. Maintainers
triage evidence, duplicates, type, priority and scope before authorizing work.

Check for related issues when practical; keep credentials, sensitive logs,
user data and undisclosed vulnerabilities out of public reports. Proposals
do not bypass the project's existing code ownership, safety, CI or release
rules. A small direct PR needs no additional issue merely for ceremony if
the repository already permits it; check ownership and open PRs first.

When an issue leads to a PR, link the origin and acknowledge a **verified
reporter as a reporter**, distinct from verified code author/co-author
credits. Where the release-note style permits it, use separate
`reported by @handle` wording when useful. Never fabricate reporter
identity or dilute project release-note provenance requirements.

## Table of Contents

- [Development Setup](#development-setup)
- [Running Tests](#running-tests)
- [Code Style](#code-style)
- [Pull Request Guidelines](#pull-request-guidelines)
- [Reporting Issues](#reporting-issues)

---

**Supported consumer runtime:** the package declares Node 18 or later (`engines.node` in `package.json`), and accepted [ADR 0006](docs/adr/0006-node-18-support-through-1x.md) keeps Node 18 through every `drizzle-cubrid@1.x` release, coordinating with `cubrid-client@1.x`. Node 22 (`.nvmrc`) is the development-tool baseline, not a consumer-floor change. Vitest does not run on Node 18, so CI tests a clean packed adapter with compatible peers on Node 18 instead (#100). No Node 18 removal until a separately reviewed **2.0 MAJOR**.

## Run CUBRID locally

You need Docker with Compose v2 and `make`.

```bash
make try                             # start CUBRID, wait for it and run a first query
make csql                            # open CUBRID's SQL shell; ;exit leaves it
make csql SQL="SELECT VERSION()"     # run one statement
make docker-down                     # stop it and keep the data
```

If port 33000 is taken, add `CUBRID_TEST_PORT=33522`, or any free port, to each command.
Tests and examples that connect to this server need the same port in their own setting.
The database is `testdb`, the user is `dba` and the password is empty.

## Development Setup

### Prerequisites

- Node.js 22 (`.nvmrc`) for local **developer tooling**. The package declares Node >=18 for consumers, which the Node 18 packed-package CI job checks ([ADR 0006](docs/adr/0006-node-18-support-through-1x.md)).
- Git and npm
- A disposable CUBRID server for the live tests (`tests/integration.test.ts`, `npm run integration`); see [Real CUBRID integration](#real-cubrid-integration) below. No root Docker Compose file is checked in.
- [Development setup and actual blockers](docs/DEVELOPMENT_SETUP.md)

### Installation

```bash
# Clone only the adapter; the checked-in npm lockfile resolves cubrid-client
git clone https://github.com/cubrid-lab/drizzle-cubrid.git
cd drizzle-cubrid

# Install the exact committed dependency tree
npm ci

# Build
npm run build
```

---



## Test-driven implementation

For bug fixes or behavioral features, start from a reviewed interface/SQL/transaction design. Use the [TDD decision](docs/adr/0004-test-first-development.md): **Red** (run a new focused test and capture the genuine target failure), **Green** (smallest production change passing that test), **Refactor** (rerun related tests and final PR CI). In the PR description record the failing assertion/error **actually observed**, the passing assertion, which regressions ran, and whether real CUBRID validation ran or remains unverified. A mock-only pass cannot establish server compatibility; the exact release candidate still requires full live DB validation. No deliberate failing tests or skipped release checks may be left to satisfy the TDD process. For documentation and upstream feasibility work, describe the design/probe evidence rather than forcing an irrelevant Red test. [ADR 0004](docs/adr/0004-test-first-development.md) is accepted; a new interface or design contract is a proposal until it is reviewed and accepted.

## CUBRID correctness and regression evidence

For changes to Drizzle SQL/schema/types and verified npm driver integration, read [this repository's engineering invariants](docs/ENGINEERING_INVARIANTS.md) **before** implementation and review. The requirements follow the TypeScript Drizzle adapter and its own ORM/driver integration contract, not another package's failure reports or test results. In the pull request, describe the behavioral invariant affected, the normal and failure cases tested, and which checks were offline, real CUBRID or independently compared with JDBC. State the exact CUBRID/runtime/driver versions and test outcomes when claiming database compatibility. **Do not mark tests as passed when they were skipped, missing or never executed.**

For documentation-only or nonbehavioral changes, explain why a database run is unnecessary rather than manufacturing an integration result. The final **release candidate** still follows the repository's full live-CUBRID release gate, separate from ordinary PR path optimization. These expectations supplement, and do not weaken, the established review/CI rules.

## Running Tests

### Unit Tests

```bash
# Run tests
npm test

# Run tests with coverage
npm run test:cov

# Watch mode
npm run test:watch
```

### Real CUBRID integration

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

Add a live test for any change to SQL generation, row mapping, transactions or
type codecs. See [Development setup](docs/DEVELOPMENT_SETUP.md).

### Type Checking

```bash
npm run typecheck
```

---

## Code Style

[Biome](https://biomejs.dev) lints and formats the code, configured in `biome.json` (tabs, single quotes, 120 columns) and pinned to an exact version in `package.json`. `npm run lint` runs `biome ci --error-on-warnings .`: it changes nothing and fails on any lint finding, formatting difference or unsorted import, and CI runs it on every code change. `npm run format` (`biome check --write .`) rewrites files to match; run it on purpose, never as a read-only check.

```bash
npm run typecheck
npm test
npm run build
npm run lint
```

---

## Foreign-dialect boundary

Since 0.3 the root entry `drizzle-cubrid` is the CUBRID-native dialect in
`src/native/` ([ADR 0003](docs/adr/0003-native-architecture-boundaries.md),
[ADR 0007](docs/adr/0007-drizzle-extension-boundary.md),
[ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md)). The 0.x API
built on Drizzle's MySQL classes, kept at `drizzle-cubrid/legacy` in 0.3.x and
0.4.x, was removed for 1.0 ([#192](https://github.com/cubrid-lab/drizzle-cubrid/issues/192)),
so `src/` holds only the native dialect. CI runs
`scripts/check-dialect-boundary.mjs` on `src` and on the packed npm tarball. It
parses each file with the TypeScript compiler, so comments never count, and
reports:

- a `drizzle-orm/...` import outside ADR 0007's neutral list (for example
  `drizzle-orm/mysql-core` or `drizzle-orm/cache/...`), or a driver package for
  another database
- a foreign dialect's class or builder name (`MySqlDialect`, `mysqlTable`,
  `PgTable`, ...) or backend mode (`'planetscale'`, `dialect: 'mysql'`) in code;
  comments are ignored
- in native code (`src/native/**`), any Drizzle internal access outside
  `src/native/internal.ts` (`Symbol.for('drizzle:…')`, `.shouldDisableInsert`,
  `.decoder` other than `this.decoder`, and any cast through `unknown`, `any` or
  `never`), and any import outside an allowlist: files inside `src/native`
  (relative or `~/native/`), drizzle-orm's neutral entry points,
  `cubrid-client` and `node:` built-ins other than `node:module`. `require`
  used other than as a direct call (`const r = require`) and any
  `createRequire` are flagged too, since the allowlist cannot follow them. Every other path (`../session.js`,
  `~/session.js`, `src/session.js`, `drizzle-cubrid`) can reach code outside
  the native boundary. Adding a dependency to native code means
  adding it to the allowlist in the script, in a reviewed PR
- in native code (`src/native/**`) and the packed native entries
  (`dist/index.*`, the root entry since 0.3, and `dist/native*.*`, as
  JavaScript), ways to load code that evade the checks above
  (rule `native-dynamic`): `eval`, `Function` (`new Function`, `Function(...)`,
  an alias or `globalThis.Function`), a call of `.constructor(...)`,
  `import(expr)` or `require(expr)` with a non-literal argument, and `'eval'`,
  `'Function'`, `'require'`, `'createRequire'` or `'getBuiltinModule'` as a
  computed key (`module['require']`, `Reflect.get(m, 'require')`). Also
  refused: a non-literal computed key on `module` (`module['req' + 'uire']`,
  `Reflect.get(module, k)`), `module.constructor` (Node's `Module`, with
  `_load`), `new x.constructor(...)` other than on `this` (the `Function`
  constructor reached through any function), and `getBuiltinModule` in any form
  (`process.getBuiltinModule('node:vm')` loads a built-in without an import).
  Dynamic `import('…')` and `require('…')` with a literal argument go through
  the `import` and `native-import` rules like static imports. Strings, comments,
  types and properties such as `.function` do not match

Native code may have no findings at all: neither `src/native/**` nor a packed
native entry (`dist/index.*`, `dist/native*.*`, declarations included) can be
baselined ([ADR 0010](docs/adr/0010-promote-native-root-deprecate-0x.md)).
Until 1.0 the findings of the 0.x code were pinned by file, rule and count in
`scripts/dialect-boundary-baseline.json`. With the 0.x API removed, that
baseline is empty, and `tests/dialect-boundary.test.ts` keeps it empty, so any
finding in `src` or in the packed ESM, CommonJS and declaration files fails
the check. Run `npm run check:boundary` locally; do not regenerate the
baseline with `--update-baseline` to make a finding pass.

One limit is deliberate:
- **Static strings only.** Module names and member names built or aliased at run time (`'drizzle-orm/' + name`, `const S = Symbol; S.for(…)`) are not recognised; reviewers watch for them. In native code, run-time
  loaders (`eval`, `Function`, non-literal `import()`/`require()`) are refused
  outright rather than followed.

## Temporary scripts, probes and workflows

One-off compatibility probes, debugging helpers, migration code and workaround
workflows are temporary. Prefer running them ephemerally: keep the script in a
scratch directory or a local branch, and commit only the evidence and the
permanent test it justifies. If a temporary file must be committed, its PR
records:

- **Purpose:** what it checks or works around, with the exact `drizzle-orm`,
  `cubrid-client`, Node and CUBRID versions it applies to.
- **Owner and issue:** the person responsible and the local issue tracking it.
- **Removal event:** the condition that ends it, such as a merged fix, a
  released version or a closed issue, rather than a date alone.
- **Evidence to keep:** the issue comment, live test or CHANGELOG entry that
  must remain after removal. Coverage gates and live CUBRID tests are never
  removed with it.

When the removal event happens, the owner records a retain or remove decision
in the cleanup issue (#172) after checking callers in tests, builds, CI,
published files and docs. No scheduled audit or extra required CI is added for
this.

**Example:** the #189 compatibility probe ran 93 Drizzle operations against a
throwaway CUBRID 11.4 container from scratch scripts that were never
committed. What was kept: the evidence matrix in the #189 issue comments, the
refusals and their unit tests (#218), and the live test that runs the suggested
alternatives in the **Live CUBRID 11.4** job.

## PR review outcomes

Use the same decision labels for every PR, whether human-authored or AI-assisted:

- **`APPROVE`** a reviewed, non-blocking change; optional suggestions can accompany approval instead of delaying it.
- **`REQUEST_CHANGES`** for an actionable must-fix defect, with the affected code and required correction clearly identified.
- **`COMMENT`** when asking a question or when a review is not yet decisive. The author cannot approve their own PR; never imply an AI review is an independent human approval.
- Code approval and GitHub Actions **run approval** are separate. `action_required`, pending, failed or stale required CI checks do not permit merge, even if a code review is approved. Confirm final-head CI, resolved blocking findings, applicable independent/security/integration requirements and the maintainer's merge decision before merging.

See [Pull request guide — PR review outcomes](docs/agents/pull-requests.md#pr-review-outcomes-common-decision-rules). Existing repository-specific branch, release, security and required-review safeguards continue to apply.

This repository also follows the CUBRID Lab [PR review standard](https://github.com/cubrid-lab/.github/blob/main/docs/PR_REVIEW_STANDARD.md): check automated review results and reply to every review comment before merging, get an independent review for library code, public API, CI/publish workflows and release notes, and never approve your own PR. Where another rule in this guide asks for less, the standard applies.

## Pull Request Review and Merge Policy

The same contributor process applies to human-written and AI-assisted
changes (OpenCode, Codex, Claude Code, ChatGPT, Copilot, etc.).
Use the repository's GitHub Actions CI checks for authoritative final
validation, with local checks encouraged but not separately required.
Review the implementation, tests, security, compatibility and documentation.
Oracle, Copilot and other AI review output is optional advisory context.
The responsible maintainer makes the final merge decision after required
checks and actionable findings are resolved or documented. Security,
CI permissions and release/publishing changes get independent maintainer
scrutiny. No existing repository CI or release safeguards are waived.

---

## Pull Request Guidelines

### Before Submitting

1. **Create a feature branch** from `main`:
   ```bash
   git checkout -b feature/my-feature main
   ```

2. **Write tests** for any new functionality.

3. **Run the test suite locally** (recommended; the final-head GitHub CI is authoritative):
   ```bash
   npm test
   npm run typecheck
   ```

4. **Run lint:** `npm run lint` must pass; use the pinned Biome from `npm ci`, not an unpinned `npx @biomejs/biome` download.

### PR Content

- Keep PRs focused — one feature or fix per PR.
- Write a clear title and description explaining _what_ and _why_.
- Reference any related issues (e.g., `Fixes #42`).
- Update documentation if your change affects the public API.
- Title the PR as a Conventional Commit, `type: description` or `type(scope): description` (for example `feat(native): add indexes` or `feat!: ...` for a breaking change). `.github/workflows/pr-title.yml` checks it. PRs are squash-merged with the PR title as the commit subject on `main` ([required repository settings](docs/RELEASE_PROCESS.md#repository-settings)), and Release Please uses that subject to choose the next version. A PR made with GitHub's **Revert** button is titled `Revert "..."`; retitle it `revert: ...` before merging.
- Do **not** edit `CHANGELOG.md`. Release Please generates it in the Release PR; describe user-visible and breaking changes in the PR description instead. See [the release process](docs/RELEASE_PROCESS.md).

### Review Process

- See [Pull Request Review and Merge Policy](#pull-request-review-and-merge-policy).
- The CI checks that `.github/workflows/ci.yml` selects for the change must pass at the final head: `git diff --check` for a docs-only PR; lint, the foreign-dialect boundary check, type check, build, unit tests with coverage, the lowest supported `drizzle-orm`, live CUBRID, CUBRID fault-injection and packed-package jobs otherwise. The Release Please Release PR also runs the Cookbook recipes on live CUBRID. Its `CI gate` job fails when a selected job did not pass.
- Maintain backward compatibility unless explicitly approved.

---

## Issue ownership and coding agents

Before implementation, compare the latest code, all open issues and any PRs
touching the same behavior. New issues start with `status: needs triage`; see
the [triage procedure](docs/agents/issues.md#issue-triage-lifecycle).

An issue is claimed when it has an assignee or a linked open PR. Comment on the
issue before starting so overlapping PRs are avoided. Outside contributors can
work on unclaimed issues without a required AI review or GitHub Assignee
access. Maintainer-operated autonomous agents must have authorization and must
not take over claimed work. Merge readiness follows the
[Pull Request Review and Merge Policy](#pull-request-review-and-merge-policy).

## Reporting Issues

When reporting a bug, please include:

- Node.js version (`node --version`)
- Drizzle ORM version
- CUBRID server version
- drizzle-cubrid version
- Minimal reproduction code
- Full error output

For feature requests, describe the use case and expected behavior.

---

## Questions?

Open a [GitHub Discussion](https://github.com/cubrid-lab/drizzle-cubrid/discussions)
or file an [issue](https://github.com/cubrid-lab/drizzle-cubrid/issues).


## Issue difficulty (separate from size)

Alongside the existing priority and size review, maintainers and authorized
triagers apply **one difficulty label only when the evidence supports it**:

- `difficulty: beginner`: basic repository skills and clear, bounded checks.
- `difficulty: intermediate`: project-specific implementation or focused
  integration and failure-case validation.
- `difficulty: advanced`: specialist protocol, concurrency, data integrity,
  security, compatibility or architecture knowledge and correctness risk.

Consult the affected current default-branch source, issue evidence, acceptance
criteria, dependencies and overlapping PRs; do not infer difficulty from size,
priority, the title or keywords. If evidence is insufficient, leave difficulty
unset and record why. Re-fetch the saved labels and verify the difficulty or
the recorded reason it remains unset; remove the intake label only after
overall triage is complete. Do not change unrelated labels, priority, size,
ownership or triage status solely to classify difficulty.

Autonomous agents must never relabel existing newcomer-reserved issues; only
human maintainers may classify them without changing the reservation. Difficulty
does not authorize implementation, workflow execution, merging or release.
See the [shared difficulty rubric](https://github.com/cubrid-lab/.github/blob/main/docs/ISSUE_DIFFICULTY.md)
for examples. Existing repository-specific review and validation rules remain
unchanged.

## Issue handoff and development progress

Use the issue and PR's actual state as evidence. Classification, authorization,
implementation, review and completion are **different decisions**:

1. **Intake / triage:** A newly filed issue starts with `status: needs triage`.
   Check evidence or reproduction, duplicate open/closed issues and overlapping
   PRs, repository scope, type, priority, size, dependencies, and verifiable
   acceptance criteria. A maintainer removes the intake label only after
   confirming the saved GitHub metadata. Do not infer priority, size, difficulty, or triage
   completion automatically from the title or an AI suggestion.
2. **Ready:** Triage completion alone does not authorize development. Record
   the Ready decision in the issue only when the intended outcome and non-goals are bounded, blockers
   have been resolved, and any repository-specific product, architecture,
   safety or compatibility decisions have been accepted. Unresolved research
   remains investigation; blocked work records its dependency and next action.
3. **In Progress:** Before maintainer-directed or autonomous implementation,
   identify the actual implementer in the GitHub Assignee field, check whether
   another open PR already owns the change, and link the implementation PR to
   its issue. Human-led outside contributors may propose a change on an
   unclaimed issue without prior assignment or an AI-tool-specific approval;
   coordinate with existing assignees and follow the local contribution rules.
4. **In Review:** A PR is in review only when its scoped change and verification
   evidence are available. Check the required CI on the final PR head, test
   coverage appropriate to the risk, unresolved review findings and any
   repository-specific independent review or live-system validation. A bot
   review or passing CI cannot replace an outstanding product/safety decision.
5. **Done:** Record the actual disposition: a merged and validated change,
   a completed investigation with evidence, or an explained duplicate/not-
   planned closure. Use an issue-closing PR keyword only if merging actually
   satisfies its acceptance criteria. A merged PR is not proof that any
   deferred integration, fault, security or release verification has passed.

**Tracking without boards:** GitHub Issues and pull requests are the only
workflow tracker. The sole lifecycle label is `status: needs triage` for
unreviewed intake. Once triage is completed, remove that label after checking
the actual saved issue metadata; do not create `status: ready`, `status: in
progress`, or other duplicate workflow labels. Record the **Ready** decision,
remaining dependencies, and next action in the issue. For **In Progress**,
identify the actual implementer using Assignees and add a concise start/handoff
comment; link the working PR when it exists. **In Review** is visible from the
linked open, non-draft PR and its actual review/check status. A **Blocked**
issue records the blocker, responsible party, and unblock condition in a
comment. **Done** is the issue's Closed state with the recorded validated
outcome or explained disposition, not merely the existence of a merged PR.
Do not configure or depend on GitHub Projects/boards. Priority measures impact,
size estimates effort, and difficulty describes required expertise and correctness risk; none represents work-in-progress.
This guidance introduces no new automated merge gate and does not supersede
this repository's design, testing, security, or release requirements.

## Human-led and bounded autonomous contributions

Human-only and human-directed AI-assisted contributions are equally welcome under the existing unclaimed-work path; no agent tool or tool-specific reviewer is required.

`good first issue` and any newcomer-reserved task are exclusively for human-led contributors, including people who direct AI assistance. Autonomous agents (external or maintainer-operated) must never claim, comment on, edit, assign, relabel, close, implement, submit PRs for, or otherwise take over or bypass existing newcomer-reserved issues. There are no exceptions, even with specific maintainer authorization. Human maintainers manage any newcomer issue lifecycle; agents may discover and report new opportunities without taking ownership or touching existing newcomer-reserved issues.

External or maintainer-operated autonomous agents may participate only on explicitly authorized, narrowly scoped, non-reserved local issues with an accountable human operator and a verified GitHub assignee. Check ownership and overlapping PRs, record acceptance criteria, affected files, non-goals and stop conditions before work, and stop when scope, permission, safety or evidence is uncertain. This is not authorization for other work, workflow privileges, merge or release. Report material agent involvement, actual checks and results, omitted checks, residual risks and the extent of human verification truthfully. No evaluation score or author/self-review replaces applicable CI, independent review or required human approval; a separate agent review may satisfy an existing independent-review requirement only where local policy permits, never a required human approval.

Preserve Drizzle query/schema and migration contracts, type codecs, transaction handling, peer compatibility and release checks. Existing local engineering, testing, security, review and release requirements remain unchanged. Record and review actual evidence from a bounded pilot before expanding autonomous participation.

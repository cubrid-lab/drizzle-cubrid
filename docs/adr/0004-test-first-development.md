# ADR 0004: Test-first development for CUBRID behavior

- **Status:** Accepted
- **Date:** 2026-11-07 (proposed)
- **Accepted:** 2026-11-20 by maintainer yeongseon, recorded in PR #260
- **Scope:** drizzle-cubrid design-to-implementation workflow
- **Prerequisite:** Release governance ADR 0001 and the relevant architecture/contract ADR must be reviewed before implementation work is presented as complete.

## Context

This repository needs targeted failure-path tests for its own Drizzle ORM APIs, npm peer dependency ranges, native SQL/DDL, and real CUBRID integration; success-only tests cannot establish broker failures, transaction boundaries, and value fidelity. The project will complete its interface, behavioral and release design **before broad implementation**, then use Test-Driven Development (TDD) to prevent regressions in each small feature.

TDD is not proof of CUBRID compatibility by itself. Code-level mocks and failing unit tests cannot replace actual broker/database execution. A newly written test that passes on today's code does not demonstrate a successful Red step; a failing test must fail for the **intended behavioral reason**.

## Decision

For implementation and behavior-changing bug fixes, use **Red → Green → Refactor** in small, reviewable slices:

1. **Contract first:** choose a completed, reviewed design requirement with observable behavior, unsupported-case contract, and test level (type/unit/protocol, real CUBRID, external consumer).
2. **Red:** write the smallest deterministic test that demonstrates the required behavior is missing or buggy. Execute it and record the relevant failure summary (not a speculative error or CI screenshot of an unrelated failure). If the feature cannot be tested because upstream extension hooks are missing, conduct a scoped feasibility/compile probe and record the blocker **before production implementation**.
3. **Green:** implement the smallest change in the owning layer; the new test passes. Run related regression tests. Do not substitute a mock's behavior for a live server contract.
4. **Refactor:** remove duplication, improve names and error paths without changing the tested contract; rerun the targeted suite and all required final-head CI.
5. **Integration and contract evidence:** for CUBRID-dependent behavior, run a real database test that asserts actual SQL outcomes and failure paths, or leave the feature explicitly *unverified/blocked*. Release candidates always run the full required CUBRID matrix on their exact SHA, regardless of docs-only PR optimizations.

**Do not merge a deliberately failing test merely to prove Red.** The PR should contain passing tests on its final head and a short truthful summary of the initial failure, fix and verification. No mandatory ceremonial commit-per-phase, forced test framework, or reviewer-specific AI tooling is imposed.

## Language-native test strategy

- **Primary harness:** Vitest failing query compilation tests plus TypeScript inference/tsc contract fixtures.
- **Contract cases:** Native identifier/column SQL and schema inference; duplicate aliases/nullable join rows; DML generated key and transaction binding; actual migration DDL.
- **Meaningful Red:** Start with a failing test that proves MySQL-derived output is wrong or unsupported, not an assertion that tolerates current MySQL semantics.
- **Real database proof:** Use real driver backed SELECT/CRUD/transactions/DDL assertions in CUBRID CI once harness exists; do not claim Drizzle SQL snapshots or cubrid-client tests prove this adapter works.
- **Additional boundaries:** After Drizzle extension feasibility #156, establish native table/column/SELECT/DML tests per component; generated SQL not delegated to mysql-core.

Tests should distinguish independently verified JDBC/official-driver semantics from this library's current and future behavior. A failure in one CUBRID version or driver release is **not** proof of universal lack of support. Verify type preservation and transaction correctness instead of faking successful results.

## Alternatives considered

- **Rejected:** Implement the full driver/ORM first, then add tests to match whatever the code does; this risks normalizing incorrect behavior.
- **Rejected:** Only unit-test generated SQL or mock the database and label the whole feature production-ready; actual CUBRID runtime semantics remain unverified.
- **Rejected:** Demand a permanently red test in the final PR or one commit per TDD stage; it breaks final CI and does not establish correctness.
- **Rejected:** Force live database jobs for every pure-document change; reserve mandatory full DB matrix for relevant behavioral work and release candidates.

## Consequences and trade-offs

TDD increases upfront test design and may reveal API/extension infeasibility before code changes. Some tests must be written against a fake CAS transport first and then independently proved on real servers. The final PR remains reviewable with a green head, a reproducible test, honest validation notes, and explicit limitations.

## Verification / acceptance criteria

- [ ] A reviewed contract/ADR identifies the expected behavior and the owning layer.
- [ ] The PR describes the first deliberately failing test (case and failure reason) and the subsequent passing test; **do not invent failure output**.
- [ ] Relevant normal, negative and cleanup/recovery paths are covered with assertions.
- [ ] A real CUBRID test (or explicit blocker) supports every new database behavior claim; mandatory release jobs cannot self-skip, run zero test cases, or silently swallow failed transactions.
- [ ] Generated SQL/DDL, result types, protocol state and public consumer compatibility are covered as applicable.
- [ ] Final-head required CI passes, plus applicable packaging/consumer check; release candidate gates are separate and non-bypassable.
- [ ] Where a test-first approach does not apply (docs-only, research, design feasibility), the PR states why and records the resulting specification/probe evidence.

## References

[Repository correctness invariants](../ENGINEERING_INVARIANTS.md), docs/CUBRID_NATIVE_ARCHITECTURE.md, #155-#165; live matrix #164.

This is a **proposed process ADR**, not an assertion that the current code or its CI already follows TDD.

## Status notes

- **2026-12-07:** The closing sentence above dates from the proposal. This ADR
  was accepted on 2026-11-20 (#260); acceptance adopts the process and still
  makes no claim that every past change followed it. The text above is
  unchanged.

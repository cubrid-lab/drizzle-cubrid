# Pull request guide

> Moved from the root [AGENTS.md](../../AGENTS.md), kept here to keep that file short. Scope: preparing, writing, reviewing and merging a pull request.
> The root file still applies. Where a rule below says "this file", it means AGENTS.md and its guides.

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

**Verify the PR on GitHub.** Compare the base selector with the repository's
current default branch and inspect Files changed. With GitHub CLI, use
`gh repo view OWNER/REPO --json defaultBranchRef` and
`gh pr view NUMBER --repo OWNER/REPO --json baseRefName,headRefOid,isDraft`.
If the base differs, stop and confirm the documented exception. If the PR is
a draft or a prerequisite is open, wait. Repeat after retargeting or a new
commit and verify the diff, checks and review on the displayed commit.

## PR review outcomes (common decision rules)

Apply the same outcome rules to human-authored and AI-assisted PRs. Review the actual diff, linked issue, compatibility, tests, documentation, safety and risks on the **current head commit**.

- **`APPROVE`** when the reviewed code has no substantive blocking finding. An optional improvement may be suggested in the approval; do not leave a clean external PR at `COMMENT` solely because of non-blocking polish. Re-evaluate if the head changes.
- **`REQUEST_CHANGES`** for a concrete must-fix correctness, regression, test, compatibility, security, safety or policy finding. Point to the affected code and an observable failure/acceptance condition; re-review after a fix.
- **`COMMENT`** for a question, preliminary/undecided review, or a non-decisional note. For a PR authored by the same GitHub account, GitHub self-approval is unavailable: record review findings honestly instead of manufacturing an independent approval.
- **Approval is not CI or workflow authorization.** A code review may be approved before CI finishes, but `action_required`, pending, failed, stale, skipped required checks or a workflow awaiting an external-contributor run authorization are **not** passing CI. The workflow-run authorization is separate from a PR `APPROVE`.
- **Merge only after all applicable gates.** Check required statuses on the final head, unresolved threads, repository-specific integration/security/independent-review requirements, protected paths and the maintainer's explicit merge decision. AI/bot output is advisory, never human approval or executed-test evidence. An approval never waives a release/publishing gate, permits admin bypass of failing checks, or authorizes automatic merging of security/workflow changes.

This section standardizes review **outcomes**, not branch protection, required reviewer counts, contributor reservations, release cadence or project-specific safety gates.

## Organization PR review standard

This repository follows the CUBRID Lab [PR review standard](https://github.com/cubrid-lab/.github/blob/main/docs/PR_REVIEW_STANDARD.md): check the automated review results (CodeRabbit, Greptile and, where enabled, CodeQL) and reply to every review comment, including late ones, before merging; get an independent (agent or human) review for library code, public API, CI/publish workflows and release notes; the author does not approve their own PR. AI and bot findings stay advisory, but each one still gets a reply. The other review rules in this file apply in addition; where one of them asks for less, the standard applies.

## Development Workflow (drizzle-cubrid)

Apply this repository's own Drizzle/TypeScript/CUBRID contracts. Do not inherit a different repository's architecture or mandate any named AI reviewer.

1. **Scope and design:** Identify this adapter's affected public API, Drizzle extension contract, real CUBRID SQL/driver behavior, compatibility requirements, and any proposed ADR. Mark proposed decisions as proposed.
2. **Test-first implementation:** For behavioral changes, reproduce an observed RED case, make the minimal GREEN change, then refactor and preserve regression tests. Explain why TDD is not applicable for pure docs updates.
3. **Verification and documentation:** Record actually executed typecheck, build, tests/coverage and, where behavior requires, real CUBRID integration and Node 18 packed-consumer evidence. Update only documentation affected by the change and do not claim missing tests passed.
4. **Review and merge:** Address review findings and check final-head CI, repository protections and relevant maintainer review requirements. Independent maintainer review is necessary for high-risk security, release/publishing or protection changes where required. Optional Oracle/Copilot/agent reviews are **advisory**, never substitutes for human judgment or automatic approval.

There are no mandatory AI-specific pre/post review calls. Trivial docs edits do not require invented integration results or unrelated CI jobs.

## Commit Convention

Follow this repository's `CONTRIBUTING.md` and existing PR/title conventions.
Describe the actual change in plain English; do not copy tool-specific credits.

```text
docs(agents): clarify contributor validation

Describe what changed and why.

Refs #N
```

Use Conventional Commits types (`feat`, `fix`, `docs`, `chore`, `ci`, `style`,
`test`, `refactor`). Keep authorship and actual coauthors accurate. A human
contributor, Codex, Claude Code, OpenCode or another agent is never required to
append a particular coauthor or AI-tool trailer.

PR titles are checked by `.github/workflows/pr-title.yml`: `type: description`
or `type(scope): description`. With the repository's required squash-merge
settings ([docs/RELEASE_PROCESS.md](../RELEASE_PROCESS.md#repository-settings)),
the PR title becomes the commit subject Release Please reads to choose the
next version. Retitle a GitHub "Revert" PR as `revert: ...`.

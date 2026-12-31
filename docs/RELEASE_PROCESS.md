# Release process

## Publisher naming and configuration migration

The package publisher is `.github/workflows/publish.yml`. Its
`publish-production` job uses the `production` GitHub Environment.
Release PR preparation uses `release-please.yml`, tests use `ci.yml`,
and documentation deployment uses `docs.yml` when present.
An optional test-index publisher uses job `publish-test` and environment
`test`; candidate artifact checks require no test-index publication.

Before merging the naming migration, configure `production` with the
existing publisher environment's deployment ref restrictions, protection
rules and applicable settings. Update the registry Trusted Publisher to
authorize this repository, `publish.yml` and `production`, and verify
the saved identity. Keep the previous configuration available until the
replacement is verified. After cutover, verify the normal release and
recovery route before retiring the obsolete configuration.

This npm package uses [Release Please](https://github.com/googleapis/release-please) (release type **node**) to **propose** each release in a reviewed pull request. Release Please never tags, creates a GitHub Release or publishes: tagging stays a manual maintainer step, and the tag runs the existing release gate in `.github/workflows/publish.yml`. The rules a release must satisfy are in [RELEASE_POLICY.md](RELEASE_POLICY.md).

## Files

| File | Role |
| --- | --- |
| `.github/workflows/release-please.yml` | On every push to `main` (or a manual run), creates or updates the Release PR. PR-only: `skip-github-release: true`. |
| `release-please-config.json` | One package at the repository root, release type `node`, tags `vX.Y.Z` (no component), `bump-minor-pre-major: true`. |
| `.release-please-manifest.json` | The last released version. It started at `0.2.1`, the published npm version and the `v0.2.1` tag; historical tags are never recreated. |
| `.github/workflows/pr-title.yml` | Fails a PR whose title is not a Conventional Commits title. |
| `.github/labels.yml` | Includes the `autorelease: pending` and `autorelease: tagged` labels Release Please uses. |
| `.github/workflows/publish.yml` | Runs only on a pushed `v*` tag, checks the packed tarball with the live CUBRID 11.4 and 11.2 suites, the TypeScript Cookbook recipes, and a Node 18 consumer, then publishes it with npm trusted publishing and creates the GitHub Release. Refuses a version that is not higher than npm's `latest` ([guard](#the-latest-dist-tag-guard)). |
| `scripts/check-npm-latest.mjs` | The [latest dist-tag guard](#the-latest-dist-tag-guard) that `publish.yml` runs; tested by `tests/check-npm-latest.test.ts`. |
| `.github/workflows/security.yml`, `scripts/check-audit.mjs` | The [dependency audit](CI_VALIDATION.md#dependency-audit) of the runtime dependencies and the locked peers. It runs on the Release PR, not in `publish.yml`. |

## How versions are chosen

Release Please reads the commit subjects on `main`. With the [required merge settings](#repository-settings) (squash merge only, commit title = PR title), the subject is the PR title, which `.github/workflows/pr-title.yml` checks: `type: description` or `type(scope): description`, with a type from `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

| Commit on `main` | Next version while 0.x | From 1.0.0 |
| --- | --- | --- |
| `fix:`, `perf:`, `revert:` | patch (0.2.1 → 0.2.2) | patch |
| `feat:` | minor (0.2.1 → 0.3.0) | minor |
| `feat!:`, `fix!:` or a `BREAKING CHANGE:` footer | **minor** (0.2.1 → 0.3.0) | major |
| `docs:`, `style:`, `refactor:`, `test:`, `build:`, `ci:`, `chore:` | no release on their own, not listed in the CHANGELOG | same |

`bump-minor-pre-major: true` makes a breaking change before 1.0 a minor bump, as [RELEASE_POLICY.md](RELEASE_POLICY.md#version-numbers) requires ("MINOR with explicit migration notes"). Without it Release Please would turn the first breaking change into 1.0.0, which the [1.0 release gate](RELEASE_POLICY.md#10-release-gate) does not allow yet. 1.0.0 is chosen deliberately, for example with a `Release-As: 1.0.0` commit footer, once that gate is met.

**Silently dropped commits.** Release Please's commit parser throws on some commit bodies, for example a line that starts with a nested call such as `where(eq(...` (the squash body of #209, `fix: read cubrid-client Date values in date and time columns`). Such a commit is left out of the version calculation and the CHANGELOG without an error. The blank squash message setting below (instead of the list of branch commits) makes this less likely; reviewers still compare the Release PR's entries with the PRs merged since the last release and add anything missing by hand.

## CHANGELOG ownership

From the adoption of Release Please on, **PRs do not edit `CHANGELOG.md`**. Release Please writes the version section from the Conventional Commit subjects merged since the last release. Describe user-visible changes, upgrade steps and breaking changes in the PR title and description instead; type `BREAKING CHANGE: <what to do>` into the blank squash commit body while merging if a breaking change needs an explanation in the changelog.

The `## [Unreleased]` section that already exists in `CHANGELOG.md` was curated by hand for the coming breaking release (Upgrade notes, Deprecated, Added, Fixed, Changed) and is kept. Release Please inserts its generated section **above** `## [Unreleased]`, so the first Release PR contains both. The maintainer folds them into one section as the **last edit before merging** (see step 4 below):

1. Check out the Release PR's head branch (`release-please--branches--main--components--drizzle-cubrid`).
2. Move the curated subsections under the generated `## [0.3.0](...) (date)` heading, keep the curated text where it describes the same change as a generated bullet (do not list a change twice), and delete the `## [Unreleased]` heading. While there, remove generated items that are not user-visible, such as `fix(ci):` entries and the bogus `[@v1](https://github.com/v1)` / `[@v0](https://github.com/v0)` user links Release Please makes from action versions in commit subjects, and add any commit the parser dropped (#209 for 0.3.0).
3. Push, review the diff, and merge **promptly**. A later push to `main` can make Release Please regenerate the branch and discard the edit (when a new releasable commit lands or the UTC date in the heading changes); redo the fold if that happens.

Later Release PRs need no fold, but the same review applies. `CHANGELOG.md` has no 0.2.0 or 0.2.1 sections ([RELEASE_NOTES_AUDIT.md](RELEASE_NOTES_AUDIT.md)); do not invent them.

## Releasing

1. **Release PR.** After a releasable commit lands on `main`, the workflow opens `chore(main): release X.Y.Z` from the head branch `release-please--branches--main--components--drizzle-cubrid`. It bumps `package.json`, `package-lock.json`, `.release-please-manifest.json` and `CHANGELOG.md`. A version is not released because the PR exists.
2. **CI on the Release PR.** The PR changes `package.json`, so `ci.yml` classifies it as a full (not docs-only) change and runs lint, typecheck, tests with coverage, the live CUBRID 11.4 suite, the fault-injection suites on CUBRID 11.4 and 11.2, the packed-tarball live suite with lockfile and floor peers on CUBRID 11.4 and 11.2, the Node 18 consumer, and, for this head branch only, the TypeScript Cookbook recipes. The Cookbook job calls the same pinned workflow and commit as `publish.yml`, without publishing, so a Cookbook failure appears before the tag exists. This covers the checks `publish.yml` requires, run on the candidate commit. The publisher repeats type check, tests, lint, the packed-tarball live suite, the Node 18 consumer and the Cookbook recipes on the tag, using the tarball it packs there. It runs neither the source-tree live suite nor fault injection (CUBRID 11.4 and 11.2), so those two run on the Release PR and not in the tag gate. The **Security Scans** `audit` job runs on the same head and is the release's [dependency audit](CI_VALIDATION.md#dependency-audit); it is not a required check, so confirm it passed. For a bot-generated PR, inspect the final head for workflows awaiting maintainer authorization. Review the diff and authorize those runs in GitHub. Never merge with a failed, skipped or missing required check.
3. **Release notes first.** Write the curated `docs/releases/vX.Y.Z.md` ([RELEASE_NOTES_QUALITY.md](RELEASE_NOTES_QUALITY.md)), with migration notes for breaking changes, in a separate `docs:` PR and merge it. This push to `main` can regenerate the Release PR (when a new releasable commit lands or the UTC date changes), which is why the fold comes after it.
4. **Fold and review.** For the first Release PR, fold the `[Unreleased]` section as described above; for every Release PR, check the generated entries against the merged PRs. This is the last edit before merging.
5. **Review the final head before merging.** Obtain an independent human approval from a repository collaborator, organization member or owner on the exact final head. Recheck approval after regeneration. Keep the `autorelease: pending` label until publication. The tag gate requires a unique matching squash merge on `main` from this repository’s `release-please--branches--main--components--drizzle-cubrid` branch with the expected title and version. A missing review or API failure stops packaging. Protect tag creation separately in repository settings, since a tag can select an older workflow.

   **Merge** the Release PR (squash; the title stays `chore(main): release X.Y.Z`). Merging only changes `main`: `publish.yml` runs on tags, so nothing is published.
6. **Before tagging,** run the provenance check and the similarity scan in [PROVENANCE.md](PROVENANCE.md#rerun-before-a-release) on the merge commit, and confirm that the **Security Scans** `audit` run on the merge commit (started by the push to `main`) passed: `publish.yml` runs no audit, and the merge can include dependency changes the Release PR head did not have.
7. **Tag** the merge commit on `main` and push the tag: `git tag vX.Y.Z <merge-sha> && git push origin vX.Y.Z`. `publish.yml` checks the tag against `package.json`, runs its gate, publishes the tested tarball to npm and then creates the GitHub Release `drizzle-cubrid vX.Y.Z` with generated notes. The `v0.4.0` Release was created before `publish.yml` set this title and is titled `v0.4.0`.
8. **Publish the curated notes.** `publish.yml` creates the Release with generated notes, and no workflow copies `docs/releases/vX.Y.Z.md` into it: **Compare reviewed notes with existing GitHub Releases** (`sync-release-notes.yml`) only reads the public bodies and fails on a difference (#289). Replace the body with the reviewed note through the REST API. `gh api` works with every GitHub CLI version; `gh release edit` is missing from old ones, such as the 2.4.0 package of Ubuntu 22.04. From a checkout of this repository, in Bash:

   ```bash
   set -euo pipefail
   repo=cubrid-lab/drizzle-cubrid
   tag=vX.Y.Z
   git fetch origin main
   note=$(mktemp)
   git show "origin/main:docs/releases/$tag.md" > "$note"
   id=$(gh api "repos/$repo/releases/tags/$tag" --jq .id)
   published=$(gh api "repos/$repo/releases/$id" --jq .published_at)
   # GitHub makes an updated Release the Latest one unless told otherwise;
   # the new release already is. For any other, stop and use RELEASE_NOTES_QUALITY.md.
   test "$(gh api "repos/$repo/releases/latest" --jq .id)" = "$id"
   jq -n --rawfile body "$note" '{body: $body}' |
     gh api --method PATCH "repos/$repo/releases/$id" --input - > /dev/null
   gh api "repos/$repo/releases/$id" | jq -e --rawfile body "$note" '.body == $body'
   # The PATCH can make this release Latest again if another one became Latest meanwhile,
   # so the next check alone cannot see that; the last one fails if any other release
   # was published after this one or in the same second.
   test "$(gh api "repos/$repo/releases/latest" --jq .id)" = "$id"
   gh api --paginate "repos/$repo/releases?per_page=100" --jq '.[]' |
     jq -s -e --argjson id "$id" --arg published "$published" \
       'all(.[]; .draft or .prerelease or .id == $id or .published_at < $published)'
   ```

   The first `jq -e` command prints `true` when the public body equals the note byte for byte. Run this step, and the recovery below, only while no other `publish.yml` run is in progress, and no maintainer may change which release is Latest until both are done: the API keeps no record of a manual change, so if someone makes an older release Latest during the step, the PATCH silently makes this release Latest again and no check fails, and a release published during the recovery would not be the one the recovery makes Latest. If the PATCH or any command after it fails (a PATCH whose response was lost may still have been applied), the PATCH may have taken Latest from a release that was published or made Latest while this step ran. `set -e` has then ended the shell running the block, so `repo` may no longer be set: find out which release should be Latest (normally the highest published version), then set and verify it before going on: `gh api --method PATCH "repos/cubrid-lab/drizzle-cubrid/releases/<its id>" -f make_latest=true` and `gh api "repos/cubrid-lab/drizzle-cubrid/releases/latest" --jq .tag_name`. Then check the body; this command sets everything it needs, because the block's `repo`, `id` and `note` are gone with its shell: `git fetch origin main && tag=vX.Y.Z && gh api "repos/cubrid-lab/drizzle-cubrid/releases/tags/$tag" | jq -e --rawfile body <(git show "origin/main:docs/releases/$tag.md") '.body == $body'`. If it does not print `true`, correct the body: run the block again if this release is Latest, otherwise use the scripted procedure in [HISTORICAL_RELEASE_BODY_REPAIRS.md](HISTORICAL_RELEASE_BODY_REPAIRS.md), which keeps Latest where it is (not the body-only Bash of [Correct an existing public body](RELEASE_NOTES_QUALITY.md#correct-an-existing-public-body), which can move it). That script refuses a release whose title is not `drizzle-cubrid vX.Y.Z`. `publish.yml` sets that title from #319 on, but `v0.4.0` is titled with the bare tag: for a release titled that way, stop and leave the mismatch reported until a maintainer has renamed it (#319 gives the command). Then run **Actions → Compare reviewed notes with existing GitHub Releases → Run workflow**, which must report `vX.Y.Z matches` for every tag, and check the public Release page. To correct the body of an older release, follow [Correct an existing public body](RELEASE_NOTES_QUALITY.md#correct-an-existing-public-body) instead.
9. **Release PR label.** On the next run (any push to `main`, or **Run workflow** on "Prepare reviewed Release PR"), once `X.Y.Z` is on npm and has a non-draft GitHub Release, the workflow removes `autorelease: pending` from the merged `chore(main): release X.Y.Z` PR and adds `autorelease: tagged`. Release Please refuses to open the next Release PR while a merged one keeps `autorelease: pending`; if the automatic step ever fails, remove that label by hand: `gh pr edit <number> --remove-label "autorelease: pending"`.

The workflow refuses to propose a newer version until the version in `package.json` on `main` has **both** a non-draft GitHub Release `vX.Y.Z` and the exact npm version `drizzle-cubrid@X.Y.Z`. Between steps 5 and 7 it therefore logs a notice and does nothing; if it cannot read the GitHub Release (an API error rather than "not found"), it logs a warning and also does nothing.

The Cookbook job downloads the run's tarball artifact (`release-candidate` in `publish.yml`, `npm-package` in `ci.yml`) and checks its SHA-512 before installing it with reviewed `cubrid-client` and `drizzle-orm` peer versions. It runs the same first-connection and order examples documented for users, against CUBRID 11.4 in Seoul and New York time zones. When updating the Cookbook, review the changes and update the workflow reference and the `cookbook_ref` input in both `ci.yml` and `publish.yml` to the same commit SHA; the `ci.yml` lint job fails if the four references differ or are not full commit SHAs. [TypeScript Cookbook](https://github.com/cubrid-lab/cubrid-cookbook-typescript)

### The latest dist-tag guard

`publish.yml` runs `npm publish` without `--tag`, which moves npm's `latest` dist-tag to the published version. Without a guard, a tag for an older line (for example a 0.4.x patch pushed after 1.0.0 is on npm) would make `npm install drizzle-cubrid` install that older version. `scripts/check-npm-latest.mjs` therefore reads `latest` from `https://registry.npmjs.org/drizzle-cubrid` and compares it with the tag's version by SemVer precedence:

| Registry answer | Result |
| --- | --- |
| HTTP 404 (the package is not on npm yet) | passes: first publish |
| `latest` lower than the tag's version | passes: the normal release |
| `latest` equal to the tag's version | fails: `drizzle-cubrid@X.Y.Z is already the npm latest` |
| `latest` higher than the tag's version | fails: `drizzle-cubrid@X.Y.Z is lower than the current npm latest A.B.C, and npm publish would move latest back to it` |
| any other HTTP status, a network error or timeout, a body that is not the package's JSON, no `latest`, or a version that is not SemVer | fails closed: `Not publishing: the latest dist-tag cannot be checked` |

It runs twice: in the `package` job, so a refused version fails within minutes instead of after the gate, and in `publish-production` immediately before `npm publish`, because `latest` can change while the gate runs. A failure leaves npm and the GitHub Release untouched; the message is a single-line `::error::` annotation. After a registry failure, use **Re-run failed jobs** once npm answers. The guard does not publish under another dist-tag: there is no process for releasing an older line (for example 0.4.x after 1.0.0), and adding one needs a maintainer decision and its own reviewed change. Two tags published at the same moment are not serialized by the guard; push one release tag at a time. Two further limits: a wrong HTTP 404 from the registry would be taken for a first publish (the package has been on npm since 0.1.0, so a 404 is not expected), and a pre-release version higher than `latest` (for example `1.1.0-rc.1` after `1.0.0`) passes and would become `latest`; do not tag pre-releases with this workflow.

### Recovering a failed publish

`publish.yml` runs only on the tag push; it has no manual trigger. Never skip to a new version to work around a failed publish.

- **npm does not have `X.Y.Z`** (a gate job or `npm publish` failed): fix the cause outside the tagged code (for example a secret or a flaky service), then open the failed `publish.yml` run and use **Re-run failed jobs**. It runs against the same tag. If the tagged code itself is wrong, do not move the tag; release the next patch version by hand, as below.
- **Replacing a version that never reached npm.** The workflow cannot propose the next version while `X.Y.Z` is missing from npm (its guard stays false), so make the replacement release by hand: (1) fix the code in ordinary PRs; (2) open a PR titled `chore(main): release X.Y.Z+1`, from a branch of this repository named `release-please--branches--main--components--drizzle-cubrid` (CI runs the pre-tag Cookbook check only for that head branch) and with the label `autorelease: pending` (add it by hand; `publish.yml` refuses a tag whose Release PR lacks it), that sets the version to `X.Y.Z+1` in `package.json`, both version fields of `package-lock.json` and `.release-please-manifest.json`, and adds a `CHANGELOG.md` section for `X.Y.Z+1` that states `X.Y.Z` was tagged but never published, plus a `docs/releases/vX.Y.Z+1.md` note (or a separate notes PR first); (3) after review and CI, merge it and tag the merge commit `vX.Y.Z+1`, which runs `publish.yml`; (4) remove `autorelease: pending` from the `X.Y.Z` Release PR by hand (`gh pr edit <number> --remove-label "autorelease: pending"`), because the automatic step only clears the PR of the version that was published. Leave the `vX.Y.Z` tag in place and do not create a GitHub Release for it. Before step (2), and again before merging and tagging in step (3), check `npm view drizzle-cubrid dist-tags.latest`. If it is higher than `X.Y.Z`, whichever gate failed, stop: a replacement would publish older code, a release of an older line that this process does not provide for, so do not merge one on `main` until a maintainer decides. Otherwise `latest` is below `X.Y.Z`, so `X.Y.Z+1` passes the [latest dist-tag guard](#the-latest-dist-tag-guard).
- **npm has `X.Y.Z` but there is no GitHub Release** (the last step failed): do not re-run the publish job, because npm refuses to publish the same version twice (and the [latest dist-tag guard](#the-latest-dist-tag-guard) now stops it first). Create the Release from the existing tag: `gh release create vX.Y.Z --verify-tag --title "drizzle-cubrid vX.Y.Z" --notes-file docs/releases/vX.Y.Z.md`.

## Repository settings

These are settings in the repository, not files.

- **Required merge settings (current values; keep them).** Settings → General → Pull Requests: squash merging only (`allow_squash_merge=true`, `allow_merge_commit=false`, `allow_rebase_merge=false`), with the squash commit title set to the **Pull request title** and the squash commit message **blank** (`squash_merge_commit_title=PR_TITLE`, `squash_merge_commit_message=BLANK`). The title is then always the checked PR title, and the body holds only what the person merging types in, such as a `BREAKING CHANGE:` or `Release-As:` footer, so Release Please reads the right type and does not trip over a list of branch commits. Do not re-enable merge commits or rebase merging: they bypass the PR-title check. Changing these settings back (for example to `COMMIT_OR_PR_TITLE`, where a single-commit PR keeps its commit subject instead of the PR title) breaks the assumptions of this process.
- **Recommended:** make the `Check PR title` check required in the branch protection or ruleset for `main`.
- **Settings → Actions → General → Workflow permissions:** "Allow GitHub Actions to create and approve pull requests" must stay enabled, or the workflow cannot open the Release PR.
- **Labels:** `autorelease: pending` and `autorelease: tagged` come from `.github/labels.yml` and are created by the label sync workflow when this change lands on `main`.
- **npm trusted publishing.** `publish.yml` publishes without a stored npm token: its `publish-production` job runs in the `production` environment (deployments limited to `v*` tags) with `id-token: write`, and npm 11.5.1 or later exchanges the job's OIDC identity for a short-lived credential. On npmjs.com, the package's **Settings → Trusted Publisher** must name GitHub Actions with `cubrid-lab` / `drizzle-cubrid` / `publish.yml` / environment `production`; renaming the workflow file or the environment breaks publishing until it is updated there. Versions published this way carry an npm provenance attestation.
- **Optional `RELEASE_PLEASE_TOKEN` secret:** a fine-grained token limited to this repository (Contents and Pull requests: read and write). With it, the Release PR triggers CI automatically. Without it the workflow falls back to `GITHUB_TOKEN` and a maintainer must review the diff and authorize the waiting runs on the final head (step 2). A GitHub App token minted per run is an alternative; do not store an expiring App token as a long-lived secret.

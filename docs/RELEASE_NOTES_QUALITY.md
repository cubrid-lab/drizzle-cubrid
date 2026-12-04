# Release notes quality

Use this repository's own versioned `docs/releases/vX.Y.Z.md` descriptions as the editorial source. Run `python3 scripts/release_notes_quality.py` and `python3 -m unittest discover -s scripts -p test_release_notes_quality.py -v` before reviewing a candidate.

## Write for users

- Lead with one or two sentences naming a concrete outcome and any required user action. For documentation-only changes, explicitly say runtime behavior is unchanged only when verified.
- Call out upgrade, security, support and migration implications first, especially **Node 18 runtime, Drizzle and cubrid-client peer requirements, emitted SQL, ESM/CJS exports and migration semantics**. Never infer compatibility from a green unit test alone.
- Use only applicable, nonempty `###` categories such as Compatibility, Upgrade notes, Features, Bug Fixes, Documentation, CI and Tests. Describe outcomes rather than copying raw commit subjects.
- Combine duplicate descriptions of one change. Include direct implementing PR/commit links and verified human credits inline. An issue reporter is not necessarily the author; verify first-contribution claims separately. Do not label bot-authored work as human.
- Finish with exactly one version-correct Full Changelog link. The first tag may link its commit list. Preserve exact release-version provenance rather than inventing missing versions or silently changing tags.

## Review and publication safeguards

The read-only CI gate checks Markdown structure, summaries, obvious duplicates, raw generated bullets and links. It cannot prove factual correctness, semantics, author identity or GitHub body equality; review these manually against the tagged code and release history.

The push and manual audit runs use read-only permission. They compare existing public bodies with source and report drift. A difference after a source merge is expected until an authorized editor completes a separately approved historical edit.

### Correct an existing public body

Use a maintainer account already authorized to edit releases. Obtain independent approval for the exact reviewed main commit, tag and replacement body. Arrange exclusive editing of that release with other maintainers and automation for the whole procedure. Stop if exclusivity, approval or a durable backup is unavailable.

Prefer the scripted, digest-pinned procedure in [HISTORICAL_RELEASE_BODY_REPAIRS.md](HISTORICAL_RELEASE_BODY_REPAIRS.md) (`scripts/reconcile_historical_release_bodies.py`). The Bash below sends only `body`; GitHub defaults `make_latest` to true on update, so for a release that is not the current Latest it can move the Latest designation. The script sends `make_latest: "false"` in that case and verifies Latest afterwards.

For one tag, run the following in Bash. Set `tag` to the approved tag, `source_commit` to the approved full SHA on main and `backup_dir` to a new, durable directory for this operation. Retain its contents with the change record.

```bash
set -euo pipefail
repo=cubrid-lab/drizzle-cubrid
: "${tag:?}" "${source_commit:?}" "${backup_dir:?}"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ "$source_commit" =~ ^[0-9a-f]{40}$ ]]
mkdir -m 700 "$backup_dir"
git fetch origin main
git merge-base --is-ancestor "$source_commit" origin/main
note="docs/releases/$tag.md"
git show "$source_commit:$note" > "$backup_dir/reviewed.md"
git diff --exit-code "$source_commit" origin/main -- "$note"
gh api "repos/$repo/releases/tags/$tag" > "$backup_dir/before.json"
jq -e --arg tag "$tag" '.tag_name == $tag and (.draft | not)' "$backup_dir/before.json" >/dev/null
id=$(jq -er '.id' "$backup_dir/before.json")
url="repos/$repo/releases/$id"
fields='{id,tag_name,name,target_commitish,draft,prerelease,created_at,published_at,assets:[.assets[]|{id,name,size,digest}]}'
gh api "$url" > "$backup_dir/current.json"
jq -S "$fields + {body,updated_at}" "$backup_dir/before.json" > "$backup_dir/baseline.json"
jq -S "$fields + {body,updated_at}" "$backup_dir/current.json" | diff - "$backup_dir/baseline.json"
if ! jq -e --rawfile body "$backup_dir/reviewed.md" '.body == $body' "$backup_dir/current.json" >/dev/null; then
  jq -n --rawfile body "$backup_dir/reviewed.md" '{body:$body}' |
    gh api --method PATCH "$url" --input - > "$backup_dir/reply.json"
fi
gh api "$url" > "$backup_dir/after.json"
jq -e --rawfile body "$backup_dir/reviewed.md" '.body == $body' "$backup_dir/after.json" >/dev/null
diff <(jq -S "$fields" "$backup_dir/before.json") <(jq -S "$fields" "$backup_dir/after.json")
```

If the write or readback is interrupted, inspect the live release before any retry. Keep the backup and investigate any mismatch with the maintainer. Avoid an automatic rollback which could overwrite another editor's changes.

The claim-by-claim audit of v0.1.0–v0.2.1 against tags, npm artifacts and commits is in [RELEASE_NOTES_AUDIT.md](RELEASE_NOTES_AUDIT.md).

Tracked in #233.

# Correcting historical drizzle-cubrid GitHub Release descriptions

This is a **review-gated manual body-only procedure** for an already published
stable GitHub Release. It neither creates a release or tag nor publishes to
npm. It is not the normal release path ([RELEASE_PROCESS.md](RELEASE_PROCESS.md))
and does not edit a tag, title, publication date, draft/prerelease status,
Latest designation or attached asset.

The canonical body of a release is its versioned note
`docs/releases/vX.Y.Z.md` on `main`, byte for byte. That is what the
read-only `sync-release-notes.yml` audit compares with the public body, so a
difference after a merged note change is expected until this procedure runs.
It scripts the single-tag procedure in
[RELEASE_NOTES_QUALITY.md](RELEASE_NOTES_QUALITY.md) and adds digest pinning.

## Read-only inspection

1. Verify the requested tag's **actual tagged code** and relevant merged
   pull requests/commits. Validate all feature, upgrade, compatibility,
   attribution and first-contribution claims in the edited note
   (see [RELEASE_NOTES_AUDIT.md](RELEASE_NOTES_AUDIT.md)).
2. Finish the versioned note PR with final-head CI and a **genuinely
   independent review**; record its merged `main` commit SHA.
3. Use a clean checkout at that exact `main` SHA and authenticate the GitHub
   CLI with access to read the existing Release.
4. From the repository root, run:

   ```sh
   python3 scripts/reconcile_historical_release_bodies.py --tag v0.3.2
   ```

   This refuses a note that fails `scripts/release_notes_quality.py`, then
   displays the release ID, the current public and canonical SHA-256 digests
   and a unified diff. Review Release identity, original body, assets and
   hashes.

## Separately approved body-only write

An authorized maintainer must establish a **documented exclusive editing
window** (no other GitHub UI/API/Actions editor of that Release) and an
independently approved body-only publication before running the following.
GitHub's Release PATCH does *not* offer atomic compare-and-swap: the
`--exclusive-edit-window` flag is an operational attestation, not a lock.

```sh
git fetch origin
python3 scripts/reconcile_historical_release_bodies.py \
  --tag v0.3.2 --apply --approved-body-only --exclusive-edit-window \
  --source-sha <approved-40-character-main-SHA> \
  --expected-release-id <confirmed-existing-release-id> \
  --expected-remote-sha256 <dry-run-public-body-sha256> \
  --expected-canonical-sha256 <reviewed-canonical-sha256> \
  --backup-dir <durable-backup-directory-outside-the-checkout>
```

The tool refuses an unexpected source HEAD, dirty checkout, approved SHA not
contained in `origin/main`, absent Release, wrong tag, title or release ID,
draft/prerelease, missing approval/digests/backup, unexpected canonical
content or a drifting public body/metadata/assets. Equal bodies are reported
and nothing is written. Before any PATCH it writes and fsyncs the original
JSON backup without overwriting an existing file, checks that the backup
round-trips, and GETs the public Release again. The PATCH changes **only the
body**. GitHub documents `make_latest` as defaulting to true on update, so
when the target is not the current Latest release the PATCH also sends
`make_latest: "false"`. A final GET verifies the new body and all unchanged
identity and asset fields, and a separate read verifies that the Latest
release is the same as before the write.

Stop and investigate upon any failure. Do not retry blindly after a partial
write or a failed post-write check, and do not roll back automatically, which
could overwrite another editor's change. This script does not independently
prove content truth or contributor identity.

**A note merge is not a public Release update.** Close version-specific
tracking only after this guarded edit and a fresh remote readback.

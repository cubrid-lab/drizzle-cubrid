"""Guards for historical Release body repair; all GitHub and git effects are mocked (standard library only)."""

from __future__ import annotations

import argparse
import contextlib
import copy
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import reconcile_historical_release_bodies as MODULE

LATEST = f"repos/{MODULE.REPO}/releases/latest"
OTHER_LATEST_ID = 999
NOTE = """## v0.1.0 (2026-03-13)

Use Drizzle to query CUBRID from Node.js.

### Features

- **Adapter:** Create a session with `drizzle()` ([abc1234](https://github.com/cubrid-lab/drizzle-cubrid/commit/abc1234)) by @maintainer

**Full Changelog:** [v0.1.0 commits](https://github.com/cubrid-lab/drizzle-cubrid/commits/v0.1.0)
"""


def release(body: str = "old") -> dict:
    return {
        "id": 296511563,
        "tag_name": "v0.1.0",
        "name": "drizzle-cubrid v0.1.0",
        "body": body,
        "draft": False,
        "prerelease": False,
        "published_at": "2026-03-13T04:06:43Z",
        "created_at": "2026-03-13T04:06:00Z",
        "updated_at": "2026-11-18T00:00:00Z",
        "target_commitish": "main",
        "assets": [
            {
                "id": 12,
                "name": "original.zip",
                "label": None,
                "size": 55,
                "state": "uploaded",
                "content_type": "application/zip",
            }
        ],
    }


class ReconcileTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.tmp = Path(directory.name)
        self.patch("source_is_merged", lambda sha: True)
        self.patch("source_head", lambda: "a" * 40)
        self.patch("source_is_clean", lambda: True)
        self.patch("canonical_body", lambda tag: "new")
        self.output = io.StringIO()
        redirect = contextlib.redirect_stdout(self.output)
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)

    def patch(self, name, value) -> None:
        patcher = mock.patch.object(MODULE, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def args(self, **changes) -> argparse.Namespace:
        options = {
            "tag": "v0.1.0",
            "apply": True,
            "approved_body_only": True,
            "exclusive_edit_window": True,
            "source_sha": "a" * 40,
            "expected_release_id": 296511563,
            "expected_remote_sha256": MODULE.digest("old"),
            "expected_canonical_sha256": MODULE.digest("new"),
            "backup_dir": self.tmp,
        }
        options.update(changes)
        return argparse.Namespace(**options)

    def no_api(self) -> None:
        def unexpected(*args, **kwargs):
            self.fail("No API access is allowed here")

        self.patch("api", unexpected)

    def fake_github(self, latest_ids: list[int]) -> list[dict]:
        """Mock one successful apply; latest_ids are returned by successive Latest reads."""
        state = {"body": "old"}
        patches: list[dict] = []

        def api(path, body=None):
            if path == LATEST:
                return {"id": latest_ids.pop(0)}
            if body is not None:
                patches.append(body)
                state["body"] = body["body"]
            return release(state["body"])

        self.patch("api", api)
        return patches

    def test_rejects_non_stable_tag_before_any_api(self) -> None:
        self.patch("canonical_body", lambda tag: self.fail("must not reach the source"))
        self.no_api()
        with self.assertRaisesRegex(ValueError, "stable vX"):
            MODULE.run(self.args(tag="v0.3.2-rc.1", apply=False))

    def test_identity_includes_assets_but_excludes_body(self) -> None:
        original = release()
        changed = release("new")
        self.assertEqual(MODULE.identity(original), MODULE.identity(changed))
        changed["assets"][0]["size"] = 56
        self.assertNotEqual(MODULE.identity(original), MODULE.identity(changed))

    def test_refuses_unpublished_draft_wrong_tag_or_title(self) -> None:
        original = release()
        MODULE.check_public(original, "v0.1.0")
        for change in ({"draft": True}, {"tag_name": "v0.3.0"}, {"name": "v0.1.0"}):
            with self.assertRaisesRegex(ValueError, "published stable Release"):
                MODULE.check_public({**original, **change}, "v0.1.0")

    def test_backup_cannot_overwrite_and_round_trips(self) -> None:
        original = release()
        path = MODULE.save_backup(original, "v0.1.0", self.tmp)
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), original)
        with self.assertRaises(FileExistsError):
            MODULE.save_backup(original, "v0.1.0", self.tmp)

    def test_apply_without_explicit_approval_aborts_before_network(self) -> None:
        self.no_api()
        with self.assertRaisesRegex(ValueError, "apply requires"):
            MODULE.run(self.args(approved_body_only=False))

    def test_apply_without_canonical_digest_aborts_before_network(self) -> None:
        self.no_api()
        with self.assertRaisesRegex(ValueError, "apply requires"):
            MODULE.run(self.args(expected_canonical_sha256=None))

    def test_dirty_or_unexpected_checkout_aborts_before_network(self) -> None:
        self.no_api()
        with self.assertRaisesRegex(ValueError, "clean checkout"):
            MODULE.run(self.args(source_sha="b" * 40))
        self.patch("source_is_clean", lambda: False)
        with self.assertRaisesRegex(ValueError, "clean checkout"):
            MODULE.run(self.args())

    def test_canonical_digest_mismatch_aborts_before_network(self) -> None:
        self.patch("canonical_body", lambda tag: "unreviewed")
        self.no_api()
        with self.assertRaisesRegex(ValueError, "Canonical body differs"):
            MODULE.run(self.args())
        self.assertEqual([], list(self.tmp.iterdir()))

    def test_wrong_release_id_aborts_before_backup(self) -> None:
        self.fake_github([])
        with self.assertRaisesRegex(ValueError, "Release ID differs"):
            MODULE.run(self.args(expected_release_id=1))
        self.assertEqual([], list(self.tmp.iterdir()))

    def test_remote_drift_aborts_before_patch(self) -> None:
        requests = []

        def api(path, body=None):
            if path == LATEST:
                return {"id": OTHER_LATEST_ID}
            requests.append((path, body))
            return release("old") if len(requests) == 1 else release("other")

        self.patch("api", api)
        with self.assertRaisesRegex(ValueError, "drifted"):
            MODULE.run(self.args())
        self.assertEqual(2, len(requests))
        self.assertTrue(all(payload is None for _, payload in requests))
        self.assertEqual(1, len(list(self.tmp.glob("*-original.json"))))

    def test_patch_changes_body_only_and_reads_back(self) -> None:
        patches = self.fake_github([OTHER_LATEST_ID, OTHER_LATEST_ID])
        MODULE.run(self.args())
        self.assertEqual([{"body": "new", "make_latest": "false"}], patches)
        backup = next(self.tmp.glob("*-original.json"))
        self.assertEqual(release("old"), json.loads(backup.read_text(encoding="utf-8")))

    def test_metadata_change_after_patch_is_reported(self) -> None:
        count = 0

        def api(path, body=None):
            nonlocal count
            if path == LATEST:
                return {"id": OTHER_LATEST_ID}
            count += 1
            response = release("new" if count >= 3 else "old")
            if count == 4:
                response = copy.deepcopy(response)
                response["name"] = "unexpectedly changed"
            return response

        self.patch("api", api)
        with self.assertRaisesRegex(ValueError, "Post-write verification"):
            MODULE.run(self.args())

    def test_equal_body_sends_no_write(self) -> None:
        patches = self.fake_github([])
        self.patch("canonical_body", lambda tag: "old")
        MODULE.run(self.args(expected_canonical_sha256=MODULE.digest("old")))
        self.assertEqual([], patches)
        self.assertEqual([], list(self.tmp.iterdir()))
        self.assertIn("Already equal", self.output.getvalue())

    def test_dry_run_sends_no_write(self) -> None:
        patches = self.fake_github([])
        MODULE.run(self.args(apply=False))
        self.assertEqual([], patches)
        self.assertEqual([], list(self.tmp.iterdir()))
        self.assertIn("Dry-run only", self.output.getvalue())

    def test_drift_to_proposed_body_aborts_apply(self) -> None:
        self.patch("api", lambda path: release("new"))
        with self.assertRaisesRegex(ValueError, "Published body differs"):
            MODULE.run(self.args())

    def test_patching_the_latest_release_does_not_demote_it(self) -> None:
        patches = self.fake_github([release()["id"], release()["id"]])
        MODULE.run(self.args())
        self.assertEqual([{"body": "new"}], patches)

    def test_changed_latest_designation_is_reported(self) -> None:
        self.fake_github([OTHER_LATEST_ID, release()["id"]])
        with self.assertRaisesRegex(ValueError, "Latest release designation changed"):
            MODULE.run(self.args())

    def test_unmerged_source_sha_aborts_before_network(self) -> None:
        patches = self.fake_github([])
        self.patch("source_is_merged", lambda sha: False)
        with self.assertRaisesRegex(ValueError, "not contained in origin/main"):
            MODULE.run(self.args())
        self.assertEqual([], patches)

    def test_failed_command_stderr_is_printed(self) -> None:
        def fail(parsed):
            raise subprocess.CalledProcessError(1, ["gh"], stderr="HTTP 403: denied")

        self.patch("run", fail)
        errors = io.StringIO()
        with mock.patch.object(MODULE.sys, "argv", ["reconcile", "--tag", "v0.1.0"]):
            with contextlib.redirect_stderr(errors):
                self.assertEqual(1, MODULE.main())
        self.assertIn("HTTP 403: denied", errors.getvalue())


class CanonicalBodyTests(unittest.TestCase):
    def setUp(self) -> None:
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        (self.root / "docs" / "releases").mkdir(parents=True)
        patcher = mock.patch.object(MODULE, "ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_versioned_note_is_the_exact_body(self) -> None:
        (self.root / "docs" / "releases" / "v0.1.0.md").write_bytes(NOTE.encode("utf-8"))
        self.assertEqual(NOTE, MODULE.canonical_body("v0.1.0"))

    def test_missing_note_is_refused(self) -> None:
        with self.assertRaises(FileNotFoundError):
            MODULE.canonical_body("v0.1.0")

    def test_note_failing_quality_check_is_refused(self) -> None:
        (self.root / "docs" / "releases" / "v0.1.0.md").write_text(
            NOTE.replace(" by @maintainer", ""), encoding="utf-8"
        )
        with self.assertRaisesRegex(ValueError, "release_notes_quality"):
            MODULE.canonical_body("v0.1.0")


if __name__ == "__main__":
    unittest.main()

"""Local FFmpeg fixture acceptance. No network or external writes."""
from datetime import timedelta
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

import maya_batch_edit as editor
import maya_supervisor as supervisor

SCRIPTS = Path(__file__).resolve().parent


class ProductionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixtures = tempfile.TemporaryDirectory()
        root = Path(cls.fixtures.name)
        cls.motion = root / "motion.mp4"
        cls.freeze = root / "freeze.mp4"
        for path, pattern in ((cls.motion, "testsrc2"), (cls.freeze, "color=c=black")):
            editor.run_command([editor.FFMPEG, "-nostdin", "-v", "error", "-f", "lavfi",
                                "-i", f"{pattern}:s=180x320:r=12" if "=" in pattern else
                                f"{pattern}=s=180x320:r=12", "-t", "3", "-c:v", "libx264", str(path)])

    @classmethod
    def tearDownClass(cls):
        cls.fixtures.cleanup()

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.sources = self.root / "originals"
        self.sources.mkdir()
        self.workspace = self.root / "private"
        self.checkpoint = self.workspace / "queue.json"
        self.path = self.sources / "gemini_generated_video_fixture.mp4"
        shutil.copyfile(self.motion, self.path)
        self.digest = editor.sha256(self.path)

    def invoke(self, records=None, expected=0):
        arguments = [sys.executable, str(SCRIPTS / "maya_supervisor.py"), "--workspace",
                     str(self.workspace), "--sources", str(self.sources)]
        if records is not None:
            intake = self.root / "intake.json"
            editor.write_json(intake, {"records": records, "approved_folder_id": "fixture-folder"})
            arguments += ["--intake", str(intake)]
        run = subprocess.run(arguments, capture_output=True, text=True, check=False, timeout=35)
        self.assertEqual(expected, run.returncode, run.stdout + run.stderr)
        return supervisor.read_json(self.checkpoint), run.stdout

    def lineage(self):
        return {"asset_id": "fixture", "source_sha256": self.digest, "batch_id": "fixture-batch",
                "creative_record": "fixture-record", "conversation_url": "https://gemini.google.com/app/abcd",
                "reference": {"id": "exact-ref", "name": "Fixture reference", "variant": "black",
                              "evidence": "fixture", "approved": True},
                "image": {"id": "image-id", "sha256": "a" * 64, "input_reference_id": "exact-ref",
                          "checked_at": supervisor.now().isoformat(), "evidence": "fixture", "approved": True},
                "gemini": {"prompt": "Fixture prompt", "attached_image_sha256": "a" * 64,
                           "evidence": "fixture"},
                "edit": {"hook": "leopard set", "format": "seated close-up",
                         "evidence": "fixture for documented single line", "brief_revision": "test"}}

    def review(self, digest, binding):
        return {"decision": "pass", "sha256": digest, "binding": binding, "full_playback": True,
                "reviewer": "fixture", "evidence": "synthetic evidence", "checked_at": supervisor.now().isoformat()}

    def test_full_gate_flow_and_restart(self):
        shutil.copyfile(self.motion, self.sources / "gemini_generated_video_duplicate.mp4")
        state, _ = self.invoke([self.lineage()])
        item = state["items"]["fixture"]
        self.assertEqual("source_review_gate", item["status"])
        self.assertEqual(2, len(item["paths"]))
        patch = {"asset_id": "fixture", "source_review": self.review(self.digest, item["lineage_sha256"])}
        state, _ = self.invoke([patch])
        item = state["items"]["fixture"]
        self.assertEqual("final_review_gate", item["status"])
        result = item["render"]
        export = Path(result["path"])
        original_stamp = export.stat().st_mtime_ns
        state, stdout = self.invoke()
        self.assertIn("Reused fixture", stdout)
        self.assertEqual(original_stamp, export.stat().st_mtime_ns)
        self.assertEqual([export], list(export.parent.glob("*.mp4")))
        self.assertEqual(self.digest, editor.sha256(self.path))
        patch = {"asset_id": "fixture",
                 "final_review": self.review(result["sha256"], item["final_review_binding"])}
        state, _ = self.invoke([patch])
        self.assertEqual("drive_gate", state["items"]["fixture"]["status"])
        state, _ = self.invoke([{"asset_id": "fixture", "drive_attempt": {"evidence": "fixture"}}])
        self.assertEqual("drive_reconciliation", state["items"]["fixture"]["status"])
        receipt = {"id": "file-id", "title": export.name, "parent_ids": ["wrong-folder"],
                   "mime_type": "video/mp4", "size": str(export.stat().st_size),
                   "sha256_checksum": result["sha256"], "checked_at": supervisor.now().isoformat(),
                   "evidence": "fixture readback"}
        self.invoke([{"asset_id": "fixture", "drive": receipt}], expected=1)
        receipt["parent_ids"] = ["fixture-folder"]
        state, _ = self.invoke([{"asset_id": "fixture", "drive": receipt}])
        self.assertEqual("verified_upload", state["items"]["fixture"]["status"])
        timestamp = supervisor.now()
        publishing = {"account": "@maya._.finds", "caption": "Fixture caption", "sound_id": "audio",
                      "sound_evidence": "fixture", "target_at": (timestamp + timedelta(hours=1)).isoformat(),
                      "disclosure_evidence": "fixture", "native_reconciliation": "fixture",
                      "commercial_sound_cleared": True, "ai_disclosure": True, "affiliate_disclosure": True}
        affiliate = {"product_id": "123", "listing_url": "https://www.tiktok.com/shop/p/123",
                     "variant": "black", "account": "@maya._.finds", "region": "US",
                     "source_type": "TIKTOK_CREATOR_UI", "source": "https://www.tiktok.com/shop/p/123",
                     "checked_at_utc": timestamp.isoformat(), "eligibility": "ELIGIBLE",
                     "verification_status": "VERIFIED", "commission_rate": 0.1,
                     "price": {"amount": 20, "currency": "USD"}, "availability": "IN_STOCK",
                     "availability_scope": "black", "add_to_showcase_status": "ALREADY_ADDED",
                     "evidence": {"observation": "fixture", "exact_product_id_confirmed": True,
                                  "account_identity_confirmed": True}}
        state, _ = self.invoke([{"asset_id": "fixture", "publishing": publishing, "affiliate": affiliate}])
        item = state["items"]["fixture"]
        self.assertEqual("verified_upload", item["status"])
        handoff = item["publishing_handoff"]["handoff_sha256"]
        auth = {"handoff_sha256": handoff, "checked_at": timestamp.isoformat(), "evidence": "fixture"}
        state, _ = self.invoke([{"asset_id": "fixture", "authorization": auth}])
        self.assertEqual("publish_eligible", state["items"]["fixture"]["status"])
        native = {"handoff_sha256": handoff, "id": "native-id", "evidence": "fixture",
                  "checked_at": supervisor.now().isoformat(), "account": "@maya._.finds",
                  "state": "scheduled"}
        state, _ = self.invoke([{"asset_id": "fixture", "native": native}])
        self.assertEqual("scheduled_verified", state["items"]["fixture"]["status"])

    def test_editor_continues_after_failure_and_checks_existing_export(self):
        output = self.root / "exports"
        manifest = self.root / "manifest.json"
        item = {"source": str(self.path), "sha256": self.digest, "hook": "leopard set"}
        editor.write_json(manifest, [{**item, "sha256": "bad"}, item])
        run = subprocess.run([sys.executable, str(SCRIPTS / "maya_batch_edit.py"),
                              str(manifest), str(output)], capture_output=True, text=True, timeout=35)
        self.assertEqual(1, run.returncode)
        self.assertIn("Item 1:", run.stderr)
        export, = output.glob("*.mp4")
        self.assertEqual(self.digest, editor.sha256(self.path))
        with self.assertRaisesRegex(ValueError, "different edit specification"):
            editor.render({**item, "hook": "Different hook"}, output)
        export.with_suffix(".render.json").unlink()
        self.assertTrue(editor.render(item, output)["reused"])
        export.with_suffix(".render.json").unlink()
        with self.assertRaisesRegex(ValueError, "differs"):
            editor.render({**item, "hook": "Wrong overlay"}, output)
        self.assertTrue(editor.render(item, output)["reused"])
        with export.open("ab") as stream:
            stream.write(b"corruption")
        with self.assertRaisesRegex(ValueError, "hash"):
            editor.render(item, output)

    def test_full_duration_freeze_and_reconciliation(self):
        freeze = self.sources / "gemini_generated_video_freeze.mp4"
        shutil.copyfile(self.freeze, freeze)
        broken = self.sources / "gemini_generated_video_broken.mp4"
        broken.write_bytes(b"corrupt")
        state, _ = self.invoke([self.lineage()], expected=1)
        self.assertEqual("source_review_gate", state["items"]["fixture"]["status"])
        self.assertEqual([[0.0, 3.0]], state["items"][f"source-{editor.sha256(freeze)}"]["source_screen"]["freezes"])
        self.assertEqual("item_error", state["items"][f"source-{editor.sha256(broken)}"]["status"])
        second = {**self.lineage(), "asset_id": "duplicate-id",
                  "conversation_url": "https://gemini.google.com/u/1/app/abcd"}
        state, _ = self.invoke([second], expected=1)
        self.assertEqual("duplicate_conflict", state["items"]["fixture"]["status"])
        self.assertEqual("duplicate_conflict", state["items"]["duplicate-id"]["status"])
        self.assertFalse(list((self.workspace / "exports").glob("*.mp4")))


if __name__ == "__main__":
    unittest.main()

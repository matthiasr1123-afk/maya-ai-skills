"""Creative policy checks through real production and publisher entry points."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import test_schedule  # Select the shared script layout.
from maya_batch_edit import FFMPEG, edit_spec, render, run_command, sha256
from maya_creative_policy import digest, policy_pin
from maya_supervisor import process, reserve_drive_upload


class CreativeProductionTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.original = self.root / "original.mp4"
        self.original.write_bytes(b"source test fixture")
        self.output = self.root / "maya-approved.mp4"
        self.output.write_bytes(b"approved test fixture")
        self.caption_path = self.output.with_suffix(".txt")
        self.caption = "Affiliate disclosure. Exact individual caption"
        self.caption_path.write_text(self.caption, encoding="utf-8")
        self.source_hash, self.final_hash = sha256(self.original), sha256(self.output)
        self.record = {
            "asset_id": "fixture", "creative_policy": policy_pin(),
            "edit": {"style": "outlined", "hook": "Black trousers", "hook_subtitle": "Look at the seams",
                     "caption": self.caption, "format": "fixture", "evidence": "review",
                     "brief_revision": "approved policy"},
            "affiliate_disclosure_treatment": {"mode": "caption", "text": "Affiliate disclosure.",
                                               "approved_by": "Independent", "compliant": True,
                                               "in_video_required": False, "evidence": "Exact treatment reviewed"},
        }
        self.render = {"path": str(self.output), "caption_path": str(self.caption_path),
                       "sha256": self.final_hash, "screen": {"freezes": []}, "reused": False}

    def run_process(self):
        item = {"sha256": self.source_hash, "source": str(self.original),
                "source_screen": {"version": 1, "portrait": True, "freezes": []}}
        with patch("maya_supervisor.render", return_value=deepcopy(self.render)) as render, \
             patch("maya_supervisor.accepted", return_value=True):
            process(self.record, item, self.root, "approved-test-folder", lambda: None)
        return item, render

    def review(self, item):
        content = item["creative_content_pending_review"]
        self.record["final_review"] = {"creative_integrity": {
            "decision": "pass", "full_playback": True, "footage_matches": True,
            "unexpected_text_layers": 0, "binding_sha256": digest(content),
            "visible_text": content["visible_text"], "reviewer": "Export QC",
            "evidence": "Exact export watched throughout", "checked_at": "2025-12-11T19:00:00Z",
        }}

    def test_legacy_or_stale_policy_stops_before_render(self):
        self.record.pop("creative_policy")
        item, renderer = self.run_process()
        self.assertEqual(item["status"], "creative_policy_gate")
        renderer.assert_not_called()
        self.record["creative_policy"] = {**policy_pin(), "version": 0}
        item, renderer = self.run_process()
        self.assertEqual(item["status"], "creative_policy_gate")
        renderer.assert_not_called()
        self.assertNotIn("drive_handoff", item)

    def test_renderer_rejects_overlay_controls_and_banned_split_hook(self):
        edit = {**self.record["edit"], "creative_policy": policy_pin()}
        for changed in (
            {**edit, "text_layers": [{"text": "Unapproved text"}]},
            {**edit, "drawtext": "Ad · I may earn a commission"},
            {**edit, "hook": "Ａd", "hook_subtitle": "I may earn a commission"},
        ):
            with self.subTest(changed=changed):
                with self.assertRaisesRegex(ValueError, "overlay"):
                    edit_spec(changed)

    def test_export_review_is_required_and_binds_caption_disclosure_and_bytes(self):
        pending, _ = self.run_process()
        self.assertEqual(pending["status"], "creative_integrity_gate")
        self.assertNotIn("drive_handoff", pending)
        self.review(pending)
        ready, _ = self.run_process()
        self.assertEqual(ready["status"], "drive_gate")
        self.assertEqual(ready["drive_handoff"]["sha256"], self.final_hash)
        for edit in (
            {"affiliate_disclosure_treatment": {**self.record["affiliate_disclosure_treatment"],
                                               "in_video_required": True}},
            {"edit": {**self.record["edit"], "caption": self.caption + " Different words."}},
            {"final_review": {"creative_integrity": {**self.record["final_review"]["creative_integrity"],
                                                    "unexpected_text_layers": 1}}},
        ):
            with self.subTest(edit=edit):
                current = self.record
                self.record = {**current, **edit}
                item, _ = self.run_process()
                self.assertEqual(item["status"], "creative_integrity_gate")
                self.assertNotIn("drive_handoff", item)
                self.record = current
        self.output.write_bytes(b"new footage after the approved review")
        item, _ = self.run_process()
        self.assertEqual(item["status"], "creative_integrity_gate")
        self.assertNotIn("drive_handoff", item)

    def test_guarded_renderer_records_the_real_two_line_export_and_exact_caption(self):
        path = self.root / "synthetic.mp4"
        run_command([FFMPEG, "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                     "testsrc2=size=180x320:rate=8:duration=1",
                     "-pix_fmt", "yuv420p", str(path)])
        result = render({**self.record["edit"], "creative_policy": policy_pin(),
                         "source": str(path), "sha256": sha256(path)}, self.root)
        self.assertEqual(result["edit"]["creative_policy"], policy_pin())
        self.assertEqual(result["edit"]["visible_text"], ["Black trousers", "Look at the seams  ♡"])
        self.assertEqual(Path(result["caption_path"]).read_text(encoding="utf-8"), self.caption)
        self.assertEqual(sha256(Path(result["path"])), result["sha256"])

    def test_private_auto_edit_delivery_exports_queue_handoff_but_never_publishing_handoff(self):
        self.record["delivery_mode"] = "UNTIMED_PRIVATE_DRAFT"
        self.record.pop("affiliate_disclosure_treatment")
        pending, _ = self.run_process()
        self.review(pending)
        self.record["drive"] = {"id": "existing-approved-id", "title": self.output.name,
                                "checked_at": "2025-12-11T19:00:00Z", "evidence": "readback fixture",
                                "parent_ids": ["approved-test-folder"], "mime_type": "video/mp4",
                                "sha256_checksum": self.final_hash, "size": str(self.output.stat().st_size)}
        ready, _ = self.run_process()
        self.assertEqual(ready["status"], "private_delivery_verified")
        self.assertEqual(ready["queue_handoff"]["approved_sha256"], self.final_hash)
        self.assertEqual(ready["queue_handoff"]["drive_id"], self.record["drive"]["id"])
        self.assertEqual(ready["queue_handoff"]["publishing_status"], "HOLD")
        self.assertIsNone(ready["queue_handoff"]["target_at"])
        self.assertNotIn("publishing_handoff", ready)

    def test_drive_intent_rechecks_media_and_does_not_reissue_after_restart(self):
        pending, _ = self.run_process()
        self.review(pending)
        ready, _ = self.run_process()
        self.assertEqual(ready["status"], "drive_gate")
        state = {"approved_folder_id": "approved-test-folder", "items": {"fixture": ready},
                 "records": {"fixture": self.record}}
        checkpoint = self.root / "queue.json"
        checkpoint.write_text(json.dumps(state))
        self.output.write_bytes(b"unexpected pixels")
        with self.assertRaisesRegex(ValueError, "bytes changed"):
            reserve_drive_upload(self.root, "fixture")
        self.assertNotIn("drive_attempt", json.loads(checkpoint.read_text())["records"]["fixture"])
        self.output.write_bytes(b"approved test fixture")
        intent = reserve_drive_upload(self.root, "fixture")
        self.assertEqual(intent["action"], "upload_approved_drive")
        self.assertEqual(intent["handoff"]["creative_policy"], policy_pin())
        with self.assertRaisesRegex(ValueError, "requires reconciliation"):
            reserve_drive_upload(self.root, "fixture")

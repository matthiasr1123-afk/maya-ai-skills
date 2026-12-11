"""Exercise the scheduler against a private disposable copy of the production schema."""
import json
from datetime import datetime, timedelta
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
scripts = root / "scripts"
sys.path.insert(0, str(scripts if scripts.is_dir() else root / "bin"))
from maya_affiliate_status import ACCOUNT
from maya_batch_edit import sha256
from maya_media_qc import CHECKS, REVIEW_EVIDENCE
from maya_creative_policy import digest, export_content, policy_pin, render_visible_text
from maya_schedule import (COMPOSER, SCHEDULED_FOLDER, binding, run, slot)

NOW = datetime.fromisoformat("2026-12-11T08:00:00-08:00")
TARGETS = [f"2026-12-{day}T{hour}:00:00-08:00"
           for day, hour in [(11, 10), (11, 13), (11, 16), (12, 10)]]
STAMP = NOW.isoformat()


class SchedulerTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.queue = self.root / "queue.json"
        self.queue.write_text(json.dumps({"schema": 1, "scope": {"scheduling": {
            "native_submissions": 3, "inventory": []}}, "records": {"preserve": {}}}))
        self.request = {
            "batch_id": "test", "count": 2,
            "snapshot": {"account": ACCOUNT, "checked_at": STAMP, "native_checked": True,
                         "queue_checked": True, "inventory_checked": True, "capacity": 3, "records": []},
            "hq": {"source": "fixture HQ", "first_day": "2026-12-11", "last_day": "2026-12-12",
                   "max_per_day": 3, "mix": {"pants": 1, "set": 2},
                   "slots": [{"target_at": value, "calendar_row": 6 + i}
                             for i, value in enumerate(TARGETS)]},
            "candidates": [self.candidate(i) for i in range(1, 5)],
        }

    def candidate(self, number):
        path = self.root / f"{number}.mp4"
        path.write_bytes(str(number).encode())
        row = {"asset_id": str(number), "source_sha256": f"{number:064x}",
                "approved_sha256": sha256(path), "drive_id": f"drive-{number}",
                "account": ACCOUNT, "filename": path.name, "caption": "Affiliate disclosure. Caption " + str(number),
                "offer_id": str(10000000 + number % 2), "variant": "Black S", "anchor": "Black S",
                "sound_title": f"Song {number}", "sound_artist": "Artist", "ai_label": "Creator labeled as AI-generated",
                "commercial_label": "Paid partnership", "audience": "Everyone", "ad_setting": "unchanged: off",
                "terms": "Displayed terms", "path": str(path), "product_group": "pants" if number % 2 else "set",
                "angle": "mirror" if number % 2 else "seated", "hook": f"Hook {number}", "reference": "ref",
                "sound_evidence": "Favorite", "disclosure_evidence": "Preview", "rank": [number, 0, 0, 0],
                "queue_row": number + 5, "approval_mode": "batch", "eligible": True}
        return self.bind_creative(row)

    def bind_creative(self, row):
        row["creative_policy"] = policy_pin()
        content = export_content(row["creative_policy"], asset_id=row["asset_id"],
                                 source_sha256=row["source_sha256"], media_sha256=row["approved_sha256"],
                                 caption=row["caption"], profile="serif",
                                 visible_text=render_visible_text("serif", *row["hook"].split(" ", 1)),
                                 disclosure={"mode": "caption", "text": "Affiliate disclosure.",
                                             "in_video_required": False, "compliant": True,
                                             "approved_by": "Reviewer", "evidence": "Fixture review"})
        row["creative_approval"] = {"content": content, "final_export_qc": {
            "decision": "pass", "full_playback": True, "footage_matches": True,
            "unexpected_text_layers": 0, "binding_sha256": digest(content),
            "visible_text": content["visible_text"], "reviewer": "Export reviewer",
            "evidence": "Full export reviewed", "checked_at": STAMP,
        }}
        return row

    @staticmethod
    def creative_readback(manifest, draft_id):
        content = manifest["creative_approval"]["content"]
        return {"creative_binding": digest(content), "visible_text": content["visible_text"],
                "studio_text_layers": 0, "full_playback": True, "footage_matches": True,
                "draft_id": draft_id, "checked_at": STAMP,
                "evidence": "Exact native preview reviewed"}

    def call(self, command, event=None):
        return run(self.root, command, "test", event, at=NOW)

    def ready(self, **fields):
        return {"checked_at": STAMP, "slot_open": True, "duplicate_clear": True,
                "approved_parent_and_hash_verified": True, "offer_active": True,
                "variant_purchasable": True, "visible_post_ids": [], **fields}

    def prepare(self, i):
        next_ = self.call("status")["next"]
        token = self.call("begin", self.ready(action="begin_prepare", item=i,
                                             manifest_sha256=next_["manifest_sha256"]))
        observed = {key: token["manifest"][key] for key in COMPOSER}
        observed.update(draft_id=token["draft_id"] or str(16000000 + i),
                        time_picker_closed=True, timeline_saved=True, draft_private=True,
                        draft_reopened=True, preview_caption=observed["caption"],
                        creative_preview=self.creative_readback(token["manifest"], token["draft_id"] or str(16000000 + i)))
        event = self.ready(kind="draft", item=i, intent=token["intent"], readback=observed,
                           prepared_by="First reviewer")
        return token, event

    def qc_review(self, i, **overrides):
        item = self.call("status")["batch"]["items"][i]
        observed = {key: item["manifest"][key] for key in ("approved_sha256", "hook", "caption",
                    "sound_title", "sound_artist", "offer_id", "variant", "commercial_label", "ai_label",
                    "target_at")}
        return {"item": i, "manifest_sha256": item["manifest_sha256"], "draft_id": item["draft_id"],
                "checked_at": STAMP, "reviewer": "Independent reviewer", "decision": "pass",
                "evidence": "Watched the exact reopened draft and compared the listing and playlist",
                "independent": True, "review_url": "https://www.tiktok.com/tiktokstudio/content?tab=draft",
                "review_evidence": dict.fromkeys(REVIEW_EVIDENCE, "Fixture observation"),
                "checks": dict.fromkeys(CHECKS, True), "sound_rotation_evidence": "Compared neighboring clips",
                "observed": {**observed, "typography_profile": "serif",
                             "hook_lines": observed["hook"].split(" ", 1),
                             "creative_preview": self.creative_readback(item["manifest"], item["draft_id"])}, **overrides}

    def pass_qc(self, i):
        with patch("maya_media_qc.inspect_media", return_value={"full_decode": True}):
            return self.call("qc", self.qc_review(i))

    def approve(self):
        approval = self.call("status")["next"]
        while approval["action"] == "final_qc":
            approval = self.pass_qc(approval["item"])
        return self.call("approve", {"batch_sha256": approval["batch_sha256"],
                                     "confirmed_at": STAMP, "evidence": "Owner accepted displayed terms",
                                     "queue_qc": [self.queue_qc(i) for i in range(self.request["count"])]})

    def queue_qc(self, index):
        item = self.call("status")["batch"]["items"][index]
        if "qc" not in item:
            return {}
        return {"draft_id": item["draft_id"], "drive_id": item["manifest"]["drive_id"],
                "approved_sha256": item["manifest"]["approved_sha256"], "status": "PASS",
                "qc_sha256": binding(item["qc"]), "checked_at": STAMP}

    def begin_submit(self, event):
        return self.call("begin", {**event, "action": "begin_submit",
                                   "queue_qc": self.queue_qc(event["item"])})

    def receipt(self, i, token, state="scheduled"):
        m = token["manifest"]
        event = {"kind": "receipt", "item": i, "intent": token["intent"], "checked_at": STAMP,
                 "post_id": str(18000000 + i), "first_post_id": str(18000000 + i), "refreshed": True,
                 "account": ACCOUNT, "caption": m["caption"], "target_at": m["target_at"],
                 "native_state": state}
        return event

    def test_plan_uses_earliest_gaps_hq_rotation_and_occupied_slots(self):
        self.request["hq"]["slots"][1]["conditional"] = True
        self.request["snapshot"]["records"] = [
            {"target_at": TARGETS[0], "occupies_slot": True, "offer_id": "10000000",
             "angle": "seated", "product_group": "set"}]
        before = self.queue.read_bytes()
        plan = self.call("plan", self.request)
        self.assertEqual([row["manifest"]["target_at"] for row in plan["items"]], TARGETS[2:])
        self.assertEqual(plan["items"][0]["manifest"]["product_group"], "pants")
        self.assertEqual(self.queue.read_bytes(), before)

    def test_duplicate_asset_source_bytes_drive_and_failed_identity(self):
        rows = self.request["candidates"]
        rows[1]["source_sha256"] = rows[0]["source_sha256"]
        rows[2]["approved_sha256"] = rows[0]["approved_sha256"]
        self.bind_creative(rows[1])
        self.bind_creative(rows[2])
        self.request["snapshot"]["records"] = [{"drive_id": rows[3]["drive_id"], "state": "failed"}]
        plan = self.call("plan", self.request)
        self.assertEqual(len(plan["items"]), 2)
        self.assertEqual(len({row["manifest"]["source_sha256"] for row in plan["items"]}), 2)
        self.assertEqual(len({row["manifest"]["approved_sha256"] for row in plan["items"]}), 2)
        self.assertNotIn("4", [row["manifest"]["asset_id"] for row in plan["items"]])
        self.request["snapshot"]["records"].append({"approved_sha256": rows[0]["approved_sha256"]})
        self.assertEqual(self.call("plan", self.request)["shortfall"], 1)

    def test_adopts_exact_existing_draft_without_upload(self):
        winner = self.request["candidates"][0]
        winner.update(draft_id="12345678901", target_at=TARGETS[0])
        self.request["snapshot"]["records"] = [{**winner, "state": "private_draft", "occupies_slot": True}]
        self.call("reserve", self.request)
        token, event = self.prepare(0)
        self.assertEqual(token["action"], "reopen_draft")
        self.assertEqual(event["readback"]["draft_id"], winner["draft_id"])

    def test_draft_save_timeout_recovers_without_reupload(self):
        self.call("reserve", self.request)
        token, event = self.prepare(0)
        current = self.call("status")["next"]
        self.assertEqual((current["action"], current["intent"]), ("recover_draft", token["intent"]))
        with self.assertRaises(ValueError):
            self.prepare(0)
        with self.assertRaises(ValueError):
            self.call("observe", {**event, "readback": {**event["readback"], "sound_artist": "wrong"}})
        self.call("observe", event)
        self.assertEqual(self.call("status")["next"]["item"], 1)

    def test_complete_two_posts_with_restart_and_repeatable_inventory_readback(self):
        self.call("reserve", self.request)
        prepared = []
        for i in range(2):
            _, event = self.prepare(i)
            self.call("observe", event)
            prepared.append(event)
        self.approve()
        for i, event in enumerate(prepared):
            token = self.begin_submit(event)
            current = self.call("status")["next"]
            self.assertEqual((current["action"], current["intent"]), ("observe_receipt", token["intent"]))
            with self.assertRaises(ValueError):
                self.begin_submit(event)
            with self.assertRaises(ValueError):
                self.call("observe", self.receipt(i, token, "processing"))
            self.call("observe", self.receipt(i, token))
            expected = self.call("reconciliation", {"item": i})["expected"]
            self.assertEqual(expected["drive_parent"], SCHEDULED_FOLDER)
            observation = {"kind": "reconciled", "item": i, "intent": token["intent"], "checked_at": STAMP,
                           "readback": expected}
            with self.assertRaises(ValueError):
                self.call("observe", {**observation, "readback": {**expected, "drive_parent": "wrong"}})
            self.assertEqual(self.call("status")["next"]["action"], "reconcile_inventory")
            self.call("observe", observation)
        saved = json.loads(self.queue.read_text())
        self.assertEqual(saved["records"], {"preserve": {}})
        self.assertEqual(saved["scope"]["scheduling"]["native_submissions"], 3)
        self.assertEqual(self.call("status")["next"]["reconciled"], 2)

    def test_native_failure_stops_batch_without_inventory_move_or_retry(self):
        self.call("reserve", self.request)
        _, first = self.prepare(0)
        self.call("observe", first)
        _, second = self.prepare(1)
        self.call("observe", second)
        self.approve()
        pending = self.begin_submit(first)
        receipt = self.receipt(0, pending, "failed")
        del receipt["target_at"]
        self.call("observe", receipt)
        self.assertEqual(self.call("status")["next"]["action"], "stopped_on_failure")
        with self.assertRaises(ValueError):
            self.begin_submit(second)
        with self.assertRaises(ValueError):
            self.call("reconciliation", {"item": 0})

    def test_shortfall_preserves_draft_and_requires_new_batch_scope(self):
        self.request["snapshot"]["capacity"] = 1
        self.call("reserve", self.request)
        _, event = self.prepare(0)
        self.call("observe", event)
        self.assertEqual(self.call("status")["next"]["action"], "shortfall")
        with self.assertRaises(ValueError):
            self.begin_submit(event)

    def test_stale_snapshot_wrong_offset_changed_file_and_approval(self):
        with self.assertRaises(ValueError):
            slot("2026-07-01T13:00:00-08:00")
        self.request["snapshot"]["checked_at"] = (NOW - timedelta(hours=1)).isoformat()
        with self.assertRaises(ValueError):
            self.call("plan", self.request)
        self.request["snapshot"]["checked_at"] = STAMP
        self.call("reserve", self.request)
        path = Path(self.call("status")["next"]["manifest"]["path"])
        content = path.read_bytes()
        path.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            self.prepare(0)
        path.write_bytes(content)
        for i in range(2):
            _, event = self.prepare(i)
            self.call("observe", event)
        with self.assertRaises(ValueError):
            self.call("approve", {"batch_sha256": "other", "confirmed_at": STAMP, "evidence": "old approval"})
        with self.assertRaises(ValueError):
            self.begin_submit(event)


    def test_missing_rejected_or_self_review_cannot_approve(self):
        self.request["count"] = 1
        self.call("reserve", self.request)
        _, prepared = self.prepare(0)
        self.call("observe", prepared)
        self.assertEqual(self.call("status")["next"]["action"], "final_qc")
        with self.assertRaisesRegex(ValueError, "independent final QC PASS"):
            self.call("approve", {"batch_sha256": "fake", "confirmed_at": STAMP, "evidence": "approval"})
        with self.assertRaisesRegex(ValueError, "independent of the preparer"):
            self.call("qc", self.qc_review(0, reviewer=" first REVIEWER "))
        with self.assertRaisesRegex(ValueError, "two actual on-screen hook lines"):
            review = self.qc_review(0)
            review["observed"]["hook_lines"] = [review["observed"]["hook"]]
            self.call("qc", review)
        with self.assertRaisesRegex(ValueError, "creative and matching"):
            review = self.qc_review(0)
            review["observed"]["sound_artist"] = "Same title, wrong artist"
            self.call("qc", review)
        with self.assertRaisesRegex(ValueError, "creative and matching"):
            self.call("qc", self.qc_review(0, checks=dict.fromkeys(CHECKS, False)))
        with self.assertRaises(ValueError):
            self.begin_submit(prepared)
        first = self.pass_qc(0)["batch_sha256"]
        with self.assertRaisesRegex(ValueError, "same current QC pass"):
            self.call("approve", {"batch_sha256": first, "confirmed_at": STAMP, "evidence": "approval",
                                  "queue_qc": [{**self.queue_qc(0), "status": "HOLD"}]})
        self.call("approve", {"batch_sha256": first, "confirmed_at": STAMP, "evidence": "approval",
                              "queue_qc": [self.queue_qc(0)]})
        with self.assertRaisesRegex(ValueError, "QC hold"):
            self.call("begin", {**prepared, "action": "begin_submit",
                                "queue_qc": {**self.queue_qc(0), "status": "HOLD"}})
        self.call("qc", self.qc_review(0, decision="hold"))
        self.assertEqual(self.call("status")["next"]["action"], "held_on_qc")
        with self.assertRaises(ValueError):
            self.begin_submit(prepared)

    def test_repeated_track_stops_approval_after_independent_per_item_reviews(self):
        for row in self.request["candidates"]:
            row["sound_title"] = "One song"
        self.call("reserve", self.request)
        for index in range(2):
            _, event = self.prepare(index)
            self.call("observe", event)
            self.pass_qc(index)
        status = self.call("status")["next"]
        self.assertEqual(status["action"], "sound_rotation_hold")
        self.assertIn("only one soundtrack", status["reason"])
        with self.assertRaisesRegex(ValueError, "only one soundtrack"):
            self.call("approve", {"batch_sha256": "unused", "confirmed_at": STAMP, "evidence": "approval"})

    def test_candidates_with_changed_caption_missing_QC_or_stale_policy_are_held(self):
        first, second, third, _ = self.request["candidates"]
        first["caption"] += " Changed without approval"
        del second["creative_approval"]["final_export_qc"]
        third["creative_policy"]["version"] = 0
        plan = self.call("plan", self.request)
        self.assertEqual(len(plan["items"]), 1)
        self.assertEqual(plan["shortfall"], 1)
        self.assertTrue(any("caption changed" in row["reason"] for row in plan["holds"]))
        self.assertTrue(any("final export QC" in row["reason"] for row in plan["holds"]))
        self.assertTrue(any("stale Maya creative policy" in row["reason"] for row in plan["holds"]))

    def test_unexpected_native_overlays_and_changed_footage_hold_draft(self):
        self.request["count"] = 1
        self.call("reserve", self.request)
        _, observation = self.prepare(0)
        as_saved = observation["readback"]["creative_preview"]
        for patch in ({"studio_text_layers": 1}, {"footage_matches": False},
                      {"visible_text": ["Ad · I may earn a commission"]}):
            with self.subTest(patch=patch):
                forged = {**observation, "readback": {**observation["readback"],
                          "creative_preview": {**as_saved, **patch}}}
                with self.assertRaisesRegex(ValueError, "changed footage|unexpected Studio"):
                    self.call("observe", forged)
                self.assertEqual(self.call("status")["next"]["action"], "recover_draft")
        self.call("observe", observation)
        self.approve()
        with self.assertRaisesRegex(ValueError, "unexpected Studio"):
            self.begin_submit({**observation, "readback": {**observation["readback"],
                               "creative_preview": {**as_saved, "studio_text_layers": 1}}})

    def test_qc_decode_checks_real_media_and_rejects_bad_bytes(self):
        from maya_batch_edit import FFMPEG, run_command
        from maya_media_qc import inspect_media

        path = self.root / "technical.mp4"
        run_command([FFMPEG, "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                     "color=c=navy:s=90x160:d=0.2", "-pix_fmt", "yuv420p", str(path)])
        verified = inspect_media(path, sha256(path))
        self.assertTrue(verified["full_decode"])
        self.assertEqual((verified["width"], verified["height"]), (90, 160))
        with self.assertRaisesRegex(ValueError, "hash"):
            inspect_media(path, "wrong")
        path.write_bytes(b"undecodable")
        with self.assertRaises(ValueError):
            inspect_media(path, sha256(path))


if __name__ == "__main__":
    unittest.main()

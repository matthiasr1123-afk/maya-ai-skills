"""Exercise the scheduler against a private disposable copy of the production schema."""
import json
from datetime import datetime, timedelta
from pathlib import Path
import sys
import tempfile
import unittest

root = Path(__file__).resolve().parents[1]
scripts = root / "scripts"
sys.path.insert(0, str(scripts if scripts.is_dir() else root / "bin"))
from maya_affiliate_status import ACCOUNT
from maya_batch_edit import sha256
from maya_schedule import (COMPOSER, QC_CHECKS, QC_EVIDENCE, SCHEDULED_FOLDER, create_plan, run, slot)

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
        return {"asset_id": str(number), "source_sha256": f"{number:064x}",
                "approved_sha256": sha256(path), "drive_id": f"drive-{number}",
                "account": ACCOUNT, "filename": path.name, "caption": "Caption " + str(number),
                "offer_id": str(10000000 + number % 2), "variant": "Black S", "anchor": "Black S",
                "sound_title": f"Song {number}", "sound_artist": "Artist", "ai_label": "Creator labeled as AI-generated",
                "commercial_label": "Paid partnership", "audience": "Everyone", "ad_setting": "unchanged: off",
                "terms": "Displayed terms", "path": str(path), "product_group": "pants" if number % 2 else "set",
                "angle": "mirror" if number % 2 else "seated", "hook": f"Hook {number}", "reference": "ref",
                "sound_evidence": "Favorite", "disclosure_evidence": "Preview", "rank": [number, 0, 0, 0],
                "queue_row": number + 5, "approval_mode": "batch", "eligible": True}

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
                        draft_reopened=True, preview_caption=observed["caption"])
        event = self.ready(kind="draft", item=i, intent=token["intent"], readback=observed)
        return token, event

    def qc(self, i, *, decision="PASS", changes=None):
        batch = self.call("status")["batch"]
        item = batch["items"][i]
        m = item["manifest"]
        observed = {key: m[key] for key in
                    ("filename", "caption", "offer_id", "variant", "anchor",
                     "sound_title", "sound_artist", "ai_label", "commercial_label")}
        observed.update(draft_id=item["draft_id"], on_screen_hook=m["hook"])
        report = {"kind": "qc", "item": i, "intent": item["intent"],
                  "checked_at": STAMP, "manifest_sha256": item["manifest_sha256"],
                  "draft_id": item["draft_id"], "approved_sha256": m["approved_sha256"],
                  "account": ACCOUNT, "reviewer": "Independent QC",
                  "review_url": "https://www.tiktok.com/tiktokstudio/content?tab=draft",
                  "independent": True, "decision": decision,
                  "checks": {key: True for key in QC_CHECKS},
                  "evidence": {key: "Verified native and full playback" for key in QC_EVIDENCE},
                  "observed": observed, "hold_reason": "Hook missing" if decision == "HOLD" else ""}
        if changes:
            report.update(changes)
        return self.call("observe", report)

    def approve(self):
        approval = self.call("status")["next"]
        return self.call("approve", {"batch_sha256": approval["batch_sha256"],
                                     "confirmed_at": STAMP, "evidence": "Owner accepted displayed terms"})

    def begin_submit(self, event):
        return self.call("begin", {**event, "action": "begin_submit"})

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
        with self.assertRaises(ValueError):
            self.call("approve", {"batch_sha256": "premature", "confirmed_at": STAMP,
                                  "evidence": "not QC reviewed"})
        self.qc(0)
        self.qc(1)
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
        self.qc(0)
        self.qc(1)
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

    def test_qc_rejects_wrong_hook_and_unreviewed_submission(self):
        self.call("reserve", self.request)
        for i in range(2):
            _, event = self.prepare(i)
            self.call("observe", event)
        self.assertEqual(self.call("status")["next"]["action"], "request_qc")
        with self.assertRaises(ValueError):
            self.qc(0, changes={"observed": {}})
        self.assertEqual(self.call("status")["next"]["action"], "request_qc")
        self.qc(0)
        self.assertEqual(self.call("status")["next"]["action"], "request_qc")
        self.assertEqual(self.call("status")["next"]["item"], 1)
        self.qc(1)
        self.assertEqual(self.call("status")["next"]["action"], "request_approval")

    def test_batch_audio_rotation_blocks_repeated_music(self):
        self.request["candidates"][0]["sound_title"] = "Only Song"
        self.request["candidates"][1]["sound_title"] = "Only Song"
        self.request["candidates"][2]["sound_title"] = "Only Song"
        self.request["candidates"][3]["sound_title"] = "Only Song"
        self.call("reserve", self.request)
        for i in range(2):
            _, event = self.prepare(i)
            self.call("observe", event)
            self.qc(i)
        with self.assertRaisesRegex(ValueError, "only one soundtrack"):
            self.approve()

    def test_independent_qc_hold_blocks_entire_batch(self):
        self.call("reserve", self.request)
        for i in range(2):
            _, event = self.prepare(i)
            self.call("observe", event)
        self.qc(0, decision="HOLD")
        self.assertEqual(self.call("status")["next"]["action"], "held_on_qc")
        with self.assertRaises(ValueError):
            self.qc(1)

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
        self.qc(0)
        self.qc(1)
        with self.assertRaises(ValueError):
            self.begin_submit(event)


if __name__ == "__main__":
    unittest.main()
